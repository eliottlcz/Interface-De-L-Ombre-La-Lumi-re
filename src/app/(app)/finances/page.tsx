import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { db, schema as s } from "@/lib/db";
import { listAttachments, listEpisodeOptions, listUsers, episodeLabel } from "@/lib/queries";
import { FinanceView, type Tx } from "./finance-view";
import type { FinanceDocRow } from "./finance-docs-panel";

export const metadata = { title: "Finances" };

export default async function FinancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePagePermission("finances.voir");
  const sp = await searchParams;
  const [rows, episodes, fileCounts, docRows, users] = await Promise.all([
    db.select({ t: s.transactions, ownerName: s.users.name, episodeTitle: s.episodes.title }).from(s.transactions)
      .leftJoin(s.users, eq(s.users.id, s.transactions.ownerId)).leftJoin(s.episodes, eq(s.episodes.id, s.transactions.episodeId)).orderBy(sql`${s.transactions.date} desc nulls first`, desc(s.transactions.createdAt)),
    listEpisodeOptions(),
    db.select({ id: s.attachments.entityId, n: sql<number>`count(*)::int` }).from(s.attachments).where(eq(s.attachments.entityType, "transaction")).groupBy(s.attachments.entityId),
    db.select({ d: s.financeDocuments, ownerName: s.users.name }).from(s.financeDocuments).leftJoin(s.users, eq(s.users.id, s.financeDocuments.ownerId)).orderBy(desc(s.financeDocuments.createdAt)),
    listUsers(),
  ]);
  const docFiles = docRows.length ? await db.select({ id: s.attachments.id, entityId: s.attachments.entityId, filename: s.attachments.filename, url: s.attachments.url, size: s.attachments.size, mimeType: s.attachments.mimeType, createdAt: s.attachments.createdAt, uploadedBy: s.users.name })
    .from(s.attachments).leftJoin(s.users, eq(s.users.id, s.attachments.uploadedBy)).where(and(eq(s.attachments.entityType, "finance_doc"), inArray(s.attachments.entityId, docRows.map((r) => r.d.id)))) : [];
  const addedByIds = [...new Set(docRows.map((r) => r.d.addedBy).filter(Boolean) as string[])];
  const addedByNames = new Map(users.filter((u) => addedByIds.includes(u.id)).map((u) => [u.id, u.name]));
  const docs: FinanceDocRow[] = docRows.map(({ d, ownerName }) => ({
    id: d.id, title: d.title, kind: d.kind, status: d.status, ownerId: d.ownerId, ownerName, dueDate: d.dueDate, note: d.note, createdAt: d.createdAt.toISOString(),
    addedAt: d.addedAt?.toISOString() ?? null, addedByName: d.addedBy ? addedByNames.get(d.addedBy) ?? null : null,
    files: docFiles.filter((f) => f.entityId === d.id).map((f) => ({ id: f.id, filename: f.filename, url: f.url, size: f.size, mimeType: f.mimeType, hasFile: !f.url, createdAt: f.createdAt.toISOString(), uploadedBy: f.uploadedBy })),
  }));
  const files = new Map(fileCounts.map((f) => [f.id, f.n]));
  const txs: Tx[] = rows.map(({ t, ownerName, episodeTitle }) => ({
    id: t.id, type: t.type, date: t.date, amountCents: t.amountCents, amountPending: t.amountPending, category: t.category,
    paidBy: t.paidBy as Tx["paidBy"], forWhom: t.forWhom as Tx["forWhom"], eliottSharePct: t.eliottSharePct,
    ownerId: t.ownerId, ownerName, description: t.description, episodeId: t.episodeId, episodeTitle, status: t.status, dueDate: t.dueDate, files: files.get(t.id) ?? 0,
  }));
  const openId = sp.op && txs.some((t) => t.id === sp.op) ? sp.op : null;
  return <FinanceView txs={txs} docs={docs} users={users.map((u) => ({ id: u.id, label: u.name }))} openDoc={sp.doc ?? null} episodes={episodes.map((e) => ({ id: e.id, label: episodeLabel(e) }))}
    canEdit={can(user, "finances.modifier")} canExport={can(user, "exports.faire")}
    openId={openId} openFiles={openId ? await listAttachments("transaction", openId) : []} initialCreate={sp.nouveau === "depense" || sp.nouveau === "recette" || sp.nouveau === "remboursement" ? sp.nouveau : null} />;
}
