import { route, json } from "@/lib/http";
import { badRequest } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { uploadBuffer } from "@/lib/cloudinary";
import { MAX_IMAGE_BYTES, readValidatedFile } from "@/lib/uploads";
import { requireProvider } from "@/modules/auth/session";
import { addListingPhoto, getOwnListing, removeListingPhoto } from "@/modules/storage/service";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const { user, profile } = await requireProvider();
  const { id } = await params;
  await rateLimit(`upload:${user.id}`, 30, 600);
  await getOwnListing(profile._id, id); // ownership check before uploading anything
  const form = await req.formData().catch(() => {
    throw badRequest("Expected a multipart form upload");
  });
  const file = await readValidatedFile(form.get("file"), { allowPdf: false, maxBytes: MAX_IMAGE_BYTES });
  const result = await uploadBuffer(file.buffer, { folder: `listings/${id}`, visibility: "public", resourceType: "image" });
  const photos = await addListingPhoto(user, profile, id, { url: result.secure_url, publicId: result.public_id });
  return json({ photos }, 201);
});

export const DELETE = route<Ctx>(async (req, { params }) => {
  const { user, profile } = await requireProvider();
  const publicId = req.nextUrl.searchParams.get("publicId");
  if (!publicId) throw badRequest("publicId is required");
  const photos = await removeListingPhoto(user, profile, (await params).id, publicId);
  return json({ photos });
});
