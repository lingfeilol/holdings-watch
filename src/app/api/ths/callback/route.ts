import { replaceTzzbHoldings, takeOauthPending } from "@/lib/store";
import { finishAuthorization, syncLedgerHoldings } from "@/lib/tzzb";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const failed = url.searchParams.get("error");
  const pending = state ? await takeOauthPending(state) : null;
  if (failed || !pending || !code) {
    return new Response(null, { status: 302, headers: { Location: "/?ths=failed" } });
  }
  try {
    await finishAuthorization({
      clientId: pending.client_id,
      code,
      verifier: pending.verifier,
      redirectUri: pending.redirect_uri,
    });
    const holdings = await syncLedgerHoldings();
    await replaceTzzbHoldings(holdings);
    return new Response(null, { status: 302, headers: { Location: "/?ths=ok" } });
  } catch {
    return new Response(null, { status: 302, headers: { Location: "/?ths=sync-failed" } });
  }
}
