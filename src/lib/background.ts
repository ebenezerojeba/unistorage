import "server-only";
import { after } from "next/server";

/**
 * Run a side-effect after the response is sent (keeps serverless functions
 * alive until it completes). Falls back to a detached promise outside a
 * request (scripts, tests). Errors are logged, never thrown.
 */
export function runAfterResponse(label: string, fn: () => Promise<unknown>) {
  const task = () => fn().catch((err) => console.error(`[${label}]`, err));
  try {
    after(task);
  } catch {
    void task();
  }
}
