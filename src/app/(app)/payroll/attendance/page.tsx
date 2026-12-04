import { canEdit, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { date } from "@/lib/format";
import { daysInMonth, isMonth, monthKey, monthLabel } from "@/lib/payroll";
import { currentPayrollMonth, employeesForMonth, n } from "@/lib/payroll-db";
import { InfoForm } from "@/components/info-form";
import { Avatar, MonthNav } from "@/components/bits";
import { PageHeader } from "@/components/ui";
import { decideLeave, importAttendance, saveAttendance } from "./actions";

export const metadata = { title: "Attendance" };

const SOURCE: Record<string, string> = { BIOMETRIC: "Synced from biometric & app", APP: "Synced from biometric & app", CSV: "Imported from CSV", HR: "Entered by HR" };

export default async function Attendance({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const q = await searchParams;
  const month = isMonth(q.m) ? q.m : await currentPayrollMonth(s.org.id);
  const days = daysInMonth(month);
  const [y, mo] = month.split("-").map(Number);
  const [emps, att, run, requests] = await Promise.all([
    employeesForMonth(s.org.id, month),
    db.attendanceMonth.findMany({ where: { month, employee: { organizationId: s.org.id } } }),
    db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: s.org.id, month } } }),
    db.leaveRequest.findMany({ where: { organizationId: s.org.id, OR: [{ status: "PENDING" }, { fromDate: { gte: new Date(y, mo - 1, 1), lt: new Date(y, mo, 1) } }] }, include: { employee: { select: { name: true } } }, orderBy: { createdAt: "desc" } }),
  ]);
  const locked = !!run && run.status !== "DRAFT";
  const edit = canEdit(s.role) && !locked;
  const a = new Map(att.map((x) => [x.employeeId, x]));
  const sources = [...new Set(att.map((x) => SOURCE[x.source]))];
  const approved = requests.filter((r) => r.kind === "LEAVE" && r.status === "APPROVED" && monthKey(r.fromDate) === month).length;
  const pendingReg = requests.filter((r) => r.kind === "REGULARISATION" && r.status === "PENDING").length;
  const lopDays = att.reduce((t, x) => t + n(x.lop), 0);
  const pending = requests.filter((r) => r.status === "PENDING");
  const cell = (id: string, key: "present" | "paidLeave" | "holidays" | "lop", v: number) =>
    edit ? <input aria-label={key} name={`${key}_${id}`} defaultValue={v} inputMode="decimal" className="input min-h-9 w-[72px] px-2 py-1 text-right" /> : <span>{v}</span>;
  return (
    <>
      <PageHeader eyebrow="Payroll" title={`Attendance & leave · ${monthLabel(month).split(" ")[0]}`} subtitle={sources.length ? sources.join(" · ") : "No attendance recorded yet — everyone is paid for the full month."}
        actions={<MonthNav month={month} href={(m) => `/payroll/attendance?m=${m}`} max={monthKey(new Date())} />} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-sm text-muted">Leave requests</p><p className="mt-1 text-2xl text-ink">{approved} approved</p></div>
        <div className="card p-4"><p className="text-sm text-muted">Regularisations</p><p className="mt-1 text-2xl text-ink">{pendingReg} pending</p><p className="text-sm text-muted-2">Manager approval</p></div>
        <div className="card p-4"><p className="text-sm text-muted">Loss of pay</p><p className="mt-1 text-2xl text-ink">{lopDays} days</p><p className="text-sm text-muted-2">Applied in payroll automatically</p></div>
      </div>

      <InfoForm action={saveAttendance} reset={false} className="card overflow-x-auto">
        <input type="hidden" name="month" value={month} />
        <table className="w-full min-w-[720px]">
          <thead className="border-b border-line bg-soft"><tr><th className="th">Employee</th><th className="th num">Present</th><th className="th num">Paid leave</th><th className="th num">Holidays</th><th className="th num">Loss of pay</th><th className="th num">Payable days</th></tr></thead>
          <tbody className="divide-y divide-line">
            {emps.map((e) => {
              const r = a.get(e.id);
              return (
                <tr key={e.id}>
                  <td className="td"><input type="hidden" name="employeeId" value={e.id} /><span className="flex items-center gap-3 text-ink"><Avatar name={e.name} size="sm" />{e.name}</span></td>
                  <td className="td num">{cell(e.id, "present", n(r?.present))}</td>
                  <td className="td num">{cell(e.id, "paidLeave", n(r?.paidLeave))}</td>
                  <td className="td num">{cell(e.id, "holidays", n(r?.holidays))}</td>
                  <td className="td num">{cell(e.id, "lop", n(r?.lop))}</td>
                  <td className="td num text-ink">{days - n(r?.lop)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {edit && <div className="border-t border-line p-4"><button className="btn-primary">Save attendance</button></div>}
        {locked && <p className="border-t border-line p-4 text-sm text-muted">Payroll for {monthLabel(month)} is finalized, so attendance is locked.</p>}
      </InfoForm>

      {edit && (
        <details className="card mt-4 p-5">
          <summary className="cursor-pointer text-ink">Import from biometric / spreadsheet (CSV)</summary>
          <p className="mt-2 text-sm text-muted">Columns: <code>code, present, paid_leave, holidays, lop</code>. Export this from your biometric system or attendance sheet.</p>
          <InfoForm action={importAttendance} className="mt-3 flex flex-wrap items-center gap-3">
            <input type="hidden" name="month" value={month} />
            <input type="file" name="file" accept=".csv,text/csv" aria-label="CSV file" className="text-[15px]" required />
            <button className="btn-secondary">Import</button>
          </InfoForm>
        </details>
      )}

      <section className="card mt-6 p-[22px]" aria-labelledby="req-h">
        <h2 id="req-h" className="text-xl">Requests</h2>
        {requests.length ? (
          <ul className="mt-1 divide-y divide-line">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1"><span className="block text-ink">{r.employee.name} · {r.kind === "LEAVE" ? `Leave, ${n(r.days)} ${n(r.days) === 1 ? "day" : "days"}` : "Regularisation"}</span>
                  <span className="text-sm text-muted-2">{date(r.fromDate)}{+r.toDate !== +r.fromDate ? ` – ${date(r.toDate)}` : ""}{r.reason ? ` · ${r.reason}` : ""}</span></span>
                {r.status === "PENDING" && canEdit(s.role) ? (
                  <InfoForm action={decideLeave} className="flex gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <button name="decision" value="approve" className="btn-primary min-h-9 px-3 py-1 text-sm">Approve</button>
                    <button name="decision" value="reject" className="btn-secondary min-h-9 px-3 py-1 text-sm">Reject</button>
                  </InfoForm>
                ) : <span className={r.status === "APPROVED" ? "chip-ok" : r.status === "REJECTED" ? "chip-bad" : "chip-wait"}>{r.status === "APPROVED" ? "Approved" : r.status === "REJECTED" ? "Rejected" : "Pending"}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-muted">No requests this month.</p>}
        <p className="mt-2 text-sm text-muted-2">{pending.length ? `${pending.length} waiting. ` : ""}Employees apply from My Pay.</p>
      </section>
    </>
  );
}
