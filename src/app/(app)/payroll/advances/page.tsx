import { canAdmin, canEdit, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr } from "@/lib/format";
import { demoMode } from "@/lib/mobile";
import { addMonths, monthLabel } from "@/lib/payroll";
import { currentPayrollMonth, n } from "@/lib/payroll-db";
import { InfoForm } from "@/components/info-form";
import { Notice } from "@/components/bits";
import { PageHeader } from "@/components/ui";
import { createAdvance, decideAdvance, payOneTime } from "./actions";

export const metadata = { title: "Advances & loans" };

const KIND = { ONE_TIME: "One-time payment", ADVANCE: "Salary advance", LOAN: "Employee loan" } as const;

export default async function Advances() {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const [list, emps, month] = await Promise.all([
    db.advance.findMany({ where: { organizationId: s.org.id }, include: { employee: { select: { name: true } } }, orderBy: [{ createdAt: "desc" }], take: 50 }),
    db.employee.findMany({ where: { organizationId: s.org.id, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { code: "asc" } }),
    currentPayrollMonth(s.org.id),
  ]);
  const director = canAdmin(s.role);
  const demo = demoMode();
  const refField = (id: string) => (
    <div><label className="label" htmlFor={id}>Bank UTR{demo ? " (optional on the demo site)" : ""}</label><input id={id} name="reference" className="input" required={!demo} /></div>
  );
  const sub = (a: (typeof list)[number]) => {
    if (a.kind === "ONE_TIME") return a.status === "CLOSED" ? "Paid instantly" : "";
    if (a.status === "REQUESTED") return `${a.viaApp ? "Requested in app · " : ""}recover ₹${n(a.emi).toLocaleString("en-IN")} × ${a.instalments}`;
    if (a.status === "ACTIVE") return `${a.kind === "LOAN" ? `${n(a.interestRate)}% interest · ` : ""}EMI ${inr(a.emi)} × ${a.instalments} · ${inr(a.recovered)} recovered`;
    return a.status === "CLOSED" ? "Fully recovered" : "Rejected";
  };
  return (
    <>
      <PageHeader eyebrow="Pay employees" title="One-time payments, advances & loans" />
      <section className="card p-[22px]" aria-label="Payments, advances and loans">
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-ink">{a.title} · {a.employee.name}</span>
                  <span className="text-sm text-muted-2">{KIND[a.kind]} · {sub(a)}{a.paidAt ? ` · ${date(a.paidAt)}` : ""}</span>
                </span>
                <span className="text-lg text-ink">{inr(a.amount)}</span>
                {a.status === "REQUESTED" && director ? (
                  <InfoForm action={decideAdvance} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={a.id} />
                    {!demo && <input name="reference" aria-label="Bank UTR" placeholder="Bank UTR" className="input min-h-9 w-40 py-1 text-sm" />}
                    <button name="decision" value="approve" className="btn-primary min-h-9 px-3 py-1 text-sm">Approve &amp; pay</button>
                    <button name="decision" value="reject" className="btn-secondary min-h-9 px-3 py-1 text-sm">Reject</button>
                  </InfoForm>
                ) : <span className={a.status === "REQUESTED" ? "chip-wait" : a.status === "REJECTED" ? "chip-bad" : a.status === "ACTIVE" ? "chip-muted" : "chip-ok"}>{a.status === "REQUESTED" ? "To approve" : a.status === "ACTIVE" ? "Recovering" : a.status === "CLOSED" ? (a.kind === "ONE_TIME" ? "Paid" : "Closed") : "Rejected"}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="text-muted">Nothing yet.</p>}
      </section>
      <div className="mt-4"><Notice kind="info">Recoveries deducted from salary automatically each month.</Notice></div>

      {canEdit(s.role) && emps.length > 0 && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {director && (
            <section className="card p-[22px]" aria-labelledby="ot-h">
              <h2 id="ot-h" className="text-xl">Pay now</h2>
              <p className="mt-1 text-sm text-muted">Joining bonus, referral bonus or a reimbursement outside payroll.</p>
              <InfoForm action={payOneTime} className="mt-3 grid gap-3">
                <div><label className="label" htmlFor="ot-emp">Employee</label><select id="ot-emp" name="employeeId" className="input">{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></div>
                <div><label className="label" htmlFor="ot-title">What for</label><input id="ot-title" name="title" className="input" placeholder="Joining bonus" /></div>
                <div><label className="label" htmlFor="ot-amt">Amount (₹)</label><input id="ot-amt" name="amount" inputMode="numeric" className="input" required /></div>
                {refField("ot-ref")}
                <div><button className="btn-primary">Pay</button></div>
              </InfoForm>
            </section>
          )}
          <section className="card p-[22px]" aria-labelledby="adv-h">
            <h2 id="adv-h" className="text-xl">Advance or loan</h2>
            <p className="mt-1 text-sm text-muted">Paid out after a director approves; EMIs come off salary.</p>
            <InfoForm action={createAdvance} className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><label className="label" htmlFor="ad-emp">Employee</label><select id="ad-emp" name="employeeId" className="input">{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></div>
              <div><label className="label" htmlFor="ad-kind">Type</label><select id="ad-kind" name="kind" className="input"><option value="ADVANCE">Salary advance</option><option value="LOAN">Employee loan (0% interest)</option></select></div>
              <div><label className="label" htmlFor="ad-amt">Amount (₹)</label><input id="ad-amt" name="amount" inputMode="numeric" className="input" required /></div>
              <div><label className="label" htmlFor="ad-n">Recover over (months)</label><input id="ad-n" name="instalments" type="number" min={1} max={60} defaultValue={2} className="input" /></div>
              <div><label className="label" htmlFor="ad-start">First recovery</label>
                <select id="ad-start" name="startMonth" className="input" defaultValue={addMonths(month, 1)}>{[0, 1, 2].map((i) => addMonths(month, i)).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></div>
              <div className="sm:col-span-2"><button className="btn-primary">Send for approval</button></div>
            </InfoForm>
          </section>
        </div>
      )}
    </>
  );
}
