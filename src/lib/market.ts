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
  return true;
}

export function isTradingSession(clock = shanghaiNow()): boolean {
  if (!isTradingDay(clock)) return false;
  const morning = clock.minutes >= 9 * 60 + 30 && clock.minutes <= 11 * 60 + 30;
  const afternoon = clock.minutes >= 13 * 60 && clock.minutes <= 15 * 60;
  return morning || afternoon;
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
