/** Read a single string query param from Next's searchParams record. */
export function sp(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

export function pageParam(value: string | string[] | undefined): number {
  const n = Number(sp(value));
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function oneOf<T extends string>(value: string | string[] | undefined, allowed: readonly T[]): T | undefined {
  const v = sp(value);
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}
