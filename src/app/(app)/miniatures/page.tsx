import { requirePagePermission } from "@/lib/auth/session";
import { ThumbnailStudio } from "./studio";

export const metadata = { title: "Miniatures" };

export default async function ThumbnailsPage() {
  await requirePagePermission("ressources.voir");
  return <ThumbnailStudio />;
}
