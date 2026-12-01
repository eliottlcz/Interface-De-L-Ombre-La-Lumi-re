import Link from "next/link";
import clsx from "clsx";
import { Users } from "lucide-react";
import { Card, SectionTitle } from "@/components/ui";
import { ReminderRow } from "@/components/dashboard/reminder-list";
import type { AgendaEvent } from "@/lib/agenda";
import type { Reminder } from "@/lib/reminder-labels";
import { addDaysISO, formatDate, todayISO } from "@/lib/dates";
import { EVENT_COLOR } from "@/lib/labels";

const DAY = (d: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "narrow", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

/** Pilotage : agendas compacts d'Eliott et d'Arthur (7 jours), prochains événements communs, échéances prioritaires. */
export function AgendaOverview({ events, users, meId, reminders }: { events: AgendaEvent[]; users: { id: string; name: string }[]; meId: string; reminders: Reminder[] }) {
  const today = todayISO();
  const week = Array.from({ length: 7 }, (_, i) => addDaysISO(today, i));
  const open = events.filter((e) => !e.done && e.date >= today);
  const common = open.filter((e) => e.shared).slice(0, 4);
  const deadlines = reminders.filter((r) => r.urgency === "semaine").slice(0, 4);
  const people = [...users].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : a.name.localeCompare(b.name))).slice(0, 4);
  return (
    <section aria-labelledby="pilotage" data-testid="pilotage">
      <SectionTitle eyebrow="Pilotage" title="Les agendas en un coup d'œil" action={<Link href="/a-ne-pas-oublier" className="text-xs text-gold">Ouvrir les agendas →</Link>} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {people.map((u) => {
          const mine = events.filter((e) => e.ownerId === u.id || e.shared);
          const next = mine.filter((e) => !e.done && e.date >= today).slice(0, 3);
          return (
            <Card key={u.id} className="p-4" data-testid={`agenda-${u.name.split(" ")[0].toLowerCase()}`}>
              <div className="mb-3 flex items-center justify-between"><span className="display text-sm">{u.name.split(" ")[0]}{u.id === meId && <span className="ml-2 text-[11px] font-normal normal-case text-muted">(moi)</span>}</span><span className="text-[11px] text-muted">7 prochains jours</span></div>
              <div className="mb-3 grid grid-cols-7 gap-1">
                {week.map((d) => { const n = mine.filter((e) => e.date === d && !e.done).length; return (
                  <div key={d} className={clsx("rounded-lg border py-1.5 text-center", d === today ? "border-gold" : "border-line")}>
                    <div className="text-[10px] uppercase text-muted">{DAY(d)}</div><div className={clsx("text-sm", d === today && "text-gold")}>{Number(d.slice(8))}</div>
                    <div className={clsx("mx-auto mt-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px]", n ? "bg-gold text-black" : "text-transparent")}>{n || "·"}</div>
                  </div>); })}
              </div>
              {next.length === 0 ? <p className="text-sm text-muted">Rien de prévu.</p> : (
                <ul className="flex flex-col gap-1.5">{next.map((e) => (
                  <li key={e.id} className="flex items-center gap-2 text-sm"><span className="h-5 w-1 shrink-0 -skew-x-12" style={{ background: EVENT_COLOR[e.type as keyof typeof EVENT_COLOR] }} /><span className="min-w-0 flex-1 truncate">{e.title}</span>{e.shared && <Users className="size-3 text-gold" aria-label="Commun" />}<span className="shrink-0 text-xs text-muted">{formatDate(e.date, { day: "numeric", month: "short" })}{e.time ? ` · ${e.time}` : ""}</span></li>))}</ul>)}
            </Card>
          );
        })}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="p-4"><div className="eyebrow mb-2">Prochains événements communs</div>
          {common.length === 0 ? <p className="text-sm text-muted">Aucun événement commun à venir.</p> : <ul className="flex flex-col gap-1.5">{common.map((e) => <li key={e.id} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{e.title}</span><span className="shrink-0 text-xs text-muted">{formatDate(e.date, { weekday: "short", day: "numeric", month: "short" })}{e.time ? ` · ${e.time}` : ""}</span></li>)}</ul>}
        </Card>
        <Card className="overflow-hidden p-0"><div className="eyebrow px-4 pt-4">Échéances prioritaires · 7 jours</div>
          {deadlines.length === 0 ? <p className="px-4 pb-4 pt-2 text-sm text-muted">Aucune échéance dans les 7 jours.</p> : <div className="pt-2">{deadlines.map((r) => <ReminderRow key={r.key} r={r} />)}</div>}
        </Card>
      </div>
    </section>
  );
}
