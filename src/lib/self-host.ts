import { createHmac, timingSafeEqual } from "node:crypto";
import { SELF_HOST_COOKIE } from "./self-host-mode";

export { grokBuildHosted, localDev, SELF_HOST_COOKIE, selfHostEnabled } from "./self-host-mode";

const SESSION_MESSAGE = "holdings-watch-self-host-v1";

export function selfHostPassword(): string {
  return process.env.SELF_HOST_PASSWORD?.trim() ?? "";
}

export function sessionToken(password: string): string {
  return createHmac("sha256", password).update(SESSION_MESSAGE).digest("hex");
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function readCookie(request: Request, name: string): string {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function selfHostSessionOk(request: Request): boolean {
  const password = selfHostPassword();
  if (password.length < 8) return false;
  const cookie = readCookie(request, SELF_HOST_COOKIE);
  if (!cookie) return false;
  return safeEqual(cookie, sessionToken(password));
}

export function requestIsHttps(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}
