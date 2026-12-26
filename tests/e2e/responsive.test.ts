/**
 * Responsive checks in a real browser (Chrome, Edge or Chromium, via
 * playwright-core): every main page at phone, tablet and desktop widths must
 * load without errors, show its heading and never scroll sideways. Wide
 * tables may scroll inside their own container; the page itself must not.
 * Screenshots go to tests/e2e/.artifacts/screens for a human look.
 *
 * Uses E2E_BROWSER_PATH if set, else a locally installed Chrome/Edge/Chromium.
 * Skipped (with a message) when no browser is found.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright-core";
import { ctx } from "./http";

const CANDIDATES = [
  process.env.E2E_BROWSER_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((p): p is string => !!p);
const executablePath = CANDIDATES.find((p) => fs.existsSync(p)) ?? (fs.existsSync(chromium.executablePath()) ? chromium.executablePath() : undefined);
if (!executablePath) console.warn("[e2e] No Chrome/Edge/Chromium found; responsive tests skipped. Set E2E_BROWSER_PATH or run `npx playwright-core install chromium`.");

const VIEWPORTS = [
  { name: "phone", width: 360, height: 740 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];
const shots = path.resolve("tests/e2e/.artifacts/screens");

type Role = "anon" | "customer" | "provider" | "admin";
const PAGES: Record<Role, (fx: ReturnType<typeof ctx>["fixtures"]) => string[]> = {
  anon: (fx) => ["/", "/search?q=lagos", `/storage/${fx.slug}`, "/login", "/register", "/become-a-provider", "/privacy"],
  customer: (fx) => ["/customer", "/customer/bookings", `/customer/bookings/${fx.bookingId}`, "/customer/inventory", "/customer/payments", "/customer/disputes", "/assistant", "/account", `/checkout?listing=${fx.listingId}&items=${fx.suitcasePlan}:1&unit=monthly&count=1&start=${new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)}&fulfilment=pickup&billing=upfront`],
  provider: (fx) => ["/provider", "/provider/bookings", `/provider/bookings/${fx.bookingId}`, "/provider/inventory", "/provider/listings", "/provider/earnings", "/provider/collections", "/provider/assistant"],
  admin: (fx) => ["/admin", "/admin/bookings", `/admin/bookings/${fx.bookingId}`, "/admin/payments", "/admin/users", "/admin/providers", "/admin/listings", "/admin/settlements", "/admin/disputes", "/admin/logistics", "/admin/audit-logs", "/admin/ai", "/admin/settings"],
};

let browser: Browser;
beforeAll(async () => {
  if (!executablePath) return;
  fs.rmSync(shots, { recursive: true, force: true });
  fs.mkdirSync(shots, { recursive: true });
  browser = await chromium.launch({ executablePath, headless: true });
});
afterAll(async () => {
  await browser?.close();
});

function sessionFor(role: Role) {
  const s = ctx().sessions;
  return role === "customer" ? s.customer : role === "provider" ? s.providerA : role === "admin" ? s.admin : undefined;
}

describe.skipIf(!executablePath)("responsive layout", () => {
  for (const role of ["anon", "customer", "provider", "admin"] as Role[]) {
    it(`${role} pages fit phone, tablet and desktop screens`, async () => {
      const { baseUrl, fixtures } = ctx();
      const problems: string[] = [];
      for (const vp of VIEWPORTS) {
        // Reduced motion: scroll-triggered reveals would otherwise be mid-animation in a full-page
        // screenshot, and it proves every section is visible for visitors who turn motion off.
        const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: vp.name === "phone", hasTouch: vp.name !== "desktop", reducedMotion: "reduce" });
        const session = sessionFor(role);
        if (session) await context.addCookies([{ name: "ss_session", value: session, domain: "localhost", path: "/", httpOnly: true, secure: true, sameSite: "Lax" }]);
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        for (const p of PAGES[role](fixtures)) {
          errors.length = 0;
          const res = await page.goto(baseUrl + p, { waitUntil: "networkidle" });
          const where = `${role} ${vp.name} ${p}`;
          if (!res || res.status() >= 400) problems.push(`${where}: HTTP ${res?.status()}`);
          if (new URL(page.url()).pathname === "/login" && role !== "anon") problems.push(`${where}: bounced to login`);
          const layout = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            const sideways = document.documentElement.scrollWidth - vw;
            const scrollParent = (el: Element | null): boolean => {
              for (let e = el?.parentElement; e && e !== document.body; e = e.parentElement) {
                const o = getComputedStyle(e).overflowX;
                if (o === "auto" || o === "scroll" || o === "hidden") return true;
              }
              return false;
            };
            const culprits = sideways > 1
              ? [...document.querySelectorAll("body *")]
                  .filter((el) => el.getBoundingClientRect().right > vw + 1 && !scrollParent(el))
                  .slice(0, 5)
                  .map((el) => `${el.tagName.toLowerCase()}.${(el.getAttribute("class") ?? "").split(" ").slice(0, 3).join(".")}`)
              : [];
            const h1 = document.querySelector("h1");
            const r = h1?.getBoundingClientRect();
            return { sideways, culprits, heading: !!h1 && !!r && r.width > 0 && r.height > 0 };
          });
          if (layout.sideways > 1) problems.push(`${where}: page scrolls sideways by ${layout.sideways}px (${layout.culprits.join(", ")})`);
          if (!layout.heading) problems.push(`${where}: no visible h1`);
          if (errors.length) problems.push(`${where}: script errors: ${errors.join(" | ").slice(0, 300)}`);
          const name = `${role}-${vp.name}-${p.split("?")[0]!.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home"}.png`;
          await page.screenshot({ path: path.join(shots, name), fullPage: vp.name === "phone" });
        }
        await context.close();
      }
      expect(problems).toEqual([]);
    }, 600_000); // dozens of full page loads; slow machines need minutes
  }
});
