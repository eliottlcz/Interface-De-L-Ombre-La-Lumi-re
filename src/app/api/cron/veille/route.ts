import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { runVeilleBatch } from "@/lib/veille";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Veille quotidienne (Vercel Cron) — protégée par CRON_SECRET, indépendante de toute connexion au QG :
 * archivage des événements passés, recherches Paris/Europe, détection des annulations, vérification des liens.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  try {
    const r = await runVeilleBatch({ trigger: "cron", deadlineMs: 280_000 });
    await audit({ action: "cron.veille", summary: r.message, metadata: { status: r.status, jobs: r.jobs, erreurs: r.errors } });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message.slice(0, 300) }, { status: 500 });
  }
}
