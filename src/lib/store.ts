import { sql } from "./db";
import { maskSecret } from "./http";
import { llmModel } from "./llm";
import { SAMPLE_HOLDINGS } from "./sample";
import type { AlertRecord, Holding, PublicSettings, ReportRecord, Settings } from "./types";

type SettingsRow = {
  monitor_enabled: boolean;
  monitor_interval_minutes: number;
  trading_hours_only: boolean;
  daily_report_enabled: boolean;
  daily_report_time: string;
  alert_change_pct: string | number;
  send_quiet_digest: boolean;
  open_auction_enabled: boolean;
  close_auction_enabled: boolean;
  llm_share_holdings: boolean;
  feishu_webhook: string | null;
  wecom_webhook: string | null;
  dingtalk_webhook: string | null;
  dingtalk_secret: string | null;
  pushplus_token: string | null;
  llm_base_url: string;
  llm_model: string;
  updated_at: string | Date;
};

type HoldingRow = {
  id: string;
  source: Holding["source"];
  account_name: string | null;
  code: string;
  name: string;
  market: Holding["market"];
  shares: string | number;
  cost_price: string | number | null;
};

function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapSettings(row: SettingsRow): Settings {
  return {
    monitorEnabled: row.monitor_enabled,
    monitorIntervalMinutes: Number(row.monitor_interval_minutes),
    tradingHoursOnly: row.trading_hours_only,
    dailyReportEnabled: row.daily_report_enabled,
    dailyReportTime: row.daily_report_time,
    alertChangePct: Number(row.alert_change_pct),
    sendQuietDigest: row.send_quiet_digest,
    openAuctionEnabled: row.open_auction_enabled,
    closeAuctionEnabled: row.close_auction_enabled,
    llmShareHoldings: row.llm_share_holdings,
    feishuWebhook: row.feishu_webhook ?? "",
    wecomWebhook: row.wecom_webhook ?? "",
    dingtalkWebhook: row.dingtalk_webhook ?? "",
    dingtalkSecret: row.dingtalk_secret ?? "",
    pushplusToken: row.pushplus_token ?? "",
    llmBaseUrl: row.llm_base_url,
    llmModel: row.llm_model,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function toPublicSettings(settings: Settings): PublicSettings {
  return {
    monitorEnabled: settings.monitorEnabled,
    monitorIntervalMinutes: settings.monitorIntervalMinutes,
    tradingHoursOnly: settings.tradingHoursOnly,
    dailyReportEnabled: settings.dailyReportEnabled,
    dailyReportTime: settings.dailyReportTime,
    alertChangePct: settings.alertChangePct,
    sendQuietDigest: settings.sendQuietDigest,
    openAuctionEnabled: settings.openAuctionEnabled,
    closeAuctionEnabled: settings.closeAuctionEnabled,
    llmShareHoldings: settings.llmShareHoldings,
    llmBaseUrl: settings.llmBaseUrl,
    llmModel: llmModel(settings.llmModel),
    updatedAt: settings.updatedAt,
    feishuConfigured: settings.feishuWebhook !== "",
    wecomConfigured: settings.wecomWebhook !== "",
    dingtalkConfigured: settings.dingtalkWebhook !== "",
    pushplusConfigured: settings.pushplusToken !== "",
    feishuHint: maskSecret(settings.feishuWebhook),
    wecomHint: maskSecret(settings.wecomWebhook),
    dingtalkHint: maskSecret(settings.dingtalkWebhook),
    llmConfigured: Boolean(process.env.LLM_API_KEY?.trim()),
  };
}

export async function getSettings(): Promise<Settings> {
  const rows = await sql<SettingsRow>("select * from settings where id = 1");
  if (!rows[0]) throw new Error("设置尚未初始化");
  return mapSettings(rows[0]);
}

export async function saveSettings(patch: Partial<Settings> & { clear?: string[] }): Promise<Settings> {
  const current = await getSettings();
  const next: Settings = { ...current, ...patch };
  const clear = new Set(patch.clear ?? []);
  if (clear.has("feishu")) next.feishuWebhook = "";
  if (clear.has("wecom")) next.wecomWebhook = "";
  if (clear.has("dingtalk")) {
    next.dingtalkWebhook = "";
    next.dingtalkSecret = "";
  }
  if (clear.has("pushplus")) next.pushplusToken = "";
  await sql(
    `update settings set
      monitor_enabled = $1,
      monitor_interval_minutes = $2,
      trading_hours_only = $3,
      daily_report_enabled = $4,
      daily_report_time = $5,
      alert_change_pct = $6,
      send_quiet_digest = $7,
      open_auction_enabled = $8,
      close_auction_enabled = $9,
      llm_share_holdings = $10,
      feishu_webhook = $11,
      wecom_webhook = $12,
      dingtalk_webhook = $13,
      dingtalk_secret = $14,
      pushplus_token = $15,
      llm_base_url = $16,
      llm_model = $17,
      updated_at = now()
    where id = 1`,
    [
      next.monitorEnabled,
      next.monitorIntervalMinutes,
      next.tradingHoursOnly,
      next.dailyReportEnabled,
      next.dailyReportTime,
      next.alertChangePct,
      next.sendQuietDigest,
      next.openAuctionEnabled,
      next.closeAuctionEnabled,
      next.llmShareHoldings,
      next.feishuWebhook || null,
      next.wecomWebhook || null,
      next.dingtalkWebhook || null,
      next.dingtalkSecret || null,
      next.pushplusToken || null,
      next.llmBaseUrl,
      next.llmModel,
    ],
  );
  return getSettings();
}

function mapHolding(row: HoldingRow): Holding {
  return {
    id: row.id,
    source: row.source,
    accountName: row.account_name,
    code: row.code,
    name: row.name,
    market: row.market,
    shares: Number(row.shares),
    costPrice: num(row.cost_price),
  };
}

export const HOLDING_LIMIT = 40;

export async function markCron(): Promise<void> {
  await sql("update job_state set last_cron_at = now() where id = 1");
}

export async function getAppOwner(): Promise<{ ownerSub: string; ownerUserId: number } | null> {
  const rows = await sql<{ owner_sub: string; owner_user_id: number }>(
    "select owner_sub, owner_user_id from app_owner where id = 1",
  );
  const row = rows[0];
  return row ? { ownerSub: row.owner_sub, ownerUserId: Number(row.owner_user_id) } : null;
}

export async function claimAppOwner(ownerSub: string, ownerUserId: number): Promise<void> {
  await sql(
    `insert into app_owner (id, owner_sub, owner_user_id)
     values (1, $1, $2)
     on conflict (id) do nothing`,
    [ownerSub, ownerUserId],
  );
}

export async function countLiveHoldings(): Promise<number> {
  const rows = await sql<{ count: string | number }>(
    "select count(*)::int as count from holdings where source in ('manual', 'tzzb')",
  );
  return Number(rows[0]?.count ?? 0);
}

export async function listStoredHoldings(): Promise<Holding[]> {
  const rows = await sql<HoldingRow>(
    "select id, source, account_name, code, name, market, shares, cost_price from holdings order by code",
  );
  return rows.map(mapHolding);
}

export async function activeHoldings(): Promise<{ holdings: Holding[]; sample: boolean; connected: boolean }> {
  const stored = await listStoredHoldings();
  const live = stored.filter((item) => item.source === "tzzb" || item.source === "manual");
  const connected = stored.some((item) => item.source === "tzzb");
  if (live.length > 0) return { holdings: live, sample: false, connected };
  return { holdings: SAMPLE_HOLDINGS, sample: true, connected: false };
}

export async function replaceTzzbHoldings(holdings: Holding[]): Promise<void> {
  const unique = [...new Map(holdings.map((holding) => [holding.id, holding])).values()];
  const manual = await sql<{ count: string | number }>(
    "select count(*)::int as count from holdings where source = 'manual'",
  );
  const room = Math.max(0, HOLDING_LIMIT - Number(manual[0]?.count ?? 0));
  const kept = unique.slice(0, room);
  await sql("delete from holdings where source = 'tzzb'");
  for (const holding of kept) {
    await sql(
      `insert into holdings (id, source, account_name, code, name, market, shares, cost_price, updated_at)
       values ($1, 'tzzb', $2, $3, $4, $5, $6, $7, now())`,
      [
        holding.id,
        holding.accountName,
        holding.code,
        holding.name,
        holding.market,
        holding.shares,
        holding.costPrice,
      ],
    );
  }
}

export async function addManualHolding(input: {
  code: string;
  name: string;
  market: Holding["market"];
  shares: number;
  costPrice: number | null;
}): Promise<void> {
  if ((await countLiveHoldings()) >= HOLDING_LIMIT) {
    throw new Error(`持仓最多 ${HOLDING_LIMIT} 只`);
  }
  const id = `manual-${input.code}-${Date.now()}`;
  await sql(
    `insert into holdings (id, source, account_name, code, name, market, shares, cost_price)
     values ($1, 'manual', '手工持仓', $2, $3, $4, $5, $6)`,
    [id, input.code, input.name, input.market, input.shares, input.costPrice],
  );
}

export async function deleteManualHolding(id: string): Promise<void> {
  await sql("delete from holdings where id = $1 and source = 'manual'", [id]);
}

export async function brokerConnected(): Promise<boolean> {
  const rows = await sql<{ id: number }>("select id from broker_tokens where id = 1");
  return rows.length > 0;
}

export async function saveBrokerToken(record: {
  clientId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  redirectUri: string;
}): Promise<void> {
  await sql(
    `insert into broker_tokens (id, client_id, access_token, refresh_token, expires_at, redirect_uri)
     values (1, $1, $2, $3, $4, $5)
     on conflict (id) do update set
       client_id = excluded.client_id,
       access_token = excluded.access_token,
       refresh_token = excluded.refresh_token,
       expires_at = excluded.expires_at,
       redirect_uri = excluded.redirect_uri`,
    [record.clientId, record.accessToken, record.refreshToken, record.expiresAt, record.redirectUri],
  );
}

export async function readBrokerToken(): Promise<{
  clientId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  redirectUri: string;
} | null> {
  const rows = await sql<{
    client_id: string;
    access_token: string;
    refresh_token: string | null;
    expires_at: string | Date | null;
    redirect_uri: string;
  }>("select client_id, access_token, refresh_token, expires_at, redirect_uri from broker_tokens where id = 1");
  const row = rows[0];
  if (!row) return null;
  return {
    clientId: row.client_id,
    accessToken: row.access_token,
    refreshToken: row.refresh_token,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    redirectUri: row.redirect_uri,
  };
}

export async function clearBroker(): Promise<void> {
  await sql("delete from broker_tokens where id = 1");
  await sql("delete from holdings where source = 'tzzb'");
}

export async function saveOauthPending(record: {
  state: string;
  clientId: string;
  verifier: string;
  redirectUri: string;
  viewerSub: string;
}): Promise<void> {
  await sql("delete from oauth_pending where created_at < now() - interval '15 minutes'");
  await sql(
    "insert into oauth_pending (state, client_id, verifier, redirect_uri, viewer_sub) values ($1, $2, $3, $4, $5)",
    [record.state, record.clientId, record.verifier, record.redirectUri, record.viewerSub],
  );
}

export async function takeOauthPending(state: string, viewerSub: string) {
  const rows = await sql<{
    client_id: string;
    verifier: string;
    redirect_uri: string;
  }>(
    "delete from oauth_pending where state = $1 and viewer_sub = $2 returning client_id, verifier, redirect_uri",
    [state, viewerSub],
  );
  return rows[0] ?? null;
}

export async function getJobState() {
  const rows = await sql<{
    last_monitor_at: string | Date | null;
    last_monitor_summary: string | null;
    last_report_date: string | null;
    last_open_auction_date: string | null;
    last_close_auction_date: string | null;
    last_manual_monitor_at: string | Date | null;
    last_manual_auction_at: string | Date | null;
    last_manual_sync_at: string | Date | null;
    last_notify_test_at: string | Date | null;
    last_cron_at: string | Date | null;
    last_error: string | null;
  }>(
    "select last_monitor_at, last_monitor_summary, last_report_date, last_open_auction_date, last_close_auction_date, last_manual_monitor_at, last_manual_auction_at, last_manual_sync_at, last_notify_test_at, last_cron_at, last_error from job_state where id = 1",
  );
  return rows[0] ?? null;
}

export async function markMonitor(summary: string, error: string | null): Promise<void> {
  await sql(
    "update job_state set last_monitor_at = now(), last_monitor_summary = $1, last_error = $2 where id = 1",
    [summary, error],
  );
}

export async function markManualMonitor(): Promise<void> {
  await sql("update job_state set last_manual_monitor_at = now() where id = 1");
}

export async function markManualAuction(): Promise<void> {
  await sql("update job_state set last_manual_auction_at = now() where id = 1");
}

export async function markManualSync(): Promise<void> {
  await sql("update job_state set last_manual_sync_at = now() where id = 1");
}

export async function markNotifyTest(): Promise<void> {
  await sql("update job_state set last_notify_test_at = now() where id = 1");
}

export async function markReport(date: string, error: string | null): Promise<void> {
  await sql("update job_state set last_report_date = $1, last_error = $2 where id = 1", [date, error]);
}

export async function markAuction(phase: "open" | "close", date: string, error: string | null): Promise<void> {
  if (phase === "open") {
    await sql("update job_state set last_open_auction_date = $1, last_error = $2 where id = 1", [date, error]);
    return;
  }
  await sql("update job_state set last_close_auction_date = $1, last_error = $2 where id = 1", [date, error]);
}

export async function markError(error: string): Promise<void> {
  await sql("update job_state set last_error = $1 where id = 1", [error]);
}

export async function insertAlert(alert: AlertRecord): Promise<void> {
  await sql(
    "insert into alerts (id, created_at, kind, title, body, delivered) values ($1, $2, $3, $4, $5, $6)",
    [alert.id, alert.createdAt, alert.kind, alert.title, alert.body, alert.delivered],
  );
}

export async function listAlerts(limit = 30): Promise<AlertRecord[]> {
  const rows = await sql<{
    id: string;
    created_at: string | Date;
    kind: string;
    title: string;
    body: string;
    delivered: string;
  }>("select id, created_at, kind, title, body, delivered from alerts order by created_at desc limit $1", [limit]);
  return rows.map((row) => ({
    id: row.id,
    createdAt: new Date(row.created_at).toISOString(),
    kind: row.kind,
    title: row.title,
    body: row.body,
    delivered: row.delivered,
  }));
}

export async function latestReportAt(): Promise<number | null> {
  const rows = await sql<{ created_at: string | Date }>(
    "select created_at from reports order by created_at desc limit 1",
  );
  if (!rows[0]) return null;
  return new Date(rows[0].created_at).getTime();
}

export async function readAlertSignal(
  tradeDate: string,
  symbol: string,
  signalKey: string,
): Promise<number | null> {
  const rows = await sql<{ severity: string | number }>(
    "select severity from alert_signals where trade_date = $1 and symbol = $2 and signal_key = $3",
    [tradeDate, symbol, signalKey],
  );
  if (!rows[0]) return null;
  const severity = Number(rows[0].severity);
  return Number.isFinite(severity) ? severity : null;
}

export async function saveAlertSignal(
  tradeDate: string,
  symbol: string,
  signalKey: string,
  severity: number,
): Promise<void> {
  await sql(
    `insert into alert_signals (trade_date, symbol, signal_key, severity, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (trade_date, symbol, signal_key)
     do update set severity = excluded.severity, updated_at = now()`,
    [tradeDate, symbol, signalKey, severity],
  );
}

export async function pruneAlerts(keep: number): Promise<void> {
  for (let round = 0; round < 20; round += 1) {
    const removed = await sql<{ id: string }>(
      `delete from alerts where id in (
         select id from alerts order by created_at desc offset $1 limit 100
       ) returning id`,
      [keep],
    );
    if (removed.length === 0) break;
  }
  await sql("delete from alert_signals where trade_date < $1", [cutoffDate(14)]);
}

function cutoffDate(days: number): string {
  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export async function pruneReports(keep: number): Promise<void> {
  await sql(
    `delete from reports where id in (
      select id from reports order by created_at desc offset $1
    )`,
    [keep],
  );
}

export async function insertReport(report: ReportRecord): Promise<void> {
  await sql(
    "insert into reports (id, created_at, report_date, title, body, source) values ($1, $2, $3, $4, $5, $6)",
    [report.id, report.createdAt, report.reportDate, report.title, report.body, report.source],
  );
}

export async function listReports(limit = 20): Promise<ReportRecord[]> {
  const rows = await sql<{
    id: string;
    created_at: string | Date;
    report_date: string;
    title: string;
    body: string;
    source: string;
  }>("select id, created_at, report_date, title, body, source from reports order by created_at desc limit $1", [
    limit,
  ]);
  return rows.map((row) => ({
    id: row.id,
    createdAt: new Date(row.created_at).toISOString(),
    reportDate: row.report_date,
    title: row.title,
    body: row.body,
    source: row.source,
  }));
}
