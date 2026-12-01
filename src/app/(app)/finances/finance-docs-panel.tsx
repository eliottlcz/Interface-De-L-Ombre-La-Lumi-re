"use client";
import { useState } from "react";
import { FileWarning, Plus, CheckCircle2, Trash2 } from "lucide-react";
import { Ago, Badge, Button, Card, ConfirmButton, Field, Input, Modal, Select, Textarea, useAction, cx } from "@/components/ui";
import { Attachments } from "@/components/attachments";
import { deleteFinanceDoc, saveFinanceDoc, setFinanceDocStatus } from "@/actions/finance-docs";
import type { AttachmentView } from "@/lib/queries";
import { formatDate } from "@/lib/dates";

export type FinanceDocRow = {
  id: string; title: string; kind: string; status: "a_recevoir" | "a_integrer" | "integree"; ownerId: string | null; ownerName: string | null; dueDate: string | null; note: string | null;
  createdAt: string; addedAt: string | null; addedByName: string | null; files: AttachmentView[];
};
const STATUS = { a_recevoir: "À recevoir", a_integrer: "À intégrer", integree: "Intégrée" } as const;
const KIND = { facture: "Facture", devis: "Devis", justificatif: "Justificatif", autre: "Autre document" } as const;

/** Documents financiers attendus : facture à recevoir, à joindre, intégrée. Les fichiers restent ici et sont consultables depuis Ressources (sans doublon). */
export function FinanceDocsPanel({ docs, users, canEdit, openId }: { docs: FinanceDocRow[]; users: { id: string; label: string }[]; canEdit: boolean; openId: string | null }) {
  const [edit, setEdit] = useState<FinanceDocRow | "new" | null>(null);
  const { exec } = useAction();
  const pending = docs.filter((d) => d.status !== "integree").length;
  return (
    <section className="mb-8" aria-labelledby="docs-fin" data-testid="docs-financiers">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 id="docs-fin" className="display text-lg">Documents à intégrer</h2>
        {pending > 0 && <Badge tone="gold">{pending} en attente</Badge>}
        {canEdit && <Button size="sm" className="ml-auto" onClick={() => setEdit("new")}><Plus className="size-4" />Demander un document</Button>}
      </div>
      {docs.length === 0 ? <p className="text-sm text-muted">Aucun document attendu.</p> : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {docs.map((d) => (
            <Card key={d.id} id={d.id} className={cx("p-4", openId === d.id && "border-gold", d.status !== "integree" && "border-gold/40")}>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge tone={d.status === "integree" ? "ok" : "gold"}>{d.status === "integree" ? <CheckCircle2 className="size-3" /> : <FileWarning className="size-3" />}{STATUS[d.status]}</Badge>
                <Badge tone="muted">{KIND[d.kind as keyof typeof KIND] ?? d.kind}</Badge>
                {d.ownerName && <span className="text-xs text-muted">Pour {d.ownerName}</span>}
                {d.dueDate && <span className="ml-auto text-xs text-muted">Avant le {formatDate(d.dueDate)}</span>}
              </div>
              <h3 className="font-semibold">{d.title}</h3>
              {d.note && <p className="mt-1 whitespace-pre-line text-sm text-soft">{d.note}</p>}
              <p className="mt-1 text-[11px] text-muted">Demandé <Ago value={d.createdAt} />{d.addedAt && <> · document ajouté par {d.addedByName ?? "—"} <Ago value={d.addedAt} /></>}</p>
              <div className="mt-3"><Attachments entityType="finance_doc" entityId={d.id} items={d.files} canEdit={canEdit} addLabel="Joindre la facture" accept="image/*,application/pdf,.pdf" emptyLabel="Aucun fichier joint : le rappel reste actif tant qu'aucun document n'est ajouté." /></div>
              {canEdit && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                  {d.status !== "a_integrer" && d.status !== "integree" && <Button size="sm" variant="ghost" onClick={() => exec(() => setFinanceDocStatus(d.id, "a_integrer"))}>Marquer « à intégrer »</Button>}
                  {d.status !== "integree" && d.files.length > 0 && <Button size="sm" variant="ghost" onClick={() => exec(() => setFinanceDocStatus(d.id, "integree"))}>Marquer « intégrée »</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setEdit(d)}>Modifier</Button>
                  {d.files.length === 0 && <ConfirmButton size="sm" message={`Supprimer la demande « ${d.title} » ?`} onConfirm={() => exec(() => deleteFinanceDoc(d.id))}><Trash2 className="size-4" /></ConfirmButton>}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === "new" ? "Demander un document" : "Modifier la demande"}>
        {edit !== null && <DocForm init={edit === "new" ? null : edit} users={users} onDone={() => setEdit(null)} />}
      </Modal>
    </section>
  );
}

function DocForm({ init, users, onDone }: { init: FinanceDocRow | null; users: { id: string; label: string }[]; onDone: () => void }) {
  const { pending, exec } = useAction();
  const [v, setV] = useState({ title: init?.title ?? "", kind: init?.kind ?? "facture", ownerId: init?.ownerId ?? "", dueDate: init?.dueDate ?? "", note: init?.note ?? "" });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); exec(() => saveFinanceDoc(init?.id ?? null, v as Parameters<typeof saveFinanceDoc>[1]), { onSuccess: onDone }); }}>
      <Field label="Document" required><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type"><Select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Responsable (rappel)"><Select value={v.ownerId} onChange={(e) => setV({ ...v, ownerId: e.target.value })}><option value="">Non attribué</option>{users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</Select></Field>
      </div>
      <Field label="À obtenir avant le"><Input type="date" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
      <Field label="Note"><Textarea rows={3} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onDone}>Annuler</Button><Button type="submit" variant="gold" loading={pending}>Enregistrer</Button></div>
    </form>
  );
}
