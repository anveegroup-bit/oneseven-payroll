import Link from "next/link";
import { canEdit, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { inr, num } from "@/lib/format";
import { structure } from "@/lib/payroll";
import { Avatar } from "@/components/bits";
import { Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "People" };

export default async function People({ searchParams }: { searchParams: Promise<{ q?: string; all?: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const { q, all } = await searchParams;
  const people = await db.employee.findMany({
    where: { organizationId: s.org.id, ...(all ? {} : { status: "ACTIVE" }), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, { department: { contains: q, mode: "insensitive" } }] } : {}) },
    orderBy: { code: "asc" },
  });
  return (
    <>
      <PageHeader eyebrow="Payroll" title="People" subtitle={`${people.length} ${all ? "employees" : "active employees"}`}
        actions={canEdit(s.role) && <Link href="/payroll/people/new" className="btn-primary">Add employee</Link>} />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <label htmlFor="q" className="sr-only">Search people</label>
        <input id="q" name="q" defaultValue={q} placeholder="Search name, code or department" className="input max-w-[340px]" />
        <label className="flex items-center gap-2 px-2 text-[15px] text-muted"><input type="checkbox" name="all" value="1" defaultChecked={!!all} className="h-4 w-4" />Include exits</label>
        <button className="btn-secondary">Search</button>
      </form>
      {people.length ? (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead className="border-b border-line bg-soft"><tr><th className="th">Employee</th><th className="th">Department · Location</th><th className="th num">Monthly gross</th><th className="th num">Annual CTC</th><th className="th">PAN · Bank</th><th className="th">Regime</th><th className="th">App</th></tr></thead>
            <tbody className="divide-y divide-line">
              {people.map((e) => (
                <tr key={e.id} className="hover:bg-soft/60">
                  <td className="td"><Link href={`/payroll/people/${e.id}`} className="flex items-center gap-3 text-ink hover:text-focus"><Avatar name={e.name} /><span><span className="block">{e.name}</span><span className="text-sm text-muted-2">{e.code}{e.designation ? ` · ${e.designation}` : ""}</span></span></Link></td>
                  <td className="td">{e.department} · {e.location}</td>
                  <td className="td num">{num(structure(Number(e.annualCtc)).gross)}</td>
                  <td className="td num">{inr(e.annualCtc)}</td>
                  <td className="td">{e.status === "EXITED" ? <span className="chip-muted">Exited</span> : e.panVerified && e.bankVerified ? <span className="chip-ok">Verified</span> : <span className="chip-wait">To verify</span>}</td>
                  <td className="td">{e.taxRegime === "NEW" ? "New" : "Old"}</td>
                  <td className="td">{e.userId ? <span className="chip-ok">Joined</span> : e.invitedAt ? <span className="chip-muted">Invited</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty title="No employees yet"><Link href="/payroll/people/new" className="link">Add your first employee</Link></Empty>}
    </>
  );
}
