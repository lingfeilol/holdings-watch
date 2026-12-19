import { listReports } from "@/lib/store";

export async function GET() {
  return Response.json({ reports: await listReports(30) });
}
