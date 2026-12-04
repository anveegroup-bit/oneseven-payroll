import { canEdit, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr } from "@/lib/format";
import { fyOf, monthKey } from "@/lib/payroll";
import { currentPayrollMonth, n } from "@/lib/payroll-db";
import { InfoForm } from "@/components/info-form";
import { ClaimChip, declSummary, ProofChip } from "@/components/claim-bits";
import { DeclarationForm } from "@/components/declaration-form";
import { Notice } from "@/components/bits";
import { PageHeader } from "@/components/ui";
import { decideClaim, saveDeclaration, setProofStatus, submitClaim } from "./actions";

export const metadata = { title: "Reimbursements & tax" };

export default async function Claims() {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const fy = fyOf(monthKey(new Date()));
  const [claims, decls, emps, current] = await Promise.all([
    db.reimbursement.findMany({ where: { organizationId: s.org.id }, orderBy: [{ createdAt: "desc" }], take: 40, include: { employee: { select: { name: true } } }, omit: { bill: true } }),
    db.taxDeclaration.findMany({ where: { fy, employee: { organizationId: s.org.id } }, include: { employee: { select: { name: true } } }, omit: { proof: true }, orderBy: { employee: { code: "asc" } } }),
    db.employee.findMany({ where: { organizationId: s.org.id, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { code: "asc" } }),
    currentPayrollMonth(s.org.id),
  ]);
  const edit = canEdit(s.role);
  const open = (st: string) => st === "SUBMITTED" || st === "BILL_MISSING" || st === "APPROVED";
  return (
    <>
      <PageHeader eyebrow="Payroll" title="Reimbursements & tax declarations" actions={<span className="chip-ok">IT declaration window open</span>} />

      <section className="card p-[22px]" aria-labelledby="cl-h">
        <h2 id="cl-h" className="text-xl">Claims</h2>
        {claims.length ? (
          <ul className="mt-1 divide-y divide-line">
            {claims.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-ink">{c.title} · {c.employee.name}</span>
                  <span className="text-sm text-muted-2">{date(c.spentOn)}{c.billName ? <> · <a className="link" href={`/payroll/claims/file/bill/${c.id}`} target="_blank" rel="noopener">View bill</a></> : ""}</span>
                </span>
                <span className="text-ink">{inr(c.amount)}</span>
                <ClaimChip c={c} current={current} />
                {edit && open(c.status) && c.status !== "APPROVED" && (
                  <InfoForm action={decideClaim} className="flex flex-wrap gap-2">
                    <input type="hidden" name="id" value={c.id} />
                    {c.billName && <button name="decision" value="approve" className="btn-primary min-h-9 px-3 py-1 text-sm">Approve</button>}
                    {c.billName && <button name="decision" value="next" className="btn-secondary min-h-9 px-3 py-1 text-sm">Next cycle</button>}
                    {!c.billName && <span className="text-sm text-muted-2">Waiting for bill</span>}
                    <button name="decision" value="reject" className="btn-secondary min-h-9 px-3 py-1 text-sm">Reject</button>
                  </InfoForm>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-muted">No claims yet. Employees submit bills from My Pay.</p>}
        {edit && (
          <details className="mt-4 rounded-[12px] border border-line p-4">
            <summary className="cursor-pointer text-ink">Add a claim for an employee</summary>
            <InfoForm action={submitClaim} className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="c-emp">Employee</label><select id="c-emp" name="employeeId" className="input" required>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></div>
              <div><label className="label" htmlFor="c-title">Expense</label><input id="c-title" name="title" className="input" required placeholder="Fuel – site visits" /></div>
              <div><label className="label" htmlFor="c-amt">Amount (₹)</label><input id="c-amt" name="amount" inputMode="decimal" className="input" required /></div>
              <div><label className="label" htmlFor="c-date">Date</label><input id="c-date" name="spentOn" type="date" className="input" required /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="c-bill">Bill (PDF or photo)</label><input id="c-bill" name="bill" type="file" accept=".pdf,image/*" className="text-[15px]" /></div>
              <div><button className="btn-primary">Add claim</button></div>
            </InfoForm>
          </details>
        )}
      </section>

      <section className="card mt-6 p-[22px]" aria-labelledby="dc-h">
        <h2 id="dc-h" className="text-xl">Declarations · FY {fy}</h2>
        {decls.length ? (
          <ul className="mt-1 divide-y divide-line">
            {decls.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1"><span className="block text-ink">{d.employee.name}</span><span className="text-sm text-muted-2">{declSummary({ ...d, proof: null })}{d.proofName ? <> · <a className="link" href={`/payroll/claims/file/proof/${d.id}`} target="_blank" rel="noopener">View proofs</a></> : ""}</span></span>
                <ProofChip d={d} />
                {edit && d.proofStatus === "SUBMITTED" && (
                  <InfoForm action={setProofStatus} className="flex gap-2">
                    <input type="hidden" name="id" value={d.id} />
                    <button name="status" value="VERIFIED" className="btn-primary min-h-9 px-3 py-1 text-sm">Verify</button>
                    <button name="status" value="DUE" className="btn-secondary min-h-9 px-3 py-1 text-sm">Ask again</button>
                  </InfoForm>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-muted">No declarations yet. Employees declare from My Pay; without one, TDS uses the new regime.</p>}
        <div className="mt-4"><Notice kind="info">TDS recalculated every month from approved declarations{decls.some((d) => n(d.sec80c) > 0 && d.proofStatus === "DUE") ? " · proofs are due by January" : ""}</Notice></div>
        {edit && emps.length > 0 && (
          <details className="mt-4 rounded-[12px] border border-line p-4">
            <summary className="cursor-pointer text-ink">Enter a declaration for an employee</summary>
            <div className="mt-3"><DeclarationForm action={saveDeclaration} fy={fy} d={null} employees={emps} /></div>
          </details>
        )}
      </section>
    </>
  );
}
