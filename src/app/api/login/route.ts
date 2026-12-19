import { rejectCrossSite } from "@/lib/http";
import {
  requestIsHttps,
  safeEqual,
  SELF_HOST_COOKIE,
  selfHostEnabled,
  selfHostPassword,
  sessionToken,
} from "@/lib/self-host";

const attempts = globalThis as unknown as { holdingsWatchLogin?: Map<string, { count: number; resetAt: number }> };

function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function tooMany(request: Request): boolean {
  const store = (attempts.holdingsWatchLogin ??= new Map());
  const key = clientKey(request);
  const now = Date.now();
  const current = store.get(key);
  if (!current || current.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > 10;
}

export async function POST(request: Request) {
  if (!selfHostEnabled()) {
    return Response.json({ error: "当前环境不需要访问口令" }, { status: 400 });
  }
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const password = selfHostPassword();
  if (password.length < 8) {
    return Response.json({ error: "请先在服务器设置至少 8 位的 SELF_HOST_PASSWORD" }, { status: 503 });
  }
  if (tooMany(request)) {
    return Response.json({ error: "尝试次数过多，请稍后再试" }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { password?: string } | null;
  const given = body?.password ?? "";
  if (!safeEqual(sessionToken(given), sessionToken(password))) {
    return Response.json({ error: "访问口令不正确" }, { status: 401 });
  }
  const response = Response.json({ ok: true });
  response.headers.append(
    "Set-Cookie",
    [
      `${SELF_HOST_COOKIE}=${sessionToken(password)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Max-Age=2592000",
      requestIsHttps(request) ? "Secure" : "",
    ]
      .filter(Boolean)
      .join("; "),
  );
  return response;
}
