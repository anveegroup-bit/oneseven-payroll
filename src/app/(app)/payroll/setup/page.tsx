import { canAdmin, canManage, requireSession, STAFF } from "@/lib/auth";
import { db } from "@/lib/db";
import { dateTime, inr } from "@/lib/format";
import { fundingBalance, settingsFor } from "@/lib/payroll-db";
import { fyOf, monthKey, PT_STATES } from "@/lib/payroll";
import { maskAccount } from "@/lib/mobile";
import { InfoForm } from "@/components/info-form";
import { KV } from "@/components/bits";
import { PageHeader } from "@/components/ui";
import { addFunds, saveSettings } from "./actions";

export const metadata = { title: "Company setup" };

export default async function Setup() {
  const s = await requireSession({ app: "payroll", roles: STAFF });
  const [st, balance, ledger] = await Promise.all([
    settingsFor(s.org.id),
    fundingBalance(s.org.id),
    db.fundingEntry.findMany({ where: { organizationId: s.org.id }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const admin = canAdmin(s.role);
  const fy = fyOf(monthKey(new Date()));
  return (
    <>
      <PageHeader eyebrow="Payroll" title="Company setup" subtitle="Registrations, pay day and the account salaries are paid from."
        actions={st?.kycVerified ? <span className="chip-ok">KYC verified</span> : <span className="chip-wait">KYC pending</span>} />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <section className="card p-[22px]" aria-labelledby="co-h">
          <h2 id="co-h" className="text-xl">{st?.legalName ?? s.org.name}</h2>
          <dl className="mt-3">
            <KV k="Company PAN" v={st?.pan ?? "—"} />
            <KV k="TAN" v={st?.tan ?? "—"} />
            <KV k="GSTIN" v={st?.gstin ?? "—"} />
            <KV k="PF establishment code" v={st?.pfCode ?? "—"} />
            <KV k="ESI code" v={st?.esiCode ?? "Not applicable"} />
            <KV k="Professional tax" v={st ? (st.ptState === "MH" ? "Maharashtra · ₹200/month" : st.ptState === "KA" ? "Karnataka · ₹200/month" : "Not applicable") : "—"} />
            <KV k="Pay day" v={st ? (st.payDay ? `${st.payDay} of every month` : "Last working day") : "—"} />
            <KV k="Approvals" v={st?.makerChecker === false ? "One person can prepare and approve" : "Maker-checker: a different person approves"} />
            <KV k="Financial year" v={`${fy} · old & new tax regime`} />
          </dl>
          {!st?.kycVerified && <p className="mt-3 text-sm text-muted-2">oneSEVEN verifies your company PAN and payroll bank account before the first payout.</p>}

          {admin && (
            <details className="mt-5 rounded-[12px] border border-line p-4" open={!st}>
              <summary className="cursor-pointer text-ink">Edit company details</summary>
              <InfoForm action={saveSettings} reset={false} className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2"><label className="label" htmlFor="legalName">Legal name</label><input id="legalName" name="legalName" className="input" required defaultValue={st?.legalName ?? s.org.name} /></div>
                <div><label className="label" htmlFor="pan">Company PAN</label><input id="pan" name="pan" className="input uppercase" defaultValue={st?.pan ?? ""} /></div>
                <div><label className="label" htmlFor="tan">TAN</label><input id="tan" name="tan" className="input uppercase" defaultValue={st?.tan ?? ""} /></div>
                <div><label className="label" htmlFor="gstin">GSTIN</label><input id="gstin" name="gstin" className="input uppercase" defaultValue={st?.gstin ?? ""} /></div>
                <div><label className="label" htmlFor="pfCode">PF establishment code</label><input id="pfCode" name="pfCode" className="input uppercase" defaultValue={st?.pfCode ?? ""} /></div>
                <div><label className="label" htmlFor="esiCode">ESI code (if registered)</label><input id="esiCode" name="esiCode" inputMode="numeric" className="input" defaultValue={st?.esiCode ?? ""} /></div>
                <div><label className="label" htmlFor="ptState">Professional tax state</label>
                  <select id="ptState" name="ptState" className="input" defaultValue={st?.ptState ?? "MH"}>
                    {Object.entries(PT_STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select></div>
                <div><label className="label" htmlFor="payDay">Pay day</label>
                  <select id="payDay" name="payDay" className="input" defaultValue={st?.payDay ?? 0}>
                    <option value={0}>Last working day</option>
                    {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} of the month</option>)}
                  </select></div>
                <div><label className="label" htmlFor="bankName">Payroll bank</label><input id="bankName" name="bankName" className="input" defaultValue={st?.bankName ?? ""} /></div>
                <div><label className="label" htmlFor="bankAccount">Account number</label><input id="bankAccount" name="bankAccount" inputMode="numeric" className="input" defaultValue={st?.bankAccount ?? ""} /></div>
                <div><label className="label" htmlFor="bankIfsc">IFSC</label><input id="bankIfsc" name="bankIfsc" className="input uppercase" defaultValue={st?.bankIfsc ?? ""} /></div>
                <label className="flex items-center gap-2 text-[15px] sm:col-span-2"><input type="checkbox" name="makerChecker" defaultChecked={st?.makerChecker ?? true} className="h-5 w-5 accent-[#167f97]" />Maker-checker: the person who prepares a change can&apos;t approve it</label>
                <div className="sm:col-span-2"><button className="btn-primary">Save</button></div>
              </InfoForm>
            </details>
          )}
        </section>

        <section id="funds" className="card h-fit p-[22px]" aria-labelledby="bal-h">
          <h2 id="bal-h" className="text-[15px] text-muted">Payroll account balance</h2>
          <p className="mt-1 text-[34px] font-light text-ink">{inr(balance)}</p>
          <p className="text-sm text-muted-2">{st?.bankName ? `${st.bankName} ${maskAccount(st.bankAccount)} · ` : ""}funds added by NEFT</p>
          {canManage(s.role) && (
            <InfoForm action={addFunds} className="mt-4 space-y-3">
              <div><label className="label" htmlFor="amount">Amount transferred (₹)</label><input id="amount" name="amount" inputMode="decimal" className="input" required /></div>
              <div><label className="label" htmlFor="reference">Bank reference (UTR)</label><input id="reference" name="reference" className="input" required /></div>
              <button className="btn-primary w-full">Record funds added</button>
            </InfoForm>
          )}
          <h3 className="mt-6 text-sm tracking-[1.2px] text-muted uppercase">Recent</h3>
          <ul className="mt-1 divide-y divide-line">
            {ledger.map((l) => (
              <li key={l.id} className="flex justify-between gap-3 py-2 text-[14.5px]">
                <span className="min-w-0"><span className="block truncate text-ink-2">{l.note ?? l.kind}</span><span className="text-xs text-muted-2">{dateTime(l.createdAt)}{l.reference ? ` · ${l.reference}` : ""}</span></span>
                <span className={Number(l.amount) >= 0 ? "text-ok" : "text-ink-2"}>{Number(l.amount) >= 0 ? "+" : "−"}{inr(Math.abs(Number(l.amount)))}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
