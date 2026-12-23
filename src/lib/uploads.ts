import "server-only";
import { badRequest } from "./errors";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

type Detected = { mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf"; ext: string; resourceType: "image" | "raw" };

/** Identify the real file type from magic bytes; never trust the client's Content-Type or filename. */
export function sniff(buf: Buffer): Detected | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg", resourceType: "image" };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png", resourceType: "image" };
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return { mime: "image/webp", ext: "webp", resourceType: "image" };
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") return { mime: "application/pdf", ext: "pdf", resourceType: "raw" };
  return null;
}

export async function readValidatedFile(file: unknown, opts: { allowPdf: boolean; maxBytes: number }) {
  if (!(file instanceof File)) throw badRequest("No file was uploaded");
  if (file.size === 0) throw badRequest("The file is empty");
  if (file.size > opts.maxBytes) throw badRequest(`File is too large (max ${Math.round(opts.maxBytes / 1024 / 1024)}MB)`);
  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = sniff(buffer);
  if (!detected) throw badRequest("Unsupported file type. Upload a JPG, PNG or WEBP image" + (opts.allowPdf ? " or a PDF" : ""));
  if (detected.mime === "application/pdf" && !opts.allowPdf) throw badRequest("PDF files are not allowed here");
  return { buffer, ...detected, originalName: file.name.slice(0, 200) };
}
