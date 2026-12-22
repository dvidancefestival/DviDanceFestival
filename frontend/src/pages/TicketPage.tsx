import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Download, CalendarDays, MapPin, CheckCircle2 } from "lucide-react";
import { PublicShell, Logo } from "@/components/site";
import { Button } from "@/components/ui/button";
import { apiDownload, apiGet } from "@/lib/api";
import { errMsg, fmtDate, fmtDateTime, fmtTime } from "@/lib/format";
import type { TicketBundle } from "@/lib/types";

export default function TicketPage() {
  const { token = "" } = useParams();
  const { data, isLoading, error } = useQuery({ queryKey: ["tickets", token], queryFn: () => apiGet<TicketBundle>(`/public/tickets/${token}`), retry: 1 });
  const dl = (code?: string) =>
    apiDownload(`/public/tickets/${token}/pdf${code ? `?code=${code}` : ""}`, `${data?.reference}-${code ?? "all"}.pdf`).catch((e) => toast.error(errMsg(e)));

  return (
    <PublicShell>
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        {isLoading && <div className="h-80 animate-pulse rounded-3xl bg-panel" />}
        {error && <p className="text-destructive" data-testid="ticket-error">{errMsg(error)}</p>}
        {data && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">Your passes</p>
                <h1 className="mt-2 text-4xl font-bold" data-testid="ticket-page-title">{data.customer_name}</h1>
                <p className="mt-1 font-mono text-cream/70" data-testid="ticket-booking-ref">{data.reference} · {data.tickets.length} ticket{data.tickets.length === 1 ? "" : "s"}</p>
              </div>
              <Button className="rounded-full" onClick={() => dl()} data-testid="download-all-pdf-button"><Download />Download all (PDF)</Button>
            </div>
            <div className="mt-10 grid gap-8 md:grid-cols-2">
              {data.tickets.map((t, i) => (
                <article key={t.ticket_code} className="animate-pop overflow-hidden rounded-3xl border border-saffron/40 bg-[#2e0524] shadow-[0_20px_60px_rgba(0,0,0,0.35)]" style={{ animationDelay: `${i * 70}ms` }} data-testid={`ticket-card-${i}`}>
                  <div className="flex items-center justify-between bg-plum px-6 py-3">
                    <Logo url={data.logo_url} className="h-14 w-auto -my-2" />
                    <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-saffron">Admit one</span>
                  </div>
                  <div className="grid gap-6 p-6 sm:grid-cols-[1fr_auto]">
                    <div className="space-y-3 text-sm">
                      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-saffron" data-testid={`ticket-type-${i}`}>{t.ticket_type_name}</p>
                      <h2 className="text-2xl font-bold leading-tight">{data.event_name}</h2>
                      <p className="flex items-center gap-2 text-cream/80"><CalendarDays className="size-4 text-saffron" />{data.event_date ? fmtDate(data.event_date) : "Date to be announced"}{data.start_time ? ` · ${fmtTime(data.start_time)}` : ""}</p>
                      <p className="flex items-center gap-2 text-cream/80"><MapPin className="size-4 text-saffron" />{data.venue_name || "Venue to be announced"}</p>
                      <p className="pt-2 text-xs text-cream/50">Ticket ID</p>
                      <p className="font-mono text-base font-bold" data-testid={`ticket-code-${i}`}>{t.ticket_code}</p>
                    </div>
                    <div className="flex flex-col items-center gap-2">
                      {t.status === "VALID" && t.qr_payload ? (
                        <div className="rounded-xl bg-white p-3" data-testid={`ticket-qr-${i}`}><QRCodeSVG value={t.qr_payload} size={148} level="M" /></div>
                      ) : <div className="grid size-[172px] place-items-center rounded-xl border border-red-500/40 text-sm font-bold text-red-300" data-testid={`ticket-revoked-${i}`}>REVOKED</div>}
                      {t.checked_in_at && <p className="flex items-center gap-1 text-xs text-emerald-300" data-testid={`ticket-checked-in-${i}`}><CheckCircle2 className="size-3" />Checked in {fmtDateTime(t.checked_in_at)}</p>}
                    </div>
                  </div>
                  {t.status === "VALID" && (
                    <div className="border-t border-dashed border-cream/15 px-6 py-3 text-right">
                      <Button variant="ghost" size="sm" onClick={() => dl(t.ticket_code)} data-testid={`download-ticket-pdf-${i}`}><Download />This ticket (PDF)</Button>
                    </div>
                  )}
                </article>
              ))}
            </div>
            <p className="mt-10 text-center text-xs text-cream/50">Each QR admits one person once. Keep this private link safe — anyone with it can view your tickets.</p>
          </>
        )}
      </div>
    </PublicShell>
  );
}
