import Link from "next/link";
import { Bell } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { EmptyState } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { cn, formatDate } from "@/lib/utils";
import type { SessionUser } from "@/modules/auth/session";
import { listNotifications } from "@/modules/notification/service";

/** The signed-in user's notifications. Shared by every dashboard. */
export async function NotificationsView({ user }: { user: SessionUser }) {
  const notes = await listNotifications(user.id, 100);
  const unread = notes.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : "You're all caught up."}
        actions={
          unread > 0 ? (
            <ActionButton endpoint="/api/notifications/read" variant="outline" size="sm" successMessage="All notifications marked as read">
              Mark all as read
            </ActionButton>
          ) : undefined
        }
      />
      {notes.length === 0 ? (
        <EmptyState icon={Bell} title="No notifications yet" description="Updates about your bookings, payments and account will appear here." />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {notes.map((n) => (
            <li key={n._id.toString()} className={cn("flex gap-3 p-4", !n.readAt && "bg-secondary/40")}>
              <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-primary")} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {!n.readAt && <span className="sr-only">Unread: </span>}
                  {n.title}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{n.body}</p>
                <div className="mt-1.5 flex flex-wrap gap-3 text-xs text-muted-foreground">
                  <time dateTime={new Date(n.createdAt).toISOString()}>{formatDate(n.createdAt, true)}</time>
                  {n.link?.startsWith("/") && (
                    <Link href={n.link} className="text-primary hover:underline">
                      View details
                    </Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
