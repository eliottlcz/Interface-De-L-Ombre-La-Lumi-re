"use client";
import { useMemo, useState } from "react";
import { Bell, CalendarPlus, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, ExternalLink, Link2Off, MapPin, Plus, Radar, RefreshCw, Star, Trash2, UserPlus, Users } from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Segmented, Select, Tabs, Textarea, ConfirmButton, useAction, cx } from "@/components/ui";
import { addWatchMetContact, addWatchToCalendar, createWatchOpportunity, createWatchTask, deleteWatchEvent, removeWatchLink, runVeilleNow, saveWatchEvent, updateWatchState, type WatchEventInput } from "@/actions/veille";
import { ATTENDEES_LABEL, deadlineDays, inHorizon, OPPORTUNITY_LABEL, PRIORITY_LABEL, topPicks, WATCH_CATEGORIES, WORKFLOW_LABEL, type Horizon } from "@/lib/veille-core";
import type { WatchPerson, WatchScores, WatchSource } from "@/lib/db/schema";
import { formatDate, timeAgo } from "@/lib/dates";

export type WatchRow = {
  id: string; scope: "paris" | "europe"; title: string; description: string | null; category: string; startsOn: string; startsTime: string | null; endsOn: string | null;
  venue: string | null; city: string | null; country: string | null; priceText: string | null; isFree: boolean | null; accessConditions: string | null;
  registrationRequired: boolean | null; registrationDeadline: string | null; websiteUrl: string | null; ticketUrl: string | null;
  sources: WatchSource[]; people: WatchPerson[]; editorialInterest: string | null; interviewOpportunities: string | null; networkingPotential: string | null; partnershipPotential: string | null;
  scores: WatchScores; priority: number | null; priorityReason: string | null; recommendation: string | null; opportunityTypes: string[];
  status: "actif" | "annule" | "reporte" | "archive"; statusNote: string | null; origin: "ia" | "manuel" | "flux"; linkOk: boolean | null; favorite: boolean;
  workflow: "a_contacter" | "a_organiser" | "participation" | "participe" | null; attendees: "eliott" | "arthur" | "both" | null; notes: string | null;
  calendarEventId: string | null; lastCheckedAt: string; links: { kind: "tache" | "contact_rencontre" | "opportunite_crm"; refId: string; label: string | null }[];
};
type Run = { id: string; job: string; trigger: string; status: string; message: string | null; at: string };

const PRIO_TONE = { 1: "alert", 2: "gold", 3: "neutral", 4: "muted" } as const;
const HORIZONS: { value: Horizon; label: string }[] = [{ value: "aujourdhui", label: "Aujourd'hui" }, { value: "demain", label: "Demain" }, { value: "7j", label: "7 jours" }, { value: "30j", label: "30 jours" }, { value: "tout", label: "Tout" }];
const day = (e: WatchRow) => `${formatDate(e.startsOn, { weekday: "short", day: "numeric", month: "short" })}${e.endsOn && e.endsOn !== e.startsOn ? ` → ${formatDate(e.endsOn, { day: "numeric", month: "short" })}` : ""}${e.startsTime ? ` · ${e.startsTime}` : ""}`;
const price = (e: WatchRow) => (e.isFree === true ? "Gratuit" : e.priceText ? e.priceText : e.isFree === false ? "Payant" : "Tarif non communiqué");

export function VeilleView({ events, today, contacts, openId, canEdit, canCalendar, canTask, canCrm, ai, runs, lastSuccessAt }: {
  events: WatchRow[]; today: string; contacts: { id: string; firstName: string; lastName: string }[]; openId: string | null; canEdit: boolean; canCalendar: boolean; canTask: boolean; canCrm: boolean;
  ai: { configured: boolean; provider: string | null }; runs: Run[]; lastSuccessAt: string | null;
}) {
  const [scope, setScope] = useState<"paris" | "europe">("paris");
  const [horizon, setHorizon] = useState<Horizon>("30j");
  const [view, setView] = useState<"liste" | "calendrier">("liste");
  const [f, setF] = useState({ city: "", cat: "", prio: "", opp: "", price: "", interview: false, fav: false, arch: false, q: "" });
  const [open, setOpen] = useState<string | null>(openId);
  const [adding, setAdding] = useState<WatchRow | "new" | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const { pending, exec } = useAction();

  const live = useMemo(() => events.filter((e) => (f.arch ? e.status === "archive" : e.status !== "archive")), [events, f.arch]);
  const zone = useMemo(() => live.filter((e) => e.scope === scope), [live, scope]);
  const cities = useMemo(() => [...new Set(zone.map((e) => e.city).filter(Boolean) as string[])].sort(), [zone]);
  const list = useMemo(() => zone.filter((e) => {
    if (!f.arch && !inHorizon(e.startsOn, e.endsOn, scope === "europe" && horizon === "30j" ? "tout" : horizon, today)) return false;
    if (f.city && e.city !== f.city) return false;
    if (f.cat && e.category !== f.cat) return false;
    if (f.prio && String(e.priority) !== f.prio) return false;
    if (f.opp && !e.opportunityTypes.includes(f.opp)) return false;
    if (f.price === "gratuit" && e.isFree !== true) return false;
    if (f.price === "payant" && e.isFree !== false && !(e.priceText && e.isFree === null)) return false;
    if (f.interview && !(e.opportunityTypes.includes("interview") || (e.interviewOpportunities ?? "").length > 20)) return false;
    if (f.fav && !e.favorite) return false;
    if (f.q && !`${e.title} ${e.city} ${e.venue} ${e.description}`.toLowerCase().includes(f.q.toLowerCase())) return false;
    return true;
  }).sort((a, b) => (a.status === "annule" ? 1 : 0) - (b.status === "annule" ? 1 : 0) || a.startsOn.localeCompare(b.startsOn) || (a.priority ?? 9) - (b.priority ?? 9)), [zone, f, horizon, scope, today]);

  const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10);
  const longRun = (e: WatchRow) => !e.priority && e.endsOn !== null && Date.parse(e.endsOn) - Date.parse(e.startsOn) > 7 * 864e5; // exposition en cours non évaluée : ce n'est pas une opportunité « du jour »
  const jour = useMemo(() => live.filter((e) => e.status !== "annule" && !longRun(e) && (inHorizon(e.startsOn, e.endsOn, "aujourdhui", today) || inHorizon(e.startsOn, e.endsOn, "demain", today))).sort((a, b) => a.startsOn.localeCompare(b.startsOn) || (a.priority ?? 9) - (b.priority ?? 9)), [live, today]);
  const top = useMemo(() => topPicks(live, today, 5), [live, today]);
  const current = open ? events.find((e) => e.id === open) ?? null : null;
  const errors = runs.filter((r) => r.status === "erreur").slice(0, 3);

  const card = (e: WatchRow) => (
    <button key={e.id} onClick={() => setOpen(e.id)} className="card lightable flex flex-col gap-2 p-4 text-left" aria-label={`Ouvrir la fiche : ${e.title}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        {e.priority ? <Badge tone={PRIO_TONE[e.priority as 1 | 2 | 3 | 4]}>P{e.priority} · {PRIORITY_LABEL[e.priority as 1 | 2 | 3 | 4]}</Badge> : <Badge tone="muted">À évaluer</Badge>}
        {e.status === "annule" && <Badge tone="alert">Annulé</Badge>}{e.status === "reporte" && <Badge tone="gold">Reporté</Badge>}
        <Badge tone="muted">{WATCH_CATEGORIES[e.category as keyof typeof WATCH_CATEGORIES] ?? "Autre"}</Badge>
        {e.origin === "manuel" && <Badge tone="olive">Ajout manuel</Badge>}{e.origin === "flux" && <Badge tone="neutral">Flux officiel</Badge>}
        {e.favorite && <Star className="size-4 fill-gold text-gold" aria-label="Favori" />}
      </div>
      <div className="font-semibold leading-snug">{e.title}</div>
      <div className="text-sm text-soft">{day(e)}</div>
      <div className="flex items-center gap-1 text-xs text-muted"><MapPin className="size-3.5 shrink-0" /><span className="truncate">{[e.venue, e.city, e.country].filter(Boolean).join(" · ") || "Lieu à confirmer"}</span></div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted">{price(e)}</span>
        {e.opportunityTypes.includes("interview") && <Badge tone="ok">Interview possible</Badge>}
        {e.workflow && <Badge tone="gold">{WORKFLOW_LABEL[e.workflow]}</Badge>}
        {e.registrationDeadline && (deadlineDays(e.registrationDeadline, today) ?? 99) >= 0 && (deadlineDays(e.registrationDeadline, today) ?? 99) <= 10 && <Badge tone="alert">Inscription : {deadlineDays(e.registrationDeadline, today)} j</Badge>}
      </div>
    </button>
  );

  // Calendrier mensuel
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)); const offset = (first.getUTCDay() + 6) % 7; const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((offset + dim) / 7) * 7 }, (_, i) => { const d = i - offset + 1; return d >= 1 && d <= dim ? `${month}-${String(d).padStart(2, "0")}` : null; });
  const shiftMonth = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };

  return (
    <div>
      <PageHeader eyebrow="Veille & opportunités" title="Là où la création se passe"
        description="Une veille quotidienne, automatique et sourcée : événements à Paris, en Île-de-France et en Europe, classés selon l'intérêt réel pour le média. Aucune information n'est inventée : ce qui n'est pas confirmé est signalé comme tel."
        actions={<>
          {canEdit && <Button onClick={() => setAdding("new")}><Plus className="size-4" />Ajouter un événement</Button>}
          {canEdit && <Button variant="gold" loading={pending} onClick={() => exec(() => runVeilleNow())}><RefreshCw className="size-4" />Lancer une recherche</Button>}
        </>} />

      {!ai.configured && (
        <Card className="mb-5 border-gold/40 p-4" role="status">
          <div className="flex items-start gap-3"><Radar className="mt-0.5 size-5 shrink-0 text-gold" />
            <div className="text-sm text-soft"><strong className="text-cream">Flux officiel de la Ville de Paris actif (gratuit), analyse par IA en attente.</strong> Chaque matin, les événements culturels parisiens du flux « Que faire à Paris » sont ajoutés automatiquement, avec leur page officielle. Le classement par priorité, les personnalités présentes et l&apos;Europe demandent une clé d&apos;IA avec recherche web (<code className="text-gold">ANTHROPIC_API_KEY</code> ou <code className="text-gold">GEMINI_API_KEY</code>) ; en attendant, vous pouvez compléter et ajouter des événements à la main.</div></div>
        </Card>
      )}
      {ai.configured && (
        <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-3.5 text-ok" />Recherche automatique active ({ai.provider === "anthropic" ? "Claude" : "Gemini"}) · chaque matin, sans connexion au QG</span>
          <span>{lastSuccessAt ? `Dernière recherche réussie : ${timeAgo(lastSuccessAt)}` : "Aucune recherche réussie pour l'instant"}</span>
        </p>
      )}
      {runs.length > 0 && (
        <details className="mb-5 rounded-xl border border-line bg-panel p-4" data-testid="veille-journal">
          <summary className="cursor-pointer text-sm text-soft">Journal des recherches ({runs.length} dernières){errors.length > 0 && <span className="ml-2 text-alert">· {errors.length} erreur(s) récente(s)</span>}</summary>
          <ul className="mt-3 flex flex-col gap-1.5 text-xs">{runs.map((r) => <li key={r.id} className="flex flex-wrap gap-x-2"><Badge tone={r.status === "succes" ? "ok" : r.status === "erreur" ? "alert" : "muted"}>{r.status === "succes" ? "OK" : r.status === "erreur" ? "Erreur" : "En cours"}</Badge><span className="text-soft">{r.job}</span><span className="text-muted">{timeAgo(r.at)}</span><span className="basis-full text-muted">{r.message}</span></li>)}</ul>
        </details>
      )}

      <section aria-labelledby="top5" className="mb-6">
        <h2 id="top5" className="display mb-3 flex items-center gap-2 text-lg"><Star className="size-5 text-gold" />Les 5 événements à ne pas manquer</h2>
        {top.length === 0
          ? <EmptyState title="Rien d'exceptionnel pour l'instant">Cette sélection ne se remplit que lorsqu&apos;un événement mérite vraiment la priorité 1. Elle n&apos;est jamais complétée artificiellement.</EmptyState>
          : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{top.map(card)}</div>}
      </section>

      <section aria-labelledby="jour" className="mb-8">
        <h2 id="jour" className="display mb-3 flex items-center gap-2 text-lg"><Bell className="size-5 text-gold" />Les opportunités du jour</h2>
        {jour.length === 0
          ? <EmptyState title="Aucun événement aujourd'hui ni demain">Consultez les 7 et 30 prochains jours ci-dessous.</EmptyState>
          : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{jour.map((e) => <div key={e.id}>{e.startsOn <= today ? <div className="mb-1 text-[11px] uppercase tracking-wider text-gold">Aujourd&apos;hui</div> : <div className="mb-1 text-[11px] uppercase tracking-wider text-muted">Demain</div>}{card(e)}</div>)}</div>}
      </section>

      <Tabs value={scope} onChange={(v) => { setScope(v); setF({ ...f, city: "" }); }} className="mb-4"
        items={[{ value: "paris", label: "Paris & Île-de-France", count: live.filter((e) => e.scope === "paris").length }, { value: "europe", label: "Europe", count: live.filter((e) => e.scope === "europe").length }]} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented value={horizon} onChange={setHorizon} items={HORIZONS} />
        <Segmented value={view} onChange={setView} items={[{ value: "liste", label: "Liste" }, { value: "calendrier", label: "Calendrier" }]} />
      </div>
      <div className="mb-5 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
        <Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Rechercher…" aria-label="Rechercher un événement" className="col-span-2 md:col-span-1" />
        <Select value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} aria-label="Ville"><option value="">Toutes les villes</option>{cities.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })} aria-label="Catégorie"><option value="">Toutes catégories</option>{Object.entries(WATCH_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select value={f.prio} onChange={(e) => setF({ ...f, prio: e.target.value })} aria-label="Niveau de priorité"><option value="">Toutes priorités</option>{([1, 2, 3, 4] as const).map((p) => <option key={p} value={p}>P{p} · {PRIORITY_LABEL[p]}</option>)}</Select>
        <Select value={f.opp} onChange={(e) => setF({ ...f, opp: e.target.value })} aria-label="Type d'opportunité"><option value="">Tous types</option>{Object.entries(OPPORTUNITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} aria-label="Gratuit ou payant"><option value="">Gratuit ou payant</option><option value="gratuit">Gratuit</option><option value="payant">Payant</option></Select>
        <div className="flex flex-wrap items-center gap-3 text-xs text-soft">
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={f.interview} onChange={(e) => setF({ ...f, interview: e.target.checked })} className="size-4 accent-[#dfc662]" />Interview possible</label>
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={f.fav} onChange={(e) => setF({ ...f, fav: e.target.checked })} className="size-4 accent-[#dfc662]" />Favoris</label>
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={f.arch} onChange={(e) => setF({ ...f, arch: e.target.checked })} className="size-4 accent-[#dfc662]" />Archivés</label>
        </div>
      </div>

      {view === "liste" ? (
        list.length === 0
          ? <EmptyState title="Aucun événement pour ces critères" action={canEdit && <Button variant="gold" onClick={() => setAdding("new")}>Ajouter un événement</Button>}>
              {ai.configured ? "Élargissez la période ou les filtres. La recherche automatique ajoute de nouveaux événements chaque matin." : "La recherche automatique n'est pas encore configurée : ajoutez un événement à la main pour commencer."}
            </EmptyState>
          : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3" data-testid="veille-liste">{list.map(card)}</div>
      ) : (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <Button size="sm" variant="ghost" onClick={() => shiftMonth(-1)} aria-label="Mois précédent"><ChevronLeft className="size-4" /></Button>
            <div className="display text-lg capitalize">{new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}</div>
            <Button size="sm" variant="ghost" onClick={() => shiftMonth(1)} aria-label="Mois suivant"><ChevronRight className="size-4" /></Button>
          </div>
          <div className="hidden grid-cols-7 gap-px overflow-hidden rounded-xl border border-line bg-line md:grid" data-testid="veille-calendrier">
            {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((d) => <div key={d} className="bg-panel p-2 text-center text-xs text-muted">{d}</div>)}
            {cells.map((c, i) => (
              <div key={i} className={cx("min-h-24 bg-night p-1.5", c === today && "outline outline-1 -outline-offset-1 outline-gold")}>
                {c && <><div className="mb-1 text-xs text-muted">{Number(c.slice(8))}</div>
                  {list.filter((e) => e.startsOn <= c && (e.endsOn ?? e.startsOn) >= c).slice(0, 3).map((e) => <button key={e.id} onClick={() => setOpen(e.id)} className={cx("mb-0.5 block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px]", e.priority === 1 ? "bg-alert/20 text-alert" : e.priority === 2 ? "bg-gold/20 text-gold" : "bg-panel-2 text-soft")}>{e.title}</button>)}
                  {list.filter((e) => e.startsOn <= c && (e.endsOn ?? e.startsOn) >= c).length > 3 && <div className="text-[10px] text-muted">+{list.filter((e) => e.startsOn <= c && (e.endsOn ?? e.startsOn) >= c).length - 3}</div>}</>}
              </div>
            ))}
          </div>
          <ul className="flex flex-col gap-2 md:hidden">
            {list.filter((e) => e.startsOn.startsWith(month) || (e.endsOn ?? "").startsWith(month)).map((e) => <li key={e.id}>{card(e)}</li>)}
            {!list.some((e) => e.startsOn.startsWith(month) || (e.endsOn ?? "").startsWith(month)) && <li className="text-sm text-muted">Aucun événement ce mois-ci.</li>}
          </ul>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">{scope === "europe" ? "Europe : tous les événements à venir sont listés ; l'horizon « 30 jours » ne masque pas les événements plus lointains." : ""}</p>

      <Modal open={Boolean(current)} onClose={() => setOpen(null)} title={current?.title ?? ""} wide>
        {current && <Fiche e={current} today={today} contacts={contacts} canEdit={canEdit} canCalendar={canCalendar} canTask={canTask} canCrm={canCrm} onEdit={() => { setAdding(current); setOpen(null); }} onClose={() => setOpen(null)} />}
      </Modal>
      <Modal open={adding !== null} onClose={() => setAdding(null)} title={adding === "new" ? "Ajouter un événement" : "Modifier l'événement"} wide>
        {adding !== null && <EventForm init={adding === "new" ? null : adding} scope={scope} onDone={() => setAdding(null)} />}
      </Modal>
    </div>
  );
}

function Fiche({ e, today, contacts, canEdit, canCalendar, canTask, canCrm, onEdit, onClose }: { e: WatchRow; today: string; contacts: { id: string; firstName: string; lastName: string }[]; canEdit: boolean; canCalendar: boolean; canTask: boolean; canCrm: boolean; onEdit: () => void; onClose: () => void }) {
  const { pending, exec } = useAction();
  const [notes, setNotes] = useState(e.notes ?? "");
  const [taskTitle, setTaskTitle] = useState("");
  const [contactId, setContactId] = useState("");
  const [newPerson, setNewPerson] = useState("");
  const dd = deadlineDays(e.registrationDeadline, today);
  const S = e.scores;
  const row = (label: string, val: React.ReactNode) => val ? <div><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 text-sm text-soft">{val}</dd></div> : null;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-1.5">
        {e.priority && <Badge tone={PRIO_TONE[e.priority as 1 | 2 | 3 | 4]}>P{e.priority} · {PRIORITY_LABEL[e.priority as 1 | 2 | 3 | 4]}</Badge>}
        <Badge tone="muted">{WATCH_CATEGORIES[e.category as keyof typeof WATCH_CATEGORIES] ?? "Autre"}</Badge>
        {e.status === "annule" && <Badge tone="alert">Annulé</Badge>}{e.status === "reporte" && <Badge tone="gold">Reporté</Badge>}
        {e.origin === "manuel" ? <Badge tone="olive">Ajout manuel</Badge> : e.origin === "flux" ? <Badge tone="neutral">Flux officiel Ville de Paris</Badge> : <Badge tone="neutral">Trouvé par la veille</Badge>}
        {e.linkOk === false && <Badge tone="alert"><Link2Off className="size-3" />Lien officiel inaccessible</Badge>}
      </div>
      {e.statusNote && <p className="rounded-xl border border-gold/30 bg-gold/10 p-3 text-sm text-soft">{e.statusNote}</p>}
      {e.description && <p className="text-soft">{e.description}</p>}

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {row("Date et horaires", `${day(e)}${e.startsTime ? "" : " · horaires non communiqués"}`)}
        {row("Lieu", [e.venue, e.city, e.country].filter(Boolean).join(", ") || "Lieu non confirmé")}
        {row("Prix", price(e))}
        {row("Conditions d'accès", e.accessConditions ?? "Non communiquées")}
        {row("Inscription", e.registrationRequired === true ? "Obligatoire" : e.registrationRequired === false ? "Non obligatoire" : "Non confirmée")}
        {row("Date limite d'inscription", e.registrationDeadline ? `${formatDate(e.registrationDeadline)}${dd !== null ? (dd >= 0 ? ` (dans ${dd} j)` : " (dépassée)") : ""}` : "Non communiquée")}
      </dl>
      <div className="flex flex-wrap gap-2 text-sm">
        {e.websiteUrl && <a className="inline-flex items-center gap-1 text-gold" href={e.websiteUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />Site officiel</a>}
        {e.ticketUrl && <a className="inline-flex items-center gap-1 text-gold" href={e.ticketUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />Billetterie / inscription</a>}
      </div>

      <div className="rounded-xl border border-line bg-night p-4">
        <div className="eyebrow mb-2">Analyse pour le média</div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {row("Intérêt éditorial", e.editorialInterest)}{row("Opportunités d'interview", e.interviewOpportunities)}
          {row("Potentiel de networking", e.networkingPotential)}{row("Possibilité de partenariat", e.partnershipPotential)}
        </dl>
        {e.priorityReason && <p className="mt-3 text-sm text-soft"><strong className="text-cream">Pourquoi cette priorité : </strong>{e.priorityReason}</p>}
        {e.recommendation && <p className="mt-2 text-sm text-soft"><strong className="text-cream">Recommandation : </strong>{e.recommendation}</p>}
        {Object.keys(S).length > 0 && <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-muted">{([["editorial", "Éditorial"], ["interview", "Interview"], ["network", "Réseau"], ["partnership", "Partenariat"], ["importance", "Importance"], ["cost", "Coût"], ["access", "Accès"], ["timing", "Urgence"]] as const).filter(([k]) => S[k] !== undefined).map(([k, l]) => <span key={k} className="rounded-full border border-line px-2 py-0.5">{l} {S[k]}/5</span>)}</div>}
        {!e.editorialInterest && !e.priorityReason && <p className="text-sm text-muted">{e.origin === "flux" ? "Événement issu du flux officiel : l'analyse éditoriale (priorité, interviews possibles, personnalités) n'a pas encore été faite — elle sera ajoutée dès qu'une IA est configurée. Vous pouvez la compléter à la main (Modifier)." : "Pas encore d'analyse pour cet événement."}</p>}
      </div>

      <div>
        <div className="eyebrow mb-2">Personnalités susceptibles d&apos;être présentes</div>
        {e.people.length === 0 ? <p className="text-sm text-muted">Aucune personnalité confirmée ou annoncée pour l&apos;instant.</p> : (
          <ul className="flex flex-col gap-2">
            {e.people.map((p) => (
              <li key={p.name} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-night px-3 py-2 text-sm">
                <span className="font-medium">{p.name}</span>{p.role && <span className="text-xs text-muted">{p.role}</span>}
                <Badge tone={p.status === "confirme" ? "ok" : p.status === "probable" ? "gold" : "muted"}>{p.status === "confirme" ? "Présence confirmée" : p.status === "probable" ? "Présence probable" : "Non confirmée"}</Badge>
                {p.sourceUrl && <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-gold">source</a>}
                {canCrm && <Button size="sm" variant="ghost" className="ml-auto" loading={pending} onClick={() => exec(() => createWatchOpportunity(e.id, { name: p.name, role: p.role }))}><UserPlus className="size-3.5" />Opportunité d&apos;interview (CRM)</Button>}
              </li>
            ))}
          </ul>
        )}
        {canCrm && <div className="mt-2 flex flex-wrap gap-2"><Input value={newPerson} onChange={(ev) => setNewPerson(ev.target.value)} placeholder="Autre personnalité à contacter (prénom nom)" aria-label="Autre personnalité à contacter" className="max-w-xs" />
          <Button size="sm" loading={pending} disabled={newPerson.trim().length < 2} onClick={() => exec(() => createWatchOpportunity(e.id, { name: newPerson }), { onSuccess: () => setNewPerson("") })}><UserPlus className="size-3.5" />Créer dans le CRM</Button></div>}
      </div>

      <div>
        <div className="eyebrow mb-2">Sources</div>
        {e.sources.length === 0 ? <p className="text-sm text-muted">Aucune source enregistrée.</p> : <ul className="flex flex-col gap-1 text-sm">{e.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-gold"><ExternalLink className="size-3.5 shrink-0" />{s.title || s.url}</a></li>)}</ul>}
        <p className="mt-1 text-[11px] text-muted">Dernière vérification : {timeAgo(e.lastCheckedAt)}</p>
      </div>

      {canEdit && (
        <div className="rounded-xl border border-line p-4">
          <div className="eyebrow mb-3">Suivi par l&apos;équipe</div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant={e.favorite ? "gold" : "outline"} loading={pending} onClick={() => exec(() => updateWatchState(e.id, { favorite: !e.favorite }))} aria-pressed={e.favorite}><Star className={cx("size-4", e.favorite && "fill-current")} />{e.favorite ? "Dans les favoris" : "Ajouter aux favoris"}</Button>
            {(Object.keys(WORKFLOW_LABEL) as (keyof typeof WORKFLOW_LABEL)[]).map((w) => <Button key={w} size="sm" variant={e.workflow === w ? "gold" : "outline"} loading={pending} aria-pressed={e.workflow === w} onClick={() => exec(() => updateWatchState(e.id, { workflow: e.workflow === w ? "aucun" : w }))}>{WORKFLOW_LABEL[w]}</Button>)}
          </div>
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <Field label="Qui s'en occupe ?"><Select value={e.attendees ?? "aucun"} onChange={(ev) => exec(() => updateWatchState(e.id, { attendees: ev.target.value as "eliott" | "arthur" | "both" | "aucun" }))}><option value="aucun">Non attribué</option>{Object.entries(ATTENDEES_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          </div>
          <Field label="Notes personnelles"><Textarea rows={3} value={notes} onChange={(ev) => setNotes(ev.target.value)} onBlur={() => notes !== (e.notes ?? "") && exec(() => updateWatchState(e.id, { notes }))} /></Field>
        </div>
      )}

      <div className="rounded-xl border border-line p-4">
        <div className="eyebrow mb-3">Transférer vers le reste du QG</div>
        <div className="flex flex-wrap items-end gap-2">
          {canCalendar && <Button size="sm" variant={e.calendarEventId ? "outline" : "gold"} loading={pending} disabled={Boolean(e.calendarEventId)} onClick={() => exec(() => addWatchToCalendar(e.id))}><CalendarPlus className="size-4" />{e.calendarEventId ? "Déjà au calendrier" : "Ajouter au calendrier"}</Button>}
          {canTask && <>
            <Input value={taskTitle} onChange={(ev) => setTaskTitle(ev.target.value)} placeholder={`Préparer : ${e.title}`.slice(0, 60)} aria-label="Titre de la mission" className="max-w-xs" />
            <Button size="sm" loading={pending} onClick={() => exec(() => createWatchTask(e.id, { title: taskTitle }), { onSuccess: () => setTaskTitle("") })}><ClipboardList className="size-4" />Créer une mission</Button></>}
        </div>
        {canEdit && contacts.length > 0 && <div className="mt-3 flex flex-wrap items-end gap-2">
          <Select value={contactId} onChange={(ev) => setContactId(ev.target.value)} aria-label="Contact rencontré" className="max-w-xs"><option value="">Contact rencontré…</option>{contacts.map((c) => <option key={c.id} value={c.id}>{c.firstName} {c.lastName}</option>)}</Select>
          <Button size="sm" loading={pending} disabled={!contactId} onClick={() => exec(() => addWatchMetContact(e.id, contactId), { onSuccess: () => setContactId("") })}><Users className="size-4" />Ajouter à l&apos;événement</Button></div>}
        {e.links.length > 0 && <ul className="mt-3 flex flex-col gap-1 text-sm">{e.links.map((l) => (
          <li key={l.kind + l.refId} className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{l.kind === "tache" ? "Mission" : l.kind === "contact_rencontre" ? "Contact rencontré" : "Opportunité CRM"}</Badge>
            <a className="text-gold" href={l.kind === "tache" ? `/missions?espace=tout&tache=${l.refId}` : `/crm/${l.refId}`}>{l.label ?? "Ouvrir"}</a>
            {canEdit && <button className="text-xs text-muted hover:text-alert" onClick={() => exec(() => removeWatchLink(e.id, l.kind, l.refId))} aria-label={`Retirer le lien : ${l.label ?? l.kind}`}>retirer</button>}
          </li>))}</ul>}
      </div>

      {canEdit && <div className="flex justify-end gap-2">
        <ConfirmButton variant="ghost" message={`Supprimer « ${e.title} » de la veille ?`} onConfirm={() => exec(() => deleteWatchEvent(e.id), { onSuccess: onClose })}><Trash2 className="size-4" /></ConfirmButton>
        <Button onClick={onEdit}>Modifier</Button>
      </div>}
    </div>
  );
}

function EventForm({ init, scope, onDone }: { init: WatchRow | null; scope: "paris" | "europe"; onDone: () => void }) {
  const { pending, exec } = useAction();
  const [v, setV] = useState({
    title: init?.title ?? "", scope: init?.scope ?? scope, category: init?.category ?? "autre", startsOn: init?.startsOn ?? "", startsTime: init?.startsTime ?? "", endsOn: init?.endsOn ?? "",
    venue: init?.venue ?? "", city: init?.city ?? (scope === "paris" ? "Paris" : ""), country: init?.country ?? (scope === "paris" ? "France" : ""), description: init?.description ?? "",
    priceText: init?.priceText ?? "", isFree: init?.isFree === true ? "oui" : init?.isFree === false ? "non" : "", accessConditions: init?.accessConditions ?? "",
    registrationRequired: init?.registrationRequired === true ? "oui" : init?.registrationRequired === false ? "non" : "", registrationDeadline: init?.registrationDeadline ?? "",
    websiteUrl: init?.websiteUrl ?? "", ticketUrl: init?.ticketUrl ?? "", peopleText: "", sourceUrl: "", priority: init?.priority ? String(init.priority) : "", editorialInterest: init?.editorialInterest ?? "", notes: init?.notes ?? "",
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); exec(() => saveWatchEvent(init?.id ?? null, v as unknown as WatchEventInput), { onSuccess: onDone }); }}>
      <Field label="Nom de l'événement" required className="sm:col-span-2"><Input value={v.title} onChange={set("title")} required /></Field>
      <Field label="Zone"><Select value={v.scope} onChange={set("scope")}><option value="paris">Paris & Île-de-France</option><option value="europe">Europe</option></Select></Field>
      <Field label="Catégorie"><Select value={v.category} onChange={set("category")}>{Object.entries(WATCH_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Date" required><Input type="date" value={v.startsOn} onChange={set("startsOn")} required /></Field>
      <Field label="Heure (facultatif)"><Input type="time" value={v.startsTime} onChange={set("startsTime")} /></Field>
      <Field label="Date de fin (facultatif)"><Input type="date" value={v.endsOn} onChange={set("endsOn")} /></Field>
      <Field label="Lieu précis"><Input value={v.venue} onChange={set("venue")} /></Field>
      <Field label="Ville"><Input value={v.city} onChange={set("city")} /></Field>
      <Field label="Pays"><Input value={v.country} onChange={set("country")} /></Field>
      <Field label="Description" className="sm:col-span-2"><Textarea rows={3} value={v.description} onChange={set("description")} /></Field>
      <Field label="Prix (si connu)"><Input value={v.priceText} onChange={set("priceText")} placeholder="Ex. 15 €" /></Field>
      <Field label="Gratuit ?"><Select value={v.isFree} onChange={set("isFree")}><option value="">Inconnu</option><option value="oui">Gratuit</option><option value="non">Payant</option></Select></Field>
      <Field label="Inscription obligatoire ?"><Select value={v.registrationRequired} onChange={set("registrationRequired")}><option value="">Inconnu</option><option value="oui">Oui</option><option value="non">Non</option></Select></Field>
      <Field label="Date limite d'inscription"><Input type="date" value={v.registrationDeadline} onChange={set("registrationDeadline")} /></Field>
      <Field label="Site officiel"><Input type="url" value={v.websiteUrl} onChange={set("websiteUrl")} /></Field>
      <Field label="Billetterie / inscription"><Input type="url" value={v.ticketUrl} onChange={set("ticketUrl")} /></Field>
      <Field label="Conditions d'accès" className="sm:col-span-2"><Input value={v.accessConditions} onChange={set("accessConditions")} /></Field>
      <Field label="Source de l'information (lien)" className="sm:col-span-2"><Input type="url" value={v.sourceUrl} onChange={set("sourceUrl")} /></Field>
      <Field label="Personnalités attendues (une par ligne : Nom — fonction)" className="sm:col-span-2" hint="Elles seront marquées « non confirmées » tant qu'une source ne l'établit pas."><Textarea rows={3} value={v.peopleText} onChange={set("peopleText")} /></Field>
      <Field label="Priorité"><Select value={v.priority} onChange={set("priority")}><option value="">Non évaluée</option>{([1, 2, 3, 4] as const).map((p) => <option key={p} value={p}>P{p} · {PRIORITY_LABEL[p]}</option>)}</Select></Field>
      <Field label="Intérêt éditorial"><Input value={v.editorialInterest} onChange={set("editorialInterest")} /></Field>
      <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={v.notes} onChange={set("notes")} /></Field>
      <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="ghost" onClick={onDone}>Annuler</Button><Button type="submit" variant="gold" loading={pending}>Enregistrer</Button></div>
    </form>
  );
}
