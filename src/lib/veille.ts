import "server-only";
import { and, asc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { addDaysISO, todayISO } from "@/lib/dates";
import { fetchParisFeed, PARIS_FEED_SOURCE } from "@/lib/veille-feeds";
import { dedupeKey, sameEvent } from "@/lib/veille-core";

/** Veille sans IA : seules des sources réelles alimentent la base (flux officiel de la Ville de Paris, saisies de l'équipe, fiches sourcées). */
export type IngestResult = { added: number; updated: number; changes: string[] };

/** Enregistre les événements du flux officiel : jamais de doublon, n'écrase pas les choix de l'équipe (seuls les champs vides sont complétés). */
export async function ingestFeed(events: Awaited<ReturnType<typeof fetchParisFeed>>["events"], today = todayISO()): Promise<IngestResult> {
  const known = await db.select().from(s.watchEvents).where(and(eq(s.watchEvents.scope, "paris"), gte(s.watchEvents.startsOn, addDaysISO(today, -60))));
  let added = 0, updated = 0;
  for (const e of events) {
    const key = dedupeKey(e.title, e.startsOn, e.city);
    // une fiche du flux est reconnue d'abord par sa page officielle (stable), car la prochaine séance d'une série change chaque jour
    const match = (e.url ? known.find((k) => k.websiteUrl === e.url) : undefined) ?? known.find((k) => k.dedupeKey === key) ?? known.find((k) => sameEvent({ title: k.title, startsOn: k.startsOn, city: k.city }, { title: e.title, startsOn: e.startsOn, city: e.city }));
    const source = e.url ? { title: PARIS_FEED_SOURCE, url: e.url } : null;
    if (!match) {
      const rows = await db.insert(s.watchEvents).values({
        scope: "paris", title: e.title, description: e.description, category: e.category, startsOn: e.startsOn, startsTime: e.startsTime, endsOn: e.endsOn, venue: e.venue, city: e.city, country: e.country,
        priceText: e.priceText, isFree: e.isFree, accessConditions: e.accessConditions, websiteUrl: e.url, sources: source ? [source] : [], priority: null, dedupeKey: key, origin: "flux",
      }).onConflictDoNothing().returning();
      if (rows.length) { added++; known.push(rows[0]); }
      continue;
    }
    const fill = <T,>(cur: T | null, n: T | null) => (cur === null || cur === undefined ? n : cur);
    const sources = source && !match.sources.some((x) => x.url === source.url) ? [...match.sources, source] : match.sources;
    const fromFeed = match.origin === "flux"; // le flux officiel fait foi pour ses propres fiches (date, séance, catégorie, tarif)
    const dateChanged = fromFeed && match.startsOn !== e.startsOn;
    await db.update(s.watchEvents).set({
      ...(fromFeed ? { category: e.category, endsOn: e.endsOn, startsTime: e.startsTime, priceText: e.priceText ?? match.priceText, isFree: e.isFree ?? match.isFree } : {}),
      description: fill(match.description, e.description), venue: fill(match.venue, e.venue),
      ...(fromFeed ? {} : { startsTime: fill(match.startsTime, e.startsTime), endsOn: fill(match.endsOn, e.endsOn), priceText: fill(match.priceText, e.priceText), isFree: fill(match.isFree, e.isFree) }), accessConditions: fill(match.accessConditions, e.accessConditions), websiteUrl: fill(match.websiteUrl, e.url),
      sources, lastCheckedAt: new Date(), updatedAt: new Date(),
      ...(dateChanged ? { startsOn: e.startsOn, dedupeKey: key } : {}),
    }).where(eq(s.watchEvents.id, match.id));
    updated++;
  }
  return { added, updated, changes: [] };
}

/** Archive (sans rien supprimer) les fiches du flux que le filtre écarte désormais, si l'équipe ne les a ni suivies, ni annotées, ni liées. */
export async function pruneFeed(rejectedUrls: string[]) {
  if (!rejectedUrls.length) return 0;
  const rows = await db.update(s.watchEvents).set({ status: "archive", statusNote: "Archivée automatiquement : écartée par le filtre de pertinence du flux officiel", updatedAt: new Date() })
    .where(and(eq(s.watchEvents.origin, "flux"), ne(s.watchEvents.status, "archive"), inArray(s.watchEvents.websiteUrl, rejectedUrls), eq(s.watchEvents.favorite, false), isNull(s.watchEvents.workflow), isNull(s.watchEvents.notes), isNull(s.watchEvents.calendarEventId),
      sql`not exists (select 1 from watch_links l where l.event_id = ${s.watchEvents.id})`)).returning({ id: s.watchEvents.id });
  return rows.length;
}

/** Flux officiel de la Ville de Paris (gratuit, sans IA) : consigné dans le journal comme une recherche. */
export async function runParisFeed(trigger: "cron" | "manuel", today = todayISO(), fetcher: typeof fetchParisFeed = fetchParisFeed) {
  const [run] = await db.insert(s.watchRuns).values({ jobKey: "flux-paris", trigger, status: "en_cours" }).returning();
  try {
    const { events, scanned, diagnostic, rejectedUrls } = await fetcher(today);
    const r = await ingestFeed(events, today);
    const pruned = await pruneFeed(rejectedUrls ?? []);
    await db.update(s.watchRuns).set({ status: "succes", found: events.length, added: r.added, updated: r.updated, finishedAt: new Date(), message: `${scanned} événement(s) lu(s) dans le flux officiel de la Ville de Paris, ${events.length} retenu(s) (culture) · ${r.added} ajout(s)${pruned ? ` · ${pruned} archivée(s) (non pertinentes)` : ""}${diagnostic ? ` · ${diagnostic}` : ""}` }).where(eq(s.watchRuns.id, run.id));
    return { ok: true as const, added: r.added, updated: r.updated, read: scanned };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await db.update(s.watchRuns).set({ status: "erreur", message: msg, finishedAt: new Date() }).where(eq(s.watchRuns.id, run.id));
    return { ok: false as const, error: msg, added: 0, updated: 0, read: 0 };
  }
}

/** Vérification des liens officiels (sans IA) : un lien mort est signalé sur la fiche. */
export async function checkLinks(max = 30) {
  const rows = await db.select({ id: s.watchEvents.id, url: s.watchEvents.websiteUrl }).from(s.watchEvents).where(and(
    ne(s.watchEvents.status, "archive"), sql`${s.watchEvents.websiteUrl} is not null`,
    or(isNull(s.watchEvents.linkCheckedAt), sql`${s.watchEvents.linkCheckedAt} < now() - interval '7 days'`))).orderBy(asc(s.watchEvents.startsOn)).limit(max);
  let bad = 0;
  await Promise.all(rows.map(async (r) => {
    let ok = false;
    try {
      const c = new AbortController(); const t = setTimeout(() => c.abort(), 8000);
      let res = await fetch(r.url!, { method: "HEAD", redirect: "follow", signal: c.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; QG-DLAL-veille)" } });
      if (res.status === 405 || res.status === 403) res = await fetch(r.url!, { method: "GET", redirect: "follow", signal: c.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; QG-DLAL-veille)" } });
      clearTimeout(t); ok = res.status < 400 || res.status === 403 || res.status === 429; // 403/429 : site protégé contre les robots, pas un lien mort
    } catch { ok = false; }
    if (!ok) bad++;
    await db.update(s.watchEvents).set({ linkOk: ok, linkCheckedAt: new Date() }).where(eq(s.watchEvents.id, r.id));
  }));
  return { checked: rows.length, broken: bad };
}

/** Les événements passés quittent la veille active (archivés, jamais supprimés). */
export async function archivePast(today = todayISO()) {
  const r = await db.update(s.watchEvents).set({ status: "archive", updatedAt: new Date() })
    .where(and(ne(s.watchEvents.status, "archive"), sql`coalesce(${s.watchEvents.endsOn}, ${s.watchEvents.startsOn}) < ${today}`)).returning({ id: s.watchEvents.id });
  return r.length;
}


/** Lot quotidien (sans IA) : archivage des événements passés, flux officiel de la Ville de Paris, vérification des liens officiels. */
export async function runVeilleBatch(o: { trigger: "cron" | "manuel" }) {
  const today = todayISO();
  const archived = await archivePast(today);
  const feed = await runParisFeed(o.trigger, today);
  const links = await checkLinks();
  const message = `${archived} événement(s) passé(s) archivé(s) · ${feed.ok ? `flux officiel Paris : ${feed.added} ajout(s), ${feed.updated} mise(s) à jour` : `flux officiel Paris en échec : ${feed.error}`} · ${links.checked} lien(s) vérifié(s), ${links.broken} mort(s)`;
  return { status: feed.ok ? ("succes" as const) : ("erreur" as const), message, added: feed.added, updated: feed.updated, archived };
}
