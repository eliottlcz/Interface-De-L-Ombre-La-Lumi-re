import { desc, eq } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { db, schema as s } from "@/lib/db";
import { listUsers } from "@/lib/queries";
import { IdeasView } from "./ideas-view";

export const metadata = { title: "Idées du jour" };

export default async function IdeasPage({ searchParams }: { searchParams: Promise<{ idee?: string }> }) {
  const user = await requirePagePermission("idees.voir");
  const { idee } = await searchParams;
  const [rows, users] = await Promise.all([
    db.select({ i: s.teamIdeas, author: s.users.name }).from(s.teamIdeas).leftJoin(s.users, eq(s.users.id, s.teamIdeas.authorId)).orderBy(desc(s.teamIdeas.createdAt)).limit(500),
    listUsers(),
  ]);
  return <IdeasView
    ideas={rows.map(({ i, author }) => ({ id: i.id, title: i.title, description: i.description, category: i.category, authorId: i.authorId, authorName: author, createdAt: i.createdAt.toISOString() }))}
    focus={idee ?? null} meId={user.id} isAdmin={can(user, "utilisateurs.gerer")} canTask={can(user, "taches.modifier")}
    users={users.map((u) => ({ id: u.id, label: u.name }))} />;
}
