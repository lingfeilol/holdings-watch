import { createHash, randomBytes } from "node:crypto";
import { marketOf } from "./market";
import { readBrokerToken, saveBrokerToken } from "./store";
import type { Holding } from "./types";

const ORIGIN = "https://tzzb.10jqka.com.cn";
const MCP_RESOURCE = `${ORIGIN}/mcp`;
const SCOPE = "tools.read";

export class BrokerError extends Error {}

function base64Url(buffer: Buffer): string {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function createPkce() {
  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export async function registerClient(redirectUri: string): Promise<string> {
  const response = await fetch(`${ORIGIN}/oauth2/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "持股盯盘",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new BrokerError("同花顺授权客户端注册失败");
  const data = (await response.json()) as { client_id?: string };
  if (!data.client_id) throw new BrokerError("同花顺没有返回客户端编号");
  return data.client_id;
}

export function authorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const url = new URL(`${ORIGIN}/oauth2/authorize`);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("resource", MCP_RESOURCE);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

async function exchange(clientId: string, params: Record<string, string>) {
  const body = new URLSearchParams({ client_id: clientId, resource: MCP_RESOURCE, ...params });
  const response = await fetch(`${ORIGIN}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new BrokerError("投资账本令牌获取失败，请重新授权");
  const token = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!token.access_token) throw new BrokerError("投资账本没有返回访问令牌");
  if (token.scope && token.scope !== SCOPE) throw new BrokerError("投资账本授权范围异常");
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? params.refresh_token ?? null,
    expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
  };
}

export async function finishAuthorization(input: {
  clientId: string;
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<void> {
  const token = await exchange(input.clientId, {
    grant_type: "authorization_code",
    code: input.code,
    code_verifier: input.verifier,
    redirect_uri: input.redirectUri,
  });
  await saveBrokerToken({
    clientId: input.clientId,
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    expiresAt: token.expiresAt,
    redirectUri: input.redirectUri,
  });
}

async function accessToken(forceRefresh = false): Promise<string> {
  const record = await readBrokerToken();
  if (!record) throw new BrokerError("还没有连接同花顺投资账本");
  const expired = record.expiresAt !== null && record.expiresAt.getTime() <= Date.now() + 30_000;
  if (!forceRefresh && !expired) return record.accessToken;
  if (!record.refreshToken) throw new BrokerError("投资账本授权已过期，请重新连接");
  const token = await exchange(record.clientId, {
    grant_type: "refresh_token",
    refresh_token: record.refreshToken,
  });
  await saveBrokerToken({
    clientId: record.clientId,
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    expiresAt: token.expiresAt,
    redirectUri: record.redirectUri,
  });
  return token.accessToken;
}

type McpSession = {
  token: string;
  sessionId: string | null;
  protocolVersion: string;
};

async function mcpPost(
  session: McpSession,
  payload: unknown,
  options: { notification?: boolean; id?: number } = {},
): Promise<unknown> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${session.token}`,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": session.protocolVersion,
  };
  if (session.sessionId) headers["Mcp-Session-Id"] = session.sessionId;
  const response = await fetch(MCP_RESOURCE, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  const nextSession = response.headers.get("mcp-session-id");
  if (nextSession) session.sessionId = nextSession;
  if (response.status === 401) throw new BrokerError("投资账本授权失效");
  if (!response.ok) throw new BrokerError("投资账本查询失败");
  if (options.notification) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const text = await response.text();
  return parseMcpBody(text, options.id);
}

function parseMcpBody(text: string, id?: number): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new BrokerError("投资账本返回了空响应");
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  const messages = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { id?: number });
  if (messages.length === 0) throw new BrokerError("投资账本返回了无法识别的数据");
  if (id !== undefined) {
    const matched = messages.find((message) => message.id === id);
    if (matched) return matched;
  }
  return messages[messages.length - 1];
}

async function openSession(token: string): Promise<McpSession> {
  const session: McpSession = { token, sessionId: null, protocolVersion: "2025-03-26" };
  const initialized = (await mcpPost(
    session,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: session.protocolVersion,
        capabilities: {},
        clientInfo: { name: "holdings-watch", version: "0.1.0" },
      },
    },
    { id: 1 },
  )) as { result?: { protocolVersion?: string } };
  if (initialized.result?.protocolVersion) session.protocolVersion = initialized.result.protocolVersion;
  await mcpPost(session, { jsonrpc: "2.0", method: "notifications/initialized" }, { notification: true });
  return session;
}

async function callTool(session: McpSession, name: string, args: Record<string, string>): Promise<Record<string, unknown>> {
  const id = Date.now();
  const payload = (await mcpPost(
    session,
    {
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    },
    { id },
  )) as {
    error?: { message?: string };
    result?: {
      isError?: boolean;
      structuredContent?: unknown;
      content?: { type?: string; text?: string }[];
    };
  };
  if (payload.error || payload.result?.isError) throw new BrokerError(`投资账本工具 ${name} 返回错误`);
  const structured = payload.result?.structuredContent;
  if (structured && typeof structured === "object") return structured as Record<string, unknown>;
  const text = payload.result?.content?.find((item) => item.type === "text")?.text;
  if (!text) throw new BrokerError(`投资账本工具 ${name} 没有返回数据`);
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object") throw new BrokerError(`投资账本工具 ${name} 数据无效`);
  return parsed as Record<string, unknown>;
}

function asRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object") as Record<string, unknown>[] : [];
}

function textOf(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function numberOf(value: unknown): number | null {
  if (value === null || value === undefined || value === "" || value === "-") return null;
  const parsed = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function stockCode(value: unknown): string {
  const digits = textOf(value).replace(/\D/g, "");
  return digits.length >= 6 ? digits.slice(-6) : "";
}

function positionArgs(param: "fundKey" | "manualId" | "rzrqFundKey", id: string): Record<string, string> {
  return {
    fundKey: param === "fundKey" ? id : "",
    manualId: param === "manualId" ? id : "",
    rzrqFundKey: param === "rzrqFundKey" ? id : "",
  };
}

async function fetchHoldings(token: string): Promise<Holding[]> {
  const session = await openSession(token);
  const accounts = await callTool(session, "promptAccountSelection", { scope: "all" });
  const groups: { key: string; param: "fundKey" | "manualId" | "rzrqFundKey"; label: string }[] = [
    { key: "fund_key", param: "fundKey", label: "普通账户" },
    { key: "manual_id", param: "manualId", label: "手工账户" },
    { key: "rzrq_fund_key", param: "rzrqFundKey", label: "融资融券账户" },
  ];
  const holdings: Holding[] = [];
  let accountCount = 0;
  for (const group of groups) {
    for (const row of asRows(accounts[group.key])) {
      const id = textOf(row.id);
      if (!id) continue;
      accountCount += 1;
      const accountName = textOf(row.name) || group.label;
      const data = await callTool(session, "queryStockPosition", positionArgs(group.param, id));
      for (const item of asRows(data.holdings)) {
        const code = stockCode(item.stockCode);
        const shares = numberOf(item.holdQuantity) ?? 0;
        if (!/^\d{6}$/.test(code) || shares <= 0) continue;
        holdings.push({
          id: `tzzb-${group.param}-${id}-${code}`,
          source: "tzzb",
          accountName,
          code,
          name: textOf(item.stockName) || code,
          market: marketOf(code),
          shares,
          costPrice: numberOf(item.costPrice),
        });
      }
    }
  }
  if (accountCount === 0) throw new BrokerError("授权成功，但没有读到股票账本。请确认投资账本里已有账户。");
  if (holdings.length === 0) throw new BrokerError("账本里没有可监控的沪深持仓。请先在投资账本 App 上传同步。");
  return holdings;
}

async function readLedgerHoldings(token: string): Promise<Holding[]> {
  return fetchHoldings(token);
}

export async function syncLedgerHoldings(): Promise<Holding[]> {
  try {
    return await readLedgerHoldings(await accessToken());
  } catch (error) {
    if (error instanceof BrokerError && error.message.includes("授权")) {
      return readLedgerHoldings(await accessToken(true));
    }
    throw error;
  }
}
