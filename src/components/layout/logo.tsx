import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * The mark: two offset storage boxes that read as an "S".
 * `tone="light"` is for dark (forest) backgrounds.
 */
export function LogoMark({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  const box = tone === "dark" ? "#f2ece1" : "#0d2a1f";
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill={tone === "dark" ? "#14543a" : "#f2ece1"} />
      <rect x="7" y="7.5" width="14.5" height="7.5" rx="2.2" fill={box} />
      <rect x="10.5" y="17" width="14.5" height="7.5" rx="2.2" fill={box} opacity="0.62" />
      <circle cx="24.6" cy="11.25" r="1.7" fill="#b8894a" />
    </svg>
  );
}

export function Logo({ href = "/", tone = "dark", className }: { href?: string; tone?: "dark" | "light"; className?: string }) {
  return (
    <Link href={href} aria-label="STORESPACE home" className={cn("group flex items-center gap-2.5 rounded-lg", className)}>
      <LogoMark tone={tone} className="transition-transform duration-300 ease-(--ease-out-quint) group-hover:-rotate-6" />
      <span className={cn("font-display text-[1.05rem] font-bold tracking-[0.08em]", tone === "dark" ? "text-foreground" : "text-white")}>
        STORE<span className={tone === "dark" ? "text-primary" : "text-[#9fd3b8]"}>SPACE</span>
      </span>
    </Link>
  );
}
