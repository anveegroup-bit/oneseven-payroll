import { requireSession, canAdmin } from "@/lib/auth";
import { Sidebar } from "@/components/sidebar";
import { BottomNav } from "@/components/bottom-nav";
import { demoMode } from "@/lib/mobile";
import { logout } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession({ app: "payroll" });
  const employee = s.role === "EMPLOYEE";
  const groups = employee
    ? [{ title: "Payroll", icon: "/icons/payroll.svg", items: [{ href: "/payroll/me", label: "My Pay" }, { href: "/settings/profile", label: "Your profile" }] }]
    : [
        {
          title: "Payroll",
          icon: "/icons/payroll.svg",
          items: [
            { href: "/payroll", label: "Overview" },
            { href: "/payroll/setup", label: "Company setup" },
            { href: "/payroll/people", label: "People" },
            { href: "/payroll/attendance", label: "Attendance" },
            { href: "/payroll/claims", label: "Reimbursements & tax" },
            { href: "/payroll/approvals", label: "Approvals" },
            { href: "/payroll/run", label: "Run payroll" },
            { href: "/payroll/advances", label: "Advances & loans" },
            { href: "/payroll/compliance", label: "Compliance" },
            { href: "/payroll/reports", label: "Reports" },
            { href: "/payroll/me", label: "My Pay" },
          ],
        },
        {
          title: "Settings",
          items: [
            { href: "/settings/profile", label: "Your profile" },
            { href: "/settings/team", label: "Team" },
            ...(canAdmin(s.role) ? [{ href: "/settings/activity", label: "Activity log" }] : []),
          ],
        },
      ];
  return (
    <div className="min-h-full lg:flex">
      <Sidebar groups={groups} orgName={s.org.name} userName={s.user.name} role={employee ? "Employee" : s.role} logoutAction={logout} />
      <main className="min-w-0 flex-1 px-4 pt-7 pb-24 sm:px-8 lg:px-10 lg:py-10">
        {demoMode() && <p className="no-print mx-auto mb-5 max-w-[1200px] rounded-[10px] border border-amber-300/30 bg-amber-400/10 px-4 py-2 text-sm text-amber-200">Demo site: bank transfers, statutory payments and WhatsApp messages are simulated. No money moves.</p>}
        <div className="mx-auto max-w-[1200px]">{children}</div>
      </main>
      {!employee && <BottomNav />}
    </div>
  );
}
