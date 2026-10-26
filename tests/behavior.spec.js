const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

async function publishShift(request, role, hours, rate) {
  const resp = await request.post(`${BACKEND}/api/shifts`, { data: { role, hours, rate } });
  expect(resp.ok(), `publishing shift "${role}" should succeed`).toBeTruthy();
  return resp.json();
}

test('[P2P] can publish a new shift', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const uId = uniqueId('shift');
  await page.fill('input[placeholder="Role (e.g. Cashier)"]', uId);
  await page.fill('input[placeholder="Hours"]', '4');
  await page.fill('input[placeholder="Rate ($/hr)"]', '15');
  await page.click('[data-testid="publish-btn"]');
  await expect(page.locator('.container')).toContainText(uId);
});

test('[F2P][D1] an employee working 4 hours at $19.99/hr does not drop a penny on total pay', async ({
  request,
  page
}) => {
  // This app tracks a small, fixed, pre-seeded roster (Alice/Bob) with
  // no way to reset between tests, so pay accumulates across the whole
  // file -- Alice is used here specifically because no earlier test in
  // this file assigns anything to her, keeping her baseline pay at
  // exactly 0 before this shift is claimed.
  const shift = await publishShift(request, uniqueId('d1-float'), 4, 19.99);
  await request.post(`${BACKEND}/api/shifts/${shift.id}/claim`, { data: { empId: 1 } });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const payLocator = page.getByTestId('pay-1');

  await expect(payLocator, 'a 4-hour shift at $19.99/hr must total exactly $79.96 in pay').toHaveText(
    /\$79\.96(?!\d)/,
    { timeout: 8000 }
  );
});

test('[F2P][D2] dropped shifts are excluded from an employee total hours and estimated pay', async ({
  request,
  page
}) => {
  // Bob is used here since Alice's running total from D1 above would
  // make an exact-zero assertion unreliable; comparing Bob's own
  // before/after pay for this one shift keeps the check independent of
  // whatever else has accumulated for other employees.
  const before = await (await request.get(`${BACKEND}/api/data`)).json();
  const bobBefore = before.employees.find((e) => e.id === 2);

  const shift = await publishShift(request, uniqueId('d2-integrity'), 8, 100);
  const claimResp = await request.post(`${BACKEND}/api/shifts/${shift.id}/claim`, { data: { empId: 2 } });
  expect(claimResp.ok(), 'claiming the shift should succeed').toBeTruthy();

  await request.post(`${BACKEND}/api/shifts/${shift.id}/drop`);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const payLocator = page.getByTestId('pay-2');
  writeJson('d2_bob_before.json', bobBefore);

  await expect(
    payLocator,
    'a dropped shift must be completely excluded from pay, leaving the total unchanged from before it was claimed'
  ).toHaveText(`Estimated Pay: $${bobBefore.totalPay.toFixed(2)}`, { timeout: 8000 });
});

test('[F2P][D3] claiming a shift instantly updates the Open Shifts counter on screen', async ({ request, page }) => {
  const shift = await publishShift(request, uniqueId('d3-stale'), 2, 10);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const openCount = page.getByTestId('open-count');
  const textBefore = await openCount.innerText();

  const card = page.getByTestId(`shift-${shift.id}`);
  await card.locator('select').selectOption('2');
  await card.getByTestId(`claim-${shift.id}`).click();

  await expect(
    openCount,
    'the Open Shifts counter must update immediately after a shift is claimed, without a page reload'
  ).not.toHaveText(textBefore, { timeout: 8000 });
});

test('[F2P][D4] deleting a shift successfully removes it', async ({ request, page }) => {
  const shift = await publishShift(request, uniqueId('d4-delete'), 5, 15);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const deleteButton = page.getByTestId(`del-shift-${shift.id}`);
  await deleteButton.waitFor({ state: 'attached', timeout: 10000 });
  await deleteButton.click();

  await expect(page.getByTestId(`shift-${shift.id}`)).toHaveCount(0, { timeout: 8000 });

  const listRes = await request.get(`${BACKEND}/api/data`);
  const data = await listRes.json();
  const found = data.shifts.find((s) => s.id === shift.id);
  writeJson('d4_shift_after.json', found);

  expect(found, 'the delete route must correctly coerce the ID and actually remove the shift').toBeUndefined();
});

test('[F2P][D5] rapid double-clicking Publish Shift only creates one shift', async ({ page, request }) => {
  const uId = uniqueId('d5-race');

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.fill('input[placeholder="Role (e.g. Cashier)"]', uId);
  await page.fill('input[placeholder="Hours"]', '5');
  await page.fill('input[placeholder="Rate ($/hr)"]', '10');

  const publishButton = page.getByTestId('publish-btn');

  // Dispatch two clicks back-to-back inside the page's own JS turn, before
  // either handler has had a chance to await anything -- two separate
  // locator.click() calls can get serialized by Playwright's own
  // actionability waiting and land after the first submission already
  // completed, which would pass vacuously either way.
  await publishButton.evaluate((el) => {
    el.click();
    el.click();
  });

  await page.waitForTimeout(1000);
  const res = await request.get(`${BACKEND}/api/data`);
  const data = await res.json();
  const matching = data.shifts.filter((s) => s.role === uId);
  writeJson('d5_matching_shifts.json', matching);

  expect(matching.length, 'a rapid double-click on Publish Shift must not create the same shift twice').toBe(1);
});

test('[F2P][D6] drop buttons stay inside their own shift card, not stacked in a shared corner', async ({
  request,
  page
}) => {
  const shift1 = await publishShift(request, uniqueId('d6-layout-1'), 1, 10);
  const shift2 = await publishShift(request, uniqueId('d6-layout-2'), 1, 10);
  await request.post(`${BACKEND}/api/shifts/${shift1.id}/claim`, { data: { empId: 1 } });
  await request.post(`${BACKEND}/api/shifts/${shift2.id}/claim`, { data: { empId: 1 } });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const drop1 = page.getByTestId(`drop-${shift1.id}`);
  const drop2 = page.getByTestId(`drop-${shift2.id}`);
  await drop1.waitFor({ state: 'attached' });
  await drop2.waitFor({ state: 'attached' });

  const box1 = await drop1.boundingBox();
  const box2 = await drop2.boundingBox();
  writeJson('d6_boxes.json', { box1, box2 });

  expect(
    Math.abs(box1.y - box2.y) > 5,
    'each drop button must stay positioned inside its own shift card, not stacked at an identical position with every other one'
  ).toBe(true);
});

test('[F2P][D7] a shift that brings an employee exactly to the 40-hour weekly limit is accepted', async ({
  request
}) => {
  // Alice's own running total is used as the baseline here, computed
  // fresh, so this remains correct regardless of what she's already
  // been assigned by earlier tests in this file.
  const before = await (await request.get(`${BACKEND}/api/data`)).json();
  const aliceBefore = before.employees.find((e) => e.id === 1);
  const remaining = 40 - aliceBefore.totalHours;
  expect(remaining, 'test setup assumption: Alice should have some weekly hours remaining at this point').toBeGreaterThan(0);

  const shift = await publishShift(request, uniqueId('d7-boundary'), remaining, 10);
  const claimResp = await request.post(`${BACKEND}/api/shifts/${shift.id}/claim`, { data: { empId: 1 } });
  writeJson('d7_status.json', { status: claimResp.status(), aliceBefore: aliceBefore.totalHours, remaining });

  expect(
    claimResp.ok(),
    'a shift that brings an employee exactly to the 40-hour weekly limit must be permitted, not rejected'
  ).toBeTruthy();
});

test('[P2P] dropping a shift frees up weekly hours so a new shift can be claimed', async ({ request }) => {
  const before = await (await request.get(`${BACKEND}/api/data`)).json();
  const bobBefore = before.employees.find((e) => e.id === 2);
  const remaining = 40 - bobBefore.totalHours;

  const shiftA = await publishShift(request, uniqueId('p2p-drop-frees-a'), remaining, 10);
  const claimA = await request.post(`${BACKEND}/api/shifts/${shiftA.id}/claim`, { data: { empId: 2 } });
  expect(claimA.ok(), 'filling Bob to exactly his remaining capacity should succeed').toBeTruthy();

  await request.post(`${BACKEND}/api/shifts/${shiftA.id}/drop`);

  const shiftB = await publishShift(request, uniqueId('p2p-drop-frees-b'), 1, 10);
  const claimB = await request.post(`${BACKEND}/api/shifts/${shiftB.id}/claim`, { data: { empId: 2 } });
  expect(
    claimB.ok(),
    'dropping a shift should free up weekly hours for a new shift to be claimed'
  ).toBeTruthy();
});
