import { z } from "zod";

/** Logique pure de la veille : aucune dépendance serveur, entièrement testée. */

export const WATCH_CATEGORIES = {
  cinema: "Cinéma & audiovisuel", musique: "Musique", spectacle: "Spectacle vivant & danse", culture: "Culture & création",
  economie: "Économie de la création", media: "Médias & innovation", festival: "Festival", autre: "Autre",
} as const;
export type WatchCategory = keyof typeof WATCH_CATEGORIES;

export const PRIORITY_LABEL = { 1: "À ne pas manquer", 2: "Très intéressant", 3: "À surveiller", 4: "Opportunité secondaire" } as const;
export const WORKFLOW_LABEL = { a_contacter: "À contacter", a_organiser: "À organiser", participation: "Nous allons y assister", participe: "Participé" } as const;
export const OPPORTUNITY_LABEL = { interview: "Interview", networking: "Networking", partenariat: "Partenariat", contenu: "Contenu", decouverte: "Découverte" } as const;
export const ATTENDEES_LABEL = { eliott: "Eliott", arthur: "Arthur", both: "Eliott & Arthur" } as const;

/* ───────── Recherches planifiées ───────── */
export type WatchJob = { key: string; scope: "paris" | "europe"; label: string; focus: string; horizonDays: number };

const PARIS = "Paris et Île-de-France (y compris les lieux indépendants et les événements émergents)";
export const WATCH_JOBS: WatchJob[] = [
  { key: "paris-cinema", scope: "paris", label: "Paris · Cinéma & audiovisuel", horizonDays: 60,
    focus: `${PARIS}. Cinéma et audiovisuel : avant-premières, festivals de cinéma, projections-rencontres avec des réalisateurs, sorties et lancements de films, rencontres professionnelles de l'audiovisuel, conférences et masterclass, événements de sociétés de production et de distributeurs, rencontres autour de la création audiovisuelle.` },
  { key: "paris-musique", scope: "paris", label: "Paris · Musique & spectacle vivant", horizonDays: 60,
    focus: `${PARIS}. Musique et spectacle vivant : concerts et showcases, festivals, répétitions ouvertes et événements professionnels, rencontres avec des artistes, événements de salles de spectacle, danse, théâtre, performances, musiques électroniques, cultures urbaines, scènes indépendantes.` },
  { key: "paris-culture", scope: "paris", label: "Paris · Culture & création", horizonDays: 60,
    focus: `${PARIS}. Culture et création : expositions et vernissages, événements artistiques, rencontres avec des créateurs, conférences et débats, photographie, mode, design, art contemporain, grandes institutions culturelles.` },
  { key: "paris-pro", scope: "paris", label: "Paris · Économie de la création & rencontres pro", horizonDays: 60,
    focus: `${PARIS}. Économie de la création : conférences sur les industries culturelles et créatives, événements French Touch, salons professionnels, rencontres entre producteurs, artistes, entrepreneurs et créateurs, médias, influence, nouvelles technologies, événements où l'on peut rencontrer des personnalités intéressantes à interviewer.` },
  { key: "paris-emergent", scope: "paris", label: "Paris · Lieux indépendants & émergents", horizonDays: 45,
    focus: `${PARIS}. Découverte : lieux indépendants, collectifs, tiers-lieux, festivals émergents, scènes alternatives et événements atypiques qui correspondent à l'identité du média (mettre en lumière des parcours et des métiers de la création).` },
  { key: "europe-londres-berlin", scope: "europe", label: "Europe · Londres & Berlin", horizonDays: 240, focus: "Londres et Berlin : grands festivals de cinéma et de musique, salons audiovisuels, événements de création et d'innovation, rencontres professionnelles des industries culturelles, conférences internationales, événements artistiques majeurs, danse et spectacle vivant." },
  { key: "europe-bruxelles-amsterdam", scope: "europe", label: "Europe · Bruxelles & Amsterdam", horizonDays: 240, focus: "Bruxelles et Amsterdam : festivals de cinéma et de musique, salons audiovisuels, événements de création et d'innovation, rencontres des industries culturelles, conférences internationales, grands rendez-vous artistiques, danse et spectacle vivant." },
  { key: "europe-barcelone-madrid", scope: "europe", label: "Europe · Barcelone & Madrid", horizonDays: 240, focus: "Barcelone et Madrid : festivals de cinéma et de musique, salons audiovisuels, événements de création et d'innovation, rencontres des industries culturelles, conférences internationales, grands rendez-vous artistiques, danse et spectacle vivant." },
  { key: "europe-milan-rome", scope: "europe", label: "Europe · Milan & Rome", horizonDays: 240, focus: "Milan et Rome : festivals de cinéma et de musique, salons, événements de création, design et mode, rencontres des industries culturelles, conférences internationales, grands rendez-vous artistiques, danse et spectacle vivant." },
  { key: "europe-cannes-geneve", scope: "europe", label: "Europe · Cannes & Genève", horizonDays: 240, focus: "Cannes et Genève : festival de Cannes et autres festivals et marchés du film, salons audiovisuels, événements de création et d'innovation, conférences internationales, rencontres professionnelles des industries culturelles." },
  { key: "europe-lisbonne-copenhague", scope: "europe", label: "Europe · Lisbonne & Copenhague", horizonDays: 240, focus: "Lisbonne et Copenhague : festivals de cinéma et de musique, salons audiovisuels, événements de création et d'innovation (dont conférences technologiques et créatives), rencontres des industries culturelles, grands rendez-vous artistiques, danse et spectacle vivant." },
  { key: "europe-autres", scope: "europe", label: "Europe · Autres villes d'intérêt", horizonDays: 240, focus: "Autres villes européennes (hors Paris, Londres, Berlin, Bruxelles, Amsterdam, Barcelone, Madrid, Milan, Rome, Cannes, Genève, Lisbonne, Copenhague) : uniquement les événements d'importance majeure pour un média d'interviews sur les métiers de la création (grands festivals, marchés du film, salons audiovisuels, conférences internationales) ; ignorer tout événement secondaire." },
];

/* ───────── Normalisation, doublons ───────── */
const STOP = new Set(["le", "la", "les", "de", "des", "du", "d", "l", "et", "en", "a", "au", "aux", "the", "of", "and", "for", "un", "une", "festival", "edition", "international", "internationale"]);
export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
export function titleTokens(title: string): string[] {
  return normalizeText(title).split(" ").filter((t) => t && !STOP.has(t) && !/^(19|20)\d\d$/.test(t));
}
export function dedupeKey(title: string, startsOn: string, city?: string | null): string {
  return `${titleTokens(title).join("-")}|${startsOn}|${normalizeText(city ?? "").replace(/ /g, "-")}`.slice(0, 400);
}
/** Deux fiches décrivent le même événement : titres très proches et dates voisines (±2 jours) dans la même ville (ou ville inconnue). */
export function sameEvent(a: { title: string; startsOn: string; city?: string | null }, b: { title: string; startsOn: string; city?: string | null }): boolean {
  const days = Math.abs((Date.parse(a.startsOn) - Date.parse(b.startsOn)) / 864e5);
  if (days > 2) return false;
  const ca = normalizeText(a.city ?? ""), cb = normalizeText(b.city ?? "");
  if (ca && cb && ca !== cb) return false;
  const ta = new Set(titleTokens(a.title)), tb = new Set(titleTokens(b.title));
  if (!ta.size || !tb.size) return normalizeText(a.title) === normalizeText(b.title);
  const inter = [...ta].filter((t) => tb.has(t)).length;
  const jaccard = inter / (ta.size + tb.size - inter);
  const contained = inter / Math.min(ta.size, tb.size);
  return jaccard >= 0.6 || (contained === 1 && inter >= 2);
}

/* ───────── Validation de la réponse de l'IA ───────── */
const nz = <T extends z.ZodTypeAny>(t: T) => t.nullish().transform((v) => v ?? null);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const score = z.number().min(0).max(5);
export const AiEventSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: nz(z.string().max(3000)),
  category: z.enum(Object.keys(WATCH_CATEGORIES) as [WatchCategory, ...WatchCategory[]]).catch("autre"),
  starts_on: isoDate,
  starts_time: nz(z.string().regex(/^\d{2}:\d{2}$/)).catch(null),
  ends_on: nz(isoDate).catch(null),
  venue: nz(z.string().max(300)),
  city: nz(z.string().max(120)),
  country: nz(z.string().max(80)),
  price_text: nz(z.string().max(200)),
  is_free: nz(z.boolean()),
  access_conditions: nz(z.string().max(1500)),
  registration_required: nz(z.boolean()),
  registration_deadline: nz(isoDate).catch(null),
  website_url: nz(z.string().url()).catch(null),
  ticket_url: nz(z.string().url()).catch(null),
  sources: z.array(z.object({ title: z.string().max(300).catch(""), url: z.string().url() })).max(8).default([]),
  people: z.array(z.object({ name: z.string().trim().min(2).max(160), role: nz(z.string().max(200)), status: z.enum(["confirme", "probable", "non_confirme"]).catch("non_confirme"), source_url: nz(z.string().url()).catch(null) })).max(15).default([]),
  editorial_interest: nz(z.string().max(1500)),
  interview_opportunities: nz(z.string().max(1500)),
  networking_potential: nz(z.string().max(1500)),
  partnership_potential: nz(z.string().max(1500)),
  scores: z.object({ editorial: score, interview: score, network: score, partnership: score, importance: score, cost: score, access: score, timing: score }).partial().default({}),
  priority: z.number().int().min(1).max(4).catch(4),
  priority_reason: nz(z.string().max(1500)),
  recommendation: nz(z.string().max(1500)),
  opportunity_types: z.array(z.enum(["interview", "networking", "partenariat", "contenu", "decouverte"])).catch([]).default([]),
});
export type AiEvent = z.infer<typeof AiEventSchema>;
export const AiResponseSchema = z.object({ events: z.array(z.unknown()).default([]), verifications: z.array(z.unknown()).optional() });

export function extractJson(text: string): unknown {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("Réponse de l'IA sans JSON exploitable.");
  return JSON.parse(text.slice(a, b + 1));
}

export type ParseReport = { kept: AiEvent[]; rejected: { title: string; reason: string }[] };
/**
 * Garde uniquement les événements valides : date plausible (ni passée, ni au-delà de l'horizon), au moins une source réellement consultée,
 * titre et lieu exploitables. Rien n'est complété ni deviné.
 */
export function validateAiEvents(raw: unknown[], opts: { today: string; horizonDays: number; sourceOk: (url: string) => boolean }): ParseReport {
  const kept: AiEvent[] = []; const rejected: ParseReport["rejected"] = [];
  const limit = new Date(Date.parse(opts.today) + opts.horizonDays * 864e5).toISOString().slice(0, 10);
  for (const r of raw) {
    const parsed = AiEventSchema.safeParse(r);
    const title = typeof (r as { title?: unknown })?.title === "string" ? (r as { title: string }).title : "(sans titre)";
    if (!parsed.success) { rejected.push({ title, reason: "format invalide" }); continue; }
    const e = parsed.data;
    if (Number.isNaN(Date.parse(e.starts_on))) { rejected.push({ title, reason: "date invalide" }); continue; }
    const end = e.ends_on && e.ends_on >= e.starts_on ? e.ends_on : e.starts_on;
    if (end < opts.today) { rejected.push({ title, reason: "événement passé" }); continue; }
    if (e.starts_on > limit) { rejected.push({ title, reason: "au-delà de l'horizon de veille" }); continue; }
    const sources = e.sources.filter((s) => opts.sourceOk(s.url));
    if (!sources.length) { rejected.push({ title, reason: "aucune source vérifiable" }); continue; }
    if (!e.city && !e.venue) { rejected.push({ title, reason: "lieu inconnu" }); continue; }
    const people = e.people.map((p) => ({ ...p, // une présence n'est « confirmée » que si une source consultée la mentionne
      status: p.status === "confirme" && !(p.source_url && opts.sourceOk(p.source_url)) ? ("probable" as const) : p.status }));
    kept.push({ ...e, sources, people, ends_on: e.ends_on && e.ends_on >= e.starts_on ? e.ends_on : null,
      website_url: e.website_url, ticket_url: e.ticket_url });
  }
  return { kept, rejected };
}

/**
 * Cohérence de la priorité : la renommée seule ne suffit pas.
 * Priorité 1 exige un fort intérêt éditorial ET (potentiel d'interview ou de réseau) ; sinon elle est ramenée à 2.
 * Sans aucune évaluation chiffrée, la priorité ne peut pas dépasser 3.
 */
export function normalizePriority(e: Pick<AiEvent, "priority" | "scores" | "people">): { priority: 1 | 2 | 3 | 4; adjusted: boolean } {
  const s = e.scores ?? {};
  let p = Math.min(4, Math.max(1, Math.round(e.priority))) as 1 | 2 | 3 | 4;
  const has = Object.keys(s).length > 0;
  const confirmed = e.people.some((x) => x.status === "confirme");
  const strong = (s.editorial ?? 0) >= 4 && ((s.interview ?? 0) >= 3 || (s.network ?? 0) >= 4 || confirmed);
  if (p === 1 && !strong) p = 2;
  if (p === 2 && has && (s.editorial ?? 0) <= 1 && (s.interview ?? 0) <= 1 && (s.network ?? 0) <= 2) p = 3;
  if (!has && p < 3) p = 3;
  return { priority: p, adjusted: p !== Math.round(e.priority) };
}

/** Échéance d'inscription proche (urgence) : jours restants avant la date limite, ou null. */
export function deadlineDays(deadline: string | null | undefined, today: string): number | null {
  if (!deadline) return null;
  return Math.round((Date.parse(deadline) - Date.parse(today)) / 864e5);
}

/* ───────── Horizons d'affichage ───────── */
export type Horizon = "aujourdhui" | "demain" | "7j" | "30j" | "tout";
export function inHorizon(startsOn: string, endsOn: string | null, h: Horizon, today: string): boolean {
  const end = endsOn && endsOn >= startsOn ? endsOn : startsOn;
  const add = (n: number) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10);
  if (end < today) return false;
  switch (h) {
    case "aujourdhui": return startsOn <= today && end >= today;
    case "demain": return startsOn <= add(1) && end >= add(1);
    case "7j": return startsOn <= add(7);
    case "30j": return startsOn <= add(30);
    default: return true;
  }
}

/** Sélection « à ne pas manquer » : seulement la priorité 1, jamais complétée artificiellement. */
export function topPicks<T extends { priority: number | null; startsOn: string; status: string }>(list: T[], today: string, max = 5): T[] {
  return list.filter((e) => e.priority === 1 && e.status !== "annule" && e.status !== "archive" && e.startsOn >= today)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn)).slice(0, max);
}
