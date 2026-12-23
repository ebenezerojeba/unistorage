import "server-only";
import type { ClientSession } from "mongoose";
import { connectDB } from "@/lib/db";
import { env } from "@/lib/env";
import { sendEmail } from "@/lib/email";
import { runAfterResponse } from "@/lib/background";
import { User } from "@/modules/user/model";
import { Notification } from "./model";

type NotifyInput = { userId: string; type: string; title: string; body: string; link?: string; email?: boolean };

/** Create an in-app notification and (optionally) email it. Never throws on delivery failure. */
export async function notify(input: NotifyInput, session?: ClientSession) {
  await connectDB();
  const [n] = await Notification.create([{ user: input.userId, type: input.type, title: input.title, body: input.body, link: input.link }], session ? { session } : undefined);
  if (input.email !== false) {
    // Email is sent outside any transaction; it's a side-effect, not state.
    runAfterResponse("notify-email", async () => {
      const user = await User.findById(input.userId).select("email name").lean();
      if (!user) return;
      const link = input.link ? `\n\nView: ${env.appUrl}${input.link}` : "";
      const res = await sendEmail({ to: user.email, subject: input.title, text: `Hi ${user.name.split(" ")[0]},\n\n${input.body}${link}\n\n— STORESPACE` });
      if (res.sent) await Notification.updateOne({ _id: n!._id }, { emailedAt: new Date() });
    });
  }
  return n;
}

export async function notifyAdmins(input: Omit<NotifyInput, "userId">) {
  const admins = await User.find({ role: "admin", status: "active" }).select("_id").lean();
  await Promise.all(admins.map((a) => notify({ ...input, userId: a._id.toString() })));
}

export async function listNotifications(userId: string, limit = 30) {
  await connectDB();
  return Notification.find({ user: userId }).sort({ createdAt: -1 }).limit(limit).lean();
}

export async function unreadCount(userId: string) {
  await connectDB();
  return Notification.countDocuments({ user: userId, readAt: null });
}

export async function markRead(userId: string, ids?: string[]) {
  await connectDB();
  await Notification.updateMany({ user: userId, readAt: null, ...(ids ? { _id: { $in: ids } } : {}) }, { readAt: new Date() });
}
