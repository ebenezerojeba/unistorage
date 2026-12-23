import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "ss_session";
const PROTECTED = ["/customer", "/provider", "/admin", "/account", "/checkout"];
// Endpoints called by third parties (signed separately) are exempt from the origin check.
const ORIGIN_EXEMPT = ["/api/webhooks/", "/api/cron/"];

/**
 * Optimistic checks only. Real authorization happens server-side in every
 * page and route handler (role & status are loaded from the database).
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // CSRF defence-in-depth: state-changing API calls must come from our own origin.
  if (pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    if (!ORIGIN_EXEMPT.some((p) => pathname.startsWith(p))) {
      const origin = req.headers.get("origin");
      // Browsers label every request; "cross-site" is never one of our own pages.
      const crossSite = req.headers.get("sec-fetch-site") === "cross-site";
      if ((origin && origin !== req.nextUrl.origin) || crossSite) {
        return NextResponse.json({ error: { code: "FORBIDDEN", message: "Cross-origin request blocked" } }, { status: 403 });
      }
    }
    return NextResponse.next();
  }

  if (PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !req.cookies.has(SESSION_COOKIE)) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
