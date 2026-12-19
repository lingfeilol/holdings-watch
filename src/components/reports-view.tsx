"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";

type Report = {
  id: string;
  createdAt: string;
  title: string;
  body: string;
  source: string;
};

export function ReportsView() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await fetch("/api/reports");
    if (!response.ok) throw new Error("日报加载失败");
    const body = await response.json();
    setReports(body.reports);
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/reports")
      .then(async (response) => {
        if (!response.ok) throw new Error("日报加载失败");
        return response.json();
      })
      .then((body: { reports: Report[] }) => {
        if (!cancelled) setReports(body.reports);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载失败");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function generate() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/report", { method: "POST" });
    const body = await response.json();
    if (!response.ok) setError(body.error || "生成失败");
    await load().catch(() => undefined);
    setBusy(false);
  }

  return (
    <AppShell>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">收盘后按设置时间自动生成。也可以现在手动出一份。</p>
        <Button onClick={generate} disabled={busy}>生成今日风向</Button>
      </div>
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {reports && reports.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">还没有日报。点右上角生成一份，先看示例持仓的风向。</p>
      ) : null}
      <div className="space-y-4">
        {reports?.map((report) => (
          <article key={report.id} className="rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium">{report.title}</h2>
              <span className="text-xs text-muted-foreground">{report.source}</span>
            </div>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-6">{report.body}</pre>
          </article>
        ))}
      </div>
    </AppShell>
  );
}
