import { requireUser } from "@/lib/auth/session";
import { getReminders } from "@/lib/reminders";
import { listUsers } from "@/lib/queries";
import { can } from "@/lib/auth/permissions";
import { loadAgendaEvents } from "@/lib/agenda";
import { addDaysISO, todayISO } from "@/lib/dates";
import { RemindersView } from "./reminders-view";

export const metadata = { title: "À ne pas oublier" };

export default async function Page() {
  const user = await requireUser();
  const [reminders, users, agenda] = await Promise.all([getReminders(user), listUsers(), loadAgendaEvents(addDaysISO(todayISO(), -45), addDaysISO(todayISO(), 200))]);
  return <RemindersView reminders={reminders} users={users.map((u) => ({ id: u.id, label: u.name }))} meId={user.id} agenda={agenda} canEdit={can(user, "calendrier.modifier")} />;
}
