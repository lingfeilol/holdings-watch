import { createHmac } from "node:crypto";
import type { Settings } from "./types";

const ALLOWED_HOSTS = new Set([
  "open.feishu.cn",
  "open.larksuite.com",
  "qyapi.weixin.qq.com",
  "oapi.dingtalk.com",
  "www.pushplus.plus",
]);

export function assertWebhook(raw: string, hosts: string[]): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("提醒地址格式不正确");
  }
  if (url.protocol !== "https:") throw new Error("提醒地址必须是 https");
  if (!hosts.includes(url.hostname) || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error("提醒地址不在允许的官方域名内");
  }
  return url.toString();
}

export async function deliver(settings: Settings, title: string, body: string): Promise<string> {
  const results: string[] = [];
  if (settings.feishuWebhook) {
    results.push(await postJson("飞书", settings.feishuWebhook, {
      msg_type: "text",
      content: { text: `${title}\n${body}` },
    }));
  }
  if (settings.wecomWebhook) {
    results.push(await postJson("企业微信", settings.wecomWebhook, {
      msgtype: "text",
      text: { content: `${title}\n${body}` },
    }));
  }
  if (settings.dingtalkWebhook) {
    results.push(await postDingTalk(settings.dingtalkWebhook, settings.dingtalkSecret, `${title}\n${body}`));
  }
  if (settings.pushplusToken) {
    results.push(await postPushPlus(settings.pushplusToken, title, body));
  }
  if (results.length === 0) return "未配置提醒通道，仅保存在本页";
  return results.join("；");
}

async function postJson(label: string, webhook: string, payload: unknown): Promise<string> {
  try {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return `${label}发送失败（${response.status}）`;
    return `${label}已发送`;
  } catch {
    return `${label}发送失败`;
  }
}

async function postDingTalk(webhook: string, secret: string, text: string): Promise<string> {
  try {
    const url = new URL(webhook);
    if (secret) {
      const timestamp = Date.now().toString();
      const sign = createHmac("sha256", secret).update(`${timestamp}\n${secret}`).digest("base64");
      url.searchParams.set("timestamp", timestamp);
      url.searchParams.set("sign", sign);
    }
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgtype: "text", text: { content: text } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return `钉钉发送失败（${response.status}）`;
    return "钉钉已发送";
  } catch {
    return "钉钉发送失败";
  }
}

async function postPushPlus(token: string, title: string, body: string): Promise<string> {
  try {
    const response = await fetch("https://www.pushplus.plus/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, title, content: body, template: "txt" }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return `微信推送失败（${response.status}）`;
    return "微信推送已提交";
  } catch {
    return "微信推送失败";
  }
}
