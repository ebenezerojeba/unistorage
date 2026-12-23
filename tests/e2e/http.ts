import { inject } from "vitest";

export const ctx = () => inject("e2e");

// Response bodies are whatever the API returned; tests assert on them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Res = { status: number; text: string; json: any; headers: Headers; location: string | null; cookies: string[] };

/**
 * A minimal browser-like client: one session cookie, same-origin Origin
 * header on writes (as a browser sends it), no redirect following.
 */
export function client(session?: string, opts: { ip?: string } = {}) {
  const { baseUrl } = ctx();
  let cookie = session;
  async function call(path: string, init: { method?: string; body?: unknown; raw?: string; headers?: Record<string, string>; origin?: string | null } = {}): Promise<Res> {
    const method = init.method ?? (init.body !== undefined || init.raw !== undefined ? "POST" : "GET");
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (init.body !== undefined || init.raw !== undefined) headers["Content-Type"] ??= "application/json";
    if (method !== "GET" && init.origin !== null) headers.Origin = init.origin ?? baseUrl;
    if (cookie) headers.Cookie = `ss_session=${cookie}`;
    if (opts.ip) headers["X-Forwarded-For"] = opts.ip;
    const res = await fetch(baseUrl + path, { method, headers, redirect: "manual", body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined) });
    const cookies = res.headers.getSetCookie();
    const s = cookies.find((c) => c.startsWith("ss_session="));
    if (s) cookie = /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(s) ? undefined : s.split(";")[0]!.slice(11);
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, text, json, headers: res.headers, location: res.headers.get("location"), cookies };
  }
  return { call, get session() {
    return cookie;
  } };
}

/** Lagos calendar date n days from today, YYYY-MM-DD. */
export function lagosDay(n = 0) {
  return new Date(Date.parse(new Date(Date.now() + 3600_000).toISOString().slice(0, 10) + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
}
