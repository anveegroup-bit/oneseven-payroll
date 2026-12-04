import "server-only";
import { db } from "@/lib/db";
import { addMonths, fyMonths, fyOf, monthLabel, structure } from "@/lib/payroll";
import { n, storedTotals } from "@/lib/payroll-db";
import { maskAccount } from "@/lib/mobile";
import { formatUan } from "@/lib/ids";

/** Monthly payroll cost (gross + additions + employer PF/ESI) for the last `count` finalized months. */
export async function costByMonth(orgId: string, upto: string, count = 6) {
  const months = Array.from({ length: count }, (_, i) => addMonths(upto, i - count + 1));
  const runs = await db.payrollRun.findMany({ where: { organizationId: orgId, month: { in: months }, status: { not: "DRAFT" } }, include: { lines: true } });
  return months.map((m) => {
    const r = runs.find((x) => x.month === m);
    if (!r) return { month: m, cost: 0, net: 0, employees: 0 };
    const t = storedTotals(r.lines);
    return { month: m, cost: t.gross + t.addition + t.pfEmployer + t.pfAdmin + t.pfEdli, net: t.net, employees: r.lines.length };
  });
}

export async function report(orgId: string, kind: string, month: string): Promise<{ name: string; rows: unknown[][] } | null> {
  if (kind === "salary-register") {
    const lines = await db.payrollLine.findMany({ where: { run: { organizationId: orgId, month, status: { not: "DRAFT" } } }, include: { employee: true }, orderBy: { employee: { code: "asc" } } });
    return { name: `salary-register-${month}`, rows: [
      ["Code", "Name", "Department", "Paid days", "Basic", "HRA", "Special", "Gross", "Addition", "Reimbursement", "PF (employee)", "ESI (employee)", "PT", "TDS", "Recovery", "Net pay", "PF (employer)", "Bank", "Transfer"],
      ...lines.map((l) => [l.employee.code, l.employee.name, l.employee.department, n(l.payableDays), n(l.basic), n(l.hra), n(l.special), n(l.gross), n(l.addition), n(l.reimb), n(l.pfEmployee), n(l.esiEmployee), n(l.pt), n(l.tds), n(l.recovery), n(l.net), n(l.pfEmployer), `${l.bankName ?? ""} ${maskAccount(l.bankAccount)}`, l.transfer]),
    ] };
  }
  if (kind === "ctc") {
    const es = await db.employee.findMany({ where: { organizationId: orgId, status: "ACTIVE" }, orderBy: { code: "asc" } });
    return { name: "master-ctc", rows: [["Code", "Name", "Department", "Location", "Annual CTC", "Monthly gross", "Basic", "HRA", "Special allowance", "Tax regime"],
      ...es.map((e) => { const s = structure(n(e.annualCtc)); return [e.code, e.name, e.department, e.location, n(e.annualCtc), s.gross, s.basic, s.hra, s.special, e.taxRegime]; })] };
  }
  if (kind === "hr-register") {
    const es = await db.employee.findMany({ where: { organizationId: orgId }, orderBy: { code: "asc" } });
    return { name: "hr-register", rows: [["Code", "Name", "Designation", "Department", "Location", "Joined", "Last day", "Status", "PAN", "PAN verified", "UAN", "Bank", "Bank verified", "Mobile", "Email"],
      ...es.map((e) => [e.code, e.name, e.designation ?? "", e.department, e.location, e.joinedOn.toISOString().slice(0, 10), e.exitOn?.toISOString().slice(0, 10) ?? "", e.status, e.pan ?? "", e.panVerified ? "Yes" : "No", formatUan(e.uan), `${e.bankName ?? ""} ${maskAccount(e.bankAccount)}`, e.bankVerified ? "Yes" : "No", e.phone ?? "", e.email ?? ""])] };
  }
  if (kind === "variance") {
    const months = fyMonths(fyOf(month)).filter((m) => m <= month);
    const data = await costByMonth(orgId, month, months.length);
    return { name: `variance-${fyOf(month)}`, rows: [["Month", "Employees", "Payroll cost", "Net pay", "Change vs previous month"],
      ...data.map((d, i) => [monthLabel(d.month), d.employees, d.cost, d.net, i ? d.cost - data[i - 1].cost : ""])] };
  }
  if (kind === "tax") {
    const fy = fyOf(month);
    const lines = await db.payrollLine.findMany({ where: { run: { organizationId: orgId, month: { in: fyMonths(fy) }, status: { not: "DRAFT" } } }, include: { employee: true } });
    const by = new Map<string, { e: (typeof lines)[number]["employee"]; gross: number; tds: number; pf: number; pt: number }>();
    for (const l of lines) {
      const x = by.get(l.employeeId) ?? { e: l.employee, gross: 0, tds: 0, pf: 0, pt: 0 };
      x.gross += n(l.gross) + n(l.addition); x.tds += n(l.tds); x.pf += n(l.pfEmployee); x.pt += n(l.pt);
      by.set(l.employeeId, x);
    }
    return { name: `tax-deductions-${fy}`, rows: [["Code", "Name", "PAN", "Regime", "Salary paid (FY)", "TDS (FY)", "PF (employee, FY)", "PT (FY)"],
      ...[...by.values()].sort((a, b) => a.e.code.localeCompare(b.e.code)).map((x) => [x.e.code, x.e.name, x.e.pan ?? "", x.e.taxRegime, x.gross, x.tds, x.pf, x.pt])] };
  }
  if (kind === "audit") {
    const logs = await db.auditLog.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" }, take: 2000 });
    const users = new Map((await db.user.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.userId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return { name: "audit-report", rows: [["When", "Who", "Action", "Record", "Detail"], ...logs.map((l) => [l.createdAt.toISOString(), users.get(l.userId ?? "") ?? "", l.action, `${l.entity}${l.entityId ? ":" + l.entityId : ""}`, l.detail ? JSON.stringify(l.detail) : ""])] };
  }
  return null;
}
