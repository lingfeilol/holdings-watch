import { llmBaseUrl, llmModel } from "./llm";
import { isTradingDay, isTradingSession, parseReportTime, quoteSymbol, shanghaiNow } from "./market";
import { deliver } from "./notify";
import { fetchQuotes } from "./quotes";
import {
  activeHoldings,
  brokerConnected,
  getJobState,
  getSettings,
  insertAlert,
  insertReport,
  latestReportAt,
  markError,
  markMonitor,
  markReport,
  pruneReports,
  replaceTzzbHoldings,
} from "./store";
import { syncLedgerHoldings } from "./tzzb";
import type { Holding, Quote } from "./types";

function money(value: number): string {
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function pct(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function lineFor(holding: Holding, quote: Quote | undefined): string {
  if (!quote) return `${holding.name} ${holding.code}：暂无行情`;
  const value = quote.price * holding.shares;
  const cost = holding.costPrice ? `，成本 ${holding.costPrice.toFixed(2)}` : "";
  return `${holding.name} ${holding.code}  ${quote.price.toFixed(2)}  ${pct(quote.changePct)}  市值 ${money(value)}${cost}`;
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

export async function runMonitor(options: { manual?: boolean; notify?: boolean } = {}) {
  const settings = await getSettings();
  const clock = shanghaiNow();
  const ledgerError = await refreshLedgerIfConnected();
  const { holdings, sample } = await activeHoldings();
  const market = await fetchQuotes(holdings);
  const bySymbol = new Map(market.quotes.map((quote) => [quote.symbol, quote]));
  const quoteOf = (holding: Holding) => bySymbol.get(quoteSymbol(holding.code, holding.market));
  const movers = holdings
    .map((holding) => ({ holding, quote: quoteOf(holding) }))
    .filter((item) => item.quote && Math.abs(item.quote.changePct) >= settings.alertChangePct);

  const indexText = market.index
    ? `上证指数 ${market.index.price.toFixed(2)}，${pct(market.index.changePct)}`
    : "上证指数暂不可用";
  const lines = [
    `${clock.label} 北京时间`,
    sample ? "当前使用示例持仓，不是你的真实账户。" : "持仓来自已保存的账本或手工记录。",
    indexText,
    ...holdings.map((holding) => lineFor(holding, quoteOf(holding))),
  ];
  if (movers.length > 0) {
    lines.push(
      `达到 ${settings.alertChangePct}% 阈值：${movers
        .map((item) => `${item.holding.name} ${pct(item.quote!.changePct)}`)
        .join("，")}`,
    );
  } else {
    lines.push(`没有持仓达到 ${settings.alertChangePct}% 的涨跌阈值。`);
  }
  if (market.error) lines.push(market.error);
  if (ledgerError) lines.push(`账本同步未完成：${ledgerError}`);

  const shouldNotify =
    options.notify !== false &&
    (options.manual || movers.length > 0 || settings.sendQuietDigest);
  const title = movers.length > 0 ? "持股异动提醒" : "持股巡检";
  const body = lines.join("\n");
  const delivered = shouldNotify ? await deliver(settings, title, body) : "本次未推送";
  const summary = `${holdings.length} 只持仓，${movers.length} 只触及阈值`;
  await insertAlert({
    id: `alert-${Date.now()}`,
    createdAt: new Date().toISOString(),
    kind: movers.length > 0 ? "move" : "digest",
    title,
    body,
    delivered,
  });
  await markMonitor(summary, market.error || ledgerError);
  return { title, body, delivered, summary, sample, clock: clock.label };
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

async function llmReport(base: string, settings: { llmModel: string }): Promise<string | null> {
  const key = process.env.LLM_API_KEY?.trim();
  if (!key) return null;
  const baseUrl = llmBaseUrl();
  if (!baseUrl) return null;
  const model = llmModel(settings.llmModel);
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          {
            role: "system",
            content:
              "你是A股持仓复盘助手。只能使用用户给出的数字，不要编造价格、新闻或财务数据。输出中文，包含：今日风向、相对成本、集中度、明日观察点。明确说明不构成投资建议。",
          },
          { role: "user", content: base },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  }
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
    const base = ruleReport(holdings, quotes, market.index, sample);
    const generated = await llmReport(base, settings);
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
