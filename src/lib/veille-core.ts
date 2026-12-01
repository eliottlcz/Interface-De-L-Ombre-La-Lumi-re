/** Logique pure de la veille (aucune IA, aucune dépendance serveur) : sections, classement, doublons, accréditations. */

export const WATCH_CATEGORIES = {
  cinema: "Cinéma & audiovisuel", musique: "Musique", spectacle: "Spectacle vivant & danse", culture: "Culture & création",
  economie: "Économie de la création", media: "Médias & innovation", festival: "Festival", autre: "Autre",
} as const;
export type WatchCategory = keyof typeof WATCH_CATEGORIES;

/** Les quatre sections de la veille, par ordre de priorité. */
export const SECTION_LABEL = { 1: "Priorité 1 · Paris gratuit", 2: "Priorité 2 · Paris payant", 3: "Priorité 3 · Europe gratuit", 4: "Priorité 4 · Europe payant" } as const;
export type Section = 1 | 2 | 3 | 4;
export const WORKFLOW_LABEL = { a_organiser: "À organiser", participation: "Nous allons y assister", participe: "Participé", a_contacter: "À contacter" } as const;
export const ACCRED_STATUS_LABEL = { ouvert: "Ouvertes", a_venir: "À venir", ferme: "Fermées", indisponible: "Information indisponible" } as const;
export const ACCRED_WORKFLOW_LABEL = { a_contacter: "À contacter", demande_envoyee: "Demande envoyée", en_attente: "En attente de réponse", acceptee: "Acceptée", refusee: "Refusée" } as const;
export const ATTENDEES_LABEL = { eliott: "Eliott", arthur: "Arthur", both: "Eliott & Arthur" } as const;

/** Section d'une fiche : zone (Paris / Europe) × gratuité. Un tarif non communiqué n'est jamais présumé gratuit. */
export function sectionOf(e: { scope: "paris" | "europe"; isFree: boolean | null }): Section {
  if (e.scope === "paris") return e.isFree === true ? 1 : 2;
  return e.isFree === true ? 3 : 4;
}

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

/** Jours restants avant une échéance (négatif si dépassée), ou null. */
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

/* ───────── « À ne pas manquer » : classement par règles lisibles, sans IA ───────── */
export type Rankable = {
  scope: "paris" | "europe"; isFree: boolean | null; category: string; startsOn: string; endsOn: string | null; status: string; favorite: boolean;
  priority: number | null; editorialInterest: string | null; accreditationStatus: string | null; country: string | null; websiteUrl: string | null;
};
const CULTURE = new Set(["cinema", "musique", "spectacle", "culture", "festival"]);
/** Score et raisons : tout est factuel (zone, gratuité, catégorie, délai, accréditation, choix de l'équipe). */
export function rankEvent(e: Rankable, today: string): { score: number; reasons: string[] } {
  const reasons: string[] = []; let score = 0;
  if (e.priority === 1) { score += 6; reasons.push("marqué prioritaire par l'équipe"); }
  if (e.favorite) { score += 3; reasons.push("suivi par l'équipe"); }
  if (e.editorialInterest) { score += 3; reasons.push("intérêt éditorial renseigné"); }
  if (e.scope === "paris") { score += 3; reasons.push("à Paris / Île-de-France"); }
  else if ((e.country ?? "").toLowerCase() === "france") { score += 2; reasons.push("en France"); }
  if (e.isFree === true) { score += 2; reasons.push("gratuit"); }
  if (CULTURE.has(e.category)) { score += 1; reasons.push(WATCH_CATEGORIES[e.category as WatchCategory].toLowerCase()); }
  if (e.accreditationStatus === "ouvert") { score += 2; reasons.push("accréditation presse ouverte"); }
  if (e.websiteUrl) score += 0.5;
  const d = Math.round((Date.parse(e.startsOn) - Date.parse(today)) / 864e5);
  if (d >= 0 && d <= 14) { score += 2; reasons.push(d === 0 ? "aujourd'hui" : `dans ${d} jour${d > 1 ? "s" : ""}`); }
  else if (d > 14 && d <= 45) score += 1;
  return { score, reasons };
}
/** Les cinq événements à ne pas manquer : à venir (45 jours), non annulés ; jamais complétés artificiellement. */
export function topPicks<T extends Rankable>(list: T[], today: string, max = 5): (T & { score: number; reasons: string[] })[] {
  const limit = new Date(Date.parse(today) + 45 * 864e5).toISOString().slice(0, 10);
  return list
    .filter((e) => e.status !== "annule" && e.status !== "archive" && (e.endsOn ?? e.startsOn) >= today && e.startsOn <= limit)
    .map((e) => ({ ...e, ...rankEvent(e, today) }))
    .sort((a, b) => b.score - a.score || a.startsOn.localeCompare(b.startsOn))
    .slice(0, max);
}
