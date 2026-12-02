"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/lib/db";
import { assertPermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { run, userError } from "@/lib/actions";
import { audit } from "@/lib/audit";

const blank = (v: unknown) => (v === "" ? null : v);
const ResInput = z.object({
  section: z.enum(["identite", "documents", "communication", "production", "idees", "miniatures", "financier"]),
  category: z.preprocess(blank, z.string().max(80).nullable().optional()),
  title: z.string().trim().min(1, "Le titre est obligatoire").max(300),
  description: z.preprocess(blank, z.string().max(5000).nullable().optional()),
  body: z.preprocess(blank, z.string().max(50000).nullable().optional()),
  url: z.preprocess(blank, z.url({ message: "Lien invalide" }).nullable().optional()),
  restricted: z.boolean().default(false),
  links: z.array(z.object({ label: z.string().max(200).default(""), url: z.url({ message: "Lien invalide" }) })).max(20).default([]),
});
export type ResInputT = z.input<typeof ResInput>;

export async function saveResource(id: string | null, input: ResInputT) {
  return run(async () => {
    const u = await assertPermission("ressources.modifier");
    const v = ResInput.parse(input);
    if (v.restricted && !can(u, "ressources.restreintes")) userError("Vous ne pouvez pas créer de ressource restreinte.");
    let rid = id;
    if (id) {
      const [before] = await db.select().from(s.resources).where(eq(s.resources.id, id));
      if (before?.restricted && !can(u, "ressources.restreintes")) userError("Ressource restreinte.");
      await db.update(s.resources).set({ ...v, updatedAt: new Date() }).where(eq(s.resources.id, id));
    } else { const [r] = await db.insert(s.resources).values({ ...v, createdBy: u.id }).returning(); rid = r.id; }
    await audit({ userId: u.id, action: id ? "ressource.modification" : "ressource.ajout", entityType: "resource", entityId: rid, summary: `Ressource « ${v.title} »` });
    return { ok: true as const, data: rid!, message: "Ressource enregistrée" };
  });
}
export async function deleteResource(id: string) {
  return run(async () => {
    const u = await assertPermission("ressources.modifier");
    const [r] = await db.select().from(s.resources).where(eq(s.resources.id, id));
    if (r?.restricted && !can(u, "ressources.restreintes")) userError("Ressource restreinte.");
    await db.delete(s.resources).where(eq(s.resources.id, id));
    if (r) await audit({ userId: u.id, action: "ressource.suppression", entityType: "resource", entityId: id, summary: `Ressource « ${r.title} » supprimée` });
    return { ok: true as const, message: "Ressource supprimée" };
  });
}

/** Import de photos (photothèque, Fichiers…) : une ressource « Miniature » par image, avec le fichier stocké et téléchargeable. */
export async function importMiniatures(form: FormData) {
  return run(async () => {
    const u = await assertPermission("ressources.modifier");
    const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) userError("Aucune photo sélectionnée");
    for (const f of files) {
      if (!/^image\//.test(f.type)) userError(`« ${f.name} » n'est pas une image.`);
      if (f.size > 15 * 1024 * 1024) userError(`« ${f.name} » dépasse 15 Mo.`);
    }
    for (const f of files) {
      const title = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 300) || "Miniature";
      const [r] = await db.insert(s.resources).values({ section: "miniatures", category: "Miniature en cours", title, createdBy: u.id }).returning({ id: s.resources.id });
      await db.insert(s.attachments).values({ entityType: "resource", entityId: r.id, filename: f.name.slice(0, 300), mimeType: f.type, size: f.size, data: Buffer.from(await f.arrayBuffer()), uploadedBy: u.id });
    }
    await audit({ userId: u.id, action: "ressource.import_photos", summary: `${files.length} photo(s) importée(s) dans Miniatures YouTube` });
    return { ok: true as const, message: files.length > 1 ? `${files.length} photos ajoutées aux miniatures` : "Photo ajoutée aux miniatures" };
  });
}
