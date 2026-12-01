"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/lib/db";
import { assertPermission } from "@/lib/auth/session";
import { run, userError } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";

const blank = (v: unknown) => (v === "" ? null : v);
const Input = z.object({
  title: z.string().trim().min(1, "Le titre est obligatoire").max(300),
  kind: z.enum(["facture", "devis", "justificatif", "autre"]).default("facture"),
  ownerId: z.preprocess(blank, z.uuid().nullable().optional()),
  dueDate: z.preprocess(blank, z.iso.date().nullable().optional()),
  note: z.preprocess(blank, z.string().max(3000).nullable().optional()),
});
export type FinanceDocInput = z.input<typeof Input>;

/** Crée une demande de document financier à recevoir et à intégrer (le rappel reste actif tant qu'aucun document n'est ajouté). */
export async function saveFinanceDoc(id: string | null, input: FinanceDocInput) {
  return run(async () => {
    const u = await assertPermission("finances.modifier");
    const v = Input.parse(input);
    if (id) {
      await db.update(s.financeDocuments).set({ title: v.title, kind: v.kind, ownerId: v.ownerId ?? null, dueDate: v.dueDate ?? null, note: v.note ?? null, updatedAt: new Date() }).where(eq(s.financeDocuments.id, id));
    } else {
      const [d] = await db.insert(s.financeDocuments).values({ title: v.title, kind: v.kind, ownerId: v.ownerId ?? null, dueDate: v.dueDate ?? null, note: v.note ?? null, createdBy: u.id }).returning({ id: s.financeDocuments.id });
      id = d.id;
      if (v.ownerId && v.ownerId !== u.id) await notify({ userIds: [v.ownerId], type: "tache_attribuee", title: `${u.name} vous demande d'intégrer un document`, body: v.title, link: `/finances?doc=${id}`, actorId: u.id });
    }
    await audit({ userId: u.id, action: "finance_doc.enregistrement", entityType: "finance_doc", entityId: id, summary: `Document financier : ${v.title}` });
    return { ok: true as const, message: "Document financier enregistré" };
  });
}

export async function setFinanceDocStatus(id: string, status: "a_recevoir" | "a_integrer" | "integree") {
  return run(async () => {
    const u = await assertPermission("finances.modifier");
    const st = z.enum(["a_recevoir", "a_integrer", "integree"]).parse(status);
    const [d] = await db.update(s.financeDocuments).set({ status: st, ...(st === "integree" ? { addedBy: u.id, addedAt: new Date() } : {}), updatedAt: new Date() }).where(eq(s.financeDocuments.id, id)).returning();
    if (!d) userError("Document introuvable");
    await audit({ userId: u.id, action: "finance_doc.statut", entityType: "finance_doc", entityId: id, summary: `« ${d.title} » → ${st}` });
    return { ok: true as const, message: "Statut enregistré" };
  });
}

export async function deleteFinanceDoc(id: string) {
  return run(async () => {
    const u = await assertPermission("finances.modifier");
    const files = await db.select({ id: s.attachments.id }).from(s.attachments).where(eq(s.attachments.entityId, id));
    if (files.length) userError("Ce document contient des fichiers : supprimez-les d'abord (rien n'est détruit automatiquement).");
    const [d] = await db.delete(s.financeDocuments).where(eq(s.financeDocuments.id, id)).returning();
    if (!d) userError("Document introuvable");
    await audit({ userId: u.id, action: "finance_doc.suppression", entityType: "finance_doc", entityId: id, summary: `Document financier supprimé : ${d.title}`, sensitive: true });
    return { ok: true as const, message: "Demande supprimée" };
  });
}
