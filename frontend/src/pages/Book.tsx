import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Minus, Plus, ArrowRight } from "lucide-react";
import { PublicShell, usePublicEvent } from "@/components/site";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inr } from "@/lib/format";
import { loadCart, saveCart, validateCustomer, type Cart } from "@/lib/cart";
import { cn } from "@/lib/utils";

export default function Book() {
  const { data, isLoading, isError } = usePublicEvent();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [cart, setCart] = useState<Cart>(() => loadCart());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const types = data?.ticket_types ?? [];

  useEffect(() => {
    const t = params.get("type");
    if (t && !cart.items[t]) setCart((c) => ({ ...c, items: { ...c.items, [t]: 1 } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => saveCart(cart), [cart]);

  const lines = useMemo(() => types.filter((t) => (cart.items[t.id] ?? 0) > 0).map((t) => ({ ...t, qty: cart.items[t.id], sub: t.price * cart.items[t.id] })), [types, cart]);
  const subtotal = lines.reduce((s, l) => s + l.sub, 0);
  const passes = lines.reduce((s, l) => s + l.qty, 0);
  const setQty = (id: string, q: number) => setCart((c) => ({ ...c, items: { ...c.items, [id]: Math.max(0, Math.min(50, q)) } }));

  const proceed = () => {
    const e = validateCustomer(cart);
    if (!passes) e.items = "Select at least one pass";
    if (passes > 50) e.items = "A booking can contain at most 50 passes";
    setErrors(e);
    if (!Object.keys(e).length) nav("/checkout");
  };

  return (
    <PublicShell>
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">Step 1 of 3</p>
        <h1 className="mt-3 text-4xl font-bold sm:text-5xl" data-testid="book-title">Book your passes</h1>
        <div className="mt-10 grid gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {isLoading && <div className="h-32 animate-pulse rounded-2xl bg-panel" />}
            {isError && <p className="text-cream/60" data-testid="book-load-error">Ticket categories could not be loaded. Please refresh in a moment.</p>}
            {!isLoading && !isError && !types.length && <p className="italic text-cream/60" data-testid="book-no-tickets">Ticket sales open soon.</p>}
            {types.map((t, i) => {
              const q = cart.items[t.id] ?? 0;
              return (
                <div key={t.id} className={cn("flex flex-col gap-4 rounded-2xl border p-6 transition-[border-color,background-color] duration-200 sm:flex-row sm:items-center sm:justify-between",
                  q > 0 ? "border-saffron/50 bg-maroon/50" : "border-cream/10 bg-panel/70")} data-testid={`book-type-${i}`}>
                  <div>
                    <h3 className="text-xl font-semibold">{t.name}</h3>
                    <p className="mt-1 max-w-md text-sm text-cream/70">{t.description}</p>
                    <p className="mt-2 font-mono text-lg font-bold text-saffron">{inr(t.price)} <span className="text-xs font-normal text-cream/50">per pass</span></p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Button variant="outline" size="icon-lg" className="size-12 rounded-full border-cream/20 bg-transparent" onClick={() => setQty(t.id, q - 1)} disabled={!q} aria-label={`Fewer ${t.name}`} data-testid={`qty-minus-${i}`}><Minus /></Button>
                    <span className="w-8 text-center font-mono text-xl font-bold" data-testid={`qty-value-${i}`}>{q}</span>
                    <Button size="icon-lg" className="size-12 rounded-full" onClick={() => setQty(t.id, q + 1)} aria-label={`More ${t.name}`} data-testid={`qty-plus-${i}`}><Plus /></Button>
                  </div>
                </div>
              );
            })}
            {errors.items && <p className="text-sm text-destructive" data-testid="book-items-error">{errors.items}</p>}

            <div className="mt-8 rounded-2xl border border-cream/10 bg-panel/70 p-6">
              <h2 className="text-2xl font-semibold">Your details</h2>
              <p className="mt-1 text-sm text-cream/60">No account needed. Tickets are delivered on WhatsApp to this number.</p>
              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label htmlFor="name">Full name</Label>
                  <Input id="name" className="mt-2 h-11" value={cart.customer_name} onChange={(e) => setCart({ ...cart, customer_name: e.target.value })} maxLength={80} data-testid="customer-name-input" />
                  {errors.customer_name && <p className="mt-1 text-xs text-destructive" data-testid="customer-name-error">{errors.customer_name}</p>}
                </div>
                <div>
                  <Label htmlFor="mobile">Mobile (WhatsApp)</Label>
                  <Input id="mobile" inputMode="tel" className="mt-2 h-11" placeholder="98XXXXXXXX" value={cart.customer_mobile} onChange={(e) => setCart({ ...cart, customer_mobile: e.target.value })} maxLength={16} data-testid="customer-mobile-input" />
                  {errors.customer_mobile && <p className="mt-1 text-xs text-destructive" data-testid="customer-mobile-error">{errors.customer_mobile}</p>}
                </div>
                <div>
                  <Label htmlFor="email">Email <span className="text-cream/40">(optional)</span></Label>
                  <Input id="email" type="email" className="mt-2 h-11" value={cart.customer_email} onChange={(e) => setCart({ ...cart, customer_email: e.target.value })} data-testid="customer-email-input" />
                  {errors.customer_email && <p className="mt-1 text-xs text-destructive" data-testid="customer-email-error">{errors.customer_email}</p>}
                </div>
              </div>
            </div>
          </div>

          <aside className="lg:col-span-5">
            <div className="sticky top-24 rounded-2xl border border-saffron/25 bg-[#26042a]/90 p-6 backdrop-blur" data-testid="order-summary">
              <h2 className="text-2xl font-semibold">Order summary</h2>
              <div className="mt-5 space-y-3">
                {lines.length ? lines.map((l) => (
                  <div key={l.id} className="flex justify-between text-sm"><span>{l.name} × {l.qty}</span><span className="font-mono">{inr(l.sub)}</span></div>
                )) : <p className="text-sm text-cream/50">No passes selected yet.</p>}
              </div>
              <div className="mt-5 flex items-end justify-between border-t border-cream/10 pt-5">
                <span className="text-sm text-cream/70">{passes} pass{passes === 1 ? "" : "es"} · subtotal</span>
                <span className="font-mono text-2xl font-bold text-saffron" data-testid="summary-subtotal">{inr(subtotal)}</span>
              </div>
              {(data?.event.tax_percent || data?.event.convenience_fee) ? <p className="mt-2 text-xs text-cream/50">Taxes / fees are added at checkout.</p> : null}
              <Button className="mt-6 h-12 w-full rounded-full text-base font-semibold" onClick={proceed} disabled={!types.length} data-testid="book-continue-button">
                Review order <ArrowRight />
              </Button>
            </div>
          </aside>
        </div>
      </div>
    </PublicShell>
  );
}
