import { requireIdentity } from "../../cursor/identity";
import { grokBuildHosted, localDev, selfHostEnabled } from "./self-host-mode";
import { selfHostPassword, selfHostSessionOk } from "./self-host";

export type Viewer = {
  sub: string;
  stage?: string;
};

export async function requireViewer(request: Request, options: { write?: boolean } = {}) {
  if (selfHostEnabled()) {
    if (selfHostPassword().length < 8) {
      return Response.json({ error: "自建环境还没有设置至少 8 位的 SELF_HOST_PASSWORD" }, { status: 503 });
    }
    if (!selfHostSessionOk(request)) {
      return Response.json({ error: "请先输入访问口令" }, { status: 401 });
    }
    return { sub: "self-host", stage: "production" } satisfies Viewer;
  }

  if (!grokBuildHosted() && !localDev()) {
    return Response.json({ error: "当前环境不能确认访问者" }, { status: 401 });
  }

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
