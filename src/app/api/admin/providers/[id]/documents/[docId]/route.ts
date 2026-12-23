import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { requireAdmin } from "@/modules/auth/session";
import { verificationDocumentUrl } from "@/modules/provider/service";

/** Redirects an administrator to a 5-minute signed URL for a private document. */
export const GET = route<{ params: Promise<{ id: string; docId: string }> }>(async (_req, { params }) => {
  const admin = await requireAdmin();
  const { id, docId } = await params;
  const url = await verificationDocumentUrl(admin, id, docId);
  const res = NextResponse.redirect(url, 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
});
