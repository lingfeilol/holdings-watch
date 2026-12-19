"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

type Settings = {
  monitorEnabled: boolean;
  monitorIntervalMinutes: number;
  tradingHoursOnly: boolean;
  dailyReportEnabled: boolean;
  dailyReportTime: string;
  alertChangePct: number;
  sendQuietDigest: boolean;
  openAuctionEnabled: boolean;
  closeAuctionEnabled: boolean;
  llmShareHoldings: boolean;
  llmModel: string;
  feishuConfigured: boolean;
  wecomConfigured: boolean;
  dingtalkConfigured: boolean;
  pushplusConfigured: boolean;
  feishuHint: string;
  wecomHint: string;
  dingtalkHint: string;
  llmConfigured: boolean;
};

export function SettingsForm() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [feishu, setFeishu] = useState("");
  const [wecom, setWecom] = useState("");
  const [dingtalk, setDingtalk] = useState("");
  const [dingtalkSecret, setDingtalkSecret] = useState("");
  const [pushplus, setPushplus] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/settings")
      .then((response) => response.json())
      .then(setSettings)
      .catch(() => setMessage("设置加载失败"));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...settings,
          feishuWebhook: feishu,
          wecomWebhook: wecom,
          dingtalkWebhook: dingtalk,
          dingtalkSecret,
          pushplusToken: pushplus,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "保存失败");
      setSettings(body);
      setFeishu("");
      setWecom("");
      setDingtalk("");
      setDingtalkSecret("");
      setPushplus("");
      setMessage("已保存。新的间隔和日报时间从下一次调度检查开始生效，通常不超过 20 秒。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function clearChannel(channel: string) {
    setBusy(true);
    const response = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: [channel] }),
    });
    const body = await response.json();
    if (response.ok) setSettings(body);
    setMessage(response.ok ? "已清除该通道" : body.error || "清除失败");
    setBusy(false);
  }

  async function testNotify() {
    setBusy(true);
    const response = await fetch("/api/notify/test", { method: "POST" });
    const body = await response.json();
    setMessage(body.delivered || body.error || "测试完成");
    setBusy(false);
  }

  return (
    <AppShell>
      {!settings ? <p className="text-sm text-muted-foreground">正在读取设置…</p> : (
        <form onSubmit={save} className="space-y-8">
          <section className="space-y-4">
            <h2 className="text-lg font-medium">检查时间</h2>
            <p className="text-sm text-muted-foreground">改完保存即可，不用重启。间隔最短 5 分钟，最长 240 分钟。</p>
            <Toggle
              label="开启盘中自动检查"
              checked={settings.monitorEnabled}
              onChange={(monitorEnabled) => setSettings({ ...settings, monitorEnabled })}
            />
            <Toggle
              label="只在交易时段检查"
              checked={settings.tradingHoursOnly}
              onChange={(tradingHoursOnly) => setSettings({ ...settings, tradingHoursOnly })}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="检查间隔（分钟）">
                <Input
                  type="number"
                  min={5}
                  max={240}
                  value={settings.monitorIntervalMinutes}
                  onChange={(event) => setSettings({ ...settings, monitorIntervalMinutes: Number(event.target.value) })}
                />
              </Field>
              <Field label="涨跌提醒阈值（%）">
                <Input
                  type="number"
                  min={0.5}
                  max={20}
                  step={0.1}
                  value={settings.alertChangePct}
                  onChange={(event) => setSettings({ ...settings, alertChangePct: Number(event.target.value) })}
                />
              </Field>
            </div>
            <Toggle
              label="没有触及阈值时也发送巡检摘要"
              checked={settings.sendQuietDigest}
              onChange={(sendQuietDigest) => setSettings({ ...settings, sendQuietDigest })}
            />
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-medium">集合竞价</h2>
            <p className="text-sm text-muted-foreground">
              早盘在 9:25 竞价结果出来后分析一次，尾盘在 15:00 收盘竞价结束后分析一次。每个交易日各推送一次。
            </p>
            <Toggle
              label="早盘集合竞价分析并推送"
              checked={settings.openAuctionEnabled}
              onChange={(openAuctionEnabled) => setSettings({ ...settings, openAuctionEnabled })}
            />
            <Toggle
              label="尾盘集合竞价分析并推送"
              checked={settings.closeAuctionEnabled}
              onChange={(closeAuctionEnabled) => setSettings({ ...settings, closeAuctionEnabled })}
            />
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-medium">收盘日报</h2>
            <Toggle
              label="交易日自动生成持股风向"
              checked={settings.dailyReportEnabled}
              onChange={(dailyReportEnabled) => setSettings({ ...settings, dailyReportEnabled })}
            />
            <Field label="日报时间（北京时间）">
              <Input
                type="time"
                value={settings.dailyReportTime}
                onChange={(event) => setSettings({ ...settings, dailyReportTime: event.target.value })}
              />
            </Field>
            <Field label="模型">
              <select
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                value={settings.llmModel === "deepseek-v4-pro" ? "deepseek-v4-pro" : "deepseek-flash"}
                onChange={(event) => setSettings({ ...settings, llmModel: event.target.value })}
              >
                <option value="deepseek-flash">DeepSeek Flash，当前为 V4.1-Flash-1214</option>
                <option value="deepseek-v4-pro">DeepSeek V4 Pro</option>
              </select>
            </Field>
            <Toggle
              label="允许把持仓摘要发给模型"
              checked={settings.llmShareHoldings}
              onChange={(llmShareHoldings) => setSettings({ ...settings, llmShareHoldings })}
            />
            <p className="text-sm text-muted-foreground">
              {settings.llmConfigured
                ? "已配置模型密钥。默认仍只用规则观察。打开上面的开关后，才会把摘要发给模型；发送前会去掉股票名称和代码，改成持仓编号。接口地址只使用服务器上的 LLM_BASE_URL。"
                : "还没有模型密钥。盘中检查会先用行情、量能、均线和板块做规则观察。请在服务器环境变量里填写 LLM_API_KEY。"}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-medium">提醒通道</h2>
            <p className="text-sm text-muted-foreground">
              飞书和钉钉用群自定义机器人的 Webhook。开发者后台的 App ID 和 App Secret 不能代替这个地址。微信可以填企业微信群机器人，或 PushPlus 令牌推到个人微信。地址只保存在服务端，页面只显示是否已配置。
            </p>
            <Channel
              label="飞书机器人 Webhook"
              hint={settings.feishuConfigured ? settings.feishuHint : "未配置"}
              value={feishu}
              onChange={setFeishu}
              onClear={settings.feishuConfigured ? () => clearChannel("feishu") : undefined}
            />
            <Channel
              label="企业微信机器人 Webhook"
              hint={settings.wecomConfigured ? settings.wecomHint : "未配置"}
              value={wecom}
              onChange={setWecom}
              onClear={settings.wecomConfigured ? () => clearChannel("wecom") : undefined}
            />
            <Channel
              label="钉钉机器人 Webhook"
              hint={settings.dingtalkConfigured ? settings.dingtalkHint : "未配置"}
              value={dingtalk}
              onChange={setDingtalk}
              onClear={settings.dingtalkConfigured ? () => clearChannel("dingtalk") : undefined}
            />
            <Field label="钉钉加签密钥，可选">
              <Input value={dingtalkSecret} onChange={(event) => setDingtalkSecret(event.target.value)} placeholder="机器人安全设置里的 SEC 开头密钥" />
            </Field>
            <Channel
              label="PushPlus 令牌，用于个人微信"
              hint={settings.pushplusConfigured ? "已保存" : "未配置"}
              value={pushplus}
              onChange={setPushplus}
              onClear={settings.pushplusConfigured ? () => clearChannel("pushplus") : undefined}
            />
          </section>

          {message ? <p className="rounded-xl bg-muted px-4 py-3 text-sm">{message}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>保存设置</Button>
            <Button type="button" variant="outline" onClick={testNotify} disabled={busy}>发送测试提醒</Button>
          </div>
        </form>
      )}
    </AppShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-xl border border-border px-4 py-3 text-sm">
      <span>{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function Channel({
  label,
  hint,
  value,
  onChange,
  onClear,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label>{label}</Label>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </div>
      <Input value={value} onChange={(event) => onChange(event.target.value)} placeholder="留空表示保持原值" />
      {onClear ? (
        <button type="button" className="text-xs text-muted-foreground underline" onClick={onClear}>清除</button>
      ) : null}
    </div>
  );
}
