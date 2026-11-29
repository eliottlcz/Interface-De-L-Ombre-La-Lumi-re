"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Search, Table2, Columns3, ShieldCheck, Mail, Phone } from "lucide-react";
import { Avatar, Badge, Button, ButtonLink, EmptyState, Input, Modal, PageHeader, Segmented, Select, Tabs, useAction, cx } from "@/components/ui";
import { Kanban } from "@/components/kanban";
import { ContactForm, emptyContact } from "@/components/crm/contact-form";
import { setPipelineStatus } from "@/actions/crm";
import { PIPELINE, PIPELINE_LABEL, PIPELINE_SHORT, PRIORITY, type PipelineStatus } from "@/lib/labels";
import { formatDate, relativeDay, todayISO } from "@/lib/dates";
import type { Socials } from "@/lib/db/schema";

export type ContactRow = {
  id: string; firstName: string; lastName: string; profession: string | null; company: string | null; email: string | null; phone: string | null;
  socials: Socials; category: string; pipelineStatus: PipelineStatus; interviewAt: string | null; interviewDay: string | null; interviewTime: string | null; priority: "basse" | "normale" | "haute" | "urgente"; ownerId: string | null; ownerName: string | null;
  whyInteresting: string | null; lastContactAt: string | null; lastEmailSubject: string | null; responseReceived: boolean; followupCount: number;
  nextAction: string | null; nextFollowupAt: string | null; shootDate: string | null; publishDate: string | null; episodeUrl: string | null;
  archived: boolean; episodeId: string | null; updatedAt: string;
};

const name = (c: ContactRow) => `${c.firstName} ${c.lastName}`.trim();
const prioTone = (p: ContactRow["priority"]) => (p === "urgente" ? "alert" : p === "haute" ? "gold" : p === "basse" ? "muted" : "neutral");

export function CrmView({ contacts, users, meId, canEdit, initialCreate, initialQuery }: { contacts: ContactRow[]; users: { id: string; label: string }[]; meId: string; canEdit: boolean; initialCreate: boolean; initialQuery: string }) {
  const router = useRouter(); const pathname = usePathname(); const sp = useSearchParams();
  const tab = (sp.get("statut") ?? "tous") as PipelineStatus | "archives" | "tous";
  const view = (sp.get("vue") ?? "tableau") as "tableau" | "kanban";
  const [q, setQ] = useState(initialQuery);
  const [owner, setOwner] = useState("");
  const [prio, setPrio] = useState("");
  const [creating, setCreating] = useState(initialCreate);
  const { exec } = useAction();
  const setParam = (k: string, v: string) => { const p = new URLSearchParams(sp.toString()); p.set(k, v); p.delete("nouveau"); router.replace(`${pathname}?${p}`, { scroll: false }); };

  const base = useMemo(() => {
    const term = q.trim().toLowerCase();
    return contacts.filter((c) => (!owner || c.ownerId === owner) && (!prio || c.priority === prio) &&
      (!term || [name(c), c.profession, c.company, c.email, c.phone, c.whyInteresting].some((x) => x?.toLowerCase().includes(term))));
  }, [contacts, q, owner, prio]);
  const active = base.filter((c) => !c.archived);
  const list = tab === "archives" ? base.filter((c) => c.archived) : tab === "tous" ? active : active.filter((c) => c.pipelineStatus === tab);
  const today = todayISO();

  const tabs = [
    { value: "tous", label: "Tous", count: active.length },
    ...PIPELINE.map(([k]) => ({ value: k, label: PIPELINE_SHORT[k], count: active.filter((c) => c.pipelineStatus === k).length })),
    { value: "archives", label: "Archivés", count: base.filter((c) => c.archived).length },
  ];

  return (
    <div>
      <PageHeader eyebrow="Invités & CRM" title="Ceux qu'on va mettre en lumière"
        description="Prospection, relances et invités reçus : une fiche par personne, avec tout son historique."
        actions={<>
          <ButtonLink href="/crm/autorisations" variant="ghost"><ShieldCheck className="size-4" />Autorisations</ButtonLink>
          {canEdit && <Button variant="gold" onClick={() => setCreating(true)}><Plus className="size-4" />Ajouter un contact</Button>}
        </>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, métier, entreprise, e-mail…" className="pl-9" aria-label="Rechercher un contact" />
        </div>
        <Select value={owner} onChange={(e) => setOwner(e.target.value)} className="h-10 w-auto" aria-label="Responsable">
          <option value="">Tous responsables</option>{users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </Select>
        <Select value={prio} onChange={(e) => setPrio(e.target.value)} className="h-10 w-auto" aria-label="Priorité">
          <option value="">Toutes priorités</option>{Object.entries(PRIORITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <div className="ml-auto"><Segmented value={view} onChange={(v) => setParam("vue", v)} items={[{ value: "tableau", label: <span className="inline-flex items-center gap-1"><Table2 className="size-3.5" />Tableau</span> }, { value: "kanban", label: <span className="inline-flex items-center gap-1"><Columns3 className="size-3.5" />Kanban</span> }]} /></div>
      </div>

      {view === "kanban" ? (
        <Kanban
          columns={PIPELINE.map(([k, l], i) => ({ id: k, label: `${i + 1}. ${PIPELINE_SHORT[k]}`, accent: k === "publiee" }))}
          items={active.map((c) => ({ ...c, column: c.pipelineStatus }))}
          disabled={!canEdit}
          onMove={(id, col) => exec(() => setPipelineStatus(id, col as PipelineStatus))}
          renderCard={(c) => (
            <div className="rounded-xl border border-line bg-night p-3">
              <Link href={`/crm/${c.id}`} className="block">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{name(c)}</span><Avatar name={c.ownerName} size={22} /></div>
                {c.profession && <div className="truncate text-xs text-muted">{c.profession}</div>}
                {c.interviewDay && <div className="mt-1 text-xs text-gold">Interview {formatDate(c.interviewDay)}{c.interviewTime ? ` · ${c.interviewTime}` : ""}</div>}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge tone={prioTone(c.priority)}>{PRIORITY[c.priority]}</Badge>
                  {c.nextFollowupAt && <Badge tone={c.nextFollowupAt <= today ? "alert" : "neutral"}>Relance {relativeDay(c.nextFollowupAt)}</Badge>}
                </div>
              </Link>
              {canEdit && (
                <select aria-label="Changer l'état d'avancement" value={c.pipelineStatus} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => exec(() => setPipelineStatus(c.id, e.target.value as PipelineStatus))}
                  className="mt-2 w-full rounded-md border border-line bg-panel px-2 py-1.5 text-xs text-soft md:hidden">
                  {PIPELINE.map(([k, l]) => <option key={k} value={k}>→ {l}</option>)}
                </select>
              )}
            </div>
          )} />
      ) : (
        <>
          <Tabs value={tab} onChange={(v) => setParam("statut", v)} items={tabs} className="mb-4" />
          {list.length === 0 ? (
            <EmptyState title={q ? "Personne ne correspond" : "Personne ici pour l'instant"} action={canEdit && !q && tab !== "archives" && <Button variant="gold" onClick={() => setCreating(true)}>Ajouter un contact</Button>}>
              {tab === "a_demarcher" && !q ? "Ceux qu'on entend moins, ceux qui ne sont jamais sur les tapis rouges : notez ici les profils à approcher." : "Modifiez les filtres ou la recherche."}
            </EmptyState>
          ) : (
            <>
              {/* Tableau (tablette / ordinateur) */}
              <div className="card hidden overflow-x-auto md:block">
                <table className="w-full min-w-[920px] text-sm">
                  <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-muted">
                    <tr>{columnsFor().map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {list.map((c) => (
                      <tr key={c.id} onClick={() => router.push(`/crm/${c.id}`)} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-panel-2">
                        {cellsFor(c, today).map((cell, i) => <td key={i} className="px-4 py-3 align-top">{cell}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Cartes (smartphone) */}
              <div className="flex flex-col gap-2 md:hidden">
                {list.map((c) => (
                  <div key={c.id} className="rounded-xl border border-line bg-panel">
                    <Link href={`/crm/${c.id}`} className="block rounded-xl p-4 active:bg-panel-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold">{name(c)}</div>
                          <div className="truncate text-sm text-muted">{[c.profession, c.company].filter(Boolean).join(" · ") || "—"}</div>
                        </div>
                        <Badge tone={prioTone(c.priority)}>{PRIORITY[c.priority]}</Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-soft">
                        {mobileFacts(c, today).map(([k, v]) => <div key={k}><div className="text-muted">{k}</div><div className="truncate">{v}</div></div>)}
                      </div>
                    </Link>
                    {(c.email || c.phone) && (
                      <div className="flex gap-2 px-4 pb-4">
                        {c.email && <a href={`mailto:${c.email}`} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-4 text-xs"><Mail className="size-3.5" />E-mail</a>}
                        {c.phone && <a href={`tel:${c.phone}`} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-4 text-xs"><Phone className="size-3.5" />Appeler</a>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Nouveau contact" wide>
        <ContactForm value={emptyContact(tab === "archives" || tab === "tous" ? "a_demarcher" : tab, meId)} users={users}
          onDone={(id) => { setCreating(false); if (id) router.push(`/crm/${id}`); }} />
      </Modal>
    </div>
  );
}

function columnsFor() { return ["Nom", "Statut", "Profession", "Dernier contact", "Interview", "Publication", "Relance", "Responsable"]; }
function cellsFor(c: ContactRow, today: string): React.ReactNode[] {
  const who = <span className="flex items-center gap-2"><Avatar name={c.ownerName} size={22} /><span className="text-soft">{c.ownerName ?? "—"}</span></span>;
  const relance = c.nextFollowupAt ? <span className={cx(c.nextFollowupAt <= today && "font-semibold text-alert")}>{formatDate(c.nextFollowupAt)}</span> : "—";
  const interview = c.interviewDay ? <span>{formatDate(c.interviewDay)}{c.interviewTime ? <span className="text-muted"> · {c.interviewTime}</span> : null}</span> : c.shootDate ? formatDate(c.shootDate) : "—";
  const publication = c.episodeUrl ? <a href={c.episodeUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-gold">{formatDate(c.publishDate)}</a> : c.publishDate ? formatDate(c.publishDate) : "—";
  return [<span key="n" className="font-medium">{name(c)}</span>, <Badge key="s" tone={statusTone(c.pipelineStatus)}>{PIPELINE_SHORT[c.pipelineStatus]}</Badge>, c.profession ?? "—", formatDate(c.lastContactAt), interview, publication, relance, who];
}
function statusTone(p: PipelineStatus): "gold" | "ok" | "alert" | "muted" | "neutral" {
  if (p === "publiee") return "ok";
  if (p === "diffusion_a_terminer" || p === "relance_a_effectuer") return "alert";
  if (p === "a_demarcher" || p === "en_attente_reponse" || p === "contact_envoye") return "muted";
  return "gold";
}
function mobileFacts(c: ContactRow, today: string): [string, string][] {
  const f: [string, string][] = [["Statut", PIPELINE_LABEL[c.pipelineStatus]], ["Responsable", c.ownerName ?? "—"]];
  if (c.interviewDay) f.push(["Interview", `${formatDate(c.interviewDay)}${c.interviewTime ? ` · ${c.interviewTime}` : ""}`]);
  if (c.publishDate) f.push(["Publication", formatDate(c.publishDate)]);
  if (c.pipelineStatus === "a_demarcher") f.push(["Pourquoi", c.whyInteresting ?? "—"]);
  else if (!c.interviewDay) f.push(["Dernier contact", formatDate(c.lastContactAt)]);
  if (c.nextFollowupAt) f.push(["Relance", (c.nextFollowupAt <= today ? "⚠ " : "") + relativeDay(c.nextFollowupAt)]);
  return f.slice(0, 6);
}
