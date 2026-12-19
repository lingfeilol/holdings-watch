import { rejectCrossSite } from "@/lib/http";
import { deliver } from "@/lib/notify";
import { getSettings } from "@/lib/store";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const settings = await getSettings();
  const delivered = await deliver(
    settings,
    "持股盯盘测试",
    "这是一条测试提醒。收到后说明当前通道可用。",
  );
  return Response.json({ delivered });
}
