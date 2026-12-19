import { analyzeAuction, auctionDigest } from "./auction";
import { completeChat } from "./llm";
import { redactHoldings } from "./privacy";
import { auctionWindow, isTradingDay, isTradingSession, parseReportTime, quoteSymbol, shanghaiNow, type AuctionPhase } from "./market";
import { deliver } from "./notify";
import { fetchQuotes } from "./quotes";
import { analyzeTape, tapeDigest } from "./tape";
import {
  activeHoldings,
  brokerConnected,
  getJobState,
  getSettings,
  insertAlert,
  insertReport,
  latestReportAt,
  markAuction,
  markError,
  markManualAuction,
  markManualMonitor,
  markMonitor,
  markReport,
  pruneAlerts,
  pruneReports,
  readAlertSignal,
  replaceTzzbHoldings,
  saveAlertSignal,
} from "./store";
import type { TapeSignal } from "./types";
import { syncLedgerHoldings } from "./tzzb";
import type { Holding, Quote, TapeView } from "./types";

function money(value: number): string {
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function pct(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function lineFor(holding: Holding, quote: Quote | undefined, tape: TapeView | undefined): string {
  if (!quote) return `${holding.name} ${holding.code}：暂无行情`;
  const value = quote.price * holding.shares;
  const cost = holding.costPrice ? `，成本 ${holding.costPrice.toFixed(2)}` : "";
  const tapeText = tape
    ? `  ${tape.volumeState}  量比 ${tape.quoteVolumeRatio?.toFixed(2) ?? "—"}  换手 ${tape.turnoverRate?.toFixed(2) ?? "—"}%  ${tape.action}`
    : "";
  return `${holding.name} ${holding.code}  ${quote.price.toFixed(2)}  ${pct(quote.changePct)}  市值 ${money(value)}${cost}${tapeText}`;
}

function ruleOpinion(holdings: Holding[], tapes: Map<string, TapeView>): string {
  const lines = ["操盘观察（规则）："];
  for (const holding of holdings) {
    const tape = tapes.get(quoteSymbol(holding.code, holding.market));
    lines.push(`- ${holding.name}：${tape ? `${tape.action}。${tape.reasons[0] ?? ""}` : "数据不足，先观察。"}`);
  }
  return lines.join("\n");
}

const TRADER_PROMPT =
  "你是A股盘中操盘观察助手。只能使用用户给出的价格、成交、换手、涨跌差、均线、成本和板块数字，不要编造新闻、财务、目标价或未提供的行情。逐只给出：量能是否放量、换手是否异常、涨跌相对昨日、上证和所属市场指数的强弱、是否跌破或站上成本线、五日线和十日线、是否与上证和当前跟随板块及板块龙头共振、操作意见。操作意见只能是持有观察、减仓警惕、不宜追高、等待确认之一。信号互相矛盾时明确写先观察。不要给出具体买卖数量。结尾写明不构成投资建议。";

async function traderOpinion(
  digest: string,
  model: string,
  sample: boolean,
  holdings: Holding[],
  share: boolean,
): Promise<string | null> {
  if (!share) return null;
  const redacted = redactHoldings(`${sample ? "这些是示例持仓，不是用户真实账户。\n" : ""}${digest}`, holdings);
  const text = await completeChat({
    model,
    system: TRADER_PROMPT,
    user: redacted.text,
  });
  return text ? `操盘观察：\n${redacted.restore(text)}` : null;
}

async function refreshLedgerIfConnected(): Promise<string | null> {
  if (!(await brokerConnected())) return null;
  try {
    const holdings = await syncLedgerHoldings();
    await replaceTzzbHoldings(holdings);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "账本同步失败";
  }
}

export class MonitorBusyError extends Error {
  status = 429;
}

const MANUAL_CHECK_COOLDOWN_MS = 60_000;

async function rejectIfCoolingDown(last: string | Date | null | undefined, message: string): Promise<void> {
  if (!last) return;
  const at = new Date(last).getTime();
  if (Number.isFinite(at) && Date.now() - at < MANUAL_CHECK_COOLDOWN_MS) {
    throw new MonitorBusyError(message);
  }
}

let monitorInFlight = false;

export async function runMonitor(options: { manual?: boolean; notify?: boolean } = {}) {
  if (monitorInFlight) throw new MonitorBusyError("检查正在进行，请稍后再试。");
  monitorInFlight = true;
  try {
    return await runMonitorNow(options);
  } finally {
    monitorInFlight = false;
  }
}

async function runMonitorNow(options: { manual?: boolean; notify?: boolean }) {
  if (options.manual) {
    const state = await getJobState();
    await rejectIfCoolingDown(state?.last_manual_monitor_at, "检查刚做过，请一分钟后再试。");
    await markManualMonitor();
  }
  const settings = await getSettings();
  const clock = shanghaiNow();
  const ledgerError = await refreshLedgerIfConnected();
  const { holdings, sample } = await activeHoldings();
  const market = await fetchQuotes(holdings);
  const bySymbol = new Map(market.quotes.map((quote) => [quote.symbol, quote]));
  const quoteOf = (holding: Holding) => bySymbol.get(quoteSymbol(holding.code, holding.market));
  const tapes = await analyzeTape(holdings, market.quotes, market.indices);
  const tapeOf = (holding: Holding) => tapes.get(quoteSymbol(holding.code, holding.market));
  const fresh = await freshSignals(holdings, tapes, settings.alertChangePct, clock.date);
  const movers = holdings
    .map((holding) => ({ holding, quote: quoteOf(holding), tape: tapeOf(holding), signals: fresh.get(holding.id) ?? [] }))
    .filter((item) => item.signals.length > 0);

  const indexText = market.index
    ? `上证指数 ${market.index.price.toFixed(2)}，${pct(market.index.changePct)}`
    : "上证指数暂不可用";
  const digest = tapeDigest(holdings, tapes);
  const opinion = await traderOpinion(digest, settings.llmModel, sample, holdings, settings.llmShareHoldings);
  const lines = [
    `${clock.label} 北京时间`,
    sample ? "当前使用示例持仓，不是你的真实账户。" : "持仓来自已保存的账本或手工记录。",
    indexText,
    ...holdings.map((holding) => lineFor(holding, quoteOf(holding), tapeOf(holding))),
    "",
    opinion ?? ruleOpinion(holdings, tapes),
    "",
    "盘口数据：",
    digest,
  ];
  if (movers.length > 0) {
    lines.push(
      `需要留意：${movers
        .map((item) => `${item.holding.name} ${item.signals.map((signal) => signal.label).join("、")}`)
        .join("；")}`,
    );
  } else {
    lines.push("这次没有新的异动。已经提醒过、且没有明显加重的信号不再重复推送。");
  }
  if (market.error) lines.push(market.error);
  if (ledgerError) lines.push(`账本同步未完成：${ledgerError}`);
  lines.push("以上观察不构成投资建议，也不会下单。");

  const shouldNotify =
    options.notify !== false &&
    (options.manual || movers.length > 0 || settings.sendQuietDigest);
  await rememberSignals(holdings, fresh, clock.date);
  const title = movers.length > 0 ? "持股异动提醒" : "持股巡检";
  const body = lines.join("\n");
  const delivered = shouldNotify ? await deliver(settings, title, body) : "本次未推送";
  const summary = `${holdings.length} 只持仓，${movers.length} 只有新增异动`;
  await insertAlert({
    id: `alert-${Date.now()}`,
    createdAt: new Date().toISOString(),
    kind: movers.length > 0 ? "move" : "digest",
    title,
    body,
    delivered,
  });
  await markMonitor(summary, market.error || ledgerError);
  await pruneAlerts(200);
  return { title, body, delivered, summary, sample, clock: clock.label };
}

async function freshSignals(
  holdings: Holding[],
  tapes: Map<string, TapeView>,
  alertChangePct: number,
  tradeDate: string,
): Promise<Map<string, TapeSignal[]>> {
  const result = new Map<string, TapeSignal[]>();
  for (const holding of holdings) {
    const symbol = quoteSymbol(holding.code, holding.market);
    const tape = tapes.get(symbol);
    const picked: TapeSignal[] = [];
    for (const signal of tape?.signals ?? []) {
      if ((signal.key === "change_up" || signal.key === "change_down") && signal.severity < alertChangePct) continue;
      const previous = await readAlertSignal(tradeDate, symbol, signal.key);
      if (previous === null || worsened(signal, previous, alertChangePct)) picked.push(signal);
    }
    result.set(holding.id, picked);
  }
  return result;
}

function worsened(signal: TapeSignal, previous: number, alertChangePct: number): boolean {
  if (signal.key === "change_up" || signal.key === "change_down") return signal.severity >= previous + alertChangePct;
  if (signal.key === "volume_expand") return signal.severity >= previous + 0.5;
  return signal.severity >= previous + 2;
}

async function rememberSignals(
  holdings: Holding[],
  fresh: Map<string, TapeSignal[]>,
  tradeDate: string,
): Promise<void> {
  for (const holding of holdings) {
    const symbol = quoteSymbol(holding.code, holding.market);
    for (const signal of fresh.get(holding.id) ?? []) {
      await saveAlertSignal(tradeDate, symbol, signal.key, signal.severity);
    }
  }
}

function ruleReport(
  holdings: Holding[],
  quotes: Map<string, Quote>,
  index: Quote | null,
  sample: boolean,
): string {
  const rows = holdings.map((holding) => {
    const quote = quotes.get(quoteSymbol(holding.code, holding.market));
    const price = quote?.price ?? null;
    const value = price ? price * holding.shares : null;
    const pnl =
      price && holding.costPrice ? ((price - holding.costPrice) / holding.costPrice) * 100 : null;
    return { holding, quote, value, pnl };
  });
  const total = rows.reduce((sum, row) => sum + (row.value ?? 0), 0);
  const ranked = [...rows].sort((a, b) => (b.quote?.changePct ?? 0) - (a.quote?.changePct ?? 0));
  const heavy = [...rows].sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];
  const up = rows.filter((row) => (row.quote?.changePct ?? 0) > 0).length;
  const down = rows.filter((row) => (row.quote?.changePct ?? 0) < 0).length;
  const lines = [
    sample ? "说明：这是示例持仓报告，连接同花顺投资账本后会改用真实持仓。" : "说明：持仓来自投资账本或手工记录。",
    index ? `大盘：上证指数 ${index.price.toFixed(2)}，当日 ${pct(index.changePct)}。` : "大盘：上证指数暂不可用。",
    `组合：持仓市值约 ${money(total)}，上涨 ${up} 只，下跌 ${down} 只。`,
    heavy?.value
      ? `集中度：${heavy.holding.name} 约占 ${((heavy.value / total) * 100).toFixed(1)}%。`
      : "集中度：市值数据不足。",
    "当日强弱：",
    ...ranked.map((row) => {
      const weight = row.value && total ? `，仓位 ${((row.value / total) * 100).toFixed(1)}%` : "";
      const vsCost = row.pnl === null ? "" : `，相对成本 ${pct(row.pnl)}`;
      return `- ${row.holding.name} ${row.quote ? pct(row.quote.changePct) : "无行情"}${weight}${vsCost}`;
    }),
    "预期观察：",
    index && index.changePct <= -1
      ? "- 指数偏弱，先看权重股是否继续拖累组合，不宜只根据单日反弹下结论。"
      : "- 指数没有出现明显单边下跌时，重点看持仓是否强于或弱于上证指数。",
    heavy && heavy.value && total && heavy.value / total >= 0.4
      ? `- ${heavy.holding.name} 仓位偏高，后续波动对组合影响更大。`
      : "- 当前没有单一持仓超过组合市值的四成。",
    "- 以上是根据收盘行情和持仓成本做的观察，不构成买卖建议。",
  ];
  return lines.join("\n");
}

const MANUAL_REPORT_COOLDOWN_MS = 60_000;
const REPORT_KEEP = 40;
let reportInFlight = false;

export class ReportBusyError extends Error {
  status = 429;
}

async function llmReport(
  base: string,
  settings: { llmModel: string; llmShareHoldings: boolean },
  holdings: Holding[],
): Promise<string | null> {
  if (!settings.llmShareHoldings) return null;
  const redacted = redactHoldings(base, holdings);
  const text = await completeChat({
    model: settings.llmModel,
    system:
      "你是A股持仓复盘助手。只能使用用户给出的数字，不要编造价格、新闻或财务数据。输出中文，包含：今日风向、量能与换手、五日线和十日线、相对成本、相对上证和所属市场指数、跟随板块与龙头是否共振、集中度、明日观察点。明确说明不构成投资建议。",
    user: redacted.text,
    timeoutMs: 45000,
  });
  return text ? redacted.restore(text) : null;
}

export async function runDailyReport(options: { manual?: boolean } = {}) {
  if (reportInFlight) throw new ReportBusyError("日报正在生成，请稍后再试。");
  reportInFlight = true;
  try {
    if (options.manual) {
      const latest = await latestReportAt();
      if (latest && Date.now() - latest < MANUAL_REPORT_COOLDOWN_MS) {
        throw new ReportBusyError("日报刚生成过，请一分钟后再试。");
      }
    }
    const settings = await getSettings();
    const clock = shanghaiNow();
    const ledgerError = await refreshLedgerIfConnected();
    const { holdings, sample } = await activeHoldings();
    const market = await fetchQuotes(holdings);
    const quotes = new Map(market.quotes.map((quote) => [quote.symbol, quote]));
    const tapes = await analyzeTape(holdings, market.quotes, market.indices);
    const base = `${ruleReport(holdings, quotes, market.index, sample)}\n\n盘口数据：\n${tapeDigest(holdings, tapes)}`;
    const generated = await llmReport(base, settings, holdings);
    const body = [
      `${clock.date} 持股风向`,
      generated ?? base,
      generated ? `\n原始数据：\n${base}` : "",
      ledgerError ? `\n账本同步未完成：${ledgerError}` : "",
      market.error ? `\n${market.error}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const title = `${clock.date} 持股风向与预期`;
    const delivered = await deliver(settings, title, body);
    await insertReport({
      id: `report-${Date.now()}`,
      createdAt: new Date().toISOString(),
      reportDate: clock.date,
      title,
      body: `${body}\n\n推送：${delivered}`,
      source: generated ? "模型分析" : "规则分析",
    });
    await pruneReports(REPORT_KEEP);
    if (!options.manual) await markReport(clock.date, ledgerError || market.error);
    else await markError(ledgerError || market.error || "");
    return { title, body, delivered, source: generated ? "模型分析" : "规则分析" };
  } finally {
    reportInFlight = false;
  }
}

const AUCTION_PROMPT =
  "你是A股集合竞价观察助手。只能使用用户给出的竞价价格、成交、均线、成本和相对指数数字，不要编造新闻、财务、目标价或未提供的行情。逐只说明竞价结果相对昨收、成本和均线的位置，以及开盘或次日先观察什么。操作意见只能是持有观察、减仓警惕、不宜追高、等待确认之一。不要给出具体买卖数量。结尾写明不构成投资建议。";

let auctionInFlight = false;

export async function runAuction(phase: AuctionPhase, options: { manual?: boolean } = {}) {
  if (auctionInFlight) throw new Error("竞价分析正在进行，请稍后再试。");
  auctionInFlight = true;
  try {
    if (options.manual) {
      const state = await getJobState();
      await rejectIfCoolingDown(state?.last_manual_auction_at, "竞价分析刚做过，请一分钟后再试。");
      await markManualAuction();
    }
    const settings = await getSettings();
    const clock = shanghaiNow();
    const ledgerError = await refreshLedgerIfConnected();
    const { holdings, sample } = await activeHoldings();
    const market = await fetchQuotes(holdings);
    const auction = await analyzeAuction(phase, holdings, market.quotes, market.index);
    const digest = auctionDigest(phase, auction.views, auction.indexLine);
    const auctionPrompt = `${sample ? "这些是示例持仓，不是用户真实账户。\n" : ""}${phase === "open" ? "这是早盘集合竞价结果。\n" : "这是尾盘集合竞价结果。\n"}${digest}`;
    const redacted = settings.llmShareHoldings ? redactHoldings(auctionPrompt, holdings) : null;
    const generatedRaw = redacted
      ? await completeChat({
          model: settings.llmModel,
          system: AUCTION_PROMPT,
          user: redacted.text,
        })
      : null;
    const generated = generatedRaw && redacted ? redacted.restore(generatedRaw) : null;
    const title = phase === "open" ? "早盘集合竞价" : "尾盘集合竞价";
    const lines = [
      `${clock.label} 北京时间`,
      auction.tradeDate ? `竞价数据日期 ${auction.tradeDate}` : "竞价数据日期暂缺",
      sample ? "当前使用示例持仓，不是你的真实账户。" : "持仓来自已保存的账本或手工记录。",
      phase === "open"
        ? "这是 9:15 至 9:25 早盘集合竞价的结果观察。9:30 开盘后价格仍可能变化。"
        : "这是 14:57 至 15:00 尾盘集合竞价的结果观察。",
      "",
      generated ? `竞价观察：\n${generated}` : "竞价观察（规则）：",
      generated ? "" : digest,
      generated ? `\n原始数据：\n${digest}` : "",
      market.error ?? "",
      ledgerError ? `账本同步未完成：${ledgerError}` : "",
      "以上观察不构成投资建议，也不会下单。",
    ].filter((line) => line !== "");
    const body = lines.join("\n");
    const delivered = await deliver(settings, title, body);
    await insertAlert({
      id: `alert-${Date.now()}`,
      createdAt: new Date().toISOString(),
      kind: phase === "open" ? "auction_open" : "auction_close",
      title,
      body,
      delivered,
    });
    await pruneAlerts(200);
    const dataReady = auction.views.some((view) => view.price !== null && view.note === null);
    if (!options.manual || auctionWindow(phase, clock)) {
      if (dataReady || options.manual) await markAuction(phase, clock.date, market.error || ledgerError);
      else await markError(market.error || ledgerError || "竞价数据暂缺");
    } else if (ledgerError || market.error) {
      await markError(ledgerError || market.error || "");
    }
    return { title, body, delivered, sample, clock: clock.label, tradeDate: auction.tradeDate };
  } finally {
    auctionInFlight = false;
  }
}

export async function schedulerTick() {
  const settings = await getSettings();
  const state = await getJobState();
  const clock = shanghaiNow();
  const reportMinutes = parseReportTime(settings.dailyReportTime);

  if (settings.monitorEnabled) {
    const inWindow = !settings.tradingHoursOnly || isTradingSession(clock);
    const last = state?.last_monitor_at ? new Date(state.last_monitor_at).getTime() : 0;
    const due = Date.now() - last >= settings.monitorIntervalMinutes * 60_000;
    if (inWindow && due) await runMonitor();
  }

  if (settings.openAuctionEnabled && auctionWindow("open", clock) && state?.last_open_auction_date !== clock.date) {
    await runAuction("open");
  }
  if (settings.closeAuctionEnabled && auctionWindow("close", clock) && state?.last_close_auction_date !== clock.date) {
    await runAuction("close");
  }

  if (
    settings.dailyReportEnabled &&
    reportMinutes !== null &&
    isTradingDay(clock) &&
    clock.minutes >= reportMinutes &&
    state?.last_report_date !== clock.date
  ) {
    try {
      await runDailyReport();
    } catch (error) {
      if (!(error instanceof ReportBusyError)) throw error;
    }
  }
}
