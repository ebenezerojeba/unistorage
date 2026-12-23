import { NextResponse } from "next/server";
import { notFound } from "@/lib/errors";
import { route } from "@/lib/http";
import { requireUser } from "@/modules/auth/session";
import { inventoryPhotoUrl } from "@/modules/inventory/service";

/**
 * Photos of belongings are private. This checks the viewer (the item's
 * customer, its provider or an admin) and redirects to a 2-minute signed URL.
 */
export const GET = route<{ params: Promise<{ id: string; index: string }> }>(async (_req, { params }) => {
  const user = await requireUser();
  const { id, index } = await params;
  if (!/^[a-f\d]{24}$/i.test(id) || !/^\d{1,2}$/.test(index)) throw notFound();
  const url = await inventoryPhotoUrl(user, id, Number(index));
  const res = NextResponse.redirect(url, 302);
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
});
