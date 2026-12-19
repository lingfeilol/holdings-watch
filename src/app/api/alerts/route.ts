import { listAlerts } from "@/lib/store";

export async function GET() {
  return Response.json({ alerts: await listAlerts(50) });
}
