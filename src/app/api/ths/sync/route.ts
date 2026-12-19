import { rejectCrossSite, requireViewer } from "@/lib/http";
import { markError, replaceTzzbHoldings } from "@/lib/store";
import { syncLedgerHoldings } from "@/lib/tzzb";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    const holdings = await syncLedgerHoldings();
    await replaceTzzbHoldings(holdings);
    await markError("");
    return Response.json({ ok: true, count: holdings.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "同步失败";
    await markError(message).catch(() => undefined);
    return Response.json({ error: message }, { status: 502 });
  }
}
