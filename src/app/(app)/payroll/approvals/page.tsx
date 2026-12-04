import Link from "next/link";
import { requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { dateTime, inr } from "@/lib/format";
import { monthLabel } from "@/lib/payroll";
import { settingsFor } from "@/lib/payroll-db";
import { Avatar } from "@/components/bits";
import { Empty, PageHeader } from "@/components/ui";
import { KIND_LABEL, revisionFigures, statusChip } from "./shared";

export const metadata = { title: "Approvals" };

export default async function Approvals() {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const [list, st] = await Promise.all([
    db.approvalRequest.findMany({ where: { organizationId: s.org.id }, orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 50, include: { employee: { select: { name: true } } } }),
    settingsFor(s.org.id),
  ]);
  const open = list.filter((a) => a.status === "IN_REVIEW");
  const done = list.filter((a) => a.status !== "IN_REVIEW");
  const row = (a: (typeof list)[number]) => {
    const c = statusChip(a);
    const detail = a.kind === "SALARY_REVISION"
      ? (() => { const f = revisionFigures(a); return `${inr(f.from)} → ${inr(f.to)} from ${monthLabel(f.fromMonth, true)}`; })()
      : `New account ····${String((a.payload as { bankAccount: string }).bankAccount).slice(-4)}`;
    return (
      <li key={a.id}>
        <Link href={`/payroll/approvals/${a.id}`} className="flex items-center gap-3 py-3 hover:text-ink">
          <Avatar name={a.employee.name} />
          <span className="min-w-0 flex-1"><span className="block text-ink">{KIND_LABEL[a.kind]} · {a.employee.name}</span><span className="block truncate text-sm text-muted-2">{detail} · {dateTime(a.createdAt)}</span></span>
          <span className={c.cls}>{a.status === "IN_REVIEW" ? (a.reviewedById ? "With director" : "With finance") : c.label}</span>
        </Link>
      </li>
    );
  };
  return (
    <>
      <PageHeader eyebrow="Payroll" title="Approvals" subtitle="Every change is made by one person and approved by another." />
      <section className="card mb-6 p-5" aria-labelledby="wf-h">
        <h2 id="wf-h" className="text-[15px] text-muted">Workflows set up</h2>
        <p className="mt-1 text-ink">Edit payroll · Finalize payroll · Salary revision · Bank account change</p>
        <p className="mt-1 text-sm text-muted-2">{st?.makerChecker === false ? "Maker-checker is off in Company setup: one person can prepare and approve." : "Maker-checker is on: the person who prepares a change can't approve it."}</p>
      </section>
      <section aria-labelledby="open-h" className="card p-[22px]">
        <h2 id="open-h" className="text-xl">In review</h2>
        {open.length ? <ul className="mt-1 divide-y divide-line">{open.map(row)}</ul> : <p className="mt-2 text-muted">Nothing waiting. Salary revisions and bank changes start from an employee&apos;s page.</p>}
      </section>
      {done.length > 0 && (
        <section aria-labelledby="done-h" className="card mt-6 p-[22px]">
          <h2 id="done-h" className="text-xl">Decided</h2>
          <ul className="mt-1 divide-y divide-line">{done.map(row)}</ul>
        </section>
      )}
      {!list.length && <div className="mt-6"><Empty title="No approval requests yet" /></div>}
    </>
  );
}
