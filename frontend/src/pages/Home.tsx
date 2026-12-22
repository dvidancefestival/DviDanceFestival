import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { CalendarDays, MapPin, Clock, ArrowRight, Sparkles, Navigation } from "lucide-react";
import { PublicShell, usePublicEvent } from "@/components/site";
import { buttonVariants } from "@/components/ui/button";
import { fmtDate, fmtTime, inr } from "@/lib/format";
import { cn } from "@/lib/utils";

const HERO = "https://images.unsplash.com/photo-1764014792668-bc484714744f?crop=entropy&cs=srgb&fm=jpg&q=80&w=1600";
const TEXTURE = "https://images.unsplash.com/photo-1652111132299-ff1056c87b35?crop=entropy&cs=srgb&fm=jpg&q=80&w=1000";

function Missing({ label }: { label: string }) {
  return <span className="text-cream/50 italic" data-testid="missing-setting">{label} to be announced</span>;
}

export default function Home() {
  const { data, isError } = usePublicEvent();
  const ev = data?.event;
  const c = data?.content ?? {};
  const tickets = data?.ticket_types ?? [];
  const timeRange = [fmtTime(ev?.start_time), fmtTime(ev?.end_time)].filter(Boolean).join(" – ");

  return (
    <PublicShell>
      {/* HERO */}
      <section className="relative overflow-hidden" data-testid="hero-section">
        <div className="absolute inset-0">
          <img src={ev?.hero_image_url || HERO} alt="" className="h-full w-full object-cover opacity-50" />
          <div className="absolute inset-0 bg-[linear-gradient(100deg,rgba(28,3,31,0.97)_0%,rgba(61,10,66,0.82)_45%,rgba(28,3,31,0.35)_100%)]" />
        </div>
        <div className="relative mx-auto grid min-h-[86vh] max-w-7xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-12 lg:px-8">
          <div className="lg:col-span-7">
            <p className="animate-rise text-xs font-semibold uppercase tracking-[0.3em] text-saffron">{ev?.tagline || "Edition V"}</p>
            <h1 className="animate-rise mt-5 text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl [animation-delay:80ms]" data-testid="hero-title">
              {ev?.name || "DVI Dance Festival"}
            </h1>
            <p className="animate-rise mt-6 max-w-xl text-lg leading-relaxed text-cream/80 [animation-delay:160ms]">
              {ev?.description?.split("\n")[0] || "A celebration of movement, music and tradition."}
            </p>
            <div className="animate-rise mt-8 flex flex-wrap gap-x-8 gap-y-3 text-sm text-cream/85 [animation-delay:240ms]">
              <span className="flex items-center gap-2" data-testid="hero-date"><CalendarDays className="size-4 text-saffron" />{ev?.event_date ? fmtDate(ev.event_date) : <Missing label="Date" />}</span>
              <span className="flex items-center gap-2" data-testid="hero-venue"><MapPin className="size-4 text-saffron" />{ev?.venue_name || <Missing label="Venue" />}</span>
              {timeRange && <span className="flex items-center gap-2"><Clock className="size-4 text-saffron" />{timeRange}</span>}
            </div>
            <div className="animate-rise mt-10 flex flex-wrap gap-4 [animation-delay:320ms]">
              <Link to="/book" className={cn(buttonVariants({ size: "lg" }), "h-12 animate-glow rounded-full px-8 text-base font-semibold")} data-testid="hero-book-button">
                Book tickets <ArrowRight className="size-4" />
              </Link>
              <a href="#agenda" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 rounded-full border-cream/25 bg-transparent px-7 text-base")} data-testid="hero-agenda-button">View agenda</a>
            </div>
            {isError && <p className="mt-6 text-sm text-cream/50" data-testid="event-load-error">Live festival details are temporarily unavailable.</p>}
          </div>
        </div>
      </section>

      {/* ABOUT */}
      <section id="about" className="mx-auto grid max-w-7xl gap-12 px-4 py-24 sm:px-6 lg:grid-cols-12 lg:px-8" data-testid="about-section">
        <div className="lg:col-span-5">
          <div className="relative">
            <img src={TEXTURE} alt="Dancer's ghungroo" className="aspect-[4/5] w-full rounded-2xl object-cover" />
            <div className="absolute -bottom-6 -right-4 rounded-xl border border-saffron/30 bg-maroon/90 px-5 py-4 backdrop-blur">
              <p className="font-heading text-3xl text-saffron">V</p>
              <p className="text-xs uppercase tracking-[0.2em] text-cream/70">Edition</p>
            </div>
          </div>
        </div>
        <div className="lg:col-span-7 lg:pl-8">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">About the festival</p>
          <h2 className="mt-4 text-4xl font-bold leading-tight sm:text-5xl">{c.about_title || "Where every step tells a story"}</h2>
          <div className="mt-6 space-y-4 text-base leading-relaxed text-cream/80" data-testid="about-text">
            {ev?.description ? ev.description.split("\n").filter(Boolean).map((p, i) => <p key={i}>{p}</p>) : <p className="italic text-cream/50">Festival description will be published soon.</p>}
          </div>
          {!!c.highlights?.length && (
            <div className="mt-10 grid gap-4 sm:grid-cols-2" data-testid="highlights-grid">
              {c.highlights.map((h, i) => (
                <motion.div key={i} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.06 }}
                  className="rounded-xl border border-cream/10 bg-panel/70 p-5 transition-[border-color,transform] duration-300 hover:-translate-y-1 hover:border-saffron/40" data-testid={`highlight-${i}`}>
                  <Sparkles className="size-5 text-saffron" />
                  <h3 className="mt-3 text-lg font-semibold">{h.title}</h3>
                  <p className="mt-1 text-sm text-cream/70">{h.text}</p>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* AGENDA */}
      <section id="agenda" className="border-y border-cream/10 bg-plum/40 py-24" data-testid="agenda-section">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">Agenda & schedule</p>
          <h2 className="mt-4 text-4xl font-bold">The evening, in movements</h2>
          <ol className="mt-12 space-y-0">
            {c.agenda?.length ? c.agenda.map((a, i) => (
              <li key={i} className="grid grid-cols-[100px_1fr] gap-6 border-l border-saffron/30 py-5 pl-6 sm:grid-cols-[140px_1fr]" data-testid={`agenda-item-${i}`}>
                <span className="font-mono text-sm text-saffron">{a.time}</span>
                <div><h3 className="text-xl font-semibold">{a.title}</h3>{a.text && <p className="mt-1 text-sm text-cream/70">{a.text}</p>}</div>
              </li>
            )) : <p className="italic text-cream/50" data-testid="agenda-empty">The detailed schedule will be announced soon.</p>}
          </ol>
        </div>
      </section>

      {/* TICKETS */}
      <section id="tickets" className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:px-8" data-testid="tickets-section">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">Passes</p>
            <h2 className="mt-4 text-4xl font-bold">Choose your experience</h2>
          </div>
          <Link to="/book" className={cn(buttonVariants({ variant: "outline" }), "rounded-full border-saffron/40 bg-transparent")} data-testid="tickets-book-button">Book now <ArrowRight className="size-4" /></Link>
        </div>
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {tickets.length ? tickets.map((t, i) => (
            <div key={t.id} className={cn("group relative overflow-hidden rounded-2xl border p-7 transition-[transform,border-color,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_12px_32px_rgba(255,173,0,0.15)]",
              i === 1 ? "border-saffron/50 bg-maroon/70" : "border-cream/10 bg-panel/70 hover:border-saffron/40")} data-testid={`ticket-type-card-${i}`}>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-saffron">{t.name}</p>
              <p className="mt-4 font-mono text-4xl font-bold" data-testid={`ticket-type-price-${i}`}>{inr(t.price)}</p>
              <p className="mt-4 min-h-12 text-sm text-cream/75">{t.description}</p>
              <Link to={`/book?type=${t.id}`} className={cn(buttonVariants(), "mt-6 w-full rounded-full")} data-testid={`ticket-type-select-${i}`}>Select</Link>
            </div>
          )) : <p className="italic text-cream/50" data-testid="tickets-empty">Ticket categories and prices will be announced soon.</p>}
        </div>
      </section>

      {/* VENUE */}
      <section id="venue" className="mx-auto max-w-7xl px-4 pb-24 sm:px-6 lg:px-8" data-testid="venue-section">
        <div className="grid overflow-hidden rounded-3xl border border-cream/10 bg-panel/60 lg:grid-cols-2">
          <div className="p-10">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-saffron">Venue</p>
            <h2 className="mt-4 text-3xl font-bold" data-testid="venue-name">{ev?.venue_name || "Venue to be announced"}</h2>
            <p className="mt-4 whitespace-pre-line text-cream/75" data-testid="venue-address">{ev?.venue_address || "Address will be shared soon."}</p>
            <div className="mt-6 space-y-2 text-sm text-cream/80">
              <p className="flex items-center gap-2"><CalendarDays className="size-4 text-saffron" />{ev?.event_date ? fmtDate(ev.event_date) : <Missing label="Date" />}</p>
              {timeRange && <p className="flex items-center gap-2"><Clock className="size-4 text-saffron" />{timeRange}</p>}
            </div>
            {ev?.maps_url && <a href={ev.maps_url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "outline" }), "mt-8 rounded-full border-saffron/40 bg-transparent")} data-testid="venue-maps-link"><Navigation className="size-4" /> Get directions</a>}
          </div>
          <img src="https://images.unsplash.com/photo-1579539760267-b2e78d9d735e?crop=entropy&cs=srgb&fm=jpg&q=80&w=1200" alt="Stage" className="h-full min-h-64 w-full object-cover opacity-80" />
        </div>
      </section>
    </PublicShell>
  );
}
