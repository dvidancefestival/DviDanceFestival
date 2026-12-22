import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Save, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet, apiPost, apiPut, apiUpload } from "@/lib/api";
import { errMsg, inr } from "@/lib/format";
import type { AdminSettings, AgendaItem, Counter, EventInfo, Highlight, SiteContent, Socials, TicketType } from "@/lib/types";
import { PageHeader, Panel } from "./AdminLayout";

type Ev = Omit<EventInfo, "id" | "slug">;
const FIELDS: { k: keyof Ev; label: string; type?: string; area?: boolean; required?: boolean }[] = [
  { k: "name", label: "Festival name", required: true }, { k: "tagline", label: "Tagline / edition" },
  { k: "description", label: "Festival description (one paragraph per line)", area: true },
  { k: "event_date", label: "Event date", type: "date", required: true }, { k: "start_time", label: "Start time", type: "time", required: true }, { k: "end_time", label: "End time", type: "time" },
  { k: "venue_name", label: "Venue name", required: true }, { k: "venue_address", label: "Venue address", area: true, required: true }, { k: "maps_url", label: "Google Maps link" },
  { k: "contact_email", label: "Contact email" }, { k: "contact_phone", label: "Contact phone", required: true }, { k: "whatsapp_number", label: "WhatsApp contact number" },
  { k: "upi_id", label: "UPI ID (e.g. name@bank)", required: true }, { k: "upi_payee_name", label: "UPI payee name" },
  { k: "payment_instructions", label: "Payment instructions", area: true }, { k: "booking_prefix", label: "Booking reference prefix (A–Z, 0–9)", required: true },
];

function ImageField({ label, value, onChange, id }: { label: string; value: string | null; onChange: (v: string) => void; id: string }) {
  const [busy, setBusy] = useState(false);
  const up = async (f: File) => {
    setBusy(true);
    try { const fd = new FormData(); fd.append("file", f); const r = await apiUpload<{ url: string }>("/admin/settings/upload", fd); onChange(r.url); toast.success("Image uploaded — remember to save"); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <Label>{label}</Label>
      <div className="mt-1 flex items-center gap-3">
        {value ? <img src={value} alt="" className="size-14 rounded bg-plum object-contain" /> : <div className="grid size-14 place-items-center rounded bg-plum text-[10px] text-cream/40">none</div>}
        <Input value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder="https://… or upload" data-testid={`${id}-input`} />
        <label className="cursor-pointer"><span className="inline-flex h-9 items-center gap-1 rounded-md border border-cream/20 px-3 text-sm">{busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}Upload</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && up(e.target.files[0])} data-testid={`${id}-upload`} /></label>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-settings"], queryFn: () => apiGet<AdminSettings>("/admin/settings") });
  const [ev, setEv] = useState<Ev | null>(null);
  const [content, setContent] = useState<SiteContent>({});
  useEffect(() => { if (data) { setEv(data.event); setContent(data.content); } }, [data]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["admin-settings"] }); qc.invalidateQueries({ queryKey: ["public-event"] }); qc.invalidateQueries({ queryKey: ["counters"] }); };

  const save = useMutation({
    mutationFn: () => apiPut("/admin/settings", { ...ev, start_time: ev?.start_time?.slice(0, 5) || null, end_time: ev?.end_time?.slice(0, 5) || null, event_date: ev?.event_date || null, content }),
    onSuccess: () => { toast.success("Event settings saved"); refresh(); }, onError: (e) => toast.error(errMsg(e)),
  });
  if (!ev || !data) return <div className="h-40 animate-pulse rounded-xl bg-[#220327]" />;
  const missing = FIELDS.filter((f) => f.required && !ev[f.k]).map((f) => f.label);
  const set = (k: keyof Ev, v: string) => setEv({ ...ev, [k]: k === "booking_prefix" ? v.toUpperCase() : v });

  return (
    <div>
      <PageHeader title="Settings" sub="Everything on the public site comes from here — nothing is hard-coded.">
        <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="settings-save-button">{save.isPending ? <Loader2 className="animate-spin" /> : <Save />}Save event settings</Button>
      </PageHeader>
      {missing.length > 0 && <Panel className="mb-4 border-saffron/40" data-testid="settings-missing"><p className="text-sm text-saffron">Not configured yet: {missing.join(" · ")}</p></Panel>}
      <Tabs defaultValue="event">
        <TabsList className="mb-4"><TabsTrigger value="event" data-testid="tab-event">Event & payment</TabsTrigger><TabsTrigger value="content" data-testid="tab-content">Website content</TabsTrigger><TabsTrigger value="tickets" data-testid="tab-tickets">Ticket categories</TabsTrigger><TabsTrigger value="counters" data-testid="tab-counters">Counters</TabsTrigger><TabsTrigger value="integrations" data-testid="tab-integrations">Integrations</TabsTrigger></TabsList>
        <TabsContent value="event">
          <Panel className="grid gap-4 md:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.k} className={f.area ? "md:col-span-2" : ""}>
                <Label>{f.label}{f.required && !ev[f.k] && <span className="ml-2 text-[10px] uppercase text-saffron">missing</span>}</Label>
                {f.area ? <Textarea className="mt-1" value={(ev[f.k] as string) ?? ""} onChange={(e) => set(f.k, e.target.value)} data-testid={`setting-${f.k}`} />
                  : <Input type={f.type ?? "text"} className="mt-1" value={((ev[f.k] as string) ?? "").toString().slice(0, f.type === "time" ? 5 : undefined)} onChange={(e) => set(f.k, e.target.value)} data-testid={`setting-${f.k}`} />}
              </div>
            ))}
            <div><Label>Tax %</Label><Input type="number" className="mt-1" value={ev.tax_percent} onChange={(e) => setEv({ ...ev, tax_percent: Number(e.target.value) })} data-testid="setting-tax_percent" /></div>
            <div><Label>Convenience fee per booking (₹)</Label><Input type="number" className="mt-1" value={ev.convenience_fee} onChange={(e) => setEv({ ...ev, convenience_fee: Number(e.target.value) })} data-testid="setting-convenience_fee" /></div>
            <ImageField id="setting-logo" label="Festival logo (blank = official uploaded logo)" value={ev.logo_url} onChange={(v) => setEv({ ...ev, logo_url: v })} />
            <ImageField id="setting-upi-qr" label="UPI QR code image (blank = generated from UPI ID)" value={ev.upi_qr_url} onChange={(v) => setEv({ ...ev, upi_qr_url: v })} />
            <ImageField id="setting-hero" label="Hero banner image" value={ev.hero_image_url} onChange={(v) => setEv({ ...ev, hero_image_url: v })} />
          </Panel>
        </TabsContent>
        <TabsContent value="content"><ContentEditor content={content} setContent={setContent} /></TabsContent>
        <TabsContent value="tickets"><TicketTypes types={data.ticket_types} onChange={refresh} /></TabsContent>
        <TabsContent value="counters"><Counters counters={data.counters} onChange={refresh} /></TabsContent>
        <TabsContent value="integrations">
          <Panel className="space-y-2 text-sm">
            <p>File storage (Supabase): <b className={data.storage_configured ? "text-emerald-300" : "text-red-300"}>{data.storage_configured ? "configured" : "not configured"}</b></p>
            {Object.entries(data.whatsapp).map(([k, v]) => <p key={k} className="font-mono text-xs">{k}: <span className={v ? "text-emerald-300" : "text-orange-300"}>{v ? "set" : "missing"}</span></p>)}
            <p className="pt-2 text-xs text-cream/50">WhatsApp webhook URL: {window.location.origin}/api/webhooks/whatsapp</p>
          </Panel>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ContentEditor({ content, setContent }: { content: SiteContent; setContent: (c: SiteContent) => void }) {
  const hl = content.highlights ?? [], ag = content.agenda ?? [], so: Socials = content.socials ?? {};
  const setHl = (h: Highlight[]) => setContent({ ...content, highlights: h });
  const setAg = (a: AgendaItem[]) => setContent({ ...content, agenda: a });
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel className="space-y-3">
        <Label>About section title</Label><Input value={content.about_title ?? ""} onChange={(e) => setContent({ ...content, about_title: e.target.value })} data-testid="content-about-title" />
        <div className="flex items-center justify-between pt-2"><h3 className="font-sans font-semibold">Highlights</h3><Button size="xs" onClick={() => setHl([...hl, { title: "", text: "" }])} data-testid="add-highlight-button"><Plus />Add</Button></div>
        {hl.map((h, i) => (
          <div key={i} className="flex gap-2"><div className="flex-1 space-y-1"><Input placeholder="Title" value={h.title} onChange={(e) => setHl(hl.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} data-testid={`highlight-title-${i}`} /><Input placeholder="Text" value={h.text} onChange={(e) => setHl(hl.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} data-testid={`highlight-text-${i}`} /></div>
            <Button size="icon-sm" variant="ghost" onClick={() => setHl(hl.filter((_, j) => j !== i))}><Trash2 /></Button></div>
        ))}
      </Panel>
      <Panel className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-sans font-semibold">Agenda</h3><Button size="xs" onClick={() => setAg([...ag, { time: "", title: "", text: "" }])} data-testid="add-agenda-button"><Plus />Add</Button></div>
        {ag.map((a, i) => (
          <div key={i} className="flex gap-2"><Input className="w-28" placeholder="6:00 PM" value={a.time} onChange={(e) => setAg(ag.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} data-testid={`agenda-time-${i}`} />
            <div className="flex-1 space-y-1"><Input placeholder="Title" value={a.title} onChange={(e) => setAg(ag.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} data-testid={`agenda-title-${i}`} /><Input placeholder="Details" value={a.text ?? ""} onChange={(e) => setAg(ag.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} /></div>
            <Button size="icon-sm" variant="ghost" onClick={() => setAg(ag.filter((_, j) => j !== i))}><Trash2 /></Button></div>
        ))}
        <h3 className="pt-4 font-sans font-semibold">Social links</h3>
        {(["instagram", "facebook", "youtube", "website"] as const).map((k) => <Input key={k} placeholder={`${k} URL`} value={so[k] ?? ""} onChange={(e) => setContent({ ...content, socials: { ...so, [k]: e.target.value } })} data-testid={`social-${k}`} />)}
      </Panel>
    </div>
  );
}

function TicketTypes({ types, onChange }: { types: TicketType[]; onChange: () => void }) {
  const [draft, setDraft] = useState({ name: "", description: "", price: "" });
  const [edits, setEdits] = useState<Record<string, TicketType>>({});
  const add = useMutation({ mutationFn: () => apiPost("/admin/ticket-types", { name: draft.name, description: draft.description || null, price: Number(draft.price), is_active: true, sort_order: types.length }),
    onSuccess: () => { toast.success("Ticket category added"); setDraft({ name: "", description: "", price: "" }); onChange(); }, onError: (e) => toast.error(errMsg(e)) });
  const upd = useMutation({ mutationFn: (t: TicketType) => apiPut(`/admin/ticket-types/${t.id}`, { name: t.name, description: t.description, price: Number(t.price), is_active: t.is_active, sort_order: t.sort_order ?? 0 }),
    onSuccess: () => { toast.success("Ticket category updated — existing bookings keep their captured prices"); setEdits({}); onChange(); }, onError: (e) => toast.error(errMsg(e)) });
  return (
    <Panel className="space-y-3">
      {types.map((t0) => { const t = edits[t0.id] ?? t0; const e = (p: Partial<TicketType>) => setEdits({ ...edits, [t0.id]: { ...t, ...p } }); return (
        <div key={t0.id} className="grid items-center gap-2 rounded-lg border border-plum p-3 md:grid-cols-[1fr_2fr_120px_auto_auto]" data-testid={`tt-row-${t0.name}`}>
          <Input value={t.name} onChange={(x) => e({ name: x.target.value })} /><Input value={t.description ?? ""} onChange={(x) => e({ description: x.target.value })} />
          <Input type="number" value={t.price} onChange={(x) => e({ price: Number(x.target.value) })} data-testid={`tt-price-${t0.name}`} />
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" className="accent-[#ffad00]" checked={!!t.is_active} onChange={(x) => e({ is_active: x.target.checked })} />Active</label>
          <Button size="sm" disabled={!edits[t0.id] || upd.isPending} onClick={() => upd.mutate(t)} data-testid={`tt-save-${t0.name}`}><Save />Save</Button>
        </div>); })}
      <div className="grid items-end gap-2 border-t border-plum pt-4 md:grid-cols-[1fr_2fr_120px_auto]">
        <div><Label>New category</Label><Input className="mt-1" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} data-testid="tt-new-name" /></div>
        <div><Label>Description</Label><Input className="mt-1" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} data-testid="tt-new-description" /></div>
        <div><Label>Price ₹</Label><Input type="number" className="mt-1" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} data-testid="tt-new-price" /></div>
        <Button disabled={draft.name.length < 2 || draft.price === "" || add.isPending} onClick={() => add.mutate()} data-testid="tt-add-button"><Plus />Add {draft.price && inr(Number(draft.price))}</Button>
      </div>
    </Panel>
  );
}

function Counters({ counters, onChange }: { counters: Counter[]; onChange: () => void }) {
  const [name, setName] = useState("");
  const add = useMutation({ mutationFn: () => apiPost("/admin/counters", { name, is_active: true }), onSuccess: () => { setName(""); onChange(); toast.success("Counter added"); }, onError: (e) => toast.error(errMsg(e)) });
  const toggle = useMutation({ mutationFn: (c: Counter) => apiPut(`/admin/counters/${c.id}`, { name: c.name, is_active: !c.is_active }), onSuccess: onChange, onError: (e) => toast.error(errMsg(e)) });
  return (
    <Panel className="max-w-xl space-y-2">
      {counters.map((c) => <div key={c.id} className="flex items-center justify-between rounded-lg border border-plum p-3"><span>{c.name}</span><Button size="xs" variant={c.is_active ? "outline" : "default"} onClick={() => toggle.mutate(c)} data-testid={`counter-toggle-${c.name.replace(/\s+/g, "-").toLowerCase()}`}>{c.is_active ? "Disable" : "Enable"}</Button></div>)}
      <div className="flex gap-2 pt-2"><Input placeholder="New counter name" value={name} onChange={(e) => setName(e.target.value)} data-testid="counter-new-name" /><Button disabled={name.length < 2} onClick={() => add.mutate()} data-testid="counter-add-button"><Plus />Add</Button></div>
    </Panel>
  );
}
