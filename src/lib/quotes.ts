import { quoteSymbol } from "./market";
import type { Quote } from "./types";

type QuoteResult = {
  quotes: Quote[];
  index: Quote | null;
  error: string | null;
};

export async function fetchQuotes(
  items: { code: string; market: string }[],
): Promise<QuoteResult> {
  const symbols = ["sh000001", ...items.map((item) => quoteSymbol(item.code, item.market))];
  const unique = [...new Set(symbols)];
  try {
    const response = await fetch(`https://qt.gtimg.cn/q=${unique.join(",")}`, {
      headers: { Referer: "https://finance.qq.com/" },
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      return { quotes: [], index: null, error: `行情接口返回 ${response.status}` };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const text = new TextDecoder("gbk").decode(buffer);
    const parsed = parseTencent(text);
    const index = parsed.find((quote) => quote.symbol === "sh000001") ?? null;
    const wanted = new Set(items.map((item) => quoteSymbol(item.code, item.market)));
    return {
      quotes: parsed.filter((quote) => wanted.has(quote.symbol)),
      index,
      error: parsed.length === 0 ? "行情为空" : null,
    };
  } catch {
    return { quotes: [], index: null, error: "行情暂时取不到" };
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
