import { rejectCrossSite, requireViewer } from "@/lib/http";
import { ReportBusyError, runDailyReport } from "@/lib/jobs";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    const result = await runDailyReport({ manual: true });
    return Response.json(result);
  } catch (error) {
    const status = error instanceof ReportBusyError ? error.status : 500;
    return Response.json(
      { error: error instanceof Error ? error.message : "日报生成失败" },
      { status },
    );
  }
}
