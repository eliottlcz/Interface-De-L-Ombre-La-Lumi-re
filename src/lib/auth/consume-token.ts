import "server-only";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createSession, clientInfo } from "@/lib/auth/session";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { sha256 } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { claimPendingForUser } from "@/lib/pending";

export async function findToken(token: string) {
  const [t] = await db.select().from(schema.authTokens)
    .where(and(eq(schema.authTokens.tokenHash, sha256(token)), isNull(schema.authTokens.usedAt), gt(schema.authTokens.expiresAt, new Date()))).limit(1);
  return t ?? null;
}

export type ConsumeResult = { ok: true } | { ok: false; error: string };

/** Utilisation d'un lien à usage unique : création du compte (invitation) ou nouveau mot de passe (réinitialisation), puis ouverture de session. */
export async function consumeToken(token: string, nameRaw: string, password: string, confirm: string): Promise<ConsumeResult> {
  const t = await findToken(token);
  if (!t) return { ok: false, error: "Ce lien est invalide ou a expiré. Demandez-en un nouveau." };
  const problem = passwordProblem(password);
  if (problem) return { ok: false, error: problem };
  if (password !== confirm) return { ok: false, error: "Les deux mots de passe ne correspondent pas." };
  const passwordHash = await hashPassword(password);

  let userId: string;
  if (t.type === "invitation") {
    const name = nameRaw.trim() || t.name || t.email;
    const existing = await db.select().from(schema.users).where(sql`lower(${schema.users.email}) = ${t.email.toLowerCase()}`).limit(1);
    if (existing[0]) return { ok: false, error: "Un compte existe déjà pour cette adresse." };
    const [u] = await db.insert(schema.users).values({ email: t.email.toLowerCase(), name, role: t.role ?? "collaborateur", passwordHash }).returning();
    userId = u.id;
    await audit({ userId, action: "utilisateur.invitation_acceptee", entityType: "user", entityId: userId, summary: `${name} a rejoint l'équipe (${t.role})`, sensitive: true });
    await claimPendingForUser(userId, t.email); // tâches, rendez-vous et contenus préparés pour cette personne
  } else {
    userId = t.userId!;
    await db.update(schema.users).set({ passwordHash, updatedAt: new Date() }).where(eq(schema.users.id, userId));
    // Déconnecte toutes les sessions existantes après changement de mot de passe
    await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
    await audit({ userId, action: "auth.mot_de_passe_reinitialise", entityType: "user", entityId: userId, summary: "Mot de passe réinitialisé", sensitive: true });
  }
  await db.update(schema.authTokens).set({ usedAt: new Date() }).where(eq(schema.authTokens.id, t.id));
  const { ip, userAgent } = await clientInfo();
  await db.insert(schema.loginEvents).values({ email: t.email.toLowerCase(), userId, success: true, ip, userAgent, reason: t.type === "invitation" ? "premiere_connexion_invitation" : "apres_reinitialisation" });
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, userId));
  await createSession(userId);
  return { ok: true };
}
