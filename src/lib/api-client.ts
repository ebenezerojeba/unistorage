"use client";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly fieldErrors: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

/** Fetch wrapper for our JSON API. Throws ApiError with server-provided messages. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; formData?: FormData; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body || opts.formData ? "POST" : "GET"),
    headers: opts.formData ? undefined : { "Content-Type": "application/json" },
    body: opts.formData ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    credentials: "same-origin",
    signal: opts.signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(e.message ?? `Request failed (${res.status})`, res.status, e.code, Array.isArray(e.details) ? e.details : []);
  }
  return data as T;
}

/** Push server field errors into react-hook-form. Returns true if any were applied. */
export function applyFieldErrors(err: unknown, setError: (name: never, e: { message: string }) => void): boolean {
  if (!(err instanceof ApiError) || err.fieldErrors.length === 0) return false;
  for (const fe of err.fieldErrors) if (fe.path) setError(fe.path as never, { message: fe.message });
  return true;
}
