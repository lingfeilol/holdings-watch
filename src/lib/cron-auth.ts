import { timingSafeEqual } from "node:crypto";
import { rejectCrossSite, requireViewer } from "./http";

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function cronSecretOk(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const cronHeader = request.headers.get("x-cron-secret")?.trim() ?? "";
  return safeEqual(bearer, secret) || safeEqual(cronHeader, secret);
}

export async function requireCronCaller(request: Request): Promise<Response | null> {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  if (cronSecretOk(request)) return null;
  const viewer = await requireViewer(request, { write: true });
  return viewer instanceof Response ? viewer : null;
}
