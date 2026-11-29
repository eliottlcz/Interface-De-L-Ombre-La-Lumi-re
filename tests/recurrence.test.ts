import { describe, expect, it } from "vitest";
import { buildIcs, nextOccurrence, parseWeekly, weeklyDates, weeklyRule } from "@/lib/recurrence";

describe("récurrence des tâches", () => {
  it("quotidienne, hebdomadaire, jours ouvrés, mensuelle", () => {
    expect(nextOccurrence("2026-11-29", "daily")).toBe("2026-11-30");
    expect(nextOccurrence("2026-11-29", "weekly")).toBe("2026-12-06");
    expect(nextOccurrence("2026-11-27", "weekdays")).toBe("2026-11-30"); // vendredi → lundi
    expect(nextOccurrence("2026-11-29", "weekdays")).toBe("2026-11-30"); // dimanche → lundi
    expect(nextOccurrence("2026-01-31", "monthly")).toBe("2026-02-28"); // fin de mois
    expect(nextOccurrence("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(nextOccurrence("2026-11-29", "none")).toBeNull();
  });
});
describe("événements hebdomadaires", () => {
  it("règle et analyse", () => { expect(weeklyRule(0)).toBe("FREQ=WEEKLY;BYDAY=SU"); expect(parseWeekly("FREQ=WEEKLY;BYDAY=SA")).toBe(6); expect(parseWeekly("FREQ=DAILY")).toBeNull(); });
  it("dates d'une série dans une fenêtre, sans date avant le début", () => {
    const d = weeklyDates("2026-12-06", "FREQ=WEEKLY;BYDAY=SU", "2026-11-01", "2027-01-10");
    expect(d).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27", "2027-01-03", "2027-01-10"]);
  });
  it("une série démarrant un autre jour est alignée sur le bon jour de semaine", () => {
    expect(weeklyDates("2026-12-02", "FREQ=WEEKLY;BYDAY=SU", "2026-12-01", "2026-12-14")).toEqual(["2026-12-06", "2026-12-13"]);
  });
});
describe("export .ics", () => {
  it("produit un calendrier valide avec règle de récurrence et échappement", () => {
    const ics = buildIcs([{ uid: "x1", title: "Point, hebdo; bilan", start: new Date("2026-12-06T10:00:00Z"), end: new Date("2026-12-06T11:00:00Z"), rrule: "FREQ=WEEKLY;BYDAY=SU", description: "Ligne 1\nLigne 2" }]);
    expect(ics).toContain("BEGIN:VCALENDAR"); expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=SU"); expect(ics).toContain("SUMMARY:Point\\, hebdo\; bilan");
    expect(ics).toContain("DTSTART:20261206T100000Z"); expect(ics).toContain("DESCRIPTION:Ligne 1\\nLigne 2"); expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
