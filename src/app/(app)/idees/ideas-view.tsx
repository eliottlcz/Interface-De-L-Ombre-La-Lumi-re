"use client";
import { useState } from "react";
import { Plus, Pencil, Trash2, ListPlus } from "lucide-react";
import { Ago, Avatar, Badge, Button, Card, ConfirmButton, EmptyState, Field, Input, Modal, PageHeader, Select, Textarea, useAction, cx } from "@/components/ui";
import { deleteIdea, ideaToTask, saveIdea } from "@/actions/ideas";

type Idea = { id: string; title: string; description: string | null; category: string | null; authorId: string | null; authorName: string | null; createdAt: string };
const CATEGORIES = ["Format vidéo", "Sujet d'interview", "Invité à approcher", "Angle éditorial", "Collaboration", "Événement", "Communication", "Autre"];

export function IdeasView({ ideas, focus, meId, isAdmin, canTask, users }: { ideas: Idea[]; focus: string | null; meId: string; isAdmin: boolean; canTask: boolean; users: { id: string; label: string }[] }) {
  const [edit, setEdit] = useState<Idea | "new" | null>(null);
  const [toTask, setToTask] = useState<Idea | null>(null);
  const [by, setBy] = useState("");
  const { exec } = useAction();
  const list = ideas.filter((i) => !by || i.authorId === by);
  return (
    <div>
      <PageHeader eyebrow="Idées du jour" title="La boîte à idées de l'équipe"
        description="Les idées de l'équipe, saisies à la main par Eliott, Arthur et les futurs collaborateurs. Rien n'est généré automatiquement."
        actions={<Button variant="gold" onClick={() => setEdit("new")}><Plus className="size-4" />Ajouter une idée</Button>} />
      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <Select value={by} onChange={(e) => setBy(e.target.value)} className="h-9 w-auto text-sm" aria-label="Auteur"><option value="">Toute l&apos;équipe</option>{users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</Select>
        <span className="text-muted">{list.length} idée{list.length > 1 ? "s" : ""}</span>
      </div>
      {list.length === 0 ? <EmptyState title="Aucune idée pour l'instant">Ajoutez la première : elle sera immédiatement visible par toute l&apos;équipe.</EmptyState> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {list.map((i) => {
            const mine = i.authorId === meId || isAdmin;
            return (
              <article key={i.id} id={i.id} data-testid="idee" className={cx("card flex flex-col p-6", focus === i.id && "border-gold")}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {i.category && <Badge>{i.category}</Badge>}
                  <span className="ml-auto flex items-center gap-2 text-[11px] text-muted"><Avatar name={i.authorName} size={20} /><span>{i.authorName ?? "Auteur supprimé"}</span><span>·</span><Ago value={i.createdAt} /></span>
                </div>
                <h2 className="display text-xl leading-tight">{i.title}</h2>
                {i.description && <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-soft">{i.description}</p>}
                <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
                  {canTask && <Button size="sm" variant="gold" onClick={() => setToTask(i)}><ListPlus className="size-3.5" />Transformer en tâche</Button>}
                  {mine && <Button size="sm" onClick={() => setEdit(i)}><Pencil className="size-3.5" />Modifier</Button>}
                  {mine && <ConfirmButton size="sm" message={`Supprimer « ${i.title} » ?`} confirmLabel="Supprimer" label="Supprimer l'idée" onConfirm={() => exec(() => deleteIdea(i.id))}><Trash2 className="size-3.5" /></ConfirmButton>}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === "new" ? "Nouvelle idée" : "Modifier l'idée"}>
        {edit !== null && <IdeaForm init={edit === "new" ? null : edit} onDone={() => setEdit(null)} />}
      </Modal>
      <Modal open={toTask !== null} onClose={() => setToTask(null)} title="Transformer en tâche">
        {toTask && <TaskFromIdea idea={toTask} users={users} meId={meId} onDone={() => setToTask(null)} />}
      </Modal>
    </div>
  );
}

function IdeaForm({ init, onDone }: { init: Idea | null; onDone: () => void }) {
  const { pending, exec } = useAction();
  const [v, setV] = useState({ title: init?.title ?? "", description: init?.description ?? "", category: init?.category ?? "" });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); exec(() => saveIdea(init?.id ?? null, v), { onSuccess: onDone }); }}>
      <Field label="Idée" required><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={300} /></Field>
      <Field label="Catégorie"><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}><option value="">—</option>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
      <Field label="Détails"><Textarea rows={5} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onDone}>Annuler</Button><Button type="submit" variant="gold" loading={pending}>Enregistrer</Button></div>
    </form>
  );
}

function TaskFromIdea({ idea, users, meId, onDone }: { idea: Idea; users: { id: string; label: string }[]; meId: string; onDone: () => void }) {
  const { pending, exec } = useAction();
  const [who, setWho] = useState(meId); const [due, setDue] = useState("");
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); exec(() => ideaToTask(idea.id, who || null, due || null), { onSuccess: onDone }); }}>
      <p className="text-sm text-soft">« {idea.title} »</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Responsable"><Select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Tâche commune</option>{users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</Select></Field>
        <Field label="Échéance"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      </div>
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onDone}>Annuler</Button><Button type="submit" variant="gold" loading={pending}>Créer la tâche</Button></div>
    </form>
  );
}
