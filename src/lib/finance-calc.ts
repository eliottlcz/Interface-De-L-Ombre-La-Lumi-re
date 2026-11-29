/**
 * Répartition des dépenses entre les deux associés (fonctions pures, testées).
 *
 * Règles :
 *  - une ligne = une dépense = comptée UNE seule fois ;
 *  - seules les dépenses dont le montant ET le payeur sont connus entrent dans le calcul ;
 *  - une dépense commune est partagée selon la part d'Eliott (50 % par défaut), le reste revient à Arthur ;
 *  - une dépense « pour Eliott » ou « pour Arthur » est entièrement à la charge de cette personne ;
 *  - une dépense payée par la caisse de la société ne crée aucune dette entre associés ;
 *  - un remboursement (payeur → bénéficiaire) réduit d'autant la dette.
 */
export type Who = "eliott" | "arthur";
export type Payer = Who | "commun";
export type CalcTx = {
  type: "depense" | "recette" | "remboursement";
  amountCents: number | null; amountPending?: boolean;
  paidBy: Payer | null; forWhom: Payer | string;
  eliottSharePct: number;
};

export type Balance = {
  paid: Record<Who, number>;        // total réglé par chacun (dépenses)
  share: Record<Who, number>;       // part supportée par chacun
  communTotal: number;              // dépenses communes (quel que soit le payeur)
  societeTotal: number;             // dépenses réglées par la caisse de la société
  advancesForOther: Record<Who, number>; // avancé par X pour le compte de l'autre
  reimbursed: Record<Who, number>;  // remboursements versés par chacun
  net: Record<Who, number>;         // > 0 : doit recevoir ; < 0 : doit payer
  owes: { from: Who; to: Who; cents: number } | null;
  pendingAmounts: number;           // lignes sans montant (exclues du calcul)
  unknownPayer: number;             // lignes sans payeur (exclues du calcul)
  counted: number;                  // nombre de dépenses comptées
};

const other = (w: Who): Who => (w === "eliott" ? "arthur" : "eliott");

export function computeBalance(txs: CalcTx[]): Balance {
  const b: Balance = {
    paid: { eliott: 0, arthur: 0 }, share: { eliott: 0, arthur: 0 }, communTotal: 0, societeTotal: 0,
    advancesForOther: { eliott: 0, arthur: 0 }, reimbursed: { eliott: 0, arthur: 0 }, net: { eliott: 0, arthur: 0 },
    owes: null, pendingAmounts: 0, unknownPayer: 0, counted: 0,
  };
  for (const t of txs) {
    if (t.type === "recette") continue;
    if (t.amountCents === null || t.amountCents === undefined) { b.pendingAmounts++; continue; }
    const a = t.amountCents;
    if (t.type === "remboursement") {
      // paidBy = qui rembourse ; forWhom = qui reçoit
      if ((t.paidBy === "eliott" || t.paidBy === "arthur") && (t.forWhom === "eliott" || t.forWhom === "arthur") && t.paidBy !== t.forWhom) {
        b.reimbursed[t.paidBy] += a; b.net[t.paidBy] += a; b.net[t.forWhom] -= a;
      }
      continue;
    }
    // dépense
    if (t.forWhom === "commun") b.communTotal += a;
    if (!t.paidBy) { b.unknownPayer++; continue; }
    b.counted++;
    if (t.paidBy === "commun") { b.societeTotal += a; continue; }
    b.paid[t.paidBy] += a;
    const eShare = t.forWhom === "commun" ? Math.round((a * t.eliottSharePct) / 100) : t.forWhom === "eliott" ? a : 0;
    const aShare = a - eShare;
    b.share.eliott += eShare; b.share.arthur += aShare;
    b.net.eliott += (t.paidBy === "eliott" ? a : 0) - eShare;
    b.net.arthur += (t.paidBy === "arthur" ? a : 0) - aShare;
    if ((t.forWhom === "eliott" || t.forWhom === "arthur") && t.forWhom !== t.paidBy) b.advancesForOther[t.paidBy] += a;
  }
  const n = b.net.eliott; // net.arthur = −net.eliott
  if (n > 0) b.owes = { from: "arthur", to: "eliott", cents: n };
  else if (n < 0) b.owes = { from: "eliott", to: "arthur", cents: -n };
  return b;
}
export const otherWho = other;
