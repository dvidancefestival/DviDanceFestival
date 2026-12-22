import { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutDashboard, BookOpen, CreditCard, Ticket, ScanLine, UserPlus, FileSpreadsheet, MessageCircle, Settings, LogOut, Menu, WifiOff } from "lucide-react";
import { Logo } from "@/components/site";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import { STATUS_TONE } from "@/lib/format";
import type { AdminMe } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/admin", label: "Dashboard", Icon: LayoutDashboard, end: true },
  { to: "/admin/bookings", label: "Bookings", Icon: BookOpen },
  { to: "/admin/payments", label: "Payments", Icon: CreditCard },
  { to: "/admin/tickets", label: "Tickets", Icon: Ticket },
  { to: "/admin/checkin", label: "Check-in", Icon: ScanLine },
  { to: "/admin/walkins", label: "Walk-ins", Icon: UserPlus },
  { to: "/admin/reports", label: "Reports", Icon: FileSpreadsheet },
  { to: "/admin/messages", label: "Messages", Icon: MessageCircle },
  { to: "/admin/settings", label: "Settings", Icon: Settings },
];

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}

function NavItems({ onNav }: { onNav?: () => void }) {
  return (
    <nav className="space-y-1">
      {NAV.map(({ to, label, Icon, end }) => (
        <NavLink key={to} to={to} end={end} onClick={onNav}
          className={({ isActive }) => cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors", isActive ? "bg-saffron/15 text-saffron" : "text-cream/70 hover:bg-cream/5 hover:text-cream")}
          data-testid={`admin-nav-${label.toLowerCase().replace(/[^a-z]/g, "")}`}>
          <Icon className="size-4" />{label}
        </NavLink>
      ))}
    </nav>
  );
}

export function AdminLayout() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const me = useQuery({ queryKey: ["admin-me"], queryFn: () => apiGet<AdminMe>("/admin/auth/me"), retry: false });
  if (me.error instanceof ApiError && (me.error.status === 401 || me.error.status === 403)) return <Navigate to="/admin/login" replace />;
  const logout = async () => { await apiPost("/admin/auth/logout").catch(() => null); qc.clear(); nav("/admin/login"); };

  return (
    <div className="flex min-h-screen bg-[#140116] text-cream">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-plum bg-[#1d0221] p-5 lg:flex">
        <Logo className="mb-6 h-20 w-auto self-start" />
        <NavItems />
        <div className="mt-auto border-t border-plum pt-4">
          <p className="truncate text-xs text-cream/50" data-testid="admin-email">{me.data?.email ?? "…"}</p>
          <Button variant="ghost" size="sm" className="mt-2 w-full justify-start" onClick={logout} data-testid="admin-logout-button"><LogOut />Sign out</Button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between border-b border-plum px-4 py-3 lg:hidden">
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)} data-testid="admin-menu-button"><Menu /></Button>
          <Logo className="h-12 w-auto" />
          <Button variant="ghost" size="icon" onClick={logout} data-testid="admin-logout-mobile"><LogOut /></Button>
        </div>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="w-64 bg-[#1d0221] p-5">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <NavItems onNav={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        {!online && <div className="flex items-center gap-2 bg-red-900/80 px-6 py-2 text-sm font-semibold" data-testid="offline-banner"><WifiOff className="size-4" />You are offline — nothing can be verified or saved until the connection returns.</div>}
        <main className="p-4 sm:p-6 lg:p-8">{me.data ? <Outlet /> : <div className="h-40 animate-pulse rounded-xl bg-[#220327]" />}</main>
      </div>
    </div>
  );
}

export function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold" data-testid="admin-page-title">{title}</h1>
        {sub && <p className="mt-1 text-sm text-cream/60">{sub}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function Pill({ s }: { s: string | null | undefined }) {
  if (!s) return <span className="text-cream/40">—</span>;
  return <span className={cn("inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider", STATUS_TONE[s] ?? "border-cream/20 text-cream/70")}>{s.replace(/_/g, " ")}</span>;
}

export function Panel({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-xl border border-[#4d0e53] bg-[#220327] p-5", className)} {...rest}>{children}</div>;
}
