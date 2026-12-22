import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileSpreadsheet, Loader2, RotateCw, Minus, Plus, AlertTriangle, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiDownload, apiGet, apiPost, apiUpload } from "@/lib/api";
import { errMsg, fmtDateTime, inr } from "@/lib/format";
import type { AdminSettings, CheckinResult, Counter, MessagesResponse, WalkinResult } from "@/lib/types";
import { validateCustomer } from "@/lib/cart";
import { PageHeader, Panel, Pill } from "./AdminLayout";
import { cn } from "@/lib/utils";

export function Walkins() {
  const qc = useQueryClient();
  const { data: s } = useQuery({ queryKey: ["admin-settings"], queryFn: () => apiGet<AdminSettings>("/admin/settings") });
  const { data: counters = [] } = useQuery({ queryKey: ["counters"], queryFn: () => apiGet<Counter[]>("/admin/counters") });
  const types = (s?.ticket_types ?? []).filter((t) => t.is_active);
  const blank = { name: "", mobile: "", email: "", method: "CASH" as "CASH" | "UPI", amount: "", utr: "", remarks: "", confirm: true };
  const [f, setF] = useState(blank);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [shot, setShot] = useState<File | null>(null);
  const [result, setResult] = useState<WalkinResult | null>(null);
  const [checked, setChecked] = useState<Record<string, string>>({});
  const total = types.reduce((a, t) => a + t.price * (qty[t.id] ?? 0), 0);
  const tax = Math.round(total * (s?.event.tax_percent ?? 0)) / 100 + (total > 0 ? s?.event.convenience_fee ?? 0 : 0);
  const counter = localStorage.getItem("dvi_counter") || counters.find((c) => c.is_active)?.id || "";

  const create = useMutation({
    mutationFn: async () => {
      const r = await apiPost<WalkinResult>("/admin/walkins", {
        customer_name: f.name, customer_mobile: f.mobile, customer_email: f.email || null,
        items: Object.entries(qty).filter(([, q]) => q > 0).map(([ticket_type_id, quantity]) => ({ ticket_type_id, quantity })),
        payment_method: f.method, amount_received: Number(f.amount || 0), utr: f.utr || null, remarks: f.remarks || null, confirm_now: f.confirm,
      });
      if (shot) { const fd = new FormData(); fd.append("screenshot", shot); await apiUpload(`/admin/payments/${r.payment_id}/screenshot`, fd); }
      return r;
    },
    onSuccess: (r) => {
      setResult(r); setF(blank); setQty({}); setShot(null); setChecked({});
      toast.success(r.confirmed ? `Walk-in ${r.reference} confirmed — ${r.tickets.length} ticket(s) generated` : `Walk-in ${r.reference} created — UPI payment awaits bank verification`);
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const checkinNow = async (code: string) => {
    try {
      const r = await apiPost<CheckinResult>("/admin/checkin", { code, counter_id: counter });
      setChecked((c) => ({ ...c, [code]: r.result })); r.result === "SUCCESS" ? toast.success(`${code} checked in`) : toast.error(r.message);
    } catch (e) { toast.error(errMsg(e)); }
  };
  const errs = validateCustomer({ customer_name: f.name, customer_mobile: f.mobile, customer_email: f.email });
  const valid = !Object.keys(errs).length && total >= 0 && Object.values(qty).some((q) => q > 0) && (f.method === "UPI" ? f.utr.trim().length >= 6 : Number(f.amount) >= total + tax);

  return (
    <div>
      <PageHeader title="Walk-in registration" sub="Same booking & ticket system as online bookings. UPI walk-ins still need bank verification in Payments." />
      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <Panel className="space-y-5" data-testid="walkin-form">
          <div className="grid gap-4 sm:grid-cols-3">
            <div><Label>Customer name</Label><Input className="mt-1" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="walkin-name-input" /></div>
            <div><Label>Mobile</Label><Input className="mt-1" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} data-testid="walkin-mobile-input" />{f.mobile && errs.customer_mobile && <p className="text-xs text-destructive">{errs.customer_mobile}</p>}</div>
            <div><Label>Email (optional)</Label><Input className="mt-1" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} data-testid="walkin-email-input" /></div>
          </div>
          <div className="space-y-2">
            {types.map((t, i) => (
              <div key={t.id} className="flex items-center justify-between rounded-lg border border-plum p-3">
                <span>{t.name} <span className="font-mono text-saffron">{inr(t.price)}</span></span>
                <div className="flex items-center gap-2">
                  <Button size="icon-sm" variant="outline" onClick={() => setQty({ ...qty, [t.id]: Math.max(0, (qty[t.id] ?? 0) - 1) })} data-testid={`walkin-qty-minus-${i}`}><Minus /></Button>
                  <span className="w-6 text-center font-mono" data-testid={`walkin-qty-${i}`}>{qty[t.id] ?? 0}</span>
                  <Button size="icon-sm" onClick={() => setQty({ ...qty, [t.id]: Math.min(50, (qty[t.id] ?? 0) + 1) })} data-testid={`walkin-qty-plus-${i}`}><Plus /></Button>
                </div>
              </div>
            ))}
            {!types.length && <p className="text-sm text-cream/50">Add ticket categories in Settings first.</p>}
          </div>
          <div className="flex gap-2">
            {(["CASH", "UPI"] as const).map((m) => <Button key={m} variant={f.method === m ? "default" : "outline"} className="flex-1" onClick={() => setF({ ...f, method: m })} data-testid={`walkin-method-${m.toLowerCase()}`}>{m}</Button>)}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {f.method === "CASH" ? <div><Label>Cash received (₹)</Label><Input type="number" className="mt-1" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} data-testid="walkin-amount-input" /></div>
              : <>
                <div><Label>UTR</Label><Input className="mt-1 font-mono uppercase" value={f.utr} onChange={(e) => setF({ ...f, utr: e.target.value })} data-testid="walkin-utr-input" /></div>
                <div><Label>Screenshot (optional)</Label><Input type="file" accept="image/png,image/jpeg,image/webp" className="mt-1" onChange={(e) => setShot(e.target.files?.[0] ?? null)} data-testid="walkin-screenshot-input" /></div>
              </>}
          </div>
          <div><Label>Admin remarks</Label><Textarea className="mt-1" value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} data-testid="walkin-remarks-input" /></div>
          {f.method === "CASH" && <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.confirm} onCheckedChange={(v) => setF({ ...f, confirm: Boolean(v) })} data-testid="walkin-confirm-checkbox" />Cash collected — confirm booking and generate tickets now</label>}
          <div className="flex items-center justify-between border-t border-plum pt-4">
            <span>Payable <span className="font-mono text-2xl font-bold text-saffron" data-testid="walkin-total">{inr(total + tax)}</span></span>
            <Button onClick={() => create.mutate()} disabled={!valid || create.isPending} data-testid="walkin-submit-button">{create.isPending && <Loader2 className="animate-spin" />}Register walk-in</Button>
          </div>
        </Panel>
        <Panel data-testid="walkin-result">
          {result ? (
            <div className="space-y-3">
              <p className="font-mono text-2xl font-bold text-saffron">{result.reference}</p>
              <p className="text-sm">{result.confirmed ? "Confirmed. Optionally check guests in right now (uses central validation):" : "Waiting for UPI verification in Payments. Tickets will be generated after approval."}</p>
              {result.tickets.map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-lg border border-plum p-2 text-sm">
                  <span className="font-mono">{t.ticket_code}</span><span>{t.ticket_type_name}</span>
                  {checked[t.ticket_code] ? <Pill s={checked[t.ticket_code]} /> : <Button size="xs" onClick={() => checkinNow(t.ticket_code)} disabled={!counter} data-testid={`walkin-checkin-${t.ticket_code}`}>Check in now</Button>}
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-cream/50">The registered booking and its tickets will appear here.</p>}
        </Panel>
      </div>
    </div>
  );
}

export function Reports() {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { await apiDownload("/admin/reports/master.xlsx", "DVI_Festival_Master_Report.xlsx"); toast.success("Excel export successful"); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <PageHeader title="Reports" sub="Generated live from the database. Every export is recorded in the audit log." />
      <Panel className="max-w-2xl">
        <FileSpreadsheet className="size-10 text-saffron" />
        <h2 className="mt-3 text-2xl font-bold">DVI_Festival_Master_Report.xlsx</h2>
        <ul className="mt-3 list-inside list-disc text-sm text-cream/70">
          <li>Event Summary — bookings, value, submitted vs verified vs pending vs rejected, refunds, net collections, attendance %</li>
          <li>Master Guest Database — one row per ticket holder</li><li>Payment Ledger</li><li>Ticket Register (no QR tokens)</li><li>Attendance Register</li><li>Walk-in Register</li>
        </ul>
        <Button className="mt-6 rounded-full" onClick={run} disabled={busy} data-testid="export-excel-button">{busy ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />}Download master report</Button>
      </Panel>
    </div>
  );
}

export function Messages() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["messages"], queryFn: () => apiGet<MessagesResponse>("/admin/messages"), refetchInterval: 15000 });
  const retry = useMutation({
    mutationFn: (id: string) => apiPost<{ status: string; last_error: string | null }>(`/admin/messages/${id}/retry`),
    onSuccess: (r) => { r.status === "ACCEPTED" ? toast.success("Accepted by WhatsApp — awaiting delivery confirmation") : toast.error(`Delivery ${r.status}: ${r.last_error ?? ""}`); qc.invalidateQueries({ queryKey: ["messages"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div>
      <PageHeader title="WhatsApp messages" sub="'Accepted' means Meta accepted the request; 'Delivered'/'Read' come only from Meta's delivery webhooks." />
      {data && !data.configured && (
        <Panel className="mb-4 border-orange-500/40 bg-orange-950/40" data-testid="whatsapp-not-configured">
          <p className="flex items-center gap-2 font-semibold text-orange-200"><AlertTriangle className="size-4" />WhatsApp Cloud API is not configured — messages are logged as NOT CONFIGURED and nothing is sent.</p>
          <p className="mt-1 text-sm text-cream/70">Tickets remain valid. Use “Share manually on WhatsApp” from a booking. Missing: {Object.entries(data.config).filter(([, v]) => !v).map(([k]) => k).join(", ")}</p>
        </Panel>
      )}
      <Panel className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Booking</TableHead><TableHead>Recipient</TableHead><TableHead>Job</TableHead><TableHead>Delivery</TableHead><TableHead>Attempts</TableHead><TableHead>Error</TableHead><TableHead>Updated</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {(data?.jobs ?? []).map((j) => (
              <TableRow key={j.id} data-testid={`message-row-${j.id}`}>
                <TableCell className="text-xs">{j.message_type}</TableCell><TableCell className="font-mono text-xs">{j.reference}</TableCell><TableCell className="font-mono text-xs">{j.recipient}</TableCell>
                <TableCell><Pill s={j.status} /></TableCell><TableCell><Pill s={j.delivery_status} /></TableCell><TableCell>{j.attempts}</TableCell>
                <TableCell className="max-w-64 truncate text-xs text-red-200" title={j.last_error ?? ""}>{j.last_error}</TableCell>
                <TableCell className="text-xs text-cream/50">{fmtDateTime(j.updated_at)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {(j.status === "FAILED" || j.status === "NOT_CONFIGURED") && <Button size="xs" variant="outline" onClick={() => retry.mutate(j.id)} disabled={retry.isPending} data-testid={`message-retry-${j.id}`}><RotateCw />Retry</Button>}
                  {(j.status === "FAILED" || j.status === "NOT_CONFIGURED") && <a className={cn("ml-1 inline-flex items-center gap-1 text-xs text-emerald-300 hover:underline")} target="_blank" rel="noreferrer" href={`https://wa.me/${j.recipient}`} data-testid={`message-manual-${j.id}`}><MessageCircle className="size-3" />Manual</a>}
                </TableCell>
              </TableRow>
            ))}
            {!data?.jobs.length && <TableRow><TableCell colSpan={9} className="py-10 text-center text-cream/50">No messages yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}
