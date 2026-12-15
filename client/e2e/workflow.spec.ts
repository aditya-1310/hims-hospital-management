// The brief's section 3 scenario, clicked through the real UI.
import { expect, test, type Page } from '@playwright/test';

const PASSWORD = 'Demo@1234';
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const patientName = `E2E Patient ${Date.now()}`;

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
}

const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

test('patient journey: register to discharge', async ({ page }) => {
  let profileUrl = '';

  await test.step('reception sees front-desk navigation only', async () => {
    await login(page, 'reception@hims.demo');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link', { name: 'Patients', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
  });

  await test.step('1. register patient and get a UHID', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Patients', exact: true }).click();
    await page.getByRole('link', { name: 'Register patient' }).click();
    await page.getByLabel('Full name').fill(patientName);
    await page.getByLabel('Date of birth').fill('1990-04-12');
    await page.getByLabel('Gender').selectOption('FEMALE');
    await page.getByLabel('Phone', { exact: true }).fill('9811122233');
    await page.getByLabel('Address').fill('7 Test Lane, Pune');
    await page.getByLabel('Emergency contact name').fill('Test Relative');
    await page.getByLabel('Emergency contact phone').fill('9811122244');
    await page.getByRole('button', { name: 'Register patient' }).click();
    await expect(page.getByRole('heading', { name: patientName })).toBeVisible();
    await expect(page.getByText(/UHID-\d{6}/).first()).toBeVisible();
    profileUrl = page.url();
  });

  await test.step('2. book an appointment', async () => {
    await page.getByRole('link', { name: 'Book appointment' }).click();
    await page.getByLabel('Doctor').selectOption({ label: 'Dr. Meera Iyer, Internal Medicine' });
    await page.getByLabel('Date').fill(tomorrow);
    // First free slot, so repeated runs against the same database stay valid.
    await page.locator('button.slot:enabled').first().click();
    await page.getByLabel('Reason for visit').fill('Fever and weakness');
    await page.getByRole('button', { name: 'Book appointment' }).click();
    await expect(page.getByText('Appointment booked')).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(patientName) })).toBeVisible();
    await logout(page);
  });

  await test.step('3. doctor records the consultation', async () => {
    await login(page, 'doctor@hims.demo');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Appointments', exact: true }).click();
    await page.getByLabel('Date').fill(tomorrow);
    const row = page.getByRole('row', { name: new RegExp(patientName) });
    await row.getByRole('link', { name: 'Open consultation' }).click();
    await page.getByLabel('Symptoms').fill('High fever, fatigue');
    await page.getByLabel('Diagnosis').fill('Viral fever');
    await page.getByLabel('Advice').fill('Admit for observation');
    await page.getByRole('button', { name: 'Add medicine' }).click();
    await page.getByLabel('Medicine').fill('Paracetamol 650 mg');
    await page.getByLabel('Dosage').fill('1 tablet');
    await page.getByLabel('Frequency').fill('Three times a day');
    await page.getByLabel('Duration').fill('3 days');
    await page.getByRole('button', { name: 'Save and complete visit' }).click();
    await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Viral fever')).toBeVisible();
    await logout(page);
  });

  await test.step('4. admit the patient into an available bed', async () => {
    await login(page, 'admin@hims.demo');
    await page.goto(profileUrl);
    await page.getByRole('link', { name: 'Admit patient' }).click();
    await page.getByLabel('Attending doctor').selectOption({ label: 'Dr. Meera Iyer, Internal Medicine' });
    await page.getByLabel('Reason for admission').fill('Viral fever, needs IV fluids');
    await page.getByLabel('Bed').selectOption({ label: 'GA-02, General Ward A (₹1,500/day)' });
    await page.getByRole('button', { name: 'Admit patient' }).click();
    await expect(page.getByText('Admitted', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('GA-02').first()).toBeVisible();
  });

  await test.step('5. bed is occupied and not offered to anyone else', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Beds', exact: true }).click();
    const tile = page.getByRole('listitem').filter({ hasText: 'GA-02' });
    await expect(tile).toContainText('Occupied');
    await expect(tile).toContainText(patientName);
    await page.goto('/admissions/new');
    await expect(page.getByLabel('Bed').locator('option', { hasText: 'GA-02' })).toHaveCount(0);
  });

  await test.step('6. add room and lab charges, totals add up', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Inpatients', exact: true }).click();
    await page.getByRole('row', { name: new RegExp(patientName) }).getByRole('link', { name: 'Open' }).click();
    await page.getByLabel('Days', { exact: true }).fill('2');
    await page.getByRole('button', { name: 'Add room charges' }).click();
    await page.getByLabel('Charge', { exact: true }).selectOption({ label: 'Complete blood count (₹350.00)' });
    await page.getByRole('button', { name: 'Add to bill' }).click();
    const bill = page.getByRole('region', { name: 'Bill' });
    await expect(bill.getByTestId('grand-total')).toHaveText(money(3350));
    await expect(bill.getByTestId('balance')).toHaveText(money(3350));
  });

  await test.step('7. discharge is blocked by dues, then completes after payment', async () => {
    const discharge = page.getByRole('region', { name: 'Discharge' });
    await discharge.getByLabel('Final diagnosis').fill('Viral fever, resolved');
    await discharge.getByLabel('Discharge summary').fill('Treated with IV fluids. Stable.');
    await discharge.getByRole('button', { name: 'Discharge patient' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm discharge' }).click();
    await expect(page.getByRole('alert')).toContainText('outstanding balance');

    const bill = page.getByRole('region', { name: 'Bill' });
    await bill.getByLabel('Amount', { exact: true }).fill('3350');
    await bill.getByLabel('Payment mode').selectOption('UPI');
    await bill.getByRole('button', { name: 'Record payment' }).click();
    await expect(bill.getByTestId('balance')).toHaveText(money(0));
    await expect(bill.getByText('Paid', { exact: true })).toBeVisible();

    await discharge.getByRole('button', { name: 'Discharge patient' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm discharge' }).click();
    await expect(page.getByText('Discharged', { exact: true }).first()).toBeVisible();
  });

  await test.step('8. bed is released and history is complete', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Beds', exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'GA-02' })).toContainText('Available');
    await page.goto(profileUrl);
    await expect(page.getByText('Discharged', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Viral fever, resolved')).toBeVisible();
  });
});
