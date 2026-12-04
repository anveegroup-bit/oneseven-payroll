"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ApprovalRequest } from "@prisma/client";
import { audit, type SessionCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, DIRECTOR, FINANCE, HR_ROLES, UserError, type ActionState } from "@/lib/act";
import { ACCOUNT, clean, IFSC } from "@/lib/ids";
import { demoMode } from "@/lib/mobile";
import { isMonth, monthLabel } from "@/lib/payroll";
import { settingsFor } from "@/lib/payroll-db";

async function lastClosedMonth(orgId: string) {
  const r = await db.payrollRun.findFirst({ where: { organizationId: orgId, status: { not: "DRAFT" } }, orderBy: { month: "desc" } });
  return r?.month ?? null;
}

async function openRequest(orgId: string, employeeId: string, kind: ApprovalRequest["kind"]) {
  return db.approvalRequest.findFirst({ where: { organizationId: orgId, employeeId, kind, status: "IN_REVIEW" } });
}

export async function requestRevision(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await act(HR_ROLES, async (s) => {
    const e = await db.employee.findFirst({ where: { id: String(fd.get("employeeId")), organizationId: s.org.id } });
    if (!e) throw new UserError("Employee not found.");
    const to = Number(String(fd.get("newCtc") ?? "").replace(/[,₹\s]/g, ""));
    const fromMonth = String(fd.get("fromMonth") ?? "");
    if (!Number.isFinite(to) || to < 60_000) throw new UserError("Enter the revised annual CTC.");
    if (to === Number(e.annualCtc)) throw new UserError("The revised CTC is the same as the current one.");
    if (!isMonth(fromMonth)) throw new UserError("Choose the month the new salary starts.");
    const closed = await lastClosedMonth(s.org.id);
    if (closed && fromMonth <= closed) throw new UserError(`Payroll for ${monthLabel(closed)} is already finalized. Start from a later month (arrears can be paid as an addition).`);
    if (await openRequest(s.org.id, e.id, "SALARY_REVISION")) throw new UserError("A salary revision for this employee is already in review.");
    const a = await db.approvalRequest.create({ data: {
      organizationId: s.org.id, kind: "SALARY_REVISION", employeeId: e.id, createdById: s.user.id,
      payload: { from: Number(e.annualCtc), to, fromMonth }, note: String(fd.get("note") ?? "").trim().slice(0, 300) || null,
    } });
    id = a.id;
    await audit(s, "approval.create", "employee", e.id, { kind: "SALARY_REVISION", to, fromMonth });
  });
  if (r?.error) return r;
  redirect(`/payroll/approvals/${id}`);
}

export async function requestBankChange(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await act(HR_ROLES, async (s) => {
    const e = await db.employee.findFirst({ where: { id: String(fd.get("employeeId")), organizationId: s.org.id } });
    if (!e) throw new UserError("Employee not found.");
    const bankName = String(fd.get("bankName") ?? "").trim(), bankAccount = clean(fd.get("bankAccount")), bankIfsc = clean(fd.get("bankIfsc"));
    if (bankName.length < 2) throw new UserError("Enter the bank name.");
    if (!ACCOUNT.test(bankAccount)) throw new UserError("Bank account number should be 9–18 digits.");
    if (!IFSC.test(bankIfsc)) throw new UserError("IFSC should look like HDFC0001234.");
    if (bankAccount === e.bankAccount && bankIfsc === e.bankIfsc) throw new UserError("That's the current account.");
    if (await openRequest(s.org.id, e.id, "BANK_CHANGE")) throw new UserError("A bank change for this employee is already in review.");
    const a = await db.approvalRequest.create({ data: {
      organizationId: s.org.id, kind: "BANK_CHANGE", employeeId: e.id, createdById: s.user.id,
      payload: { bankName, bankAccount, bankIfsc }, note: String(fd.get("note") ?? "").trim().slice(0, 300) || null,
    } });
    id = a.id;
    await audit(s, "approval.create", "employee", e.id, { kind: "BANK_CHANGE" });
  });
  if (r?.error) return r;
  redirect(`/payroll/approvals/${id}`);
}

async function load(s: SessionCtx, id: string) {
  const a = await db.approvalRequest.findFirst({ where: { id, organizationId: s.org.id } });
  if (!a) throw new UserError("Request not found.");
  if (a.status !== "IN_REVIEW") throw new UserError("This request has already been decided.");
  const st = await settingsFor(s.org.id);
  return { a, makerChecker: st?.makerChecker ?? true };
}

/** Step 2: Finance reviews. */
export async function reviewRequest(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(FINANCE, async (s) => {
    const { a, makerChecker } = await load(s, String(fd.get("id")));
    if (a.reviewedById) throw new UserError("Already reviewed; waiting for a director.");
    if (makerChecker && a.createdById === s.user.id) throw new UserError("Maker-checker: someone other than the person who made the change must review it.");
    await db.approvalRequest.update({ where: { id: a.id }, data: { reviewedById: s.user.id, reviewedAt: new Date() } });
    await audit(s, "approval.review", "employee", a.employeeId, { kind: a.kind });
    revalidatePath("/payroll/approvals", "layout");
    return { ok: Date.now(), info: "Reviewed. Sent to a director for approval." };
  });
}

/** Step 3 and 4: a Director approves and the change is applied to payroll. */
export async function approveRequest(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(DIRECTOR, async (s) => {
    const { a, makerChecker } = await load(s, String(fd.get("id")));
    if (!a.reviewedById) {
      if (makerChecker) throw new UserError("Finance needs to review this first.");
    }
    if (makerChecker && (a.createdById === s.user.id || a.reviewedById === s.user.id)) throw new UserError("Maker-checker: the director approving must be different from the people who made and reviewed it.");
    const now = new Date();
    await db.$transaction(async (tx) => {
      if (a.kind === "SALARY_REVISION") {
        const p = a.payload as { to: number; fromMonth: string };
        await tx.ctcRevision.deleteMany({ where: { employeeId: a.employeeId, fromMonth: p.fromMonth } });
        await tx.ctcRevision.create({ data: { employeeId: a.employeeId, annualCtc: p.to, fromMonth: p.fromMonth } });
        await tx.employee.update({ where: { id: a.employeeId }, data: { annualCtc: p.to } });
      } else {
        const p = a.payload as { bankName: string; bankAccount: string; bankIfsc: string };
        // A changed account must be verified again before money goes to it (simulated on the demo site).
        await tx.employee.update({ where: { id: a.employeeId }, data: { ...p, bankVerified: demoMode() } });
      }
      await tx.approvalRequest.update({ where: { id: a.id }, data: { status: "APPROVED", reviewedById: a.reviewedById ?? s.user.id, reviewedAt: a.reviewedAt ?? now, approvedById: s.user.id, approvedAt: now, appliedAt: now } });
    });
    await audit(s, "approval.approve", "employee", a.employeeId, { kind: a.kind });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Approved and applied to payroll." };
  });
}

export async function rejectRequest(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(FINANCE, async (s) => {
    const { a } = await load(s, String(fd.get("id")));
    if (a.reviewedById && !DIRECTOR.includes(s.role)) throw new UserError("A director decides this now.");
    const reason = String(fd.get("reason") ?? "").trim();
    if (reason.length < 3) throw new UserError("Say why, so HR can fix it.");
    await db.approvalRequest.update({ where: { id: a.id }, data: { status: "REJECTED", rejectedById: s.user.id, rejectReason: reason.slice(0, 300) } });
    await audit(s, "approval.reject", "employee", a.employeeId, { kind: a.kind, reason });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Sent back to HR." };
  });
}
