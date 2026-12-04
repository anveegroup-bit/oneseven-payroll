"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, DIRECTOR, FINANCE, UserError, type ActionState } from "@/lib/act";
import { ACCOUNT, clean, ESI_CODE, GSTIN, IFSC, PAN, PF_CODE, TAN } from "@/lib/ids";

const opt = (re: RegExp, msg: string) => z.string().transform((v) => v || null).refine((v) => v === null || re.test(v), msg);

const schema = z.object({
  legalName: z.string().trim().min(2, "Enter the company's legal name."),
  pan: opt(PAN, "PAN should look like AAPCA4821K."),
  tan: opt(TAN, "TAN should look like PNEA12345B."),
  gstin: opt(GSTIN, "GSTIN should be 15 characters, like 27AAPCA4821K1Z2."),
  pfCode: opt(PF_CODE, "PF establishment code should be 5 letters and 10 digits, like PUPUN1234567000."),
  esiCode: opt(ESI_CODE, "ESI code should be 17 digits. Leave it empty if ESI doesn't apply."),
  ptState: z.enum(["MH", "KA", "NONE"]),
  payDay: z.coerce.number().int().min(0).max(28),
  bankName: z.string().trim().max(80).transform((v) => v || null),
  bankAccount: opt(ACCOUNT, "Enter the payroll bank account number (digits only)."),
  bankIfsc: opt(IFSC, "IFSC should look like HDFC0000123."),
  makerChecker: z.boolean(),
});

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(DIRECTOR, async (s) => {
    const p = schema.safeParse({
      legalName: fd.get("legalName"), pan: clean(fd.get("pan")), tan: clean(fd.get("tan")), gstin: clean(fd.get("gstin")),
      pfCode: clean(fd.get("pfCode")), esiCode: clean(fd.get("esiCode")), ptState: fd.get("ptState"), payDay: fd.get("payDay"),
      bankName: String(fd.get("bankName") ?? ""), bankAccount: clean(fd.get("bankAccount")), bankIfsc: clean(fd.get("bankIfsc")),
      makerChecker: fd.get("makerChecker") === "on",
    });
    if (!p.success) throw new UserError(p.error.issues[0].message);
    await db.payrollSettings.upsert({ where: { organizationId: s.org.id }, create: { organizationId: s.org.id, ...p.data }, update: p.data });
    await audit(s, "settings.update", "settings", s.org.id);
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Company setup saved." };
  });
}

export async function addFunds(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(FINANCE, async (s) => {
    const amount = Number(String(fd.get("amount") ?? "").replace(/[,₹\s]/g, ""));
    const reference = String(fd.get("reference") ?? "").trim();
    if (!Number.isFinite(amount) || amount < 1 || amount > 100_000_000) throw new UserError("Enter the amount you transferred.");
    if (reference.length < 6) throw new UserError("Enter the NEFT / RTGS / IMPS reference (UTR) from your bank.");
    if (await db.fundingEntry.findFirst({ where: { organizationId: s.org.id, reference } })) throw new UserError("This reference has already been recorded.");
    await db.fundingEntry.create({ data: { organizationId: s.org.id, amount, kind: "ADD", reference, note: "Funds added", createdById: s.user.id } });
    await audit(s, "funds.add", "funding", undefined, { amount, reference });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: `₹${amount.toLocaleString("en-IN")} recorded.` };
  });
}
