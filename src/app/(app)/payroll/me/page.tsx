import Link from "next/link";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr } from "@/lib/format";
import { advanceLimit, fyOf, monthKey, monthLabel } from "@/lib/payroll";
import { currentPayrollMonth, employeeForUser, n } from "@/lib/payroll-db";
import { InfoForm } from "@/components/info-form";
import { ClaimChip, declSummary, ProofChip } from "@/components/claim-bits";
import { DeclarationForm } from "@/components/declaration-form";
import { Notice } from "@/components/bits";
import { IconDoc, IconWallet, IconWhatsApp } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { addBill, saveDeclaration, submitClaim } from "../claims/actions";
import { applyLeave, requestAdvance } from "./actions";

export const metadata = { title: "My Pay" };

export default async function MyPay({ searchParams }: { searchParams: Promise<{ emp?: string; notice?: string }> }) {
  const s = await requireSession({ app: "payroll" });
  const q = await searchParams;
  // HR can preview what an employee sees; everyone else sees their own record.
  const preview = q.emp && canEdit(s.role) ? await db.employee.findFirst({ where: { id: q.emp, organizationId: s.org.id } }) : null;
  const e = preview ?? (await employeeForUser(s.org.id, s.user.id));
  if (!e) {
    const emps = canEdit(s.role) ? await db.employee.findMany({ where: { organizationId: s.org.id, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { code: "asc" } }) : [];
    return (
      <div className="max-w-[640px]">
        <PageHeader eyebrow="Employee app" title="My Pay" subtitle="You're not on this company's payroll." />
        {emps.length > 0 && (
          <div className="card p-5"><p className="text-ink">See what an employee sees</p>
            <ul className="mt-2 flex flex-wrap gap-2">{emps.map((x) => <li key={x.id}><Link href={`/payroll/me?emp=${x.id}`} className="btn-secondary min-h-9 px-3 py-1 text-sm">{x.name}</Link></li>)}</ul></div>
        )}
      </div>
    );
  }
  const fy = fyOf(monthKey(new Date()));
  const [lines, advances, claims, decl, leaves, current] = await Promise.all([
    db.payrollLine.findMany({ where: { employeeId: e.id, run: { status: { not: "DRAFT" } } }, include: { run: { select: { month: true } } }, orderBy: { run: { month: "desc" } }, take: 12 }),
    db.advance.findMany({ where: { employeeId: e.id, kind: { not: "ONE_TIME" } }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.reimbursement.findMany({ where: { employeeId: e.id }, orderBy: { createdAt: "desc" }, take: 10, omit: { bill: true } }),
    db.taxDeclaration.findUnique({ where: { employeeId_fy: { employeeId: e.id, fy } }, omit: { proof: true } }),
    db.leaveRequest.findMany({ where: { employeeId: e.id }, orderBy: { createdAt: "desc" }, take: 5 }),
    currentPayrollMonth(s.org.id),
  ]);
  const latest = lines[0];
  const limit = advanceLimit(n(e.annualCtc));
  const own = !preview;
  const first = e.name.split(" ")[0];
  const prevFy = `${Number(fy.slice(0, 4)) - 1}-${fy.slice(2, 4)}`;
  return (
    <div className="mx-auto max-w-[760px]">
      <PageHeader eyebrow={preview ? "Preview · what the employee sees" : "Employee app"} title={`My Pay · ${e.name}`} />
      {q.notice === "welcome" && <div className="mb-5"><Notice>Welcome, {first}! Your payslips and tax documents are here.</Notice></div>}

      <section aria-labelledby="ps-h" className="rounded-[18px] border border-line bg-[#0b1f1c] p-5">
        <h2 id="ps-h" className="flex items-center gap-2 text-sm text-ok"><IconWhatsApp className="h-5 w-5" />Payslip</h2>
        {latest ? (
          <div className="mt-3 max-w-[460px] rounded-[14px] rounded-tl-sm bg-[#12352f] p-4 text-[15.5px] text-ink">
            <p>Hi {first}, your {monthLabel(latest.run.month)} payslip is ready. Net pay credited: <strong>{inr(latest.net)}</strong></p>
            <Link href={`/payroll/payslip/${latest.id}`} className="mt-3 flex items-center gap-2 rounded-lg bg-black/25 px-3 py-2.5 hover:bg-black/35"><IconDoc className="h-5 w-5 text-ok" />Payslip_{monthLabel(latest.run.month, true).replace(" ", "")}.pdf</Link>
          </div>
        ) : <p className="mt-2 text-muted">Your first payslip appears here after payday.</p>}
        {lines.length > 1 && (
          <p className="mt-3 text-sm text-muted">Past months: {lines.slice(1).map((l, i) => <span key={l.id}>{i ? " · " : ""}<Link className="link" href={`/payroll/payslip/${l.id}`}>{monthLabel(l.run.month, true)}</Link></span>)}</p>
        )}
      </section>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <section className="card p-5" aria-labelledby="f16-h">
          <h2 id="f16-h" className="flex items-center gap-2 text-lg"><IconDoc className="h-5 w-5 text-focus" />Form 16</h2>
          <p className="mt-1 text-sm text-muted">Salary and tax statement (Part B details) to view and download.</p>
          <p className="mt-3 flex flex-wrap gap-3 text-[15px]">
            <Link className="link" href={`/payroll/me/tax?fy=${prevFy}${preview ? `&emp=${e.id}` : ""}`}>FY {prevFy}</Link>
            <Link className="link" href={`/payroll/me/tax?fy=${fy}${preview ? `&emp=${e.id}` : ""}`}>FY {fy} so far</Link>
          </p>
        </section>
        <section className="card p-5" aria-labelledby="adv-h">
          <h2 id="adv-h" className="flex items-center gap-2 text-lg"><IconWallet className="h-5 w-5 text-focus" />Salary advance</h2>
          <p className="mt-1 text-sm text-muted">Request up to {inr(limit)}, auto-recovered from salary.</p>
          {advances[0] && <p className="mt-2 text-[15px] text-ink">{inr(advances[0].amount)} · {advances[0].status === "REQUESTED" ? "waiting for approval" : advances[0].status === "ACTIVE" ? `${inr(advances[0].recovered)} repaid` : advances[0].status === "CLOSED" ? "repaid" : "not approved"}</p>}
          {own && (
            <InfoForm action={requestAdvance} className="mt-3 flex flex-wrap items-end gap-2">
              <div><label className="label" htmlFor="adv-amt">Amount (₹)</label><input id="adv-amt" name="amount" inputMode="numeric" className="input w-32" max={limit} required /></div>
              <div><label className="label" htmlFor="adv-m">Repay over</label><select id="adv-m" name="months" className="input w-32" defaultValue={2}><option value={1}>1 month</option><option value={2}>2 months</option><option value={3}>3 months</option></select></div>
              <button className="btn-primary">Request</button>
            </InfoForm>
          )}
        </section>
      </div>

      <section className="card mt-5 p-5" aria-labelledby="dc-h">
        <h2 id="dc-h" className="text-lg">Declarations &amp; claims</h2>
        <p className="mt-1 text-sm text-muted">Upload proofs and bills from your phone.</p>
        <p className="mt-3 flex flex-wrap items-center gap-2 text-[15px] text-ink">FY {fy}: {decl ? declSummary({ ...decl, proof: null }) : "New regime (not declared)"} {decl && <ProofChip d={decl} />}</p>
        {own && (
          <details className="mt-3 rounded-[12px] border border-line p-4">
            <summary className="cursor-pointer text-ink">{decl ? "Update declaration or upload proofs" : "Declare investments"}</summary>
            <div className="mt-3"><DeclarationForm action={saveDeclaration} fy={fy} d={decl ? { regime: decl.regime, sec80c: n(decl.sec80c), sec80d: n(decl.sec80d), homeLoanInterest: n(decl.homeLoanInterest), otherDeductions: n(decl.otherDeductions), rentPaidAnnual: n(decl.rentPaidAnnual) } : null} /></div>
          </details>
        )}
        <ul className="mt-4 divide-y divide-line">
          {claims.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1 text-ink">{c.title}<span className="block text-sm text-muted-2">{date(c.spentOn)}</span></span>
              <span>{inr(c.amount)}</span><ClaimChip c={c} current={current} />
              {own && c.status === "BILL_MISSING" && (
                <InfoForm action={addBill} className="flex w-full items-center gap-2">
                  <input type="hidden" name="id" value={c.id} />
                  <input type="file" name="bill" accept=".pdf,image/*" capture="environment" aria-label="Bill" className="text-sm" required />
                  <button className="btn-secondary min-h-9 px-3 py-1 text-sm">Upload bill</button>
                </InfoForm>
              )}
            </li>
          ))}
        </ul>
        {own && (
          <details className="mt-3 rounded-[12px] border border-line p-4">
            <summary className="cursor-pointer text-ink">New claim</summary>
            <InfoForm action={submitClaim} className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="m-title">Expense</label><input id="m-title" name="title" className="input" required /></div>
              <div><label className="label" htmlFor="m-amt">Amount (₹)</label><input id="m-amt" name="amount" inputMode="decimal" className="input" required /></div>
              <div><label className="label" htmlFor="m-date">Date</label><input id="m-date" name="spentOn" type="date" className="input" required /></div>
              <div><label className="label" htmlFor="m-bill">Bill photo or PDF</label><input id="m-bill" name="bill" type="file" accept=".pdf,image/*" capture="environment" className="text-[15px]" /></div>
              <div><button className="btn-primary">Submit claim</button></div>
            </InfoForm>
          </details>
        )}
      </section>

      <section className="card mt-5 p-5" aria-labelledby="lv-h">
        <h2 id="lv-h" className="text-lg">Leave &amp; attendance</h2>
        {leaves.length > 0 && <ul className="mt-2 space-y-1 text-[15px]">{leaves.map((l) => <li key={l.id} className="flex justify-between gap-3"><span className="text-ink-2">{l.kind === "LEAVE" ? "Leave" : "Regularisation"} · {date(l.fromDate)}{n(l.days) > 1 ? ` (${n(l.days)} days)` : ""}</span><span className={l.status === "APPROVED" ? "chip-ok" : l.status === "REJECTED" ? "chip-bad" : "chip-wait"}>{l.status === "APPROVED" ? "Approved" : l.status === "REJECTED" ? "Rejected" : "Pending"}</span></li>)}</ul>}
        {own && (
          <InfoForm action={applyLeave} className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="lv-kind">Request</label><select id="lv-kind" name="kind" className="input"><option value="LEAVE">Leave</option><option value="REGULARISATION">Regularise attendance</option></select></div>
            <div><label className="label" htmlFor="lv-reason">Reason</label><input id="lv-reason" name="reason" className="input" /></div>
            <div><label className="label" htmlFor="lv-from">From</label><input id="lv-from" name="from" type="date" className="input" required /></div>
            <div><label className="label" htmlFor="lv-to">To</label><input id="lv-to" name="to" type="date" className="input" /></div>
            <div><button className="btn-primary">Send</button></div>
          </InfoForm>
        )}
      </section>
      <p className="mt-5 text-center text-sm text-muted-2">Fewer HR queries — find your payslips, Form 16 and leave here yourself.</p>
    </div>
  );
}
