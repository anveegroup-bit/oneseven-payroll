/* The journeys from the oneSEVEN Payroll video, end to end. Needs a freshly seeded database (npm run db:seed)
   and the app on BASE_URL with DEMO_MODE=1. Screenshots go to SHOTS (optional). */
const { chromium, devices } = require('playwright');
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
const B = process.env.BASE_URL || 'http://localhost:3000';
const SHOTS = process.env.SHOTS;
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const snap = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const main = (p) => p.locator('main');

async function signIn(browser, email, opts = {}) {
  const p = await (await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...opts })).newPage();
  p.on('pageerror', (e) => errors.push(`${email}: ${e.message}`));
  await p.goto(B + '/login'); await p.fill('#email', email); await p.fill('#password', 'demo12345');
  await p.click('form button:has-text("Sign in")'); await p.waitForURL(/\/payroll/);
  return p;
}
const errors = [];

(async () => {
  const browser = await chromium.launch();

  // ── HR adds an employee: monthly structure worked out from the CTC
  const hr = await signIn(browser, 'rahul@oneseven.local');
  await hr.goto(B + '/payroll/people/new');
  await hr.fill('#annualCtc', '600000');
  ok(await main(hr).getByText('₹25,000', { exact: true }).isVisible() && await main(hr).getByText('₹10,000', { exact: true }).isVisible() && await main(hr).getByText('₹15,000', { exact: true }).isVisible(), 'CTC ₹6,00,000 → Basic ₹25,000, HRA ₹10,000, special ₹15,000');
  await hr.fill('#annualCtc', '720000');
  await hr.fill('#name', 'Meera Iyer'); await hr.fill('#phone', '98200 31457'); await hr.fill('#email', 'meera@apexinteriors.example');
  await hr.fill('#department', 'Design'); await hr.fill('#joinedOn', new Date().toISOString().slice(0, 10));
  await hr.fill('#pan', 'abcpi1234f'); await hr.fill('#uan', '1013 2222 3333');
  await hr.fill('#bankName', 'HDFC Bank'); await hr.fill('#bankAccount', '50100099887766'); await hr.fill('#bankIfsc', 'HDFC0001234');
  await snap(hr, '01-add-employee');
  await hr.click('button:has-text("Add employee")');
  await hr.waitForURL(/\/payroll\/people\/.+\?added=1/);
  ok(await main(hr).getByText('₹60,000').isVisible(), 'employee added with ₹60,000 monthly gross');
  ok(await main(hr).getByText('Verified').first().isVisible(), 'PAN and bank shown verified (simulated on the demo site)');
  const invite = await db.outboundEmail.findFirst({ where: { to: 'meera@apexinteriors.example' }, orderBy: { createdAt: 'desc' } });
  ok(invite && /\/invite\//.test(invite.text), 'invitation to the employee app emailed');
  await snap(hr, '02-employee');

  // ── Attendance: HR approves the pending regularisation
  await hr.goto(B + '/payroll/attendance?m=2026-11');
  ok(await main(hr).getByText('Synced from biometric & app').isVisible(), 'attendance synced from biometric');
  ok(await main(hr).getByText('1 pending').isVisible(), '1 regularisation pending');
  await snap(hr, '03-attendance');
  await main(hr).locator('li', { hasText: 'Kunal Mehta · Regularisation' }).locator('button:has-text("Approve")').click();
  await main(hr).getByText('0 pending').waitFor();
  ok(true, 'regularisation approved');

  // ── Claims: approve Ananya's internet claim is blocked until a bill exists
  await hr.goto(B + '/payroll/claims');
  ok(await main(hr).getByText('Bill missing').isVisible() && await main(hr).getByText(/Next cycle/).isVisible() && await main(hr).getByText('Proofs due').isVisible(), 'claim and declaration statuses as in the video');
  await snap(hr, '04-claims');

  // ── HR can't finalize
  await hr.goto(B + '/payroll/run/2026-11');
  ok(await main(hr).getByText('A director or admin finalizes and pays.').isVisible(), 'HR cannot finalize payroll');

  // ── Director approves Rohit's salary revision (maker-checker: made by HR, reviewed by Finance)
  const dir = await signIn(browser, 'demo@oneseven.local');
  await dir.goto(B + '/payroll/approvals');
  await main(dir).getByText('Salary revision · Rohit Deshmukh').click();
  await dir.waitForURL(/\/payroll\/approvals\/.+/);
  ok(await main(dir).getByText('+10% from 01 Dec 2026').isVisible() && await main(dir).getByText('+₹5,000 gross').isVisible(), 'revision ₹6,00,000 → ₹6,60,000, +₹5,000 a month');
  await snap(dir, '05-approval');
  await main(dir).locator('button:has-text("Approve")').click();
  await main(dir).getByText('Applied to payroll').waitFor();
  await main(dir).locator('.chip-ok', { hasText: 'Approved' }).waitFor();
  ok((await db.employee.findFirst({ where: { name: 'Rohit Deshmukh' } })).annualCtc.toString() === '660000', 'approval applied to the employee');

  // ── Run payroll: bonus, variance check, finalize & pay
  await dir.goto(B + '/payroll/run');
  await dir.waitForURL(/\/payroll\/run\/2026-11/);
  ok(await main(dir).getByText('+10,000').isVisible(), 'Sneha\'s ₹10,000 bonus in the run');
  ok(await main(dir).getByText(/Variance check: November is ₹10,000 higher than October — explained by 1 bonus/).isVisible(), 'variance check explains the bonus');
  ok(await main(dir).locator('tr', { hasText: 'Rohit Deshmukh' }).getByText('48,000').isVisible(), 'Rohit nets ₹48,000 (revision starts in December)');
  ok(await main(dir).getByText('Sufficient ✓').isVisible(), 'balance is sufficient');
  await snap(dir, '06-run');
  await main(dir).locator('button:has-text("Finalize & pay")').click();
  await main(dir).getByText(/Paid ✓/).first().waitFor();
  ok(await main(dir).locator('.chip-ok', { hasText: 'Credited' }).count() === 4, 'all 4 transfers credited');
  await snap(dir, '07-paid');
  const nov = await db.payrollRun.findFirst({ where: { month: '2026-11', organization: { name: 'Apex Interiors Pvt Ltd' } } });
  ok(nov.status === 'PAID', 'run is paid');

  await dir.goto(B + '/payroll/compliance');
  ok(await main(dir).getByText('PF – ECR & challan').isVisible() && await main(dir).getByText('₹15,200').isVisible(), 'PF challan incl. EPFO charges');
  ok(await main(dir).getByText('Form 24Q').isVisible() && await main(dir).getByText('Scheduled').isVisible(), 'Form 24Q (Q3) scheduled');
  const ecr = await dir.request.get(B + '/payroll/compliance/file?kind=ecr&period=2026-11');
  ok(ecr.ok() && (await ecr.text()).includes('101234567890#~#ROHIT DESHMUKH#~#50000#~#15000'), 'ECR file for EPFO');
  await snap(dir, '08-compliance');

  // ── Next month: a director who edits payroll can't also finalize it (maker-checker)
  await dir.goto(B + '/payroll/run/2026-12');
  ok(await main(dir).locator('tr', { hasText: 'Rohit Deshmukh' }).getByText('55,000').isVisible(), 'December uses Rohit\'s revised salary');
  await main(dir).getByText('Edit payroll').click();
  await dir.selectOption('#employeeId', { label: 'Kunal Mehta' }); await dir.fill('#amount', '5000'); await dir.fill('#note', 'Festival bonus');
  await main(dir).locator('button:has-text("Save")').click();
  await main(dir).getByText('You prepared this payroll; another director must finalize it.').waitFor();
  ok(await main(dir).locator('button:has-text("Finalize & pay")').isDisabled(), 'maker-checker blocks self-finalizing');

  // ── Advance requested in the app, approved and paid
  await dir.goto(B + '/payroll/advances');
  await main(dir).locator('li', { hasText: 'Rohit Deshmukh' }).locator('button:has-text("Approve & pay")').click();
  await main(dir).locator('li', { hasText: 'Rohit Deshmukh' }).getByText('Recovering').waitFor();
  ok(true, 'salary advance paid, recovered over 2 months');
  await dir.goto(B + '/payroll/reports');
  await snap(dir, '09-reports');
  const reg = await dir.request.get(B + '/payroll/reports/salary-register?m=2026-11');
  ok(reg.ok() && (await reg.text()).includes('Sneha Patil'), 'salary register downloads');

  // ── Rohit on his phone: mobile OTP → My Pay
  const phone = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  phone.on('pageerror', (e) => errors.push(`rohit: ${e.message}`));
  await phone.goto(B + '/welcome'); await phone.click('text=Sign in with mobile');
  await phone.fill('#mobile', '98220 12348'); await phone.click('button:has-text("Send OTP")');
  const code = (await phone.getByText(/Demo account code: \d{6}/).textContent()).match(/(\d{6})/)[1];
  await phone.fill('[aria-label="Digit 1"]', code); await phone.click('button:has-text("Verify & continue")');
  await phone.waitForURL(/\/payroll\/me/);
  ok(await phone.getByText(/your November 2026 payslip is ready\. Net pay credited: ₹48,000/).isVisible(), 'Rohit sees his payslip message');
  await snap(phone, '10-my-pay');
  await phone.click('text=Payslip_Nov2026.pdf');
  await phone.waitForURL(/\/payroll\/payslip\//);
  ok(await phone.getByText('Rupees Forty Eight Thousand Only').isVisible(), 'payslip with net pay in words');
  await snap(phone, '11-payslip');
  await phone.goto(B + '/payroll/people');
  ok(phone.url().endsWith('/payroll/me'), 'employees only see My Pay');
  const other = await db.payrollLine.findFirst({ where: { employee: { name: 'Ananya Rao' } } });
  await phone.goto(B + `/payroll/payslip/${other.id}`);
  ok(await phone.getByText(/not found|could not be found/i).count() > 0, "employees can't open someone else's payslip");

  ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  await browser.close(); await db.$disconnect();
})().catch(async (e) => { console.error(e); process.exit(1); });
