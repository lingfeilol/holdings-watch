import { rejectCrossSite, requireViewer } from "@/lib/http";
import { MonitorBusyError, runAuction } from "@/lib/jobs";
import type { AuctionPhase } from "@/lib/market";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const phase = new URL(request.url).searchParams.get("phase");
  if (phase !== "open" && phase !== "close") {
    return Response.json({ error: "竞价阶段只能是 open 或 close" }, { status: 400 });
  }
  try {
    const result = await runAuction(phase as AuctionPhase, { manual: true });
    return Response.json(result);
  } catch (error) {
    const status = error instanceof MonitorBusyError ? error.status : 500;
    return Response.json(
      { error: error instanceof Error ? error.message : "竞价分析失败" },
      { status },
    );
  }
}
