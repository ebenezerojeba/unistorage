"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api-client";

/**
 * Small helper for dialog forms that post JSON: tracks busy state, maps the
 * server's field errors by path, and refreshes server data on success.
 */
export function useApiForm<T = unknown>(opts: { endpoint: string; method?: string; success: string; onDone?: (data: T) => void }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [problem, setProblem] = React.useState<string>();

  async function submit(body: unknown) {
    setBusy(true);
    setErrors({});
    setProblem(undefined);
    try {
      const data = await api<T>(opts.endpoint, { method: opts.method ?? "POST", body });
      toast.success(opts.success);
      opts.onDone?.(data);
      router.refresh();
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.length) {
        setErrors(Object.fromEntries(err.fieldErrors.filter((f) => f.path).map((f) => [f.path, f.message])));
      }
      setProblem(err instanceof Error ? err.message : "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, errors, problem, submit, reset: () => (setErrors({}), setProblem(undefined)) };
}
