import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QrScanner from "qr-scanner";
import { toast } from "sonner";
import { Camera, CameraOff, CheckCircle2, XCircle, AlertTriangle, Search, Ban, History, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPost } from "@/lib/api";
import { errMsg, fmtDateTime } from "@/lib/format";
import type { CheckinResult, Counter, TicketRow } from "@/lib/types";
import { PageHeader, Panel, Pill, useOnline } from "./AdminLayout";

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 220; o.connect(g); g.connect(ctx.destination); g.gain.value = 0.15;
    o.start(); o.stop(ctx.currentTime + (ok ? 0.15 : 0.45));
    navigator.vibrate?.(ok ? 80 : [100, 60, 100]);
  } catch { /* audio unavailable */ }
}

export default function Checkin() {
  const online = useOnline();
  const qc = useQueryClient();
  const { data: counters = [] } = useQuery({ queryKey: ["counters"], queryFn: () => apiGet<Counter[]>("/admin/counters") });
  const [counter, setCounter] = useState(() => localStorage.getItem("dvi_counter") ?? "");
  const [manual, setManual] = useState("");
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [camOn, setCamOn] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);
  const active = counters.filter((c) => c.is_active);

  useEffect(() => { if (counter) localStorage.setItem("dvi_counter", counter); }, [counter]);

  const scan = useMutation({
    mutationFn: (code: string) => apiPost<CheckinResult>("/admin/checkin", { code, counter_id: counter }),
    onSuccess: (r) => { setResult(r); beep(r.result === "SUCCESS"); qc.invalidateQueries({ queryKey: ["checkin-search"] }); },
    onError: (e) => { toast.error(errMsg(e)); },
    onSettled: () => { setTimeout(() => { busy.current = false; }, 1500); },
  });
  const submit = (code: string) => {
    if (!navigator.onLine) { toast.error("Offline — this ticket cannot be validated until the connection returns"); return; }
    if (!counter) { toast.error("Select your entry counter first"); return; }
    if (busy.current) return;
    busy.current = true; scan.mutate(code);
  };

  useEffect(() => {
    if (!camOn || !video.current) return;
    const s = new QrScanner(video.current, (r) => submit(r.data), { returnDetailedScanResult: true, highlightScanRegion: true, maxScansPerSecond: 4 });
    s.start().catch(() => { toast.error("Camera unavailable — allow camera access or use manual entry"); setCamOn(false); });
    return () => { s.stop(); s.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camOn, counter]);

  const found = useQuery({ queryKey: ["checkin-search", search], queryFn: () => apiGet<TicketRow[]>(`/admin/checkin/search?q=${encodeURIComponent(search)}`), enabled: search.trim().length >= 2 });
  const [contingency, setContingency] = useState<TicketRow[] | null>(() => JSON.parse(localStorage.getItem("dvi_contingency") || "null"));
  const saveContingency = async () => {
    try { const r = await apiGet<TicketRow[]>("/admin/checkin/contingency"); localStorage.setItem("dvi_contingency", JSON.stringify(r)); setContingency(r); toast.success(`Saved read-only list of ${r.length} tickets on this device`); }
    catch (e) { toast.error(errMsg(e)); }
  };

  const ok = result?.result === "SUCCESS";
  return (
    <div>
      <PageHeader title="Entry check-in" sub="Every scan is validated centrally — a ticket can be admitted only once across all counters.">
        <Select value={counter} onValueChange={setCounter}>
          <SelectTrigger className="w-56" data-testid="counter-select"><SelectValue>{(v) => counters.find((c) => c.id === v)?.name ?? "Select counter"}</SelectValue></SelectTrigger>
          <SelectContent>{active.map((c) => <SelectItem key={c.id} value={c.id} data-testid={`counter-option-${c.name.replace(/\s+/g, "-").toLowerCase()}`}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
      </PageHeader>

      {!online && (
        <Panel className="mb-4 border-red-500/50 bg-red-950/60" data-testid="checkin-offline-warning">
          <p className="font-semibold text-red-200">Offline: tickets CANNOT be validated. Do not admit anyone based on this screen.</p>
          {contingency && <p className="mt-1 text-sm text-red-200/80">Read-only contingency list below is for reference only (saved {contingency.length} tickets); it does not prove a ticket is unused.</p>}
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <div className="relative aspect-square overflow-hidden rounded-xl bg-black sm:aspect-video">
            <video ref={video} className="h-full w-full object-cover" muted playsInline data-testid="scanner-video" />
            {!camOn && <div className="absolute inset-0 grid place-items-center text-cream/50"><Camera className="size-10" /></div>}
          </div>
          <Button className="mt-4 h-12 w-full rounded-full" variant={camOn ? "outline" : "default"} onClick={() => setCamOn(!camOn)} disabled={!counter} data-testid="toggle-camera-button">
            {camOn ? <><CameraOff />Stop camera</> : <><Camera />Start camera scanner</>}
          </Button>
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { submit(manual.trim()); setManual(""); } }}>
            <Input className="h-12 font-mono uppercase" placeholder="Manual ticket ID e.g. DVI-T-XXXXXXXX" value={manual} onChange={(e) => setManual(e.target.value)} data-testid="manual-ticket-input" />
            <Button type="submit" className="h-12" disabled={!counter || scan.isPending} data-testid="manual-checkin-button">Check in</Button>
          </form>
        </Panel>

        <div>
          {result ? (
            <div key={`${result.ticket_code}-${result.checked_in_at}-${result.result}`} className={`animate-pop rounded-2xl border-2 p-8 ${ok ? "border-emerald-400 bg-[#0f381e]" : "border-red-400 bg-[#4d0c15]"}`} data-testid="checkin-result-panel">
              <div className="flex items-center gap-3">
                {ok ? <CheckCircle2 className="size-12 text-emerald-300" /> : result.result === "DUPLICATE" ? <AlertTriangle className="size-12 text-red-300" /> : <XCircle className="size-12 text-red-300" />}
                <div>
                  <p className={`font-sans text-3xl font-black ${ok ? "text-emerald-200" : "text-red-200"}`} data-testid="checkin-result-status">{ok ? "ADMIT" : result.result === "DUPLICATE" ? "ALREADY USED" : result.result.replace("_", " ")}</p>
                  <p className="text-sm" data-testid="checkin-result-message">{result.message}</p>
                </div>
              </div>
              {result.ticket_code && (
                <dl className="mt-6 grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-cream/50">Guest</dt><dd className="text-lg font-semibold" data-testid="checkin-result-name">{result.customer_name}</dd></div>
                  <div><dt className="text-cream/50">Category</dt><dd className="text-lg font-semibold">{result.ticket_type_name}</dd></div>
                  <div><dt className="text-cream/50">Ticket ID</dt><dd className="font-mono" data-testid="checkin-result-ticket">{result.ticket_code}</dd></div>
                  <div><dt className="text-cream/50">Booking</dt><dd className="font-mono">{result.booking_reference}</dd></div>
                  {ok && <><div><dt className="text-cream/50">Checked in</dt><dd>{fmtDateTime(result.checked_in_at)}</dd></div><div><dt className="text-cream/50">Counter</dt><dd>{result.counter_name}</dd></div></>}
                  {result.result === "DUPLICATE" && <div className="col-span-2 rounded-lg bg-black/30 p-3" data-testid="checkin-previous-details">Previously checked in <b>{fmtDateTime(result.previous_checked_in_at)}</b> at <b>{result.previous_counter_name}</b> by {result.previous_admin_email}</div>}
                </dl>
              )}
            </div>
          ) : <Panel className="grid h-full min-h-64 place-items-center text-center text-cream/50" data-testid="checkin-idle">{counter ? "Scan a ticket QR or enter a ticket ID" : "Select your counter to begin"}</Panel>}
        </div>
      </div>

      <Panel className="mt-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-64 flex-1"><Search className="absolute top-2.5 left-3 size-4 text-cream/40" /><Input className="pl-9" placeholder="Find by booking reference, name or mobile" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="checkin-search-input" /></div>
          <Button variant="outline" size="sm" onClick={saveContingency} disabled={!online} data-testid="save-contingency-button"><Download />Save offline reference list</Button>
        </div>
        <Table className="mt-3">
          <TableHeader><TableRow><TableHead>Ticket</TableHead><TableHead>Guest</TableHead><TableHead>Category</TableHead><TableHead>Booking</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {(online ? found.data ?? [] : (contingency ?? []).filter((t) => search.length >= 2 && `${t.reference} ${t.customer_name}`.toLowerCase().includes(search.toLowerCase()))).map((t) => (
              <TableRow key={t.ticket_code} data-testid={`checkin-search-row-${t.ticket_code}`}>
                <TableCell className="font-mono">{t.ticket_code}</TableCell><TableCell>{t.customer_name}</TableCell><TableCell>{t.ticket_type_name}</TableCell><TableCell className="font-mono">{t.reference}</TableCell>
                <TableCell><Pill s={t.checked_in_at ? "SUCCESS" : t.status} /></TableCell>
                <TableCell>{online && t.status === "VALID" && !t.checked_in_at && <Button size="xs" onClick={() => submit(t.ticket_code)} disabled={!counter} data-testid={`checkin-row-button-${t.ticket_code}`}>Check in</Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}

export function Tickets() {
  const qc = useQueryClient();
  const [q, setQ] = useState(""); const [revoke, setRevoke] = useState<TicketRow | null>(null); const [reason, setReason] = useState("");
  const [hist, setHist] = useState<TicketRow | null>(null);
  const { data = [] } = useQuery({ queryKey: ["tickets", q], queryFn: () => apiGet<TicketRow[]>(`/admin/tickets?q=${encodeURIComponent(q)}`) });
  const history = useQuery({ queryKey: ["ticket-history", hist?.id], queryFn: () => apiGet<{ id: string; status: string; counter_name: string; admin_email: string; scanned_at: string }[]>(`/admin/tickets/${hist!.id}/checkins`), enabled: !!hist });
  const doRevoke = useMutation({ mutationFn: () => apiPost(`/admin/tickets/${revoke!.id}/revoke`, { reason }), onSuccess: () => { toast.success("Ticket revoked"); setRevoke(null); setReason(""); qc.invalidateQueries({ queryKey: ["tickets"] }); }, onError: (e) => toast.error(errMsg(e)) });
  const resend = useMutation({ mutationFn: (bookingId: string) => apiPost(`/admin/bookings/${bookingId}/resend`), onSuccess: () => toast.success("Existing tickets queued for re-delivery"), onError: (e) => toast.error(errMsg(e)) });
  return (
    <div>
      <PageHeader title="Tickets" sub={`${data.length} tickets shown`} />
      <Panel className="mb-4"><div className="relative"><Search className="absolute top-2.5 left-3 size-4 text-cream/40" /><Input className="pl-9" placeholder="Ticket ID, booking reference, name or mobile" value={q} onChange={(e) => setQ(e.target.value)} data-testid="tickets-search-input" /></div></Panel>
      <Panel className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Ticket ID</TableHead><TableHead>Booking</TableHead><TableHead>Guest</TableHead><TableHead>Category</TableHead><TableHead>Status</TableHead><TableHead>Check-in</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {data.map((t) => (
              <TableRow key={t.id} data-testid={`ticket-row-${t.ticket_code}`}>
                <TableCell className="font-mono text-saffron">{t.ticket_code}</TableCell><TableCell className="font-mono">{t.reference}</TableCell><TableCell>{t.customer_name}</TableCell><TableCell>{t.ticket_type_name}</TableCell>
                <TableCell><Pill s={t.status} />{t.revoke_reason && <p className="text-xs text-cream/50">{t.revoke_reason}</p>}</TableCell>
                <TableCell className="text-xs">{t.checked_in_at ? `${fmtDateTime(t.checked_in_at)} · ${t.counter_name ?? ""}` : "—"}</TableCell>
                <TableCell className="space-x-1 whitespace-nowrap">
                  <Button size="icon-xs" variant="ghost" title="Check-in history" onClick={() => setHist(t)} data-testid={`ticket-history-${t.ticket_code}`}><History /></Button>
                  {t.status === "VALID" && <Button size="xs" variant="ghost" onClick={() => resend.mutate(t.booking_id!)} data-testid={`ticket-resend-${t.ticket_code}`}>Resend</Button>}
                  {t.status === "VALID" && <Button size="xs" variant="destructive" onClick={() => setRevoke(t)} data-testid={`ticket-revoke-${t.ticket_code}`}><Ban />Revoke</Button>}
                </TableCell>
              </TableRow>
            ))}
            {!data.length && <TableRow><TableCell colSpan={7} className="py-10 text-center text-cream/50">No tickets yet — tickets appear after payment approval.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Panel>
      <Dialog open={!!revoke} onOpenChange={(o) => !o && setRevoke(null)}>
        <DialogContent className="bg-[#1d0221]"><DialogHeader><DialogTitle>Revoke {revoke?.ticket_code}</DialogTitle></DialogHeader>
          <Textarea placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="revoke-reason-input" />
          <Button variant="destructive" disabled={reason.trim().length < 3 || doRevoke.isPending} onClick={() => doRevoke.mutate()} data-testid="revoke-confirm-button">Revoke ticket</Button>
        </DialogContent>
      </Dialog>
      <Dialog open={!!hist} onOpenChange={(o) => !o && setHist(null)}>
        <DialogContent className="bg-[#1d0221]"><DialogHeader><DialogTitle>Scan history · {hist?.ticket_code}</DialogTitle></DialogHeader>
          <div className="space-y-2 text-sm" data-testid="ticket-history-list">
            {(history.data ?? []).map((h) => <div key={h.id} className="flex justify-between gap-2"><Pill s={h.status} /><span>{h.counter_name}</span><span className="text-cream/60">{fmtDateTime(h.scanned_at)}</span><span className="text-xs text-cream/50">{h.admin_email}</span></div>)}
            {!history.data?.length && <p className="text-cream/50">No scans yet.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
