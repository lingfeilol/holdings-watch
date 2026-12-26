import { requireCronCaller } from "@/lib/cron-auth";
import { schedulerTick } from "@/lib/jobs";
import { markCron } from "@/lib/store";

async function runCron(request: Request) {
  const denied = await requireCronCaller(request);
  if (denied) return denied;
  try {
    await markCron();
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

export async function GET(request: Request) {
  return runCron(request);
}

export async function POST(request: Request) {
  return runCron(request);
}
