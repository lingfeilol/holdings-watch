import { marketBenchmark, quoteSymbol, shanghaiNow } from "./market";
import { analyzeSectors } from "./sector";
import type { Holding, MinutePoint, Quote, TapeSignal, TapeView } from "./types";
import { isTradingSession } from "./market";

const TENCENT_HEADERS = { Referer: "https://gu.qq.com/", "User-Agent": "Mozilla/5.0" };

type DayBar = {
  date: string;
  close: number;
  volume: number;
  turnover: number | null;
};

const tapeCache = globalThis as unknown as {
  tapeMemo?: { key: string; at: number; value: Map<string, TapeView> };
};

export async function analyzeTape(
  holdings: Holding[],
  quotes: Quote[],
  indices: Quote[],
): Promise<Map<string, TapeView>> {
  const quoteMap = new Map(quotes.map((quote) => [quote.symbol, quote]));
  const indexMap = new Map(indices.map((quote) => [quote.symbol, quote]));
  const shanghai = indexMap.get("sh000001") ?? null;
  const symbols = [...new Set(holdings.map((holding) => quoteSymbol(holding.code, holding.market)))];
  const cacheKey = `${symbols.join(",")}|${quotes.map((quote) => `${quote.symbol}:${quote.price}`).join(",")}`;
  const cached = tapeCache.tapeMemo;
  if (cached && cached.key === cacheKey && Date.now() - cached.at < 15000) return cached.value;

  const holdingBySymbol = new Map(holdings.map((holding) => [quoteSymbol(holding.code, holding.market), holding]));
  const tapes = await mapPool(symbols, 4, async (symbol) => {
    const quote = quoteMap.get(symbol);
    const holding = holdingBySymbol.get(symbol);
    if (!quote || !holding) return null;
    const benchmark = marketBenchmark(holding.code, holding.market);
    return buildTape(symbol, holding, quote, shanghai, indexMap.get(benchmark.symbol) ?? null, benchmark.name);
  });
  const result = new Map<string, TapeView>();
  for (const tape of tapes) {
    if (tape) result.set(tape.symbol, tape);
  }

  const sectors = await analyzeSectors(
    holdings.map((holding) => {
      const symbol = quoteSymbol(holding.code, holding.market);
      const tape = result.get(symbol);
      return {
        symbol,
        code: holding.code,
        changePct: tape?.changePct ?? 0,
        vsShanghai: tape?.vsShanghai ?? null,
        shanghaiChangePct: shanghai?.changePct ?? null,
      };
    }),
    shanghaiNow().date,
  );
  for (const [symbol, tape] of result) {
    const sector = sectors.get(symbol);
    if (!sector) continue;
    tape.industryName = sector.industryName;
    tape.followBoard = sector.followBoard;
    tape.followBoardChangePct = sector.followBoardChangePct;
    tape.boardLeader = sector.boardLeader;
    tape.boardLeaderChangePct = sector.boardLeaderChangePct;
    tape.resonance = sector.resonance;
    if (sector.resonance) tape.reasons.push(sector.resonance);
  }
  tapeCache.tapeMemo = { key: cacheKey, at: Date.now(), value: result };
  return result;
}

export function tapeDigest(holdings: Holding[], tapes: Map<string, TapeView>): string {
  return holdings
    .map((holding) => {
      const tape = tapes.get(quoteSymbol(holding.code, holding.market));
      if (!tape) return `${holding.name} ${holding.code}：盘口数据不足`;
      return [
        `${holding.name} ${holding.code}`,
        `现价相关涨跌 ${fmtPct(tape.changePct)}，昨日 ${fmtPct(tape.yesterdayChangePct)}，涨跌差 ${fmtPct(tape.changeDiff)}，相对上证 ${fmtPct(tape.vsShanghai)}，相对${tape.marketIndexName} ${fmtPct(tape.vsMarket)}`,
        `成交 ${fmtHands(tape.todayVolume)}，昨日 ${fmtHands(tape.yesterdayVolume)}，量比 ${fmtNum(tape.quoteVolumeRatio)}，进度量比 ${fmtNum(tape.paceRatio)}，${tape.volumeState}`,
        `换手 ${fmtRate(tape.turnoverRate)}，昨日换手 ${fmtRate(tape.yesterdayTurnover)}`,
        `五日线 ${fmtNum(tape.ma5)}，十日线 ${fmtNum(tape.ma10)}`,
        `所属 ${tape.industryName ?? "暂缺"}，当前跟随 ${tape.followBoard ?? "暂缺"} ${fmtPct(tape.followBoardChangePct)}，龙头 ${tape.boardLeader ?? "暂缺"} ${fmtPct(tape.boardLeaderChangePct)}`,
        tape.resonance ?? "板块共振暂缺",
        `规则意见：${tape.action}。${tape.reasons.join(" ")}`,
      ].join("\n");
    })
    .join("\n\n");
}

async function buildTape(
  symbol: string,
  holding: Holding,
  quote: Quote,
  shanghai: Quote | null,
  marketIndex: Quote | null,
  marketIndexName: string,
): Promise<TapeView> {
  const [bars, curves] = await Promise.all([fetchDaily(symbol), fetchCurves(symbol)]);
  const today = bars.at(-1) ?? null;
  const yesterday = bars.length >= 2 ? bars.at(-2) ?? null : null;
  const beforeYesterday = bars.length >= 3 ? bars.at(-3) ?? null : null;
  const todayVolume = quote.volume || today?.volume || 0;
  const yesterdayVolume = yesterday?.volume ?? null;
  const volumeRatio = yesterdayVolume && yesterdayVolume > 0 ? todayVolume / yesterdayVolume : null;
  const paceRatio = paceVolumeRatio(todayVolume, yesterdayVolume);
  const yesterdayChangePct =
    yesterday && beforeYesterday && beforeYesterday.close > 0
      ? ((yesterday.close - beforeYesterday.close) / beforeYesterday.close) * 100
      : null;
  const changeDiff = yesterdayChangePct === null ? null : quote.changePct - yesterdayChangePct;
  const vsShanghai = shanghai ? quote.changePct - shanghai.changePct : null;
  const vsMarket = marketIndex ? quote.changePct - marketIndex.changePct : null;
  const volumeState = classifyVolume(paceRatio ?? volumeRatio ?? quote.volumeRatio);
  const averages = movingAverages(bars, quote.price, shanghaiNow().date);
  const judgment = judge({
    price: quote.price,
    prevClose: quote.prevClose,
    costPrice: holding.costPrice,
    changePct: quote.changePct,
    changeDiff,
    vsShanghai,
    volumeState,
    paceRatio,
    turnoverRate: quote.turnoverRate,
    yesterdayTurnover: yesterday?.turnover ?? null,
    ma5: averages.ma5,
    ma10: averages.ma10,
    prevMa5: averages.prevMa5,
    prevMa10: averages.prevMa10,
  });
  const notes = [bars.length === 0 ? "日线暂缺" : null, curves.today.length === 0 ? "分时暂缺" : null].filter(Boolean);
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
    vsIndex: vsShanghai,
    volumeState,
    action: judgment.action,
    reasons: judgment.reasons,
    alert: judgment.alert,
    todayCurve: curves.today,
    yesterdayCurve: curves.yesterday,
    dataNote: notes.length > 0 ? notes.join("，") : null,
    ma5: averages.ma5,
    ma10: averages.ma10,
    vsShanghai,
    marketIndexName,
    vsMarket,
    industryName: null,
    followBoard: null,
    followBoardChangePct: null,
    boardLeader: null,
    boardLeaderChangePct: null,
    resonance: null,
    signals: judgment.signals,
  };
}

function movingAverages(bars: DayBar[], price: number, today: string): {
  ma5: number | null;
  ma10: number | null;
  prevMa5: number | null;
  prevMa10: number | null;
} {
  const closes = bars.map((bar) => bar.close);
  if (closes.length === 0 || price <= 0) return { ma5: null, ma10: null, prevMa5: null, prevMa10: null };
  const last = bars.at(-1);
  const clock = shanghaiNow();
  const series =
    last?.date === today
      ? [...closes.slice(0, -1), price]
      : isTradingSession(clock)
        ? [...closes, price]
        : closes;
  const previous = last?.date === today || !isTradingSession(clock) ? closes.slice(0, -1) : closes;
  return {
    ma5: average(series, 5),
    ma10: average(series, 10),
    prevMa5: average(previous, 5),
    prevMa10: average(previous, 10),
  };
}

function average(values: number[], window: number): number | null {
  if (values.length < window) return null;
  const slice = values.slice(-window);
  return slice.reduce((sum, value) => sum + value, 0) / window;
}

function judge(input: {
  price: number;
  prevClose: number;
  costPrice: number | null;
  changePct: number;
  changeDiff: number | null;
  vsShanghai: number | null;
  volumeState: TapeView["volumeState"];
  paceRatio: number | null;
  turnoverRate: number | null;
  yesterdayTurnover: number | null;
  ma5: number | null;
  ma10: number | null;
  prevMa5: number | null;
  prevMa10: number | null;
}): { action: string; reasons: string[]; alert: boolean; signals: TapeSignal[] } {
  const reasons: string[] = [];
  const signals: TapeSignal[] = [];

  if (input.volumeState === "放量") reasons.push("成交相对昨日同期放大。");
  if (input.volumeState === "缩量") reasons.push("成交相对昨日同期缩小。");
  if (input.changeDiff !== null) {
    reasons.push(
      input.changeDiff >= 0
        ? `今日涨跌比昨日强 ${input.changeDiff.toFixed(2)} 个百分点。`
        : `今日涨跌比昨日弱 ${Math.abs(input.changeDiff).toFixed(2)} 个百分点。`,
    );
  }
  if (input.vsShanghai !== null) {
    reasons.push(
      input.vsShanghai >= 0
        ? `强于上证 ${input.vsShanghai.toFixed(2)} 个百分点。`
        : `弱于上证 ${Math.abs(input.vsShanghai).toFixed(2)} 个百分点。`,
    );
  }
  if (input.turnoverRate !== null && input.yesterdayTurnover !== null) {
    reasons.push(input.turnoverRate > input.yesterdayTurnover ? "换手高于昨日。" : "换手没有超过昨日。");
  }
  if (input.ma5 !== null) reasons.push(`现价相对五日线 ${input.price >= input.ma5 ? "在上方" : "在下方"}。`);
  if (input.ma10 !== null) reasons.push(`现价相对十日线 ${input.price >= input.ma10 ? "在上方" : "在下方"}。`);

  let action = "持有观察";
  if (input.volumeState === "放量" && input.changePct <= -2) {
    action = "减仓警惕";
    reasons.push("放量下跌，先控制回撤，不急着补仓。");
  } else if (input.volumeState === "放量" && input.changePct >= 3) {
    action = "不宜追高";
    reasons.push("放量上涨，趋势偏强，已有仓位以持有为主。");
  } else if (input.volumeState === "缩量" && input.changePct > 0) {
    action = "等待确认";
    reasons.push("缩量上涨，动能一般，等放量或回踩后再判断。");
  } else if (input.volumeState === "缩量" && input.changePct < 0) {
    action = "持有观察";
    reasons.push("缩量下跌，抛压暂时不大，先看能否止跌。");
  } else if ((input.turnoverRate ?? 0) >= 8 && Math.abs(input.changePct) >= 3) {
    action = "等待确认";
    reasons.push("换手偏高，分歧加大，先看下一阶段能否站稳。");
  } else if (input.volumeState === "放量") {
    action = "等待确认";
    reasons.push("成交已经放大，但价格方向还不明确。");
  } else {
    reasons.push("量价没有形成同一方向的强信号。");
  }

  if (Math.abs(input.changePct) >= 0.5) {
    signals.push({
      key: input.changePct >= 0 ? "change_up" : "change_down",
      severity: Math.abs(input.changePct),
      label: `涨跌 ${input.changePct.toFixed(2)}%`,
    });
  }
  if (input.volumeState === "放量" || (input.paceRatio !== null && input.paceRatio >= 2)) {
    signals.push({
      key: "volume_expand",
      severity: input.paceRatio ?? 1.5,
      label: "放量",
    });
  }
  if (input.costPrice && input.costPrice > 0) {
    if (input.prevClose >= input.costPrice && input.price < input.costPrice) {
      signals.push({ key: "cost_break_down", severity: ((input.costPrice - input.price) / input.costPrice) * 100, label: "跌破成本" });
      reasons.push("价格跌破成本线。");
    } else if (input.prevClose < input.costPrice && input.price >= input.costPrice) {
      signals.push({ key: "cost_break_up", severity: ((input.price - input.costPrice) / input.costPrice) * 100, label: "站上成本" });
      reasons.push("价格重新站上成本线。");
    } else if (input.price < input.costPrice) {
      signals.push({
        key: "cost_below",
        severity: ((input.costPrice - input.price) / input.costPrice) * 100,
        label: "仍在成本下方",
      });
    }
  }
  pushCross(signals, reasons, "ma5", "五日线", input.prevClose, input.price, input.prevMa5, input.ma5);
  pushCross(signals, reasons, "ma10", "十日线", input.prevClose, input.price, input.prevMa10, input.ma10);

  return { action, reasons, alert: signals.length > 0, signals };
}

function pushCross(
  signals: TapeSignal[],
  reasons: string[],
  prefix: string,
  label: string,
  prevClose: number,
  price: number,
  prevMa: number | null,
  ma: number | null,
) {
  if (prevMa === null || ma === null || prevClose <= 0) return;
  if (prevClose >= prevMa && price < ma) {
    signals.push({ key: `${prefix}_down`, severity: ((ma - price) / ma) * 100, label: `跌破${label}` });
    reasons.push(`价格跌破${label}。`);
  } else if (prevClose < prevMa && price >= ma) {
    signals.push({ key: `${prefix}_up`, severity: ((price - ma) / ma) * 100, label: `站上${label}` });
    reasons.push(`价格站上${label}。`);
  }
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
    `https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get?param=${symbol},day,,,20,qfq`,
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
