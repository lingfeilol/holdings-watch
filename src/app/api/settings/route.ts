import { rejectCrossSite } from "@/lib/http";
import { parseReportTime } from "@/lib/market";
import { assertWebhook } from "@/lib/notify";
import { getSettings, saveSettings, toPublicSettings } from "@/lib/store";
import type { Settings } from "@/lib/types";

export async function GET() {
  return Response.json(toPublicSettings(await getSettings()));
}

export async function PUT(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const body = (await request.json()) as Record<string, unknown>;
  const current = await getSettings();
  const patch: Partial<Settings> & { clear?: string[] } = {};

  if (typeof body.monitorEnabled === "boolean") patch.monitorEnabled = body.monitorEnabled;
  if (typeof body.tradingHoursOnly === "boolean") patch.tradingHoursOnly = body.tradingHoursOnly;
  if (typeof body.dailyReportEnabled === "boolean") patch.dailyReportEnabled = body.dailyReportEnabled;
  if (typeof body.sendQuietDigest === "boolean") patch.sendQuietDigest = body.sendQuietDigest;

  if (body.monitorIntervalMinutes !== undefined) {
    const minutes = Number(body.monitorIntervalMinutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) {
      return Response.json({ error: "检查间隔需在 5 到 240 分钟之间" }, { status: 400 });
    }
    patch.monitorIntervalMinutes = minutes;
  }
  if (typeof body.dailyReportTime === "string") {
    if (parseReportTime(body.dailyReportTime) === null) {
      return Response.json({ error: "日报时间格式应为 HH:MM" }, { status: 400 });
    }
    patch.dailyReportTime = body.dailyReportTime;
  }
  if (body.alertChangePct !== undefined) {
    const pct = Number(body.alertChangePct);
    if (!Number.isFinite(pct) || pct < 0.5 || pct > 20) {
      return Response.json({ error: "涨跌阈值需在 0.5 到 20 之间" }, { status: 400 });
    }
    patch.alertChangePct = pct;
  }
  if (typeof body.llmBaseUrl === "string" && body.llmBaseUrl.trim()) {
    try {
      const url = new URL(body.llmBaseUrl.trim());
      if (url.protocol !== "https:") throw new Error("bad");
      patch.llmBaseUrl = url.toString().replace(/\/$/, "");
    } catch {
      return Response.json({ error: "模型地址必须是 https" }, { status: 400 });
    }
  }
  if (typeof body.llmModel === "string" && body.llmModel.trim()) {
    patch.llmModel = body.llmModel.trim().slice(0, 80);
  }

  try {
    if (typeof body.feishuWebhook === "string" && body.feishuWebhook.trim()) {
      patch.feishuWebhook = assertWebhook(body.feishuWebhook.trim(), ["open.feishu.cn", "open.larksuite.com"]);
    }
    if (typeof body.wecomWebhook === "string" && body.wecomWebhook.trim()) {
      patch.wecomWebhook = assertWebhook(body.wecomWebhook.trim(), ["qyapi.weixin.qq.com"]);
    }
    if (typeof body.dingtalkWebhook === "string" && body.dingtalkWebhook.trim()) {
      patch.dingtalkWebhook = assertWebhook(body.dingtalkWebhook.trim(), ["oapi.dingtalk.com"]);
    }
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "提醒地址无效" }, { status: 400 });
  }
  if (typeof body.dingtalkSecret === "string" && body.dingtalkSecret.trim()) {
    patch.dingtalkSecret = body.dingtalkSecret.trim();
  }
  if (typeof body.pushplusToken === "string" && body.pushplusToken.trim()) {
    patch.pushplusToken = body.pushplusToken.trim();
  }
  if (Array.isArray(body.clear)) {
    patch.clear = body.clear.filter((item): item is string => typeof item === "string");
  }

  const saved = await saveSettings({ ...current, ...patch, clear: patch.clear });
  return Response.json(toPublicSettings(saved));
}
