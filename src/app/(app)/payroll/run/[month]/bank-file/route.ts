import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { csv, isMonth, monthLabel } from "@/lib/payroll";

/** Bulk salary transfer file for corporate net banking (map the columns to your bank's template if it differs). */
export async function GET(_: Request, { params }: { params: Promise<{ month: string }> }) {
  const s = await getSession();
  if (!s || !["OWNER", "ADMIN", "MANAGER"].includes(s.role)) return new Response("Not allowed", { status: 403 });
  const { month } = await params;
  if (!isMonth(month)) return new Response("Bad month", { status: 400 });
  const run = await db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: s.org.id, month } }, include: { lines: { include: { employee: true }, orderBy: { employee: { code: "asc" } } } } });
  if (!run || run.status === "DRAFT") return new Response("Finalize the payroll first", { status: 404 });
  const rows = [["Beneficiary name", "Account number", "IFSC", "Amount", "Mode", "Narration", "Employee code", "Email"]];
  for (const l of run.lines) rows.push([l.employee.name, l.bankAccount ?? "", l.bankIfsc ?? "", Number(l.net).toFixed(2), "NEFT", `Salary ${monthLabel(month, true)}`, l.employee.code, l.employee.email ?? ""]);
  return new Response(csv(rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="salary-transfers-${month}.csv"`, "cache-control": "no-store" } });
}
