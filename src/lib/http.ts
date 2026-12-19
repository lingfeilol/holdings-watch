import { requireIdentity } from "../../cursor/identity";

export async function requireViewer(request: Request, options: { write?: boolean } = {}) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (options.write && identity.stage === "preview") {
    return Response.json({ error: "预览环境不能改动数据" }, { status: 403 });
  }
  return identity;
}

export function rejectCrossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return Response.json({ error: "拒绝跨站请求" }, { status: 403 });
  }
  return null;
}

export function readOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  try {
    const url = new URL(origin);
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.origin;
    return null;
  } catch {
    return null;
  }
}

export function maskSecret(value: string | null | undefined): string {
  if (!value) return "";
  if (value.length <= 8) return "已保存";
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}
