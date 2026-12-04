import { requireSession } from "@/lib/auth";
import { HR_ROLES } from "@/lib/act";
import { db } from "@/lib/db";
import { DEPARTMENTS } from "@/lib/labels";
import { EmployeeForm } from "@/components/employee-form";
import { PageHeader } from "@/components/ui";
import { createEmployee } from "../actions";

export const metadata = { title: "Add employee" };

export default async function NewEmployee() {
  const s = await requireSession({ app: "payroll", roles: HR_ROLES });
  const used = await db.employee.findMany({ where: { organizationId: s.org.id }, select: { department: true }, distinct: ["department"] });
  const depts = [...new Set([...used.map((u) => u.department), ...DEPARTMENTS])];
  return (
    <div className="max-w-[760px]">
      <PageHeader crumbs={[{ href: "/payroll/people", label: "People" }]} title="Add employee" subtitle="Salary structure, PF and tax are set up from the CTC." />
      <div className="card p-[22px]"><EmployeeForm action={createEmployee} departments={depts} mode="add" /></div>
    </div>
  );
}
