import "server-only";
import type { Employee, PayrollSettings, Prisma } from "@prisma/client";
import { db } from "./db";
import { addMonths, computeLine, daysInMonth, fyMonths, fyOf, monthKey, parseMonth, pfCharges, type LineResult } from "./payroll";

export const n = (v: Prisma.Decimal | number | string | null | undefined) => Number(v ?? 0);

export async function settingsFor(orgId: string) {
  return db.payrollSettings.findUnique({ where: { organizationId: orgId } });
}

export async function fundingBalance(orgId: string) {
  const r = await db.fundingEntry.aggregate({ where: { organizationId: orgId }, _sum: { amount: true } });
  return n(r._sum.amount);
}

/** The month payroll is being prepared for: the latest month not yet finalized, never later than this month. */
export async function currentPayrollMonth(orgId: string, today = new Date()) {
  const last = await db.payrollRun.findFirst({ where: { organizationId: orgId, status: { not: "DRAFT" } }, orderBy: { month: "desc" } });
  const thisMonth = monthKey(today);
  if (!last) return addMonths(thisMonth, -1);
  const next = addMonths(last.month, 1);
  return next > thisMonth ? thisMonth : next;
}

/** Annual CTC that applies to a month (latest revision on or before it). */
export function ctcFor(e: Employee & { revisions: { annualCtc: Prisma.Decimal; fromMonth: string }[] }, month: string) {
  const r = e.revisions.filter((x) => x.fromMonth <= month).sort((a, b) => (a.fromMonth < b.fromMonth ? 1 : -1))[0];
  return r ? n(r.annualCtc) : e.revisions.length ? n([...e.revisions].sort((a, b) => (a.fromMonth < b.fromMonth ? -1 : 1))[0].annualCtc) : n(e.annualCtc);
}

/** Employees on the payroll for a month: joined by its last day and not exited before its first day. */
export function employeesForMonth(orgId: string, month: string) {
  const { y, mo } = parseMonth(month);
  const start = new Date(y, mo - 1, 1), end = new Date(y, mo, 0, 23, 59, 59);
  return db.employee.findMany({
    where: { organizationId: orgId, joinedOn: { lte: end }, OR: [{ exitOn: null }, { exitOn: { gte: start } }] },
    include: { revisions: true },
    orderBy: { code: "asc" },
  });
}

/** Days outside employment in the month (joined mid-month or left mid-month) count as unpaid. */
function daysNotEmployed(e: Employee, month: string) {
  const { y, mo } = parseMonth(month);
  const days = daysInMonth(month);
  let out = 0;
  const j = new Date(e.joinedOn);
  if (j.getFullYear() === y && j.getMonth() === mo - 1) out += j.getDate() - 1;
  if (e.exitOn) {
    const x = new Date(e.exitOn);
    if (x.getFullYear() === y && x.getMonth() === mo - 1) out += days - x.getDate();
  }
  return out;
}

export type ComputedLine = LineResult & {
  employee: Employee;
  annualCtc: number;
  additionNote: string | null;
  lopDays: number;
  claimIds: string[];
  recoveries: { id: string; amount: number }[];
};

/**
 * Works out every employee's pay for a month from live data: CTC revisions, attendance, approved claims,
 * advance/loan recoveries, tax declarations and what was paid earlier in the financial year.
 * Additions (bonuses) typed on the draft run are kept.
 */
export async function computeRun(orgId: string, month: string, settings: PayrollSettings | null) {
  const fy = fyOf(month);
  const earlier = fyMonths(fy).filter((m) => m < month);
  const [emps, draft, attendance, claims, advances, declarations, ytdLines] = await Promise.all([
    employeesForMonth(orgId, month),
    db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: orgId, month } }, include: { lines: true } }),
    db.attendanceMonth.findMany({ where: { month, employee: { organizationId: orgId } } }),
    db.reimbursement.findMany({ where: { organizationId: orgId, status: "APPROVED", payMonth: { lte: month } } }),
    db.advance.findMany({ where: { organizationId: orgId, status: "ACTIVE", kind: { in: ["ADVANCE", "LOAN"] }, startMonth: { lte: month } } }),
    db.taxDeclaration.findMany({ where: { fy, employee: { organizationId: orgId } } }),
    db.payrollLine.findMany({ where: { run: { organizationId: orgId, month: { in: earlier }, status: { not: "DRAFT" } } } }),
  ]);
  const ptState = settings?.ptState ?? "MH";
  const esiApplicable = !!settings?.esiCode;
  const lines: ComputedLine[] = emps.map((e) => {
    const prev = draft?.lines.find((l) => l.employeeId === e.id);
    const att = attendance.find((a) => a.employeeId === e.id);
    const myClaims = claims.filter((c) => c.employeeId === e.id);
    const myAdv = advances.filter((a) => a.employeeId === e.id).map((a) => ({ id: a.id, amount: Math.min(n(a.emi), n(a.amount) - n(a.recovered)) })).filter((a) => a.amount > 0);
    const decl = declarations.find((d) => d.employeeId === e.id);
    const mine = ytdLines.filter((l) => l.employeeId === e.id);
    const sum = (f: (l: (typeof mine)[number]) => number) => mine.reduce((a, l) => a + f(l), 0);
    const lopDays = Math.min(daysInMonth(month), n(att?.lop) + daysNotEmployed(e, month));
    const annualCtc = ctcFor(e, month);
    const r = computeLine({
      month,
      annualCtc,
      lopDays,
      addition: n(prev?.addition),
      reimb: myClaims.reduce((a, c) => a + n(c.amount), 0),
      recovery: myAdv.reduce((a, x) => a + x.amount, 0),
      regime: decl?.regime ?? e.taxRegime,
      ptState,
      gender: e.gender,
      esiApplicable,
      ytd: { gross: sum((l) => n(l.gross) + n(l.addition)), tds: sum((l) => n(l.tds)), pf: sum((l) => n(l.pfEmployee)), pt: sum((l) => n(l.pt)), basic: sum((l) => n(l.basic)), hra: sum((l) => n(l.hra)) },
      declaration: decl ? {
        rentAnnual: n(decl.rentPaidAnnual) || n(e.rentPaidMonthly) * 12, metro: e.metroCity, sec80c: n(decl.sec80c), sec80d: n(decl.sec80d),
        homeLoanInterest: n(decl.homeLoanInterest), otherDeductions: n(decl.otherDeductions),
      } : { rentAnnual: n(e.rentPaidMonthly) * 12, metro: e.metroCity },
    });
    return { ...r, employee: e, annualCtc, additionNote: prev?.additionNote ?? null, lopDays, claimIds: myClaims.map((c) => c.id), recoveries: myAdv };
  });
  return { lines, run: draft, totals: totalsOf(lines) };
}

export function totalsOf(lines: Pick<LineResult, "gross" | "addition" | "reimb" | "pfEmployee" | "pfEmployer" | "pfWages" | "esiEmployee" | "esiEmployer" | "pt" | "tds" | "recovery" | "net">[]) {
  const s = (f: (l: (typeof lines)[number]) => number) => lines.reduce((a, l) => a + f(l), 0);
  const pfWages = s((l) => l.pfWages);
  const charges = pfCharges(pfWages);
  const t = {
    gross: s((l) => l.gross), addition: s((l) => l.addition), reimb: s((l) => l.reimb), net: s((l) => l.net),
    pfEmployee: s((l) => l.pfEmployee), pfEmployer: s((l) => l.pfEmployer), pfWages, pfAdmin: charges.admin, pfEdli: charges.edli,
    esi: s((l) => l.esiEmployee + l.esiEmployer), pt: s((l) => l.pt), tds: s((l) => l.tds), recovery: s((l) => l.recovery),
  };
  const pf = t.pfEmployee + t.pfEmployer;
  const statutory = pf + t.pfAdmin + t.pfEdli + t.esi + t.pt + t.tds;
  return { ...t, pf, statutory, required: t.net + statutory };
}

/** Totals of a finalized run, from the stored lines. */
export function storedTotals(lines: { gross: Prisma.Decimal; addition: Prisma.Decimal; reimb: Prisma.Decimal; pfEmployee: Prisma.Decimal; pfEmployer: Prisma.Decimal; esiEmployee: Prisma.Decimal; esiEmployer: Prisma.Decimal; pt: Prisma.Decimal; tds: Prisma.Decimal; recovery: Prisma.Decimal; net: Prisma.Decimal }[]) {
  return totalsOf(lines.map((l) => ({
    gross: n(l.gross), addition: n(l.addition), reimb: n(l.reimb), pfEmployee: n(l.pfEmployee), pfEmployer: n(l.pfEmployer),
    pfWages: Math.round(n(l.pfEmployee) / 0.12), esiEmployee: n(l.esiEmployee), esiEmployer: n(l.esiEmployer),
    pt: n(l.pt), tds: n(l.tds), recovery: n(l.recovery), net: n(l.net),
  })));
}

/** Employee record for the signed-in user (My Pay). */
export function employeeForUser(orgId: string, userId: string) {
  return db.employee.findFirst({ where: { organizationId: orgId, userId } });
}

export const nextEmployeeCode = async (orgId: string) => {
  const all = await db.employee.findMany({ where: { organizationId: orgId }, select: { code: true } });
  const max = all.reduce((m, e) => Math.max(m, Number(/\d+/.exec(e.code)?.[0] ?? 0)), 0);
  return `EMP${String(max + 1).padStart(3, "0")}`;
};

/** Initials for avatars. */
export const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
