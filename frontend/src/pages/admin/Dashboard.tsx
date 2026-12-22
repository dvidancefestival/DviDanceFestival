import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import { PageHeader, Panel } from "./AdminLayout";
import { apiGet } from "@/lib/api";
import { inr } from "@/lib/format";
import type { Dashboard as D } from "@/lib/types";

const COLORS = ["#ffad00", "#ffecd8", "#c0392b", "#b36fbf", "#930000", "#65011c"];
const tip = { contentStyle: { background: "#26042a", border: "1px solid #4d0e53", borderRadius: 8, color: "#ffecd8" } };

function Kpi({ label, value, tone, id }: { label: string; value: string | number; tone?: string; id: string }) {
  return (
    <Panel className="transition-[border-color] duration-200 hover:border-saffron/40" data-testid={`kpi-${id}`}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-cream/55">{label}</p>
      <p className={`mt-2 font-mono text-3xl font-bold ${tone ?? ""}`} data-testid={`kpi-${id}-value`}>{value}</p>
    </Panel>
  );
}

export default function Dashboard() {
  const { data, isError } = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<D>("/admin/dashboard"), refetchInterval: 15000 });
  const k = data?.kpis;
  const total = k ? k.tickets_sold : 0;
  return (
    <div>
      <PageHeader title="Dashboard" sub="Live figures from the booking database · refreshes every 15 s" />
      {isError && <p className="mb-4 text-sm text-destructive" data-testid="dashboard-error">Could not load live figures.</p>}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Kpi id="total-bookings" label="Total bookings" value={k?.total_bookings ?? "—"} />
        <Kpi id="tickets-sold" label="Tickets sold" value={k?.tickets_sold ?? "—"} />
        <Kpi id="confirmed" label="Confirmed bookings" value={k?.confirmed_bookings ?? "—"} tone="text-emerald-300" />
        <Kpi id="pending" label="Pending payments" value={k ? `${k.pending_payments}` : "—"} tone="text-saffron" />
        <Kpi id="rejected" label="Rejected payments" value={k?.rejected_payments ?? "—"} tone="text-red-300" />
        <Kpi id="verified" label="Verified collections" value={k ? inr(k.verified_collections) : "—"} tone="text-saffron" />
        <Kpi id="awaiting" label="Awaiting verification" value={k?.awaiting_verification ?? "—"} />
        <Kpi id="walkins" label="Walk-in registrations" value={k?.walkins ?? "—"} />
        <Kpi id="checked-in" label="Checked in" value={k ? `${k.checked_in} / ${total}` : "—"} tone="text-emerald-300" />
        <Kpi id="wa-failures" label="WhatsApp failures" value={k?.whatsapp_failures ?? "—"} tone={k?.whatsapp_failures ? "text-red-300" : ""} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel data-testid="chart-bookings">
          <h3 className="mb-4 font-sans text-sm font-semibold">Bookings & confirmed revenue over time</h3>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={data?.by_day ?? []}>
              <CartesianGrid stroke="#3d0a42" /><XAxis dataKey="day" stroke="#cfa88c" fontSize={11} /><YAxis yAxisId="l" stroke="#cfa88c" fontSize={11} allowDecimals={false} /><YAxis yAxisId="r" orientation="right" stroke="#cfa88c" fontSize={11} />
              <Tooltip {...tip} /><Legend />
              <Area yAxisId="l" type="monotone" dataKey="bookings" stroke="#ffecd8" fill="#ffecd8" fillOpacity={0.1} />
              <Area yAxisId="r" type="monotone" dataKey="revenue" stroke="#ffad00" fill="#ffad00" fillOpacity={0.2} />
            </AreaChart>
          </ResponsiveContainer>
        </Panel>
        <Panel data-testid="chart-categories">
          <h3 className="mb-4 font-sans text-sm font-semibold">Ticket category sales (confirmed passes)</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data?.categories ?? []}>
              <CartesianGrid stroke="#3d0a42" /><XAxis dataKey="name" stroke="#cfa88c" fontSize={11} /><YAxis stroke="#cfa88c" fontSize={11} allowDecimals={false} />
              <Tooltip {...tip} /><Bar dataKey="passes" fill="#ffad00" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel data-testid="chart-source">
          <h3 className="mb-4 font-sans text-sm font-semibold">Online vs walk-in bookings</h3>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart><Pie data={data?.source ?? []} dataKey="count" nameKey="source" innerRadius={50} outerRadius={85} label>{(data?.source ?? []).map((_, i) => <Cell key={i} fill={COLORS[i]} />)}</Pie><Tooltip {...tip} /><Legend /></PieChart>
          </ResponsiveContainer>
        </Panel>
        <Panel data-testid="chart-payments">
          <h3 className="mb-4 font-sans text-sm font-semibold">Payment status breakdown</h3>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart><Pie data={data?.payment_status ?? []} dataKey="count" nameKey="status" innerRadius={50} outerRadius={85} label>{(data?.payment_status ?? []).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip {...tip} /><Legend /></PieChart>
          </ResponsiveContainer>
        </Panel>
        <Panel className="xl:col-span-2" data-testid="chart-checkins">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-sans text-sm font-semibold">Attendance & check-in progress</h3>
            <span className="font-mono text-sm text-emerald-300">{total ? Math.round(((k?.checked_in ?? 0) / total) * 100) : 0}% checked in</span>
          </div>
          <div className="mb-4 h-3 overflow-hidden rounded-full bg-plum"><div className="h-full bg-emerald-400 transition-[width] duration-700" style={{ width: `${total ? ((k?.checked_in ?? 0) / total) * 100 : 0}%` }} /></div>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={data?.checkin_hours ?? []}><CartesianGrid stroke="#3d0a42" /><XAxis dataKey="hour" stroke="#cfa88c" fontSize={11} /><YAxis stroke="#cfa88c" fontSize={11} allowDecimals={false} /><Tooltip {...tip} /><Bar dataKey="count" fill="#4ade80" radius={[6, 6, 0, 0]} /></BarChart>
          </ResponsiveContainer>
        </Panel>
      </div>
    </div>
  );
}
