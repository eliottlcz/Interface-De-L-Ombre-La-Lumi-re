"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Avatar, Button, Card, Checkbox, Input, Select, useAction } from "@/components/ui";
import { addProjectStep, setTaskStatus } from "@/actions/tasks";
import { formatDate } from "@/lib/dates";
import type { TaskView } from "@/components/tasks/task-card";

/** Projet commun : une tâche partagée dont chaque étape a un responsable, une échéance et se valide individuellement. */
export function ProjectCard({ p, steps, users, canEdit, onOpen }: { p: TaskView; steps: TaskView[]; users: { id: string; label: string }[]; canEdit: boolean; onOpen: (id: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState(""); const [who, setWho] = useState(""); const [due, setDue] = useState("");
  const { pending, exec } = useAction();
  const done = steps.filter((s) => s.status === "termine").length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : p.status === "termine" ? 100 : 0;
  return (
    <Card className="p-4" aria-label={`Projet commun : ${p.title}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5"><Checkbox checked={p.status === "termine"} disabled={!canEdit || steps.length > 0} onChange={(v) => exec(() => setTaskStatus(p.id, v ? "termine" : "a_faire"))} ariaLabel={`Terminer le projet ${p.title}`} /></span>
        <button onClick={() => onOpen(p.id)} className="min-w-0 flex-1 text-left">
          <div className="font-semibold leading-snug">{p.title}</div>
          <div className="mt-0.5 text-xs text-muted">Projet commun · Eliott &amp; Arthur{p.dueDate ? ` · échéance ${formatDate(p.dueDate)}` : ""}</div>
        </button>
        <span className="shrink-0 text-xs text-soft">{steps.length ? `${done}/${steps.length} étapes` : "Aucune étape"}</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-panel-2"><div className="h-full rounded-full bg-gold" style={{ width: `${pct}%` }} /></div>
      {steps.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1">
          {steps.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-lg border border-line bg-night px-3 py-2">
              <Checkbox checked={s.status === "termine"} disabled={!canEdit} onChange={(v) => exec(() => setTaskStatus(s.id, v ? "termine" : "a_faire"), { success: v ? "Étape validée ✓" : "Étape rouverte" })} ariaLabel={`Valider l'étape ${s.title}`} />
              <button onClick={() => onOpen(s.id)} className={`min-w-0 flex-1 truncate text-left text-sm ${s.status === "termine" ? "text-muted line-through" : ""}`}>{s.title}</button>
              {s.dueDate && <span className="text-xs text-muted">{formatDate(s.dueDate, { day: "numeric", month: "short" })}</span>}
              <span className="flex items-center gap-1 text-xs text-soft"><Avatar name={s.assigneeName} size={18} />{s.assigneeName?.split(" ")[0] ?? "Les deux"}</span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (adding ? (
        <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_150px_150px_auto]" onSubmit={(e) => { e.preventDefault(); exec(() => addProjectStep(p.id, { title, assigneeId: who || undefined, dueDate: due || undefined }), { onSuccess: () => { setTitle(""); setWho(""); setDue(""); setAdding(false); } }); }}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Étape à réaliser" aria-label="Titre de l'étape" required />
          <Select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Responsable de l'étape"><option value="">Les deux</option>{users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</Select>
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Échéance de l'étape" />
          <span className="flex gap-2"><Button type="submit" variant="gold" loading={pending}>Ajouter</Button><Button type="button" variant="ghost" onClick={() => setAdding(false)}>Annuler</Button></span>
        </form>
      ) : <Button size="sm" variant="ghost" className="mt-3" onClick={() => setAdding(true)}><Plus className="size-4" />Ajouter une étape</Button>)}
    </Card>
  );
}
