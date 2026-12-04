import Link from "next/link";
import { addMonths, monthLabel } from "@/lib/payroll";

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const i = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span aria-hidden="true" className={`grid flex-none place-items-center rounded-full bg-pay/20 text-ink ${size === "sm" ? "h-7 w-7 text-[12px]" : "h-9 w-9 text-[14px]"}`}>{i}</span>
  );
}

/** ‹ November 2026 › */
export function MonthNav({ month, href, max }: { month: string; href: (m: string) => string; max?: string }) {
  const next = addMonths(month, 1);
  return (
    <nav aria-label="Month" className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-1 py-1 text-[15px]">
      <Link href={href(addMonths(month, -1))} className="rounded-full px-2.5 py-1 text-muted hover:bg-soft hover:text-ink" aria-label="Previous month">‹</Link>
      <span className="px-1 text-ink">{monthLabel(month)}</span>
      {!max || next <= max
        ? <Link href={href(next)} className="rounded-full px-2.5 py-1 text-muted hover:bg-soft hover:text-ink" aria-label="Next month">›</Link>
        : <span className="px-2.5 py-1 text-line-2" aria-hidden="true">›</span>}
    </nav>
  );
}

export function Notice({ kind = "ok", children }: { kind?: "ok" | "warn" | "info"; children: React.ReactNode }) {
  const c = kind === "ok" ? "border-ok/30 bg-ok/10 text-ok" : kind === "warn" ? "border-amber-300/30 bg-amber-400/10 text-amber-200" : "border-focus/30 bg-blue/15 text-ink-2";
  return <p role="status" className={`rounded-[10px] border px-4 py-3 text-[15px] ${c}`}>{children}</p>;
}

/** Key–value row used on the setup and finalize cards. */
export function KV({ k, v, strong }: { k: React.ReactNode; v: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 last:border-0">
      <dt className="text-[15px] text-muted">{k}</dt>
      <dd className={`text-right ${strong ? "text-lg text-focus" : "text-ink"}`}>{v}</dd>
    </div>
  );
}
