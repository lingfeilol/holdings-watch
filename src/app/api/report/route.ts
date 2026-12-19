import { rejectCrossSite } from "@/lib/http";
import { runDailyReport } from "@/lib/jobs";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    const result = await runDailyReport({ manual: true });
    return Response.json(result);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "日报生成失败" },
      { status: 500 },
    );
  }
}
