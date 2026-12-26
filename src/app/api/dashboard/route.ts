import { isTradingDay, isTradingSession, quoteSymbol, sessionHint, shanghaiNow } from "@/lib/market";
import { fetchQuotes } from "@/lib/quotes";
import { analyzeTape } from "@/lib/tape";
import { requireViewer } from "@/lib/http";
import { activeHoldings, brokerConnected, getJobState, getSettings, listAlerts, listReports, toPublicSettings } from "@/lib/store";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const clock = shanghaiNow();
  const [settings, book, connected, job, alerts, reports] = await Promise.all([
    getSettings(),
    activeHoldings(),
    brokerConnected(),
    getJobState(),
    listAlerts(8),
    listReports(3),
  ]);
  const market = await fetchQuotes(book.holdings);
  const quotes = new Map(market.quotes.map((quote) => [quote.symbol, quote]));
  const tapes = await analyzeTape(book.holdings, market.quotes, market.indices);
  const rows = book.holdings.map((holding) => {
    const quote = quotes.get(quoteSymbol(holding.code, holding.market));
    const price = quote?.price ?? null;
    const marketValue = price === null ? null : price * holding.shares;
    const pnlPct =
      price !== null && holding.costPrice
        ? ((price - holding.costPrice) / holding.costPrice) * 100
        : null;
    const dayPnl = price !== null && quote ? (price - quote.prevClose) * holding.shares : null;
    const pnlAmount = price !== null && holding.costPrice ? (price - holding.costPrice) * holding.shares : null;
    return {
      ...holding,
      quote: quote ?? null,
      marketValue,
      pnlPct,
      dayPnl,
      pnlAmount,
      tape: tapes.get(quoteSymbol(holding.code, holding.market)) ?? null,
    };
  });
  const totalValue = rows.reduce((sum, row) => sum + (row.marketValue ?? 0), 0);
  const dayPnl = rows.reduce((sum, row) => sum + (row.dayPnl ?? 0), 0);
  const totalPnl = rows.reduce((sum, row) => sum + (row.pnlAmount ?? 0), 0);
  const weighted = rows.map((row) => ({
    ...row,
    weight: row.marketValue !== null && totalValue > 0 ? (row.marketValue / totalValue) * 100 : null,
  }));
  return Response.json({
    clock: clock.label,
    tradingDay: isTradingDay(clock),
    tradingSession: isTradingSession(clock),
    sessionHint: sessionHint(clock),
    sample: book.sample,
    connected,
    quoteError: market.error,
    index: market.index,
    indices: market.indices.map((quote) => ({ symbol: quote.symbol, name: quote.name, price: quote.price, changePct: quote.changePct })),
    totalValue,
    dayPnl,
    totalPnl,
    holdings: weighted,
    settings: toPublicSettings(settings),
    job: {
      lastMonitorAt: job?.last_monitor_at ? new Date(job.last_monitor_at).toISOString() : null,
      lastMonitorSummary: job?.last_monitor_summary ?? null,
      lastReportDate: job?.last_report_date ?? null,
      lastCronAt: job?.last_cron_at ? new Date(job.last_cron_at).toISOString() : null,
      lastError: job?.last_error || null,
    },
    alerts,
    reports,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
