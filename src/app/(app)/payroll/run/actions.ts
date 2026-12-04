"use server";

import { revalidatePath } from "next/cache";
import { randomInt } from "node:crypto";
import { audit, getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, DIRECTOR, FINANCE, HR_ROLES, UserError, type ActionState } from "@/lib/act";
import { appUrl } from "@/lib/app-url";
import { sendMail } from "@/lib/mailer";
import { demoMode } from "@/lib/mobile";
import { dueDates, isMonth, monthKey, monthLabel } from "@/lib/payroll";
import { computeRun, fundingBalance, settingsFor } from "@/lib/payroll-db";

const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const demoRef = (prefix: string) => `${prefix}${randomInt(10 ** 9, 10 ** 10 - 1)}`;

function monthOf(fd: FormData) {
  const m = String(fd.get("month") ?? "");
  if (!isMonth(m)) throw new UserError("Choose a month.");
  if (m > monthKey(new Date())) throw new UserError("You can't run payroll for a future month.");
  return m;
}

/** "Edit payroll": a bonus, arrears or other one-time addition for this month. Marks the run as prepared by you. */
export async function setAddition(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const month = monthOf(fd);
    const e = await db.employee.findFirst({ where: { id: String(fd.get("employeeId")), organizationId: s.org.id } });
    if (!e) throw new UserError("Choose an employee.");
    const amount = Number(String(fd.get("amount") ?? "").replace(/[,₹\s]/g, "") || "0");
    if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new UserError("Enter the amount.");
    const note = String(fd.get("note") ?? "").trim().slice(0, 80) || "Bonus";
    const run = await db.payrollRun.upsert({
      where: { organizationId_month: { organizationId: s.org.id, month } },
      create: { organizationId: s.org.id, month, preparedById: s.user.id },
      update: { preparedById: s.user.id },
    });
    if (run.status !== "DRAFT") throw new UserError(`Payroll for ${monthLabel(month)} is already finalized.`);
    await db.payrollLine.upsert({
      where: { runId_employeeId: { runId: run.id, employeeId: e.id } },
      create: { runId: run.id, employeeId: e.id, daysInMonth: 0, payableDays: 0, basic: 0, hra: 0, special: 0, gross: 0, net: 0, addition: amount, additionNote: amount ? note : null },
      update: { addition: amount, additionNote: amount ? note : null },
    });
    await audit(s, "run.addition", "employee", e.id, { month, amount, note });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: amount ? `${note} of ${rupees(amount)} added for ${e.name}.` : `Addition removed for ${e.name}.` };
  });
}

async function notifyPayslips(orgId: string, orgName: string, month: string) {
  const lines = await db.payrollLine.findMany({ where: { run: { organizationId: orgId, month }, transfer: "CREDITED" }, include: { employee: true } });
  const url = await appUrl();
  for (const l of lines) {
    if (!l.employee.email) continue;
    await sendMail(l.employee.email, `Your ${monthLabel(month)} payslip`, `Hi ${l.employee.name.split(" ")[0]},\n\nYour ${monthLabel(month)} payslip is ready. Net pay credited: ${rupees(Number(l.net))}.\n\nView or download it: ${url}/payroll/payslip/${l.id}\n\n${orgName} · oneSEVEN Payroll`).catch(() => undefined);
  }
}

/** Finalize & pay: locks the month, books the money, creates bank transfers and the statutory payments. */
export async function finalizeRun(_: ActionState, fd: FormData): Promise<ActionState> {
  let paid = false, month = "";
  const res = await act(DIRECTOR, async (s) => {
    month = monthOf(fd);
    const settings = await settingsFor(s.org.id);
    if (!settings) throw new UserError("Complete Company setup first (PAN, TAN, PF and pay day).");
    const { lines, run, totals } = await computeRun(s.org.id, month, settings);
    if (run && run.status !== "DRAFT") throw new UserError("This payroll is already finalized.");
    if (!lines.length) throw new UserError("No employees to pay this month.");
    if (settings.makerChecker && run?.preparedById === s.user.id) throw new UserError("Maker-checker: you prepared this payroll, so another director or admin must finalize it.");
    const earlier = await db.payrollRun.findFirst({ where: { organizationId: s.org.id, status: "DRAFT", month: { lt: month } } });
    if (earlier) throw new UserError(`Finalize ${monthLabel(earlier.month)} first.`);
    const noBank = lines.filter((l) => !l.employee.bankAccount || !l.employee.bankIfsc).map((l) => l.employee.name);
    if (noBank.length) throw new UserError(`Add bank details for ${noBank.join(", ")} first.`);
    const balance = await fundingBalance(s.org.id);
    if (balance < totals.required) throw new UserError(`The payroll account is short by ${rupees(totals.required - balance)}. Add funds by NEFT and record them in Company setup.`);

    const demo = demoMode();
    const now = new Date();
    const due = dueDates(month, settings.ptState);
    await db.$transaction(async (tx) => {
      const r = await tx.payrollRun.upsert({
        where: { organizationId_month: { organizationId: s.org.id, month } },
        create: { organizationId: s.org.id, month, status: demo ? "PAID" : "FINALIZED", finalizedById: s.user.id, finalizedAt: now, paidAt: demo ? now : null },
        update: { status: demo ? "PAID" : "FINALIZED", finalizedById: s.user.id, finalizedAt: now, paidAt: demo ? now : null },
      });
      await tx.payrollLine.deleteMany({ where: { runId: r.id } });
      await tx.payrollLine.createMany({ data: lines.map((l) => ({
        runId: r.id, employeeId: l.employee.id, daysInMonth: l.daysInMonth, payableDays: l.payableDays, basic: l.basic, hra: l.hra, special: l.special, gross: l.gross,
        addition: l.addition, additionNote: l.additionNote, reimb: l.reimb, pfEmployee: l.pfEmployee, pfEmployer: l.pfEmployer, esiEmployee: l.esiEmployee, esiEmployer: l.esiEmployer,
        pt: l.pt, tds: l.tds, recovery: l.recovery, net: l.net, bankName: l.employee.bankName, bankAccount: l.employee.bankAccount, bankIfsc: l.employee.bankIfsc,
        transfer: demo ? "CREDITED" : "SENT", utr: demo ? demoRef("DEMO") : null, creditedAt: demo ? now : null,
      })) });
      const claimIds = lines.flatMap((l) => l.claimIds);
      if (claimIds.length) await tx.reimbursement.updateMany({ where: { id: { in: claimIds } }, data: { status: "PAID" } });
      for (const rec of lines.flatMap((l) => l.recoveries)) {
        const a = await tx.advance.update({ where: { id: rec.id }, data: { recovered: { increment: rec.amount } } });
        if (Number(a.recovered) >= Number(a.amount)) await tx.advance.update({ where: { id: a.id }, data: { status: "CLOSED" } });
      }
      await tx.fundingEntry.createMany({ data: [
        { organizationId: s.org.id, amount: -totals.net, kind: "SALARIES", note: `Salaries ${monthLabel(month)}`, createdById: s.user.id },
        { organizationId: s.org.id, amount: -totals.statutory, kind: "STATUTORY", note: `PF, PT and TDS ${monthLabel(month)}`, createdById: s.user.id },
      ] });
      // Statutory payments. With auto-filing (simulated on the demo site) they're paid at once; otherwise they're listed as due.
      const filing = (kind: "PF_ECR" | "ESI" | "PT" | "TDS_CHALLAN", amount: number, dueOn: Date, ref: string) => ({
        organizationId: s.org.id, period: month, kind, amount, dueOn,
        status: amount === 0 ? ("NOT_APPLICABLE" as const) : demo ? ("PAID" as const) : ("DUE" as const),
        reference: demo && amount ? demoRef(ref) : null, doneOn: demo && amount ? now : null, demo,
      });
      const rows = [
        filing("PF_ECR", totals.pf + totals.pfAdmin + totals.pfEdli, due.pf, "TRRN "),
        filing("PT", totals.pt, due.pt, "MTR "),
        filing("TDS_CHALLAN", totals.tds, due.tds, "CIN "),
        ...(settings.esiCode ? [filing("ESI", totals.esi, due.esi, "ESIC ")] : []),
      ];
      for (const row of rows) {
        await tx.complianceFiling.upsert({ where: { organizationId_period_kind: { organizationId: s.org.id, period: month, kind: row.kind } }, create: row, update: row });
      }
      await tx.complianceFiling.upsert({
        where: { organizationId_period_kind: { organizationId: s.org.id, period: due.quarter, kind: "FORM_24Q" } },
        create: { organizationId: s.org.id, period: due.quarter, kind: "FORM_24Q", amount: totals.tds, dueOn: due.form24q, status: "SCHEDULED", demo },
        update: { amount: { increment: totals.tds } },
      });
    });
    await audit(s, "run.finalize", "payroll", month, { net: totals.net, required: totals.required, employees: lines.length });
    paid = demo;
  });
  if (res?.error) return res;
  const s = await getSession();
  if (paid && s) await notifyPayslips(s.org.id, s.org.name, month);
  revalidatePath("/payroll", "layout");
  return { ok: Date.now(), info: paid ? "Paid ✓ Every employee has been credited and payslips are out." : "Finalized. Upload the bank file to your net banking, then mark the transfers credited." };
}

/** After the bank processes the bulk upload: record the batch reference and mark every transfer credited. */
export async function markCredited(_: ActionState, fd: FormData): Promise<ActionState> {
  let month = "";
  const res = await act(FINANCE, async (s) => {
    month = monthOf(fd);
    const ref = String(fd.get("reference") ?? "").trim();
    if (ref.length < 6) throw new UserError("Enter the bank's batch reference or UTR.");
    const run = await db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: s.org.id, month } } });
    if (!run || run.status !== "FINALIZED") throw new UserError("Nothing waiting to be credited.");
    await db.payrollLine.updateMany({ where: { runId: run.id, transfer: "SENT" }, data: { transfer: "CREDITED", utr: ref.slice(0, 40), creditedAt: new Date() } });
    await db.payrollRun.update({ where: { id: run.id }, data: { status: "PAID", paidAt: new Date() } });
    await audit(s, "run.credited", "payroll", month, { reference: ref });
  });
  if (res?.error) return res;
  const s = await getSession();
  if (s) await notifyPayslips(s.org.id, s.org.name, month);
  revalidatePath("/payroll", "layout");
  return { ok: Date.now(), info: "Marked credited. Payslips emailed to employees." };
}
