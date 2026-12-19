import { isTradingSession, quoteSymbol, shanghaiNow } from "./market";
import type { Holding, MinutePoint, Quote, TapeView } from "./types";

const TENCENT_HEADERS = { Referer: "https://gu.qq.com/", "User-Agent": "Mozilla/5.0" };
const SINA_HEADERS = { Referer: "https://finance.sina.com.cn/", "User-Agent": "Mozilla/5.0" };

type DayBar = {
  date: string;
  close: number;
  volume: number;
  turnover: number | null;
};

type FlowRow = {
  date: string;
  mainNet: number | null;
  superNet: number | null;
};

export async function analyzeTape(
  holdings: Holding[],
  quotes: Quote[],
  index: Quote | null,
): Promise<Map<string, TapeView>> {
  const quoteMap = new Map(quotes.map((quote) => [quote.symbol, quote]));
  const symbols = [...new Set(holdings.map((holding) => quoteSymbol(holding.code, holding.market)))];
  const tapes = await mapPool(symbols, 4, async (symbol) => {
    const quote = quoteMap.get(symbol);
    if (!quote) return null;
    return buildTape(symbol, quote, index);
  });
  const result = new Map<string, TapeView>();
  for (const tape of tapes) {
    if (tape) result.set(tape.symbol, tape);
  }
  return result;
}

export function tapeDigest(holdings: Holding[], tapes: Map<string, TapeView>): string {
  return holdings
    .map((holding) => {
      const tape = tapes.get(quoteSymbol(holding.code, holding.market));
      if (!tape) return `${holding.name} ${holding.code}：盘口数据不足`;
      return [
        `${holding.name} ${holding.code}`,
        `现价相关涨跌 ${fmtPct(tape.changePct)}，昨日 ${fmtPct(tape.yesterdayChangePct)}，涨跌差 ${fmtPct(tape.changeDiff)}，相对上证 ${fmtPct(tape.vsIndex)}`,
        `成交 ${fmtHands(tape.todayVolume)}，昨日 ${fmtHands(tape.yesterdayVolume)}，量比 ${fmtNum(tape.quoteVolumeRatio)}，进度量比 ${fmtNum(tape.paceRatio)}，${tape.volumeState}`,
        `换手 ${fmtRate(tape.turnoverRate)}，昨日换手 ${fmtRate(tape.yesterdayTurnover)}`,
        `主力净流入 ${fmtMoney(tape.mainNet)}，超大单净流入 ${fmtMoney(tape.superNet)}${tape.flowDate ? `（${tape.flowDate}）` : ""}`,
        `规则意见：${tape.action}。${tape.reasons.join(" ")}`,
      ].join("\n");
    })
    .join("\n\n");
}

async function buildTape(symbol: string, quote: Quote, index: Quote | null): Promise<TapeView> {
  const [bars, curves, flow] = await Promise.all([
    fetchDaily(symbol),
    fetchCurves(symbol),
    fetchFlow(symbol),
  ]);
  const today = bars.at(-1) ?? null;
  const yesterday = bars.length >= 2 ? bars.at(-2) ?? null : null;
  const beforeYesterday = bars.length >= 3 ? bars.at(-3) ?? null : null;
  const todayVolume = quote.volume || today?.volume || 0;
  const yesterdayVolume = yesterday?.volume ?? null;
  const volumeRatio =
    yesterdayVolume && yesterdayVolume > 0 ? todayVolume / yesterdayVolume : null;
  const paceRatio = paceVolumeRatio(todayVolume, yesterdayVolume);
  const yesterdayChangePct =
    yesterday && beforeYesterday && beforeYesterday.close > 0
      ? ((yesterday.close - beforeYesterday.close) / beforeYesterday.close) * 100
      : null;
  const changeDiff =
    yesterdayChangePct === null ? null : quote.changePct - yesterdayChangePct;
  const vsIndex = index ? quote.changePct - index.changePct : null;
  const volumeState = classifyVolume(paceRatio ?? volumeRatio ?? quote.volumeRatio);
  const judgment = judge({
    changePct: quote.changePct,
    changeDiff,
    vsIndex,
    volumeState,
    paceRatio,
    turnoverRate: quote.turnoverRate,
    yesterdayTurnover: yesterday?.turnover ?? null,
    mainNet: flow?.mainNet ?? null,
    superNet: flow?.superNet ?? null,
    amountWan: quote.amount,
  });
  const notes = [
    bars.length === 0 ? "日线暂缺" : null,
    curves.today.length === 0 ? "分时暂缺" : null,
    flow ? null : "主力资金暂缺",
  ].filter(Boolean);
  return {
    symbol,
    todayVolume,
    yesterdayVolume,
    volumeRatio,
    paceRatio,
    quoteVolumeRatio: quote.volumeRatio,
    turnoverRate: quote.turnoverRate,
    yesterdayTurnover: yesterday?.turnover ?? null,
    changePct: quote.changePct,
    yesterdayChangePct,
    changeDiff,
    vsIndex,
    mainNet: flow?.mainNet ?? null,
    superNet: flow?.superNet ?? null,
    flowDate: flow?.date ?? null,
    volumeState,
    action: judgment.action,
    reasons: judgment.reasons,
    alert: judgment.alert,
    todayCurve: curves.today,
    yesterdayCurve: curves.yesterday,
    dataNote: notes.length > 0 ? notes.join("，") : null,
  };
}

function judge(input: {
  changePct: number;
  changeDiff: number | null;
  vsIndex: number | null;
  volumeState: TapeView["volumeState"];
  paceRatio: number | null;
  turnoverRate: number | null;
  yesterdayTurnover: number | null;
  mainNet: number | null;
  superNet: number | null;
  amountWan: number;
}): { action: string; reasons: string[]; alert: boolean } {
  const reasons: string[] = [];
  const amountYuan = input.amountWan * 10000;
  const superShare =
    input.superNet !== null && amountYuan > 0 ? input.superNet / amountYuan : null;
  const mainIn = (input.superNet ?? input.mainNet ?? 0) > 0;
  const mainOut = (input.superNet ?? input.mainNet ?? 0) < 0;
  const heavyFlow =
    (input.superNet !== null && Math.abs(input.superNet) >= 30_000_000) ||
    (superShare !== null && Math.abs(superShare) >= 0.08);

  if (input.volumeState === "放量") reasons.push("成交相对昨日同期放大。");
  if (input.volumeState === "缩量") reasons.push("成交相对昨日同期缩小。");
  if (input.changeDiff !== null) {
    reasons.push(
      input.changeDiff >= 0
        ? `今日涨跌比昨日强 ${input.changeDiff.toFixed(2)} 个百分点。`
        : `今日涨跌比昨日弱 ${Math.abs(input.changeDiff).toFixed(2)} 个百分点。`,
    );
  }
  if (input.vsIndex !== null) {
    reasons.push(
      input.vsIndex >= 0
        ? `强于上证 ${input.vsIndex.toFixed(2)} 个百分点。`
        : `弱于上证 ${Math.abs(input.vsIndex).toFixed(2)} 个百分点。`,
    );
  }
  if (input.turnoverRate !== null && input.yesterdayTurnover !== null) {
    reasons.push(
      input.turnoverRate > input.yesterdayTurnover
        ? "换手高于昨日。"
        : "换手没有超过昨日。",
    );
  }
  if (input.superNet !== null) {
    reasons.push(input.superNet >= 0 ? "超大单净流入。" : "超大单净流出。");
  } else if (input.mainNet !== null) {
    reasons.push(input.mainNet >= 0 ? "主力净流入。" : "主力净流出。");
  }

  let action = "持有观察";
  if (input.volumeState === "放量" && input.changePct <= -2 && mainOut) {
    action = "减仓警惕";
    reasons.push("放量下跌且大单流出，先控制回撤，不急着补仓。");
  } else if (input.volumeState === "放量" && input.changePct >= 3 && mainIn) {
    action = "不宜追高";
    reasons.push("放量上涨且大单流入，趋势偏强，已有仓位以持有为主。");
  } else if (input.volumeState === "缩量" && input.changePct > 0) {
    action = "等待确认";
    reasons.push("缩量上涨，动能一般，等放量或回踩后再判断。");
  } else if (input.volumeState === "缩量" && input.changePct < 0) {
    action = "持有观察";
    reasons.push("缩量下跌，抛压暂时不大，先看能否止跌。");
  } else if (heavyFlow && mainOut && input.changePct < 0) {
    action = "减仓警惕";
    reasons.push("大单流出和价格下跌同时出现。");
  } else if ((input.turnoverRate ?? 0) >= 8 && Math.abs(input.changePct) >= 3) {
    action = "等待确认";
    reasons.push("换手偏高，分歧加大，先看下一阶段能否站稳。");
  } else if (input.volumeState === "放量") {
    action = "等待确认";
    reasons.push("成交已经放大，但价格方向还不明确，先看放量是流入还是流出。");
  } else {
    reasons.push("量价和资金没有形成同一方向的强信号。");
  }

  const alert =
    Math.abs(input.changePct) >= 3 ||
    input.volumeState === "放量" ||
    heavyFlow ||
    (input.paceRatio !== null && input.paceRatio >= 2);
  return { action, reasons, alert };
}

function classifyVolume(ratio: number | null): TapeView["volumeState"] {
  if (ratio === null || !Number.isFinite(ratio)) return "未知";
  if (ratio >= 1.5) return "放量";
  if (ratio <= 0.7) return "缩量";
  return "平量";
}

function paceVolumeRatio(todayVolume: number, yesterdayVolume: number | null): number | null {
  if (!yesterdayVolume || yesterdayVolume <= 0 || todayVolume <= 0) return null;
  const clock = shanghaiNow();
  if (!isTradingSession(clock)) return todayVolume / yesterdayVolume;
  const elapsed = sessionElapsed(clock.minutes);
  if (elapsed <= 0) return null;
  const expected = yesterdayVolume * (elapsed / 240);
  if (expected <= 0) return null;
  return todayVolume / expected;
}

function sessionElapsed(minutes: number): number {
  if (minutes < 9 * 60 + 30) return 0;
  if (minutes <= 11 * 60 + 30) return minutes - (9 * 60 + 30);
  if (minutes < 13 * 60) return 120;
  if (minutes <= 15 * 60) return 120 + (minutes - 13 * 60);
  return 240;
}

async function fetchDaily(symbol: string): Promise<DayBar[]> {
  if (!safeSymbol(symbol)) return [];
  const data = await getJson(
    `https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get?param=${symbol},day,,,5,qfq`,
    TENCENT_HEADERS,
  );
  const rows = (((data as { data?: Record<string, { qfqday?: unknown[]; day?: unknown[] }> })?.data ?? {})[symbol]
    ?.qfqday ??
    ((data as { data?: Record<string, { day?: unknown[] }> })?.data ?? {})[symbol]?.day ??
    []) as unknown[];
  return rows
    .map((row) => {
      if (!Array.isArray(row) || row.length < 6) return null;
      const close = Number(row[2]);
      const volume = Number(row[5]);
      if (!Number.isFinite(close) || !Number.isFinite(volume)) return null;
      return {
        date: String(row[0]),
        close,
        volume,
        turnover: row.length > 7 ? finite(row[7]) : null,
      };
    })
    .filter((row): row is DayBar => row !== null);
}

async function fetchCurves(symbol: string): Promise<{ today: MinutePoint[]; yesterday: MinutePoint[] }> {
  if (!safeSymbol(symbol)) return { today: [], yesterday: [] };
  const data = await getJson(
    `https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${symbol}`,
    TENCENT_HEADERS,
  );
  const days = (((data as { data?: Record<string, { data?: { date?: string; data?: string[] }[] }> })?.data ?? {})[
    symbol
  ]?.data ?? []) as { date?: string; data?: string[] }[];
  const parsed = days
    .map((day) => ({
      date: day.date ?? "",
      points: parseMinutes(day.data ?? []),
    }))
    .filter((day) => day.points.length > 0);
  return {
    today: parsed[0]?.points ?? [],
    yesterday: parsed[1]?.points ?? [],
  };
}

async function fetchFlow(symbol: string): Promise<FlowRow | null> {
  if (!safeSymbol(symbol)) return null;
  const data = await getJson(
    `https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_qsfx_zjlrqs?page=1&num=1&sort=opendate&asc=0&daima=${symbol}`,
    SINA_HEADERS,
  );
  const row = Array.isArray(data) ? data[0] : null;
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  return {
    date: String(record.opendate ?? ""),
    mainNet: finite(record.netamount),
    superNet: finite(record.r0_net),
  };
}

function parseMinutes(rows: string[]): MinutePoint[] {
  const points: MinutePoint[] = [];
  let previous = 0;
  for (const row of rows) {
    const [time, priceText, volumeText] = row.split(" ");
    const price = Number(priceText);
    const cumulative = Number(volumeText);
    if (!time || !Number.isFinite(price) || !Number.isFinite(cumulative)) continue;
    const volume = Math.max(0, cumulative - previous);
    previous = cumulative;
    points.push({
      time: `${time.slice(0, 2)}:${time.slice(2)}`,
      price,
      volume,
    });
  }
  return points;
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  try {
    const response = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const text = await response.text();
    const jsonText = text.includes("=") && !text.trim().startsWith("{") && !text.trim().startsWith("[")
      ? text.slice(text.indexOf("=") + 1)
      : text;
    return JSON.parse(jsonText);
  } catch {
    return null;
  }
}

function safeSymbol(symbol: string): boolean {
  return /^(sh|sz|bj)\d{6}$/.test(symbol);
}

function finite(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const result: R[] = [];
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      result[current] = await fn(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return result;
}

function fmtPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "暂缺";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function fmtRate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "暂缺";
  return `${value.toFixed(2)}%`;
}

function fmtNum(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "暂缺";
  return value.toFixed(2);
}

function fmtHands(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "暂缺";
  return `${value.toLocaleString("zh-CN", { maximumFractionDigits: 0 })} 手`;
}

function fmtMoney(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "暂缺";
  const wan = value / 10000;
  if (Math.abs(wan) >= 10000) return `${(wan / 10000).toFixed(2)} 亿元`;
  return `${wan.toFixed(0)} 万元`;
}
