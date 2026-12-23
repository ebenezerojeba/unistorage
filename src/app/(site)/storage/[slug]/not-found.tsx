import Link from "next/link";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";

export default function ListingNotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <EmptyState
        icon={SearchX}
        title="This storage listing isn't available"
        description="It may have been fully booked, paused by the provider or removed."
        action={
          <Button asChild>
            <Link href="/search">Find other storage</Link>
          </Button>
        }
      />
    </div>
  );
}
