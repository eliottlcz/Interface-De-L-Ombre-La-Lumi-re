import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { categoryOfPipeline } from "@/lib/pipeline";
import { pipelineIndex, type PipelineStatus } from "@/lib/labels";
import { DEMARCHAGE_2026_12_01, type DemarchageRow } from "@/lib/data/demarchage-2026-12-01";

export const DEMARCHAGE_KEY = "demarchage-2026-12-01";

/** Correspondance des statuts du suivi vers les états d'avancement de l'application (la plus proche). */
const STATUS: Record<DemarchageRow["statut"], PipelineStatus> = {
  a_contacter: "a_demarcher", contacte: "contact_envoye", relance: "relance_a_effectuer",
  reponse_positive: "reponse_positive", refus: "en_attente_reponse", pas_de_reponse: "en_attente_reponse",
};

const fr = (iso: string) => iso.split("-").reverse().join("/");
const cut = (v: string | null | undefined, n: number) => (v ? v.slice(0, n) : null);

/** Sépare « Prénom Nom » ; sans nom, la structure sert de nom d'affichage et la fonction le distingue. */
export function contactNames(r: DemarchageRow): { first: string; last: string } {
  if (!r.nom) return { first: cut(r.structure, 120)!, last: cut(r.fonction, 120)! };
  const parts = r.nom.trim().split(/\s+/);
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

export function contactNotes(r: DemarchageRow): string {
  return [
    `${r.categorie} · ${r.ville}, ${r.pays}`,
    r.remarque ? `Remarque : ${r.remarque}` : null,
    r.statut === "contacte" && r.date_envoi ? `Mail envoyé le ${fr(r.date_envoi)} depuis delombrelumiere@gmail.com (signé Eliott Le Clézio avec Arthur Pomarede, média kit en pièce jointe).` : "Aucun mail envoyé.",
    `Objet : ${r.objet_du_mail}`,
    r.date_relance ? `Relance prévue le ${fr(r.date_relance)}.` : null,
  ].filter(Boolean).join("\n");
}

/** Importe le suivi de démarchage. Idempotent : l'adresse e-mail est la clé ; un contact déjà présent est mis à jour sans doublon ni recul de son état. */
export async function importDemarchage(ownerId: string, rows: DemarchageRow[] = DEMARCHAGE_2026_12_01) {
  let created = 0, updated = 0, sent = 0, toContact = 0;
  for (const r of rows) {
    const status = STATUS[r.statut];
    const email = r.email.trim().toLowerCase();
    const { first, last } = contactNames(r);
    const sentAt = r.date_envoi ? new Date(`${r.date_envoi}T06:00:00Z`) : null; // matinée du jour d'envoi (heure exacte non communiquée)
    const [ex] = await db.select().from(s.contacts).where(sql`lower(${s.contacts.email}) = ${email}`);
    let contactId: string;
    if (!ex) {
      const [c] = await db.insert(s.contacts).values({
        firstName: first, lastName: last, profession: cut(r.fonction, 200), company: cut(r.structure, 200), email,
        pipelineStatus: status, category: categoryOfPipeline(status), ownerId, createdBy: ownerId, notes: contactNotes(r),
        lastContactAt: sentAt, lastEmailSubject: r.statut === "a_contacter" ? null : cut(r.objet_du_mail, 300), nextFollowupAt: r.date_relance,
      }).returning({ id: s.contacts.id });
      contactId = c.id; created++;
    } else {
      contactId = ex.id; updated++;
      const advance = pipelineIndex(status) > pipelineIndex(ex.pipelineStatus as PipelineStatus); // jamais de recul d'état
      await db.update(s.contacts).set({
        company: ex.company ?? cut(r.structure, 200), profession: ex.profession ?? cut(r.fonction, 200),
        ...(advance ? { pipelineStatus: status, category: categoryOfPipeline(status) } : {}),
        lastContactAt: ex.lastContactAt ?? sentAt, lastEmailSubject: ex.lastEmailSubject ?? (r.statut === "a_contacter" ? null : cut(r.objet_du_mail, 300)),
        nextFollowupAt: ex.nextFollowupAt ?? r.date_relance, notes: ex.notes ? (ex.notes.includes("Objet :") ? ex.notes : `${ex.notes}\n${contactNotes(r)}`) : contactNotes(r), updatedAt: new Date(),
      }).where(eq(s.contacts.id, contactId));
    }
    if (r.statut === "contacte") {
      sent++;
      const [had] = await db.select({ id: s.contactInteractions.id }).from(s.contactInteractions).where(and(eq(s.contactInteractions.contactId, contactId), eq(s.contactInteractions.type, "mail_envoye"))).limit(1);
      if (!had) await db.insert(s.contactInteractions).values({ contactId, userId: ownerId, type: "mail_envoye", subject: cut(r.objet_du_mail, 300), body: `Envoyé à ${email} le ${fr(r.date_envoi!)}. Média kit joint.`, occurredAt: sentAt! });
    } else if (r.statut === "a_contacter") toContact++;
  }
  return { total: rows.length, created, updated, sent, toContact, relances: rows.filter((r) => r.statut === "contacte" && r.date_relance).length };
}
