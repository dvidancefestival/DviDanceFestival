import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Download, ExternalLink, MessageCircle, Send } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiDownload, apiGet, apiPost } from "@/lib/api";
import { errMsg, fmtDateTime, inr, waShareLink } from "@/lib/format";
import type { BookingDetail } from "@/lib/types";
import { Pill } from "./AdminLayout";
import { PaymentActions } from "./PaymentActions";

export function BookingSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["booking", id], queryFn: () => apiGet<BookingDetail>(`/admin/bookings/${id}`), enabled: !!id });
  const [reason, setReason] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["booking", id] }); qc.invalidateQueries({ queryKey: ["bookings"] }); qc.invalidateQueries({ queryKey: ["payments"] }); };
  const cancel = useMutation({ mutationFn: () => apiPost(`/admin/bookings/${id}/cancel`, { reason }), onSuccess: () => { toast.success("Booking cancelled; its tickets were revoked"); setReason(""); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const resend = useMutation({ mutationFn: () => apiPost(`/admin/bookings/${id}/resend`), onSuccess: () => { toast.success("Delivery of the existing tickets queued — check Messages for status"); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const b = data?.booking;

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto bg-[#1d0221] sm:max-w-2xl" data-testid="booking-sheet">
        <SheetTitle className="sr-only">Booking details</SheetTitle>
        {isLoading || !data || !b ? <div className="m-6 h-40 animate-pulse rounded-xl bg-[#220327]" /> : (
          <div className="space-y-6 p-6 text-sm">
            <div>
              <div className="flex flex-wrap items-center gap-3"><h2 className="font-mono text-2xl font-bold text-saffron" data-testid="sheet-reference">{b.reference}</h2><Pill s={b.status} /><Pill s={b.source} /></div>
              <p className="mt-2 text-base">{b.customer_name} · {b.customer_mobile}{b.customer_email ? ` · ${b.customer_email}` : ""}</p>
              <p className="text-cream/50">Created {fmtDateTime(b.created_at)}{b.cancel_reason ? ` · Cancelled: ${b.cancel_reason}` : ""}</p>
            </div>
            <section>
              <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wider text-cream/50">Items (prices captured at booking)</h3>
              {data.items.map((i, n) => <div key={n} className="flex justify-between border-b border-plum py-1.5"><span>{i.ticket_type_name} × {i.quantity} @ {inr(i.unit_price)}</span><span className="font-mono">{inr(i.subtotal)}</span></div>)}
              <div className="flex justify-between pt-2 font-semibold"><span>Total</span><span className="font-mono text-saffron">{inr(b.total_amount)}</span></div>
            </section>
            <section>
              <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wider text-cream/50">Payments</h3>
              {data.payments.map((p) => (
                <div key={p.id} className="mb-3 rounded-lg border border-plum p-3" data-testid={`sheet-payment-${p.id}`}>
                  <div className="flex flex-wrap items-center gap-2"><Pill s={p.status} /><span>{p.method}</span><span className="font-mono">{p.utr ?? "no UTR"}</span><span className="font-mono">{inr(p.amount)}</span></div>
                  <p className="mt-1 text-xs text-cream/50">Submitted {fmtDateTime(p.submitted_at)}{p.verified_by_email ? ` · by ${p.verified_by_email} ${fmtDateTime(p.verified_at)}` : ""}{p.rejection_reason ? ` · Reason: ${p.rejection_reason}` : ""}</p>
                  {!!p.refunds?.length && p.refunds.map((r) => <p key={r.id} className="text-xs text-violet-300">Refund {inr(r.amount)} on {r.refund_date} ref {r.reference ?? "—"} by {r.recorded_by_email}</p>)}
                  <PaymentActions p={{ ...p, reference: b.reference }} onDone={refresh} />
                </div>
              ))}
            </section>
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-sans text-xs font-semibold uppercase tracking-wider text-cream/50">Tickets ({data.tickets.length})</h3>
                {b.status === "CONFIRMED" && <div className="flex gap-2">
                  <Button size="xs" variant="outline" onClick={() => apiDownload(`/admin/bookings/${id}/pdf`, `${b.reference}-tickets.pdf`).catch((e) => toast.error(errMsg(e)))} data-testid="sheet-download-pdf"><Download />PDF</Button>
                  <Button size="xs" onClick={() => resend.mutate()} disabled={resend.isPending} data-testid="sheet-resend-button"><Send />Resend</Button>
                </div>}
              </div>
              {data.tickets.map((t) => <div key={t.id} className="flex items-center justify-between border-b border-plum py-1.5"><span className="font-mono">{t.ticket_code}</span><span>{t.ticket_type_name}</span><Pill s={t.checked_in_at ? "SUCCESS" : t.status} /></div>)}
              {!data.tickets.length && <p className="text-cream/50">Tickets are generated only after payment approval.</p>}
            </section>
            <section>
              <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wider text-cream/50">Customer links & manual WhatsApp fallback</h3>
              <div className="flex flex-wrap gap-2">
                <a className="inline-flex items-center gap-1 text-saffron hover:underline" href={data.links.payment} target="_blank" rel="noreferrer" data-testid="sheet-payment-link"><ExternalLink className="size-3" />Payment page</a>
                {data.links.ticket && <a className="inline-flex items-center gap-1 text-saffron hover:underline" href={data.links.ticket} target="_blank" rel="noreferrer" data-testid="sheet-ticket-link"><ExternalLink className="size-3" />Ticket page</a>}
                <a className="inline-flex items-center gap-1 text-emerald-300 hover:underline" target="_blank" rel="noreferrer" data-testid="sheet-wa-share"
                  href={waShareLink(b.customer_mobile, data.links.ticket ? `Hi ${b.customer_name}, your DVI Dance Festival tickets (${b.reference}): ${data.links.ticket}` : `Hi ${b.customer_name}, complete your DVI Dance Festival payment for ${b.reference}: ${data.links.payment}`)}>
                  <MessageCircle className="size-3" />Share manually on WhatsApp</a>
              </div>
            </section>
            <section>
              <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wider text-cream/50">WhatsApp delivery</h3>
              {data.messages.map((m) => <div key={m.id} className="flex items-center justify-between gap-2 border-b border-plum py-1.5"><span>{m.message_type}</span><Pill s={m.status} /><span className="max-w-56 truncate text-xs text-cream/50" title={m.last_error ?? ""}>{m.last_error}</span></div>)}
            </section>
            <section>
              <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wider text-cream/50">Status history & audit</h3>
              {data.history.map((h) => <p key={h.id} className="text-xs text-cream/70">{fmtDateTime(h.created_at)} · {h.from_status ?? "—"} → {h.to_status}{h.admin_email ? ` · ${h.admin_email}` : ""}{h.reason ? ` · ${h.reason}` : ""}</p>)}
              {data.audit.map((a) => <p key={a.id} className="text-xs text-cream/50">{fmtDateTime(a.created_at)} · {a.action} · {a.admin_email ?? "system"}</p>)}
            </section>
            {b.status !== "CANCELLED" && (
              <section className="rounded-lg border border-red-500/30 p-4">
                <h3 className="font-sans text-sm font-semibold text-red-300">Cancel booking</h3>
                <Textarea className="mt-2" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="cancel-reason-input" />
                <Button variant="destructive" size="sm" className="mt-2" disabled={reason.trim().length < 3 || cancel.isPending} onClick={() => cancel.mutate()} data-testid="cancel-booking-button"><Ban />Cancel booking & revoke tickets</Button>
              </section>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
