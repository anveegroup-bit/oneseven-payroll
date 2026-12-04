"use server";

import { revalidatePath } from "next/cache";
import type { SessionCtx } from "@/lib/auth";
import { audit } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, HR_ROLES, UserError, type ActionState } from "@/lib/act";
import { addMonths, fyOf, monthKey } from "@/lib/payroll";
import { currentPayrollMonth, employeeForUser } from "@/lib/payroll-db";

const ALL = [...HR_ROLES, "EMPLOYEE" as const];
const TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

/** HR picks the employee; an employee can only act for themselves. */
async function whichEmployee(s: SessionCtx, fd: FormData) {
  if (s.role === "EMPLOYEE") {
    const e = await employeeForUser(s.org.id, s.user.id);
    if (!e) throw new UserError("Your login isn't linked to an employee record. Ask HR.");
    return e;
  }
  const e = await db.employee.findFirst({ where: { id: String(fd.get("employeeId") ?? ""), organizationId: s.org.id } });
  if (!e) throw new UserError("Choose an employee.");
  return e;
}

async function readFile(fd: FormData, field: string) {
  const f = fd.get(field);
  if (!(f instanceof File) || !f.size) return null;
  if (f.size > 2_000_000) throw new UserError("The file is larger than 2 MB. Take a smaller photo or PDF.");
  if (!TYPES.includes(f.type)) throw new UserError("Upload a PDF or a photo (JPG, PNG).");
  return { data: Buffer.from(await f.arrayBuffer()), name: f.name.slice(0, 120), type: f.type };
}

export async function submitClaim(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(ALL, async (s) => {
    const e = await whichEmployee(s, fd);
    const title = String(fd.get("title") ?? "").trim();
    const amount = Number(String(fd.get("amount") ?? "").replace(/[,₹\s]/g, ""));
    const spentOn = new Date(String(fd.get("spentOn") ?? ""));
    if (title.length < 2) throw new UserError("What was the expense for?");
    if (!Number.isFinite(amount) || amount <= 0 || amount > 500_000) throw new UserError("Enter the amount.");
    if (Number.isNaN(spentOn.getTime()) || spentOn > new Date()) throw new UserError("Enter the date of the expense.");
    const bill = await readFile(fd, "bill");
    await db.reimbursement.create({ data: {
      organizationId: s.org.id, employeeId: e.id, title: title.slice(0, 120), amount, spentOn,
      status: bill ? "SUBMITTED" : "BILL_MISSING", bill: bill?.data, billName: bill?.name, billType: bill?.type,
    } });
    await audit(s, "claim.submit", "employee", e.id, { amount });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: bill ? "Claim submitted." : "Claim saved. Upload the bill so it can be approved." };
  });
}

export async function addBill(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(ALL, async (s) => {
    const c = await db.reimbursement.findFirst({ where: { id: String(fd.get("id")), organizationId: s.org.id }, include: { employee: true } });
    if (!c || (s.role === "EMPLOYEE" && c.employee.userId !== s.user.id)) throw new UserError("Claim not found.");
    if (c.status === "PAID" || c.status === "REJECTED") throw new UserError("This claim is closed.");
    const bill = await readFile(fd, "bill");
    if (!bill) throw new UserError("Choose the bill to upload.");
    await db.reimbursement.update({ where: { id: c.id }, data: { bill: bill.data, billName: bill.name, billType: bill.type, status: c.status === "BILL_MISSING" ? "SUBMITTED" : c.status } });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Bill uploaded." };
  });
}

export async function decideClaim(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const c = await db.reimbursement.findFirst({ where: { id: String(fd.get("id")), organizationId: s.org.id }, include: { employee: true } });
    if (!c || c.status === "PAID" || c.status === "REJECTED") throw new UserError("This claim is closed.");
    if (c.employee.userId === s.user.id) throw new UserError("You can't approve your own claim.");
    const d = String(fd.get("decision"));
    const current = await currentPayrollMonth(s.org.id);
    let data: { status: "APPROVED" | "BILL_MISSING" | "REJECTED"; payMonth?: string | null };
    if (d === "approve" || d === "next") {
      if (!c.bill) throw new UserError("There's no bill. Mark it “bill missing” instead.");
      data = { status: "APPROVED", payMonth: d === "next" ? addMonths(current, 1) : current };
    } else if (d === "missing") data = { status: "BILL_MISSING", payMonth: null };
    else data = { status: "REJECTED", payMonth: null };
    const run = data.payMonth ? await db.payrollRun.findUnique({ where: { organizationId_month: { organizationId: s.org.id, month: data.payMonth } } }) : null;
    if (run && run.status !== "DRAFT") data.payMonth = addMonths(data.payMonth!, 1);
    await db.reimbursement.update({ where: { id: c.id }, data: { ...data, decidedById: s.user.id, decidedAt: new Date() } });
    await audit(s, `claim.${d}`, "employee", c.employeeId, { amount: Number(c.amount) });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now() };
  });
}

export async function saveDeclaration(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(ALL, async (s) => {
    const e = await whichEmployee(s, fd);
    const fy = String(fd.get("fy") ?? fyOf(monthKey(new Date())));
    if (!/^\d{4}-\d{2}$/.test(fy)) throw new UserError("Choose the financial year.");
    const regime = fd.get("regime") === "OLD" ? "OLD" : "NEW";
    const amt = (k: string, max: number) => {
      const v = Number(String(fd.get(k) ?? "").replace(/[,₹\s]/g, "") || "0");
      if (!Number.isFinite(v) || v < 0) throw new UserError("Amounts must be numbers.");
      return Math.min(v, max);
    };
    const data = regime === "OLD"
      ? { sec80c: amt("sec80c", 150_000), sec80d: amt("sec80d", 100_000), homeLoanInterest: amt("homeLoanInterest", 200_000), otherDeductions: amt("otherDeductions", 1_000_000), rentPaidAnnual: amt("rentPaidAnnual", 10_000_000) }
      : { sec80c: 0, sec80d: 0, homeLoanInterest: 0, otherDeductions: 0, rentPaidAnnual: 0 };
    const proof = await readFile(fd, "proof");
    const needsProof = regime === "OLD" && Object.values(data).some((v) => v > 0);
    const proofStatus = !needsProof ? "NOT_REQUIRED" : proof ? "SUBMITTED" : "DUE";
    await db.taxDeclaration.upsert({
      where: { employeeId_fy: { employeeId: e.id, fy } },
      create: { employeeId: e.id, fy, regime, ...data, proofStatus, proof: proof?.data, proofName: proof?.name, proofType: proof?.type },
      update: { regime, ...data, ...(proof ? { proof: proof.data, proofName: proof.name, proofType: proof.type, proofStatus } : needsProof ? {} : { proofStatus }) },
    });
    await db.employee.update({ where: { id: e.id }, data: { taxRegime: regime } });
    await audit(s, "declaration.save", "employee", e.id, { fy, regime });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Declaration saved. TDS is recalculated from the next payroll." };
  });
}

export async function setProofStatus(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(HR_ROLES, async (s) => {
    const d = await db.taxDeclaration.findFirst({ where: { id: String(fd.get("id")), employee: { organizationId: s.org.id } } });
    if (!d) throw new UserError("Declaration not found.");
    const status = fd.get("status") === "VERIFIED" ? "VERIFIED" : "DUE";
    if (status === "VERIFIED" && !d.proof) throw new UserError("No proof uploaded yet.");
    await db.taxDeclaration.update({ where: { id: d.id }, data: { proofStatus: status } });
    await audit(s, "declaration.proof", "employee", d.employeeId, { status });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now() };
  });
}

