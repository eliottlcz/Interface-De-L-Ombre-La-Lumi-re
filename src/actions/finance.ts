"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/lib/db";
import { assertPermission } from "@/lib/auth/session";
import { run, userError } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { TX_CATEGORIES, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/labels";
import { euros } from "@/lib/dates";

const blank = (v: unknown) => (v === "" ? null : v);
const num = (v: unknown) => (v === "" || v === null || v === undefined ? null : typeof v === "string" ? Number(v.replace(/\s/g, "").replace(",", ".")) : v);
const TxInput = z.object({
  type: z.enum(["depense", "recette", "remboursement"]),
  date: z.preprocess(blank, z.iso.date({ message: "Date invalide" }).nullable().optional()),
  amount: z.preprocess(num, z.number({ message: "Montant invalide" }).positive("Le montant doit être positif").max(10_000_000).nullable().optional()),
  amountPending: z.boolean().default(false),
  category: z.string(),
  paidBy: z.preprocess(blank, z.enum(["eliott", "arthur", "commun"]).nullable().optional()),
  forWhom: z.enum(["commun", "eliott", "arthur"]).default("commun"),
  eliottSharePct: z.preprocess((v) => (v === "" || v === undefined ? 50 : Number(v)), z.number().int().min(0).max(100)),
  ownerId: z.preprocess(blank, z.uuid().nullable().optional()),
  description: z.string().trim().min(1, "La description est obligatoire").max(500),
  episodeId: z.preprocess(blank, z.uuid().nullable().optional()),
  status: z.enum(["regle", "a_regler"]).default("regle"),
  dueDate: z.preprocess(blank, z.iso.date().nullable().optional()),
});
export type TxInputT = z.input<typeof TxInput>;

export async function saveTransaction(id: string | null, input: TxInputT) {
  return run(async () => {
    const u = await assertPermission("finances.modifier");
    const v = TxInput.parse(input);
    const allowed: readonly string[] = v.type === "depense" ? EXPENSE_CATEGORIES : v.type === "recette" ? INCOME_CATEGORIES : ["remboursement"];
    if (!allowed.includes(v.category)) userError("Catégorie incompatible avec le type d'opération.");
    const pending = v.amountPending || v.amount === null || v.amount === undefined;
    if (pending && !v.amountPending) userError("Renseignez le montant, ou cochez « Montant en attente ».");
    if (!pending && !v.date) userError("La date est obligatoire dès que le montant est connu.");
    if (v.type === "remboursement") {
      if (!(v.paidBy === "eliott" || v.paidBy === "arthur") || !(v.forWhom === "eliott" || v.forWhom === "arthur") || v.paidBy === v.forWhom) userError("Un remboursement va d'un associé vers l'autre : choisissez qui rembourse et qui reçoit.");
    }
    if (v.type === "depense" && v.paidBy === "commun" && v.forWhom !== "commun") userError("La caisse commune ne peut financer qu'une dépense commune.");
    const { amount, ...rest } = v;
    const row = { ...rest, paidBy: v.type === "recette" ? null : v.paidBy ?? null, amountCents: pending ? null : Math.round(amount! * 100), amountPending: pending, ownerId: v.ownerId ?? u.id, date: v.date ?? null };
    let txId = id;
    if (id) await db.update(s.transactions).set({ ...row, updatedAt: new Date() }).where(eq(s.transactions.id, id));
    else { const [t] = await db.insert(s.transactions).values({ ...row, createdBy: u.id }).returning(); txId = t.id; }
    await audit({ userId: u.id, action: id ? "finance.modification" : "finance.creation", entityType: "transaction", entityId: txId, summary: `${v.type === "depense" ? "Dépense" : v.type === "recette" ? "Recette" : "Remboursement"} ${row.amountCents === null ? "(montant en attente)" : euros(row.amountCents)} — ${v.description} (${TX_CATEGORIES[v.category as keyof typeof TX_CATEGORIES] ?? v.category})` });
    return { ok: true as const, data: txId!, message: id ? "Opération enregistrée" : "Opération ajoutée" };
  });
}

export async function deleteTransaction(id: string) {
  return run(async () => {
    const u = await assertPermission("finances.modifier");
    const [t] = await db.delete(s.transactions).where(eq(s.transactions.id, id)).returning();
    if (t) await audit({ userId: u.id, action: "finance.suppression", entityType: "transaction", entityId: id, sensitive: true, summary: `Opération supprimée : ${t.description} (${t.amountCents === null ? "montant en attente" : euros(t.amountCents)})`, metadata: { date: t.date, type: t.type, amountCents: t.amountCents } });
    return { ok: true as const, message: "Opération supprimée" };
  });
}
