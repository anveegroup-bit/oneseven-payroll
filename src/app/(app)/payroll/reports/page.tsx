import { requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { inr } from "@/lib/format";
import { isMonth, monthKey, monthLabel } from "@/lib/payroll";
import { MonthNav } from "@/components/bits";
import { IconDownload } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { costByMonth } from "./data";

export const metadata = { title: "Reports" };

const REPORTS = [
  { kind: "salary-register", title: "Salary register", hint: "Every component, every employee, for the month" },
  { kind: "ctc", title: "Master CTC report", hint: "CTC and monthly structure of everyone on payroll" },
  { kind: "hr-register", title: "HR register", hint: "Joining, exit, PAN, UAN and bank details" },
  { kind: "variance", title: "Variance report", hint: "Payroll cost month by month this financial year" },
  { kind: "tax", title: "Tax deductions", hint: "Salary paid and TDS per employee this financial year" },
  { kind: "audit", title: "Audit report", hint: "Who changed what, and when" },
];

export default async function Reports({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const q = await searchParams;
  const last = await db.payrollRun.findFirst({ where: { organizationId: s.org.id, status: { not: "DRAFT" } }, orderBy: { month: "desc" } });
  const month = isMonth(q.m) ? q.m : last?.month ?? monthKey(new Date());
  const data = await costByMonth(s.org.id, month, 6);
  const max = Math.max(1, ...data.map((d) => d.cost));
  const W = 560, H = 200, pad = 28, bw = 40, gap = (W - data.length * bw) / data.length;
  return (
    <>
      <PageHeader eyebrow="Payroll" title="Reports" subtitle="Download as Excel-ready CSV. Payslips and the payroll print as PDF."
        actions={<MonthNav month={month} href={(m) => `/payroll/reports?m=${m}`} max={monthKey(new Date())} />} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {REPORTS.filter((r) => r.kind !== "audit" || ["OWNER", "ADMIN", "VIEWER"].includes(s.role)).map((r) => (
            <li key={r.kind}>
              <a href={`/payroll/reports/${r.kind}?m=${month}`} className="card card-hover flex h-full items-start gap-3 p-4">
                <IconDownload className="mt-0.5 h-5 w-5 flex-none text-focus" />
                <span><span className="block text-ink">{r.title}</span><span className="block text-sm text-muted-2">{r.hint}</span><span className="mt-1 block text-xs text-link">Excel (CSV)</span></span>
              </a>
            </li>
          ))}
        </ul>
        <figure className="card p-5">
          <figcaption className="text-ink">Payroll cost by month <span className="text-muted">(₹ lakh)</span></figcaption>
          <svg viewBox={`0 0 ${W} ${H + pad}`} className="mt-3 w-full" role="img" aria-label={`Payroll cost for the six months to ${monthLabel(month)}`}>
            <line x1="0" x2={W} y1={H} y2={H} stroke="#22314a" strokeWidth="1" />
            {data.map((d, i) => {
              const h = (d.cost / max) * (H - 24);
              const x = gap / 2 + i * (bw + gap);
              const lakh = (d.cost / 1e5).toFixed(2);
              return (
                <g key={d.month}>
                  <title>{`${monthLabel(d.month)}: ${inr(d.cost)} payroll cost, ${d.employees} employees`}</title>
                  <rect x={x - gap / 2} y={0} width={bw + gap} height={H} fill="transparent" />
                  {d.cost > 0 && <path d={`M${x},${H} V${H - h + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H} z`} fill={d.month === month ? "#3cc3d9" : "#1f9bb4"} opacity={d.month === month ? 1 : 0.75} />}
                  {(d.month === month || i === 0) && d.cost > 0 && <text x={x + bw / 2} y={H - h - 6} textAnchor="middle" fontSize="12" fill="#c9d2e0">{lakh}</text>}
                  <text x={x + bw / 2} y={H + 18} textAnchor="middle" fontSize="12" fill="#9aa7bc">{monthLabel(d.month, true).split(" ")[0]}</text>
                </g>
              );
            })}
          </svg>
          <table className="sr-only"><caption>Payroll cost by month</caption><tbody>{data.map((d) => <tr key={d.month}><th>{monthLabel(d.month)}</th><td>{inr(d.cost)}</td></tr>)}</tbody></table>
          <p className="mt-2 text-sm text-muted-2">Gross pay, additions and employer PF. Hover a bar for the exact amount.</p>
        </figure>
      </div>
    </>
  );
}
