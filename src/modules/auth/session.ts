import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isValidObjectId } from "mongoose";
import { connectDB } from "@/lib/db";
import { env } from "@/lib/env";
import { forbidden, unauthenticated } from "@/lib/errors";
import { User, type UserRole } from "@/modules/user/model";
import { ProviderProfile } from "@/modules/provider/model";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession, verifySession } from "./token";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
};

export async function createSession(user: { _id: { toString(): string }; sessionVersion: number }) {
  const token = await signSession({ sub: user._id.toString(), sv: user.sessionVersion }, env.authSecret);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * Resolve the current user from the session cookie. The role and status
 * always come from the database, never from the token or the client.
 * Memoized per request.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const claims = await verifySession(token, env.authSecret);
  if (!claims || !isValidObjectId(claims.sub)) return null;
  await connectDB();
  const user = await User.findById(claims.sub).select("name email phone role status sessionVersion").lean();
  if (!user || user.status !== "active" || user.sessionVersion !== claims.sv) return null;
  return { id: user._id.toString(), name: user.name, email: user.email, phone: user.phone ?? undefined, role: user.role };
});

/** For route handlers: throws 401/403. */
export async function requireUser(roles?: UserRole[]): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw unauthenticated();
  if (roles && !roles.includes(user.role)) throw forbidden();
  return user;
}

export async function requireAdmin() {
  return requireUser(["admin"]);
}

/**
 * For route handlers: the provider's profile. With `approved`, the provider must be verified.
 * `allowSuspended` is only for handing customers' belongings back: a suspension
 * must never trap someone's property.
 */
export async function requireProvider(opts: { approved?: boolean; allowSuspended?: boolean } = {}) {
  const user = await requireUser(["provider"]);
  const profile = await ProviderProfile.findOne({ user: user.id }).lean();
  if (!profile) throw forbidden("Complete your provider profile first");
  if (profile.status === "suspended") {
    if (opts.allowSuspended) return { user, profile };
    throw forbidden("Your provider account is suspended");
  }
  if (opts.approved && profile.status !== "approved") throw forbidden("Your provider account is awaiting verification");
  return { user, profile };
}

/** For pages: redirects instead of throwing. */
export async function requirePageUser(roles?: UserRole[], nextPath?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login${nextPath ? `?next=${encodeURIComponent(nextPath)}` : ""}`);
  if (roles && !roles.includes(user.role)) redirect(dashboardPath(user.role));
  return user;
}

export function dashboardPath(role: UserRole) {
  return role === "admin" ? "/admin" : role === "provider" ? "/provider" : "/customer";
}
