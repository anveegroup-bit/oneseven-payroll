import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { csv, ecrText, fyMonths, isMonth, monthLabel } from "@/lib/payroll";

/**
 * Documents for the CA and auditors:
 *  ?kind=ecr&period=2026-11      EPFO ECR text file to upload on the EPFO portal
 *  ?kind=tds&period=2026-11      TDS deducted per employee (challan 281 working)
 *  ?kind=24q&period=2026-27 Q3   Form 24Q deductee details for the quarter (for your return utility)
 */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.role === "EMPLOYEE") return new Response("Not allowed", { status: 403 });
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind"), period = u.searchParams.get("period") ?? "";
  let months: string[] = [];
  if (kind === "24q") {
    const m = /^(\d{4}-\d{2}) Q([1-4])$/.exec(period);
    if (!m) return new Response("Bad period", { status: 400 });
    months = fyMonths(m[1]).slice((Number(m[2]) - 1) * 3, Number(m[2]) * 3);
  } else if (isMonth(period)) months = [period];
  else return new Response("Bad period", { status: 400 });
  const lines = await db.payrollLine.findMany({
    where: { run: { organizationId: s.org.id, month: { in: months }, status: { not: "DRAFT" } } },
    include: { employee: true, run: { select: { month: true } } },
    orderBy: [{ run: { month: "asc" } }, { employee: { code: "asc" } }],
  });
  const file = (body: string, name: string, type: string) => new Response(body, { headers: { "content-type": type, "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
  if (kind === "ecr") {
    const rows = lines.filter((l) => Number(l.pfEmployee) > 0);
    const missing = rows.filter((l) => !l.employee.uan).map((l) => l.employee.name);
    if (missing.length) return new Response(`Add UAN for: ${missing.join(", ")}`, { status: 422 });
    return file(ecrText(rows.map((l) => ({ uan: l.employee.uan!, name: l.employee.name, gross: Number(l.gross) + Number(l.addition), pfWages: Math.round(Number(l.pfEmployee) / 0.12), pfEmployee: Number(l.pfEmployee), eps: Math.min(Math.round((Number(l.pfEmployee) / 0.12) * 0.0833), 1250), ncpDays: l.daysInMonth - Number(l.payableDays) }))) + "\n", `ECR-${period}.txt`, "text/plain; charset=utf-8");
  }
  const rows: unknown[][] = [["Month", "Employee code", "Name", "PAN", "Taxable salary paid", "TDS deducted", "Tax regime", "Date of payment"]];
  for (const l of lines) rows.push([monthLabel(l.run.month, true), l.employee.code, l.employee.name, l.employee.pan ?? "PANNOTAVBL", Number(l.gross) + Number(l.addition), Number(l.tds), l.employee.taxRegime === "NEW" ? "New (115BAC)" : "Old", l.creditedAt ? l.creditedAt.toISOString().slice(0, 10) : ""]);
  return file(csv(rows), kind === "24q" ? `Form24Q-${period.replace(" ", "-")}.csv` : `TDS-${period}.csv`, "text/csv; charset=utf-8");
}
