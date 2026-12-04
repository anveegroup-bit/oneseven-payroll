import type { Reimbursement, TaxDeclaration } from "@prisma/client";
import { inr } from "@/lib/format";
import { monthLabel } from "@/lib/payroll";

export function ClaimChip({ c, current }: { c: Pick<Reimbursement, "status" | "payMonth">; current: string }) {
  if (c.status === "PAID") return <span className="chip-ok">Paid</span>;
  if (c.status === "APPROVED") return c.payMonth && c.payMonth > current ? <span className="chip-muted">Next cycle · {monthLabel(c.payMonth, true)}</span> : <span className="chip-ok">Approved</span>;
  if (c.status === "BILL_MISSING") return <span className="chip-wait">Bill missing</span>;
  if (c.status === "REJECTED") return <span className="chip-bad">Rejected</span>;
  return <span className="chip-wait">To check</span>;
}

/** "Old regime · 80C ₹1,50,000 · HRA" */
export function declSummary(d: TaxDeclaration) {
  if (d.regime === "NEW") return "New regime";
  const parts = ["Old regime"];
  if (Number(d.sec80c)) parts.push(`80C ${inr(d.sec80c)}`);
  if (Number(d.rentPaidAnnual)) parts.push("HRA");
  if (Number(d.sec80d)) parts.push("80D");
  if (Number(d.homeLoanInterest)) parts.push("home loan");
  if (Number(d.otherDeductions)) parts.push("other");
  return parts.join(" · ");
}

export function ProofChip({ d }: { d: Pick<TaxDeclaration, "proofStatus" | "regime"> }) {
  if (d.proofStatus === "VERIFIED") return <span className="chip-ok">Proofs ✓</span>;
  if (d.proofStatus === "SUBMITTED") return <span className="chip-wait">Proofs to check</span>;
  if (d.proofStatus === "DUE") return <span className="chip-wait">Proofs due</span>;
  return <span className="chip-ok">Done</span>;
}
