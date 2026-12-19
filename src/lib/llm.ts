const DEFAULT_LLM_BASE_URL = "https://api.deepseek.com/v1";

function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (host === "::1" || host === "0.0.0.0") return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/** Model endpoint comes only from the server environment, never from saved settings. */
export function llmBaseUrl(): string | null {
  const raw = process.env.LLM_BASE_URL?.trim() || DEFAULT_LLM_BASE_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (isPrivateHost(url.hostname)) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function llmModel(fallback: string): string {
  const configured = process.env.LLM_MODEL?.trim() || fallback;
  const base = llmBaseUrl() ?? "";
  if (!process.env.LLM_MODEL?.trim() && configured === "gpt-4o-mini" && base.includes("api.deepseek.com")) {
    return "deepseek-chat";
  }
  return configured;
}
