import { rejectCrossSite } from "@/lib/http";
import { clearBroker } from "@/lib/store";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  await clearBroker();
  return Response.json({ ok: true });
}
