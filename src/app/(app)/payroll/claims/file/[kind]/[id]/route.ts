import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

/** Serves an uploaded bill or tax proof to HR, or to the employee it belongs to. */
export async function GET(_: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Sign in first", { status: 401 });
  const { kind, id } = await params;
  const row = kind === "bill"
    ? await db.reimbursement.findFirst({ where: { id, organizationId: s.org.id }, select: { bill: true, billName: true, billType: true, employee: { select: { userId: true } } } }).then((r) => r && { data: r.bill, name: r.billName, type: r.billType, owner: r.employee.userId })
    : await db.taxDeclaration.findFirst({ where: { id, employee: { organizationId: s.org.id } }, select: { proof: true, proofName: true, proofType: true, employee: { select: { userId: true } } } }).then((r) => r && { data: r.proof, name: r.proofName, type: r.proofType, owner: r.employee.userId });
  if (!row?.data || (s.role === "EMPLOYEE" && row.owner !== s.user.id)) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: {
      "content-type": row.type ?? "application/octet-stream",
      "content-disposition": `inline; filename="${(row.name ?? "file").replace(/[^\w.\- ]/g, "_")}"`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "cache-control": "private, no-store",
    },
  });
}
