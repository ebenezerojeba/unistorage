"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { DOCUMENT_KINDS, DOCUMENT_LABELS, type DocumentKind } from "@/modules/provider/constants";
import { Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FileUploadButton } from "@/components/shared/file-upload-button";
import { formatDate } from "@/lib/utils";

type Doc = { _id: string; kind: DocumentKind; originalName?: string; uploadedAt: string };

export function DocumentsManager({ documents, required, locked }: { documents: Doc[]; required: DocumentKind[]; locked: boolean }) {
  const router = useRouter();
  const missing = required.filter((k) => !documents.some((d) => d.kind === k));
  const [kind, setKind] = useState<DocumentKind>(missing[0] ?? "other");

  return (
    <div className="space-y-4">
      {documents.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {documents.map((d) => (
            <li key={d._id} className="flex items-center gap-3 p-3 text-sm">
              <FileText className="size-4 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{DOCUMENT_LABELS[d.kind].split(" (")[0]}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {d.originalName} · {formatDate(d.uploadedAt)}
                </p>
              </div>
              {!locked && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${d.originalName ?? d.kind}`}
                  onClick={async () => {
                    try {
                      await api(`/api/provider/documents/${d._id}`, { method: "DELETE" });
                      router.refresh();
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not remove");
                    }
                  }}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No documents uploaded yet.</p>
      )}
      {missing.length > 0 && (
        <p className="text-sm">
          Still needed:{" "}
          {missing.map((k) => (
            <Badge key={k} tone="warning" className="mr-1">
              {DOCUMENT_LABELS[k].split(" (")[0]}
            </Badge>
          ))}
        </p>
      )}
      {!locked && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-60 flex-1">
            <label htmlFor="doc-kind" className="mb-1.5 block text-sm font-medium">
              Document type
            </label>
            <Select id="doc-kind" value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
              {DOCUMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {DOCUMENT_LABELS[k]}
                </option>
              ))}
            </Select>
          </div>
          <FileUploadButton endpoint="/api/provider/documents" fields={{ kind }} accept="image/jpeg,image/png,image/webp,application/pdf" onUploaded={() => router.refresh()}>
            Upload document
          </FileUploadButton>
        </div>
      )}
      <p className="text-xs text-muted-foreground">JPG, PNG, WEBP or PDF, up to 8MB.</p>
    </div>
  );
}
