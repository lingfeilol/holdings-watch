import { requireCronCaller } from "@/lib/cron-auth";
import { schedulerTick } from "@/lib/jobs";

export async function POST(request: Request) {
  const denied = await requireCronCaller(request);
  if (denied) return denied;
  try {
    await schedulerTick();
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "调度失败" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
