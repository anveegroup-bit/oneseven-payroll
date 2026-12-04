import Link from "next/link";
import { notFound } from "next/navigation";
import { canEdit, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr, num } from "@/lib/format";
import { formatUan } from "@/lib/ids";
import { DEPARTMENTS } from "@/lib/labels";
import { formatMobile, maskAccount } from "@/lib/mobile";
import { addMonths, monthKey, monthLabel, structure } from "@/lib/payroll";
import { currentPayrollMonth, n } from "@/lib/payroll-db";
import { ActionForm } from "@/components/action-form";
import { InfoForm } from "@/components/info-form";
import { KV, Notice } from "@/components/bits";
import { EmployeeForm } from "@/components/employee-form";
import { InviteButton } from "@/components/invite-button";
import { PageHeader } from "@/components/ui";
import { requestBankChange, requestRevision } from "../../approvals/actions";
import { inviteEmployee, markExit, updateEmployee } from "../actions";

export const metadata = { title: "Employee" };

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const { id } = await params;
  const { added } = await searchParams;
  const e = await db.employee.findFirst({
    where: { id, organizationId: s.org.id },
    include: { revisions: { orderBy: { fromMonth: "desc" } }, lines: { where: { run: { status: { not: "DRAFT" } } }, include: { run: { select: { month: true } } }, orderBy: { run: { month: "desc" } }, take: 6 }, approvals: { where: { status: "IN_REVIEW" } } },
  });
  if (!e) notFound();
  const edit = canEdit(s.role);
  const st = structure(n(e.annualCtc));
  const nextMonth = await currentPayrollMonth(s.org.id);
  const pendingRev = e.approvals.find((a) => a.kind === "SALARY_REVISION");
  const pendingBank = e.approvals.find((a) => a.kind === "BANK_CHANGE");
  return (
    <div className="max-w-[1000px]">
      <PageHeader crumbs={[{ href: "/payroll/people", label: "People" }]} eyebrow={e.code} title={e.name}
        subtitle={`${e.designation ? e.designation + " · " : ""}${e.department} · ${e.location} · joined ${date(e.joinedOn)}${e.exitOn ? ` · last day ${date(e.exitOn)}` : ""}`} />
      {added && <div className="mb-5"><Notice>{e.name} added. {e.invitedAt ? "App invitation emailed — send it on WhatsApp too." : ""}</Notice></div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-[22px]" aria-labelledby="sal-h">
          <h2 id="sal-h" className="text-xl">Salary</h2>
          <dl className="mt-2">
            <KV k="Annual CTC" v={inr(e.annualCtc)} />
            <KV k="Basic (50%)" v={inr(st.basic)} />
            <KV k="HRA (40% of basic)" v={inr(st.hra)} />
            <KV k="Special allowance" v={inr(st.special)} />
            <KV k="Gross per month" v={inr(st.gross)} strong />
          </dl>
          {e.revisions.length > 1 && (
            <p className="mt-3 text-sm text-muted-2">History: {e.revisions.map((r) => `${inr(r.annualCtc)} from ${monthLabel(r.fromMonth, true)}`).join(" · ")}</p>
          )}
          {edit && (pendingRev
            ? <p className="mt-4 text-[15px]"><span className="chip-wait">In review</span> <Link className="link" href={`/payroll/approvals/${pendingRev.id}`}>Salary revision</Link></p>
            : (
              <details className="mt-4 rounded-[12px] border border-line p-4">
                <summary className="cursor-pointer text-ink">Revise salary</summary>
                <ActionForm action={requestRevision} className="mt-3 grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="employeeId" value={e.id} />
                  <div><label className="label" htmlFor="newCtc">Revised annual CTC (₹)</label><input id="newCtc" name="newCtc" inputMode="numeric" className="input" required /></div>
                  <div><label className="label" htmlFor="fromMonth">Effective from</label>
                    <select id="fromMonth" name="fromMonth" className="input" defaultValue={addMonths(nextMonth, 1)}>
                      {[0, 1, 2, 3].map((i) => addMonths(nextMonth, i)).map((m) => <option key={m} value={m}>01 {monthLabel(m)}</option>)}
                    </select></div>
                  <div className="sm:col-span-2"><label className="label" htmlFor="note">Reason</label><input id="note" name="note" className="input" placeholder="Annual increment" /></div>
                  <p className="text-sm text-muted-2 sm:col-span-2">Goes to Finance for review and a director for approval before payroll changes.</p>
                  <div><button className="btn-primary">Send for approval</button></div>
                </ActionForm>
              </details>
            ))}
        </section>

        <section className="card p-[22px]" aria-labelledby="ids-h">
          <h2 id="ids-h" className="text-xl">Statutory & bank</h2>
          <dl className="mt-2">
            <KV k="PAN" v={<>{e.pan ?? "—"} {e.pan && (e.panVerified ? <span className="chip-ok">Verified</span> : <span className="chip-wait">To verify</span>)}</>} />
            <KV k="UAN" v={formatUan(e.uan) || "—"} />
            <KV k="Bank account" v={<>{e.bankName ?? ""} {maskAccount(e.bankAccount) || "—"} {e.bankAccount && (e.bankVerified ? <span className="chip-ok">Verified</span> : <span className="chip-wait">To verify</span>)}</>} />
            <KV k="Tax regime" v={e.taxRegime === "NEW" ? "New" : "Old"} />
            <KV k="Mobile" v={e.phone ? formatMobile(e.phone) : "—"} />
            <KV k="Employee app" v={e.userId ? <span className="chip-ok">Joined</span> : e.invitedAt ? `Invited ${date(e.invitedAt)}` : "Not invited"} />
          </dl>
          {edit && !e.userId && e.status === "ACTIVE" && <div className="mt-4"><InviteButton id={e.id} org={s.org.name} action={inviteEmployee} label={e.invitedAt ? "Send invite again on WhatsApp" : "Invite on WhatsApp"} /></div>}
          {edit && e.bankAccount && (pendingBank
            ? <p className="mt-4 text-[15px]"><span className="chip-wait">In review</span> <Link className="link" href={`/payroll/approvals/${pendingBank.id}`}>Bank account change</Link></p>
            : (
              <details className="mt-4 rounded-[12px] border border-line p-4">
                <summary className="cursor-pointer text-ink">Change bank account</summary>
                <ActionForm action={requestBankChange} className="mt-3 grid gap-3">
                  <input type="hidden" name="employeeId" value={e.id} />
                  <div><label className="label" htmlFor="bankName">Bank</label><input id="bankName" name="bankName" className="input" required /></div>
                  <div><label className="label" htmlFor="bankAccount">Account number</label><input id="bankAccount" name="bankAccount" inputMode="numeric" className="input" required /></div>
                  <div><label className="label" htmlFor="bankIfsc">IFSC</label><input id="bankIfsc" name="bankIfsc" className="input uppercase" required /></div>
                  <div><button className="btn-primary">Send for approval</button></div>
                </ActionForm>
              </details>
            ))}
        </section>
      </div>

      <section className="card mt-6 p-[22px]" aria-labelledby="pay-h">
        <h2 id="pay-h" className="text-xl">Payslips</h2>
        {e.lines.length ? (
          <ul className="mt-1 divide-y divide-line">
            {e.lines.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                <Link href={`/payroll/payslip/${l.id}`} className="link">{monthLabel(l.run.month)}</Link>
                <span className="text-ink">{inr(l.net)} <span className="text-sm text-muted-2">net · gross {num(l.gross)}</span></span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-muted">No payslips yet.</p>}
      </section>

      {edit && (
        <details className="card mt-6 p-[22px]">
          <summary className="cursor-pointer text-xl">Edit details</summary>
          <div className="mt-4">
            <EmployeeForm action={updateEmployee} departments={DEPARTMENTS} mode="edit" e={{ ...e, rentPaidMonthly: n(e.rentPaidMonthly) }} />
          </div>
        </details>
      )}
      {edit && e.status === "ACTIVE" && (
        <details className="card mt-6 p-[22px]">
          <summary className="cursor-pointer text-ink">Record exit</summary>
          <InfoForm action={markExit} className="mt-3 flex flex-wrap items-end gap-3" reset={false}>
            <input type="hidden" name="id" value={e.id} />
            <div><label className="label" htmlFor="exitOn">Last working day</label><input id="exitOn" name="exitOn" type="date" className="input" required defaultValue={new Date().toISOString().slice(0, 10)} max={`${monthKey(new Date(Date.now() + 90 * 864e5))}-28`} /></div>
            <button className="btn-secondary">Record exit</button>
          </InfoForm>
        </details>
      )}
    </div>
  );
}
