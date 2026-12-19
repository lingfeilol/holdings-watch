"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";

type Alert = {
  id: string;
  createdAt: string;
  title: string;
  body: string;
  delivered: string;
};

export function AlertsView() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/alerts")
      .then(async (response) => {
        if (!response.ok) throw new Error("提醒记录加载失败");
        const body = await response.json();
        setAlerts(body.alerts);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "加载失败"));
  }, []);

  return (
    <AppShell>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {alerts && alerts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">
          还没有提醒。到持仓页点“立即检查”或竞价分析，或等自动巡检、集合竞价推送跑完。
        </p>
      ) : null}
      <div className="space-y-4">
        {alerts?.map((alert) => (
          <article key={alert.id} className="rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium">{alert.title}</h2>
              <span className="text-xs text-muted-foreground">
                {new Date(alert.createdAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{alert.delivered}</p>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-6">{alert.body}</pre>
          </article>
        ))}
      </div>
    </AppShell>
  );
}
