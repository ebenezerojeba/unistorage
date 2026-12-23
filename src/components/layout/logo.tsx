import Link from "next/link";
import { Warehouse } from "lucide-react";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 font-semibold tracking-tight text-primary">
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Warehouse className="size-4" aria-hidden />
      </span>
      <span className="text-lg">STORESPACE</span>
    </Link>
  );
}
