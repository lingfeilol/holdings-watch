import { randomBytes } from "node:crypto";
import { readOrigin, rejectCrossSite } from "@/lib/http";
import { saveOauthPending } from "@/lib/store";
import { authorizeUrl, createPkce, registerClient } from "@/lib/tzzb";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const origin = readOrigin(request);
  if (!origin) return Response.json({ error: "无法确认当前页面地址，请从本应用内发起授权" }, { status: 400 });
  const redirectUri = `${origin}/api/ths/callback`;
  try {
    const clientId = await registerClient(redirectUri);
    const pkce = createPkce();
    const state = randomBytes(24).toString("hex");
    await saveOauthPending({ state, clientId, verifier: pkce.verifier, redirectUri });
    return Response.json({
      url: authorizeUrl({ clientId, redirectUri, state, challenge: pkce.challenge }),
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "无法开始同花顺授权" },
      { status: 502 },
    );
  }
}
