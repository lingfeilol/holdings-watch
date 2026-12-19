import { rejectCrossSite, requireViewer } from "@/lib/http";
import { deliver } from "@/lib/notify";
import { getJobState, getSettings, markNotifyTest } from "@/lib/store";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const state = await getJobState();
  const last = state?.last_notify_test_at ? new Date(state.last_notify_test_at).getTime() : 0;
  if (last && Date.now() - last < 60_000) {
    return Response.json({ error: "测试提醒刚发过，请一分钟后再试。" }, { status: 429 });
  }
  await markNotifyTest();
  const settings = await getSettings();
  const delivered = await deliver(
    settings,
    "持股盯盘测试",
    "这是一条测试提醒。收到后说明当前通道可用。",
  );
  return Response.json({ delivered });
}
