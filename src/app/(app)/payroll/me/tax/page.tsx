import { notFound } from "next/navigation";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { inr } from "@/lib/format";
import { annualTax, fyMonths, hraExemption, monthLabel, STD_DEDUCTION, taxableIncome } from "@/lib/payroll";
import { employeeForUser, n } from "@/lib/payroll-db";
import { PrintButton } from "@/components/client-buttons";

export const metadata = { title: "Tax statement" };

/** Annual salary & TDS statement with Form 16 Part B details. Part A (TDS certificate) comes from TRACES. */
export default async function TaxStatement({ searchParams }: { searchParams: Promise<{ fy?: string; emp?: string }> }) {
  const s = await requireSession({ app: "payroll" });
  const q = await searchParams;
  if (!q.fy || !/^\d{4}-\d{2}$/.test(q.fy)) notFound();
  const e = q.emp && canEdit(s.role) ? await db.employee.findFirst({ where: { id: q.emp, organizationId: s.org.id } }) : await employeeForUser(s.org.id, s.user.id);
  if (!e) notFound();
  const [lines, decl, st] = await Promise.all([
    db.payrollLine.findMany({ where: { employeeId: e.id, run: { month: { in: fyMonths(q.fy) }, status: { not: "DRAFT" } } }, include: { run: { select: { month: true } } }, orderBy: { run: { month: "asc" } } }),
    db.taxDeclaration.findUnique({ where: { employeeId_fy: { employeeId: e.id, fy: q.fy } }, omit: { proof: true } }),
    db.payrollSettings.findUnique({ where: { organizationId: s.org.id } }),
  ]);
  const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((a, l) => a + f(l), 0);
  const gross = sum((l) => n(l.gross) + n(l.addition)), basic = sum((l) => n(l.basic)), hra = sum((l) => n(l.hra)), pf = sum((l) => n(l.pfEmployee)), pt = sum((l) => n(l.pt)), tds = sum((l) => n(l.tds));
  const regime = decl?.regime ?? e.taxRegime;
  const inputs = { regime, annualGross: gross, basicAnnual: basic, hraAnnual: hra, rentAnnual: n(decl?.rentPaidAnnual) || n(e.rentPaidMonthly) * 12, metro: e.metroCity, pfEmployeeAnnual: pf, ptAnnual: pt, sec80c: n(decl?.sec80c), sec80d: n(decl?.sec80d), homeLoanInterest: n(decl?.homeLoanInterest), otherDeductions: n(decl?.otherDeductions) };
  const taxable = taxableIncome(inputs);
  const tax = annualTax(taxable, regime);
  const rows: [string, number][] = [
    ["Gross salary paid", gross],
    ["Standard deduction", -STD_DEDUCTION[regime]],
    ...(regime === "OLD" ? ([["HRA exemption", -hraExemption(inputs)], ["Professional tax", -pt], ["Chapter VI-A (80C incl. PF, 80D, other)", -(Math.min(150_000, inputs.sec80c + pf) + Math.min(100_000, inputs.sec80d) + inputs.otherDeductions)], ["Home-loan interest 24(b)", -Math.min(200_000, inputs.homeLoanInterest)]] as [string, number][]) : []),
    ["Taxable income", taxable],
    ["Tax on income (after rebate, with cess)", tax],
    ["TDS deducted by employer", tds],
  ];
  return (
    <div className="mx-auto max-w-[760px]">
      <div className="no-print mb-4 w-48"><PrintButton label="Download PDF" /></div>
      <article className="rounded-[14px] bg-white p-6 text-[#111827] sm:p-8 print:p-0">
        <h1 className="text-xl font-normal">Salary & tax statement · FY {q.fy}</h1>
        <p className="text-sm text-gray-600">Form 16 Part B details · {st?.legalName ?? s.org.name} · TAN {st?.tan ?? "—"}</p>
        <p className="mt-3 text-[15px]">{e.name} · {e.code} · PAN {e.pan ?? "—"} · {regime === "NEW" ? "New regime (115BAC)" : "Old regime"}</p>
        <table className="mt-4 w-full text-[15px]"><tbody>
          {rows.map(([k, v]) => <tr key={k} className="border-b border-gray-200"><td className="py-2">{k}</td><td className="py-2 text-right tabular-nums">{v < 0 ? `− ${inr(-v)}` : inr(v)}</td></tr>)}
        </tbody></table>
        <h2 className="mt-6 text-sm text-gray-500">Month by month</h2>
        <table className="mt-1 w-full text-[14px]"><thead><tr className="border-b border-gray-200 text-gray-500"><th className="py-1 text-left font-normal">Month</th><th className="py-1 text-right font-normal">Gross</th><th className="py-1 text-right font-normal">TDS</th><th className="py-1 text-right font-normal">Net</th></tr></thead>
          <tbody>{lines.map((l) => <tr key={l.id}><td className="py-1">{monthLabel(l.run.month)}</td><td className="py-1 text-right tabular-nums">{(n(l.gross) + n(l.addition)).toLocaleString("en-IN")}</td><td className="py-1 text-right tabular-nums">{n(l.tds).toLocaleString("en-IN")}</td><td className="py-1 text-right tabular-nums">{n(l.net).toLocaleString("en-IN")}</td></tr>)}</tbody></table>
        {!lines.length && <p className="mt-2 text-sm text-gray-500">No salary paid through oneSEVEN Payroll in this year.</p>}
        <p className="mt-5 text-xs text-gray-500">Form 16 Part A (the TDS certificate) is downloaded by your employer from the TRACES portal after the Q4 TDS return is filed. Figures for the current year are year-to-date.</p>
      </article>
    </div>
  );
}
