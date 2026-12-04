"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { audit, type SessionCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, HR_ROLES, UserError, type ActionState } from "@/lib/act";
import { ACCOUNT, clean, IFSC, PAN, UAN } from "@/lib/ids";
import { demoMode, normalizeMobile } from "@/lib/mobile";
import { monthKey } from "@/lib/payroll";
import { nextEmployeeCode } from "@/lib/payroll-db";
import { newToken, sha256 } from "@/lib/tokens";
import { appUrl } from "@/lib/app-url";
import { sendMail } from "@/lib/mailer";

const optional = (re: RegExp, msg: string) => z.string().transform((v) => v || null).refine((v) => v === null || re.test(v), msg);
const money = (msg: string) => z.string().transform((v) => Number(v.replace(/[,₹\s]/g, "") || "0")).refine((v) => Number.isFinite(v) && v >= 0 && v <= 1e9, msg);

const base = {
  name: z.string().trim().min(2, "Enter the employee's full name.").max(120),
  email: z.string().trim().toLowerCase().max(160).transform((v) => v || null).refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email or leave it empty."),
  phone: z.string().transform((v, c) => { if (!v.trim()) return null; const m = normalizeMobile(v); if (!m) c.addIssue({ code: "custom", message: "Enter a 10-digit Indian mobile number." }); return m; }),
  gender: z.enum(["F", "M", "X", ""]).transform((v) => v || null),
  designation: z.string().trim().max(80).transform((v) => v || null),
  department: z.string().trim().min(1, "Choose a department.").max(60),
  location: z.string().trim().min(1, "Enter the work location.").max(60),
  pan: optional(PAN, "PAN should look like ABCDE1234F."),
  uan: optional(UAN, "UAN is 12 digits."),
  bankName: z.string().trim().max(80).transform((v) => v || null),
  bankAccount: optional(ACCOUNT, "Bank account number should be 9–18 digits."),
  bankIfsc: optional(IFSC, "IFSC should look like HDFC0001234."),
  taxRegime: z.enum(["NEW", "OLD"]),
  rentPaidMonthly: money("Enter monthly rent as a number."),
  metroCity: z.boolean(),
  verified: z.boolean(),
};
const createSchema = z.object({
  ...base,
  joinedOn: z.coerce.date({ error: "Enter the joining date." }),
  annualCtc: money("Enter the annual CTC.").refine((v) => v >= 60_000, "Annual CTC looks too low."),
  invite: z.boolean(),
});

function read(fd: FormData) {
  const g = (k: string) => String(fd.get(k) ?? "");
  return {
    name: g("name"), email: g("email"), phone: g("phone"), gender: g("gender"), designation: g("designation"), department: g("department"), location: g("location"),
    pan: clean(fd.get("pan")), uan: clean(fd.get("uan")).replace(/\D/g, ""), bankName: g("bankName"), bankAccount: clean(fd.get("bankAccount")), bankIfsc: clean(fd.get("bankIfsc")),
    taxRegime: g("taxRegime") || "NEW", rentPaidMonthly: g("rentPaidMonthly"), metroCity: fd.get("metroCity") === "on", verified: fd.get("verified") === "on",
    joinedOn: g("joinedOn"), annualCtc: g("annualCtc"), invite: fd.get("invite") === "on",
  };
}

export async function createEmployee(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const res = await act(HR_ROLES, async (s) => {
    const p = createSchema.safeParse(read(fd));
    if (!p.success) throw new UserError(p.error.issues[0].message);
    const { verified, invite, annualCtc, joinedOn, ...d } = p.data;
    if (invite && !d.email) throw new UserError("Add an email to invite them to the app (they can then sign in with their mobile).");
    if (d.email && (await db.employee.findFirst({ where: { organizationId: s.org.id, email: d.email } }))) throw new UserError("Another employee already has this email.");
    // Without a verification provider HR confirms PAN and bank (e.g. a ₹1 penny-drop) themselves; the demo site simulates it.
    const ok = verified || demoMode();
    const e = await db.employee.create({ data: {
      organizationId: s.org.id, code: await nextEmployeeCode(s.org.id), ...d, joinedOn, annualCtc,
      panVerified: ok && !!d.pan, bankVerified: ok && !!d.bankAccount,
      revisions: { create: { annualCtc, fromMonth: monthKey(joinedOn) } },
    } });
    id = e.id;
    await audit(s, "employee.create", "employee", e.id, { name: e.name });
    if (invite) await sendInvite(s, e.id);
  });
  if (res?.error) return res;
  redirect(`/payroll/people/${id}?added=1`);
}

const editSchema = z.object(base);

export async function updateEmployee(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const id = String(fd.get("id"));
    const e = await db.employee.findFirst({ where: { id, organizationId: s.org.id } });
    if (!e) throw new UserError("Employee not found.");
    const p = editSchema.safeParse(read(fd));
    if (!p.success) throw new UserError(p.error.issues[0].message);
    const { verified, bankName, bankAccount, bankIfsc, ...d } = p.data;
    // Bank details change only through the approval workflow once set.
    const bankChanged = e.bankAccount && (bankAccount !== e.bankAccount || bankIfsc !== e.bankIfsc);
    if (bankChanged) throw new UserError("Bank account changes need approval. Use “Change bank account” below.");
    await db.employee.update({ where: { id }, data: {
      ...d, bankName: bankName ?? e.bankName, bankAccount: bankAccount ?? e.bankAccount, bankIfsc: bankIfsc ?? e.bankIfsc,
      panVerified: d.pan === e.pan ? e.panVerified || (verified && !!d.pan) : (verified || demoMode()) && !!d.pan,
      bankVerified: e.bankVerified || ((verified || demoMode()) && !!(bankAccount ?? e.bankAccount)),
    } });
    await audit(s, "employee.update", "employee", id);
    revalidatePath(`/payroll/people/${id}`);
    return { ok: Date.now(), info: "Saved." };
  });
}

/** Creates an app invitation (role: employee) and emails it; the page offers WhatsApp sharing of the same link. */
async function sendInvite(s: SessionCtx, employeeId: string) {
  const e = await db.employee.findFirst({ where: { id: employeeId, organizationId: s.org.id } });
  if (!e?.email) throw new UserError("Add the employee's email first.");
  if (e.userId) throw new UserError("They've already joined the app.");
  const token = newToken();
  await db.invite.create({ data: { organizationId: s.org.id, email: e.email, name: e.name, role: "EMPLOYEE", tokenHash: sha256(token), invitedById: s.user.id, expiresAt: new Date(Date.now() + 14 * 864e5) } });
  const link = `${await appUrl()}/invite/${token}`;
  await sendMail(e.email, `${s.org.name} invited you to oneSEVEN Payroll`, `Hello ${e.name.split(" ")[0]},\n\n${s.org.name} uses oneSEVEN Payroll. Join to see your payslips, Form 16 details, request a salary advance and upload tax proofs:\n${link}\n\nThe link works for 14 days.\n\noneSEVEN Technologies`);
  await db.employee.update({ where: { id: e.id }, data: { invitedAt: new Date() } });
  await audit(s, "employee.invite", "employee", e.id);
  return link;
}

/** Emails a fresh invitation and returns its link so the page can open WhatsApp with it. */
export async function inviteEmployee(id: string): Promise<{ error?: string; link?: string; phone?: string | null; name?: string }> {
  let out: { link?: string; phone?: string | null; name?: string } = {};
  const r = await act(HR_ROLES, async (s) => {
    const link = await sendInvite(s, id);
    const e = await db.employee.findFirst({ where: { id, organizationId: s.org.id }, select: { phone: true, name: true } });
    out = { link, phone: e?.phone, name: e?.name };
    revalidatePath(`/payroll/people/${id}`);
  });
  return r?.error ? { error: r.error } : out;
}

export async function markExit(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const id = String(fd.get("id"));
    const on = new Date(String(fd.get("exitOn") ?? ""));
    if (Number.isNaN(on.getTime())) throw new UserError("Enter the last working day.");
    const e = await db.employee.findFirst({ where: { id, organizationId: s.org.id } });
    if (!e) throw new UserError("Employee not found.");
    if (on < e.joinedOn) throw new UserError("Last working day can't be before the joining date.");
    await db.employee.update({ where: { id }, data: { exitOn: on, status: "EXITED" } });
    await audit(s, "employee.exit", "employee", id, { exitOn: on });
    revalidatePath(`/payroll/people/${id}`);
    return { ok: Date.now(), info: "Exit recorded. Their final month is paid for the days worked." };
  });
}
