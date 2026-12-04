import Link from "next/link";
import { notFound } from "next/navigation";
import { canAdmin, canEdit, canManage, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr, num } from "@/lib/format";
import { maskAccount } from "@/lib/mobile";
import { addMonths, explainVariance, isMonth, monthKey, monthLabel, payDate, structure } from "@/lib/payroll";
import { computeRun, fundingBalance, n, settingsFor, storedTotals } from "@/lib/payroll-db";
import { InfoForm } from "@/components/info-form";
import { Avatar, KV, MonthNav, Notice } from "@/components/bits";
import { IconCheck, IconDownload } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { finalizeRun, markCredited, setAddition } from "../actions";

export const metadata = { title: "Run payroll" };

type Row = { id: string; employeeId: string; name: string; dept: string; gross: number; addition: number; additionNote: string | null; reimb: number; tds: number; pf: number; pt: number; esi: number; recovery: number; net: number; lopDays: number; bank: string; transfer?: string; utr?: string | null };

export default async function RunMonth({ params }: { params: Promise<{ month: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const { month } = await params;
  if (!isMonth(month) || month > monthKey(new Date())) notFound();
  const settings = await settingsFor(s.org.id);
  const stored = await db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: s.org.id, month } }, include: { lines: { include: { employee: true }, orderBy: { employee: { code: "asc" } } } } });
  const locked = !!stored && stored.status !== "DRAFT";
  const [live, balance, prevRun, preparer, pendingRevisions] = await Promise.all([
    locked ? null : computeRun(s.org.id, month, settings),
    fundingBalance(s.org.id),
    db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: s.org.id, month: addMonths(month, -1) } }, include: { lines: { include: { employee: true } } } }),
    stored?.preparedById ? db.user.findUnique({ where: { id: stored.preparedById }, select: { name: true } }) : null,
    db.approvalRequest.count({ where: { organizationId: s.org.id, status: "IN_REVIEW", kind: "SALARY_REVISION" } }),
  ]);

  const rows: Row[] = locked
    ? stored!.lines.map((l) => ({ id: l.id, employeeId: l.employeeId, name: l.employee.name, dept: l.employee.department, gross: n(l.gross), addition: n(l.addition), additionNote: l.additionNote, reimb: n(l.reimb), tds: n(l.tds), pf: n(l.pfEmployee), pt: n(l.pt), esi: n(l.esiEmployee), recovery: n(l.recovery), net: n(l.net), lopDays: l.daysInMonth - n(l.payableDays), bank: `${l.bankName ?? ""} ${maskAccount(l.bankAccount)}`, transfer: l.transfer, utr: l.utr }))
    : live!.lines.map((l) => ({ id: l.employee.id, employeeId: l.employee.id, name: l.employee.name, dept: l.employee.department, gross: l.gross, addition: l.addition, additionNote: l.additionNote, reimb: l.reimb, tds: l.tds, pf: l.pfEmployee, pt: l.pt, esi: l.esiEmployee, recovery: l.recovery, net: l.net, lopDays: l.lopDays, bank: `${l.employee.bankName ?? ""} ${maskAccount(l.employee.bankAccount)}` }));
  const totals = locked ? storedTotals(stored!.lines) : live!.totals;
  const locations = [...new Set((locked ? stored!.lines.map((l) => l.employee.location) : live!.lines.map((l) => l.employee.location)))];

  // Plain-words summary of additions and standard deductions.
  const adds = rows.filter((r) => r.addition > 0).map((r) => `${r.additionNote ?? "Addition"} of ${inr(r.addition)} added for ${r.name}`);
  const same = (f: (r: Row) => number) => rows.length > 0 && rows.every((r) => f(r) === f(rows[0]));
  const ded = same((r) => r.pf) && same((r) => r.pt) ? `PF ${inr(rows[0]?.pf)} and PT ${inr(rows[0]?.pt)} deducted for each employee` : "PF and PT deducted as applicable";
  const recov = rows.filter((r) => r.recovery > 0).map((r) => `${inr(r.recovery)} recovered from ${r.name}`);
  const lop = rows.filter((r) => r.lopDays > 0).map((r) => `${r.lopDays} days loss of pay for ${r.name}`);

  const prevLines = prevRun && prevRun.status !== "DRAFT" ? prevRun.lines.map((l) => ({ employeeId: l.employeeId, name: l.employee.name, gross: n(l.gross), addition: n(l.addition), net: n(l.net), payableDays: n(l.payableDays), daysInMonth: l.daysInMonth, fullGross: Math.round((n(l.gross) * l.daysInMonth) / Math.max(1, n(l.payableDays))) })) : [];
  const curLines = locked
    ? stored!.lines.map((l) => ({ employeeId: l.employeeId, name: l.employee.name, gross: n(l.gross), addition: n(l.addition), net: n(l.net), payableDays: n(l.payableDays), daysInMonth: l.daysInMonth, fullGross: Math.round((n(l.gross) * l.daysInMonth) / Math.max(1, n(l.payableDays))) }))
    : live!.lines.map((l) => ({ employeeId: l.employee.id, name: l.employee.name, gross: l.gross, addition: l.addition, net: l.net, payableDays: l.payableDays, daysInMonth: l.daysInMonth, fullGross: structure(l.annualCtc).gross }));
  const v = prevLines.length ? explainVariance(prevLines, curLines) : null;

  const director = canAdmin(s.role);
  const preparedByMe = settings?.makerChecker && stored?.preparedById === s.user.id;
  const short = Math.max(0, totals.required - balance);
  const prevMonthLabel = monthLabel(addMonths(month, -1)).split(" ")[0];
  const statusChip = !stored || stored.status === "DRAFT" ? <span className="chip-muted">Draft</span> : stored.status === "PAID" ? <span className="chip-ok">Paid ✓</span> : <span className="chip-wait">Transfers sent</span>;

  return (
    <>
      <PageHeader eyebrow="Payroll" title={`Run payroll · ${monthLabel(month)}`}
        subtitle={`${rows.length} ${rows.length === 1 ? "employee" : "employees"} · ${locations.join(", ")} · pay day ${date(payDate(month, settings?.payDay ?? 0))}`}
        actions={<><MonthNav month={month} href={(m) => `/payroll/run/${m}`} max={monthKey(new Date())} />{statusChip}</>} />

      <section className="card overflow-x-auto" aria-label="Payroll">
        <table className="w-full min-w-[860px]">
          <thead className="border-b border-line bg-soft"><tr><th className="th">Employee</th><th className="th">Department</th><th className="th num">Gross</th><th className="th num">Addition</th><th className="th num">Reimb.</th><th className="th num">TDS</th><th className="th num">Net pay</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="td"><span className="flex items-center gap-3 text-ink"><Avatar name={r.name} size="sm" />{locked ? <Link href={`/payroll/payslip/${r.id}`} className="hover:text-focus">{r.name}</Link> : <Link href={`/payroll/people/${r.employeeId}`} className="hover:text-focus">{r.name}</Link>}</span></td>
                <td className="td">{r.dept}</td>
                <td className="td num">{num(r.gross)}{r.lopDays > 0 && <span className="block text-xs text-amber-200">{r.lopDays}d LOP</span>}</td>
                <td className={`td num ${r.addition ? "text-ok" : ""}`}>{r.addition ? `+${num(r.addition)}` : "–"}</td>
                <td className="td num">{num(r.reimb, true)}</td>
                <td className="td num">{num(r.tds, true)}</td>
                <td className="td num text-ink">{num(r.net)}{r.recovery > 0 && <span className="block text-xs text-muted-2">−{num(r.recovery)} recovery</span>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line-2 bg-soft/60"><tr>
            <td className="td text-ink" colSpan={2}>Total</td><td className="td num text-ink">{num(totals.gross)}</td><td className="td num text-ink">{num(totals.addition)}</td><td className="td num text-ink">{num(totals.reimb)}</td><td className="td num text-ink">{num(totals.tds)}</td><td className="td num text-ink">{num(totals.net)}</td>
          </tr></tfoot>
        </table>
      </section>
      <p className="mt-3 rounded-[10px] border border-line bg-card px-4 py-3 text-[15px] text-ink-2">✎ {[...adds, ded, ...recov, ...lop].join(" · ")}</p>
      {v && (
        <div className="mt-3"><Notice kind={v.ok ? "ok" : "warn"}>
          Variance check: {monthLabel(month).split(" ")[0]} is {v.diff === 0 ? `the same as ${prevMonthLabel}` : `${inr(Math.abs(v.diff))} ${v.diff > 0 ? "higher" : "lower"} than ${prevMonthLabel}`}{v.reasons.length ? ` — explained by ${v.reasons.join(", ")}` : v.diff ? " — check the changes before paying" : ""}
        </Notice></div>
      )}

      {!locked && canEdit(s.role) && (
        <details className="card mt-5 p-5">
          <summary className="cursor-pointer text-ink">Edit payroll · add a bonus or one-time payment</summary>
          <InfoForm action={setAddition} className="mt-3 grid gap-3 sm:grid-cols-[1fr_160px_1fr_auto] sm:items-end">
            <input type="hidden" name="month" value={month} />
            <div><label className="label" htmlFor="employeeId">Employee</label><select id="employeeId" name="employeeId" className="input">{rows.map((r) => <option key={r.employeeId} value={r.employeeId}>{r.name}</option>)}</select></div>
            <div><label className="label" htmlFor="amount">Amount (₹, 0 removes)</label><input id="amount" name="amount" inputMode="numeric" className="input" required /></div>
            <div><label className="label" htmlFor="note">What for</label><input id="note" name="note" className="input" placeholder="Performance bonus" /></div>
            <button className="btn-secondary">Save</button>
          </InfoForm>
          {pendingRevisions > 0 && <p className="mt-3 text-sm text-amber-200">{pendingRevisions} salary {pendingRevisions === 1 ? "revision is" : "revisions are"} still in review. <Link className="link" href="/payroll/approvals">Approvals</Link></p>}
        </details>
      )}

      <section className="mt-6 grid gap-5 lg:grid-cols-[1fr_340px]" aria-labelledby="fin-h">
        <div className="card p-[22px]">
          <h2 id="fin-h" className="text-xl">Finalize payroll · {monthLabel(month)}</h2>
          <dl className="mt-2">
            <KV k="Net salaries" v={inr(totals.net)} />
            <KV k="PF (employee + employer)" v={inr(totals.pf)} />
            {totals.pfAdmin + totals.pfEdli > 0 && <KV k="EPFO admin & EDLI charges" v={inr(totals.pfAdmin + totals.pfEdli)} />}
            {totals.esi > 0 && <KV k="ESI (employee + employer)" v={inr(totals.esi)} />}
            <KV k="Professional tax" v={inr(totals.pt)} />
            <KV k="TDS" v={inr(totals.tds)} />
            <KV k="Total required" v={inr(totals.required)} strong />
          </dl>
          {stored?.preparedById && !locked && <p className="mt-2 text-sm text-muted-2">Prepared by {preparer?.name ?? "a team member"}.</p>}
        </div>
        <div className="card flex flex-col gap-4 p-[22px]">
          <div>
            <p className="text-sm text-muted">Account balance</p>
            <p className="text-[30px] font-light text-ink">{inr(balance)}</p>
            {!locked && (short ? <p className="text-sm text-amber-200">Short by {inr(short)} · <Link className="link" href="/payroll/setup#funds">Add funds</Link></p> : <p className="text-sm text-ok">Sufficient ✓</p>)}
          </div>
          {!locked && (director
            ? <InfoForm action={finalizeRun} reset={false}>
                <input type="hidden" name="month" value={month} />
                {preparedByMe && <p className="mb-2 text-sm text-amber-200">You prepared this payroll; another director must finalize it.</p>}
                <button className="btn-primary w-full" disabled={!!short || !!preparedByMe || !rows.length}>Finalize &amp; pay</button>
              </InfoForm>
            : <p className="text-sm text-muted">A director or admin finalizes and pays.</p>)}
          {locked && <p className={stored!.status === "PAID" ? "flex items-center gap-2 text-lg text-ok" : "text-lg text-amber-200"}>{stored!.status === "PAID" ? <><IconCheck className="h-6 w-6" />Paid</> : "Waiting for bank"}</p>}
        </div>
      </section>

      {locked && (
        <section className="card mt-6 p-[22px]" aria-labelledby="tr-h">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="tr-h" className="text-xl">Transfers</h2>
            {canManage(s.role) && <a href={`/payroll/run/${month}/bank-file`} className="link inline-flex items-center gap-1.5 text-sm"><IconDownload className="h-4 w-4" />Bank upload file (CSV)</a>}
          </div>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead><tr className="border-b border-line"><th className="th">Transfer</th><th className="th">Bank</th><th className="th num">Amount</th><th className="th">Status</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="td text-ink">{r.name}</td><td className="td">{r.bank}</td><td className="td num">{inr(r.net)}</td>
                    <td className="td">{r.transfer === "CREDITED" ? <span className="chip-ok" title={r.utr ?? undefined}>Credited</span> : r.transfer === "FAILED" ? <span className="chip-bad">Failed</span> : <span className="chip-wait">Sent to bank</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {stored!.status === "FINALIZED" && canManage(s.role) && (
            <InfoForm action={markCredited} className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
              <input type="hidden" name="month" value={month} />
              <div><label className="label" htmlFor="reference">Bank batch reference / UTR</label><input id="reference" name="reference" className="input" required /></div>
              <button className="btn-primary">Mark all credited</button>
            </InfoForm>
          )}
          {stored!.status === "PAID" && <p className="mt-3 text-sm text-muted-2">Payslips are in each employee&apos;s My Pay and were emailed to them. <Link href="/payroll/compliance" className="link">See PF, PT and TDS payments</Link></p>}
        </section>
      )}
    </>
  );
}
