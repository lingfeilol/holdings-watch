const DEFAULT_LLM_BASE_URL = "https://api.deepseek.com/v1";
const DEFAULT_MODEL = "deepseek-flash";
const ALLOWED_MODELS = new Set(["deepseek-flash", "deepseek-v4-pro"]);
const RETIRED_MODELS = new Set([
  "gpt-4o-mini",
  "deepseek-chat",
  "deepseek-reasoner",
  "deepseek-v4-flash",
  "deepseek-v4-flash-vision-exp",
]);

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
  const configured = process.env.LLM_MODEL?.trim() || fallback.trim() || DEFAULT_MODEL;
  if (RETIRED_MODELS.has(configured)) return DEFAULT_MODEL;
  if (ALLOWED_MODELS.has(configured)) return configured;
  return DEFAULT_MODEL;
}

export function allowedLlmModel(value: string): string | null {
  const model = value.trim();
  if (ALLOWED_MODELS.has(model)) return model;
  if (RETIRED_MODELS.has(model)) return DEFAULT_MODEL;
  return null;
}

export async function completeChat(input: {
  model: string;
  system: string;
  user: string;
  timeoutMs?: number;
}): Promise<string | null> {
  const key = process.env.LLM_API_KEY?.trim();
  const baseUrl = llmBaseUrl();
  if (!key || !baseUrl) return null;
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: llmModel(input.model),
        thinking: { type: "disabled" },
        temperature: 0.3,
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(input.timeoutMs ?? 45000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  }
}
