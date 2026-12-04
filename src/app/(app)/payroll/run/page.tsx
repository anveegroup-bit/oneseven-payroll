import { redirect } from "next/navigation";
import { requireSession, STAFF } from "@/lib/auth";
import { currentPayrollMonth } from "@/lib/payroll-db";

export default async function RunIndex() {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  redirect(`/payroll/run/${await currentPayrollMonth(s.org.id)}`);
}
