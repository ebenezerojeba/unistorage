import type { Metadata } from "next";
import { NotificationsView } from "@/components/shared/notifications-view";
import { requirePageUser } from "@/modules/auth/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requirePageUser(["customer"], "/customer/notifications");
  return <NotificationsView user={user} />;
}
