/**
 * End-to-end harness: an in-memory MongoDB replica set, a local Paystack
 * stand-in, seeded fixtures and the real production build (`next start`).
 * Run `npm run build` first. Everything is stopped on teardown; the server's
 * output is in tests/e2e/.artifacts/server.log.
 */
import { spawn, execSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import type { TestProject } from "vitest/node";
import { startPaystackStub } from "./paystack-stub";
import { startOpenAiStub } from "../helpers/openai-stub";
import { E2E_PASSWORD, seed, type Fixtures } from "./seed";

export type Sessions = Record<"admin" | "customer" | "other" | "providerA" | "providerB" | "providerSuspended", string> & { racers: string[] };
export type E2EContext = { baseUrl: string; stubUrl: string; openaiControlUrl: string; paystackSecret: string; cronSecret: string; fixtures: Fixtures; sessions: Sessions; mongoUri: string; password: string };

declare module "vitest" {
  export interface ProvidedContext {
    e2e: E2EContext;
  }
}

const root = fileURLToPath(new URL("../..", import.meta.url));
const PORT = Number(process.env.E2E_PORT ?? 3210);

/** Every variable named in .env.example or a local .env file, so the test server can blank them. */
const APP_ENV_KEYS = [".env.example", ".env", ".env.local", ".env.production", ".env.production.local"].flatMap((file) => {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return [];
  return [...fs.readFileSync(full, "utf8").matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((m) => m[1]);
});

async function waitFor(url: string, ms: number) {
  const until = Date.now() + ms;
  let last = "";
  while (Date.now() < until) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = String(e);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server didn't become healthy at ${url}: ${last}`);
}

async function login(baseUrl: string, email: string) {
  const r = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl, "X-Forwarded-For": "192.0.2.10" },
    body: JSON.stringify({ email, password: E2E_PASSWORD }),
  });
  if (r.status !== 200) throw new Error(`e2e login ${email} failed: ${r.status} ${await r.text()}`);
  const c = r.headers.getSetCookie().find((x) => x.startsWith("ss_session="));
  if (!c) throw new Error(`no session cookie for ${email}`);
  return c.split(";")[0]!.slice("ss_session=".length);
}

function stop(child: ChildProcess | undefined) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: "ignore" });
    } catch {
      /* already gone */
    }
  } else child.kill("SIGTERM");
}

export default async function setup(project: TestProject) {
  if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) throw new Error("No production build found. Run `npm run build` before `npm run test:e2e`.");
  const replSet = await MongoMemoryReplSet.create({ binary: { version: process.env.MONGOMS_VERSION ?? "7.0.14" }, replSet: { count: 1, storageEngine: "wiredTiger" }, instanceOpts: [{ launchTimeout: 60_000 }] }); // slow machines need longer than the 10 s default
  const mongoUri = replSet.getUri("storespace_e2e");
  const paystackSecret = "sk_test_e2e_" + randomBytes(6).toString("hex");
  const cronSecret = randomBytes(24).toString("hex");
  const stub = await startPaystackStub(paystackSecret);
  const openai = await startOpenAiStub();
  const fixtures = await seed(mongoUri);
  const baseUrl = `http://localhost:${PORT}`;

  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    NODE_ENV: "production",
    MONGODB_URI: mongoUri,
    AUTH_SECRET: randomBytes(48).toString("base64"),
    ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    PAYSTACK_SECRET_KEY: paystackSecret,
    PAYSTACK_BASE_URL: stub.url,
    CRON_SECRET: cronSecret,
    NEXT_PUBLIC_APP_URL: baseUrl,
    OPENAI_API_KEY: "sk-e2e-not-real",
    OPENAI_MODEL: "e2e-model",
    OPENAI_VISION_MODEL: "e2e-vision-model",
    OPENAI_BASE_URL: openai.url,
    AI_DAILY_REQUESTS_PER_USER: "20",
  };
  // Next.js fills any variable not already set from .env.local. Set every other app
  // variable to blank so a developer's real SMTP, Cloudinary or payment keys are never
  // used by the test server (an empty value counts as set and wins over the file).
  for (const key of new Set(APP_ENV_KEYS)) if (!(key in env)) env[key] = "";
  fs.mkdirSync(path.join(root, "tests/e2e/.artifacts"), { recursive: true });
  const log = fs.createWriteStream(path.join(root, "tests/e2e/.artifacts/server.log"), { flags: "w" });
  const server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout?.pipe(log);
  server.stderr?.pipe(log);

  const teardown = async () => {
    stop(server);
    await stub.close();
    await openai.close();
    await replSet.stop();
  };
  try {
    await waitFor(`${baseUrl}/api/health`, 240_000); // generous: slow or busy machines take a while to start
    const sessions: Sessions = {
      admin: await login(baseUrl, "admin@e2e.test"),
      customer: await login(baseUrl, "chioma@e2e.test"),
      other: await login(baseUrl, "other@e2e.test"),
      providerA: await login(baseUrl, "tunde@e2e.test"),
      providerB: await login(baseUrl, "ikeja@e2e.test"),
      providerSuspended: await login(baseUrl, "sam@e2e.test"),
      racers: [],
    };
    for (const e of fixtures.racerEmails) sessions.racers.push(await login(baseUrl, e));
    project.provide("e2e", { baseUrl, stubUrl: stub.url, openaiControlUrl: openai.controlUrl, paystackSecret, cronSecret, fixtures, sessions, mongoUri, password: E2E_PASSWORD });
  } catch (err) {
    await teardown();
    throw err;
  }
  return teardown;
}
