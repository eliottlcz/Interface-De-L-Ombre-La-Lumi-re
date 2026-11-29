import { addDaysISO } from "@/lib/dates";

/** Récurrences (fonctions pures). */
export type TaskRecurrence = "none" | "daily" | "weekdays" | "weekly" | "monthly";
export const RECURRENCE_LABEL: Record<TaskRecurrence, string> = { none: "Ne se répète pas", daily: "Tous les jours", weekdays: "Du lundi au vendredi", weekly: "Chaque semaine", monthly: "Chaque mois" };

const dow = (iso: string) => new Date(iso + "T12:00:00Z").getUTCDay(); // 0 = dimanche

/** Prochaine échéance d'une tâche récurrente, strictement après `from`. */
export function nextOccurrence(from: string, rec: TaskRecurrence): string | null {
  switch (rec) {
    case "none": return null;
    case "daily": return addDaysISO(from, 1);
    case "weekly": return addDaysISO(from, 7);
    case "weekdays": { let d = addDaysISO(from, 1); while (dow(d) === 0 || dow(d) === 6) d = addDaysISO(d, 1); return d; }
    case "monthly": {
      const [y, m, day] = from.split("-").map(Number);
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // dernier jour du mois suivant
      const d = new Date(Date.UTC(y, m, Math.min(day, last)));
      return d.toISOString().slice(0, 10);
    }
  }
}

/* ───────── Règles d'événements (hebdomadaires) ───────── */
const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
export const weeklyRule = (dayIndex: number) => `FREQ=WEEKLY;BYDAY=${DAYS[dayIndex]}`;
export function parseWeekly(rrule: string | null | undefined): number | null {
  const m = /^FREQ=WEEKLY;BYDAY=(SU|MO|TU|WE|TH|FR|SA)$/.exec(rrule ?? "");
  return m ? DAYS.indexOf(m[1] as (typeof DAYS)[number]) : null;
}
/** Dates (AAAA-MM-JJ) d'une série hebdomadaire comprises entre `from` et `to`, à partir de `startDay`. */
export function weeklyDates(startDay: string, rrule: string, from: string, to: string): string[] {
  const d = parseWeekly(rrule);
  if (d === null) return [];
  let cur = startDay;
  // aligne sur le premier jour de la semaine voulu à partir du début de série
  while (dow(cur) !== d) cur = addDaysISO(cur, 1);
  const out: string[] = [];
  for (let guard = 0; guard < 600 && cur <= to; guard++, cur = addDaysISO(cur, 7)) if (cur >= from && cur >= startDay) out.push(cur);
  return out;
}

/* ───────── Export calendrier (.ics) ───────── */
const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fmtUtc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const fold = (line: string) => { const out: string[] = []; let l = line; while (l.length > 73) { out.push(l.slice(0, 73)); l = " " + l.slice(73); } out.push(l); return out.join("\r\n"); };
export type IcsEvent = { uid: string; title: string; start: Date; end?: Date | null; allDay?: boolean; description?: string | null; location?: string | null; rrule?: string | null };
export function buildIcs(events: IcsEvent[], name = "De l'Ombre à la Lumière"): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//De l'Ombre a la Lumiere//QG//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(name)}`, "X-WR-TIMEZONE:Europe/Paris"];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@dlal-qg`, `DTSTAMP:${fmtUtc(new Date())}`);
    if (e.allDay) { const day = e.start.toISOString().slice(0, 10).replace(/-/g, ""); lines.push(`DTSTART;VALUE=DATE:${day}`); }
    else { lines.push(`DTSTART:${fmtUtc(e.start)}`); lines.push(`DTEND:${fmtUtc(e.end ?? new Date(e.start.getTime() + 3600_000))}`); }
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.rrule) lines.push(`RRULE:${e.rrule}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
