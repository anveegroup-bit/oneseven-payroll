import Link from "next/link";
import { requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr } from "@/lib/format";
import { computeRun, currentPayrollMonth, fundingBalance, n, settingsFor, storedTotals } from "@/lib/payroll-db";
import { monthLabel, payDate } from "@/lib/payroll";
import { Notice } from "@/components/bits";
import { IconApprove, IconPeople, IconReport, IconRun } from "@/components/icons";
import { FILING_LABEL } from "@/lib/labels";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const org = s.org.id;
  const { notice } = await searchParams;
  const settings = await settingsFor(org);
  const month = await currentPayrollMonth(org);
  const [run, balance, approvals, leaves, claims, advances, filings, people] = await Promise.all([
    db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: org, month } }, include: { lines: true } }),
    fundingBalance(org),
    db.approvalRequest.count({ where: { organizationId: org, status: "IN_REVIEW" } }),
    db.leaveRequest.count({ where: { organizationId: org, status: "PENDING" } }),
    db.reimbursement.count({ where: { organizationId: org, status: { in: ["SUBMITTED", "BILL_MISSING"] } } }),
    db.advance.count({ where: { organizationId: org, status: "REQUESTED" } }),
    db.complianceFiling.findMany({ where: { organizationId: org, status: { in: ["DUE", "SCHEDULED"] } }, orderBy: { dueOn: "asc" }, take: 4 }),
    db.employee.count({ where: { organizationId: org, status: "ACTIVE" } }),
  ]);
  const totals = run && run.status !== "DRAFT" ? storedTotals(run.lines) : (await computeRun(org, month, settings)).totals;
  const status = !run ? "Not started" : run.status === "DRAFT" ? "Draft" : run.status === "FINALIZED" ? "Transfers sent" : "Paid";
  const todo = [
    { n: approvals, label: approvals === 1 ? "approval in review" : "approvals in review", href: "/payroll/approvals" },
    { n: leaves, label: leaves === 1 ? "leave or regularisation request" : "leave & regularisation requests", href: "/payroll/attendance" },
    { n: claims, label: claims === 1 ? "claim to check" : "claims to check", href: "/payroll/claims" },
    { n: advances, label: advances === 1 ? "advance request" : "advance requests", href: "/payroll/advances" },
  ].filter((t) => t.n > 0);
  return (
    <div className="mx-auto max-w-[980px]">
      <header className="mb-6">
        <p className="eyebrow mb-1">Payroll admin</p>
        <h1 className="text-[clamp(26px,3vw,34px)] leading-tight text-ink">Hi, {s.user.name.split(" ")[0]}</h1>
        <p className="text-muted">{s.org.name} · {people} employees</p>
      </header>
      {notice && <div className="mb-5"><Notice kind={notice === "denied" ? "warn" : "ok"}>{notice === "reset" ? "Your password has been changed." : notice === "welcome" ? `Welcome to ${s.org.name}!` : "Your role doesn't have access to that page."}</Notice></div>}
      {!settings && <div className="mb-5"><Notice kind="info">Add your company PAN, TAN and PF details first. <Link href="/payroll/setup" className="link">Company setup</Link></Notice></div>}

      <section aria-labelledby="run-h" className="rounded-[18px] bg-gradient-to-br from-[#1b8aa3] to-[#0d5b6d] p-6 text-white shadow-[0_14px_40px_rgba(22,127,151,0.25)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="run-h" className="text-[15px] text-white/80">Payroll · {monthLabel(month)}</h2>
            <p className="mt-1 text-[clamp(34px,6vw,46px)] leading-none font-light">{inr(totals.net)}</p>
            <p className="mt-2 text-[15px] text-white/85">Net pay · {status} · pay day {date(payDate(month, settings?.payDay ?? 0))}</p>
          </div>
          <Link href="/payroll/run" className="btn bg-white text-[#0d5b6d] hover:bg-ink">{run?.status === "DRAFT" || !run ? "Run payroll" : "View payroll"}</Link>
        </div>
      </section>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <section className="card p-5" aria-labelledby="bal-h">
          <h2 id="bal-h" className="text-[15px] text-muted">Payroll account balance</h2>
          <p className="mt-1 text-[32px] font-light text-ink">{inr(balance)}</p>
          <p className={`mt-1 text-sm ${balance >= totals.required ? "text-ok" : "text-amber-200"}`}>
            {balance >= totals.required ? `Sufficient for ${monthLabel(month, true)} (${inr(totals.required)} needed)` : `Add ${inr(totals.required - balance)} before paying ${monthLabel(month, true)}`}
          </p>
          <Link href="/payroll/setup#funds" className="link mt-3 inline-block text-sm">Add funds</Link>
        </section>
        <section className="card p-5" aria-labelledby="todo-h">
          <h2 id="todo-h" className="text-[15px] text-muted">Waiting for you</h2>
          {todo.length ? (
            <ul className="mt-2 space-y-1.5">{todo.map((t) => <li key={t.href}><Link href={t.href} className="text-ink hover:text-focus"><span className="text-focus">{t.n}</span> {t.label}</Link></li>)}</ul>
          ) : <p className="mt-2 text-ink">Nothing pending.</p>}
        </section>
      </div>

      <nav aria-label="Actions" className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { href: "/payroll/people/new", label: "Add employee", Icon: IconPeople },
          { href: "/payroll/run", label: "Run payroll", Icon: IconRun },
          { href: "/payroll/approvals", label: "Approvals", Icon: IconApprove },
          { href: "/payroll/reports", label: "Reports", Icon: IconReport },
        ].map(({ href, label, Icon }) => (
          <Link key={href} href={href} className="tile">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-pay/15 text-focus"><Icon className="h-[22px] w-[22px]" /></span>
            <span className="text-[15.5px]">{label}</span>
          </Link>
        ))}
      </nav>

      <section className="card mt-6 p-[22px]" aria-labelledby="comp-h">
        <div className="flex items-baseline justify-between">
          <h2 id="comp-h" className="text-xl">Coming up</h2>
          <Link href="/payroll/compliance" className="link text-sm">Compliance</Link>
        </div>
        {filings.length ? (
          <ul className="mt-2 divide-y divide-line">
            {filings.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 py-3">
                <span><span className="block text-ink">{FILING_LABEL[f.kind]}</span><span className="text-sm text-muted-2">{f.period} · due {date(f.dueOn)}</span></span>
                <span className="text-ink">{n(f.amount) ? inr(f.amount) : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-muted">No statutory payments due. They appear here when you finalize a payroll.</p>}
      </section>
    </div>
  );
}
