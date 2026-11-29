"use client";
import { useEffect, useState } from "react";

/** Formulaire HTML classique (aucune dépendance à JavaScript pour l'envoi). */
export function LinkForm({ token, invite, defaultName, error }: { token: string; invite: boolean; defaultName: string; error?: string }) {
  const [pending, setPending] = useState(false);
  useEffect(() => { const reset = () => setPending(false); window.addEventListener("pageshow", reset); return () => window.removeEventListener("pageshow", reset); }, []);
  const input = "h-12 rounded-lg border border-line bg-night px-4 text-cream focus:border-gold focus:outline-none";
  return (
    <form method="post" action="/api/lien" onSubmit={() => setPending(true)} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      {invite && <label className="flex flex-col gap-1.5"><span className="text-xs font-medium text-soft">Prénom et nom</span><input name="name" required defaultValue={defaultName} className={input} /></label>}
      <label className="flex flex-col gap-1.5"><span className="text-xs font-medium text-soft">Mot de passe (10 caractères min., lettres et chiffres)</span><input name="password" type="password" autoComplete="new-password" required minLength={10} className={input} /></label>
      <label className="flex flex-col gap-1.5"><span className="text-xs font-medium text-soft">Confirmer le mot de passe</span><input name="confirm" type="password" autoComplete="new-password" required className={input} /></label>
      {error && <p role="alert" className="rounded-lg border border-alert/40 bg-alert/10 px-3 py-2 text-sm text-[#f3c3b7]">{error}</p>}
      <button disabled={pending} aria-busy={pending} className="btn-light mt-2 h-12 rounded-full bg-gold font-semibold text-black transition hover:bg-[#e8d27a] disabled:opacity-80">{pending ? "On allume les projecteurs…" : invite ? "Créer mon compte" : "Enregistrer"}</button>
    </form>
  );
}
