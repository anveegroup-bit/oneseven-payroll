"use server";

import { revalidatePath } from "next/cache";
import { audit, type SessionCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, HR_ROLES, UserError, type ActionState } from "@/lib/act";
import { daysInMonth, isMonth, monthKey, monthLabel } from "@/lib/payroll";
import { n } from "@/lib/payroll-db";
import { parseCsv } from "@/lib/csv-parse";

async function assertOpen(orgId: string, month: string) {
  const run = await db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: orgId, month } } });
  if (run && run.status !== "DRAFT") throw new UserError(`Payroll for ${monthLabel(month)} is finalized, so its attendance is locked.`);
}

const day = (v: unknown) => {
  const x = Number(String(v ?? "").trim() || "0");
  if (!Number.isFinite(x) || x < 0 || x > 31 || Math.round(x * 2) !== x * 2) throw new UserError("Days must be whole or half days between 0 and 31.");
  return x;
};

async function upsert(s: SessionCtx, month: string, employeeId: string, v: { present: number; paidLeave: number; holidays: number; lop: number }, source: string) {
  const total = v.present + v.paidLeave + v.holidays + v.lop;
  if (total > daysInMonth(month)) throw new UserError(`Days add up to more than ${daysInMonth(month)} for one employee.`);
  await db.attendanceMonth.upsert({
    where: { employeeId_month: { employeeId, month } },
    create: { employeeId, month, ...v, weekOffs: Math.max(0, daysInMonth(month) - total), source },
    update: { ...v, weekOffs: Math.max(0, daysInMonth(month) - total), source },
  });
}

export async function saveAttendance(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const month = String(fd.get("month"));
    if (!isMonth(month)) throw new UserError("Choose a month.");
    await assertOpen(s.org.id, month);
    const ids = fd.getAll("employeeId").map(String);
    const emps = await db.employee.findMany({ where: { id: { in: ids }, organizationId: s.org.id }, select: { id: true } });
    for (const { id } of emps) {
      await upsert(s, month, id, { present: day(fd.get(`present_${id}`)), paidLeave: day(fd.get(`paidLeave_${id}`)), holidays: day(fd.get(`holidays_${id}`)), lop: day(fd.get(`lop_${id}`)) }, "HR");
    }
    await audit(s, "attendance.save", "attendance", month);
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Attendance saved. Loss of pay is applied in payroll automatically." };
  });
}

/** CSV from a biometric system or spreadsheet: employee code, present, paid leave, holidays, loss of pay. */
export async function importAttendance(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const month = String(fd.get("month"));
    if (!isMonth(month)) throw new UserError("Choose a month.");
    await assertOpen(s.org.id, month);
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) throw new UserError("Choose a CSV file.");
    if (file.size > 1_000_000) throw new UserError("The file is larger than 1 MB.");
    const rows = parseCsv(await file.text());
    if (rows.length < 2) throw new UserError("The file has no rows.");
    const head = rows[0].map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
    const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
    const c = { code: col("code", "employeecode", "empcode", "employeeid"), present: col("present", "presentdays"), leave: col("paidleave", "leave", "leaves"), hol: col("holidays", "holiday"), lop: col("lop", "lossofpay", "absent") };
    if (c.code < 0 || c.present < 0) throw new UserError("The first row must have column names, including code and present.");
    const emps = await db.employee.findMany({ where: { organizationId: s.org.id }, select: { id: true, code: true } });
    const byCode = new Map(emps.map((e) => [e.code.toUpperCase(), e.id]));
    let done = 0; const unknown: string[] = [];
    for (const r of rows.slice(1)) {
      const code = (r[c.code] ?? "").trim().toUpperCase();
      if (!code) continue;
      const id = byCode.get(code);
      if (!id) { unknown.push(code); continue; }
      await upsert(s, month, id, { present: day(r[c.present]), paidLeave: c.leave >= 0 ? day(r[c.leave]) : 0, holidays: c.hol >= 0 ? day(r[c.hol]) : 0, lop: c.lop >= 0 ? day(r[c.lop]) : 0 }, "CSV");
      done++;
    }
    await audit(s, "attendance.import", "attendance", month, { rows: done });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: `Imported ${done} ${done === 1 ? "employee" : "employees"}.${unknown.length ? ` Not found: ${unknown.slice(0, 5).join(", ")}.` : ""}` };
  });
}

export async function decideLeave(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const r = await db.leaveRequest.findFirst({ where: { id: String(fd.get("id")), organizationId: s.org.id }, include: { employee: true } });
    if (!r || r.status !== "PENDING") throw new UserError("This request was already decided.");
    if (r.employee.userId === s.user.id) throw new UserError("You can't approve your own request.");
    const approve = fd.get("decision") === "approve";
    const month = monthKey(r.fromDate);
    if (approve) {
      await assertOpen(s.org.id, month);
      const a = await db.attendanceMonth.findUnique({ where: { employeeId_month: { employeeId: r.employeeId, month } } });
      const days = n(r.days);
      if (a) {
        // Leave: present days become paid leave. Regularisation: a loss-of-pay day becomes a present day.
        const data = r.kind === "LEAVE"
          ? { present: Math.max(0, n(a.present) - days), paidLeave: n(a.paidLeave) + days }
          : { lop: Math.max(0, n(a.lop) - days), present: n(a.present) + Math.min(days, n(a.lop)) };
        await db.attendanceMonth.update({ where: { id: a.id }, data });
      }
    }
    await db.leaveRequest.update({ where: { id: r.id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: s.user.id, decidedAt: new Date() } });
    await audit(s, approve ? "leave.approve" : "leave.reject", "employee", r.employeeId, { kind: r.kind });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: approve ? "Approved." : "Rejected." };
  });
}
