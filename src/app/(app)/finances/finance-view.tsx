"use client";
import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Download, Trash2, Scale, Receipt } from "lucide-react";
import { Badge, Button, Card, ConfirmButton, EmptyState, Field, Input, Modal, PageHeader, Select, Textarea, useAction, cx } from "@/components/ui";
import { BarsChart, LinesChart, RankBars } from "@/components/charts";
import { Attachments } from "@/components/attachments";
import { FinanceDocsPanel, type FinanceDocRow } from "./finance-docs-panel";
import { deleteTransaction, saveTransaction, type TxInputT } from "@/actions/finance";
import { EXPENSE_CATEGORIES, FOR_WHOM_LABEL, INCOME_CATEGORIES, PAYER_LABEL, TX_CATEGORIES } from "@/lib/labels";
import { computeBalance } from "@/lib/finance-calc";
import { euros, formatDate, todayISO } from "@/lib/dates";
import type { AttachmentView } from "@/lib/queries";

export type Tx = {
  id: string; type: "depense" | "recette" | "remboursement"; date: string | null; amountCents: number | null; amountPending: boolean; category: string;
  paidBy: "eliott" | "arthur" | "commun" | null; forWhom: "commun" | "eliott" | "arthur"; eliottSharePct: number;
  ownerId: string | null; ownerName: string | null; description: string; episodeId: string | null; episodeTitle: string | null;
  status: "regle" | "a_regler"; dueDate: string | null; files: number;
};
type Kind = "depense" | "recette" | "remboursement";
const cat = (k: string) => TX_CATEGORIES[k as keyof typeof TX_CATEGORIES] ?? k;
const eur0 = (cents: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(cents / 100);
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const known = (t: Tx) => t.amountCents !== null && t.date !== null;

export function FinanceView({ txs, docs, users, openDoc, episodes, canEdit, canExport, openId, openFiles, initialCreate }: {
  txs: Tx[]; docs: FinanceDocRow[]; users: { id: string; label: string }[]; openDoc: string | null; episodes: { id: string; label: string }[]; canEdit: boolean; canExport: boolean; openId: string | null; openFiles: AttachmentView[]; initialCreate: Kind | null;
}) {
  const router = useRouter(); const pathname = usePathname(); const sp = useSearchParams();
  const years = [...new Set([todayISO().slice(0, 4), ...txs.filter((t) => t.date).map((t) => t.date!.slice(0, 4))])].sort().reverse();
  const [year, setYear] = useState(years[0]);
  const [type, setType] = useState(""); const [category, setCategory] = useState(""); const [payer, setPayer] = useState(""); const [project, setProject] = useState("");
  const [creating, setCreating] = useState<Kind | null>(canEdit ? initialCreate : null);
  const current = openId ? txs.find((t) => t.id === openId) ?? null : null;
  const setOp = (id: string | null) => { const p = new URLSearchParams(sp.toString()); if (id) p.set("op", id); else p.delete("op"); p.delete("nouveau"); router.replace(`${pathname}?${p}`, { scroll: false }); };

  const inYear = useMemo(() => txs.filter((t) => year === "tout" || !t.date || t.date.startsWith(year)), [txs, year]);
  const list = inYear.filter((t) => (!type || t.type === type) && (!category || t.category === category) && (!payer || (payer === "?" ? !t.paidBy && t.type !== "recette" : t.paidBy === payer)) && (!project || t.episodeId === project));
  const sum = (arr: Tx[], ty: Tx["type"]) => arr.filter((t) => t.type === ty && t.amountCents !== null).reduce((a, t) => a + t.amountCents!, 0);
  const dep = sum(inYear, "depense"), rec = sum(inYear, "recette");
  const pending = txs.filter((t) => t.status === "a_regler" && t.amountCents !== null);
  const enAttente = txs.filter((t) => t.amountCents === null).length;
  const bal = useMemo(() => computeBalance(txs), [txs]);

  const monthly = Array.from({ length: 12 }, (_, i) => {
    const m = String(i + 1).padStart(2, "0");
    const arr = inYear.filter((t) => t.date && t.date.slice(5, 7) === m);
    return { mois: MONTHS[i], recettes: sum(arr, "recette") / 100, depenses: sum(arr, "depense") / 100 };
  });
  let acc = 0;
  const evolution = txs.filter((t) => known(t) && t.type !== "remboursement").sort((a, b) => a.date!.localeCompare(b.date!)).map((t) => { acc += (t.type === "recette" ? 1 : -1) * t.amountCents!; return { date: formatDate(t.date, { day: "numeric", month: "short", year: "2-digit" }), solde: acc / 100 }; });
  const byCat = EXPENSE_CATEGORIES.map((k) => ({ label: cat(k), value: inYear.filter((t) => t.type === "depense" && t.category === k && t.amountCents !== null).reduce((a, t) => a + t.amountCents!, 0) })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const byEp = Object.values(inYear.filter((t) => t.type === "depense" && t.episodeId && t.amountCents !== null).reduce<Record<string, { label: string; value: number; href: string }>>((m, t) => {
    m[t.episodeId!] ??= { label: t.episodeTitle ?? "—", value: 0, href: `/production/${t.episodeId}` }; m[t.episodeId!].value += t.amountCents!; return m;
  }, {})).sort((a, b) => b.value - a.value);
  // Projets : total et lignes encore sans montant
  const projets = episodes.map((e) => { const rows = txs.filter((t) => t.episodeId === e.id && t.type === "depense"); return { ...e, rows, total: rows.reduce((a, t) => a + (t.amountCents ?? 0), 0), enAttente: rows.filter((t) => t.amountCents === null).length, factures: rows.reduce((a, t) => a + t.files, 0) }; }).filter((p) => p.rows.length > 0);

  return (
    <div>
      <PageHeader eyebrow="Finances" title="Les coulisses du budget"
        description="Dépenses, recettes, répartition entre associés et justificatifs. Un montant inconnu reste « en attente » : rien n'est jamais inventé."
        actions={<>
          {canExport && <><a href="/api/export/finances?format=csv" className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong px-4 text-sm hover:border-gold"><Download className="size-4" />CSV</a>
            <a href="/api/export/finances?format=xlsx" className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong px-4 text-sm hover:border-gold"><Download className="size-4" />Excel</a></>}
          {canEdit && <><Button onClick={() => setCreating("recette")}><Plus className="size-4" />Recette</Button><Button variant="gold" onClick={() => setCreating("depense")}><Plus className="size-4" />Dépense</Button></>}
        </>} />

      <FinanceDocsPanel docs={docs} users={users} canEdit={canEdit} openId={openDoc} />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Select value={year} onChange={(e) => setYear(e.target.value)} className="h-10 w-auto" aria-label="Année">{years.map((y) => <option key={y} value={y}>{y}</option>)}<option value="tout">Toutes les années</option></Select>
        {enAttente > 0 && <Badge tone="gold">{enAttente} montant{enAttente > 1 ? "s" : ""} en attente de renseignement</Badge>}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Dépenses", eur0(dep), ""], ["Recettes", eur0(rec), ""], ["Solde", eur0(rec - dep), rec - dep < 0 ? "text-alert" : "text-gold"], ["À régler", eur0(pending.reduce((a, t) => a + t.amountCents!, 0)), pending.length ? "text-gold" : ""]].map(([l, v, c]) => (
          <Card key={l} className="p-4"><div className="eyebrow">{l}</div><div className={cx("display mt-2 text-2xl md:text-3xl", c)}>{v}</div></Card>
        ))}
      </div>

      <Card className="mb-6 p-5" aria-label="Répartition entre associés">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><div className="eyebrow">Eliott &amp; Arthur</div><h2 className="display text-xl">Répartition des dépenses</h2></div>
          {canEdit && <Button size="sm" onClick={() => setCreating("remboursement")}><Scale className="size-4" />Enregistrer un remboursement</Button>}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[["Dépensé par Eliott", bal.paid.eliott], ["Dépensé par Arthur", bal.paid.arthur], ["Dépenses communes", bal.communTotal], ["Réglé par la caisse commune", bal.societeTotal]].map(([l, v]) => (
            <div key={l as string} className="rounded-xl border border-line bg-night p-3"><div className="text-xs text-muted">{l}</div><div className="display mt-1 text-xl">{eur0(v as number)}</div></div>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-night p-3"><div className="text-xs text-muted">Avancé par Eliott pour Arthur</div><div className="mt-1 font-semibold">{eur0(bal.advancesForOther.eliott)}</div></div>
          <div className="rounded-xl border border-line bg-night p-3"><div className="text-xs text-muted">Avancé par Arthur pour Eliott</div><div className="mt-1 font-semibold">{eur0(bal.advancesForOther.arthur)}</div></div>
          <div className="rounded-xl border border-line bg-night p-3"><div className="text-xs text-muted">Remboursements déjà versés</div><div className="mt-1 font-semibold">{eur0(bal.reimbursed.eliott + bal.reimbursed.arthur)}</div></div>
        </div>
        <div className={cx("mt-4 rounded-xl border p-4 text-center", bal.owes ? "border-gold/40 bg-gold/10" : "border-line bg-night")} data-testid="solde-associes">
          {bal.owes
            ? <><div className="text-sm text-soft">Solde final entre les associés</div><div className="display mt-1 text-2xl"><span className="text-gold">{bal.owes.from === "arthur" ? "Arthur" : "Eliott"}</span> doit <span className="text-gold">{euros(bal.owes.cents)}</span> à {bal.owes.to === "arthur" ? "Arthur" : "Eliott"}</div></>
            : <><div className="text-sm text-soft">Solde final entre les associés</div><div className="display mt-1 text-2xl">{bal.counted > 0 ? "Les comptes sont à l'équilibre" : "Aucune dépense à répartir pour l'instant"}</div></>}
          {(bal.pendingAmounts > 0 || bal.unknownPayer > 0) && (
            <p className="mt-2 text-xs text-muted">Non compté : {bal.pendingAmounts > 0 ? `${bal.pendingAmounts} ligne(s) sans montant` : ""}{bal.pendingAmounts > 0 && bal.unknownPayer > 0 ? " · " : ""}{bal.unknownPayer > 0 ? `${bal.unknownPayer} ligne(s) sans payeur` : ""}. Le calcul se mettra à jour dès qu&apos;elles seront renseignées.</p>
          )}
          <p className="mt-2 text-[11px] text-muted">Chaque ligne est comptée une seule fois. Dépense commune : partagée selon la part d&apos;Eliott (50 % par défaut, modifiable par ligne).</p>
        </div>
      </Card>

      {projets.length > 0 && (
        <Card className="mb-6 p-5">
          <div className="mb-3"><div className="eyebrow">Par projet</div><h2 className="display text-xl">Coût des productions</h2></div>
          <div className="flex flex-col gap-2">
            {projets.map((p) => (
              <button key={p.id} onClick={() => { setProject(p.id); setType("depense"); }} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-night px-4 py-3 text-left hover:border-gold">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.label}</span><span className="block text-xs text-muted">{p.rows.length} ligne(s) · {p.factures} facture(s) jointe(s)</span></span>
                {p.enAttente > 0 && <Badge tone="gold">{p.enAttente} montant(s) à renseigner</Badge>}
                <span className="tabular-nums font-semibold">{p.total > 0 ? euros(p.total) : "—"}{p.enAttente > 0 && p.total > 0 ? " + à venir" : ""}</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {txs.some(known) && (
        <div className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card className="p-5"><BarsChart title="Dépenses et recettes mensuelles" subtitle={year === "tout" ? "Toutes années confondues" : year} data={monthly} xKey="mois" series={[{ key: "recettes", label: "Recettes" }, { key: "depenses", label: "Dépenses" }]} format={(n) => `${Math.round(n).toLocaleString("fr-FR")} €`} /></Card>
          <Card className="p-5"><LinesChart title="Évolution financière" subtitle="Solde cumulé des opérations au montant connu" data={evolution} xKey="date" series={[{ key: "solde", label: "Solde" }]} format={(n) => `${Math.round(n).toLocaleString("fr-FR")} €`} /></Card>
          <Card className="p-5"><RankBars title="Répartition des dépenses par catégorie" rows={byCat} format={eur0} /></Card>
          <Card className="p-5"><RankBars title="Dépenses par épisode" rows={byEp} format={eur0} empty="Associez des dépenses à un épisode pour connaître son coût." /></Card>
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-2">
        <Select value={type} onChange={(e) => { setType(e.target.value); setCategory(""); }} className="h-10 w-auto" aria-label="Type"><option value="">Toutes les opérations</option><option value="depense">Dépenses</option><option value="recette">Recettes</option><option value="remboursement">Remboursements</option></Select>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-auto" aria-label="Catégorie"><option value="">Toutes catégories</option>{(type === "recette" ? INCOME_CATEGORIES : type === "depense" ? EXPENSE_CATEGORIES : [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]).map((k) => <option key={k} value={k}>{cat(k)}</option>)}</Select>
        <Select value={payer} onChange={(e) => setPayer(e.target.value)} className="h-10 w-auto" aria-label="Payeur"><option value="">Tous payeurs</option><option value="eliott">Payé par Eliott</option><option value="arthur">Payé par Arthur</option><option value="commun">Caisse commune</option><option value="?">Payeur à renseigner</option></Select>
        <Select value={project} onChange={(e) => setProject(e.target.value)} className="h-10 w-auto" aria-label="Projet"><option value="">Tous projets</option>{episodes.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</Select>
      </div>
      {list.length === 0 ? <EmptyState title="Aucune opération" action={canEdit && <Button variant="gold" onClick={() => setCreating("depense")}>Ajouter une dépense</Button>}>Studio, matériel, abonnements, déplacements… tout se note ici.</EmptyState> : (
        <Card className="overflow-hidden">
          {list.map((t) => (
            <button key={t.id} onClick={() => setOp(t.id)} className="flex w-full items-center gap-3 border-b border-line/60 px-4 py-3 text-left last:border-0 hover:bg-panel-2">
              <span className="w-16 shrink-0 text-xs text-muted sm:w-20">{t.date ? formatDate(t.date, { day: "numeric", month: "short" }) : "Date ?"}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm">{t.description}</span>
                <span className="block truncate text-xs text-muted">{cat(t.category)}{t.episodeTitle ? ` · ${t.episodeTitle}` : ""}{t.type !== "recette" ? ` · payé par ${t.paidBy ? PAYER_LABEL[t.paidBy].replace(" (société)", "") : "— à renseigner"}` : ""}{t.type === "depense" && t.forWhom !== "commun" ? ` · pour ${FOR_WHOM_LABEL[t.forWhom]}` : ""}</span></span>
              {t.files > 0 && <span className="inline-flex items-center gap-1 text-xs text-muted" title="Justificatifs joints"><Receipt className="size-3.5" />{t.files}</span>}
              {t.status === "a_regler" && <Badge tone="gold">À régler{t.dueDate ? ` · ${formatDate(t.dueDate, { day: "numeric", month: "short" })}` : ""}</Badge>}
              {t.amountCents === null
                ? <Badge tone="gold">Montant en attente</Badge>
                : <span className={cx("shrink-0 tabular-nums text-sm font-semibold", t.type === "recette" ? "text-gold" : "text-cream")}>{t.type === "recette" ? "+" : "−"}{euros(t.amountCents)}</span>}
            </button>
          ))}
        </Card>
      )}

      <Modal open={creating !== null} onClose={() => setCreating(null)} title={creating === "recette" ? "Nouvelle recette" : creating === "remboursement" ? "Remboursement entre associés" : "Nouvelle dépense"}>
        {creating && <TxForm init={null} type={creating} episodes={episodes} onDone={(id) => { setCreating(null); if (id) setOp(id); }} />}
      </Modal>
      <Modal open={current !== null} onClose={() => setOp(null)} title={current?.type === "recette" ? "Recette" : current?.type === "remboursement" ? "Remboursement" : "Dépense"}>
        {current && (
          <div className="flex flex-col gap-6">
            {canEdit ? <TxForm init={current} type={current.type} episodes={episodes} onDone={() => setOp(null)} /> : <p>{current.description} — {current.amountCents === null ? "montant en attente" : euros(current.amountCents)}</p>}
            <div><div className="eyebrow mb-2">Factures et justificatifs</div>
              <Attachments entityType="transaction" entityId={current.id} items={openFiles} canEdit={canEdit} addLabel="Ajouter une facture" accept="image/*,application/pdf,.pdf" emptyLabel="Aucune facture jointe pour l'instant." />
              <p className="mt-1 text-[11px] text-muted">Depuis un iPhone ou un iPad : photothèque, appareil photo ou Fichiers. Depuis un ordinateur : tout fichier image ou PDF.</p></div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function TxForm({ init, type, episodes, onDone }: { init: Tx | null; type: Kind; episodes: { id: string; label: string }[]; onDone: (id?: string) => void }) {
  const { pending, exec } = useAction();
  const cats = type === "depense" ? EXPENSE_CATEGORIES : type === "recette" ? INCOME_CATEGORIES : (["remboursement"] as const);
  const [v, setV] = useState({
    type, date: init?.date ?? (init ? "" : todayISO()), amount: init?.amountCents != null ? String(init.amountCents / 100).replace(".", ",") : "", amountPending: init?.amountPending ?? false,
    category: init?.category ?? cats[0], paidBy: init?.paidBy ?? (type === "remboursement" ? "arthur" : ""), forWhom: init?.forWhom ?? (type === "remboursement" ? "eliott" : "commun"), eliottSharePct: String(init?.eliottSharePct ?? 50),
    description: init?.description ?? "", episodeId: init?.episodeId ?? "", status: init?.status ?? "regle", dueDate: init?.dueDate ?? "",
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const partage = type === "depense" && v.forWhom === "commun" && (v.paidBy === "eliott" || v.paidBy === "arthur");
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); let id: string | undefined; exec(async () => { const r = await saveTransaction(init?.id ?? null, v as unknown as TxInputT); if (r.ok && "data" in r) id = r.data as string; return r; }, { onSuccess: () => onDone(init ? undefined : id) }); }}>
      <Field label="Montant (€)" required={!v.amountPending}>
        <Input inputMode="decimal" value={v.amountPending ? "" : v.amount} onChange={set("amount")} placeholder={v.amountPending ? "En attente" : "0,00"} disabled={v.amountPending} required={!v.amountPending} />
      </Field>
      <Field label="Date" required={!v.amountPending}><Input type="date" value={v.date} onChange={set("date")} required={!v.amountPending} /></Field>
      {type === "depense" && (
        <label className="flex items-center gap-2 text-sm text-soft sm:col-span-2"><input type="checkbox" checked={v.amountPending} onChange={(e) => setV({ ...v, amountPending: e.target.checked })} className="size-4 accent-[#dfc662]" />Montant en attente (pas encore connu) — aucun chiffre n&apos;est inventé</label>
      )}
      <Field label="Catégorie"><Select value={v.category} onChange={set("category")}>{cats.map((k) => <option key={k} value={k}>{cat(k)}</option>)}</Select></Field>
      {type !== "recette" && (
        <Field label={type === "remboursement" ? "Qui rembourse" : "Payé par"}>
          <Select value={v.paidBy} onChange={set("paidBy")}>
            {type !== "remboursement" && <option value="">À renseigner</option>}
            <option value="eliott">Eliott</option><option value="arthur">Arthur</option>{type === "depense" && <option value="commun">Caisse commune (société)</option>}
          </Select>
        </Field>
      )}
      {type !== "recette" && (
        <Field label={type === "remboursement" ? "Qui reçoit" : "Pour qui"}>
          <Select value={v.forWhom} onChange={set("forWhom")}>
            {type === "depense" && <option value="commun">Commun (les deux associés)</option>}
            <option value="eliott">Eliott</option><option value="arthur">Arthur</option>
          </Select>
        </Field>
      )}
      {partage && <Field label="Part d'Eliott (%)" hint="Le reste est à la charge d'Arthur."><Input inputMode="numeric" value={v.eliottSharePct} onChange={set("eliottSharePct")} /></Field>}
      <Field label="Description" required className="sm:col-span-2"><Textarea rows={2} value={v.description} onChange={set("description")} required /></Field>
      {type !== "remboursement" && <Field label="Projet (épisode)" className="sm:col-span-2"><Select value={v.episodeId} onChange={set("episodeId")}><option value="">—</option>{episodes.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</Select></Field>}
      {type !== "remboursement" && <Field label="Statut"><Select value={v.status} onChange={set("status")}><option value="regle">Réglé</option><option value="a_regler">À régler</option></Select></Field>}
      {type !== "remboursement" && v.status === "a_regler" && <Field label="Échéance"><Input type="date" value={v.dueDate} onChange={set("dueDate")} /></Field>}
      <div className="flex justify-between gap-2 sm:col-span-2">
        {init ? <ConfirmButton variant="ghost" message="Supprimer définitivement cette opération ?" onConfirm={() => exec(() => deleteTransaction(init.id), { onSuccess: () => onDone() })}><Trash2 className="size-4" /></ConfirmButton> : <span />}
        <span className="flex gap-2"><Button type="button" variant="ghost" onClick={() => onDone()}>Annuler</Button><Button type="submit" variant="gold" loading={pending}>Enregistrer</Button></span>
      </div>
      {!init && type !== "remboursement" && <p className="text-xs text-muted sm:col-span-2">Après l&apos;enregistrement, le bouton « Ajouter une facture » apparaît pour joindre le justificatif.</p>}
    </form>
  );
}
