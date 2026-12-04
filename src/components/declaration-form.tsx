"use client";

import { useState } from "react";
import { InfoForm } from "./info-form";
import type { ActionState } from "./action-form";

type D = { regime: string; sec80c: number; sec80d: number; homeLoanInterest: number; otherDeductions: number; rentPaidAnnual: number } | null;

/** Old/new regime choice; deduction fields only appear for the old regime. */
export function DeclarationForm({ action, fy, d, employees }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; fy: string; d: D; employees?: { id: string; name: string }[] }) {
  const [regime, setRegime] = useState(d?.regime ?? "NEW");
  const f = (name: keyof NonNullable<D>, label: string, hint?: string) => (
    <div><label className="label" htmlFor={name}>{label}</label><input id={name} name={name} inputMode="numeric" className="input" defaultValue={(d?.[name] as number) || ""} />{hint && <p className="mt-1 text-xs text-muted-2">{hint}</p>}</div>
  );
  return (
    <InfoForm action={action} reset={false} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="fy" value={fy} />
      {employees && (
        <div className="sm:col-span-2"><label className="label" htmlFor="employeeId">Employee</label>
          <select id="employeeId" name="employeeId" className="input" required>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></div>
      )}
      <fieldset className="sm:col-span-2">
        <legend className="label">Tax regime for FY {fy}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="choice"><input type="radio" name="regime" value="NEW" checked={regime === "NEW"} onChange={() => setRegime("NEW")} className="accent-[#167f97]" /><span><span className="block text-ink">New regime</span><span className="text-sm text-muted-2">Lower rates, ₹75,000 standard deduction, no proofs</span></span></label>
          <label className="choice"><input type="radio" name="regime" value="OLD" checked={regime === "OLD"} onChange={() => setRegime("OLD")} className="accent-[#167f97]" /><span><span className="block text-ink">Old regime</span><span className="text-sm text-muted-2">80C, 80D, HRA and home-loan deductions</span></span></label>
        </div>
      </fieldset>
      {regime === "OLD" && (
        <>
          {f("sec80c", "80C investments (₹/year)", "PPF, ELSS, LIC, tuition fees… Your PF is added automatically. Max ₹1,50,000.")}
          {f("rentPaidAnnual", "Rent paid (₹/year)", "For HRA exemption. Landlord PAN needed above ₹1,00,000.")}
          {f("sec80d", "80D health insurance (₹/year)")}
          {f("homeLoanInterest", "Home-loan interest (₹/year)", "Section 24(b), max ₹2,00,000.")}
          {f("otherDeductions", "Other deductions (₹/year)", "80E, 80G, 80CCD(1B)…")}
          <div><label className="label" htmlFor="proof">Proofs (PDF or photo, optional now)</label><input id="proof" name="proof" type="file" accept=".pdf,image/*" className="text-[15px]" /></div>
        </>
      )}
      <div className="sm:col-span-2"><button className="btn-primary">Save declaration</button></div>
    </InfoForm>
  );
}
