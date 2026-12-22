import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { PublicShell, usePublicEvent } from "@/components/site";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { apiPostWith } from "@/lib/api";
import { cartItems, clearCart, loadCart } from "@/lib/cart";
import { errMsg, inr } from "@/lib/format";
import type { BookingCreate, BookingCreated } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function Checkout() {
  const nav = useNavigate();
  const cart = useMemo(() => loadCart(), []);
  const { data } = usePublicEvent();
  const [agree, setAgree] = useState(false);
  const items = cartItems(cart);
  const types = data?.ticket_types ?? [];
  const lines = items.map((i) => {
    const t = types.find((x) => x.id === i.ticket_type_id);
    return { name: t?.name ?? "…", price: t?.price ?? 0, qty: i.quantity, sub: (t?.price ?? 0) * i.quantity };
  });
  const subtotal = lines.reduce((s, l) => s + l.sub, 0);
  const tax = Math.round(subtotal * (data?.event.tax_percent ?? 0)) / 100;
  const fee = subtotal > 0 ? data?.event.convenience_fee ?? 0 : 0;

  const create = useMutation({
    mutationFn: () => apiPostWith<BookingCreated>("/public/bookings", {
      customer_name: cart.customer_name, customer_mobile: cart.customer_mobile, customer_email: cart.customer_email || null,
      items, confirmed: true,
    } satisfies BookingCreate, { "Idempotency-Key": cart.idem }),
    onSuccess: (b) => {
      const saved = JSON.parse(localStorage.getItem("dvi_bookings") || "[]") as { reference: string; k: string }[];
      localStorage.setItem("dvi_bookings", JSON.stringify([{ reference: b.reference, k: b.access_key }, ...saved].slice(0, 10)));
      clearCart();
      toast.success(`Booking ${b.reference} created — complete your UPI payment`);
      nav(`/payment/${b.reference}?k=${encodeURIComponent(b.access_key)}`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (!items.length) return <Navigate to="/book" replace />;

  return (
    <PublicShell>
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">Step 2 of 3</p>
        <h1 className="mt-3 text-4xl font-bold" data-testid="checkout-title">Review your order</h1>
        <div className="mt-8 rounded-2xl border border-cream/10 bg-panel/70 p-6 sm:p-8">
          <div className="grid gap-1 text-sm text-cream/80">
            <p data-testid="checkout-name"><span className="text-cream/50">Name:</span> {cart.customer_name}</p>
            <p data-testid="checkout-mobile"><span className="text-cream/50">Mobile:</span> {cart.customer_mobile}</p>
            {cart.customer_email && <p><span className="text-cream/50">Email:</span> {cart.customer_email}</p>}
          </div>
          <table className="mt-6 w-full text-sm" data-testid="checkout-items">
            <thead className="text-left text-xs uppercase tracking-wider text-cream/50">
              <tr><th className="pb-3">Category</th><th className="pb-3 text-right">Qty</th><th className="pb-3 text-right">Unit</th><th className="pb-3 text-right">Amount</th></tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-t border-cream/10"><td className="py-3">{l.name}</td><td className="text-right">{l.qty}</td><td className="text-right font-mono">{inr(l.price)}</td><td className="text-right font-mono">{inr(l.sub)}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 space-y-2 border-t border-cream/10 pt-4 text-sm">
            <div className="flex justify-between"><span className="text-cream/60">Subtotal</span><span className="font-mono">{inr(subtotal)}</span></div>
            {tax > 0 && <div className="flex justify-between"><span className="text-cream/60">Tax ({data?.event.tax_percent}%)</span><span className="font-mono">{inr(tax)}</span></div>}
            {fee > 0 && <div className="flex justify-between"><span className="text-cream/60">Convenience fee</span><span className="font-mono">{inr(fee)}</span></div>}
            <div className="flex items-end justify-between pt-2"><span className="font-semibold">Total payable</span><span className="font-mono text-3xl font-bold text-saffron" data-testid="checkout-total">{inr(subtotal + tax + fee)}</span></div>
            <p className="text-xs text-cream/45">Final amount is calculated and locked by our server when you confirm.</p>
          </div>
          <label className="mt-6 flex cursor-pointer items-start gap-3 text-sm text-cream/80">
            <Checkbox checked={agree} onCheckedChange={(v) => setAgree(Boolean(v))} data-testid="checkout-confirm-checkbox" />
            I confirm these details are correct. Tickets are issued only after the payment is verified by the festival team.
          </label>
          <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <Link to="/book" className={cn(buttonVariants({ variant: "ghost" }), "rounded-full")} data-testid="checkout-back-button">Edit order</Link>
            <Button className="h-12 rounded-full px-8 text-base font-semibold" disabled={!agree || create.isPending} onClick={() => create.mutate()} data-testid="checkout-submit-button">
              {create.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Confirm & proceed to payment
            </Button>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
