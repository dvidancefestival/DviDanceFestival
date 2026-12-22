// Typed fetch layer over the FastAPI backend. Base is the relative "/api" prefix so the
// same code works in dev (Vite proxies /api → :8001) and behind a single origin in prod.
const BASE = "/api";

// Fields are declared, not constructor parameter properties: tsconfig sets
// erasableSyntaxOnly, which rejects `constructor(readonly status: number)`.
export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

type JsonBody = unknown;

// Cookie-session auth needs nothing here: the cookie rides same-origin fetches. Token sign-in
// (Clerk) registers getToken via configureAuthSession (lib/session) or setAuthTokenGetter.
export type TokenGetter = () => Promise<string | null | undefined>;
let getAuthToken: TokenGetter | null = null;
export function setAuthTokenGetter(getter: TokenGetter | null): void {
  getAuthToken = getter;
}

// Extra headers for the next call only (e.g. Idempotency-Key). Admin mutations need X-DVI-CSRF.
async function request<T>(method: string, path: string, body?: JsonBody, extra?: Record<string, string>): Promise<T> {
  const headers: Record<string, string> = { "X-DVI-CSRF": "1", ...(extra ?? {}) };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = await getAuthToken?.();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // FastAPI reports request-validation failures as 422 with a {detail: [...]} body.
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new ApiError(res.status, errBody);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// The response type is yours to declare: nothing infers across the Python boundary, so a
// TS interface here mirrors the endpoint's Pydantic model by hand — keep the two in sync.
export const apiGet = <T>(path: string) => request<T>("GET", path);
export const apiPost = <T>(path: string, body?: JsonBody) => request<T>("POST", path, body ?? null);
export const apiPut = <T>(path: string, body?: JsonBody) => request<T>("PUT", path, body ?? null);
export const apiPatch = <T>(path: string, body?: JsonBody) =>
  request<T>("PATCH", path, body ?? null);
export const apiDelete = <T>(path: string) => request<T>("DELETE", path);
export const apiPostWith = <T>(path: string, body: JsonBody, headers: Record<string, string>) =>
  request<T>("POST", path, body, headers);

// Multipart upload (files) — same error contract as request().
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: "POST", body: form, headers: { "X-DVI-CSRF": "1" } });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return (await res.json()) as T;
}

// Binary download (PDF / Excel) through the same /api origin; cookies ride along.
export async function apiDownload(path: string, filename: string): Promise<void> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
