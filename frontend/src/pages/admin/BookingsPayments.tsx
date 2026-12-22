import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet } from "@/lib/api";
import { fmtDateTime, inr } from "@/lib/format";
import type { BookingRow, PaymentRow } from "@/lib/types";
import { PageHeader, Panel, Pill } from "./AdminLayout";
import { BookingSheet } from "./BookingSheet";
import { PaymentActions } from "./PaymentActions";

const ALL = "ALL";
function StatusSelect({ value, onChange, options, id }: { value: string; onChange: (v: string) => void; options: string[]; id: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-48" data-testid={id}><SelectValue>{(v) => (v === ALL ? "All statuses" : String(v).replace(/_/g, " "))}</SelectValue></SelectTrigger>
      <SelectContent>{[ALL, ...options].map((o) => <SelectItem key={o} value={o}>{o === ALL ? "All statuses" : o.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function Bookings() {
  const [q, setQ] = useState(""); const [status, setStatus] = useState(ALL); const [source, setSource] = useState(ALL);
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [open, setOpen] = useState<string | null>(null);
  const params = new URLSearchParams();
  if (q) params.set("q", q); if (status !== ALL) params.set("status", status); if (source !== ALL) params.set("source", source);
  if (from) params.set("date_from", from); if (to) params.set("date_to", to);
  const { data = [], isFetching } = useQuery({ queryKey: ["bookings", params.toString()], queryFn: () => apiGet<BookingRow[]>(`/admin/bookings?${params}`) });
  return (
    <div>
      <PageHeader title="Bookings" sub={`${data.length} shown${isFetching ? " · updating…" : ""}`} />
      <Panel className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1"><Search className="absolute top-2.5 left-3 size-4 text-cream/40" /><Input className="pl-9" placeholder="Reference, name or mobile" value={q} onChange={(e) => setQ(e.target.value)} data-testid="bookings-search-input" /></div>
        <StatusSelect id="bookings-status-filter" value={status} onChange={setStatus} options={["PENDING_PAYMENT", "PAYMENT_SUBMITTED", "CONFIRMED", "REJECTED", "CANCELLED"]} />
        <Select value={source} onValueChange={setSource}><SelectTrigger className="w-36" data-testid="bookings-source-filter"><SelectValue>{(v) => (v === ALL ? "All sources" : String(v))}</SelectValue></SelectTrigger>
          <SelectContent>{[ALL, "WEBSITE", "WALKIN"].map((o) => <SelectItem key={o} value={o}>{o === ALL ? "All sources" : o}</SelectItem>)}</SelectContent></Select>
        <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="bookings-date-from" />
        <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} data-testid="bookings-date-to" />
      </Panel>
      <Panel className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Reference</TableHead><TableHead>Customer</TableHead><TableHead>Source</TableHead><TableHead>Passes</TableHead><TableHead>Amount</TableHead><TableHead>Booking</TableHead><TableHead>Payment</TableHead><TableHead>Tickets</TableHead><TableHead>Created</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.map((b) => (
              <TableRow key={b.id} className="cursor-pointer hover:bg-plum/40" onClick={() => setOpen(b.id)} data-testid={`booking-row-${b.reference}`}>
                <TableCell className="font-mono text-saffron">{b.reference}</TableCell>
                <TableCell><div>{b.customer_name}</div><div className="text-xs text-cream/50">{b.customer_mobile}</div></TableCell>
                <TableCell><Pill s={b.source} /></TableCell><TableCell>{b.passes}</TableCell><TableCell className="font-mono">{inr(b.total_amount)}</TableCell>
                <TableCell><Pill s={b.status} /></TableCell><TableCell><Pill s={b.payment_status} /></TableCell>
                <TableCell className="text-xs">{b.valid_tickets} valid · {b.checked_in} in {b.msg_failures > 0 && <AlertTriangle className="inline size-3 text-red-300" aria-label="WhatsApp failure" />}</TableCell>
                <TableCell className="text-xs text-cream/60">{fmtDateTime(b.created_at)}</TableCell>
              </TableRow>
            ))}
            {!data.length && <TableRow><TableCell colSpan={9} className="py-10 text-center text-cream/50" data-testid="bookings-empty">No bookings match.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Panel>
      <BookingSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

export function Payments() {
  const qc = useQueryClient();
  const [q, setQ] = useState(""); const [status, setStatus] = useState("SUBMITTED"); const [open, setOpen] = useState<string | null>(null);
  const params = new URLSearchParams(); if (q) params.set("q", q); if (status !== ALL) params.set("status", status);
  const { data = [] } = useQuery({ queryKey: ["payments", params.toString()], queryFn: () => apiGet<PaymentRow[]>(`/admin/payments?${params}`), refetchInterval: 20000 });
  const done = () => { qc.invalidateQueries({ queryKey: ["payments"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); };
  return (
    <div>
      <PageHeader title="Payment verification" sub="Verify every UPI transaction against your bank statement before approving. Screenshots alone never confirm a booking." />
      <Panel className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-64 flex-1"><Search className="absolute top-2.5 left-3 size-4 text-cream/40" /><Input className="pl-9" placeholder="Search UTR, reference or name" value={q} onChange={(e) => setQ(e.target.value)} data-testid="payments-search-input" /></div>
        <StatusSelect id="payments-status-filter" value={status} onChange={setStatus} options={["PENDING", "SUBMITTED", "VERIFIED", "REJECTED", "PARTIALLY_REFUNDED", "REFUNDED"]} />
      </Panel>
      <div className="space-y-3">
        {data.map((p) => (
          <Panel key={p.id} className="grid gap-3 md:grid-cols-[1fr_auto] md:items-center" data-testid={`payment-row-${p.reference}`}>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <button className="font-mono text-lg font-bold text-saffron hover:underline" onClick={() => setOpen(p.booking_id)} data-testid={`payment-open-booking-${p.reference}`}>{p.reference}</button>
                <Pill s={p.status} /><Pill s={p.source} /><span className="text-xs text-cream/60">{p.method}</span>
                {!!p.utr_duplicates && <span className="rounded bg-red-900/60 px-2 py-0.5 text-xs font-semibold text-red-200" data-testid="duplicate-utr-warning">UTR seen on {p.utr_duplicates} other payment(s)</span>}
              </div>
              <p className="mt-1 text-sm">{p.customer_name} · {p.customer_mobile}</p>
              <p className="mt-1 text-sm">UTR <span className="font-mono">{p.utr ?? "—"}</span> · Payable <span className="font-mono text-saffron">{inr(p.total_amount)}</span> · Recorded <span className="font-mono">{inr(p.amount)}</span>{p.refunded_amount > 0 && <> · Refunded <span className="font-mono">{inr(p.refunded_amount)}</span></>}</p>
              <p className="text-xs text-cream/50">Submitted {fmtDateTime(p.submitted_at)}{p.verified_by_email ? ` · decided by ${p.verified_by_email} ${fmtDateTime(p.verified_at)}` : ""}{p.rejection_reason ? ` · ${p.rejection_reason}` : ""}{p.remarks ? ` · Note: ${p.remarks}` : ""}</p>
            </div>
            <PaymentActions p={p} onDone={done} />
          </Panel>
        ))}
        {!data.length && <Panel className="py-10 text-center text-cream/50" data-testid="payments-empty">No payments in this view.</Panel>}
      </div>
      <BookingSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
