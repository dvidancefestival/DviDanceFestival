import type { CartItem } from "@/lib/types";

export interface Cart { items: Record<string, number>; customer_name: string; customer_mobile: string; customer_email: string; idem: string }
const KEY = "dvi_cart";

export function loadCart(): Cart {
  try {
    const c = JSON.parse(sessionStorage.getItem(KEY) || "null") as Cart | null;
    if (c) return c;
  } catch { /* ignore */ }
  return { items: {}, customer_name: "", customer_mobile: "", customer_email: "", idem: crypto.randomUUID() };
}

export function saveCart(c: Cart) {
  sessionStorage.setItem(KEY, JSON.stringify(c));
}

export function clearCart() {
  sessionStorage.removeItem(KEY);
}

export function cartItems(c: Cart): CartItem[] {
  return Object.entries(c.items).filter(([, q]) => q > 0).map(([ticket_type_id, quantity]) => ({ ticket_type_id, quantity }));
}

export function validateCustomer(c: Pick<Cart, "customer_name" | "customer_mobile" | "customer_email">): Record<string, string> {
  const e: Record<string, string> = {};
  if (c.customer_name.trim().length < 2) e.customer_name = "Enter your full name";
  const m = c.customer_mobile.replace(/[\s\-()]/g, "");
  if (!/^(\+?91)?[6-9]\d{9}$/.test(m) && !/^\+\d{10,15}$/.test(m)) e.customer_mobile = "Enter a valid 10-digit mobile number";
  if (c.customer_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.customer_email)) e.customer_email = "Enter a valid email or leave it blank";
  return e;
}
