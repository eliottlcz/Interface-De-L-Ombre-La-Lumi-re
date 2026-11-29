import { describe, expect, it } from "vitest";
import { computeBalance, type CalcTx } from "@/lib/finance-calc";

const dep = (amountCents: number | null, paidBy: CalcTx["paidBy"], forWhom: string = "commun", pct = 50): CalcTx => ({ type: "depense", amountCents, paidBy, forWhom, eliottSharePct: pct });

describe("répartition des dépenses", () => {
  it("dépense commune payée par Eliott : Arthur doit sa moitié", () => {
    const b = computeBalance([dep(10000, "eliott")]);
    expect(b.paid).toEqual({ eliott: 10000, arthur: 0 });
    expect(b.owes).toEqual({ from: "arthur", to: "eliott", cents: 5000 });
    expect(b.communTotal).toBe(10000);
  });
  it("dépenses communes croisées : la dette est la différence, jamais la somme", () => {
    const b = computeBalance([dep(10000, "eliott"), dep(4000, "arthur")]);
    // Eliott a avancé 100, Arthur 40 : chacun doit 70 → Arthur doit 30 à Eliott
    expect(b.owes).toEqual({ from: "arthur", to: "eliott", cents: 3000 });
  });
  it("avance pour le compte de l'autre : remboursement intégral dû", () => {
    const b = computeBalance([dep(8000, "eliott", "arthur")]);
    expect(b.owes).toEqual({ from: "arthur", to: "eliott", cents: 8000 });
    expect(b.advancesForOther).toEqual({ eliott: 8000, arthur: 0 });
  });
  it("dépense personnelle payée par soi-même : aucune dette", () => {
    expect(computeBalance([dep(5000, "arthur", "arthur")]).owes).toBeNull();
  });
  it("caisse de la société : comptée comme commune mais sans dette entre associés", () => {
    const b = computeBalance([dep(20000, "commun")]);
    expect(b.owes).toBeNull(); expect(b.societeTotal).toBe(20000); expect(b.communTotal).toBe(20000);
  });
  it("part d'Eliott configurable (70/30)", () => {
    const b = computeBalance([dep(10000, "eliott", "commun", 70)]);
    expect(b.owes).toEqual({ from: "arthur", to: "eliott", cents: 3000 });
  });
  it("un remboursement réduit la dette, un remboursement complet la solde", () => {
    const base = [dep(10000, "eliott")];
    const part = computeBalance([...base, { type: "remboursement", amountCents: 2000, paidBy: "arthur", forWhom: "eliott", eliottSharePct: 50 }]);
    expect(part.owes).toEqual({ from: "arthur", to: "eliott", cents: 3000 });
    const tout = computeBalance([...base, { type: "remboursement", amountCents: 5000, paidBy: "arthur", forWhom: "eliott", eliottSharePct: 50 }]);
    expect(tout.owes).toBeNull();
  });
  it("trop remboursé : la dette s'inverse", () => {
    const b = computeBalance([dep(10000, "eliott"), { type: "remboursement", amountCents: 6000, paidBy: "arthur", forWhom: "eliott", eliottSharePct: 50 }]);
    expect(b.owes).toEqual({ from: "eliott", to: "arthur", cents: 1000 });
  });
  it("montant en attente ou payeur inconnu : exclus du calcul et signalés, jamais inventés", () => {
    const b = computeBalance([dep(null, "arthur"), dep(7000, null), dep(10000, "eliott")]);
    expect(b.pendingAmounts).toBe(1); expect(b.unknownPayer).toBe(1); expect(b.counted).toBe(1);
    expect(b.owes).toEqual({ from: "arthur", to: "eliott", cents: 5000 });
  });
  it("les recettes ne modifient pas la répartition", () => {
    const b = computeBalance([{ type: "recette", amountCents: 99999, paidBy: null, forWhom: "commun", eliottSharePct: 50 }]);
    expect(b.owes).toBeNull(); expect(b.counted).toBe(0);
  });
  it("le solde est toujours symétrique (la somme des soldes est nulle) et arrondi sans perte", () => {
    const b = computeBalance([dep(1001, "eliott"), dep(333, "arthur"), dep(777, "eliott", "arthur")]);
    expect(b.net.eliott + b.net.arthur).toBe(0);
    expect(b.share.eliott + b.share.arthur).toBe(b.paid.eliott + b.paid.arthur);
  });
});
