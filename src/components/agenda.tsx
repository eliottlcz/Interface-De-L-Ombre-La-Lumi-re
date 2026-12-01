"use client";
import { useMemo, useState } from "react";
import { CheckCircle2, Circle, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Badge, Button, Checkbox, ConfirmButton, Field, Input, Modal, Select, Tabs, Textarea, useAction } from "@/components/ui";
import { MonthGrid } from "@/components/month-grid";
import { deleteEvent, saveEvent, setEventDone } from "@/actions/calendar";
import { EVENT_COLOR, EVENT_TYPE } from "@/lib/labels";
import { formatDate, todayISO } from "@/lib/dates";
import type { AgendaEvent } from "@/lib/agenda";

const FORM_TYPES: [keyof typeof EVENT_TYPE, string][] = [
  ["rappel", "Rappel personnel"], ["autre", "Date importante"], ["echeance", "Échéance (production, administrative ou financière)"], ["relance", "Relance d'invité"],
  ["rendez_vous", "Rendez-vous"], ["pub_youtube", "Publication YouTube"], ["pub_instagram", "Publication Instagram"], ["pub_tiktok", "Publication TikTok"], ["pub_podcast", "Publication podcast"],
];
type User = { id: string; label: string };

/** Agendas d'Eliott, d'Arthur et agenda commun : chacun ajoute, modifie, supprime et coche ses rappels ; les événements communs sont visibles des deux. */
export function AgendaSection({ events, users, meId, canEdit }: { events: AgendaEvent[]; users: User[]; meId: string; canEdit: boolean }) {
  const [tab, setTab] = useState<string>(meId);
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [open, setOpen] = useState<AgendaEvent | null>(null);
  const [form, setForm] = useState<{ init: AgendaEvent | null; date: string } | null>(null);
  const { exec } = useAction();
  const mine = useMemo(() => events.filter((e) => (tab === "commun" ? e.shared : e.ownerId === tab || e.shared)), [events, tab]);
  const items = mine.map((e) => ({ id: e.id, date: e.date, label: e.title, color: EVENT_COLOR[e.type as keyof typeof EVENT_COLOR], muted: e.done, time: e.time ?? undefined }));
  const upcoming = mine.filter((e) => e.date >= todayISO() && !e.done).slice(0, 6);
  const tabs = [...users.map((u) => ({ value: u.id, label: u.id === meId ? `${u.label.split(" ")[0]} (moi)` : u.label.split(" ")[0] })), { value: "commun", label: "Commun" }];
  return (
    <section className="mb-10" aria-labelledby="agendas" data-testid="agendas">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 id="agendas" className="display text-lg">Agendas</h2>
        {canEdit && <Button size="sm" variant="gold" className="ml-auto" onClick={() => setForm({ init: null, date: todayISO() })}><Plus className="size-4" />Ajouter un rappel ou un événement</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} className="mb-4" items={tabs} />
      <MonthGrid month={month} onMonth={setMonth} items={items} onItem={(id) => setOpen(events.find((e) => e.id === id) ?? null)} onDay={canEdit ? (d) => setForm({ init: null, date: d }) : undefined} />
      <div className="mt-4">
        <div className="eyebrow mb-2">À venir · {tab === "commun" ? "agenda commun" : `agenda de ${users.find((u) => u.id === tab)?.label.split(" ")[0] ?? ""}`}</div>
        {upcoming.length === 0 ? <p className="text-sm text-muted">Rien de prévu prochainement.</p> : (
          <ul className="flex flex-col gap-1.5">{upcoming.map((e) => (
            <li key={e.id}><button onClick={() => setOpen(e)} className="flex w-full items-center gap-3 rounded-xl border border-line bg-panel px-4 py-2.5 text-left hover:border-gold">
              <span className="h-6 w-1 -skew-x-12" style={{ background: EVENT_COLOR[e.type as keyof typeof EVENT_COLOR] }} />
              <span className="min-w-0 flex-1 truncate text-sm">{e.title}</span>
              {e.shared && <Users className="size-3.5 text-gold" aria-label="Commun" />}
              <span className="shrink-0 text-xs text-muted">{formatDate(e.date, { day: "numeric", month: "short" })}{e.time ? ` · ${e.time}` : ""}</span>
            </button></li>))}</ul>)}
      </div>

      <Modal open={open !== null} onClose={() => setOpen(null)} title={open?.title ?? ""}>
        {open && (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap gap-2"><Badge tone="gold">{EVENT_TYPE[open.type as keyof typeof EVENT_TYPE] ?? open.type}</Badge>{open.shared && <Badge tone="ok"><Users className="size-3" />Commun</Badge>}{open.done && <Badge tone="ok">Fait</Badge>}</div>
            <div className="text-soft">{formatDate(open.date, { weekday: "long", day: "numeric", month: "long" })}{open.time ? ` à ${open.time}` : " (journée)"} · responsable : <strong className="text-cream">{open.ownerName ?? users.find((u) => u.id === open.ownerId)?.label ?? "—"}</strong></div>
            {open.location && <div className="text-soft">Lieu : {open.location}</div>}
            {open.notes && <p className="whitespace-pre-line text-soft">{open.notes}</p>}
            {canEdit && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
                <Button size="sm" variant={open.done ? "outline" : "gold"} onClick={() => exec(() => setEventDone(open.eventId, !open.done), { onSuccess: () => setOpen(null) })}>{open.done ? <Circle className="size-4" /> : <CheckCircle2 className="size-4" />}{open.done ? "Rouvrir" : "Marquer comme fait"}</Button>
                <Button size="sm" onClick={() => { setForm({ init: open, date: open.date }); setOpen(null); }}><Pencil className="size-4" />Modifier</Button>
                <ConfirmButton size="sm" message={`Supprimer « ${open.title} » ?`} confirmLabel="Supprimer" onConfirm={() => exec(() => deleteEvent(open.eventId), { onSuccess: () => setOpen(null) })}><Trash2 className="size-4" /></ConfirmButton>
              </div>
            )}
          </div>
        )}
      </Modal>
      <Modal open={form !== null} onClose={() => setForm(null)} title={form?.init ? "Modifier" : "Nouveau rappel ou événement"}>
        {form && <AgendaForm init={form.init} date={form.date} users={users} meId={meId} defaultShared={tab === "commun"} defaultOwner={tab === "commun" ? meId : tab} onDone={() => setForm(null)} />}
      </Modal>
    </section>
  );
}

function AgendaForm({ init, date, users, meId, defaultShared, defaultOwner, onDone }: { init: AgendaEvent | null; date: string; users: User[]; meId: string; defaultShared: boolean; defaultOwner: string; onDone: () => void }) {
  const { pending, exec } = useAction();
  const [v, setV] = useState({
    title: init?.title ?? "", type: (init?.type ?? "rappel") as keyof typeof EVENT_TYPE, day: init?.date ?? date, allDay: init ? init.allDay : true, start: init?.time ?? "", end: init?.endTime ?? "",
    ownerId: init?.ownerId ?? defaultOwner ?? meId, shared: init?.shared ?? defaultShared, notes: init?.notes ?? "",
  });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); exec(() => saveEvent(init?.eventId ?? null, { title: v.title, type: v.type, day: v.day, allDay: v.allDay || !v.start, start: v.allDay ? "" : v.start, end: v.allDay ? "" : v.end, assigneeId: v.ownerId, notes: v.notes, shared: v.shared, repeat: "none" }), { onSuccess: onDone }); }}>
      <Field label="Intitulé" required><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={300} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nature"><Select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as keyof typeof EVENT_TYPE })}>{FORM_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Date" required><Input type="date" value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} required /></Field>
      </div>
      <Checkbox checked={v.allDay} onChange={(x) => setV({ ...v, allDay: x })} label="Toute la journée (sans heure)" />
      {!v.allDay && <div className="grid gap-4 sm:grid-cols-2"><Field label="Heure de début"><Input type="time" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></Field><Field label="Heure de fin (facultatif)"><Input type="time" value={v.end} onChange={(e) => setV({ ...v, end: e.target.value })} /></Field></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="À qui ?"><Select value={v.ownerId} onChange={(e) => setV({ ...v, ownerId: e.target.value })}>{users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</Select></Field>
        <div className="flex items-end"><Checkbox checked={v.shared} onChange={(x) => setV({ ...v, shared: x })} label="Événement commun (visible par les deux)" /></div>
      </div>
      <Field label="Notes"><Textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onDone}>Annuler</Button><Button type="submit" variant="gold" loading={pending}>Enregistrer</Button></div>
    </form>
  );
}
