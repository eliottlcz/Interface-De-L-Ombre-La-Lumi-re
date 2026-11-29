"use server";
import { z } from "zod";
import { and, eq, gt, gte, isNull, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db";
import { createSession, destroySession, clientInfo, getCurrentUser } from "@/lib/auth/session";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { attemptLogin } from "@/lib/auth/login";
import { consumeToken, findToken } from "@/lib/auth/consume-token";
import { randomToken, sha256 } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { appUrl, mailLayout, sendMail } from "@/lib/mail";

export type FormState = { error?: string; message?: string; values?: Record<string, string> } | undefined;

/** Erreur de formulaire qui renvoie les champs non secrets saisis (React 19 vide le formulaire après une action). */
function fail(error: string, form: FormData, keys: string[] = []): FormState {
  return { error, values: Object.fromEntries(keys.map((k) => [k, String(form.get(k) ?? "")])) };
}

const MAX_FAILS_EMAIL = 5;
const MAX_FAILS_IP = 25;
const WINDOW_MIN = 15;

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await attemptLogin(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (!r.ok) return fail(r.error, form, ["email"]);
  const next = String(form.get("next") ?? "/");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logoutAction() {
  const u = await getCurrentUser();
  await destroySession();
  if (u) await audit({ userId: u.id, action: "auth.deconnexion", summary: `${u.name} s'est déconnecté(e)` });
  redirect("/connexion?fin=1");
}

/** Demande de réinitialisation : réponse identique que le compte existe ou non. */
export async function requestResetAction(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const generic = { message: "Si un compte correspond à cette adresse, un lien de réinitialisation vient d'être envoyé. Sans e-mail configuré, demandez le lien à un administrateur (Paramètres → Utilisateurs)." };
  if (!z.email().safeParse(email).success) return fail("Adresse e-mail invalide.", form, ["email"]);
  const [user] = await db.select().from(schema.users).where(sql`lower(${schema.users.email}) = ${email}`).limit(1);
  if (!user || !user.active) return generic;
  const { link } = await createResetToken(user.id, user.email, null);
  await sendMail(user.email, "Réinitialisation de votre mot de passe", mailLayout(
    "Réinitialiser votre mot de passe", "Ce lien est valable une heure. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.",
    { label: "Choisir un nouveau mot de passe", url: link }));
  await audit({ userId: user.id, action: "auth.demande_reinitialisation", summary: `Demande de réinitialisation pour ${user.email}`, sensitive: true });
  return generic;
}

export async function createResetToken(userId: string, email: string, createdBy: string | null) {
  const token = randomToken(32);
  // Invalide les anciens liens non utilisés
  await db.update(schema.authTokens).set({ usedAt: new Date() })
    .where(and(eq(schema.authTokens.userId, userId), eq(schema.authTokens.type, "reinitialisation"), isNull(schema.authTokens.usedAt)));
  await db.insert(schema.authTokens).values({
    type: "reinitialisation", email, userId, tokenHash: sha256(token), createdBy,
    expiresAt: new Date(Date.now() + 60 * 60_000),
  });
  return { link: appUrl(`/lien/${token}`) };
}

export async function describeToken(token: string) {
  const t = await findToken(token);
  return t ? { type: t.type, email: t.email, name: t.name } : null;
}

/** Utilisation d'un lien (action serveur conservée pour compatibilité) : la page utilise désormais le formulaire classique /api/lien. */
export async function consumeTokenAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await consumeToken(String(form.get("token") ?? ""), String(form.get("name") ?? ""), String(form.get("password") ?? ""), String(form.get("confirm") ?? ""));
  if (!r.ok) return fail(r.error, form, ["name"]);
  redirect("/");
}
