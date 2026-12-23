import "server-only";
import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { env } from "./env";

let configured = false;
function client() {
  if (!configured) {
    const c = env.cloudinary;
    cloudinary.config({ cloud_name: c.cloudName, api_key: c.apiKey, api_secret: c.apiSecret, secure: true });
    configured = true;
  }
  return cloudinary;
}

export type UploadVisibility = "public" | "private";

/**
 * Upload a validated file buffer. Private assets (verification documents)
 * use Cloudinary's `private` delivery type and are only reachable through
 * signed, expiring URLs generated server-side for administrators.
 */
export async function uploadBuffer(
  buffer: Buffer,
  opts: { folder: string; visibility: UploadVisibility; resourceType: "image" | "raw" },
): Promise<UploadApiResponse> {
  const c = client();
  return new Promise((resolve, reject) => {
    const stream = c.uploader.upload_stream(
      {
        folder: `storespace/${opts.folder}`,
        type: opts.visibility === "private" ? "private" : "upload",
        resource_type: opts.resourceType,
        overwrite: false,
        unique_filename: true,
        // Strip EXIF (e.g. GPS) from public photos.
        ...(opts.resourceType === "image" && opts.visibility === "public" ? { transformation: [{ quality: "auto", fetch_format: "auto", flags: "strip_profile" }] } : {}),
      },
      (err, result) => (err || !result ? reject(err ?? new Error("Upload failed")) : resolve(result)),
    );
    stream.end(buffer);
  });
}

/** Short-lived signed URL for a private asset. */
export function privateDownloadUrl(publicId: string, format: string, resourceType: "image" | "raw", ttlSeconds = 300) {
  return client().utils.private_download_url(publicId, format, {
    resource_type: resourceType,
    type: "private",
    expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
}

export async function destroyAsset(publicId: string, resourceType: "image" | "raw" = "image", type: "upload" | "private" = "upload") {
  await client().uploader.destroy(publicId, { resource_type: resourceType, type, invalidate: true });
}
