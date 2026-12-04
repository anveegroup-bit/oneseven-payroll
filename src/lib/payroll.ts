/**
 * Indian payroll maths for oneSEVEN Payroll: salary structure, loss of pay, PF, ESI, professional tax,
 * income tax (TDS on salary) and statutory due dates. Pure functions in whole rupees, so they can be unit-tested.
 *
 * Rules implemented (FY 2026-27):
 *  - Structure: monthly gross = CTC / 12; Basic 50% of gross; HRA 40% of Basic; Special allowance = balance.
 *  - PF: 12% of Basic, on wages capped at ₹15,000, from employee and employer. Employer share is split into
 *    EPS 8.33% (max ₹1,250) and EPF 3.67%. EPFO admin charges 0.5% (min ₹500) and EDLI 0.5% are employer costs.
 *  - ESI (only when the company has an ESI code): gross ≤ ₹21,000 → 0.75% employee, 3.25% employer.
 *  - Professional tax: Maharashtra and Karnataka slabs (Feb deduction is ₹300 so the year totals ₹2,500).
 *  - Income tax: new regime (default) slabs 0-4L nil, 5% steps to 30% above 24L, ₹75,000 standard deduction,
 *    section 87A rebate up to ₹12L taxable income with marginal relief; old regime with ₹50,000 standard deduction,
 *    HRA exemption, 80C (₹1.5L incl. employee PF), 80D, home-loan interest (₹2L) and rebate up to ₹5L.
 *    Surcharge above ₹50L, then 4% health & education cess.
 *  - TDS each month = (projected tax for the year − TDS already deducted) ÷ months left in the year.
 * Statutory rates change; review these constants each budget.
 */

export type Regime = "NEW" | "OLD";

// ───────────── Months and financial years ─────────────

/** "2026-11" for a date (local time). */
export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export function parseMonth(m: string): { y: number; mo: number } {
  const r = /^(\d{4})-(\d{2})$/.exec(m);
  if (!r) throw new Error(`Bad month: ${m}`);
  const y = Number(r[1]), mo = Number(r[2]);
  if (mo < 1 || mo > 12) throw new Error(`Bad month: ${m}`);
  return { y, mo };
}

export const isMonth = (m: unknown): m is string => typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export function addMonths(m: string, n: number): string {
  const { y, mo } = parseMonth(m);
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export const daysInMonth = (m: string) => {
  const { y, mo } = parseMonth(m);
  return new Date(y, mo, 0).getDate();
};

/** "November 2026" (or "Nov 2026" when short). */
export function monthLabel(m: string, short = false) {
  const { y, mo } = parseMonth(m);
  return new Date(y, mo - 1, 1).toLocaleDateString("en-IN", { month: short ? "short" : "long", year: "numeric" });
}

/** Financial year label for a month: "2026-11" → "2026-27". */
export function fyOf(m: string): string {
  const { y, mo } = parseMonth(m);
  const start = mo >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** The 12 months of a financial year, April to March. */
export function fyMonths(fy: string): string[] {
  const start = Number(fy.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => addMonths(`${start}-04`, i));
}

/** Months from `m` to March, including `m`. */
export const monthsLeftInFy = (m: string) => {
  const { mo } = parseMonth(m);
  return mo >= 4 ? 16 - mo : 4 - mo;
};

/** Quarter of the financial year (1-4) for Form 24Q. */
export const fyQuarter = (m: string) => {
  const { mo } = parseMonth(m);
  return mo >= 4 ? Math.floor((mo - 4) / 3) + 1 : 4;
};

/** Last Monday–Friday of the month: the default pay day. */
export function lastWorkingDay(m: string): Date {
  const { y, mo } = parseMonth(m);
  const d = new Date(y, mo, 0);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return d;
}

export function payDate(m: string, payDay: number): Date {
  if (!payDay) return lastWorkingDay(m);
  const { y, mo } = parseMonth(m);
  return new Date(y, mo - 1, Math.min(payDay, daysInMonth(m)));
}

// ───────────── Salary structure ─────────────

export type Structure = { gross: number; basic: number; hra: number; special: number };

export function structure(annualCtc: number): Structure {
  const gross = Math.round(annualCtc / 12);
  const basic = Math.round(gross * 0.5);
  const hra = Math.round(basic * 0.4);
  return { gross, basic, hra, special: gross - basic - hra };
}

/** Pay only for payable days (loss of pay). */
export function prorate(s: Structure, payableDays: number, days: number): Structure {
  if (payableDays >= days) return s;
  const f = Math.max(0, payableDays) / days;
  const basic = Math.round(s.basic * f), hra = Math.round(s.hra * f), special = Math.round(s.special * f);
  return { basic, hra, special, gross: basic + hra + special };
}

// ───────────── PF, ESI, PT ─────────────

export const PF_WAGE_CAP = 15_000;

export function pf(basicEarned: number) {
  const wages = Math.min(Math.max(0, basicEarned), PF_WAGE_CAP);
  const employee = Math.round(wages * 0.12);
  const eps = Math.min(Math.round(wages * 0.0833), 1250);
  return { wages, employee, employer: employee, eps, epf: employee - eps };
}

/** Employer-only EPFO charges for a month: admin 0.5% (minimum ₹500) and EDLI 0.5%, on total PF wages. */
export function pfCharges(totalWages: number) {
  if (totalWages <= 0) return { admin: 0, edli: 0 };
  return { admin: Math.max(500, Math.round(totalWages * 0.005)), edli: Math.round(totalWages * 0.005) };
}

export const ESI_LIMIT = 21_000;

export function esi(fullGross: number, earnedGross: number, applicable: boolean) {
  if (!applicable || fullGross > ESI_LIMIT || earnedGross <= 0) return { employee: 0, employer: 0 };
  return { employee: Math.ceil(earnedGross * 0.0075), employer: Math.ceil(earnedGross * 0.0325) };
}

export const PT_STATES: Record<string, string> = { MH: "Maharashtra", KA: "Karnataka", NONE: "Not applicable" };

export function professionalTax(state: string, gross: number, month: string, gender?: string | null): number {
  const feb = parseMonth(month).mo === 2;
  if (state === "MH") {
    if (gender === "F") return gross <= 25_000 ? 0 : feb ? 300 : 200;
    if (gross <= 7_500) return 0;
    if (gross <= 10_000) return 175;
    return feb ? 300 : 200;
  }
  if (state === "KA") return gross < 25_000 ? 0 : feb ? 300 : 200;
  return 0;
}

// ───────────── Income tax ─────────────

const NEW_SLABS: [number, number][] = [[400_000, 0], [800_000, 0.05], [1_200_000, 0.1], [1_600_000, 0.15], [2_000_000, 0.2], [2_400_000, 0.25], [Infinity, 0.3]];
const OLD_SLABS: [number, number][] = [[250_000, 0], [500_000, 0.05], [1_000_000, 0.2], [Infinity, 0.3]];
export const STD_DEDUCTION: Record<Regime, number> = { NEW: 75_000, OLD: 50_000 };

function slabTax(income: number, slabs: [number, number][]) {
  let tax = 0, prev = 0;
  for (const [upto, rate] of slabs) {
    if (income <= prev) break;
    tax += (Math.min(income, upto) - prev) * rate;
    prev = upto;
  }
  return tax;
}

/** Tax for the year on taxable income, after rebate, surcharge and 4% cess, rounded to the rupee. */
export function annualTax(taxable: number, regime: Regime): number {
  const income = Math.max(0, Math.round(taxable));
  let tax = slabTax(income, regime === "NEW" ? NEW_SLABS : OLD_SLABS);
  if (regime === "NEW") {
    if (income <= 1_200_000) tax = 0;
    else tax = Math.min(tax, income - 1_200_000); // marginal relief just above ₹12L
  } else if (income <= 500_000) tax = 0;
  const sc = income > 50_000_000 ? (regime === "NEW" ? 0.25 : 0.37) : income > 20_000_000 ? 0.25 : income > 10_000_000 ? 0.15 : income > 5_000_000 ? 0.1 : 0;
  tax += tax * sc;
  return Math.round(tax * 1.04);
}

export type TaxInputs = {
  regime: Regime;
  annualGross: number; // salary + bonuses for the year
  basicAnnual: number;
  hraAnnual: number;
  rentAnnual?: number;
  metro?: boolean;
  pfEmployeeAnnual?: number;
  ptAnnual?: number;
  sec80c?: number;
  sec80d?: number;
  homeLoanInterest?: number;
  otherDeductions?: number;
};

export function hraExemption(i: Pick<TaxInputs, "hraAnnual" | "rentAnnual" | "basicAnnual" | "metro">) {
  const rent = i.rentAnnual ?? 0;
  if (!rent) return 0;
  return Math.max(0, Math.round(Math.min(i.hraAnnual, rent - 0.1 * i.basicAnnual, (i.metro ? 0.5 : 0.4) * i.basicAnnual)));
}

export function taxableIncome(i: TaxInputs): number {
  if (i.regime === "NEW") return Math.max(0, i.annualGross - STD_DEDUCTION.NEW);
  const c80 = Math.min(150_000, (i.sec80c ?? 0) + (i.pfEmployeeAnnual ?? 0));
  const d80 = Math.min(100_000, i.sec80d ?? 0);
  const loan = Math.min(200_000, i.homeLoanInterest ?? 0);
  return Math.max(0, i.annualGross - STD_DEDUCTION.OLD - hraExemption(i) - (i.ptAnnual ?? 0) - c80 - d80 - loan - (i.otherDeductions ?? 0));
}

/** This month's TDS: spread the tax still owed for the year over the months left (including this one). */
export function monthlyTds(annual: number, deductedSoFar: number, monthsLeft: number) {
  return Math.max(0, Math.round((annual - deductedSoFar) / Math.max(1, monthsLeft)));
}

// ───────────── One employee's payslip for a month ─────────────

export type LineInput = {
  month: string;
  annualCtc: number;
  lopDays: number;
  addition: number;
  reimb: number;
  recovery: number;
  regime: Regime;
  ptState: string;
  gender?: string | null;
  esiApplicable: boolean;
  /** Earlier months of this FY (taxable pay incl. additions, TDS deducted, employee PF, PT). */
  ytd: { gross: number; tds: number; pf: number; pt: number; basic: number; hra: number };
  declaration?: { rentAnnual?: number; metro?: boolean; sec80c?: number; sec80d?: number; homeLoanInterest?: number; otherDeductions?: number };
};

export type LineResult = Structure & {
  full: Structure;
  daysInMonth: number;
  payableDays: number;
  addition: number;
  reimb: number;
  pfEmployee: number;
  pfEmployer: number;
  pfWages: number;
  eps: number;
  esiEmployee: number;
  esiEmployer: number;
  pt: number;
  tds: number;
  recovery: number;
  net: number;
  projectedTax: number;
  taxable: number;
};

export function computeLine(i: LineInput): LineResult {
  const days = daysInMonth(i.month);
  const payableDays = Math.max(0, days - i.lopDays);
  const full = structure(i.annualCtc);
  const earned = prorate(full, payableDays, days);
  const p = pf(earned.basic);
  const e = esi(full.gross, earned.gross, i.esiApplicable);
  const pt = professionalTax(i.ptState, earned.gross, i.month, i.gender);

  // Project the year: what's been paid, this month, and full salary for the months after.
  const left = monthsLeftInFy(i.month);
  const future = left - 1;
  const fullPf = pf(full.basic).employee;
  const annualGross = i.ytd.gross + earned.gross + i.addition + future * full.gross;
  const d = i.declaration ?? {};
  const taxable = taxableIncome({
    regime: i.regime,
    annualGross,
    basicAnnual: i.ytd.basic + earned.basic + future * full.basic,
    hraAnnual: i.ytd.hra + earned.hra + future * full.hra,
    rentAnnual: d.rentAnnual,
    metro: d.metro,
    pfEmployeeAnnual: i.ytd.pf + p.employee + future * fullPf,
    ptAnnual: i.ytd.pt + pt + future * professionalTax(i.ptState, full.gross, i.month, i.gender),
    sec80c: d.sec80c,
    sec80d: d.sec80d,
    homeLoanInterest: d.homeLoanInterest,
    otherDeductions: d.otherDeductions,
  });
  const projectedTax = annualTax(taxable, i.regime);
  const tds = monthlyTds(projectedTax, i.ytd.tds, left);
  const net = earned.gross + i.addition + i.reimb - p.employee - e.employee - pt - tds - i.recovery;
  return {
    ...earned, full, daysInMonth: days, payableDays, addition: i.addition, reimb: i.reimb,
    pfEmployee: p.employee, pfEmployer: p.employer, pfWages: p.wages, eps: p.eps,
    esiEmployee: e.employee, esiEmployer: e.employer, pt, tds, recovery: i.recovery, net, projectedTax, taxable,
  };
}

// ───────────── Statutory due dates ─────────────

const at = (y: number, mo: number, d: number) => new Date(y, mo - 1, d);

export function dueDates(month: string, ptState: string) {
  const { y, mo } = parseMonth(month);
  const n = parseMonth(addMonths(month, 1));
  const q = fyQuarter(month);
  const fyStart = Number(fyOf(month).slice(0, 4));
  return {
    pf: at(n.y, n.mo, 15),
    esi: at(n.y, n.mo, 15),
    pt: ptState === "KA" ? at(n.y, n.mo, 20) : at(y, mo, daysInMonth(month)),
    tds: mo === 3 ? at(y, 4, 30) : at(n.y, n.mo, 7),
    form24q: q === 1 ? at(fyStart, 7, 31) : q === 2 ? at(fyStart, 10, 31) : q === 3 ? at(fyStart + 1, 1, 31) : at(fyStart + 1, 5, 31),
    quarter: `${fyOf(month)} Q${q}`,
  };
}

// ───────────── Files ─────────────

/** EPFO ECR 2.0 text file: one line per member, fields joined by #~#. */
export function ecrText(rows: { uan: string; name: string; gross: number; pfWages: number; pfEmployee: number; eps: number; ncpDays: number }[]) {
  return rows
    .map((r) => [r.uan.replace(/\s/g, ""), r.name.toUpperCase(), r.gross, r.pfWages, r.pfWages, r.pfWages, r.pfEmployee, r.eps, r.pfEmployee - r.eps, Math.round(r.ncpDays), 0].join("#~#"))
    .join("\n");
}

/** CSV cell: quote when needed, and stop spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

// ───────────── Variance ─────────────

export type VarianceLine = { employeeId: string; name: string; gross: number; addition: number; net: number; payableDays: number; daysInMonth: number; fullGross: number };

/** Why this month's payroll differs from last month's, in plain words. */
export function explainVariance(prev: VarianceLine[], cur: VarianceLine[]) {
  const total = (ls: VarianceLine[]) => ls.reduce((a, l) => a + l.gross + l.addition, 0);
  const diff = total(cur) - total(prev);
  const reasons: string[] = [];
  const before = new Map(prev.map((l) => [l.employeeId, l]));
  const now = new Map(cur.map((l) => [l.employeeId, l]));
  const bonuses = cur.filter((l) => l.addition > (before.get(l.employeeId)?.addition ?? 0));
  if (bonuses.length) reasons.push(`${bonuses.length} ${bonuses.length === 1 ? "bonus" : "bonuses"}`);
  const dropped = prev.filter((l) => l.addition > (now.get(l.employeeId)?.addition ?? 0));
  if (dropped.length) reasons.push(`${dropped.length} last month's one-time ${dropped.length === 1 ? "payment" : "payments"}`);
  const joiners = cur.filter((l) => !before.has(l.employeeId));
  if (joiners.length) reasons.push(`${joiners.length} new ${joiners.length === 1 ? "joiner" : "joiners"}`);
  const leavers = prev.filter((l) => !now.has(l.employeeId));
  if (leavers.length) reasons.push(`${leavers.length} ${leavers.length === 1 ? "exit" : "exits"}`);
  const revised = cur.filter((l) => before.has(l.employeeId) && l.fullGross !== before.get(l.employeeId)!.fullGross);
  if (revised.length) reasons.push(`${revised.length} salary ${revised.length === 1 ? "revision" : "revisions"}`);
  const lopDays = (l: VarianceLine) => l.daysInMonth - l.payableDays;
  const lop = cur.filter((l) => before.has(l.employeeId) && lopDays(l) !== lopDays(before.get(l.employeeId)!));
  if (lop.length) reasons.push(`loss-of-pay change for ${lop.length}`);
  return { diff, reasons, ok: prev.length === 0 || diff === 0 || reasons.length > 0 };
}

// ───────────── WhatsApp payslip command ─────────────

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "PAYSLIP OCT" / "payslip oct 2025" → the most recent such month on or before `today`. */
export function parsePayslipCommand(text: string, today: Date): string | null {
  const r = /^\s*payslip\s+([a-z]{3})[a-z]*\s*(\d{4})?\s*$/i.exec(text);
  if (!r) return null;
  const mo = MONTHS.indexOf(r[1].toUpperCase()) + 1;
  if (!mo) return null;
  let y = r[2] ? Number(r[2]) : today.getFullYear();
  if (!r[2] && mo >= today.getMonth() + 1) y -= 1; // this month's payslip isn't out yet
  return `${y}-${String(mo).padStart(2, "0")}`;
}

/** Salary advance an employee can request: half a month's gross, at most ₹25,000. */
export const advanceLimit = (annualCtc: number) => Math.min(25_000, Math.floor(structure(annualCtc).gross / 2 / 500) * 500);
