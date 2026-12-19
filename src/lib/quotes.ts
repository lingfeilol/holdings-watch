import { marketBenchmark, quoteSymbol, SHANGHAI_BENCHMARK } from "./market";
import type { Quote } from "./types";

type QuoteResult = {
  quotes: Quote[];
  index: Quote | null;
  indices: Quote[];
  error: string | null;
};

const quoteCache = globalThis as unknown as {
  quoteMemo?: { key: string; at: number; value: QuoteResult };
};

export async function fetchQuotes(
  items: { code: string; market: string }[],
): Promise<QuoteResult> {
  const benchmarks = ["sz399001", "sz399006", "sh000688", "bj899050", ...items.map((item) => marketBenchmark(item.code, item.market).symbol)];
  const symbols = [SHANGHAI_BENCHMARK.symbol, ...benchmarks, ...items.map((item) => quoteSymbol(item.code, item.market))];
  const unique = [...new Set(symbols)];
  const cacheKey = unique.join(",");
  const cached = quoteCache.quoteMemo;
  if (cached && cached.key === cacheKey && Date.now() - cached.at < 8000) return cached.value;
  try {
    const response = await fetch(`https://qt.gtimg.cn/q=${unique.join(",")}`, {
      headers: { Referer: "https://finance.qq.com/" },
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      return { quotes: [], index: null, indices: [], error: `行情接口返回 ${response.status}` };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const text = new TextDecoder("gbk").decode(buffer);
    const parsed = parseTencent(text);
    const index = parsed.find((quote) => quote.symbol === SHANGHAI_BENCHMARK.symbol) ?? null;
    const indexSymbols = new Set([SHANGHAI_BENCHMARK.symbol, ...benchmarks]);
    const wanted = new Set(items.map((item) => quoteSymbol(item.code, item.market)));
    const value = {
      quotes: parsed.filter((quote) => wanted.has(quote.symbol)),
      index,
      indices: parsed.filter((quote) => indexSymbols.has(quote.symbol)),
      error: parsed.length === 0 ? "行情为空" : null,
    };
    quoteCache.quoteMemo = { key: cacheKey, at: Date.now(), value };
    return value;
  } catch {
    return { quotes: [], index: null, indices: [], error: "行情暂时取不到" };
  }
}

function finiteOrNull(value: string | undefined): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseTencent(text: string): Quote[] {
  const quotes: Quote[] = [];
  for (const line of text.split(";")) {
    const match = /v_([a-z]{2}\d+)="([^"]*)"/.exec(line.trim());
    if (!match) continue;
    const fields = match[2].split("~");
    if (fields.length < 35) continue;
    const price = Number(fields[3]);
    const prevClose = Number(fields[4]);
    if (!Number.isFinite(price) || price <= 0) continue;
    quotes.push({
      symbol: match[1],
      code: match[1].slice(2),
      name: fields[1] || match[1],
      price,
      prevClose,
      change: Number(fields[31]) || price - prevClose,
      changePct: Number(fields[32]) || 0,
      high: Number(fields[33]) || price,
      low: Number(fields[34]) || price,
      open: Number(fields[5]) || price,
      volume: Number(fields[6]) || 0,
      amount: Number(fields[37]) || 0,
      turnoverRate: finiteOrNull(fields[38]),
      volumeRatio: finiteOrNull(fields[49]),
      outerVolume: finiteOrNull(fields[7]),
      innerVolume: finiteOrNull(fields[8]),
      quotedAt: fields[30] || "",
    });
  }
  return quotes;
}
