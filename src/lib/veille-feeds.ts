import { addDaysISO, todayISO } from "@/lib/dates";
import type { WatchCategory } from "@/lib/veille-core";

/**
 * Flux officiel gratuit : « Que faire à Paris » (Ville de Paris, données ouvertes, licence ODbL), sans clé ni IA.
 * Les événements sont reconnus comme culturels par mots-clés, jamais inventés : chaque fiche renvoie vers la page officielle.
 */
export const PARIS_FEED_URL = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/records";
export const PARIS_FEED_SOURCE = "Que faire à Paris (Ville de Paris)";

export type FeedEvent = {
  title: string; description: string | null; category: WatchCategory; startsOn: string; endsOn: string | null; startsTime: string | null;
  venue: string | null; city: string | null; country: string; priceText: string | null; isFree: boolean | null; accessConditions: string | null;
  url: string | null; tags: string[];
};

const CATS: [WatchCategory, RegExp][] = [
  ["festival", /festival/],
  ["culture", /exposition|vernissage/],
  ["cinema", /cinema|film|projection|court.?metrage|avant.?premiere|documentaire|audiovisuel|serie/],
  ["musique", /concert|musique|musical|showcase|\bdj\b|jazz|\brap\b|electro|chanson|\brock\b|orchestre|chorale|techno/],
  ["spectacle", /danse|theatre|spectacle|performance|cirque|opera|humour|marionnette|comedie/],
  ["economie", /conference|rencontre|debat|masterclass|salon|forum|colloque|table.?ronde|entrepreneur|innovation|numerique|media|metier/],
  ["culture", /exposition|vernissage|photograph|\bart\b|artiste|\bmode\b|design|musee|galerie|litterature|lecture|bibliotheque|patrimoine|creation|architecture/],
];
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const stripHtml = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const arr = (v: unknown): string[] => Array.isArray(v) ? v.map(String) : typeof v === "string" ? v.split(/[;,]/).map((x) => x.trim()).filter(Boolean) : [];

/** Convertit une fiche brute du flux ; renvoie null si elle n'est pas un événement culturel exploitable. */
export function parseParisRecord(r: Record<string, unknown>, today = todayISO(), horizonDays = 60): FeedEvent | null {
  return explainParisRecord(r, today, horizonDays).event;
}
/** Prochaine date à venir d'une série d'après le champ « occurrences » (format tolérant : on repère toutes les dates ISO du texte). */
export function nextOccurrence(occ: unknown, today: string, horizon: string): { day: string; time: string | null } | null {
  const text = Array.isArray(occ) ? occ.join(";") : typeof occ === "string" ? occ : "";
  const found = [...text.matchAll(/(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/g)].map((m) => ({ day: m[1], time: m[2] && m[2] !== "00:00" ? m[2] : null }));
  const upcoming = found.filter((f) => f.day >= today && f.day <= horizon).sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? "99").localeCompare(b.time ?? "99"));
  return upcoming[0] ?? null;
}

/** Activités régulières sans intérêt éditorial (cours, ateliers, stages…). */
const NOISE = /\b(cours|ateliers?|stages?|initiation|permanence|visites? guidees?|brocante|vide.?grenier|yoga|pilates|capoeira|gym|fitness|sport|randonnee|tournoi|loto|garderie|aide aux devoirs|conversation|club de|cafe (des|philo|numerique)|portes? ouvertes?)\b/;
export function occurrenceDays(occ: unknown, from: string, to: string): number {
  const text = Array.isArray(occ) ? occ.join(";") : typeof occ === "string" ? occ : "";
  return new Set([...text.matchAll(/(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]).filter((d) => d >= from && d <= to)).size;
}

export function explainParisRecord(r: Record<string, unknown>, today = todayISO(), horizonDays = 60): { event: FeedEvent | null; reason: string } {
  const no = (reason: string) => ({ event: null, reason });
  const title = str(r.title); const start = str(r.date_start); if (!title || !start) return no("titre ou date absents");
  const horizon = addDaysISO(today, horizonDays);
  let startsOn = start.slice(0, 10); const end = str(r.date_end); let endsOn: string | null = end ? end.slice(0, 10) : null;
  let time = /T(\d{2}:\d{2})/.exec(start)?.[1] ?? null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || Number.isNaN(Date.parse(startsOn))) return no("date invalide");
  if ((endsOn ?? startsOn) < today) return no("passé");
  const long = endsOn !== null && Date.parse(endsOn) - Date.parse(startsOn) > 45 * 864e5;
  if (long || startsOn < today) { // série ou événement déjà commencé : on retient sa prochaine date précise, sinon on l'écarte
    const occ = nextOccurrence(r.occurrences, today, horizon);
    if (!occ) return no(long ? "série longue sans date à venir" : "déjà commencé sans date à venir");
    const expo = /exposition|vernissage/.test(norm(`${title} ${arr(r.tags).join(" ")}`));
    const fullEnd = end ? end.slice(0, 10) : null;
    startsOn = occ.day; time = expo ? null : occ.time; endsOn = expo && fullEnd && fullEnd > occ.day ? fullEnd : null; // une exposition reste « jusqu'au … » ; un spectacle garde sa prochaine séance
  }
  if (startsOn > horizon) return no("trop lointain");
  const tags = arr(r.tags);
  const head = norm(`${title} ${tags.join(" ")}`);
  if (NOISE.test(head)) return no("activité régulière (cours, atelier…)");
  const isFestival = /festival|exposition|vernissage/.test(head);
  if (!isFestival && occurrenceDays(r.occurrences, today, horizon) > 12) return no("activité récurrente");
  // le titre et les étiquettes décident ; le résumé ne sert qu'en dernier recours
  const cat = CATS.find(([, re]) => re.test(head))?.[0] ?? CATS.find(([, re]) => re.test(norm(str(r.lead_text) ?? "")))?.[0];
  if (!cat) return no("non culturel (aucun mot-clé)");
  const pt = norm(str(r.price_type) ?? ""); const detail = str(r.price_detail);
  const url = str(r.url);
  return { reason: "retenu", event: {
    title: stripHtml(title).slice(0, 300), description: str(r.lead_text) ? stripHtml(String(r.lead_text)).slice(0, 600) : null, category: cat, startsOn,
    endsOn: endsOn && endsOn > startsOn ? endsOn : null, startsTime: time && time !== "00:00" ? time : null,
    venue: str(r.address_name), city: str(r.address_city) ?? "Paris", country: "France",
    priceText: detail ? stripHtml(detail).slice(0, 190) : null, isFree: pt.startsWith("gratuit") && !pt.includes("condition") ? true : pt === "payant" ? false : null,
    accessConditions: pt.includes("condition") ? "Gratuit sous conditions (voir la page officielle)" : null,
    url: url && /^https?:\/\//.test(url) ? url : null, tags,
  } };
}

/** Récupère les événements des prochains jours (pagination) ; lève une erreur lisible si le flux est indisponible. */
export async function fetchParisFeed(today = todayISO(), horizonDays = 60, maxPages = 6): Promise<{ events: FeedEvent[]; scanned: number; diagnostic?: string; rejectedUrls?: string[] }> {
  const events: FeedEvent[] = []; const rejectedUrls: string[] = []; let scanned = 0; const reasons: Record<string, number> = {}; let sample: Record<string, unknown> | null = null;
  for (let page = 0; page < maxPages; page++) {
    const p = new URLSearchParams({ limit: "100", offset: String(page * 100), order_by: "date_start asc",
      where: `date_end >= date'${today}' AND date_start <= date'${addDaysISO(today, horizonDays)}'` });
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 20_000);
    let res: Response;
    try { res = await fetch(`${PARIS_FEED_URL}?${p}`, { signal: c.signal, headers: { accept: "application/json" } }); }
    catch { throw new Error("Flux « Que faire à Paris » inaccessible (réseau ou délai dépassé)."); }
    finally { clearTimeout(t); }
    if (!res.ok) throw new Error(`Flux « Que faire à Paris » indisponible (HTTP ${res.status}).`);
    const j = await res.json() as { results?: Record<string, unknown>[]; total_count?: number };
    const rows = j.results ?? [];
    scanned += rows.length;
    for (const r of rows) { sample ??= r; const x = explainParisRecord(r, today, horizonDays); reasons[x.reason] = (reasons[x.reason] ?? 0) + 1; if (x.event) events.push(x.event); else if (str(r.url) && /^(non culturel|activité|série longue|déjà commencé)/.test(x.reason)) rejectedUrls.push(String(r.url)); }
    if (rows.length < 100) break;
  }
  const diagnostic = `${Object.entries(reasons).map(([k, v]) => `${k} : ${v}`).join(" ; ")}${events.length === 0 && sample ? ` · champs du flux : ${Object.keys(sample).slice(0, 40).join(", ")} · exemple : ${JSON.stringify(Object.fromEntries(Object.entries(sample).filter(([k]) => /title|date|tag|price|address_name|url|categor/i.test(k)).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 80) : v]))).slice(0, 700)}` : ""}`;
  return { events, scanned, diagnostic, rejectedUrls };
}
