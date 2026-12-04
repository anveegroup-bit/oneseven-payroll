import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { inWords, inr } from "@/lib/format";
import { formatUan } from "@/lib/ids";
import { maskAccount } from "@/lib/mobile";
import { monthLabel } from "@/lib/payroll";
import { n } from "@/lib/payroll-db";
import { appUrl } from "@/lib/app-url";
import { PrintButton } from "@/components/client-buttons";
import { ShareWhatsApp } from "@/components/share-whatsapp";

export const metadata = { title: "Payslip" };

export default async function Payslip({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession({ app: "payroll" });
  const { id } = await params;
  const l = await db.payrollLine.findFirst({ where: { id, run: { organizationId: s.org.id, status: { not: "DRAFT" } } }, include: { employee: true, run: true } });
  if (!l || (s.role === "EMPLOYEE" && l.employee.userId !== s.user.id)) notFound();
  const st = await db.payrollSettings.findUnique({ where: { organizationId: s.org.id } });
  const e = l.employee;
  const earnings = [["Basic", l.basic], ["House rent allowance", l.hra], ["Special allowance", l.special], [l.additionNote ?? "Addition", l.addition], ["Reimbursements", l.reimb]].filter(([, v]) => n(v as never) > 0) as [string, unknown][];
  const deductions = [["Provident fund", l.pfEmployee], ["ESI", l.esiEmployee], ["Professional tax", l.pt], ["Income tax (TDS)", l.tds], ["Advance / loan recovery", l.recovery]].filter(([, v]) => n(v as never) > 0) as [string, unknown][];
  const totalEarn = earnings.reduce((a, [, v]) => a + n(v as never), 0);
  const totalDed = deductions.reduce((a, [, v]) => a + n(v as never), 0);
  const link = `${await appUrl()}/payroll/payslip/${l.id}`;
  return (
    <div className="mx-auto max-w-[820px]">
      <div className="no-print mb-4 flex flex-wrap gap-3">
        <div className="w-48"><PrintButton label="Download PDF" /></div>
        {e.phone && <ShareWhatsApp phone={e.phone} text={`Hi ${e.name.split(" ")[0]}, your ${monthLabel(l.run.month)} payslip is ready. Net pay credited: ${inr(l.net)}. ${link}`} />}
      </div>
      <article className="rounded-[14px] bg-white p-6 text-[#111827] sm:p-8 print:rounded-none print:p-0" aria-label="Payslip">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
          <div><h1 className="text-xl font-normal">{st?.legalName ?? s.org.name}</h1><p className="text-sm text-gray-600">{s.org.name !== st?.legalName ? s.org.name + " · " : ""}PAN {st?.pan ?? "—"} · TAN {st?.tan ?? "—"}</p></div>
          <div className="text-right"><p className="text-sm text-gray-500">Payslip</p><p className="text-lg">{monthLabel(l.run.month)}</p></div>
        </header>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-b border-gray-200 py-4 text-[14px] sm:grid-cols-3">
          {[["Name", e.name], ["Employee code", e.code], ["Designation", e.designation ?? "—"], ["Department", e.department], ["PAN", e.pan ?? "—"], ["UAN", formatUan(e.uan) || "—"], ["Bank", `${l.bankName ?? ""} ${maskAccount(l.bankAccount)}`], ["Paid days", `${n(l.payableDays)} of ${l.daysInMonth}`], ["Tax regime", e.taxRegime === "NEW" ? "New" : "Old"]].map(([k, v]) => (
            <div key={k}><dt className="text-gray-500">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <div className="grid gap-6 py-4 sm:grid-cols-2">
          {([["Earnings", earnings, totalEarn], ["Deductions", deductions, totalDed]] as const).map(([title, rows, total]) => (
            <table key={title} className="w-full text-[14px]">
              <thead><tr className="border-b border-gray-200"><th className="py-1.5 text-left font-normal text-gray-500">{title}</th><th className="py-1.5 text-right font-normal text-gray-500">₹</th></tr></thead>
              <tbody>{rows.map(([k, v]) => <tr key={k}><td className="py-1">{k}</td><td className="py-1 text-right tabular-nums">{n(v as never).toLocaleString("en-IN")}</td></tr>)}</tbody>
              <tfoot><tr className="border-t border-gray-200"><td className="py-1.5">Total</td><td className="py-1.5 text-right tabular-nums">{total.toLocaleString("en-IN")}</td></tr></tfoot>
            </table>
          ))}
        </div>
        <div className="rounded-lg bg-gray-100 p-4">
          <p className="flex justify-between text-lg"><span>Net pay</span><span>{inr(l.net)}</span></p>
          <p className="text-sm text-gray-600">{inWords(n(l.net))}</p>
        </div>
        <p className="mt-4 text-xs text-gray-500">Employer contributions (not part of take-home): PF {inr(l.pfEmployer)}{n(l.esiEmployer) ? ` · ESI ${inr(l.esiEmployer)}` : ""}. {l.utr ? `Credited · ref ${l.utr}.` : ""} This is a computer-generated payslip and needs no signature.</p>
      </article>
    </div>
  );
}
