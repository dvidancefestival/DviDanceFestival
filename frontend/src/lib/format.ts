import { ApiError } from "@/lib/api";

export const LOGO_URL =
  "https://customer-assets-gfyr7b9c.emergentagent.net/job_441ba44b-0d12-4737-8734-cf7e34b8c7b3/artifacts/004cb92acdbc78e2_Dvi-Jan-logo.png";

export const inr = (n: number | null | undefined) =>
  `₹${Number(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const fmtDateTime = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";

export const fmtTime = (t: string | null | undefined) => {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  const d = new Date(); d.setHours(h, m);
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
};

export function errMsg(e: unknown): string {
  if (e instanceof ApiError) {
    const b = e.body as { detail?: unknown } | null;
    if (typeof b?.detail === "string") return b.detail;
    if (Array.isArray(b?.detail)) {
      const first = b.detail[0] as { msg?: string; loc?: string[] };
      return `${first?.loc?.slice(-1)[0] ?? "Field"}: ${(first?.msg ?? "invalid").replace("Value error, ", "")}`;
    }
    if (e.status === 503) return "Service is being configured — please try again shortly";
    return `Request failed (${e.status})`;
  }
  if (e instanceof TypeError) return "Network connection lost — check your internet and try again";
  return "Something went wrong";
}

export const STATUS_TONE: Record<string, string> = {
  CONFIRMED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  VERIFIED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  VALID: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  SUCCESS: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  DELIVERED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  READ: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  PAYMENT_SUBMITTED: "bg-saffron/15 text-saffron border-saffron/30",
  SUBMITTED: "bg-saffron/15 text-saffron border-saffron/30",
  PENDING_PAYMENT: "bg-cream/10 text-cream/80 border-cream/20",
  PENDING: "bg-cream/10 text-cream/80 border-cream/20",
  QUEUED: "bg-cream/10 text-cream/80 border-cream/20",
  ACCEPTED: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  SENT: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  REJECTED: "bg-red-500/15 text-red-300 border-red-500/30",
  REVOKED: "bg-red-500/15 text-red-300 border-red-500/30",
  FAILED: "bg-red-500/15 text-red-300 border-red-500/30",
  CANCELLED: "bg-red-500/15 text-red-300 border-red-500/30",
  NOT_CONFIGURED: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  PARTIALLY_REFUNDED: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  REFUNDED: "bg-violet-500/15 text-violet-300 border-violet-500/30",
};

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function waShareLink(mobile: string, text: string) {
  return `https://wa.me/${mobile.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}
