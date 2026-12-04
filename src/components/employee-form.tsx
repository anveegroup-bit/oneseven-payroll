"use client";

import { useState } from "react";
import { structure } from "@/lib/payroll";
import { useFormAction, type ActionState } from "./action-form";
import { FormError } from "./ui";

type Emp = {
  id?: string; name?: string; email?: string | null; phone?: string | null; gender?: string | null; designation?: string | null; department?: string; location?: string;
  pan?: string | null; uan?: string | null; bankName?: string | null; bankAccount?: string | null; bankIfsc?: string | null; taxRegime?: string; rentPaidMonthly?: number; metroCity?: boolean;
};

const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Add / edit employee. On "add", shows the monthly salary structure worked out from the CTC as you type. */
export function EmployeeForm({ action, departments, e, mode }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; departments: string[]; e?: Emp; mode: "add" | "edit" }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [ctc, setCtc] = useState("");
  const ctcN = Number(ctc.replace(/[,₹\s]/g, ""));
  const s = ctcN >= 12 ? structure(ctcN) : null;
  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" aria-busy={pending}>
      <div className="sm:col-span-2"><FormError message={state?.error} />{state?.info && <p role="status" className="rounded-[10px] border border-ok/30 bg-ok/10 px-3.5 py-2.5 text-[15px] text-ok">{state.info}</p>}</div>
      {e?.id && <input type="hidden" name="id" value={e.id} />}
      <fieldset disabled={pending} className="contents">
        <div className="sm:col-span-2"><label className="label" htmlFor="name">Full name</label><input id="name" name="name" className="input" required defaultValue={e?.name} autoComplete="off" /></div>
        <div><label className="label" htmlFor="phone">Mobile (WhatsApp)</label><input id="phone" name="phone" type="tel" inputMode="tel" className="input" defaultValue={e?.phone ?? ""} placeholder="98200 31457" /></div>
        <div><label className="label" htmlFor="email">Email</label><input id="email" name="email" type="email" className="input" defaultValue={e?.email ?? ""} /></div>
        <div><label className="label" htmlFor="department">Department</label>
          <input id="department" name="department" list="depts" className="input" required defaultValue={e?.department ?? ""} />
          <datalist id="depts">{departments.map((d) => <option key={d} value={d} />)}</datalist></div>
        <div><label className="label" htmlFor="location">Location</label><input id="location" name="location" className="input" required defaultValue={e?.location ?? "Pune"} /></div>
        <div><label className="label" htmlFor="designation">Designation</label><input id="designation" name="designation" className="input" defaultValue={e?.designation ?? ""} /></div>
        <div><label className="label" htmlFor="gender">Gender (for professional tax)</label>
          <select id="gender" name="gender" className="input" defaultValue={e?.gender ?? ""}><option value="">Prefer not to say</option><option value="F">Female</option><option value="M">Male</option><option value="X">Other</option></select></div>
        {mode === "add" && (
          <>
            <div><label className="label" htmlFor="joinedOn">Joining date</label><input id="joinedOn" name="joinedOn" type="date" className="input" required /></div>
            <div><label className="label" htmlFor="annualCtc">Annual CTC (₹)</label><input id="annualCtc" name="annualCtc" inputMode="numeric" className="input" required value={ctc} onChange={(ev) => setCtc(ev.target.value)} placeholder="6,00,000" /></div>
            <div className="rounded-[12px] border border-line bg-soft p-4 sm:col-span-2" aria-live="polite">
              <p className="text-sm text-muted">Auto monthly structure</p>
              {s ? (
                <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-[15px] sm:grid-cols-4">
                  <div><dt className="text-muted-2">Basic (50%)</dt><dd className="text-ink">{rs(s.basic)}</dd></div>
                  <div><dt className="text-muted-2">HRA (40% of basic)</dt><dd className="text-ink">{rs(s.hra)}</dd></div>
                  <div><dt className="text-muted-2">Special allowance</dt><dd className="text-ink">{rs(s.special)}</dd></div>
                  <div><dt className="text-muted-2">Gross</dt><dd className="text-focus">{rs(s.gross)}</dd></div>
                </dl>
              ) : <p className="mt-1 text-[15px] text-muted-2">Enter the CTC to see Basic, HRA and special allowance.</p>}
            </div>
          </>
        )}
        <div><label className="label" htmlFor="pan">PAN</label><input id="pan" name="pan" className="input uppercase" defaultValue={e?.pan ?? ""} /></div>
        <div><label className="label" htmlFor="uan">UAN (PF)</label><input id="uan" name="uan" inputMode="numeric" className="input" defaultValue={e?.uan ?? ""} /></div>
        {(mode === "add" || !e?.bankAccount) && (
          <>
            <div><label className="label" htmlFor="bankName">Bank</label><input id="bankName" name="bankName" className="input" defaultValue={e?.bankName ?? ""} /></div>
            <div><label className="label" htmlFor="bankAccount">Account number</label><input id="bankAccount" name="bankAccount" inputMode="numeric" className="input" defaultValue={e?.bankAccount ?? ""} /></div>
            <div><label className="label" htmlFor="bankIfsc">IFSC</label><input id="bankIfsc" name="bankIfsc" className="input uppercase" defaultValue={e?.bankIfsc ?? ""} /></div>
          </>
        )}
        <div><label className="label" htmlFor="taxRegime">Tax regime</label>
          <select id="taxRegime" name="taxRegime" className="input" defaultValue={e?.taxRegime ?? "NEW"}><option value="NEW">New regime (default)</option><option value="OLD">Old regime</option></select></div>
        <div><label className="label" htmlFor="rentPaidMonthly">Rent paid per month (for HRA, old regime)</label><input id="rentPaidMonthly" name="rentPaidMonthly" inputMode="numeric" className="input" defaultValue={e?.rentPaidMonthly || ""} /></div>
        <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="metroCity" defaultChecked={e?.metroCity} className="h-5 w-5 accent-[#167f97]" />Lives in a metro (Delhi, Mumbai, Kolkata, Chennai)</label>
        <label className="flex items-center gap-2 text-[15px] sm:col-span-2"><input type="checkbox" name="verified" className="h-5 w-5 accent-[#167f97]" />I&apos;ve verified the PAN and bank account (e.g. ₹1 test transfer)</label>
        {mode === "add" && <label className="flex items-center gap-2 text-[15px] sm:col-span-2"><input type="checkbox" name="invite" defaultChecked className="h-5 w-5 accent-[#167f97]" />Invite to the employee app (payslips, Form 16, advances)</label>}
        <div className="sm:col-span-2"><button className="btn-primary">{mode === "add" ? "Add employee" : "Save changes"}</button></div>
      </fieldset>
    </form>
  );
}
