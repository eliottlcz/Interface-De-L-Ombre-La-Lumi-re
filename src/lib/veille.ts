import "server-only";
import { and, asc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/lib/db";
import { isAiConfigured } from "@/lib/ai-config";
import { askWithSearch, type SearchResult } from "@/lib/ai-search";
import { MEDIA_KIT } from "@/lib/ideas";
import { notifyAll } from "@/lib/notify";
import { addDaysISO, todayISO } from "@/lib/dates";
import { fetchParisFeed, PARIS_FEED_SOURCE } from "@/lib/veille-feeds";
import { AiResponseSchema, dedupeKey, extractJson, normalizePriority, sameEvent, validateAiEvents, WATCH_JOBS, type AiEvent, type WatchJob } from "@/lib/veille-core";

/** Fonction de recherche injectable : en production, l'IA avec recherche web ; dans les tests, un double. */
export type AiFn = (system: string, user: string) => Promise<SearchResult>;

const SYSTEM = `Tu es le veilleur éditorial du média « De l'Ombre à la Lumière ». Tu respectes strictement son identité (média kit officiel ci-dessous).

${MEDIA_KIT}

MISSION : à l'aide de la recherche web, repérer les événements à venir que le média devrait connaître ou auxquels il devrait assister, pour rencontrer des artistes, réalisateurs, producteurs, danseurs, musiciens, entrepreneurs culturels, personnalités des médias et professionnels de la création — en particulier ceux qui travaillent dans l'ombre. Il ne s'agit pas de dresser un agenda exhaustif mais d'identifier de vraies opportunités.

RÈGLES ABSOLUES
- Utilise la recherche web et consulte les sites officiels (organisateurs, festivals, institutions, salles), les billetteries et les médias spécialisés. Recoupe les informations sur plusieurs sources fiables quand c'est possible.
- N'INVENTE JAMAIS une date, un lieu, un tarif, une condition d'accès, une inscription ou la présence d'une personnalité. Si une information n'est pas confirmée par une page consultée, mets null (ou "non_confirme" pour une personne).
- Une personnalité n'est "confirme" que si une page consultée annonce sa présence (indique alors source_url). "probable" = pressentie ou annoncée de façon indirecte ; "non_confirme" = simple hypothèse.
- Chaque événement doit citer au moins une source (url) réellement consultée.
- Ne propose que des événements à venir, dans l'horizon demandé, avec une date précise (AAAA-MM-JJ).
- N'attribue pas une priorité élevée simplement parce qu'un événement est connu : juge l'intérêt réel pour le média (rencontres possibles, interviews, réseau, partenariats, coût, accessibilité, délai).
- Priorités : 1 = à ne pas manquer (stratégique), 2 = très intéressant, 3 = à surveiller, 4 = opportunité secondaire. Justifie chaque priorité en 2-3 phrases (priority_reason). Sois sélectif : la priorité 1 est rare.
- Scores de 0 à 5 : editorial, interview, network, partnership, importance, cost (5 = gratuit/peu coûteux), access (5 = très accessible), timing (5 = urgent/à saisir maintenant).
- Maximum 8 événements par recherche, les plus pertinents. Si rien ne mérite d'être retenu, renvoie {"events":[]}.
- Rédige en français.

FORMAT : réponds UNIQUEMENT par un objet JSON valide, sans texte autour :
{"events":[{"title":"","description":"","category":"cinema|musique|spectacle|culture|economie|media|festival|autre","starts_on":"AAAA-MM-JJ","starts_time":"HH:MM ou null","ends_on":"AAAA-MM-JJ ou null","venue":"lieu précis ou null","city":"","country":"","price_text":"tarif exact ou null","is_free":true|false|null,"access_conditions":"ou null","registration_required":true|false|null,"registration_deadline":"AAAA-MM-JJ ou null","website_url":"https://… ou null","ticket_url":"https://… ou null","sources":[{"title":"","url":"https://…"}],"people":[{"name":"","role":"","status":"confirme|probable|non_confirme","source_url":"https://… ou null"}],"editorial_interest":"","interview_opportunities":"","networking_potential":"","partnership_potential":"","scores":{"editorial":0,"interview":0,"network":0,"partnership":0,"importance":0,"cost":0,"access":0,"timing":0},"priority":1,"priority_reason":"","recommendation":"","opportunity_types":["interview","networking","partenariat","contenu","decouverte"]}]}`;

export type IngestResult = { added: number; updated: number; changes: string[] };

/** Enregistre les événements validés : jamais de doublon, mise à jour si l'information change, les choix de l'équipe sont préservés. */
export async function ingestEvents(events: AiEvent[], scope: "paris" | "europe", today = todayISO()): Promise<IngestResult> {
  const known = await db.select().from(s.watchEvents).where(and(eq(s.watchEvents.scope, scope), gte(s.watchEvents.startsOn, addDaysISO(today, -7))));
  let added = 0, updated = 0; const changes: string[] = [];
  for (const e of events) {
    const pr = normalizePriority(e);
    const values = {
      scope, title: e.title, description: e.description, category: e.category, startsOn: e.starts_on, startsTime: e.starts_time, endsOn: e.ends_on,
      venue: e.venue, city: e.city, country: e.country, priceText: e.price_text, isFree: e.is_free, accessConditions: e.access_conditions,
      registrationRequired: e.registration_required, registrationDeadline: e.registration_deadline, websiteUrl: e.website_url, ticketUrl: e.ticket_url,
      sources: e.sources.map((x) => ({ title: x.title || new URL(x.url).hostname, url: x.url })),
      people: e.people.map((p) => ({ name: p.name, role: p.role, status: p.status, sourceUrl: p.source_url })),
      editorialInterest: e.editorial_interest, interviewOpportunities: e.interview_opportunities, networkingPotential: e.networking_potential,
      partnershipPotential: e.partnership_potential, scores: e.scores, priority: pr.priority, priorityReason: e.priority_reason, recommendation: e.recommendation,
      opportunityTypes: e.opportunity_types,
    };
    const key = dedupeKey(e.title, e.starts_on, e.city);
    const match = known.find((k) => k.dedupeKey === key) ?? known.find((k) => sameEvent({ title: k.title, startsOn: k.startsOn, city: k.city }, { title: e.title, startsOn: e.starts_on, city: e.city }));
    if (!match) {
      const rows = await db.insert(s.watchEvents).values({ ...values, dedupeKey: key, origin: "ia" }).onConflictDoNothing().returning();
      if (rows.length) { added++; known.push(rows[0]); }
      continue;
    }
    // Mise à jour : sources et personnalités fusionnées, valeurs connues conservées si la nouvelle recherche ne les confirme pas
    const mergedSources = [...match.sources];
    for (const src of values.sources) if (!mergedSources.some((m) => m.url === src.url)) mergedSources.push(src);
    const people = [...match.people];
    for (const p of values.people) { const i = people.findIndex((x) => x.name.toLowerCase() === p.name.toLowerCase()); if (i < 0) people.push(p); else if (p.status === "confirme" || people[i].status === "non_confirme") people[i] = p; }
    const pick = <T,>(n: T | null, o: T | null) => (n !== null && n !== undefined ? n : o);
    const patch = {
      title: match.origin === "manuel" ? match.title : values.title, description: pick(values.description, match.description), category: values.category,
      startsOn: values.startsOn, startsTime: pick(values.startsTime, match.startsTime), endsOn: pick(values.endsOn, match.endsOn),
      venue: pick(values.venue, match.venue), city: pick(values.city, match.city), country: pick(values.country, match.country),
      priceText: pick(values.priceText, match.priceText), isFree: pick(values.isFree, match.isFree), accessConditions: pick(values.accessConditions, match.accessConditions),
      registrationRequired: pick(values.registrationRequired, match.registrationRequired), registrationDeadline: pick(values.registrationDeadline, match.registrationDeadline),
      websiteUrl: pick(values.websiteUrl, match.websiteUrl), ticketUrl: pick(values.ticketUrl, match.ticketUrl),
      sources: mergedSources, people, editorialInterest: pick(values.editorialInterest, match.editorialInterest),
      interviewOpportunities: pick(values.interviewOpportunities, match.interviewOpportunities), networkingPotential: pick(values.networkingPotential, match.networkingPotential),
      partnershipPotential: pick(values.partnershipPotential, match.partnershipPotential), scores: values.scores, priority: values.priority, priorityReason: pick(values.priorityReason, match.priorityReason),
      recommendation: pick(values.recommendation, match.recommendation), opportunityTypes: values.opportunityTypes,
      lastCheckedAt: new Date(), updatedAt: new Date(),
    };
    const changed: string[] = [];
    if (match.startsOn !== values.startsOn) changed.push(`date : ${match.startsOn} → ${values.startsOn}`);
    if (values.venue && match.venue && match.venue !== values.venue) changed.push(`lieu : ${match.venue} → ${values.venue}`);
    if (values.priceText && match.priceText && match.priceText !== values.priceText) changed.push(`tarif : ${match.priceText} → ${values.priceText}`);
    await db.update(s.watchEvents).set({ ...patch, ...(changed.length ? { statusNote: `Mis à jour le ${today} — ${changed.join(" ; ")}` } : {}) }).where(eq(s.watchEvents.id, match.id));
    updated++;
    if (changed.length && (match.workflow || match.favorite)) {
      changes.push(`« ${match.title} » : ${changed.join(" ; ")}`);
    }
  }
  return { added, updated, changes };
}

/** Enregistre les événements du flux officiel : jamais de doublon, n'écrase ni l'analyse de l'IA ni les choix de l'équipe (seuls les champs vides sont complétés). */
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

/** Une recherche planifiée (une zone, un thème). Ne lève jamais : le résultat est consigné dans le journal des recherches. */
export async function runJob(job: WatchJob, ai: AiFn, trigger: "cron" | "manuel" = "cron", today = todayISO()) {
  const [run] = await db.insert(s.watchRuns).values({ jobKey: job.key, trigger, status: "en_cours" }).returning();
  try {
    const knownRows = await db.select({ t: s.watchEvents.title, d: s.watchEvents.startsOn, c: s.watchEvents.city }).from(s.watchEvents)
      .where(and(eq(s.watchEvents.scope, job.scope), gte(s.watchEvents.startsOn, today), ne(s.watchEvents.status, "archive"))).orderBy(asc(s.watchEvents.startsOn)).limit(80);
    const limit = addDaysISO(today, job.horizonDays);
    const user = `Nous sommes le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "Europe/Paris" }).format(new Date(today + "T12:00:00Z"))}.
RECHERCHE : ${job.label}
PÉRIMÈTRE : ${job.focus}
HORIZON : événements entre le ${today} et le ${limit}.
Événements déjà connus (ne les renvoie que si une information importante a changé : date, lieu, annulation, tarif, invités annoncés) :
${knownRows.map((k) => `- ${k.t} (${k.d}, ${k.c ?? "?"})`).join("\n") || "- (aucun)"}
Renvoie les nouveaux événements les plus pertinents pour le média.`;
    const res = await ai(SYSTEM, user);
    const parsed = AiResponseSchema.parse(extractJson(res.text));
    const { kept, rejected } = validateAiEvents(parsed.events, { today, horizonDays: job.horizonDays, sourceOk: res.sourceOk });
    const r = await ingestEvents(kept, job.scope, today);
    await db.update(s.watchRuns).set({ status: "succes", found: parsed.events.length, added: r.added, updated: r.updated, finishedAt: new Date(),
      message: `${kept.length} événement(s) retenu(s) sur ${parsed.events.length} proposé(s) par ${res.model}${rejected.length ? ` · rejetés : ${rejected.slice(0, 4).map((x) => `${x.title.slice(0, 40)} (${x.reason})`).join(", ")}` : ""}` }).where(eq(s.watchRuns.id, run.id));
    return { ok: true as const, added: r.added, updated: r.updated, changes: r.changes };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 400);
    await db.update(s.watchRuns).set({ status: "erreur", message: msg, finishedAt: new Date() }).where(eq(s.watchRuns.id, run.id));
    return { ok: false as const, error: msg, added: 0, updated: 0, changes: [] as string[] };
  }
}

/** Détection des événements annulés ou reportés : revérification des plus importants et de ceux suivis par l'équipe. */
export async function verifyUpcoming(ai: AiFn, today = todayISO(), max = 6) {
  const due = await db.select().from(s.watchEvents).where(and(
    ne(s.watchEvents.status, "archive"), gte(s.watchEvents.startsOn, today), sql`${s.watchEvents.startsOn} <= ${addDaysISO(today, 45)}`,
    sql`${s.watchEvents.lastCheckedAt} < now() - interval '2 days'`, or(sql`${s.watchEvents.priority} <= 2`, sql`${s.watchEvents.workflow} is not null`, eq(s.watchEvents.favorite, true)),
  )).orderBy(asc(s.watchEvents.priority), asc(s.watchEvents.startsOn)).limit(max);
  if (!due.length) return { checked: 0, changed: [] as string[] };
  const [run] = await db.insert(s.watchRuns).values({ jobKey: "verification", trigger: "cron", status: "en_cours" }).returning();
  const changed: string[] = [];
  try {
    const user = `Nous sommes le ${today}. Vérifie, avec la recherche web et sur les sites officiels, si ces événements sont toujours maintenus, ou s'ils sont annulés ou reportés (nouvelle date).
${due.map((e) => `- id=${e.id} · ${e.title} · ${e.startsOn} · ${e.city ?? ""} · site : ${e.websiteUrl ?? "inconnu"}`).join("\n")}
Réponds UNIQUEMENT en JSON : {"verifications":[{"id":"","status":"maintenu|annule|reporte|incertain","new_date":"AAAA-MM-JJ ou null","note":"","source_url":"https://…"}]}. N'indique "annule" ou "reporte" que si une page consultée le dit explicitement ; sinon "maintenu" (si confirmé) ou "incertain".`;
    const res = await ai("Tu es un vérificateur factuel rigoureux. Tu n'inventes rien et tu cites la source de chaque changement.", user);
    const parsed = AiResponseSchema.parse(extractJson(res.text));
    const list = (parsed.verifications ?? []) as { id?: string; status?: string; new_date?: string | null; note?: string; source_url?: string }[];
    for (const v of list) {
      const e = due.find((x) => x.id === v.id); if (!e) continue;
      const sourced = Boolean(v.source_url && res.sourceOk(v.source_url));
      if ((v.status === "annule" || v.status === "reporte") && sourced) {
        const newDate = v.status === "reporte" && v.new_date && /^\d{4}-\d{2}-\d{2}$/.test(v.new_date) && v.new_date >= today ? v.new_date : null;
        await db.update(s.watchEvents).set({ status: v.status === "annule" ? "annule" : "reporte", ...(newDate ? { startsOn: newDate, status: "actif" as const } : {}), statusNote: `${v.status === "annule" ? "Annulé" : "Reporté"} (vérifié le ${today}) : ${(v.note ?? "").slice(0, 300)}`,
          sources: sql`${s.watchEvents.sources} || ${JSON.stringify([{ title: "Vérification", url: v.source_url }])}::jsonb`, updatedAt: new Date() }).where(eq(s.watchEvents.id, e.id));
        changed.push(`« ${e.title} » ${v.status === "annule" ? "annulé" : "reporté"}`);
      }
    }
    await db.update(s.watchEvents).set({ lastCheckedAt: new Date() }).where(inArray(s.watchEvents.id, due.map((e) => e.id)));
    await db.update(s.watchRuns).set({ status: "succes", found: due.length, updated: changed.length, message: `${due.length} événement(s) vérifié(s), ${changed.length} changement(s)`, finishedAt: new Date() }).where(eq(s.watchRuns.id, run.id));
  } catch (e) {
    await db.update(s.watchRuns).set({ status: "erreur", message: (e as Error).message.slice(0, 300), finishedAt: new Date() }).where(eq(s.watchRuns.id, run.id));
  }
  return { checked: due.length, changed };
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

async function getCursor(): Promise<number> {
  const [r] = await db.select().from(s.appSettings).where(eq(s.appSettings.key, "veille_curseur"));
  return typeof (r?.value as { i?: number } | undefined)?.i === "number" ? (r!.value as { i: number }).i : 0;
}
async function setCursor(i: number) {
  await db.insert(s.appSettings).values({ key: "veille_curseur", value: { i } }).onConflictDoUpdate({ target: s.appSettings.key, set: { value: { i }, updatedAt: new Date() } });
}

export type BatchOptions = { trigger: "cron" | "manuel"; maxJobs?: number; deadlineMs?: number; ai?: AiFn; parallel?: number; skipMaintenance?: boolean };
/**
 * Lot de veille : archive les événements passés, exécute les recherches planifiées (par groupes, jusqu'au délai imparti, en reprenant là où le lot précédent s'est arrêté),
 * vérifie les annulations et les liens. Appelable sans aucune interface : c'est ce que fait la tâche planifiée quotidienne.
 */
export async function runVeilleBatch(o: BatchOptions) {
  const started = Date.now(); const deadline = o.deadlineMs ?? 240_000; const today = todayISO();
  const ai = o.ai ?? ((sys, usr) => askWithSearch(sys, usr));
  const archived = await archivePast(today); // l'archivage des événements passés ne dépend pas de l'IA
  const feed = o.ai ? null : await runParisFeed(o.trigger, today); // flux officiel gratuit : fonctionne sans clé d'IA
  const feedMsg = feed ? (feed.ok ? `Flux officiel Paris : ${feed.added} ajout(s), ${feed.updated} mise(s) à jour.` : `Flux officiel Paris en échec : ${feed.error}`) : "";
  if (!o.ai && !isAiConfigured()) return { status: "non_configure" as const, message: `Analyse par IA en attente de configuration (ANTHROPIC_API_KEY ou GEMINI_API_KEY). ${feedMsg}`.trim(), feedOk: feed?.ok ?? false, feedAdded: feed?.added ?? 0, archived, jobs: [] as string[], added: 0, updated: 0, errors: [] as string[], changes: [] as string[] };
  const total = WATCH_JOBS.length; const max = Math.min(o.maxJobs ?? total, total); const par = o.parallel ?? 4;
  let idx = await getCursor() % total; let done = 0;
  const jobs: string[] = []; const errors: string[] = []; const changes: string[] = []; let added = feed?.added ?? 0, updated = feed?.updated ?? 0;
  while (done < max && Date.now() - started < deadline - 60_000) {
    const group: WatchJob[] = [];
    for (let k = 0; k < Math.min(par, max - done); k++) group.push(WATCH_JOBS[(idx + k) % total]);
    const results = await Promise.all(group.map((j) => runJob(j, ai, o.trigger, today)));
    results.forEach((r, i) => { jobs.push(group[i].key); added += r.added; updated += r.updated; changes.push(...r.changes); if (!r.ok) errors.push(`${group[i].label} : ${r.error}`); });
    idx = (idx + group.length) % total; done += group.length;
    await setCursor(idx);
  }
  if (!o.skipMaintenance && Date.now() - started < deadline - 30_000) {
    const v = await verifyUpcoming(ai, today); changes.push(...v.changed);
    await checkLinks();
  }
  if (added > 0 || changes.length) {
    const hot = await db.select({ t: s.watchEvents.title }).from(s.watchEvents).where(and(gte(s.watchEvents.firstSeenAt, new Date(started)), sql`${s.watchEvents.priority} <= 2`, ne(s.watchEvents.status, "archive"))).limit(5);
    if (hot.length || changes.length) await notifyAll({ type: "veille", title: hot.length ? "Nouvelles opportunités à saisir" : "Changements dans la veille", body: [...hot.map((h) => h.t), ...changes].slice(0, 5).join(" · "), link: "/veille", includeActor: true, dedupeKey: `veille:${today}:${trigger2(o)}` });
  }
  return { status: errors.length && !added && !updated ? ("erreur" as const) : ("succes" as const), message: `${jobs.length} recherche(s) · ${added} ajout(s) · ${updated} mise(s) à jour${errors.length ? ` · ${errors.length} erreur(s)` : ""}${feedMsg ? ` · ${feedMsg}` : ""}`, feedOk: feed?.ok ?? false, feedAdded: feed?.added ?? 0, archived, jobs, added, updated, errors, changes };
}
const trigger2 = (o: BatchOptions) => (o.trigger === "cron" ? "cron" : `m${Date.now()}`);
