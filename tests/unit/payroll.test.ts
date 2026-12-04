import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths, annualTax, computeLine, csv, dueDates, ecrText, esi, explainVariance, fyMonths, fyOf, fyQuarter, hraExemption,
  lastWorkingDay, monthlyTds, monthsLeftInFy, parsePayslipCommand, pf, pfCharges, professionalTax, prorate, structure, taxableIncome,
} from "../../src/lib/payroll";

test("months and financial years", () => {
  assert.equal(addMonths("2026-11", 2), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.equal(fyOf("2026-11"), "2026-27");
  assert.equal(fyOf("2027-03"), "2026-27");
  assert.equal(fyOf("2027-04"), "2027-28");
  assert.deepEqual(fyMonths("2026-27").slice(0, 2), ["2026-04", "2026-05"]);
  assert.equal(fyMonths("2026-27")[11], "2027-03");
  assert.equal(monthsLeftInFy("2026-04"), 12);
  assert.equal(monthsLeftInFy("2026-11"), 5);
  assert.equal(monthsLeftInFy("2027-03"), 1);
  assert.equal(fyQuarter("2026-11"), 3);
  assert.equal(fyQuarter("2027-02"), 4);
  assert.equal(lastWorkingDay("2026-11").getDate(), 30); // Mon 30 Nov 2026
  assert.equal(lastWorkingDay("2026-10").getDate(), 30); // Sat 31 Oct → Fri 30
});

test("salary structure from CTC, as in the video", () => {
  assert.deepEqual(structure(600_000), { gross: 50_000, basic: 25_000, hra: 10_000, special: 15_000 });
  const s = structure(1_250_000);
  assert.equal(s.gross, 104_167);
  assert.equal(s.basic + s.hra + s.special, s.gross);
});

test("loss of pay prorates every component", () => {
  const p = prorate(structure(600_000), 28, 30);
  assert.equal(p.basic, 23_333);
  assert.equal(p.gross, p.basic + p.hra + p.special);
  assert.deepEqual(prorate(structure(600_000), 30, 30), structure(600_000));
});

test("PF is capped at ₹15,000 wages", () => {
  assert.deepEqual(pf(25_000), { wages: 15_000, employee: 1_800, employer: 1_800, eps: 1_250, epf: 550 });
  assert.equal(pf(10_000).employee, 1_200);
  assert.deepEqual(pfCharges(60_000), { admin: 500, edli: 300 });
  assert.deepEqual(pfCharges(0), { admin: 0, edli: 0 });
});

test("ESI only up to ₹21,000 gross and when registered", () => {
  assert.deepEqual(esi(20_000, 20_000, true), { employee: 150, employer: 650 });
  assert.deepEqual(esi(25_000, 25_000, true), { employee: 0, employer: 0 });
  assert.deepEqual(esi(20_000, 20_000, false), { employee: 0, employer: 0 });
});

test("professional tax slabs", () => {
  assert.equal(professionalTax("MH", 50_000, "2026-11"), 200);
  assert.equal(professionalTax("MH", 50_000, "2027-02"), 300);
  assert.equal(professionalTax("MH", 9_000, "2026-11"), 175);
  assert.equal(professionalTax("MH", 7_000, "2026-11"), 0);
  assert.equal(professionalTax("MH", 20_000, "2026-11", "F"), 0);
  assert.equal(professionalTax("KA", 30_000, "2026-11"), 200);
  assert.equal(professionalTax("NONE", 90_000, "2026-11"), 0);
});

test("income tax: new regime", () => {
  assert.equal(annualTax(1_200_000, "NEW"), 0); // full 87A rebate
  assert.equal(annualTax(1_210_000, "NEW"), Math.round(10_000 * 1.04)); // marginal relief
  assert.equal(annualTax(1_600_000, "NEW"), Math.round(120_000 * 1.04));
  assert.equal(annualTax(2_500_000, "NEW"), Math.round((20_000 + 40_000 + 60_000 + 80_000 + 100_000 + 30_000) * 1.04));
});

test("income tax: old regime with deductions", () => {
  assert.equal(annualTax(500_000, "OLD"), 0);
  assert.equal(annualTax(1_000_000, "OLD"), Math.round(112_500 * 1.04));
  assert.equal(hraExemption({ hraAnnual: 250_000, rentAnnual: 240_000, basicAnnual: 625_000 }), 177_500);
  const t = taxableIncome({ regime: "OLD", annualGross: 1_250_000, basicAnnual: 625_000, hraAnnual: 250_000, rentAnnual: 240_000, pfEmployeeAnnual: 21_600, sec80c: 150_000, ptAnnual: 2_500 });
  assert.equal(t, 1_250_000 - 50_000 - 177_500 - 2_500 - 150_000);
  assert.equal(taxableIncome({ regime: "NEW", annualGross: 600_000, basicAnnual: 0, hraAnnual: 0 }), 525_000);
});

test("TDS spreads the remaining tax over the months left", () => {
  assert.equal(monthlyTds(60_000, 30_000, 5), 6_000);
  assert.equal(monthlyTds(10_000, 20_000, 3), 0);
});

test("payslip for Rohit (₹6L CTC, new regime): PF 1,800, PT 200, no TDS, net ₹48,000", () => {
  const r = computeLine({
    month: "2026-11", annualCtc: 600_000, lopDays: 0, addition: 0, reimb: 0, recovery: 0, regime: "NEW",
    ptState: "MH", esiApplicable: false, ytd: { gross: 350_000, tds: 0, pf: 12_600, pt: 1_400, basic: 175_000, hra: 70_000 },
  });
  assert.equal(r.gross, 50_000);
  assert.equal(r.pfEmployee, 1_800);
  assert.equal(r.pt, 200);
  assert.equal(r.tds, 0);
  assert.equal(r.net, 48_000);
});

test("a bonus raises TDS and net pay adds additions, reimbursements and recoveries", () => {
  const base = { month: "2026-11", annualCtc: 1_250_000, lopDays: 0, reimb: 0, recovery: 0, regime: "NEW" as const, ptState: "MH", esiApplicable: false, ytd: { gross: 7 * 104_167, tds: 0, pf: 7 * 1_800, pt: 7 * 200, basic: 7 * 52_084, hra: 7 * 20_834 } };
  const a = computeLine({ ...base, addition: 0 });
  const b = computeLine({ ...base, addition: 100_000 });
  assert.ok(b.tds > a.tds);
  const c = computeLine({ ...base, addition: 0, reimb: 2_400, recovery: 5_000 });
  assert.equal(c.net, a.net + 2_400 - 5_000);
});

test("due dates", () => {
  const d = dueDates("2026-11", "MH");
  assert.equal(d.pf.toDateString(), new Date(2026, 11, 15).toDateString());
  assert.equal(d.pt.toDateString(), new Date(2026, 10, 30).toDateString());
  assert.equal(d.tds.toDateString(), new Date(2026, 11, 7).toDateString());
  assert.equal(d.form24q.toDateString(), new Date(2027, 0, 31).toDateString());
  assert.equal(d.quarter, "2026-27 Q3");
  assert.equal(dueDates("2027-03", "MH").tds.toDateString(), new Date(2027, 3, 30).toDateString());
});

test("ECR and CSV files", () => {
  assert.equal(ecrText([{ uan: "1012 3456 7890", name: "Rohit Deshmukh", gross: 50_000, pfWages: 15_000, pfEmployee: 1_800, eps: 1_250, ncpDays: 0 }]),
    "101234567890#~#ROHIT DESHMUKH#~#50000#~#15000#~#15000#~#15000#~#1800#~#1250#~#550#~#0#~#0");
  assert.equal(csv([["a,b", "=SUM(A1)", -5]]), '"a,b",\'=SUM(A1),-5\r\n');
});

test("variance explains a bonus", () => {
  const l = (id: string, add = 0) => ({ employeeId: id, name: id, gross: 50_000, addition: add, net: 48_000, payableDays: 30, daysInMonth: 30, fullGross: 50_000 });
  const v = explainVariance([l("a"), l("b")], [l("a"), l("b", 10_000)]);
  assert.equal(v.diff, 10_000);
  assert.deepEqual(v.reasons, ["1 bonus"]);
  const w = explainVariance([l("a")], [l("a"), l("c")]);
  assert.deepEqual(w.reasons, ["1 new joiner"]);
});

test("WhatsApp payslip command", () => {
  const today = new Date(2026, 11, 4);
  assert.equal(parsePayslipCommand("PAYSLIP OCT", today), "2026-10");
  assert.equal(parsePayslipCommand("payslip december", today), "2025-12");
  assert.equal(parsePayslipCommand("payslip mar 2026", today), "2026-03");
  assert.equal(parsePayslipCommand("hello", today), null);
});

import { ACCOUNT, GSTIN, IFSC, PAN, PF_CODE, TAN, UAN, formatUan } from "../../src/lib/ids";
test("identifier formats from the video", () => {
  assert.ok(PAN.test("AAPCA4821K"));
  assert.ok(!PAN.test("AAPC4821K"));
  assert.ok(TAN.test("PNEA12345B"));
  assert.ok(GSTIN.test("27AAPCA4821K1Z2"));
  assert.ok(PF_CODE.test("PUPUN1234567000"));
  assert.ok(IFSC.test("HDFC0001234"));
  assert.ok(UAN.test("101234567890"));
  assert.ok(ACCOUNT.test("50100022102210"));
  assert.equal(formatUan("101234567890"), "1012 3456 7890");
});

import { parseCsv } from "../../src/lib/csv-parse";
test("CSV parser", () => {
  assert.deepEqual(parseCsv('﻿code,present\r\nEMP001,"20"\n\n"A ""B""",1.5'), [["code", "present"], ["EMP001", "20"], ['A "B"', "1.5"]]);
});

import { inWords } from "../../src/lib/format";
test("amount in words", () => {
  assert.equal(inWords(48_000), "Rupees Forty Eight Thousand Only");
  assert.equal(inWords(1_03_317), "Rupees One Lakh Three Thousand Three Hundred Seventeen Only");
  assert.equal(inWords(12_50_00_000), "Rupees Twelve Crore Fifty Lakh Only");
});
