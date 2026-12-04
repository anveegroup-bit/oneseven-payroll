# oneSEVEN Payroll

Payroll software for Indian businesses: salaries, PF, PT and TDS worked out, paid and tracked every month. A standalone oneSEVEN app with its own login, team and database.

## What it does

The screens follow the oneSEVEN Payroll video on the website.

- **Company setup:** PAN, TAN, GSTIN, PF establishment code, ESI code, professional-tax state, pay day (last working day by default), maker-checker on/off, and the payroll account: funds added by NEFT are recorded with their UTR and the balance is shown everywhere.
- **People:** add an employee with department, location and annual CTC, and the monthly structure is worked out as you type (Basic 50%, HRA 40% of Basic, special allowance). PAN, UAN, bank, tax regime, HRA rent, and an invitation to the employee app by email and WhatsApp. Salary revisions and bank changes go through approvals; exits pay only the days worked.
- **Attendance & leave:** present, paid leave, holidays and loss of pay per month, entered by HR or imported from a biometric/spreadsheet CSV. Leave and regularisation requests from employees are approved here and update the month. Loss of pay is applied in payroll automatically.
- **Reimbursements & tax declarations:** claims with bills (approve now, next cycle, bill missing, reject); old/new regime declarations (80C, 80D, HRA rent, home loan, other) with proofs to verify. TDS is recalculated every month from them.
- **Approvals (maker-checker):** Edited by HR → Reviewed by Finance → Approved by Director → Applied to payroll, with names and times, for salary revisions and bank account changes. Editing and finalizing payroll are also split: whoever prepares a payroll can't finalize it.
- **Run payroll:** Gross, Addition, Reimb., TDS and Net pay per employee and in total, bonuses and one-time additions, a plain-words summary ("Bonus of ₹10,000 added for Sneha Patil · PF ₹1,800 and PT ₹200 deducted for each employee"), and a **variance check** against last month that explains the difference (bonuses, joiners, exits, revisions, loss of pay).
- **Finalize & pay:** net salaries, PF (employee + employer), EPFO admin/EDLI charges, ESI, professional tax, TDS and the total required, checked against the account balance. Finalizing locks the month, books the money, recovers loan EMIs, marks claims paid, creates the statutory payments, and lists the transfers. Download the bank bulk-upload file (CSV), then mark the batch credited with the bank reference; payslips are emailed when credited.
- **One-time payments, advances & loans:** pay a bonus now (with the bank UTR), salary advances requested in the app, and 0% employee loans with EMIs recovered from salary automatically.
- **Compliance:** PF ECR & challan (due 15th), professional tax (Maharashtra: month end; Karnataka: 20th), TDS challan 281 (7th; 30 April for March), Form 24Q each quarter, ESI when registered. Download the EPFO ECR file, the TDS working and the Form 24Q deductee sheet, and record the TRRN / CIN / acknowledgement once paid or filed.
- **Reports:** salary register, master CTC, HR register, variance (with a payroll-cost chart), tax deductions and audit report, as Excel-ready CSV.
- **My Pay (employee app):** sign in by mobile OTP; payslip message with the PDF payslip, past months, Form 16 Part B salary & tax statement, salary advance request (up to half a month's gross, max ₹25,000), declarations and proofs, claims with bill photos, leave and regularisation. Employees see only their own records. HR can preview what an employee sees.

Roles: Owner/Admin = director (approves, finalizes, pays), Manager = finance (reviews, records funds and challans), Agent = HR (people, attendance, claims, changes), Viewer = auditor/CA (read only), Employee = My Pay only.

### Payroll rules (FY 2026-27)

In `src/lib/payroll.ts`, unit-tested: PF 12% on Basic capped at ₹15,000 wages (EPS 8.33% max ₹1,250); EPFO admin 0.5% (min ₹500) + EDLI 0.5%; ESI 0.75%/3.25% up to ₹21,000 gross; Maharashtra and Karnataka PT slabs (₹300 in February); new regime slabs with ₹75,000 standard deduction and the 87A rebate up to ₹12 lakh (with marginal relief); old regime with ₹50,000 standard deduction, HRA, 80C (incl. employee PF), 80D and home-loan interest; surcharge above ₹50 lakh; 4% cess. TDS = tax still owed for the year ÷ months left. Review these each budget.

## Run it locally

Requires Node 22 and PostgreSQL 16.

```bash
cp .env.example .env          # set DATABASE_URL
npm install
npm run db:migrate
npm run db:seed               # optional demo data
npm run dev                   # http://localhost:3000
```

Demo company *Apex Interiors Pvt Ltd* (password `demo12345` for all): `demo@oneseven.local` (director/owner), `priya@oneseven.local` (finance), `rahul@oneseven.local` (HR), `rohit@oneseven.local` (employee, My Pay). Mobile sign-in: 98220 12345 … 12348, with the OTP shown on screen in demo mode. November 2026 is ready to finalize, with Rohit's salary revision waiting for the director.

## Settings (`.env`)

| Variable | What it does |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `APP_URL` | Public address used in emails (invites, payslips) |
| `SMTP_URL`, `MAIL_FROM` | Email delivery. If `SMTP_URL` is empty, emails are stored in the `OutboundEmail` table instead of being sent |
| `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | SMS for OTPs: we POST `{"to","text"}` to this URL. Without it, OTPs go to the account's email |
| `DEMO_MODE` | `1` on the demo site only: bank transfers, PAN/bank verification and statutory payments are simulated (marked "simulated"/"demo"). Never for a real business |

## Tests

```bash
npm run test:unit                 # salary structure, PF, ESI, PT, income tax, TDS, due dates, ECR/CSV files
node tests/e2e-payroll.js         # the video journeys; app with DEMO_MODE=1, demo data freshly seeded
node tests/e2e-features.js        # invites, password reset, email codes
```

## Deploy

`render.yaml` (Render Blueprint) or Vercel with a Neon database — `scripts/vercel-build.sh` migrates and seeds during the build. `/api/health` reports status. See `docs/DEPLOY.md`.

## Needs partners (not included yet)

Without these the app already runs a real payroll: it calculates everything, produces the bank upload file and the EPFO ECR / TDS working, and records the references once you pay. Simulated only in demo mode until connected:

- **Payouts:** paying salaries straight from the app needs a bank's corporate API or a payouts provider (e.g. RazorpayX, Cashfree Payouts).
- **Verification:** PAN and bank-account (penny-drop) checks need a KYC provider; until then HR confirms them.
- **Auto-filing:** paying PF/PT/TDS and filing 24Q from the app needs the bank/portal integrations or a filing partner.
- **WhatsApp:** payslip messages and "PAYSLIP OCT" replies need a WhatsApp Business API provider; today the app opens WhatsApp with the message ready and emails payslips.
- **Biometric sync:** attendance is imported by CSV; a live sync needs the device vendor's API.
