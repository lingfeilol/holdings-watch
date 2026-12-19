const HOLIDAYS_2026 = new Set([
  "2026-01-01",
  "2026-01-02",
  "2026-01-03",
  "2026-02-15",
  "2026-02-16",
  "2026-02-17",
  "2026-02-18",
  "2026-02-19",
  "2026-02-20",
  "2026-02-21",
  "2026-02-22",
  "2026-02-23",
  "2026-04-04",
  "2026-04-05",
  "2026-04-06",
  "2026-05-01",
  "2026-05-02",
  "2026-05-03",
  "2026-05-04",
  "2026-05-05",
  "2026-06-19",
  "2026-06-20",
  "2026-06-21",
  "2026-09-25",
  "2026-09-26",
  "2026-09-27",
  "2026-10-01",
  "2026-10-02",
  "2026-10-03",
  "2026-10-04",
  "2026-10-05",
  "2026-10-06",
  "2026-10-07",
]);

// 上交所截至 2026-12-20 尚未发布 2027 年休市通知。
// 下列工作日休市按国务院 2027 年放假安排，并与中金所 2026-12-18 休市通知一致。
// 调休上班的周末，A 股仍然休市。
const HOLIDAYS_2027 = new Set([
  "2027-01-01",
  "2027-02-05",
  "2027-02-08",
  "2027-02-09",
  "2027-02-10",
  "2027-02-11",
  "2027-02-12",
  "2027-04-05",
  "2027-05-03",
  "2027-05-04",
  "2027-05-05",
  "2027-06-09",
  "2027-09-15",
  "2027-10-01",
  "2027-10-04",
  "2027-10-05",
  "2027-10-06",
  "2027-10-07",
]);

export type ShanghaiClock = {
  date: string;
  weekday: number;
  minutes: number;
  label: string;
};

export function shanghaiNow(now = new Date()): ShanghaiClock {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const hour = Number(get("hour"));
  const minute = Number(get("minute"));
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: weekdayMap[get("weekday")] ?? 0,
    minutes: hour * 60 + minute,
    label: `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`,
  };
}

export function isTradingDay(clock = shanghaiNow()): boolean {
  if (clock.weekday === 0 || clock.weekday === 6) return false;
  if (clock.date.startsWith("2026-") && HOLIDAYS_2026.has(clock.date)) return false;
  if (clock.date.startsWith("2027-") && HOLIDAYS_2027.has(clock.date)) return false;
  return true;
}

export type Benchmark = {
  symbol: string;
  name: string;
};

export function marketBenchmark(code: string, market?: string): Benchmark {
  const prefix = market === "sh" || market === "sz" || market === "bj" ? market : marketOf(code);
  if (prefix === "bj") return { symbol: "bj899050", name: "北证50" };
  if (code.startsWith("688") || code.startsWith("689")) return { symbol: "sh000688", name: "科创50" };
  if (code.startsWith("300") || code.startsWith("301")) return { symbol: "sz399006", name: "创业板指" };
  if (prefix === "sz") return { symbol: "sz399001", name: "深证成指" };
  return { symbol: "sh000001", name: "上证指数" };
}

export const SHANGHAI_BENCHMARK: Benchmark = { symbol: "sh000001", name: "上证指数" };

export function isTradingSession(clock = shanghaiNow()): boolean {
  if (!isTradingDay(clock)) return false;
  const morning = clock.minutes >= 9 * 60 + 30 && clock.minutes <= 11 * 60 + 30;
  const afternoon = clock.minutes >= 13 * 60 && clock.minutes <= 15 * 60;
  return morning || afternoon;
}

export type AuctionPhase = "open" | "close";

/** 早盘竞价 9:25 出结果后推送；尾盘竞价 15:00 出结果后推送。窗口留给调度补跑。 */
export function auctionWindow(phase: AuctionPhase, clock = shanghaiNow()): boolean {
  if (!isTradingDay(clock)) return false;
  if (phase === "open") return clock.minutes >= 9 * 60 + 25 && clock.minutes < 9 * 60 + 35;
  return clock.minutes >= 15 * 60 && clock.minutes < 15 * 60 + 10;
}

export function sessionHint(clock = shanghaiNow()): string {
  if (!isTradingDay(clock)) return "今日休市";
  if (clock.minutes >= 9 * 60 + 15 && clock.minutes < 9 * 60 + 25) return "早盘集合竞价";
  if (clock.minutes >= 9 * 60 + 25 && clock.minutes < 9 * 60 + 30) return "早盘竞价已结束，等待开盘";
  if (clock.minutes >= 14 * 60 + 57 && clock.minutes < 15 * 60) return "尾盘集合竞价";
  if (isTradingSession(clock)) return "交易时段";
  if (clock.minutes < 9 * 60 + 15) return "今日未开盘";
  if (clock.minutes < 13 * 60) return "午间休市";
  return "今日已收盘";
}

export function marketOf(code: string): "sh" | "sz" | "bj" {
  if (code.startsWith("6") || code.startsWith("5") || code.startsWith("9")) return "sh";
  if (code.startsWith("4") || code.startsWith("8")) return "bj";
  return "sz";
}

export function quoteSymbol(code: string, market?: string): string {
  const prefix = market === "sh" || market === "sz" || market === "bj" ? market : marketOf(code);
  return `${prefix}${code}`;
}

export function parseReportTime(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}
