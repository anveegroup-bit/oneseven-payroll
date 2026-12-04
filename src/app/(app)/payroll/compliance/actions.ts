"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/auth";
import { db } from "@/lib/db";
import { act, FINANCE, UserError, type ActionState } from "@/lib/act";

/** Record a challan payment (TRRN / CIN) or a return acknowledgement after doing it on the government portal. */
export async function recordFiling(_: ActionState, fd: FormData): Promise<ActionState> {
  return act(FINANCE, async (s) => {
    const f = await db.complianceFiling.findFirst({ where: { id: String(fd.get("id")), organizationId: s.org.id } });
    if (!f || !["DUE", "SCHEDULED"].includes(f.status)) throw new UserError("Already recorded.");
    const reference = String(fd.get("reference") ?? "").trim();
    if (reference.length < 5) throw new UserError("Enter the TRRN, CIN or acknowledgement number.");
    const doneOn = new Date(String(fd.get("doneOn") ?? ""));
    if (Number.isNaN(doneOn.getTime()) || doneOn > new Date()) throw new UserError("Enter the date it was paid or filed.");
    await db.complianceFiling.update({ where: { id: f.id }, data: { status: f.kind === "FORM_24Q" ? "FILED" : "PAID", reference: reference.slice(0, 60), doneOn, doneById: s.user.id, demo: false } });
    await audit(s, "filing.record", "filing", f.id, { kind: f.kind, period: f.period, reference });
    revalidatePath("/payroll", "layout");
    return { ok: Date.now(), info: "Recorded." };
  });
}
