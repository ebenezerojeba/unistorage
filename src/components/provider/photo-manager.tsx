"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { ImageOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { FileUploadButton } from "@/components/shared/file-upload-button";

export function PhotoManager({ listingId, photos, disabled }: { listingId: string; photos: { url: string; publicId: string }[]; disabled?: boolean }) {
  const router = useRouter();
  return (
    <div className="space-y-3">
      {photos.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          <ImageOff className="size-4" aria-hidden /> No photos yet. Listings with clear photos get more bookings.
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((p, i) => (
            <li key={p.publicId} className="group relative aspect-[4/3] overflow-hidden rounded-lg border bg-muted">
              <Image src={p.url} alt={`Listing photo ${i + 1}`} fill sizes="200px" className="object-cover" />
              {!disabled && (
                <Button
                  size="icon"
                  variant="destructive"
                  className="absolute right-2 top-2 opacity-90"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={async () => {
                    try {
                      await api(`/api/provider/listings/${listingId}/photos?publicId=${encodeURIComponent(p.publicId)}`, { method: "DELETE" });
                      router.refresh();
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not remove photo");
                    }
                  }}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && photos.length < 10 && (
        <FileUploadButton endpoint={`/api/provider/listings/${listingId}/photos`} onUploaded={() => router.refresh()}>
          Add photo
        </FileUploadButton>
      )}
      <p className="text-xs text-muted-foreground">Up to 10 photos · JPG, PNG or WEBP · max 5MB. Location metadata is stripped.</p>
    </div>
  );
}
