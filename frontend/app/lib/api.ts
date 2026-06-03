import type { Application, VerifyResult } from "./types";

// API base injected at build time from the CDK ApiUrl output. Trailing slash
// trimmed so `${API}/verify` is clean.
const API = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

function authHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = window.localStorage.getItem("ttb_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function asError(res: Response): Promise<never> {
  let detail = `Request failed (${res.status})`;
  try {
    const body = await res.json();
    if (body?.error) detail = body.error;
  } catch {
    /* ignore */
  }
  throw new Error(detail);
}

export async function verifyLabel(
  imageBase64: string,
  mimeType: string,
  application: Application | null
): Promise<VerifyResult> {
  if (!API) throw new Error("API URL is not configured (NEXT_PUBLIC_API_URL).");
  const res = await fetch(`${API}/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader() },
    body: JSON.stringify({
      imageBase64,
      mimeType,
      application: application && Object.keys(application).length ? application : null,
    }),
  });
  if (!res.ok) await asError(res);
  return res.json();
}

export async function getConfig(): Promise<{ authMode: string; status: string }> {
  const res = await fetch(`${API}/config`, { headers: authHeader() });
  if (!res.ok) await asError(res);
  return res.json();
}

export function setGuestToken(token: string) {
  if (typeof window !== "undefined") window.localStorage.setItem("ttb_token", token);
}

export const apiConfigured = Boolean(API);
