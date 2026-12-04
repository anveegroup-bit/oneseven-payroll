/* oneSEVEN Payroll demo data: run with `npm run db:seed`.
   Logins (password demo12345): demo@oneseven.local (Director), priya@ (Finance), rahul@ (HR), rohit@ (employee).
   Mobile sign-in: 98220 12345 … 12348. */
import { PrismaClient, type TaxRegime } from "@prisma/client";
import bcrypt from "bcryptjs";
import { addMonths, computeLine, dueDates, pfCharges, structure } from "../src/lib/payroll";

const db = new PrismaClient();
const DEMO_EMAILS = ["demo@oneseven.local", "priya@oneseven.local", "rahul@oneseven.local", "rohit@oneseven.local"];

async function main() {
  const email = DEMO_EMAILS[0];
  const existing = await db.user.findUnique({ where: { email } });
  if (existing && process.env.SEED_IF_MISSING === "1") {
    console.log("Demo data already present, skipping.");
    return;
  }
  if (existing) {
    const m = await db.membership.findFirst({ where: { userId: existing.id } });
    if (m) await db.organization.delete({ where: { id: m.organizationId } });
  }
  await db.user.deleteMany({ where: { email: { in: DEMO_EMAILS } } });

  const hash = await bcrypt.hash("demo12345", 12);
  const org = await db.organization.create({ data: { name: "Apex Interiors Pvt Ltd", city: "Pune", gstin: "27AAPCA4821K1Z2" } });
  const user = (name: string, mail: string, phone: string) => db.user.create({ data: { name, email: mail, phone, passwordHash: hash } });
  const director = await user("Vikram Joshi", DEMO_EMAILS[0], "+91 98220 12345");
  const finance = await user("Priya Kulkarni", DEMO_EMAILS[1], "+91 98220 12346");
  const hr = await user("Rahul Patil", DEMO_EMAILS[2], "+91 98220 12347");
  const rohitUser = await user("Rohit Deshmukh", DEMO_EMAILS[3], "+91 98220 12348");
  await db.membership.createMany({
    data: [
      { userId: director.id, organizationId: org.id, role: "OWNER" },
      { userId: finance.id, organizationId: org.id, role: "MANAGER" },
      { userId: hr.id, organizationId: org.id, role: "AGENT" },
      { userId: rohitUser.id, organizationId: org.id, role: "EMPLOYEE" },
    ],
  });
  await db.subscription.create({ data: { organizationId: org.id, appKey: "payroll", status: "ACTIVE", plan: "PROFESSIONAL" } });
  await db.payrollSettings.create({ data: {
    organizationId: org.id, legalName: "Apex Interiors Pvt Ltd", pan: "AAPCA4821K", tan: "PNEA12345B", gstin: "27AAPCA4821K1Z2",
    pfCode: "PUPUN1234567000", esiCode: null, ptState: "MH", payDay: 0, makerChecker: true, kycVerified: true,
    bankName: "HDFC Bank", bankAccount: "50200077441122", bankIfsc: "HDFC0000123",
  } });

  // ── People (as in the video)
  type P = { code: string; name: string; gender: string; dept: string; title: string; ctc: number; regime: TaxRegime; bank: [string, string, string]; pan: string; uan: string; phone: string; joined: Date; rent?: number; userId?: string };
  const people: P[] = [
    { code: "EMP001", name: "Ananya Rao", gender: "F", dept: "Design", title: "Senior Designer", ctc: 1_250_000, regime: "OLD", bank: ["HDFC Bank", "50100022102210", "HDFC0001234"], pan: "BQRPR4471K", uan: "1009 4412 3301", phone: "9822011001", joined: new Date(2023, 6, 3), rent: 20_000 },
    { code: "EMP002", name: "Kunal Mehta", gender: "M", dept: "Sales", title: "Sales Manager", ctc: 1_000_000, regime: "NEW", bank: ["ICICI Bank", "002101558841", "ICIC0000021"], pan: "CKMPM8812L", uan: "1010 2288 7714", phone: "9822011002", joined: new Date(2024, 0, 15) },
    { code: "EMP003", name: "Sneha Patil", gender: "F", dept: "Projects", title: "Project Lead", ctc: 1_250_000, regime: "OLD", bank: ["State Bank of India", "38820105503", "SBIN0000575"], pan: "DSNPP2290Q", uan: "1011 7734 5520", phone: "9822011003", joined: new Date(2022, 3, 4) },
    { code: "EMP004", name: "Rohit Deshmukh", gender: "M", dept: "Operations", title: "Site Supervisor", ctc: 600_000, regime: "NEW", bank: ["Axis Bank", "922010041190", "UTIB0000102"], pan: "EROPD5531M", uan: "1012 3456 7890", phone: "9822012348", joined: new Date(2026, 5, 1), userId: rohitUser.id },
  ];
  const emps: Record<string, Awaited<ReturnType<typeof db.employee.create>>> = {};
  for (const p of people) {
    const first = p.name.split(" ")[0].toLowerCase();
    emps[p.name.split(" ")[0]] = await db.employee.create({ data: {
      organizationId: org.id, code: p.code, name: p.name, gender: p.gender, designation: p.title, department: p.dept, location: "Pune",
      joinedOn: p.joined, annualCtc: p.ctc, pan: p.pan, panVerified: true, uan: p.uan, bankName: p.bank[0], bankAccount: p.bank[1], bankIfsc: p.bank[2],
      bankVerified: true, taxRegime: p.regime, rentPaidMonthly: p.rent ?? 0, phone: p.phone,
      email: p.userId ? DEMO_EMAILS[3] : `${first}@apexinteriors.example`, userId: p.userId ?? null, invitedAt: new Date(2026, 5, 1),
      revisions: { create: { annualCtc: p.ctc, fromMonth: p.joined < new Date(2026, 3, 1) ? "2026-04" : "2026-06" } },
    } });
  }
  const { Ananya, Kunal, Sneha, Rohit } = emps;

  // ── Tax declarations FY 2026-27
  await db.taxDeclaration.createMany({ data: [
    { employeeId: Ananya.id, fy: "2026-27", regime: "OLD", sec80c: 150_000, rentPaidAnnual: 240_000, proofStatus: "VERIFIED" },
    { employeeId: Kunal.id, fy: "2026-27", regime: "NEW", proofStatus: "NOT_REQUIRED" },
    { employeeId: Sneha.id, fy: "2026-27", regime: "OLD", sec80d: 25_000, homeLoanInterest: 200_000, proofStatus: "DUE" },
    { employeeId: Rohit.id, fy: "2026-27", regime: "NEW", proofStatus: "NOT_REQUIRED" },
  ] });

  // ── Past payrolls, April–October 2026, paid on the last working day
  const ytd: Record<string, { gross: number; tds: number; pf: number; pt: number; basic: number; hra: number }> = {};
  const decl: Record<string, { rentAnnual?: number; sec80c?: number; sec80d?: number; homeLoanInterest?: number }> = {
    [Ananya.id]: { rentAnnual: 240_000, sec80c: 150_000 }, [Sneha.id]: { sec80d: 25_000, homeLoanInterest: 200_000 },
  };
  let month = "2026-04";
  let quarterTds = 0;
  while (month <= "2026-10") {
    const [y, mo] = month.split("-").map(Number);
    const paidAt = new Date(y, mo, 0, 18, 0);
    type L = { employeeId: string; daysInMonth: number; payableDays: number; basic: number; hra: number; special: number; gross: number; reimb: number; pfEmployee: number; pfEmployer: number; pt: number; tds: number; net: number; bankName: string; bankAccount: string; bankIfsc: string; transfer: "CREDITED"; utr: string; creditedAt: Date; pfWages: number };
    const lines: L[] = [];
    for (const p of people) {
      const e = emps[p.name.split(" ")[0]];
      if (p.joined > new Date(y, mo, 0)) continue;
      const t = (ytd[e.id] ??= { gross: 0, tds: 0, pf: 0, pt: 0, basic: 0, hra: 0 });
      const r = computeLine({ month, annualCtc: p.ctc, lopDays: 0, addition: 0, reimb: month === "2026-10" && e.id === Kunal.id ? 1_650 : 0, recovery: 0, regime: p.regime, ptState: "MH", gender: p.gender, esiApplicable: false, ytd: t, declaration: decl[e.id] });
      t.gross += r.gross; t.tds += r.tds; t.pf += r.pfEmployee; t.pt += r.pt; t.basic += r.basic; t.hra += r.hra;
      lines.push({ employeeId: e.id, daysInMonth: r.daysInMonth, payableDays: r.payableDays, basic: r.basic, hra: r.hra, special: r.special, gross: r.gross, reimb: r.reimb, pfEmployee: r.pfEmployee, pfEmployer: r.pfEmployer, pt: r.pt, tds: r.tds, net: r.net, bankName: p.bank[0], bankAccount: p.bank[1], bankIfsc: p.bank[2], transfer: "CREDITED" as const, utr: `HDFCN${month.replace("-", "")}${p.code.slice(3)}88`, creditedAt: paidAt, pfWages: r.pfWages });
    }
    await db.payrollRun.create({ data: {
      organizationId: org.id, month, status: "PAID", preparedById: finance.id, finalizedById: director.id, finalizedAt: paidAt, paidAt,
      lines: { create: lines.map(({ pfWages: _w, ...l }) => l) },
    } });
    const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((a, l) => a + f(l), 0);
    const charges = pfCharges(sum((l) => l.pfWages));
    const pfAmt = sum((l) => l.pfEmployee + l.pfEmployer) + charges.admin + charges.edli;
    const ptAmt = sum((l) => l.pt), tdsAmt = sum((l) => l.tds), net = sum((l) => l.net);
    quarterTds += tdsAmt;
    await db.fundingEntry.createMany({ data: [
      { organizationId: org.id, amount: net + pfAmt + ptAmt + tdsAmt, kind: "ADD", reference: `NEFT ${month}`, note: "Funds added from current account", createdAt: new Date(y, mo - 1, 26) },
      { organizationId: org.id, amount: -net, kind: "SALARIES", note: `Salaries ${month}`, createdAt: paidAt },
      { organizationId: org.id, amount: -(pfAmt + ptAmt + tdsAmt), kind: "STATUTORY", note: `PF, PT and TDS ${month}`, createdAt: paidAt },
    ] });
    const d = dueDates(month, "MH");
    await db.complianceFiling.createMany({ data: [
      { organizationId: org.id, period: month, kind: "PF_ECR", amount: pfAmt, dueOn: d.pf, status: "PAID", reference: `TRRN 34120${month.replace("-", "")}`, doneOn: new Date(d.pf.getTime() - 4 * 864e5) },
      { organizationId: org.id, period: month, kind: "PT", amount: ptAmt, dueOn: d.pt, status: "PAID", reference: `MTR-${month.replace("-", "")}-0091`, doneOn: new Date(d.pt.getTime() - 2 * 864e5) },
      { organizationId: org.id, period: month, kind: "TDS_CHALLAN", amount: tdsAmt, dueOn: d.tds, status: "PAID", reference: `CIN 0510308${month.replace("-", "")}`, doneOn: new Date(d.tds.getTime() - 3 * 864e5) },
    ] });
    if (mo % 3 === 0) {
      await db.complianceFiling.create({ data: { organizationId: org.id, period: d.quarter, kind: "FORM_24Q", amount: quarterTds, dueOn: d.form24q, status: "FILED", reference: `ACK ${d.quarter.replace(/\D/g, "")}7781`, doneOn: new Date(d.form24q.getTime() - 9 * 864e5) } });
      quarterTds = 0;
    }
    month = addMonths(month, 1);
  }
  // October's TDS starts the Q3 return (Oct–Dec), filed in January.
  if (quarterTds) {
    const d = dueDates("2026-10", "MH");
    await db.complianceFiling.create({ data: { organizationId: org.id, period: d.quarter, kind: "FORM_24Q", amount: quarterTds, dueOn: d.form24q, status: "SCHEDULED" } });
  }
  // Money for November: ₹4,00,000 added by NEFT.
  await db.fundingEntry.create({ data: { organizationId: org.id, amount: 400_000, kind: "ADD", reference: "NEFT N332260112457", note: "Funds added from current account", createdById: finance.id, createdAt: new Date(2026, 10, 26, 11, 20) } });

  // ── November attendance (synced from biometric & app)
  const att = (e: { id: string }, present: number, paidLeave: number) =>
    db.attendanceMonth.create({ data: { employeeId: e.id, month: "2026-11", present, paidLeave, holidays: 1, weekOffs: 9, lop: 0, source: "BIOMETRIC" } });
  await Promise.all([att(Ananya, 18, 2), att(Kunal, 20, 0), att(Sneha, 19, 1), att(Rohit, 20, 0)]);
  await db.leaveRequest.createMany({ data: [
    { organizationId: org.id, employeeId: Ananya.id, fromDate: new Date(2026, 10, 12), toDate: new Date(2026, 10, 13), days: 2, reason: "Family function", status: "APPROVED", decidedById: hr.id, decidedAt: new Date(2026, 10, 5) },
    { organizationId: org.id, employeeId: Sneha.id, fromDate: new Date(2026, 10, 20), toDate: new Date(2026, 10, 20), days: 1, reason: "Medical appointment", status: "APPROVED", decidedById: hr.id, decidedAt: new Date(2026, 10, 18) },
    { organizationId: org.id, employeeId: Rohit.id, fromDate: new Date(2026, 11, 14), toDate: new Date(2026, 11, 14), days: 1, reason: "Personal work", status: "APPROVED", decidedById: hr.id, decidedAt: new Date(2026, 11, 2) },
    { organizationId: org.id, employeeId: Kunal.id, kind: "REGULARISATION", fromDate: new Date(2026, 10, 18), toDate: new Date(2026, 10, 18), days: 1, reason: "At client site, forgot to punch out", status: "PENDING" },
  ] });

  // ── Reimbursements
  await db.reimbursement.createMany({ data: [
    { organizationId: org.id, employeeId: Kunal.id, title: "Fuel – site visits", amount: 2_400, spentOn: new Date(2026, 10, 14), status: "APPROVED", payMonth: "2026-11", billName: "fuel-nov.pdf", billType: "application/pdf", bill: Buffer.from("%PDF-1.4 demo bill"), decidedById: hr.id, decidedAt: new Date(2026, 10, 20) },
    { organizationId: org.id, employeeId: Ananya.id, title: "Internet", amount: 999, spentOn: new Date(2026, 10, 3), status: "BILL_MISSING" },
    { organizationId: org.id, employeeId: Sneha.id, title: "Client lunch", amount: 1_850, spentOn: new Date(2026, 10, 27), status: "APPROVED", payMonth: "2026-12", billName: "lunch.jpg", billType: "image/jpeg", bill: Buffer.from("demo"), decidedById: hr.id, decidedAt: new Date(2026, 10, 28) },
  ] });

  // ── Salary revision for Rohit, reviewed by Finance and waiting for the Director
  await db.approvalRequest.create({ data: {
    organizationId: org.id, kind: "SALARY_REVISION", employeeId: Rohit.id, payload: { from: 600_000, to: 660_000, fromMonth: "2026-12" },
    note: "Annual increment, 10%", createdById: hr.id, reviewedById: finance.id, reviewedAt: new Date(2026, 11, 2, 15, 10), createdAt: new Date(2026, 11, 1, 11, 0),
  } });
  await db.approvalRequest.create({ data: {
    organizationId: org.id, kind: "BANK_CHANGE", employeeId: Ananya.id, payload: { bankName: "HDFC Bank", bankAccount: "50100022102210", bankIfsc: "HDFC0001234" }, status: "APPROVED",
    note: "Moved salary account", createdById: hr.id, reviewedById: finance.id, reviewedAt: new Date(2026, 7, 2), approvedById: director.id, approvedAt: new Date(2026, 7, 3), appliedAt: new Date(2026, 7, 3), createdAt: new Date(2026, 7, 1),
  } });

  // ── One-time payments, advances and loans
  await db.advance.createMany({ data: [
    { organizationId: org.id, employeeId: Kunal.id, kind: "ONE_TIME", title: "Joining bonus", amount: 15_000, status: "CLOSED", reference: "HDFCN26112201", paidAt: new Date(2026, 10, 22), approvedById: director.id, requestedById: hr.id },
    { organizationId: org.id, employeeId: Rohit.id, kind: "ADVANCE", title: "Salary advance", amount: 20_000, instalments: 2, emi: 10_000, status: "REQUESTED", viaApp: true, startMonth: "2026-12", requestedById: rohitUser.id, createdAt: new Date(2026, 11, 3, 9, 40) },
    { organizationId: org.id, employeeId: Sneha.id, kind: "LOAN", title: "Employee loan", amount: 60_000, instalments: 12, emi: 5_000, interestRate: 0, status: "ACTIVE", startMonth: "2026-12", reference: "HDFCN26112502", paidAt: new Date(2026, 10, 25), approvedById: director.id, requestedById: hr.id },
  ] });

  // ── November payroll, prepared by Finance with a ₹10,000 bonus for Sneha, waiting to be finalized
  const nov = structure(1_250_000);
  await db.payrollRun.create({ data: {
    organizationId: org.id, month: "2026-11", status: "DRAFT", preparedById: finance.id,
    lines: { create: [{ employeeId: Sneha.id, daysInMonth: 30, payableDays: 30, basic: nov.basic, hra: nov.hra, special: nov.special, gross: nov.gross, addition: 10_000, additionNote: "Performance bonus", net: 0 }] },
  } });

  await db.auditLog.createMany({ data: [
    { organizationId: org.id, userId: hr.id, action: "approval.create", entity: "employee", entityId: Rohit.id, detail: { kind: "SALARY_REVISION" }, createdAt: new Date(2026, 11, 1, 11, 0) },
    { organizationId: org.id, userId: finance.id, action: "approval.review", entity: "employee", entityId: Rohit.id, createdAt: new Date(2026, 11, 2, 15, 10) },
    { organizationId: org.id, userId: finance.id, action: "run.addition", entity: "employee", entityId: Sneha.id, detail: { month: "2026-11", amount: 10_000 }, createdAt: new Date(2026, 11, 3, 10, 0) },
  ] });
  console.log("Seeded Apex Interiors. Sign in as demo@oneseven.local / demo12345 (Director), or mobile 98220 12345.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
