import { quoteSymbol, type AuctionPhase } from "./market";
import type { Holding, Quote } from "./types";

const EASTMONEY_HEADERS = {
  Referer: "https://quote.eastmoney.com/",
  "User-Agent": "Mozilla/5.0",
};
const TENCENT_HEADERS = { Referer: "https://gu.qq.com/", "User-Agent": "Mozilla/5.0" };

type TrendPoint = {
  date: string;
  time: string;
  close: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
};

type DayBar = {
  date: string;
  close: number;
};

export type AuctionStockView = {
  symbol: string;
  name: string;
  code: string;
  tradeDate: string | null;
  price: number | null;
  prevClose: number | null;
  changePct: number | null;
  volume: number | null;
  yesterdayVolume: number | null;
  amount: number | null;
  pathHigh: number | null;
  pathLow: number | null;
  priceAt920: number | null;
  referencePrice: number | null;
  auctionMovePct: number | null;
  ma5: number | null;
  ma10: number | null;
  costPrice: number | null;
  vsShanghai: number | null;
  action: string;
  reasons: string[];
  note: string | null;
};

export async function analyzeAuction(
  phase: AuctionPhase,
  holdings: Holding[],
  quotes: Quote[],
  index: Quote | null,
): Promise<{ views: AuctionStockView[]; indexLine: string; tradeDate: string | null }> {
  const quoteMap = new Map(quotes.map((quote) => [quote.symbol, quote]));
  const indexTrends = await fetchAuctionDay("1.000001");
  const indexView = summarizeIndex(phase, indexTrends, index);
  const views = await mapPool(holdings, 3, async (holding) => {
    const symbol = quoteSymbol(holding.code, holding.market);
    const quote = quoteMap.get(symbol);
    const id = secid(holding);
    const [trends, history, bars] = await Promise.all([fetchAuctionDay(id), fetchRecentDays(id), loadDaily(symbol)]);
    return buildView(phase, holding, quote, trends, history, bars, indexView.changePct);
  });
  const tradeDate = views.find((view) => view.tradeDate)?.tradeDate ?? indexView.tradeDate;
  return { views, indexLine: indexView.line, tradeDate };
}

export function auctionDigest(phase: AuctionPhase, views: AuctionStockView[], indexLine: string): string {
  const up = views.filter((view) => (view.changePct ?? 0) > 0.05).length;
  const down = views.filter((view) => (view.changePct ?? 0) < -0.05).length;
  const flat = views.length - up - down;
  const lines = [
    indexLine,
    phase === "open"
      ? `持仓竞价：高开 ${up} 只，低开 ${down} 只，平开 ${flat} 只。`
      : `持仓收盘：上涨 ${up} 只，下跌 ${down} 只，平盘 ${flat} 只。`,
    "",
    ...views.map((view) => formatView(phase, view)),
  ];
  return lines.join("\n");
}

function formatView(phase: AuctionPhase, view: AuctionStockView): string {
  if (view.price === null) return `${view.name} ${view.code}：${view.note ?? "竞价数据不足"}`;
  const rows = [
    `${view.name} ${view.code}`,
    phase === "open"
      ? `竞价结果 ${view.price.toFixed(2)}，相对昨收 ${fmtPct(view.changePct)}，竞价成交 ${fmtHands(view.volume)}，昨日竞价 ${fmtHands(view.yesterdayVolume)}`
      : `收盘 ${view.price.toFixed(2)}，相对昨收 ${fmtPct(view.changePct)}，尾盘竞价前 ${fmtNum(view.referencePrice)}，竞价变动 ${fmtPct(view.auctionMovePct)}，竞价成交 ${fmtHands(view.volume)}`,
  ];
  if (phase === "open") {
    rows.push(
      `竞价过程：9:20 ${fmtNum(view.priceAt920)}，区间 ${fmtNum(view.pathLow)} 至 ${fmtNum(view.pathHigh)}`,
    );
  }
  rows.push(
    `五日线 ${fmtNum(view.ma5)}，十日线 ${fmtNum(view.ma10)}，成本 ${fmtNum(view.costPrice)}，相对上证 ${fmtPct(view.vsShanghai)}`,
  );
  rows.push(`规则意见：${view.action}。${view.reasons.join(" ")}`);
  if (view.note) rows.push(view.note);
  return rows.join("\n");
}

function buildView(
  phase: AuctionPhase,
  holding: Holding,
  quote: Quote | undefined,
  trends: TrendPoint[],
  history: TrendPoint[],
  bars: DayBar[],
  indexChangePct: number | null,
): AuctionStockView {
  const tradeDate = trends.at(-1)?.date ?? history.at(-1)?.date ?? null;
  const today = trends.length > 0 ? trends : history.filter((point) => point.date === tradeDate);
  const historyDates = [...new Set(history.map((point) => point.date))].sort();
  const yesterdayDate = historyDates.filter((date) => date !== tradeDate).at(-1) ?? null;
  const yesterday = yesterdayDate ? history.filter((point) => point.date === yesterdayDate) : [];
  const snapshot = phase === "open" ? openSnapshot(today) : closeSnapshot(today);
  const yesterdayOpen = phase === "open" ? previousOpenVolume(yesterday) : closeSnapshot(yesterday);
  const price = snapshot.price ?? (phase === "open" ? quote?.open ?? null : quote?.price ?? null);
  const prevClose = quote?.prevClose ?? null;
  const changePct =
    price !== null && prevClose && prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : quote?.changePct ?? null;
  const averages = movingAverages(bars, price, tradeDate);
  const vsShanghai = changePct !== null && indexChangePct !== null ? changePct - indexChangePct : null;
  const judgment = judge(phase, {
    price,
    prevClose,
    changePct,
    volume: snapshot.volume,
    yesterdayVolume: yesterdayOpen.volume,
    priceAt920: snapshot.priceAt920,
    pathHigh: snapshot.pathHigh,
    referencePrice: snapshot.referencePrice,
    auctionMovePct: snapshot.auctionMovePct,
    ma5: averages.ma5,
    ma10: averages.ma10,
    costPrice: holding.costPrice,
    vsShanghai,
  });
  const notes = [
    snapshot.price === null ? "竞价分时暂缺，先用最新报价" : null,
    snapshot.incomplete ? "这一阶段的竞价结果还没出来" : null,
  ].filter(Boolean);
  return {
    symbol: quoteSymbol(holding.code, holding.market),
    name: holding.name,
    code: holding.code,
    tradeDate,
    price,
    prevClose,
    changePct,
    volume: snapshot.volume,
    yesterdayVolume: yesterdayOpen.volume,
    amount: snapshot.amount,
    pathHigh: snapshot.pathHigh,
    pathLow: snapshot.pathLow,
    priceAt920: snapshot.priceAt920,
    referencePrice: snapshot.referencePrice,
    auctionMovePct: snapshot.auctionMovePct,
    ma5: averages.ma5,
    ma10: averages.ma10,
    costPrice: holding.costPrice,
    vsShanghai,
    action: judgment.action,
    reasons: judgment.reasons,
    note: notes.length > 0 ? notes.join("。") : null,
  };
}

function openSnapshot(points: TrendPoint[]) {
  const window = points.filter((point) => point.time >= "09:15" && point.time <= "09:25");
  const result = points.find((point) => point.time === "09:25") ?? window.at(-1) ?? null;
  const matched = points.find((point) => point.time >= "09:25" && point.time <= "09:30" && point.volume > 0) ?? null;
  const at920 = points.find((point) => point.time === "09:20") ?? null;
  const closes = window.map((point) => point.close);
  return {
    price: result?.close ?? null,
    volume: matched?.volume ?? null,
    amount: matched?.amount ?? null,
    pathHigh: closes.length > 0 ? Math.max(...closes) : null,
    pathLow: closes.length > 0 ? Math.min(...closes) : null,
    priceAt920: at920?.close ?? null,
    referencePrice: null,
    auctionMovePct: null,
    incomplete: result === null,
  };
}

function previousOpenVolume(points: TrendPoint[]): { volume: number | null } {
  const matched = points.find((point) => point.time >= "09:25" && point.time <= "09:30" && point.volume > 0) ?? null;
  return { volume: matched?.volume ?? null };
}

function closeSnapshot(points: TrendPoint[]) {
  const reference = [...points].reverse().find((point) => point.time <= "14:56") ?? null;
  const close = points.find((point) => point.time === "15:00") ?? null;
  const price = close?.close ?? null;
  const referencePrice = reference?.close ?? null;
  const auctionMovePct =
    price !== null && referencePrice && referencePrice > 0 ? ((price - referencePrice) / referencePrice) * 100 : null;
  return {
    price,
    volume: close && close.volume > 0 ? close.volume : null,
    amount: close && close.amount > 0 ? close.amount : null,
    pathHigh: null,
    pathLow: null,
    priceAt920: null,
    referencePrice,
    auctionMovePct,
    incomplete: close === null,
  };
}

function summarizeIndex(
  phase: AuctionPhase,
  trends: TrendPoint[],
  index: Quote | null,
): { line: string; changePct: number | null; tradeDate: string | null } {
  const dates = [...new Set(trends.map((point) => point.date))].sort();
  const tradeDate = dates.at(-1) ?? null;
  const today = tradeDate ? trends.filter((point) => point.date === tradeDate) : [];
  if (phase === "open") {
    const open = index?.open ?? today.find((point) => point.time === "09:30")?.close ?? null;
    const prev = index?.prevClose ?? null;
    const changePct = open !== null && prev && prev > 0 ? ((open - prev) / prev) * 100 : null;
    if (open === null) return { line: "上证指数：开盘数据暂不可用。", changePct: null, tradeDate };
    return {
      line: `上证指数开盘 ${open.toFixed(2)}，相对昨收 ${fmtPct(changePct)}。指数分时从 9:30 开始，这里用开盘价代表早盘竞价结果。`,
      changePct,
      tradeDate,
    };
  }
  const snapshot = closeSnapshot(today);
  const price = snapshot.price ?? index?.price ?? null;
  const prev = index?.prevClose ?? null;
  const changePct = price !== null && prev && prev > 0 ? ((price - prev) / prev) * 100 : index?.changePct ?? null;
  if (price === null) return { line: "上证指数：收盘数据暂不可用。", changePct: null, tradeDate };
  return {
    line: `上证指数收盘 ${price.toFixed(2)}，相对昨收 ${fmtPct(changePct)}，尾盘竞价前 ${fmtNum(snapshot.referencePrice)}，竞价变动 ${fmtPct(snapshot.auctionMovePct)}。`,
    changePct,
    tradeDate,
  };
}

function judge(
  phase: AuctionPhase,
  input: {
    price: number | null;
    prevClose: number | null;
    changePct: number | null;
    volume: number | null;
    yesterdayVolume: number | null;
    priceAt920: number | null;
    pathHigh: number | null;
    referencePrice: number | null;
    auctionMovePct: number | null;
    ma5: number | null;
    ma10: number | null;
    costPrice: number | null;
    vsShanghai: number | null;
  },
): { action: string; reasons: string[] } {
  const reasons: string[] = [];
  if (input.price === null || input.changePct === null) {
    return { action: "持有观察", reasons: ["竞价数据不足，先观察。"] };
  }
  if (input.vsShanghai !== null) {
    reasons.push(
      input.vsShanghai >= 0
        ? `强于上证 ${input.vsShanghai.toFixed(2)} 个百分点。`
        : `弱于上证 ${Math.abs(input.vsShanghai).toFixed(2)} 个百分点。`,
    );
  }
  if (input.ma5 !== null) reasons.push(`价格相对五日线 ${input.price >= input.ma5 ? "在上方" : "在下方"}。`);
  if (input.ma10 !== null) reasons.push(`价格相对十日线 ${input.price >= input.ma10 ? "在上方" : "在下方"}。`);
  if (input.costPrice && input.costPrice > 0) {
    reasons.push(input.price >= input.costPrice ? "价格在成本上方。" : "价格在成本下方。");
  }
  const volumeRatio =
    input.volume && input.yesterdayVolume && input.yesterdayVolume > 0 ? input.volume / input.yesterdayVolume : null;
  if (volumeRatio !== null) {
    reasons.push(
      volumeRatio >= 1.5
        ? `竞价成交约为昨日的 ${volumeRatio.toFixed(2)} 倍。`
        : volumeRatio <= 0.7
          ? `竞价成交约为昨日的 ${volumeRatio.toFixed(2)} 倍，偏少。`
          : `竞价成交与昨日接近，约为 ${volumeRatio.toFixed(2)} 倍。`,
    );
  }

  if (phase === "open") {
    const faded =
      input.pathHigh !== null && input.pathHigh > 0 ? ((input.pathHigh - input.price) / input.pathHigh) * 100 : null;
    if (faded !== null && faded >= 1) reasons.push(`竞价高点回落到结果价，回落 ${faded.toFixed(2)}%。`);
    if (input.priceAt920 !== null && input.priceAt920 > 0) {
      const drift = ((input.price - input.priceAt920) / input.priceAt920) * 100;
      reasons.push(`9:20 以后竞价价格变动 ${fmtPct(drift)}。`);
    }
    if (input.costPrice && input.prevClose && input.prevClose >= input.costPrice && input.price < input.costPrice) {
      return { action: "减仓警惕", reasons: [...reasons, "竞价结果跌破成本，开盘后先看能否收回。"] };
    }
    if (input.changePct <= -2 && (volumeRatio ?? 0) >= 1.5) {
      return { action: "减仓警惕", reasons: [...reasons, "低开且竞价放量，先控制回撤。"] };
    }
    if (input.changePct >= 3) {
      return { action: "不宜追高", reasons: [...reasons, "高开幅度较大，已有仓位以观察开盘承接为主。"] };
    }
    if (faded !== null && faded >= 1.5) {
      return { action: "等待确认", reasons: [...reasons, "竞价冲高回落，等开盘后的方向确认。"] };
    }
    return { action: "持有观察", reasons: [...reasons, "竞价没有给出需要立刻处理的强信号。"] };
  }

  if (input.auctionMovePct !== null) {
    reasons.push(
      input.auctionMovePct >= 0
        ? `尾盘竞价相对 14:56 上涨 ${input.auctionMovePct.toFixed(2)}%。`
        : `尾盘竞价相对 14:56 下跌 ${Math.abs(input.auctionMovePct).toFixed(2)}%。`,
    );
  }
  if (input.costPrice && input.price < input.costPrice && (input.auctionMovePct ?? 0) <= -1) {
    return { action: "减仓警惕", reasons: [...reasons, "收盘在成本下方，且尾盘竞价继续走弱。"] };
  }
  if ((input.auctionMovePct ?? 0) <= -1) {
    return { action: "减仓警惕", reasons: [...reasons, "尾盘竞价明显回落，明天先看开盘能否止跌。"] };
  }
  if ((input.auctionMovePct ?? 0) >= 1) {
    return { action: "等待确认", reasons: [...reasons, "尾盘竞价拉升，明天先看高开后能否站稳。"] };
  }
  return { action: "持有观察", reasons: [...reasons, "尾盘竞价波动不大，按原计划观察。"] };
}

function movingAverages(bars: DayBar[], price: number | null, tradeDate: string | null): { ma5: number | null; ma10: number | null } {
  if (price === null || bars.length === 0) return { ma5: null, ma10: null };
  const closes = bars.map((bar) => bar.close);
  const last = bars.at(-1);
  const series = last && tradeDate && last.date === tradeDate ? [...closes.slice(0, -1), price] : [...closes, price];
  return { ma5: average(series, 5), ma10: average(series, 10) };
}

function average(values: number[], window: number): number | null {
  if (values.length < window) return null;
  const slice = values.slice(-window);
  return slice.reduce((sum, value) => sum + value, 0) / window;
}

async function fetchAuctionDay(id: string | null): Promise<TrendPoint[]> {
  return fetchTrends(id, 1);
}

async function fetchRecentDays(id: string | null): Promise<TrendPoint[]> {
  return fetchTrends(id, 2);
}

async function fetchTrends(id: string | null, days: 1 | 2): Promise<TrendPoint[]> {
  if (!id || !/^[01]\.\d{6}$/.test(id)) return [];
  const url =
    "https://push2his.eastmoney.com/api/qt/stock/trends2/get" +
    "?fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13" +
    "&fields2=f51,f52,f53,f54,f55,f56,f57,f58" +
    `&secid=${id}&ndays=${days}&iscr=1`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: EASTMONEY_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) continue;
      const data = (await response.json()) as { data?: { trends?: unknown } };
      const rows = Array.isArray(data.data?.trends) ? data.data.trends : [];
      const points = rows.map(parseTrend).filter((point): point is TrendPoint => point !== null);
      if (points.length > 0) return points;
    } catch {
      // 东方财富分时偶发断开，短重试后再放弃。
    }
  }
  return [];
}

function parseTrend(row: unknown): TrendPoint | null {
  if (typeof row !== "string") return null;
  const parts = row.split(",");
  if (parts.length < 7) return null;
  const stamp = parts[0] ?? "";
  const close = Number(parts[2]);
  const high = Number(parts[3]);
  const low = Number(parts[4]);
  const volume = Number(parts[5]);
  const amount = Number(parts[6]);
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(stamp) || !Number.isFinite(close) || close <= 0) return null;
  return {
    date: stamp.slice(0, 10),
    time: stamp.slice(11, 16),
    close,
    high: Number.isFinite(high) ? high : close,
    low: Number.isFinite(low) ? low : close,
    volume: Number.isFinite(volume) ? volume : 0,
    amount: Number.isFinite(amount) ? amount : 0,
  };
}

async function loadDaily(symbol: string): Promise<DayBar[]> {
  if (!/^(sh|sz|bj)\d{6}$/.test(symbol)) return [];
  try {
    const response = await fetch(
      `https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get?param=${symbol},day,,,20,qfq`,
      { headers: TENCENT_HEADERS, cache: "no-store", signal: AbortSignal.timeout(12000) },
    );
    if (!response.ok) return [];
    const data = (await response.json()) as { data?: Record<string, { qfqday?: unknown[]; day?: unknown[] }> };
    const rows = data.data?.[symbol]?.qfqday ?? data.data?.[symbol]?.day ?? [];
    return rows
      .map((row) => {
        if (!Array.isArray(row) || row.length < 3) return null;
        const close = Number(row[2]);
        if (!Number.isFinite(close)) return null;
        return { date: String(row[0]), close };
      })
      .filter((row): row is DayBar => row !== null);
  } catch {
    return [];
  }
}

function secid(holding: Holding): string | null {
  if (!/^\d{6}$/.test(holding.code)) return null;
  if (holding.market === "sh") return `1.${holding.code}`;
  if (holding.market === "sz" || holding.market === "bj") return `0.${holding.code}`;
  return null;
}

async function mapPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const result: R[] = [];
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      result[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return result;
}

function fmtPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function fmtNum(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toFixed(2);
}

function fmtHands(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${Math.round(value).toLocaleString("zh-CN")} 手`;
}
