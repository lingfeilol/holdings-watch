import { requireViewer } from "@/lib/http";
import { markError, replaceTzzbHoldings, takeOauthPending } from "@/lib/store";
import { finishAuthorization, syncLedgerHoldings } from "@/lib/tzzb";

function redirect(path: string) {
  return new Response(null, { status: 302, headers: { Location: path } });
}

export async function GET(request: Request) {
  const viewer = await requireViewer(request, { write: true });
  if (viewer instanceof Response) return redirect("/?ths=failed");
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const failed = url.searchParams.get("error");
  const pending = state ? await takeOauthPending(state, viewer.sub) : null;
  if (failed || !pending || !code) return redirect("/?ths=failed");
  try {
    await finishAuthorization({
      clientId: pending.client_id,
      code,
      verifier: pending.verifier,
      redirectUri: pending.redirect_uri,
    });
  } catch {
    return redirect("/?ths=failed");
  }
  try {
    const holdings = await syncLedgerHoldings();
    await replaceTzzbHoldings(holdings);
    await markError("");
    return redirect("/?ths=ok");
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 160) : "同步失败";
    await markError(reason).catch(() => undefined);
    return redirect(`/?ths=sync-failed&reason=${encodeURIComponent(reason)}`);
  }
}
