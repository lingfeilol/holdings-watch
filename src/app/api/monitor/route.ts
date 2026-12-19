import { rejectCrossSite, requireViewer } from "@/lib/http";
import { MonitorBusyError, runMonitor } from "@/lib/jobs";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    const result = await runMonitor({ manual: true });
    return Response.json(result);
  } catch (error) {
    const status = error instanceof MonitorBusyError ? error.status : 500;
    return Response.json(
      { error: error instanceof Error ? error.message : "巡检失败" },
      { status },
    );
  }
}
