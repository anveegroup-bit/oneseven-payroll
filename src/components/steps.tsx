import { dateTime } from "@/lib/format";
import { IconCheck } from "./icons";

export type Step = { label: string; who?: string | null; at?: Date | null; done: boolean; current?: boolean; bad?: boolean };

/** Edited by HR → Reviewed by Finance → Approved by Director → Applied to payroll. */
export function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="grid gap-3 sm:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.label} className={`relative rounded-[12px] border p-3.5 ${s.done ? "border-ok/35 bg-ok/8" : s.current ? (s.bad ? "border-bad/40 bg-bad/8" : "border-focus/50 bg-blue/15") : "border-line bg-bg"}`} aria-current={s.current ? "step" : undefined}>
          <span className="flex items-center gap-2">
            <span className={`grid h-6 w-6 place-items-center rounded-full text-[12px] ${s.done ? "bg-ok text-bg" : s.current ? "bg-focus text-bg" : "bg-soft text-muted"}`}>
              {s.done ? <IconCheck className="h-4 w-4" /> : i + 1}
            </span>
            <span className={s.done || s.current ? "text-ink" : "text-muted"}>{s.label}</span>
          </span>
          <span className="mt-1.5 block text-[13px] text-muted-2">{s.who ? `${s.who}${s.at ? ` · ${dateTime(s.at)}` : ""}` : s.current ? (s.bad ? "Sent back" : "Waiting") : "—"}</span>
        </li>
      ))}
    </ol>
  );
}
