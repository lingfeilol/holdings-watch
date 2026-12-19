import { requireViewer } from "@/lib/http";
import { listReports } from "@/lib/store";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  return Response.json({ reports: await listReports(30) }, { headers: { "Cache-Control": "private, no-store" } });
}
