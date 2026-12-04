import { notFound } from "next/navigation";
import Link from "next/link";
import { canAdmin, canManage, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { inr } from "@/lib/format";
import { monthLabel } from "@/lib/payroll";
import { maskAccount } from "@/lib/mobile";
import { InfoForm } from "@/components/info-form";
import { KV } from "@/components/bits";
import { Steps } from "@/components/steps";
import { PageHeader } from "@/components/ui";
import { approveRequest, rejectRequest, reviewRequest } from "../actions";
import { KIND_LABEL, revisionFigures, statusChip, stepsFor } from "../shared";

export const metadata = { title: "Approval" };

export default async function Approval({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const { id } = await params;
  const a = await db.approvalRequest.findFirst({ where: { id, organizationId: s.org.id }, include: { employee: true } });
  if (!a) notFound();
  const users = await db.user.findMany({ where: { id: { in: [a.createdById, a.reviewedById, a.approvedById, a.rejectedById].filter(Boolean) as string[] } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  const c = statusChip(a);
  const open = a.status === "IN_REVIEW";
  const canReview = open && !a.reviewedById && canManage(s.role);
  const canApprove = open && canAdmin(s.role);
  return (
    <div className="max-w-[900px]">
      <PageHeader crumbs={[{ href: "/payroll/approvals", label: "Approvals" }]} eyebrow="Approval" title={`${KIND_LABEL[a.kind]} · ${a.employee.name}`} actions={<span className={c.cls}>{c.label}</span>} />
      <Steps steps={stepsFor(a, names)} />

      <section className="card mt-6 p-[22px]" aria-label="Change">
        {a.kind === "SALARY_REVISION" ? (() => {
          const f = revisionFigures(a);
          return (
            <dl>
              <KV k="Current CTC" v={inr(f.from)} />
              <KV k="Revised CTC" v={<>{inr(f.to)} <span className="text-sm text-ok">{f.pct >= 0 ? "+" : ""}{f.pct.toFixed(f.pct % 1 ? 1 : 0)}% from 01 {monthLabel(f.fromMonth, true)}</span></>} />
              <KV k="Monthly impact" v={`${f.monthly >= 0 ? "+" : "−"}${inr(Math.abs(f.monthly))} gross`} strong />
            </dl>
          );
        })() : (() => {
          const p = a.payload as { bankName: string; bankAccount: string; bankIfsc: string };
          return (
            <dl>
              <KV k="Current account" v={a.status === "APPROVED" ? "Replaced" : `${a.employee.bankName ?? ""} ${maskAccount(a.employee.bankAccount)}`} />
              <KV k="New account" v={`${p.bankName} ${maskAccount(p.bankAccount)} · ${p.bankIfsc}`} strong />
            </dl>
          );
        })()}
        {a.note && <p className="mt-3 text-[15px] text-muted">Note: {a.note}</p>}
        {a.rejectReason && <p className="mt-3 text-[15px] text-bad">Sent back by {names.get(a.rejectedById ?? "") ?? "a reviewer"}: {a.rejectReason}</p>}
        <p className="mt-4 text-sm"><Link className="link" href={`/payroll/people/${a.employeeId}`}>Open {a.employee.name}&apos;s record</Link></p>
      </section>

      {(canReview || canApprove) && (
        <section className="card mt-6 grid gap-5 p-[22px] sm:grid-cols-2" aria-label="Decide">
          <InfoForm action={a.reviewedById ? approveRequest : reviewRequest} reset={false}>
            <input type="hidden" name="id" value={a.id} />
            <p className="mb-3 text-[15px] text-muted">{a.reviewedById ? "Approve to apply this to payroll right away." : "Check the figures, then send it to a director."}</p>
            <button className="btn-primary w-full">{a.reviewedById ? "Approve" : "Mark reviewed"}</button>
          </InfoForm>
          <InfoForm action={rejectRequest}>
            <input type="hidden" name="id" value={a.id} />
            <label className="label" htmlFor="reason">Send back to HR</label>
            <input id="reason" name="reason" className="input" placeholder="What needs fixing?" />
            <button className="btn-secondary mt-3 w-full">Send back</button>
          </InfoForm>
        </section>
      )}
    </div>
  );
}
