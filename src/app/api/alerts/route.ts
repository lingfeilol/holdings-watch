import { requireViewer } from "@/lib/http";
import { listAlerts } from "@/lib/store";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  return Response.json({ alerts: await listAlerts(50) }, { headers: { "Cache-Control": "private, no-store" } });
}
