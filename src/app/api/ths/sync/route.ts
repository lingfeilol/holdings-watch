import { rejectCrossSite } from "@/lib/http";
import { replaceTzzbHoldings } from "@/lib/store";
import { syncLedgerHoldings } from "@/lib/tzzb";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    const holdings = await syncLedgerHoldings();
    await replaceTzzbHoldings(holdings);
    return Response.json({ ok: true, count: holdings.length });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "同步失败" },
      { status: 502 },
    );
  }
}
