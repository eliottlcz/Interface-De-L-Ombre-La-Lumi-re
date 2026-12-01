"use client";
import { useState } from "react";
import Link from "next/link";
import { Flame, Plus, Target } from "lucide-react";
import { Badge, Button, Card, Field, Modal, Select, useAction, cx } from "@/components/ui";
import { ContactForm, emptyContact } from "@/components/crm/contact-form";
import { setPipelineStatus } from "@/actions/crm";
import { formatDate } from "@/lib/dates";
import { PIPELINE_SHORT, type PipelineStatus } from "@/lib/labels";

export type ObjectiveVM = {
  id: string; title: string; ownerName: string | null; target: number; today: number; reached: boolean;
  contactsToday: { id: string; name: string; profession: string | null; status: string }[];
  history: { day: string; count: number; reached: boolean }[]; streak: number; weekTotal: number;
};

/** Objectif quotidien suivi automatiquement depuis le CRM : chaque nouvel invité démarché compte. */
export function ObjectiveCard({ o, canEdit, isMine, prospects, users, meId }: { o: ObjectiveVM; canEdit: boolean; isMine: boolean; prospects: { id: string; label: string }[]; users: { id: string; label: string }[]; meId: string }) {
  const [modal, setModal] = useState<null | "nouveau" | "existant">(null);
  const [pick, setPick] = useState("");
  const { pending, exec } = useAction();
  const max = Math.max(o.target, ...o.history.map((h) => h.count), 1);
  return (
    <Card className={cx("mb-6 p-5", o.reached && "border-gold/50")} aria-label={`Objectif : ${o.title}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="eyebrow flex items-center gap-1.5"><Target className="size-3.5" />Objectif quotidien</div>
          <h2 className="display mt-1 text-xl">{o.title}</h2>
        </div>
        <div className="text-right">
          <div className="display text-3xl" data-testid="objectif-compteur"><span className={o.reached ? "text-gold" : ""}>{o.today}</span><span className="text-muted"> / {o.target}</span></div>
          <div className="text-xs text-muted">{o.reached ? "Objectif atteint aujourd'hui ✓" : `Encore ${o.target - o.today} aujourd'hui`}</div>
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-panel-2" role="progressbar" aria-valuenow={o.today} aria-valuemin={0} aria-valuemax={o.target} aria-label="Progression de l'objectif du jour">
        <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${Math.min(100, (o.today / o.target) * 100)}%` }} />
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <div className="mb-1.5 text-xs text-muted">Invités démarchés aujourd&apos;hui</div>
          {o.contactsToday.length === 0
            ? <p className="text-sm text-soft">Aucun pour l&apos;instant. Ajoutez un invité dès qu&apos;un premier contact est envoyé : le CRM se met à jour en même temps.</p>
            : <ul className="flex flex-col gap-1">{o.contactsToday.map((c) => (
                <li key={c.id}><Link href={`/crm/${c.id}`} className="flex items-center gap-2 rounded-lg border border-line bg-night px-3 py-2 text-sm hover:border-gold"><span className="min-w-0 flex-1 truncate">{c.name}{c.profession ? <span className="text-muted"> · {c.profession}</span> : null}</span><Badge tone="muted">{PIPELINE_SHORT[c.status as PipelineStatus] ?? c.status}</Badge></Link></li>
              ))}</ul>}
          {canEdit && isMine && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="gold" size="sm" onClick={() => setModal("nouveau")}><Plus className="size-4" />Nouvel invité démarché</Button>
              {prospects.length > 0 && <Button size="sm" onClick={() => setModal("existant")}>Invité déjà dans le CRM</Button>}
            </div>
          )}
        </div>
        <div className="md:w-56">
          <div className="mb-1.5 flex items-center justify-between text-xs text-muted"><span>14 derniers jours</span>{o.streak > 0 && <span className="inline-flex items-center gap-1 text-gold"><Flame className="size-3.5" />{o.streak} j d&apos;affilée</span>}</div>
          <div className="flex h-14 items-end gap-1" role="img" aria-label={`Invités démarchés par jour sur 14 jours : ${o.history.map((h) => `${formatDate(h.day, { day: "numeric", month: "short" })} ${h.count}`).join(", ")}`}>
            {o.history.map((h) => <div key={h.day} title={`${formatDate(h.day, { day: "numeric", month: "short" })} : ${h.count}`} className={cx("flex-1 rounded-sm", h.reached ? "bg-gold" : h.count > 0 ? "bg-gold/40" : "bg-panel-2")} style={{ height: `${Math.max(6, (h.count / max) * 100)}%` }} />)}
          </div>
          <div className="mt-1 text-xs text-muted">{o.weekTotal} sur 7 jours</div>
        </div>
      </div>

      <Modal open={modal === "nouveau"} onClose={() => setModal(null)} title="Nouvel invité démarché" wide>
        <ContactForm value={emptyContact("contact_envoye", meId)} users={users} onDone={() => setModal(null)} />
      </Modal>
      <Modal open={modal === "existant"} onClose={() => setModal(null)} title="Invité déjà dans le CRM">
        <div className="flex flex-col gap-4">
          <Field label="Invité à démarcher aujourd'hui"><Select value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choisir…</option>{prospects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></Field>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setModal(null)}>Annuler</Button>
            <Button variant="gold" disabled={!pick} loading={pending} onClick={() => exec(() => setPipelineStatus(pick, "contact_envoye"), { onSuccess: () => { setModal(null); setPick(""); } })}>Marquer comme contacté</Button></div>
        </div>
      </Modal>
    </Card>
  );
}
