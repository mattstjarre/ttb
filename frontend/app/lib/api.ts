import type { Application, VerifyResult } from "./types";

const API = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

// The session token is shared across *.stjarre.com via a domain cookie — the
// same mechanism the dashboard and agent app use. So signing in on
// app.stjarre.com is recognized here automatically (SSO across subdomains).
const TOKEN_COOKIE = "session_token";
const TOKEN_EXPIRY_DAYS = 7;
export const DASHBOARD_URL = "https://app.stjarre.com";

function cookieDomain(): string {
  if (typeof window === "undefined") return "";
  return window.location.hostname.endsWith(".stjarre.com") ? "; domain=.stjarre.com" : "";
}

export function getToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${TOKEN_COOKIE}=([^;]*)`));
  return m ? m[1] : null;
}

export function setToken(token: string): void {
  const expires = new Date(Date.now() + TOKEN_EXPIRY_DAYS * 864e5).toUTCString();
  document.cookie = `${TOKEN_COOKIE}=${token}; expires=${expires}; path=/${cookieDomain()}; SameSite=Lax; Secure`;
}

export function clearToken(): void {
  document.cookie = `${TOKEN_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/${cookieDomain()}; SameSite=Lax; Secure`;
}

export function logout(): void {
  clearToken();
}

function authHeader(): Record<string, string> {
  const token = getToken();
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

// A single verification call is bounded server-side (~5s/label), but allow margin
// for multi-image applications and Lambda cold starts. Lighter GET calls fail fast.
const VERIFY_TIMEOUT_MS = 30000;
const QUICK_TIMEOUT_MS = 12000;

// fetch with an abort-based timeout so a stalled Bedrock/network call never hangs
// the UI. Translates aborts and network failures into friendly, actionable errors;
// HTTP error responses are left for asError() to surface the server's message.
async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = QUICK_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      throw new Error("The request timed out — the label service may be busy. Please try again.");
    }
    throw new Error("Couldn't reach the verification service. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyApplication(
  images: Array<{ base64: string; mimeType: string }>,
  application: Application | null
): Promise<VerifyResult> {
  if (!API) throw new Error("API URL is not configured (NEXT_PUBLIC_API_URL).");
  const res = await fetchWithTimeout(
    `${API}/verify`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader() },
      body: JSON.stringify({
        images: images.map((i) => ({ base64: i.base64, mimeType: i.mimeType })),
        application: application && Object.keys(application).length ? application : null,
      }),
    },
    VERIFY_TIMEOUT_MS
  );
  if (!res.ok) await asError(res);
  return res.json();
}

export async function getConfig(): Promise<{ authMode: string; status: string }> {
  const res = await fetchWithTimeout(`${API}/config`, { headers: authHeader() });
  if (!res.ok) await asError(res);
  return res.json();
}

export interface MeUser {
  email?: string;
  name?: string;
  role?: "admin" | "user";
  isGuest?: boolean;
}

// Access gate: ask the API who we are. 200 = authorized; 403 = signed in but
// the Label Verification tool isn't assigned; 401 = not signed in.
export async function checkAccess(): Promise<{ status: number; authorized: boolean; user: MeUser | null }> {
  const res = await fetchWithTimeout(`${API}/me`, { headers: authHeader() });
  let body: { authorized?: boolean; user?: MeUser } = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON */
  }
  return { status: res.status, authorized: res.ok && !!body.authorized, user: body.user || null };
}

// Exchange a guest access code for a session (the guest "login").
export async function redeemGuest(code: string): Promise<{ token: string; user: { name: string } }> {
  if (!API) throw new Error("API URL is not configured.");
  const res = await fetchWithTimeout(`${API}/auth/redeem-guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) await asError(res);
  const data = await res.json();
  setToken(data.token);
  return data;
}

export const apiConfigured = Boolean(API);
