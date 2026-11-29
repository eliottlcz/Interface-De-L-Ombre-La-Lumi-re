import Link from "next/link";
import { cookies } from "next/headers";
import { describeToken } from "@/actions/auth";
import { LinkForm } from "./link-form";

export const metadata = { title: "Activer mon accès" };

export default async function TokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = await describeToken(token);
  if (!info) {
    return (
      <>
        <h1 className="display text-2xl">Lien expiré</h1>
        <p className="mt-3 text-sm text-muted">Ce lien est invalide, déjà utilisé ou expiré. Demandez-en un nouveau à un administrateur.</p>
        <Link href="/connexion" className="mt-6 inline-block text-sm text-gold">Retour à la connexion</Link>
      </>
    );
  }
  const invite = info.type === "invitation";
  let flash: { error?: string; name?: string } = {};
  try { const raw = (await cookies()).get("dlal_flash")?.value; if (raw) flash = JSON.parse(raw); } catch { /* ignoré */ }
  return (
    <>
      <h1 className="display text-2xl">{invite ? "Bienvenue" : "Nouveau mot de passe"}</h1>
      <p className="mt-2 mb-8 text-sm text-muted">{invite ? `Créez votre accès pour ${info.email}.` : `Compte : ${info.email}`}</p>
      <LinkForm token={token} invite={invite} defaultName={flash.name ?? info.name ?? ""} error={flash.error} />
    </>
  );
}
