import { requireIdentity, requireTeamRole, type VerifiedIdentity } from "../../cursor/identity";
import { grokBuildHosted, localDev, selfHostEnabled } from "./self-host-mode";
import { selfHostPassword, selfHostSessionOk } from "./self-host";
import { claimAppOwner, getAppOwner } from "./store";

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
  const denied = await denyUnlessOwner(identity);
  if (denied) return denied;
  if (options.write && identity.stage === "preview") {
    return Response.json({ error: "预览环境不能改动数据" }, { status: 403 });
  }
  return identity;
}

function publisherUserId(): number | null {
  const raw = process.env.APP_OWNER_USER_ID?.trim() ?? "";
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function callerUserId(identity: VerifiedIdentity): number | null {
  if (identity.kind === "person") return identity.userId > 0 ? identity.userId : null;
  if (identity.ownerUserId !== undefined && identity.ownerUserId > 0) return identity.ownerUserId;
  return null;
}

async function denyUnlessOwner(identity: VerifiedIdentity): Promise<Response | null> {
  if (identity.appVisibility === "team") {
    const role = requireTeamRole(identity, ["admin", "member"]);
    return role instanceof Response ? role : null;
  }

  const caller = callerUserId(identity);
  if (!caller) {
    return Response.json({ error: "无法确认访问者" }, { status: 403 });
  }

  const publisher = publisherUserId();
  const owner = await getAppOwner();

  // 空库只能由配置好的发布者认领。第一个打开链接的人不能写成所有者。
  if (publisher) {
    if (caller !== publisher) {
      return Response.json({ error: "只有应用所有者可以查看这些数据" }, { status: 403 });
    }
    if (!owner) {
      await claimAppOwner(identity.sub, publisher);
      const claimed = await getAppOwner();
      if (claimed?.ownerUserId === publisher) return null;
      return Response.json({ error: "只有应用所有者可以查看这些数据" }, { status: 403 });
    }
    if (owner.ownerUserId === publisher) return null;
    return Response.json({ error: "只有应用所有者可以查看这些数据" }, { status: 403 });
  }

  if (!owner) {
    return Response.json({ error: "应用所有者尚未绑定" }, { status: 403 });
  }
  if (owner.ownerUserId === caller) return null;
  return Response.json({ error: "只有应用所有者可以查看这些数据" }, { status: 403 });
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
