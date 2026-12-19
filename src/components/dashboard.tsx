"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell, Pct } from "@/components/app-shell";
import { TapeChart } from "@/components/tape-chart";
import type { TapeView } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type HoldingRow = {
  id: string;
  source: string;
  accountName: string | null;
  code: string;
  name: string;
  shares: number;
  costPrice: number | null;
  marketValue: number | null;
  pnlPct: number | null;
  quote: { price: number; changePct: number; quotedAt: string } | null;
  tape: TapeView | null;
};

type DashboardData = {
  clock: string;
  tradingDay: boolean;
  tradingSession: boolean;
  sample: boolean;
  connected: boolean;
  quoteError: string | null;
  index: { price: number; changePct: number } | null;
  totalValue: number;
  holdings: HoldingRow[];
  settings: { monitorIntervalMinutes: number; dailyReportTime: string; monitorEnabled: boolean };
  job: { lastMonitorAt: string | null; lastMonitorSummary: string | null; lastError: string | null };
};

export function Dashboard() {
  const params = useSearchParams();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [shares, setShares] = useState("");
  const [cost, setCost] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const autoSynced = useRef(false);

  async function load() {
    const response = await fetch("/api/dashboard", { cache: "no-store" });
    if (!response.ok) throw new Error("持仓页加载失败");
    setData(await response.json());
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/dashboard", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("持仓页加载失败");
        return response.json();
      })
      .then((body: DashboardData) => {
        if (!cancelled) setData(body);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载失败");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ths = params.get("ths");
  const reason = (params.get("reason") ?? "").replace(/[<>]/g, "").slice(0, 160);
  const authNotice =
    ths === "ok"
      ? "同花顺投资账本已连接，持仓已同步。"
      : ths === "failed"
        ? "授权没有完成，可以再试一次。"
        : ths === "sync-failed"
          ? `授权成功，但持仓同步失败。${reason || "请再点一次同步持仓。"}`
          : null;

  async function run(path: string, label: string) {
    setBusy(label);
    setNotice(null);
    try {
      const response = await fetch(path, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `${label}失败`);
      setNotice(
        typeof body.count === "number"
          ? `已同步 ${body.count} 只持仓`
          : body.delivered
            ? `${body.title}。${body.delivered}`
            : `${label}完成`,
      );
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : `${label}失败`);
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (!data || autoSynced.current || !data.connected || !data.sample) return;
    autoSynced.current = true;
    void (async () => {
      setBusy("同步");
      setNotice(null);
      try {
        const response = await fetch("/api/ths/sync", { method: "POST" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "同步失败");
        setNotice(`已同步 ${body.count} 只持仓`);
        await load();
      } catch (err) {
        setNotice(err instanceof Error ? err.message : "同步失败");
      } finally {
        setBusy(null);
      }
    })();
  }, [data]);

  async function connect() {
    setBusy("授权");
    try {
      const response = await fetch("/api/ths/connect", { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "无法开始授权");
      window.location.href = body.url;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "无法开始授权");
      setBusy(null);
    }
  }

  async function addHolding(event: React.FormEvent) {
    event.preventDefault();
    setBusy("添加");
    try {
      const response = await fetch("/api/holdings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          shares: Number(shares),
          costPrice: cost ? Number(cost) : null,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "添加失败");
      setCode("");
      setShares("");
      setCost("");
      setNotice(`已加入 ${body.name}`);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "添加失败");
    } finally {
      setBusy(null);
    }
  }

  async function removeHolding(id: string) {
    const response = await fetch("/api/holdings", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const body = await response.json();
    setNotice(response.ok ? "已删除手工持仓" : body.error || "删除失败");
    await load();
  }

  return (
    <AppShell>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!data && !error ? <p className="text-sm text-muted-foreground">正在读取持仓和行情…</p> : null}
      {data ? (
        <div className="space-y-6">
          <section className="grid gap-3 sm:grid-cols-3">
            <Stat label="北京时间" value={data.clock} hint={data.tradingSession ? "交易时段" : data.tradingDay ? "今日已收盘或未开盘" : "今日休市"} />
            <Stat
              label="上证指数"
              value={data.index ? data.index.price.toFixed(2) : "—"}
              hint={data.index ? `${data.index.changePct > 0 ? "+" : ""}${data.index.changePct.toFixed(2)}%` : "行情暂不可用"}
            />
            <Stat
              label="持仓市值"
              value={data.totalValue ? data.totalValue.toLocaleString("zh-CN", { maximumFractionDigits: 0 }) : "—"}
              hint={data.sample ? "示例持仓" : data.connected ? "同花顺账本" : "手工持仓"}
            />
          </section>

          {data.sample ? (
            <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              {data.connected
                ? "同花顺账本已连接，但持仓还没有同步上来。正在重新读取账本。"
                : "现在显示的是示例持仓，行情来自公开报价。连接同花顺投资账本，或在下方手工加入股票后，监控会改看你的持仓。"}
            </p>
          ) : null}
          {notice || authNotice ? <p className="rounded-xl bg-muted px-4 py-3 text-sm">{notice || authNotice}</p> : null}
          {data.connected && data.sample && data.job.lastError ? (
            <p className="text-sm text-destructive">同步失败：{data.job.lastError}</p>
          ) : null}
          {data.quoteError ? <p className="text-sm text-destructive">{data.quoteError}</p> : null}

          <div className="flex flex-wrap gap-2">
            <Button onClick={connect} disabled={busy !== null}>连接同花顺账本</Button>
            {data.connected ? (
              <>
                <Button variant="outline" onClick={() => run("/api/ths/sync", "同步")} disabled={busy !== null}>同步持仓</Button>
                <Button variant="outline" onClick={() => run("/api/ths/disconnect", "断开")} disabled={busy !== null}>断开账本</Button>
              </>
            ) : null}
            <Button variant="secondary" onClick={() => run("/api/monitor", "巡检")} disabled={busy !== null}>立即检查</Button>
            <Button variant="secondary" onClick={() => run("/api/report", "日报")} disabled={busy !== null}>生成今日风向</Button>
          </div>

          <p className="text-sm text-muted-foreground">
            自动检查{data.settings.monitorEnabled ? `每 ${data.settings.monitorIntervalMinutes} 分钟一次` : "已暂停"}，日报时间 {data.settings.dailyReportTime}。
            {data.job.lastMonitorSummary ? ` 上次巡检：${data.job.lastMonitorSummary}。` : " 还没有自动巡检记录。"}
            {data.job.lastError ? ` 最近问题：${data.job.lastError}` : ""}
          </p>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-muted/60 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">股票</th>
                  <th className="px-3 py-2 font-medium">现价</th>
                  <th className="px-3 py-2 font-medium">涨跌</th>
                  <th className="px-3 py-2 font-medium">量能</th>
                  <th className="px-3 py-2 font-medium">换手</th>
                  <th className="px-3 py-2 font-medium">主力</th>
                  <th className="px-3 py-2 font-medium">意见</th>
                  <th className="px-3 py-2 font-medium">相对成本</th>
                  <th className="px-3 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {data.holdings.map((holding) => (
                  <tr
                    key={holding.id}
                    className={`cursor-pointer border-t border-border ${selectedId === holding.id || (!selectedId && holding.id === data.holdings[0]?.id) ? "bg-muted/40" : ""}`}
                    onClick={() => setSelectedId(holding.id)}
                  >
                    <td className="px-3 py-3">
                      <div className="font-medium">{holding.name}</div>
                      <div className="text-xs text-muted-foreground">{holding.code}{holding.accountName ? ` · ${holding.accountName}` : ""}</div>
                    </td>
                    <td className="px-3 py-3">{holding.quote ? holding.quote.price.toFixed(2) : "—"}</td>
                    <td className="px-3 py-3"><Pct value={holding.quote?.changePct} /></td>
                    <td className="px-3 py-3">
                      <div>{holding.tape?.volumeState ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">量比 {holding.tape?.quoteVolumeRatio?.toFixed(2) ?? "—"}</div>
                    </td>
                    <td className="px-3 py-3">{holding.tape?.turnoverRate != null ? `${holding.tape.turnoverRate.toFixed(2)}%` : "—"}</td>
                    <td className="px-3 py-3">{formatFlow(holding.tape?.superNet ?? holding.tape?.mainNet ?? null)}</td>
                    <td className="px-3 py-3">{holding.tape?.action ?? "—"}</td>
                    <td className="px-3 py-3"><Pct value={holding.pnlPct} /></td>
                    <td className="px-3 py-3">
                      {holding.source === "manual" ? (
                        <button
                          className="text-xs text-muted-foreground underline"
                          onClick={(event) => {
                            event.stopPropagation();
                            void removeHolding(holding.id);
                          }}
                        >
                          删除
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <TapeDetail holding={data.holdings.find((holding) => holding.id === selectedId) ?? data.holdings[0] ?? null} />

          <form onSubmit={addHolding} className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-4">
            <div>
              <Label htmlFor="code">手工加入代码</Label>
              <Input id="code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="600519" />
            </div>
            <div>
              <Label htmlFor="shares">数量</Label>
              <Input id="shares" value={shares} onChange={(event) => setShares(event.target.value)} placeholder="100" />
            </div>
            <div>
              <Label htmlFor="cost">成本价，可选</Label>
              <Input id="cost" value={cost} onChange={(event) => setCost(event.target.value)} placeholder="1480" />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={busy !== null}>加入监控</Button>
            </div>
          </form>
          <p className="text-xs leading-5 text-muted-foreground">
            行情时间以报价源为准。账本数据取决于同花顺投资账本里已上传的持仓。检查结果只用于提醒，不构成投资建议，也不会下单。
          </p>
        </div>
      ) : null}
    </AppShell>
  );
}

function TapeDetail({ holding }: { holding: HoldingRow | null }) {
  if (!holding) return null;
  const tape = holding.tape;
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-medium">{holding.name} 盘中观察</h2>
        <p className="text-sm text-muted-foreground">{tape?.action ?? "数据不足"}</p>
      </div>
      {tape ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric label="今日成交" value={hands(tape.todayVolume)} hint={`昨日 ${hands(tape.yesterdayVolume)}`} />
            <Metric label="量比 / 进度量比" value={num(tape.quoteVolumeRatio)} hint={`今日相对昨日同期 ${num(tape.paceRatio)}`} />
            <Metric label="换手" value={tape.turnoverRate == null ? "—" : `${tape.turnoverRate.toFixed(2)}%`} hint={`昨日 ${tape.yesterdayTurnover == null ? "—" : `${tape.yesterdayTurnover.toFixed(2)}%`}`} />
            <Metric label="涨跌差" value={pctText(tape.changeDiff)} hint={`昨日 ${pctText(tape.yesterdayChangePct)}，相对上证 ${pctText(tape.vsIndex)}`} />
          </div>
          <p className="text-sm">
            主力净流入 {formatFlow(tape.mainNet)}，超大单 {formatFlow(tape.superNet)}
            {tape.flowDate ? `，资金日期 ${tape.flowDate}` : ""}。
          </p>
          <TapeChart today={tape.todayCurve} yesterday={tape.yesterdayCurve} />
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {tape.reasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
          {tape.dataNote ? <p className="text-xs text-muted-foreground">{tape.dataNote}</p> : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">这只股票的量能和资金数据暂时取不到。</p>
      )}
    </section>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-medium">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function hands(value: number | null): string {
  if (value == null) return "—";
  return `${value.toLocaleString("zh-CN", { maximumFractionDigits: 0 })} 手`;
}

function num(value: number | null): string {
  return value == null ? "—" : value.toFixed(2);
}

function pctText(value: number | null): string {
  if (value == null) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function formatFlow(value: number | null): string {
  if (value == null) return "—";
  const wan = value / 10000;
  if (Math.abs(wan) >= 10000) return `${(wan / 10000).toFixed(2)} 亿`;
  return `${wan.toFixed(0)} 万`;
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-border px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-medium">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
