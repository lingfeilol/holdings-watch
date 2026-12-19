import { rejectCrossSite, requireViewer } from "@/lib/http";
import { clearBroker } from "@/lib/store";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  await clearBroker();
  return Response.json({ ok: true });
}
