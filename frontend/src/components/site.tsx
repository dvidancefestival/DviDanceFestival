import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Instagram, Facebook, Youtube, Globe, Mail, Phone } from "lucide-react";
import { apiGet } from "@/lib/api";
import { LOGO_URL } from "@/lib/format";
import type { PublicEvent } from "@/lib/types";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function usePublicEvent() {
  return useQuery({ queryKey: ["public-event"], queryFn: () => apiGet<PublicEvent>("/public/event"), retry: 1 });
}

// The official PNG has wide transparent padding; frame its artwork bounding box (426,346)-(1186,850)
// of 1611×1298 so the mark renders at a readable size without distortion.
export function Logo({ url, className }: { url?: string | null; className?: string }) {
  if (url) return <img src={url} alt="DVI Dance Festival — Edition V" className={cn("object-contain", className)} data-testid="brand-logo" />;
  return (
    <span className={cn("relative inline-block aspect-[760/504] overflow-hidden", className)} data-testid="brand-logo">
      <img src={LOGO_URL} alt="DVI Dance Festival — Edition V" className="absolute max-w-none" style={{ width: "211.97%", left: "-56.05%", top: "-68.65%" }} />
    </span>
  );
}

export function SiteHeader() {
  const { data } = usePublicEvent();
  return (
    <header className="sticky top-0 z-40 border-b border-cream/10 bg-void/70 backdrop-blur-xl" data-testid="site-header">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center" data-testid="header-home-link">
          <Logo url={data?.event.logo_url} className="h-14 w-auto -my-2" />
        </Link>
        <nav className="hidden items-center gap-7 text-sm text-cream/75 md:flex">
          <a href="/#about" className="transition-colors hover:text-saffron" data-testid="nav-about">About</a>
          <a href="/#agenda" className="transition-colors hover:text-saffron" data-testid="nav-agenda">Agenda</a>
          <a href="/#tickets" className="transition-colors hover:text-saffron" data-testid="nav-tickets">Tickets</a>
          <a href="/#venue" className="transition-colors hover:text-saffron" data-testid="nav-venue">Venue</a>
        </nav>
        <Link to="/book" className={cn(buttonVariants(), "rounded-full px-5 font-semibold transition-shadow hover:shadow-[0_0_24px_rgba(255,173,0,0.4)]")} data-testid="header-book-button">
          Book tickets
        </Link>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const { data } = usePublicEvent();
  const ev = data?.event;
  const s = data?.content.socials ?? {};
  const socials = [
    { k: "instagram", href: s.instagram, Icon: Instagram },
    { k: "facebook", href: s.facebook, Icon: Facebook },
    { k: "youtube", href: s.youtube, Icon: Youtube },
    { k: "website", href: s.website, Icon: Globe },
  ].filter((x) => x.href);
  return (
    <footer className="border-t border-cream/10 bg-[#140116]" data-testid="site-footer">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-3 lg:px-8">
        <div>
          <Logo url={ev?.logo_url} className="h-24 w-auto" />
          <p className="mt-2 max-w-xs text-sm text-cream/60">{ev?.tagline ?? "Edition V"}</p>
        </div>
        <div className="space-y-2 text-sm text-cream/75">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-saffron">Contact</p>
          {ev?.contact_email && <a className="flex items-center gap-2 hover:text-saffron" href={`mailto:${ev.contact_email}`} data-testid="footer-email"><Mail className="size-4" />{ev.contact_email}</a>}
          {ev?.contact_phone && <a className="flex items-center gap-2 hover:text-saffron" href={`tel:${ev.contact_phone}`} data-testid="footer-phone"><Phone className="size-4" />{ev.contact_phone}</a>}
          {!ev?.contact_email && !ev?.contact_phone && <p className="text-cream/50">Contact details coming soon</p>}
        </div>
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-saffron">Follow</p>
          <div className="flex gap-3">
            {socials.length ? socials.map(({ k, href, Icon }) => (
              <a key={k} href={href} target="_blank" rel="noreferrer" className="grid size-10 place-items-center rounded-full border border-cream/15 transition-colors hover:border-saffron hover:text-saffron" data-testid={`footer-social-${k}`}><Icon className="size-4" /></a>
            )) : <p className="text-sm text-cream/50">Social links coming soon</p>}
          </div>
          <p className="pt-6 text-xs text-cream/40">© {new Date().getFullYear()} {ev?.name ?? "DVI Dance Festival"}. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grain min-h-screen">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}

export function StatusPill({ status, tone }: { status: string; tone?: string }) {
  return <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider", tone)} data-testid="status-pill">{status.replace(/_/g, " ")}</span>;
}
