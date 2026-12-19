import { rejectCrossSite, requireViewer } from "@/lib/http";
import { marketOf } from "@/lib/market";
import { fetchQuotes } from "@/lib/quotes";
import { addManualHolding, deleteManualHolding } from "@/lib/store";

export async function POST(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const body = (await request.json()) as { code?: string; shares?: number; costPrice?: number | null };
  const code = body.code?.trim() ?? "";
  const shares = Number(body.shares);
  if (!/^\d{6}$/.test(code)) return Response.json({ error: "请输入 6 位股票代码" }, { status: 400 });
  if (!Number.isFinite(shares) || shares <= 0) return Response.json({ error: "数量必须大于 0" }, { status: 400 });
  const market = marketOf(code);
  const quotes = await fetchQuotes([{ code, market }]);
  const quote = quotes.quotes.find((item) => item.code === code && item.symbol !== "sh000001");
  if (!quote) return Response.json({ error: quotes.error || "没有查到这只股票的行情" }, { status: 400 });
  const cost = body.costPrice === null || body.costPrice === undefined ? null : Number(body.costPrice);
  if (cost !== null && (!Number.isFinite(cost) || cost <= 0)) {
    return Response.json({ error: "成本价无效" }, { status: 400 });
  }
  try {
    await addManualHolding({ code, name: quote.name, market, shares, costPrice: cost });
  } catch (error) {
    const message = error instanceof Error ? error.message : "保存失败";
    const status = message.includes("最多") ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
  return Response.json({ ok: true, name: quote.name });
}

export async function DELETE(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return viewer;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const body = (await request.json()) as { id?: string };
  if (!body.id?.startsWith("manual-")) return Response.json({ error: "只能删除手工持仓" }, { status: 400 });
  await deleteManualHolding(body.id);
  return Response.json({ ok: true });
}
