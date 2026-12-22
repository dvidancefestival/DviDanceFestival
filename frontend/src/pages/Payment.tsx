import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Copy, Loader2, Upload, CheckCircle2, Clock, XCircle, Ticket } from "lucide-react";
import { PublicShell } from "@/components/site";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiUpload } from "@/lib/api";
import { errMsg, inr } from "@/lib/format";
import type { PublicBooking } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function Payment() {
  const { reference = "" } = useParams();
  const [sp] = useSearchParams();
  const k = sp.get("k") ?? "";
  const qc = useQueryClient();
  const key = ["public-booking", reference, k];
  const { data: b, isLoading, error } = useQuery({
    queryKey: key, queryFn: () => apiGet<PublicBooking>(`/public/bookings/${reference}?k=${encodeURIComponent(k)}`), enabled: !!k, retry: 1,
  });
  const [utr, setUtr] = useState("");
  const [remarks, setRemarks] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const submit = useMutation({
    mutationFn: () => {
      const f = new FormData();
      f.append("k", k); f.append("utr", utr.trim()); f.append("remarks", remarks); if (file) f.append("screenshot", file);
      return apiUpload<PublicBooking>(`/public/bookings/${reference}/payment`, f);
    },
    onSuccess: (d) => { qc.setQueryData(key, d); toast.success("Payment submitted — verification pending"); },
    onError: (e) => toast.error(errMsg(e)),
  });

  const upiLink = b?.upi_id ? `upi://pay?pa=${encodeURIComponent(b.upi_id)}&pn=${encodeURIComponent(b.upi_payee_name || b.event_name)}&am=${b.total_amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(b.reference)}` : null;
  const canSubmit = b && (b.status === "PENDING_PAYMENT" || b.status === "REJECTED");
  const utrOk = /^[A-Za-z0-9]{6,30}$/.test(utr.trim());

  return (
    <PublicShell>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">Step 3 of 3 · Payment</p>
        <h1 className="mt-3 text-4xl font-bold" data-testid="payment-title">Complete your UPI payment</h1>
        {!k && <p className="mt-6 text-cream/70" data-testid="payment-missing-key">This payment link is incomplete. Please open the full link from your booking confirmation or WhatsApp message.</p>}
        {isLoading && <div className="mt-8 h-64 animate-pulse rounded-2xl bg-panel" />}
        {error && <p className="mt-6 text-destructive" data-testid="payment-error">{errMsg(error)}</p>}
        {b && (
          <div className="mt-8 grid gap-8 lg:grid-cols-12">
            <section className="rounded-2xl border border-cream/10 bg-panel/70 p-6 lg:col-span-5" data-testid="payment-summary">
              <p className="text-xs uppercase tracking-[0.2em] text-cream/50">Booking reference</p>
              <p className="mt-1 font-mono text-2xl font-bold text-saffron" data-testid="payment-reference">{b.reference}</p>
              <p className="mt-3 text-sm text-cream/70">For <span className="text-cream" data-testid="payment-customer-name">{b.customer_name}</span></p>
              <div className="mt-6 space-y-2 border-t border-cream/10 pt-4 text-sm">
                {b.items.map((i, n) => <div key={n} className="flex justify-between"><span>{i.ticket_type_name} × {i.quantity}</span><span className="font-mono">{inr(i.subtotal)}</span></div>)}
                {b.tax_amount > 0 && <div className="flex justify-between text-cream/60"><span>Tax</span><span className="font-mono">{inr(b.tax_amount)}</span></div>}
                {b.fee_amount > 0 && <div className="flex justify-between text-cream/60"><span>Convenience fee</span><span className="font-mono">{inr(b.fee_amount)}</span></div>}
              </div>
              <div className="mt-4 flex items-end justify-between border-t border-cream/10 pt-4">
                <span className="font-semibold">Amount to pay</span>
                <span className="font-mono text-3xl font-bold text-saffron" data-testid="payment-amount">{inr(b.total_amount)}</span>
              </div>
              <StatusBanner b={b} />
            </section>

            <section className="space-y-6 lg:col-span-7">
              {b.status !== "CONFIRMED" && b.status !== "CANCELLED" && (
                <div className="rounded-2xl border border-saffron/30 bg-[#26042a] p-6" data-testid="upi-panel">
                  <div className="flex flex-col gap-6 sm:flex-row">
                    <div className="grid size-52 shrink-0 place-items-center rounded-xl bg-white p-3" data-testid="upi-qr">
                      {b.upi_qr_url ? <img src={b.upi_qr_url} alt="UPI QR code" className="h-full w-full object-contain" />
                        : upiLink ? <QRCodeSVG value={upiLink} size={184} /> : <p className="text-center text-sm text-black/60">UPI QR not configured yet</p>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs uppercase tracking-[0.2em] text-cream/50">UPI ID</p>
                      {b.upi_id ? (
                        <div className="mt-1 flex items-center gap-2">
                          <span className="truncate font-mono text-lg" data-testid="upi-id">{b.upi_id}</span>
                          <Button size="icon-sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(b.upi_id!); toast.success("UPI ID copied"); }} data-testid="copy-upi-button"><Copy /></Button>
                        </div>
                      ) : <p className="mt-1 text-sm italic text-cream/50" data-testid="upi-not-configured">The festival team has not published the UPI ID yet. Please check back shortly.</p>}
                      {upiLink && <a href={upiLink} className={cn(buttonVariants({ variant: "outline" }), "mt-4 rounded-full border-saffron/40 bg-transparent sm:hidden")} data-testid="upi-app-link">Open UPI app</a>}
                      <div className="mt-4 whitespace-pre-line text-sm text-cream/75" data-testid="payment-instructions">
                        {b.payment_instructions || `Pay exactly ${inr(b.total_amount)} using any UPI app, then enter the 12-digit UTR / transaction reference and upload a screenshot below.`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {canSubmit && (
                <form className="rounded-2xl border border-cream/10 bg-panel/70 p-6" onSubmit={(e) => { e.preventDefault(); if (utrOk && file) submit.mutate(); }} data-testid="utr-form">
                  <h2 className="text-2xl font-semibold">Submit payment proof</h2>
                  <div className="mt-5 space-y-5">
                    <div>
                      <Label htmlFor="utr">UTR / transaction reference</Label>
                      <Input id="utr" className="mt-2 h-11 font-mono uppercase" value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={30} placeholder="e.g. 412345678901" aria-describedby="utr-help" data-testid="utr-input" />
                      <p id="utr-help" className="mt-1 text-xs text-cream/50">Find it under “UPI transaction ID / UTR” in your payment app.</p>
                      {utr && !utrOk && <p className="mt-1 text-xs text-destructive" data-testid="utr-error">UTR must be 6–30 letters or digits</p>}
                    </div>
                    <div>
                      <Label htmlFor="shot">Payment screenshot</Label>
                      <label htmlFor="shot" className="mt-2 flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-cream/25 p-4 text-sm text-cream/70 transition-colors hover:border-saffron" data-testid="screenshot-dropzone">
                        <Upload className="size-5 text-saffron" />{file ? file.name : "Choose PNG / JPG / WEBP (max 5 MB)"}
                      </label>
                      <input id="shot" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="screenshot-input" />
                    </div>
                    <div>
                      <Label htmlFor="remarks">Remarks <span className="text-cream/40">(optional)</span></Label>
                      <Textarea id="remarks" className="mt-2" value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} data-testid="payment-remarks-input" />
                    </div>
                    <Button type="submit" className="h-12 w-full rounded-full text-base font-semibold" disabled={!utrOk || !file || submit.isPending} data-testid="submit-payment-button">
                      {submit.isPending && <Loader2 className="animate-spin" />} Submit for verification
                    </Button>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </PublicShell>
  );
}

function StatusBanner({ b }: { b: PublicBooking }) {
  if (b.status === "CONFIRMED" && b.ticket_path)
    return (
      <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4" data-testid="payment-status-confirmed">
        <p className="flex items-center gap-2 font-semibold text-emerald-300"><CheckCircle2 className="size-5" />Payment verified — tickets ready</p>
        <Link to={b.ticket_path} className={cn(buttonVariants(), "mt-3 rounded-full")} data-testid="view-tickets-button"><Ticket />View my tickets</Link>
      </div>
    );
  if (b.status === "PAYMENT_SUBMITTED")
    return <div className="mt-6 rounded-xl border border-saffron/30 bg-saffron/10 p-4 text-sm" data-testid="payment-status-submitted"><p className="flex items-center gap-2 font-semibold text-saffron"><Clock className="size-5" />Verification pending</p><p className="mt-1 text-cream/70">UTR {b.submitted_utr} received. Our team is checking the bank transaction; you'll get your tickets on WhatsApp once verified.</p></div>;
  if (b.status === "REJECTED")
    return <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm" data-testid="payment-status-rejected"><p className="flex items-center gap-2 font-semibold text-red-300"><XCircle className="size-5" />Payment rejected</p><p className="mt-1 text-cream/70">{b.rejection_reason || "The payment could not be verified."} You can submit a new payment proof below.</p></div>;
  if (b.status === "CANCELLED")
    return <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm" data-testid="payment-status-cancelled">This booking has been cancelled.</div>;
  return <div className="mt-6 rounded-xl border border-cream/15 p-4 text-sm text-cream/70" data-testid="payment-status-pending">Awaiting your payment.</div>;
}
