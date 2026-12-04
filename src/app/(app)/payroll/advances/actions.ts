"use server";

import { revalidatePath } from "next/cache";
import { randomInt } from "node:crypto";
import { audit } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, DIRECTOR, HR_ROLES, UserError, type ActionState } from "@/lib/act";
import { demoMode } from "@/lib/mobile";
import { addMonths, isMonth } from "@/lib/payroll";
import { currentPayrollMonth, fundingBalance } from "@/lib/payroll-db";

const amountOf = (fd: FormData, k = "amount") => {
  const v = Number(String(fd.get(k) ?? "").replace(/[,₹\s]/g, ""));
  if (!Number.isFinite(v) || v < 100 || v > 5_000_000) throw new UserError("Enter the amount.");
  return Math.round(v);
};

/** Payout reference: the bank UTR HR enters, or a simulated one on the demo site. */
function payoutRef(fd: FormData) {
  const ref = String(fd.get("reference") ?? "").trim();
  if (ref.length >= 6) return ref.slice(0, 40);
  if (demoMode()) return `DEMO${randomInt(10 ** 9, 10 ** 10 - 1)}`;
  throw new UserError("Transfer the money from your bank, then enter its UTR / reference.");
}

async function checkFunds(orgId: string, amount: number) {
  if ((await fundingBalance(orgId)) < amount) throw new UserError("Not enough money in the payroll account. Add funds in Company setup.");
}

export async function payOneTime(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(DIRECTOR, async (s) => {
    const e = await db.employee.findFirst({ where: { id: String(fd.get("employeeId")), organizationId: s.org.id } });
    if (!e?.bankAccount) throw new UserError("Choose an employee with bank details.");
    const amount = amountOf(fd);
    const title = String(fd.get("title") ?? "").trim().slice(0, 80) || "One-time payment";
    await checkFunds(s.org.id, amount);
    const reference = payoutRef(fd);
    await db.$transaction([
      db.advance.create({ data: { organizationId: s.org.id, employeeId: e.id, kind: "ONE_TIME", title, amount, status: "CLOSED", reference, paidAt: new Date(), approvedById: s.user.id, requestedById: s.user.id } }),
      db.fundingEntry.create({ data: { organizationId: s.org.id, amount: -amount, kind: "ONE_TIME", reference, note: `${title} · ${e.name}`, createdById: s.user.id } }),
    ]);
    await audit(s, "pay.one_time", "employee", e.id, { amount, title });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: `${title} of ₹${amount.toLocaleString("en-IN")} paid to ${e.name}. Remember: it's taxable — add it as an addition in payroll if TDS should apply.` };
  });
}

export async function createAdvance(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const e = await db.employee.findFirst({ where: { id: String(fd.get("employeeId")), organizationId: s.org.id } });
    if (!e) throw new UserError("Choose an employee.");
    const kind = fd.get("kind") === "LOAN" ? "LOAN" : "ADVANCE";
    const amount = amountOf(fd);
    const instalments = Math.round(Number(fd.get("instalments") ?? 1));
    if (!(instalments >= 1 && instalments <= 60)) throw new UserError("Recover in 1 to 60 months.");
    const startMonth = String(fd.get("startMonth") ?? "");
    if (!isMonth(startMonth)) throw new UserError("Choose the first recovery month.");
    await db.advance.create({ data: {
      organizationId: s.org.id, employeeId: e.id, kind, title: kind === "LOAN" ? "Employee loan" : "Salary advance", amount, instalments,
      emi: Math.ceil(amount / instalments), startMonth, requestedById: s.user.id,
    } });
    await audit(s, "advance.create", "employee", e.id, { kind, amount, instalments });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Sent to a director to approve and pay." };
  });
}

export async function decideAdvance(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(DIRECTOR, async (s) => {
    const a = await db.advance.findFirst({ where: { id: String(fd.get("id")), organizationId: s.org.id, status: "REQUESTED" }, include: { employee: true } });
    if (!a) throw new UserError("This request was already decided.");
    if (a.requestedById === s.user.id && a.employee.userId === s.user.id) throw new UserError("You can't approve your own advance.");
    if (fd.get("decision") === "reject") {
      await db.advance.update({ where: { id: a.id }, data: { status: "REJECTED", approvedById: s.user.id } });
      await audit(s, "advance.reject", "employee", a.employeeId);
      revalidatePath("/payroll", "layout");
      return { ok: Date.now(), info: "Rejected." };
    }
    if (!a.employee.bankAccount) throw new UserError("Add the employee's bank details first.");
    await checkFunds(s.org.id, Number(a.amount));
    const reference = payoutRef(fd);
    // Recovery can't start in a month that's already finalized.
    const first = await currentPayrollMonth(s.org.id);
    const startMonth = a.startMonth && a.startMonth >= first ? a.startMonth : addMonths(first, 0);
    await db.$transaction([
      db.advance.update({ where: { id: a.id }, data: { status: "ACTIVE", reference, paidAt: new Date(), approvedById: s.user.id, startMonth } }),
      db.fundingEntry.create({ data: { organizationId: s.org.id, amount: -Number(a.amount), kind: "ADVANCE", reference, note: `${a.title} · ${a.employee.name}`, createdById: s.user.id } }),
    ]);
    await audit(s, "advance.approve", "employee", a.employeeId, { amount: Number(a.amount) });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: `Paid. ₹${Number(a.emi).toLocaleString("en-IN")} a month will be recovered from salary.` };
  });
}
