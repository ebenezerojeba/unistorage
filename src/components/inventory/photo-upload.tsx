"use client";

import { useRouter } from "next/navigation";
import { FileUploadButton } from "@/components/shared/file-upload-button";

export function InventoryPhotoUpload({ recordId }: { recordId: string }) {
  const router = useRouter();
  return (
    <FileUploadButton endpoint={`/api/provider/inventory/${recordId}/photos`} size="sm" variant="ghost" onUploaded={() => router.refresh()} aria-label="Add a photo">
      Photo
    </FileUploadButton>
  );
}
