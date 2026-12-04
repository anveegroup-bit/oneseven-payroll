import type { ApprovalRequest } from "@prisma/client";
import { structure } from "@/lib/payroll";
import type { Step } from "@/components/steps";

export const KIND_LABEL = { SALARY_REVISION: "Salary revision", BANK_CHANGE: "Bank account change" } as const;

export function stepsFor(a: ApprovalRequest, names: Map<string, string>): Step[] {
  const nm = (id: string | null) => (id ? names.get(id) ?? "Former member" : null);
  const rejectedAt = a.status === "REJECTED" ? (a.reviewedById ? 2 : 1) : -1;
  return [
    { label: "Edited by HR", who: nm(a.createdById), at: a.createdAt, done: true },
    { label: "Reviewed by Finance", who: nm(a.reviewedById), at: a.reviewedAt, done: !!a.reviewedById, current: !a.reviewedById && a.status !== "APPROVED", bad: rejectedAt === 1 },
    { label: "Approved by Director", who: nm(a.approvedById), at: a.approvedAt, done: !!a.approvedById, current: !!a.reviewedById && !a.approvedById, bad: rejectedAt === 2 },
    { label: "Applied to payroll", who: a.appliedAt ? "Automatic" : null, at: a.appliedAt, done: !!a.appliedAt },
  ];
}

export function revisionFigures(a: ApprovalRequest) {
  const p = a.payload as { from: number; to: number; fromMonth: string };
  const pct = ((p.to - p.from) / p.from) * 100;
  return { ...p, pct, monthly: structure(p.to).gross - structure(p.from).gross };
}

export const statusChip = (a: ApprovalRequest) =>
  a.status === "APPROVED" ? { cls: "chip-ok", label: "Approved" } : a.status === "REJECTED" ? { cls: "chip-bad", label: "Sent back" } : { cls: "chip-wait", label: "In review" };
