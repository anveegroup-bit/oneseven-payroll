import Link from "next/link";
import { canManage, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr } from "@/lib/format";
import { FILING_LABEL } from "@/lib/labels";
import { demoMode } from "@/lib/mobile";
import { dueDates, isMonth, monthKey, monthLabel, PT_STATES } from "@/lib/payroll";
import { n, settingsFor } from "@/lib/payroll-db";
import { InfoForm } from "@/components/info-form";
import { MonthNav, Notice } from "@/components/bits";
import { IconDownload } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { recordFiling } from "./actions";

export const metadata = { title: "Compliance" };

export default async function Compliance({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const q = await searchParams;
  const last = await db.payrollRun.findFirst({ where: { organizationId: s.org.id, status: { not: "DRAFT" } }, orderBy: { month: "desc" } });
  const month = isMonth(q.m) ? q.m : last?.month ?? monthKey(new Date());
  const st = await settingsFor(s.org.id);
  const quarter = dueDates(month, st?.ptState ?? "MH").quarter;
  const filings = await db.complianceFiling.findMany({ where: { organizationId: s.org.id, period: { in: [month, quarter] } } });
  const order = ["PF_ECR", "ESI", "PT", "TDS_CHALLAN", "FORM_24Q"];
  filings.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const edit = canManage(s.role);
  const demo = demoMode();
  const docs: Record<string, string | null> = {
    PF_ECR: `/payroll/compliance/file?kind=ecr&period=${month}`,
    TDS_CHALLAN: `/payroll/compliance/file?kind=tds&period=${month}`,
    FORM_24Q: `/payroll/compliance/file?kind=24q&period=${encodeURIComponent(quarter)}`,
  };
  const chip = (f: (typeof filings)[number]) => {
    if (f.status === "PAID") return <span className="chip-ok">{f.kind === "TDS_CHALLAN" ? "Deposited" : "Paid"}{f.reference ? ` · ${f.reference.split(" ").pop()?.slice(0, 6)}…` : ""}</span>;
    if (f.status === "FILED") return <span className="chip-ok">Filed</span>;
    if (f.status === "SCHEDULED") return <span className="chip-muted">Scheduled</span>;
    if (f.status === "NOT_APPLICABLE") return <span className="chip-muted">Nothing to pay</span>;
    return f.dueOn < new Date() ? <span className="chip-bad">Overdue</span> : <span className="chip-wait">Due</span>;
  };
  return (
    <>
      <PageHeader eyebrow="Payroll" title={`Compliance · ${monthLabel(month)}`}
        actions={<><MonthNav month={month} href={(m) => `/payroll/compliance?m=${m}`} max={monthKey(new Date())} />{demo ? <span className="chip-ok">Auto-filing on (demo)</span> : <span className="chip-muted">You pay; we prepare the files</span>}</>} />
      {!filings.length && <Notice kind="info">Nothing for {monthLabel(month)} yet. PF, PT and TDS appear here when the payroll is finalized. <Link className="link" href={`/payroll/run/${month}`}>Run payroll</Link></Notice>}
      {filings.length > 0 && (
        <section className="card p-[22px]" aria-label="Statutory payments">
          <ul className="divide-y divide-line">
            {filings.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 py-3.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-ink">{FILING_LABEL[f.kind]}{f.kind === "PT" ? ` – ${PT_STATES[st?.ptState ?? "MH"]}` : f.kind === "FORM_24Q" ? ` (${f.period.split(" ")[1]})` : ""}</span>
                  <span className="text-sm text-muted-2">Due {date(f.dueOn)}{f.reference ? ` · ${f.reference}` : ""}{f.demo && f.reference ? " · simulated" : ""}</span>
                </span>
                {docs[f.kind] && <a href={docs[f.kind]!} className="link inline-flex items-center gap-1 text-sm"><IconDownload className="h-4 w-4" />{f.kind === "PF_ECR" ? "ECR file" : "Working"}</a>}
                <span className="w-28 text-right text-ink">{n(f.amount) ? inr(f.amount) : "—"}</span>
                {chip(f)}
                {edit && (f.status === "DUE" || (f.status === "SCHEDULED" && f.dueOn.getTime() - Date.now() < 45 * 864e5)) && (
                  <details className="w-full sm:w-auto">
                    <summary className="cursor-pointer text-sm text-link">Record {f.kind === "FORM_24Q" ? "filing" : "payment"}</summary>
                    <InfoForm action={recordFiling} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={f.id} />
                      <input name="reference" aria-label="TRRN / CIN / acknowledgement" placeholder={f.kind === "PF_ECR" ? "TRRN" : f.kind === "FORM_24Q" ? "Acknowledgement no." : "CIN / receipt no."} className="input min-h-9 w-48 py-1 text-sm" required />
                      <input name="doneOn" type="date" aria-label="Date" className="input min-h-9 w-40 py-1 text-sm" defaultValue={new Date().toISOString().slice(0, 10)} required />
                      <button className="btn-primary min-h-9 px-3 py-1 text-sm">Save</button>
                    </InfoForm>
                  </details>
                )}
              </li>
            ))}
            {!st?.esiCode && <li className="flex items-center justify-between py-3.5"><span className="text-ink">ESI</span><span className="chip-muted">Not applicable</span></li>}
          </ul>
        </section>
      )}
      <p className="mt-4 text-sm text-muted">Challans and returns are saved here for your CA and auditors. {demo ? "On the demo site, payments to EPFO, the state and the Income Tax department are simulated." : "Pay PF on the EPFO portal (upload the ECR file), PT on the state portal and TDS by challan 281, then record the reference here."}</p>
    </>
  );
}
