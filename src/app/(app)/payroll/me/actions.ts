"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, HR_ROLES, UserError, type ActionState } from "@/lib/act";
import { addMonths, advanceLimit } from "@/lib/payroll";
import { currentPayrollMonth, employeeForUser } from "@/lib/payroll-db";

const ME = [...HR_ROLES, "VIEWER" as const, "EMPLOYEE" as const];

async function me(orgId: string, userId: string) {
  const e = await employeeForUser(orgId, userId);
  if (!e) throw new UserError("Your login isn't linked to an employee record. Ask HR.");
  return e;
}

export async function requestAdvance(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(ME, async (s) => {
    const e = await me(s.org.id, s.user.id);
    const amount = Math.round(Number(String(fd.get("amount") ?? "").replace(/[,₹\s]/g, "")));
    const limit = advanceLimit(Number(e.annualCtc));
    if (!(amount >= 500)) throw new UserError("Enter the amount you need.");
    if (amount > limit) throw new UserError(`You can request up to ₹${limit.toLocaleString("en-IN")}.`);
    const months = Math.round(Number(fd.get("months") ?? 2));
    if (!(months >= 1 && months <= 3)) throw new UserError("Repay over 1 to 3 months.");
    if (await db.advance.findFirst({ where: { employeeId: e.id, kind: "ADVANCE", status: { in: ["REQUESTED", "ACTIVE"] } } })) throw new UserError("You already have an advance in progress.");
    await db.advance.create({ data: {
      organizationId: s.org.id, employeeId: e.id, kind: "ADVANCE", title: "Salary advance", amount, instalments: months, emi: Math.ceil(amount / months),
      startMonth: addMonths(await currentPayrollMonth(s.org.id), 1), viaApp: true, requestedById: s.user.id,
    } });
    await audit(s, "advance.request", "employee", e.id, { amount, months });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Requested. You'll get it once a director approves." };
  });
}

export async function applyLeave(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(ME, async (s) => {
    const e = await me(s.org.id, s.user.id);
    const kind = fd.get("kind") === "REGULARISATION" ? "REGULARISATION" : "LEAVE";
    const from = new Date(String(fd.get("from") ?? "")), to = new Date(String(fd.get("to") || fd.get("from") || ""));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) throw new UserError("Choose the dates.");
    const days = Math.round((to.getTime() - from.getTime()) / 864e5) + 1;
    if (days > 30) throw new UserError("Apply for at most 30 days at a time.");
    const reason = String(fd.get("reason") ?? "").trim().slice(0, 200);
    if (kind === "REGULARISATION" && reason.length < 3) throw new UserError("Say what happened (e.g. forgot to punch out).");
    await db.leaveRequest.create({ data: { organizationId: s.org.id, employeeId: e.id, kind, fromDate: from, toDate: to, days, reason: reason || null } });
    await audit(s, "leave.apply", "employee", e.id, { kind, days });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Sent to your manager." };
  });
}
