import { rejectCrossSite, requireViewer } from "@/lib/http";
import { getJobState, markError, markManualSync, replaceTzzbHoldings } from "@/lib/store";
import { syncLedgerHoldings } from "@/lib/tzzb";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const state = await getJobState();
  const last = state?.last_manual_sync_at ? new Date(state.last_manual_sync_at).getTime() : 0;
  if (last && Date.now() - last < 60_000) {
    return Response.json({ error: "同步刚做过，请一分钟后再试。" }, { status: 429 });
  }
  await markManualSync();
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
