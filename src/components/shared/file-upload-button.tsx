"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { Button, type ButtonProps } from "@/components/ui/button";

/** Hidden file input + button; POSTs the file as multipart with extra fields. */
export function FileUploadButton({
  endpoint,
  fields,
  accept = "image/jpeg,image/png,image/webp",
  onUploaded,
  children = "Upload",
  ...buttonProps
}: Omit<ButtonProps, "onClick" | "onChange"> & {
  endpoint: string;
  fields?: Record<string, string>;
  accept?: string;
  onUploaded?: (data: unknown) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    const form = new FormData();
    form.set("file", file);
    for (const [k, v] of Object.entries(fields ?? {})) form.set(k, v);
    setBusy(true);
    try {
      const data = await api(endpoint, { formData: form });
      toast.success("Uploaded");
      onUploaded?.(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      <Button type="button" variant="outline" {...buttonProps} loading={busy} onClick={() => input.current?.click()}>
        {!busy && <Upload aria-hidden />}
        {children}
      </Button>
    </>
  );
}
