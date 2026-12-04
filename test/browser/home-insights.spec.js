import { expect, test } from '@playwright/test';

// Home and Insights against recorded API responses. The values below differ on purpose from the
// live data and from the design PNGs, so a figure on screen can only have come from the mock.
const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const JOB_ID = 'JOB-TEST-0001';
const LOTS = {
  ok: true, mode: 'memory', events: [
    { type: 'lot.planned', lotId: JOB_ID, text: 'Lot TESTITEM1 planned · 900 units', at: '2026-11-25T09:00:00.000Z' },
  ],
  lots: [
    { lotId: JOB_ID, jobId: JOB_ID, orderId: 'TEST-PO-1', itemCode: 'TESTITEM1', quantity: 900, status: 'planned',
      totalScrapPct: 6.1, primaryDefect: 'WARP', lowConfidence: ['CRACK'], abstain: [], predictedSaving: 512, currency: 'INR',
      changes: [{ lever: 'rollTempC', from: 160, to: 168 }, { lever: 'gumApplication', from: 'HIGH', to: 'MED' }],
      updatedAt: '2026-11-25T09:00:00.000Z' },
    { lotId: 'JOB-TEST-0000', jobId: 'JOB-TEST-0000', orderId: 'TEST-PO-0', itemCode: 'TESTITEM0', quantity: 400, status: 'approved',
      changes: [], updatedAt: '2026-11-24T09:00:00.000Z' },
  ],
};
const MODELS = [['WARP', 0.4111], ['DELAM', 0.5222], ['STRENGTH', 0.3333], ['PRINT', 0.6644], ['CRACK', -0.0612]];
const STATUS = {
  ok: true,
  modelUse: { WARP: 'optimizer', DELAM: 'optimizer', STRENGTH: 'optimizer', PRINT: 'optimizer', CRACK: 'advisory' },
  modelAcceptance: {
    status: 'accepted', requiredR2: { WARP: 0.6, DELAM: 0.6, STRENGTH: 0.45, PRINT: 0.6, CRACK: 0.3 }, prototypeThresholdsMet: false,
    split: 'holdout-2026-09: test split', evaluatedAt: '2026-11-20T09:10:00Z',
    models: MODELS.map(([defect, r2]) => ({ defect, resource: `prepagent.m2_${defect.toLowerCase()}`, r2, modelVersion: 'v', sampleCount: 150 })),
  },
};
const risk = (kg, rates) => ({ ratesPct: rates, totalScrapPct: 6, totalScrapKg: kg, scrapCost: kg * 50, currency: 'INR', primaryDefect: 'WARP' });
const levers = { sfSpeedMpm: 40, rollTempC: 160, gumApplication: 'HIGH', gumViscositySec: 32, pastingPressure: 'MED', dryingHours: 5, printSpeedSpm: 50 };
const JOB = {
  ok: true,
  jobSheet: {
    jobId: JOB_ID, createdAt: '2026-11-25T09:00:00.000Z', plantId: 'P1', status: 'DRAFT', approvedAt: null, cardUri: null,
    order: { orderId: 'TEST-PO-1', itemCode: 'TESTITEM1', customerId: 'C1', boxStyle: 'RSC', lengthMm: 300, widthMm: 200, heightMm: 150,
      ply: 5, fluteProfile: 'BC', topLinerGsm: 150, fluteGsm: 120, innerLinerGsm: 150, linerBf: 18, paperType: 'RECYCLED',
      paperSupplier: 'S1', inkColors: 1, inkCoveragePct: 10, quantity: 900, sourcePoNumber: 'PO-1' },
    conditions: { runDate: '2026-11-25', shift: 'DAY', ambientRhPct: 55, ambientTempC: 27, paperMoisturePct: 8.1, supervisorConfirmed: true, conditionSource: 'manual-entry' },
    baseline: { levers, risk: risk(70.2, { WARP: 2.1, DELAM: 1.9, STRENGTH: 0.8, PRINT: 1.2, CRACK: 0.6 }) },
    recommended: { levers: { ...levers, rollTempC: 168, gumApplication: 'MED' }, risk: {
      ...risk(61.5, { WARP: 1.7, DELAM: 1.6, STRENGTH: 0.8, PRINT: 1.2, CRACK: 0.6 }),
      targetUse: Object.fromEntries(['WARP', 'DELAM', 'STRENGTH', 'PRINT', 'CRACK'].map(defect => [defect,
        defect === 'CRACK' ? { useClass: 'advisory', reason: 'Little skill on the holdout.' } : { useClass: 'optimizer', reason: 'Counted.' }])),
    } },
    changes: [{ lever: 'rollTempC', from: 160, to: 168, reason: 'r' }, { lever: 'gumApplication', from: 'HIGH', to: 'MED', reason: 'r' }],
    evidence: [], explanation: 'Stored text.', savings: { kg: 8.7, amount: 435, currency: 'INR' },
  },
};
const row = (defect, driverRank, driver, attributionPts) => ({ defect, predictedPct: 1.7, typicalPct: 1.5, driverRank, driver, attributionPts, lowConfidence: defect === 'CRACK' });
const ATTRIBUTION = {
  ok: true, jobId: JOB_ID, source: 'bigquery-ml', settings: 'recommended',
  rows: [
    row('WARP', 1, 'ambient_rh_pct', 0.512), row('WARP', 2, 'drying_hours', 0.033), row('WARP', 3, 'gum_application', -0.104),
    row('DELAM', 1, 'gum_viscosity_sec', 0.271), row('CRACK', 1, 'rh_x_paper_moisture', 0.044),
  ],
};
const planSettings = ({ levers, risk }) => ({ levers, risk: { scrapPct: risk.totalScrapPct, scrapKg: risk.totalScrapKg, scrapCost: risk.scrapCost, currency: risk.currency, primaryDefect: risk.primaryDefect } });
/** The latest-plan entry of GET /insights/page for the job above. */
const PLAN = {
  lotId: JOB_ID, jobId: JOB_ID, revisionNumber: 1, plannedAt: '2026-11-25T09:00:00.000Z', orderId: 'TEST-PO-1', itemCode: 'TESTITEM1', quantity: 900,
  inkColors: 1, dueDate: null, dueDateSource: 'not_on_order', baseline: planSettings(JOB.jobSheet.baseline), recommended: planSettings(JOB.jobSheet.recommended),
  changes: JOB.jobSheet.changes.map(({ lever, from, to }) => ({ lever, from, to })), savings: { kg: 8.7, amount: 435, currency: 'INR' }, status: 'draft', approvedAt: null,
};
const ready = data => ({ status: 'ready', data });
const empty = reason => ({ status: 'empty', reason });
const unavailable = (reason = 'source_failed') => ({ status: 'unavailable', reason });
// May, June, July and September hold lots; August, October and November hold none.
const month = (month, lots, boxes, warp, delam) => ({
  month, lots, boxes, mainDefect: Object.fromEntries(['WARP', 'DELAM', 'STRENGTH', 'PRINT', 'CRACK'].map(defect => {
    const matched = { WARP: warp, DELAM: delam }[defect] ?? 0;
    return [defect, { lots: matched, sharePct: lots ? (matched / lots) * 100 : null }];
  })),
});
const HISTORY = { basis: 'modeled', months: [
  month('2026-05', 12, 15400, 3, 6), month('2026-06', 8, 9100, 1, 0), month('2026-07', 1, 1, 1, 0), month('2026-08', 0, 0, 0, 0),
  month('2026-09', 20, 30800, 5, 4), month('2026-10', 0, 0, 0, 0), month('2026-11', 0, 0, 0, 0),
] };
const JOB_CARD = { jobId: JOB_ID, lotId: JOB_ID, itemCode: 'TESTITEM1', approvedAt: '2026-11-24T20:00:00.000Z', bytes: 23456, pages: 3 };
const dated = { lotId: JOB_ID, jobId: JOB_ID, itemCode: 'TESTITEM1', plannedAt: '2026-11-25T09:00:00.000Z', status: 'draft' };
const DELIVERY = { ...dated, dueDate: '2026-11-28', dueDateSource: 'order_review', daysRemaining: 3, late: false, approvedAt: null, dispatch: { status: 'not_connected' } };
// Deliberately not in date order here: the page must keep the order the server sent.
const PLANNING = { rows: [
  { ...dated, jobId: 'JOB-A', itemCode: 'LATEITEM', quantity: 700, dueDate: '2026-10-05', dueDateSource: 'order_review', daysRemaining: -51, late: true, status: 'approved' },
  { ...dated, jobId: 'JOB-B', itemCode: 'TODAYITEM', quantity: 800, dueDate: '2026-11-25', dueDateSource: 'order_review', daysRemaining: 0, late: false, status: 'approving' },
  { ...dated, jobId: 'JOB-C', itemCode: 'AAAITEM', quantity: 1, dueDate: null, dueDateSource: 'not_on_order', daysRemaining: null, late: null },
] };
const pageBody = (latestPlan = ready(PLAN), sections = {}) => json(200, {
  ok: true, version: 'insights-page-v1', generatedAt: '2026-11-25T10:00:00.000Z', timeZone: 'Asia/Kolkata', today: '2026-11-25',
  sections: { latestPlan, history: ready(HISTORY), jobCard: ready(JOB_CARD), delivery: ready(DELIVERY), planning: ready(PLANNING),
    softwareChecks: unavailable('not_connected'), photoAccuracy: unavailable('not_connected'), ...sections },
});
// Newest date first, as the server sends them: two dates in November and one in October.
const runDay = (runDate, lots, boxes, enteredScrapKg, momentumScrapKg, kg, amount) =>
  ({ runDate, lots, boxes, enteredScrapKg, momentumScrapKg, savings: { kg, amount, currency: 'INR' } });
const RUN_DATES = { days: [
  runDay('2026-11-20', 4, 2100, 21.4, 19.9, 1.5, 82), runDay('2026-11-06', 3, 1250, 12.3, 12, 0.3, 14),
  runDay('2026-10-30', 2, 600, 6, 5.5, 0.5, 30),
] };
const runDatesBody = (runDates = ready(RUN_DATES)) => json(200, { ok: true, runDates });
const DOWN = json(503, { ok: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Down.' } });
const LOT_CARDS = ['Planned lot', 'Predicted scrap', 'Advised saving', 'Changed settings', /predicted comparison$/, /settings? changed$/i];
// Exact, so "Planned lot" does not also find "Planned lots by run date".
const lotCard = (page, name) => page.getByRole('region', { name, exact: true });
const NOT_ENABLED = json(404, { ok: false, error: { code: 'ARC_NOT_ENABLED', message: 'Arc is not enabled on this deployment.' } });
const PASS_WORDING = /pass level|meets pass|below pass|needs 0\.\d|earlier check|synthetic/i;

/** Answers every API call the two pages make; `overrides` replaces one route's response. */
async function mockApi(page, overrides = {}) {
  const reply = (key, fallback) => (key in overrides ? overrides[key] : fallback);
  const calls = { explanation: 0, attribution: [], page: 0, impact: 0, runDates: 0 };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/config') return route.fulfill(json(200, { enabled: false, provider: 'firebase-google' }));
    if (path === '/api/status') return route.fulfill(reply('status', json(200, STATUS)));
    if (path === '/api/lots') return route.fulfill(reply('lots', json(200, LOTS)));
    if (path === '/api/live') {
      const view = JSON.parse(reply('lots', json(200, LOTS)).body);
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: floor\ndata: ${JSON.stringify({ lots: view.lots ?? [], events: view.events ?? [] })}\n\n` });
    }
    return route.fulfill(NOT_ENABLED);
  });
  await page.route('**/impact/summary', route => { calls.impact += 1; return route.fulfill(NOT_ENABLED); });
  await page.route('**/insights/page', async route => {
    calls.page += 1;
    // Read before the wait, so a held request answers for the account that sent it.
    const answer = reply('page', pageBody());
    await overrides.pageGate;
    // A request the page has abandoned cannot be answered.
    return route.fulfill(answer).catch(() => {});
  });
  // Held by the same gate as the page, so a page that is still reading shows no figure at all.
  await page.route('**/insights/run-dates', async route => {
    calls.runDates += 1;
    const answer = reply('runDates', runDatesBody());
    await overrides.pageGate;
    return route.fulfill(answer).catch(() => {});
  });
  await page.route('**/jobs/*', route => route.fulfill(reply('job', json(200, JOB))));
  await page.route('**/risk/explanation', route => { calls.explanation += 1; return route.fulfill(NOT_ENABLED); });
  await page.route('**/insights/attribution?*', route => {
    calls.attribution.push(new URL(route.request().url()).search);
    return route.fulfill(reply('attribution', json(200, ATTRIBUTION)));
  });
  return calls;
}

async function open(page, hash, theme = 'dark') {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto('/app/' + hash);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

for (const theme of ['dark', 'light']) {
  test(`Home shows the mocked lots, plan and model scores in the ${theme} theme`, async ({ page }) => {
    await mockApi(page);
    await open(page, '#/home', theme);
    const main = page.locator('main');

    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeAttached();
    await expect(page.getByRole('heading', { name: 'Start with a purchase order.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Preparation Flow' })).toHaveAttribute('href', '#/prep-flow');
    await expect(page.getByRole('link', { name: 'Open a purchase order' }).first()).toHaveAttribute('href', '#/new-lot/order');
    await expect(main.getByText('Modelled on our plant')).toHaveCount(0);

    await expect(main.getByText('Latest prepared run, TESTITEM1')).toBeVisible();
    await expect(main.getByText('70.2 → 61.5')).toBeVisible();
    await expect(main.getByText('Model estimate, predicted')).toHaveCount(0);

    const route = page.getByRole('region', { name: 'Production route' });
    await expect(route).toContainText('2 settings change, at Single facer and Pasting');
    await expect(route).toContainText('160 → 168 °C');
    await expect(route).toContainText('HIGH → MEDIUM');

    const orders = page.getByRole('region', { name: 'Recent orders' });
    await expect(orders).not.toContainText('Newest first');
    await expect(orders).not.toContainText('Not connected');
    const table = page.getByRole('table', { name: 'Recent lots' });
    const first = table.getByRole('row').nth(1);
    await expect(first).toContainText('TESTITEM1');
    await expect(first).toContainText('Stage not recorded');
    await expect(first).toContainText('Crack: low confidence');
    await expect(first).toContainText('Ready for review');
    await expect(table.getByRole('row').nth(2)).toContainText('Approved');
    await expect(main.getByText('Humidity 55% confirmed. Paper moisture 8.1%.')).toBeVisible();

    const card = page.getByRole('region', { name: 'Job card' });
    await expect(card.getByRole('link', { name: 'Open job card' })).toHaveAttribute('href', `#/new-lot/approve?job=${JOB_ID}`);
    await expect(card).toContainText('TESTITEM1');
    await expect(card).toContainText('Recycled 5-ply BC, 900 boxes');
    await expect(card).toContainText('160 → 168 °C');
    await expect(card).not.toContainText('Sample, not approved');

    const trust = page.getByRole('region', { name: 'How far to trust each model' });
    await expect(trust).toContainText('Fit score on 150 test lots.');
    for (const value of ['0.41', '0.52', '0.33', '0.66', '−0.06']) await expect(trust).toContainText(value);
    await expect(trust.getByText('Low confidence')).toHaveCount(1);

    const steps = page.getByRole('region', { name: 'Latest run steps' });
    await expect(steps).toContainText('900 boxes');
    await expect(steps.getByRole('listitem').nth(2)).toHaveText('Done: Conditions confirmedHumidity 55%');
    await expect(steps).toContainText('2 settings changed');

    await expect(page.getByRole('table', { name: 'Recent activity' })).toContainText('Lot TESTITEM1 planned · 900 units');
    await expect(page.getByRole('region', { name: 'Activity' })).not.toContainText(/\b(Live|Connecting|Offline)\b/);
    expect(await main.innerText()).not.toMatch(PASS_WORDING);
  });

  test(`Insights shows the latest planned lot and model scores in the ${theme} theme`, async ({ page }) => {
    const calls = await mockApi(page);
    await open(page, '#/insights', theme);
    const main = page.locator('main');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Insights');
    await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
    await expect(lotCard(page, 'Planned lot')).toContainText('TESTITEM1, order TEST-PO-1');
    await expect(lotCard(page, 'Predicted scrap')).toContainText('61.5kg');
    await expect(lotCard(page, 'Predicted scrap')).toContainText('Down from 70.2 kg');
    await expect(lotCard(page, 'Advised saving')).toContainText('₹435');
    await expect(lotCard(page, 'Advised saving')).toContainText('Predicted before production');
    await expect(lotCard(page, 'Changed settings')).toContainText('2of 7');
    expect(calls.impact).toBe(0);
    await expect(main).not.toContainText(/held-out month|Lots scored|Modeled board saved/i);
    await expect(main).not.toContainText(/Every view is labelled|Recorded reference case|Only step one/);
    await expect(main.getByText('Model estimate', { exact: true })).toHaveCount(0);
    await expect(main.getByText('Modeled records', { exact: true })).toHaveCount(0);

    const compare = lotCard(page, 'Latest lot TESTITEM1, predicted comparison');
    await expect(compare.getByRole('group', { name: 'Predicted scrap', exact: true })).toHaveText('Predicted scrapEntered plan70.2 kgRecommended plan61.5 kg');
    await expect(compare.getByRole('group', { name: 'Predicted scrap cost' })).toHaveText('Predicted scrap costEntered plan₹3,510Recommended plan₹3,075');
    await expect(compare).toContainText('Predicted for one lot before production.');

    const fit = page.getByRole('region', { name: 'How well the five models hold up' });
    await expect(fit).toContainText('150 test lots, September 2026');
    await expect(fit.getByRole('list', { name: 'Fit score on test lots' }).getByRole('listitem'))
      .toHaveText(['Warp0.41', 'Delamination0.52', 'Strength0.33', 'Print0.66', 'Crack−0.06low confidence']);
    await expect(page.getByRole('region', { name: 'Reading this chart' })).toContainText('Crack is −0.06. Low confidence, not counted in the totals.');

    const settings = page.getByRole('region', { name: 'Two settings changed' });
    await expect(settings).toContainText('Roll temperature160 → 168 °C');
    await expect(settings).toContainText('Gum applicationHIGH → MEDIUM');
    await expect(settings).toContainText('No predicted defect rate rises.');

    await expect(page.getByRole('region', { name: 'Software checks' })).toContainText('No test run is recorded for this release, so no count is shown.');
    await expect(page.getByRole('region', { name: 'Photo diagnosis' })).toContainText('No run over the ten approved photos is recorded for this release');
    await expect(page.getByRole('region', { name: 'Approved job card' })).toContainText('3 pages23,456 bytes');
    for (const title of ['Software checks', 'Photo diagnosis']) {
      await expect(page.getByRole('region', { name: title })).not.toContainText('Not connected');
    }
    await expect(page.getByRole('region', { name: 'Capacity' })).toContainText('No machine or workforce data is read today.');
    for (const title of ['Defect intelligence', 'Throughput', 'Capacity', 'Production planning']) {
      await expect(page.getByRole('region', { name: title })).not.toContainText(/Not connected|Empty until lot history is connected|Sample|Future/);
    }
    await expect(page.getByRole('status').filter({ hasText: 'Crack model: low confidence' })).toBeVisible();
    const text = await main.innerText();
    expect(text).not.toMatch(PASS_WORDING);
    for (const stale of ['43 passed', '7 of 10', '16,994', '₹925', '100.4', '1,300', '83.0', '+0.751']) expect(text).not.toContain(stale);
  });
}

test('Home shows not-connected states, not numbers, when records are missing', async ({ page }) => {
  await mockApi(page, {
    status: json(503, { ok: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Down.' } }),
    lots: json(200, { ok: true, lots: [], events: [] }),
  });
  await open(page, '#/home');
  const trust = page.getByRole('region', { name: 'How far to trust each model' });
  await expect(trust).toContainText('Model scores could not be read from the status route, so no score is shown.');
  await expect(trust).not.toContainText('Not connected');
  await expect(page.getByRole('status').filter({ hasText: 'Model status could not be read' })).toBeVisible();
  await expect(trust).not.toContainText(/\d\.\d\d/);
  await expect(page.locator('main').getByText('No prepared run yet. Open a purchase order to make one.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Production route' })).toContainText('No stored plan yet');
  await expect(page.getByRole('region', { name: 'Job card' })).toContainText('No draft is waiting for approval.');
  await expect(page.getByRole('table', { name: 'Recent lots' })).toContainText('No lots yet.');
  await expect(page.getByRole('table', { name: 'Recent activity' })).toContainText('No activity recorded yet.');
});

test('Home hides scrap figures from a job planned in another session', async ({ page }) => {
  await mockApi(page, { job: json(403, { ok: false, error: { code: 'DEMO_SCOPE_REQUIRED', message: 'This record does not belong to this demo session.' } }) });
  await open(page, '#/home');
  await expect(page.locator('main').getByText('Its scrap figures open in the session that planned it.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('70.2');
  await expect(page.getByRole('region', { name: 'Job card' })).toContainText('900 boxes');
});

test('Insights shows not-connected states when impact and scores are missing', async ({ page }) => {
  await mockApi(page, { page: DOWN, runDates: DOWN, status: DOWN, lots: json(200, { ok: true, lots: [], events: [] }) });
  await open(page, '#/insights');
  for (const name of LOT_CARDS) await expect(lotCard(page, name)).toContainText('The lot could not be read.');
  await expect(page.getByRole('region', { name: 'Planned lots by run date' })).toContainText('The planned lots could not be read.');
  await expect(page.getByRole('region', { name: 'How well the five models hold up' })).toContainText('Model scores are not available right now.');
  await expect(page.getByRole('region', { name: 'How well the five models hold up' })).not.toContainText('Not connected');
  await expect(page.getByRole('region', { name: 'What moved the estimate' })).toContainText('The lot could not be read.');
  await expect(page.locator('main')).not.toContainText('₹');
  await expect(page.getByRole('status').filter({ hasText: 'model: low confidence' })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Model status could not be read' })).toContainText('A low-confidence model may not be flagged.');
});

test('What moved the estimate loads for the latest job without a button or a Gemini call', async ({ page }) => {
  const calls = await mockApi(page);
  await open(page, '#/insights');
  const panel = page.getByRole('region', { name: 'What moved the estimate' });
  await expect(panel.getByTestId('attribution-value')).toHaveText(['+0.512', '+0.033', '−0.104']);
  await expect(panel).toContainText('Latest lot TESTITEM1, percentage points');
  await expect(panel.getByRole('listitem')).toHaveText(['Humidity+0.512pts', 'Drying time+0.033pts', 'Gum application−0.104pts']);
  await expect(panel).toContainText('Bars to the right raise Warp risk. Bars to the left lower it.');
  await expect(panel.getByRole('button', { name: 'Show what moved the estimate' })).toHaveCount(0);
  await expect(panel).not.toContainText('Low confidence');

  await panel.getByRole('button', { name: 'Delamination' }).focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('listitem')).toHaveText(['Gum viscosity+0.271pts']);
  await panel.getByRole('button', { name: 'Crack' }).click();
  await expect(panel.getByRole('listitem')).toHaveText(['Humidity and paper moistureLow confidence+0.044pts']);
  expect(calls.attribution).toEqual([`?jobId=${JOB_ID}`]);
  expect(calls.explanation).toBe(0);
});

test('a stored currency conflict is stated, with no rows and no Retry', async ({ page }) => {
  const message = "This lot's record cannot be explained in its stored currency.";
  await mockApi(page, { attribution: json(409, { ok: false, error: { code: 'CONFLICT', message } }) });
  await open(page, '#/insights');
  const panel = page.getByRole('region', { name: 'What moved the estimate' });
  await expect(panel.getByRole('alert')).toHaveText(message);
  await expect(panel.getByTestId('attribution-value')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /Retry/ })).toHaveCount(0);
});

for (const [name, answer, said] of [
  ['the query fails', json(503, { ok: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'The attribution query timed out.' } }), 'The attribution query timed out.'],
  ['the answer names another job', json(200, { ...ATTRIBUTION, jobId: 'JOB-TEST-9999' }), 'Attribution could not be read.'],
]) {
  test(`when ${name}, attribution shows no rows and Retry reads it again`, async ({ page }) => {
    const overrides = { attribution: answer };
    await mockApi(page, overrides);
    await open(page, '#/insights');
    const panel = page.getByRole('region', { name: 'What moved the estimate' });
    await expect(panel.getByRole('alert')).toContainText(said);
    await expect(panel.getByTestId('attribution-value')).toHaveCount(0);
    delete overrides.attribution;
    await panel.getByRole('button', { name: 'Retry, attribution' }).focus();
    await page.keyboard.press('Enter');
    await expect(panel.getByTestId('attribution-value')).toHaveCount(3);
  });
}

test('attribution asks for nothing when there is no planned lot', async ({ page }) => {
  const calls = await mockApi(page, { page: pageBody(empty('no_plan')) });
  await open(page, '#/insights');
  await expect(page.getByRole('region', { name: 'What moved the estimate' })).toContainText('No planned lot yet.');
  expect(calls.attribution).toEqual([]);
});

const card = (page, name) => page.getByRole('region', { name });
const CARDS = ['Defect intelligence', 'Throughput', 'Approved job card', 'Delivery timeline', 'Production planning'];

for (const theme of ['dark', 'light']) {
  test(`defect shares are shown by month, with empty months in words, in the ${theme} theme`, async ({ page }) => {
    await mockApi(page);
    await open(page, '#/insights', theme);
    const history = card(page, 'Defect intelligence');
    await expect(history).toContainText('Share of lots where this was the main defect, by month');
    const warp = history.getByRole('list', { name: 'Warp, share of lots by month' }).getByRole('listitem');
    await expect(warp).toHaveText(['May25%, 3 of 12 lots', 'Jun12.5%, 1 of 8 lots', 'Jul100%, 1 of 1 lot', 'AugNo lots',
      'Sep25%, 5 of 20 lots', 'OctNo lots', 'NovNo lots']);
    await history.getByRole('button', { name: 'Delam' }).focus();
    await page.keyboard.press('Enter');
    await expect(history.getByRole('button', { name: 'Delam' })).toHaveAttribute('aria-pressed', 'true');
    const delam = history.getByRole('list', { name: 'Delamination, share of lots by month' }).getByRole('listitem');
    await expect(delam.nth(0)).toHaveText('May50%, 6 of 12 lots');
    await expect(delam.nth(1)).toHaveText('Jun0%, 0 of 8 lots');
    // The column is as tall as the share, on a full scale of 100%.
    const heights = await delam.nth(0).locator('.in-column').evaluate(column => column.firstElementChild.getBoundingClientRect().height / column.getBoundingClientRect().height);
    expect(heights).toBeCloseTo(0.5, 1);
  });
}

test('throughput shows boxes and lots by month', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  await expect(card(page, 'Throughput').getByRole('listitem')).toHaveText(['May15,400 boxes12 lots', 'Jun9,100 boxes8 lots',
    'Jul1 box1 lot', 'AugNo lots', 'Sep30,800 boxes20 lots', 'OctNo lots', 'NovNo lots']);
  const tracks = await card(page, 'Throughput').locator('.in-bar').evaluateAll(bars => bars.map(bar => Math.round(bar.getBoundingClientRect().width)));
  expect(new Set(tracks).size).toBe(1);
});

test('the job card shows the stored pages and bytes for the named lot', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  // 20:00 UTC on 24 November is 25 November at the plant.
  await expect(card(page, 'Approved job card')).toHaveText('Approved job card3 pages23,456 bytesStored PDF for lot TESTITEM1, approved 25 Nov 2026.');
});

for (const [name, change, timeline, headline] of [
  ['a draft with days left', {}, ['Planned25 Nov 2026', 'Supervisor job cardApproval pending', 'Due date28 Nov 2026', 'DispatchNot connected'], '3 days remaining'],
  ['an approved lot past due', { dueDate: '2026-11-24', daysRemaining: -1, late: true, status: 'approved', approvedAt: '2026-11-25T09:30:00.000Z' },
    ['Planned25 Nov 2026', 'Supervisor job cardApproved 25 Nov 2026', 'Due date24 Nov 2026', 'DispatchNot connected'], 'Late, 1 day past due'],
  ['a lot due today', { dueDate: '2026-11-25', daysRemaining: 0 }, null, 'Due today'],
  ['no due date', { dueDate: null, dueDateSource: 'not_on_order', daysRemaining: null, late: null },
    ['Planned25 Nov 2026', 'Supervisor job cardApproval pending', 'Due dateNot recorded', 'DispatchNot connected'], null],
]) {
  test(`the delivery timeline shows ${name}`, async ({ page }) => {
    await mockApi(page, { page: pageBody(ready(PLAN), { delivery: ready({ ...DELIVERY, ...change }) }) });
    await open(page, '#/insights');
    const delivery = card(page, 'Delivery timeline');
    if (timeline) await expect(delivery.getByRole('listitem')).toHaveText(timeline);
    if (headline) await expect(delivery.locator('.in-due')).toHaveText(headline);
    else await expect(delivery).not.toContainText(/remaining|past due|Due today/);
    if (!change.late) await expect(delivery).not.toContainText('Late,');
  });
}

test('production planning keeps the server order, with status and late flag, and links to Planning', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  const planning = card(page, 'Production planning');
  await expect(planning.getByRole('listitem')).toHaveText([
    'LATEITEM700 boxes, planned 25 Nov 2026Due 5 Oct 2026Late, 51 days past dueApproved',
    'TODAYITEM800 boxes, planned 25 Nov 2026Due 25 Nov 2026Due todayApproval pending',
    'AAAITEM1 box, planned 25 Nov 2026Due date not recordedDraft',
  ]);
  await expect(planning.getByRole('link', { name: 'Open Planning' })).toHaveAttribute('href', '#/planning');
});

const RUNS = 'Planned lots by run date';
for (const theme of ['dark', 'light']) {
  test(`planned lots by run date shows the newest month as grouped bars with its totals, in the ${theme} theme`, async ({ page }) => {
    await mockApi(page);
    await open(page, '#/insights', theme);
    const runs = card(page, RUNS);
    await expect(runs.getByRole('list', { name: 'Bars' }).getByRole('listitem')).toHaveText(['Entered setup', 'Momentum setup']);
    await expect(runs.getByLabel('Month')).toHaveValue('2026-11');
    await expect(runs.getByLabel('Month').locator('option')).toHaveText(['November 2026', 'October 2026']);
    await expect(runs.locator('.in-run-total')).toHaveText('November 2026: 7 lots, 3,350 boxes. Predicted scrap 33.7 kg with the entered setup' +
      " and 31.9 kg with Momentum's. Predicted saving 1.8 kg, ₹96.");
    await expect(runs.getByRole('table', { name: 'Predicted scrap by run date, November 2026' }).getByRole('row'))
      .toHaveText(['Run dateLotsEntered setupMomentum setup', '6 Nov312.3 kg12 kg', '20 Nov421.4 kg19.9 kg']);
    const chart = runs.locator('.in-run-chart');
    await expect(chart.locator('.recharts-label')).toHaveText('Predicted scrap (kg)');
    await expect(chart.locator('.recharts-cartesian-axis-tick-value').filter({ hasText: / (Nov|Oct)$/ })).toHaveText(['6 Nov', '20 Nov']);
    // Two dates, two bars each; once the bars have grown, the entered bar on 20 Nov is the taller of its pair.
    for (const series of ['in-run-entered', 'in-run-momentum']) await expect(chart.locator(`.${series} path`)).toHaveCount(2);
    const height = (series, index) => chart.locator(`.${series} path`).nth(index).evaluate(bar => bar.getBoundingClientRect().height);
    await expect.poll(async () => (await height('in-run-entered', 1)) - (await height('in-run-momentum', 1))).toBeGreaterThan(1);
    const colours = await chart.evaluate(node => ['.in-run-entered path', '.in-run-momentum path']
      .map(selector => getComputedStyle(node.querySelector(selector)).fill));
    const tokens = await page.evaluate(() => ['--bar0', '--ac'].map(name => {
      const probe = document.createElement('i');
      probe.style.color = `var(${name})`;
      document.querySelector('.m').append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    }));
    expect(colours).toEqual(tokens);
    await expect(runs).not.toContainText(/modell?ed|demo|prototype|sample/i);
  });
}

test('the run-date month can be changed from the keyboard and the chart, table and totals follow', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  const runs = card(page, RUNS);
  await runs.getByLabel('Month').focus();
  // Typing picks an option on a closed select on every platform; arrow keys open the list on macOS.
  await page.keyboard.type('Oct');
  await expect(runs.getByLabel('Month')).toHaveValue('2026-10');
  await expect(runs.locator('.in-run-total')).toHaveText('October 2026: 2 lots, 600 boxes. Predicted scrap 6 kg with the entered setup' +
    " and 5.5 kg with Momentum's. Predicted saving 0.5 kg, ₹30.");
  await expect(runs.getByRole('table', { name: 'Predicted scrap by run date, October 2026' }).getByRole('row')).toHaveCount(2);
  await expect(runs.locator('.recharts-cartesian-axis-tick-value').filter({ hasText: / (Nov|Oct)$/ })).toHaveText(['30 Oct']);
});

test('the run-date chart is reached with Tab, shows a focus ring and reads each date with the arrow keys', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  const runs = card(page, RUNS);
  await runs.getByLabel('Month').focus();
  await page.keyboard.press('Tab');
  const surface = runs.locator('.recharts-surface');
  await expect(surface).toBeFocused();
  expect(await surface.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
  await page.keyboard.press('ArrowRight');
  await expect(runs.locator('.in-tip')).toHaveText('20 Nov, 4 lotsEntered setup 21.4 kgMomentum setup 19.9 kg');
  await page.keyboard.press('ArrowLeft');
  await expect(runs.locator('.in-tip')).toHaveText('6 Nov, 3 lotsEntered setup 12.3 kgMomentum setup 12 kg');
});

test('one month has no month selector', async ({ page }) => {
  await mockApi(page, { runDates: runDatesBody(ready({ days: RUN_DATES.days.slice(0, 2) })) });
  await open(page, '#/insights');
  await expect(card(page, RUNS).locator('.in-run-total')).toContainText('November 2026: 7 lots');
  await expect(card(page, RUNS).getByLabel('Month')).toHaveCount(0);
});

for (const [name, runDates, said, retry] of [
  ['no planned lot', empty('no_plan'), 'No lots are planned yet.', 0],
  ['a source that failed', unavailable(), 'The planned lots could not be read.', 1],
  ['no job-sheet storage', unavailable('not_configured'), 'Stored job sheets are not connected.', 0],
]) {
  test(`planned lots by run date with ${name} says so and shows no figure`, async ({ page }) => {
    const calls = await mockApi(page, { runDates: runDatesBody(runDates) });
    await open(page, '#/insights');
    const runs = card(page, RUNS);
    await expect(runs).toHaveText(`${RUNS}${said}${retry ? 'Retry' : ''}`);
    await expect(runs.locator('.recharts-surface')).toHaveCount(0);
    if (retry) {
      const before = calls.runDates;
      await runs.getByRole('button', { name: 'Retry, planned lots by run date' }).click();
      await expect.poll(() => calls.runDates).toBe(before + 1);
    }
  });
}

test('the run-date card fits at phone width in both themes', async ({ page }) => {
  await mockApi(page);
  for (const theme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('about:blank');
    await page.goto('/app/#/insights');
    const runs = card(page, RUNS);
    await expect(runs.locator('.in-run-entered path')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme).toBeLessThanOrEqual(375);
    for (const part of [runs, runs.locator('.recharts-surface'), runs.locator('.in-run-total'), runs.getByLabel('Month')]) {
      const box = await part.boundingBox();
      expect(box.x, theme).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, theme).toBeLessThanOrEqual(375);
    }
  }
});

test('connected cards sit above the section for what is not connected', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  const top = async locator => (await locator.boundingBox()).y;
  const heading = await top(page.getByRole('heading', { name: 'Not connected yet' }));
  for (const name of [...CARDS, RUNS]) expect(await top(card(page, name)), name).toBeLessThan(heading);
  expect(await top(card(page, 'Capacity'))).toBeGreaterThan(heading);
});

const SECTION_NAMES = ['history', 'jobCard', 'delivery', 'planning'];
for (const [name, section, said] of [
  ['empty', { history: empty('no_history'), jobCard: empty('no_approved_plan'), delivery: empty('no_plan'), planning: empty('no_plan') },
    ['The lot history has no lots from May to November.', 'The lot history has no lots from May to November.', 'No approved job card yet.', 'No planned lot yet.', 'No planned lot yet.']],
  ['unavailable', Object.fromEntries(SECTION_NAMES.map(key => [key, unavailable()])),
    ['The lot history could not be read.', 'The lot history could not be read.', 'The job card PDF could not be read.', 'The delivery dates could not be read.', 'The planned lots could not be read.']],
]) {
  test(`${name} sections say so on their own cards, with no figure`, async ({ page }) => {
    await mockApi(page, { page: pageBody(ready(PLAN), section) });
    await open(page, '#/insights');
    for (const [index, title] of CARDS.entries()) {
      await expect(card(page, title)).toContainText(said[index]);
      await expect(card(page, title)).not.toContainText(/\d/);
      await expect(card(page, title).getByRole('button', { name: /^Retry/ })).toHaveCount(name === 'unavailable' ? 1 : 0);
    }
    await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
  });
}

const suite = (id, status, total = null, passed = null, failed = null, skipped = null) => ({ id, status, total, passed, failed, skipped });
const CHECKS = { testedCommit: 'abc1234'.padEnd(40, '0'), testedAt: '2026-11-24T20:00:00.000Z', suites: [
  suite('unit', 'passed', 1203, 1201, 0, 2), suite('evals_offline', 'failed', 57, 54, 3, 0),
  suite('browser', 'not_run'), suite('web_build', 'passed'),
] };
const PHOTOS = { testedCommit: CHECKS.testedCommit, ranAt: '2026-11-24T20:00:00.000Z', model: 'gemini-test-model', total: 10, matched: 6, mismatched: 3, failed: 1 };

for (const theme of ['dark', 'light']) {
  test(`the release evidence cards show the recorded run and its limits in the ${theme} theme`, async ({ page }) => {
    await mockApi(page, { page: pageBody(ready(PLAN), { softwareChecks: ready(CHECKS), photoAccuracy: ready(PHOTOS) }) });
    await open(page, '#/insights', theme);
    const checks = card(page, 'Software checks');
    await expect(checks.getByRole('listitem')).toHaveText(['Unit tests1,201 of 1,203 passed, 2 skipped',
      'Offline evals54 of 57 passed, 3 failed', 'Browser testsNot run', 'Web buildPassed']);
    // 20:00 UTC on 24 November is 25 November at the plant.
    await expect(checks).toContainText('Run 25 Nov 2026 on commit abc1234. Software tests, not plant validation.');
    await expect(card(page, 'Photo diagnosis')).toHaveText('Photo diagnosis6 of 10labels matched on the approved photos1 call returned no result' +
      'Run 25 Nov 2026 with gemini-test-model. Ten photos are too few to call it accurate.');
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(checks.getByRole('listitem').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    for (const title of ['Software checks', 'Photo diagnosis']) {
      const box = await card(page, title).boundingBox();
      expect(box.x + box.width, title).toBeLessThanOrEqual(375);
    }
  });
}

test('a release evidence card that could not be read offers Retry and shows no figure', async ({ page }) => {
  await mockApi(page, { page: pageBody(ready(PLAN), { softwareChecks: unavailable(), photoAccuracy: unavailable() }) });
  await open(page, '#/insights');
  for (const [title, said] of [['Software checks', 'The test run could not be read.'], ['Photo diagnosis', 'The photo run could not be read.']]) {
    await expect(card(page, title)).toContainText(said);
    await expect(card(page, title)).not.toContainText(/\d/);
    await expect(card(page, title).getByRole('button', { name: /^Retry/ })).toHaveCount(1);
  }
});

test('a card that is not configured says job card storage is not connected', async ({ page }) => {
  await mockApi(page, { page: pageBody(ready(PLAN), { jobCard: unavailable('not_configured') }) });
  await open(page, '#/insights');
  await expect(card(page, 'Approved job card')).toContainText('Job card storage is not connected.');
  await expect(card(page, 'Approved job card').getByRole('button')).toHaveCount(0);
});

test('Retry on a failed section reads the page again', async ({ page }) => {
  const overrides = { page: pageBody(ready(PLAN), { history: unavailable() }) };
  const calls = await mockApi(page, overrides);
  await open(page, '#/insights');
  const retry = page.getByRole('button', { name: 'Retry, throughput' });
  await expect(retry).toBeVisible();
  delete overrides.page;
  const before = calls.page;
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Throughput')).toContainText('15,400 boxes');
  expect(calls.page).toBe(before + 1);
});

test('Ask Insights opens the Arc panel instead of a separate chat', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  await page.getByRole('button', { name: 'Ask Insights' }).click();
  await expect(page.getByRole('dialog', { name: 'Arc by Momentum' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close Arc by Momentum' })).toBeVisible();
});

// ARC-FIN-UX-20: the savings card is titled "Advised savings" and says the savings are predicted before production.
test('the advised savings card says savings are predicted and lists what confirms them at the plant', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  const card = page.getByRole('region', { name: 'Advised savings', exact: true });
  await expect(card).toContainText('Savings on this page are predicted for each lot before production. Plant records confirm the results after the run.');
  await expect(card.getByRole('heading', { name: 'To confirm results at the plant' })).toBeVisible();
  await expect(card.getByRole('listitem')).toHaveText([
    'Plant outcomes recorded for each lot', 'An approved comparison across similar production runs', 'A line and a time window agreed with the plant',
  ]);
  await expect(page.getByRole('region', { name: /Measured savings/ })).toHaveCount(0);
  await expect(card).not.toContainText(/modeled|measured/i);
});

// ARC-FIN-UX-20: both reading panels carry three or four useful lines, grouped at the top with no wide gaps.
for (const width of [1440, 375]) {
  test(`the two reading panels are filled and tight at ${width} px`, async ({ page }) => {
    await mockApi(page);
    await open(page, '#/insights');
    await page.setViewportSize({ width, height: 900 });
    const chart = page.getByRole('region', { name: 'Reading this chart' }).getByRole('listitem');
    await expect(chart).toHaveText([
      'Fit score (R²): 1 is perfect, 0 is no better than guessing the average, below 0 is worse.',
      'Each dot is one model, scored on 150 test lots from September 2026.',
      'Further right is better. Scores outside 0 to 0.8 sit at the nearest end.',
      'Crack is −0.06. Low confidence, not counted in the totals.',
    ]);
    const reading = page.getByRole('region', { name: 'Reading attribution' }).getByRole('listitem');
    await expect(reading).toHaveText([
      'Lot TESTITEM1 on the advised setup. Warp is predicted at 1.7%, against 1.5% for a typical lot.',
      'Each bar is how many percentage points one input adds to or takes from that rate.',
      'Positive values, to the right, raise the predicted rate. Negative values, to the left, lower it.',
      'What the model used, not what caused it.',
    ]);
    await page.getByRole('region', { name: 'What moved the estimate' }).getByRole('button', { name: 'Delamination' }).click();
    await expect(reading.first()).toContainText('Delamination is predicted at');
    for (const items of [chart, reading]) {
      const gaps = await items.evaluateAll(nodes => nodes.slice(1).map((node, index) =>
        node.getBoundingClientRect().top - nodes[index].getBoundingClientRect().bottom));
      for (const gap of gaps) expect(gap).toBeLessThanOrEqual(2);
      const heights = await items.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
      for (const height of heights) expect(height).toBeLessThan(width === 375 ? 120 : 80);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('the pause control stops the Insights animation and is announced', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  const pause = page.getByRole('button', { name: 'Pause or resume' });
  await pause.focus();
  await page.keyboard.press('Enter');
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.in-mo')).toHaveClass(/paused/);
});

for (const theme of ['dark', 'light']) {
  test(`the conveyor schematic sits clear of its text at phone width in the ${theme} theme`, async ({ page }) => {
    await mockApi(page);
    await open(page, '#/insights', theme);
    const scene = page.locator('.in-mo');
    const boxes = async () => Promise.all([scene, scene.locator('.in-stage'), scene.getByRole('button', { name: 'Pause or resume' })]
      .map(part => part.boundingBox()));

    // At desktop width the drawing still fills the card, behind the text.
    const [card, stage] = await boxes();
    expect(Math.abs(stage.width - card.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(stage.height - card.height)).toBeLessThanOrEqual(2);

    await page.setViewportSize({ width: 375, height: 800 });
    const [phoneCard, phoneStage, pause] = await boxes();
    expect(phoneStage.y).toBeGreaterThanOrEqual(pause.y + pause.height);
    expect(phoneStage.y + phoneStage.height).toBeLessThanOrEqual(phoneCard.y + phoneCard.height + 1);
    // The machine, from x 294 of the 768 wide view, starts at the card's left edge and ends inside it.
    const scale = phoneStage.width / 768;
    expect(Math.abs(phoneStage.x + 294 * scale - phoneCard.x)).toBeLessThanOrEqual(2);
    expect(phoneStage.x + 766 * scale).toBeLessThanOrEqual(phoneCard.x + phoneCard.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

test('Home shows conditions as entered, not confirmed, when the record says so', async ({ page }) => {
  const unconfirmed = structuredClone(JOB);
  unconfirmed.jobSheet.conditions.supervisorConfirmed = false;
  await mockApi(page, { job: json(200, unconfirmed) });
  await open(page, '#/home');
  const steps = page.getByRole('region', { name: 'Latest run steps' });
  await expect(steps.getByRole('listitem').nth(2)).toHaveText('Not done: Conditions confirmedEntered, not confirmed');
  await expect(page.locator('main').getByText('Humidity 55% entered. Paper moisture 8.1%.')).toBeVisible();
});

test('Home shows no figures from a job record that belongs to another lot', async ({ page }) => {
  const other = structuredClone(JOB);
  other.jobSheet.jobId = 'JOB-TEST-9999';
  await mockApi(page, { job: json(200, other) });
  await open(page, '#/home');
  await expect(page.locator('main').getByText('Its scrap figures open in the session that planned it.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('70.2');
  await expect(page.locator('main')).not.toContainText('Recycled 5-ply');
  await expect(page.getByRole('region', { name: 'Latest run steps' }).getByRole('listitem').nth(2)).toHaveText('Not done: Conditions confirmedNot known here');
});

// 720 px wide is the 1440 px design at 200% zoom.
for (const hash of ['#/home', '#/insights']) {
  test(`${hash} fits at phone width and at 200% zoom, with nothing scrolling sideways inside main`, async ({ page }) => {
    await mockApi(page);
    for (const width of [375, 720]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto('about:blank');
      await page.goto('/app/' + hash);
      await expect(page.locator('main .cd').first()).toBeVisible();
      await expect(page.locator('main').getByText(hash === '#/home' ? 'TESTITEM1' : '₹3,075').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      // Text kept only for screen readers is clipped on purpose, and shapes inside an SVG are
      // clipped by the SVG's own box, which is checked; both are left out.
      const wide = await page.locator('main').evaluate((main, limit) => [main, ...main.querySelectorAll('*')]
        .filter(element => !(element instanceof SVGElement && element.ownerSVGElement))
        .filter(element => {
          for (let node = element; node && node !== main.parentElement; node = node.parentElement) {
            if (getComputedStyle(node).clip.startsWith('rect')) return false;
          }
          return true;
        })
        .filter(element => element.scrollWidth > element.clientWidth + 1 || element.getBoundingClientRect().right > limit + 1)
        .map(element => `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''} ${element.scrollWidth}/${element.clientWidth}`), width);
      expect(wide, `${hash} at ${width} px`).toEqual([]);
    }
  });
}

test('the lot cards say they are reading, then show the plan', async ({ page }) => {
  let release;
  await mockApi(page, { pageGate: new Promise(resolve => { release = resolve; }) });
  await open(page, '#/insights');
  for (const name of LOT_CARDS) await expect(lotCard(page, name)).toContainText('Reading the lot…');
  await expect(page.locator('main')).not.toContainText('₹');
  release();
  await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
});

test('an account with no planned lot gets an empty state with no figure, and a way to start one', async ({ page }) => {
  await mockApi(page, { page: pageBody({ status: 'empty', reason: 'no_plan' }) });
  await open(page, '#/insights');
  for (const name of LOT_CARDS) {
    await expect(lotCard(page, name)).toContainText('No planned lot yet.');
    await expect(lotCard(page, name)).not.toContainText(/\d/);
    await expect(lotCard(page, name).getByRole('link', { name: /^Start a lot/ })).toHaveAttribute('href', '#/new-lot/order');
  }
});

for (const [source, answer] of [
  ['the section is unavailable', pageBody({ status: 'unavailable', reason: 'source_failed' })],
  ['the request fails', DOWN],
  ['the response has no sections', json(200, { ok: true })],
]) {
  test(`when ${source}, the lot cards say so and Retry reads the page again from the keyboard`, async ({ page }) => {
    const overrides = { page: answer };
    const calls = await mockApi(page, overrides);
    await open(page, '#/insights');
    for (const name of LOT_CARDS) await expect(lotCard(page, name)).toContainText('The lot could not be read.');
    await expect(page.locator('main')).not.toContainText('No planned lot yet.');
    delete overrides.page;
    const before = calls.page;
    await page.getByRole('button', { name: 'Retry, advised saving' }).focus();
    await page.keyboard.press('Enter');
    await expect(lotCard(page, 'Advised saving')).toContainText('₹435');
    expect(calls.page).toBe(before + 1);
  });
}

test('a costlier plan is shown with a true minus sign and the stored trade-off', async ({ page }) => {
  const plan = structuredClone(PLAN);
  plan.recommended.risk.scrapKg = 75.4;
  plan.savings = { kg: -5.2, amount: -260, currency: 'INR' };
  const job = structuredClone(JOB);
  job.jobSheet.recommended.risk.ratesPct.STRENGTH = 0.878;
  await mockApi(page, { page: pageBody({ status: 'ready', data: plan }), job: json(200, job) });
  await open(page, '#/insights');
  await expect(lotCard(page, 'Advised saving').locator('.n')).toHaveText('\u2212₹260');
  await expect(lotCard(page, 'Advised saving')).toContainText('Higher predicted cost than the entered plan');
  await expect(lotCard(page, 'Predicted scrap')).toContainText('Up from 70.2 kg');
  // The cost still falls in the job record, so the line says both.
  await expect(lotCard(page, 'Two settings changed')).toContainText('Predicted. Strength risk goes from 0.8% to 0.878%. Total cost still falls.');
});

test('a plan that changes nothing shows 0 of 7 and keeps the entered settings', async ({ page }) => {
  const plan = { ...structuredClone(PLAN), changes: [], recommended: PLAN.baseline, savings: { kg: 0, amount: 0, currency: 'INR' } };
  await mockApi(page, { page: pageBody({ status: 'ready', data: plan }) });
  await open(page, '#/insights');
  await expect(lotCard(page, 'Changed settings')).toContainText('0of 7');
  await expect(lotCard(page, 'Predicted scrap')).toContainText('Same as the entered plan');
  await expect(lotCard(page, 'No settings changed')).toContainText('The entered settings are kept.');
});

for (const [source, answer] of [
  ['cannot be read', DOWN],
  ['belongs to another job', json(200, { ...JOB, jobSheet: { ...JOB.jobSheet, jobId: 'JOB-TEST-9999' } })],
]) {
  test(`when the job record ${source}, no trade-off is claimed and Retry reads it again`, async ({ page }) => {
    const overrides = { job: answer };
    await mockApi(page, overrides);
    await open(page, '#/insights');
    const settings = lotCard(page, 'Two settings changed');
    await expect(settings).toContainText('The trade-off could not be read.');
    await expect(settings).not.toContainText(/risk goes|rate rises/);
    await expect(settings).toContainText('160 → 168 °C');
    delete overrides.job;
    await settings.getByRole('button', { name: 'Retry, trade-off' }).click();
    await expect(settings).toContainText('No predicted defect rate rises.');
  });
}

// The second account's plan shares no figure with the first, so any of these on screen is a leak.
const OTHER_PLAN = {
  ...structuredClone(PLAN), jobId: 'JOB-TEST-0002', lotId: 'JOB-TEST-0002', orderId: 'OTHER-PO-7', itemCode: 'OTHERITEM', quantity: 2750,
  baseline: planSettings({ levers, risk: risk(40.8, {}) }), recommended: planSettings({ levers, risk: risk(33.1, {}) }),
  changes: [{ lever: 'dryingHours', from: 5, to: 6 }], savings: { kg: 7.7, amount: 385, currency: 'INR' },
};
const FIRST_FIGURES = /TESTITEM1|TEST-PO-1|900\s*boxes|70\.2|61\.5|₹435|₹3,510|₹3,075|160 → 168/;

for (const [name, second, expected] of [
  ['another plan', pageBody({ status: 'ready', data: OTHER_PLAN }), '2,750boxes'],
  ['no plan', pageBody({ status: 'empty', reason: 'no_plan' }), 'No planned lot yet.'],
  ['a failed read', DOWN, 'The lot could not be read.'],
]) {
  test(`nothing of one account's lot stays on screen for an account with ${name}`, async ({ page }) => {
    const overrides = {};
    await mockApi(page, overrides);
    await open(page, '#/insights');
    const main = page.locator('main');
    await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeAttached();

    let release;
    Object.assign(overrides, { page: second, pageGate: new Promise(resolve => { release = resolve; }), lots: json(200, { ok: true, lots: [], events: [] }) });
    await page.getByRole('link', { name: 'Insights', exact: true }).click();
    await expect(lotCard(page, 'Planned lot')).toContainText('Reading the lot…');
    const lotText = async () => (await Promise.all(LOT_CARDS.map(card => lotCard(page, card).innerText()))).join('\n');
    expect(await lotText()).not.toMatch(FIRST_FIGURES);
    release();
    await expect(lotCard(page, 'Planned lot')).toContainText(expected);
    expect(await lotText()).not.toMatch(FIRST_FIGURES);
    await expect(main).toContainText(expected);
  });
}

test('a lot planned while the page is open replaces the earlier figures, with none left while it loads', async ({ page }) => {
  const overrides = {};
  const calls = await mockApi(page, overrides);
  await open(page, '#/insights');
  await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
  const before = calls.page;

  let release;
  const later = structuredClone(LOTS);
  later.lots.unshift({ ...later.lots[0], lotId: 'JOB-TEST-0002', jobId: 'JOB-TEST-0002', updatedAt: '2026-11-25T11:00:00.000Z' });
  Object.assign(overrides, { lots: json(200, later), page: pageBody({ status: 'ready', data: OTHER_PLAN }), pageGate: new Promise(resolve => { release = resolve; }) });
  // The live stream reconnects by itself and delivers the newer lot.
  await expect(lotCard(page, 'Planned lot')).toContainText('Reading the lot…', { timeout: 10000 });
  await expect(lotCard(page, 'Advised saving')).not.toContainText('₹435');
  release();
  await expect(lotCard(page, 'Planned lot')).toContainText('2,750boxes');
  expect(calls.page).toBe(before + 1);
});

const NO_LOTS = json(200, { ok: true, lots: [], events: [] });
const held = () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  return { gate, release };
};
// The live stream reconnects by itself, which is how a changed lot list reaches the page.
const RECONNECT = { timeout: 10000 };

for (const [name, change] of [
  ['gains a newer update', lots => { lots[0].updatedAt = '2026-11-25T11:00:00.000Z'; }],
  ['loses a lot', lots => { lots.pop(); }],
]) {
  test(`a lot list that ${name} while the page is being read is read again`, async ({ page }) => {
    const first = held();
    const overrides = { pageGate: first.gate };
    const calls = await mockApi(page, overrides);
    await open(page, '#/insights');
    await expect.poll(() => calls.page).toBe(1);
    const later = structuredClone(LOTS);
    change(later.lots);
    Object.assign(overrides, { lots: json(200, later), page: pageBody(ready(OTHER_PLAN)), pageGate: undefined });
    await expect(lotCard(page, 'Planned lot')).toContainText('2,750boxes', RECONNECT);
    first.release();
    await expect(lotCard(page, 'Planned lot')).toContainText('2,750boxes');
    expect(calls.page).toBe(2);
  });
}

for (const [name, change] of [
  ['shrinks', lots => lots.slice(1)],
  ['empties', () => []],
  ['names other lots at the same times', lots => lots.map(lot => ({ ...lot, lotId: `${lot.lotId}-B`, jobId: `${lot.jobId}-B` }))],
]) {
  test(`the figures are read again when the lot list ${name}`, async ({ page }) => {
    const overrides = {};
    const calls = await mockApi(page, overrides);
    await open(page, '#/insights');
    await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
    const before = calls.page;
    Object.assign(overrides, { lots: json(200, { ...LOTS, lots: change(structuredClone(LOTS.lots)) }), page: pageBody(ready(OTHER_PLAN)) });
    await expect(lotCard(page, 'Planned lot')).toContainText('2,750boxes', RECONNECT);
    expect(calls.page).toBe(before + 1);
  });
}

test('coming back to the tab reads the figures again and drops the earlier ones at once', async ({ page }) => {
  const overrides = {};
  const calls = await mockApi(page, overrides);
  await open(page, '#/insights');
  await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
  const before = calls.page;
  const next = held();
  // Another account signed in elsewhere: the lot list here has not changed yet.
  Object.assign(overrides, { page: pageBody(ready(OTHER_PLAN)), pageGate: next.gate });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  for (const name of LOT_CARDS) await expect(lotCard(page, name)).toContainText('Reading the');
  await expect(page.locator('main')).not.toContainText(FIRST_FIGURES);
  next.release();
  await expect(lotCard(page, 'Planned lot')).toContainText('2,750boxes');
  expect(calls.page).toBe(before + 1);
});

test('a lot newer than a server clock that runs behind is read again once', async ({ page }) => {
  const first = held();
  const later = structuredClone(LOTS);
  later.lots[0].updatedAt = '2026-11-25T11:00:00.000Z';
  const overrides = { lots: json(200, later), pageGate: first.gate };
  const calls = await mockApi(page, overrides);
  await open(page, '#/insights');
  await expect.poll(() => calls.page).toBe(1);
  // The first list is on screen before the response that predates it.
  await page.waitForResponse('**/api/live', RECONNECT);
  first.release();
  await expect.poll(() => calls.page).toBe(2);
  // Long enough for the stream to reconnect with the same list.
  await page.waitForResponse('**/api/live', RECONNECT);
  await expect(lotCard(page, 'Planned lot')).toContainText('900boxes');
  expect(calls.page).toBe(2);
});

for (const theme of ['dark', 'light']) {
  test(`the low confidence note is not clipped at 1024 px in the ${theme} theme`, async ({ page }) => {
    await mockApi(page);
    await open(page, '#/insights', theme);
    await page.setViewportSize({ width: 1024, height: 800 });
    const fit = page.getByRole('region', { name: 'How well the five models hold up' });
    const note = fit.locator('.in-fit-note', { hasText: 'low confidence' });
    await expect(note).toBeVisible();
    const sizes = await note.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return { text: range.getBoundingClientRect().right, box: element.getBoundingClientRect().right, card: element.closest('.cd').getBoundingClientRect().right };
    });
    expect(sizes.text).toBeLessThanOrEqual(sizes.box + 0.5);
    expect(sizes.text).toBeLessThanOrEqual(sizes.card);
    // The scale stays under the tracks.
    const left = locator => locator.evaluate(element => { const box = element.getBoundingClientRect(); return [Math.round(box.left), Math.round(box.width)]; });
    expect(await left(fit.locator('.in-fit-scale'))).toEqual(await left(fit.locator('.in-fit-track').first()));
  });
}

test('the one sketch is announced as one, and Capacity claims no missing schedule', async ({ page }) => {
  await mockApi(page);
  await open(page, '#/insights');
  await expect(page.locator('main')).toContainText('A sketch only. It needs plant data.');
  const capacity = card(page, 'Capacity');
  await expect(capacity).toContainText('Machine availabilityNo feed');
  await expect(capacity).toContainText('Operator capacityNo feed');
  await expect(capacity).not.toContainText('Production schedule');
});

test('history that is not configured says it is not connected and offers no Retry', async ({ page }) => {
  await mockApi(page, { page: pageBody(ready(PLAN), { history: unavailable('not_configured') }) });
  await open(page, '#/insights');
  for (const name of ['Defect intelligence', 'Throughput']) {
    await expect(card(page, name)).toContainText('The lot history is not connected.');
    await expect(card(page, name)).not.toContainText('could not be read');
    await expect(card(page, name).getByRole('button')).toHaveCount(0);
  }
});

for (const [name, overrides, button, region] of [
  ['a page section', { page: pageBody(ready(PLAN), { history: unavailable() }) }, 'Retry, throughput', 'Throughput'],
  ['a lot tile', { page: DOWN }, 'Retry, advised saving', 'Advised saving'],
  ['attribution', { attribution: DOWN }, 'Retry, attribution', 'What moved the estimate'],
  ['the trade-off', { job: DOWN }, 'Retry, trade-off', 'Two settings changed'],
]) {
  test(`Retry on ${name} keeps keyboard focus on its card`, async ({ page }) => {
    await mockApi(page, overrides);
    await open(page, '#/insights');
    await page.getByRole('button', { name: button }).focus();
    delete overrides.page;
    delete overrides.attribution;
    delete overrides.job;
    await page.keyboard.press('Enter');
    // Exact, so the "Advised saving" tile is not confused with the "Advised savings" card.
    const target = page.getByRole('region', { name: region, exact: true });
    await expect(target.getByRole('button', { name: button })).toHaveCount(0);
    await expect(target).toBeFocused();
    await expect(target).toHaveCSS('outline-style', 'solid');
  });
}
const warnings = page => page.locator('main .in-tst');
const statusWith = changes => json(200, { ...STATUS, ...changes });

for (const hash of ['#/home', '#/insights']) {
  test(`${hash} warns about each model the status marks low confidence, for an account with no lots`, async ({ page }) => {
    // Warp is flagged only by the status, so the warning cannot come from a lot or a fixed name.
    await mockApi(page, { lots: NO_LOTS, status: statusWith({ modelUse: { ...STATUS.modelUse, WARP: 'advisory' } }) });
    await open(page, hash);
    await expect(warnings(page)).toHaveText(['Warp model: low confidenceSupervised use only.', 'Crack model: low confidenceSupervised use only.']);
    await page.getByRole('button', { name: 'Dismiss Warp notice' }).focus();
    await page.keyboard.press('Enter');
    await expect(warnings(page)).toHaveText(['Crack model: low confidenceSupervised use only.']);
  });

  test(`${hash} warns that the planner does not use a model the status marks abstain`, async ({ page }) => {
    await mockApi(page, { lots: NO_LOTS, status: statusWith({ modelUse: { ...STATUS.modelUse, PRINT: 'abstain' } }) });
    await open(page, hash);
    await expect(warnings(page)).toHaveText(['Crack model: low confidenceSupervised use only.', 'Print model: no estimateThe planner does not use it.']);
    await page.getByRole('button', { name: 'Dismiss Print notice' }).focus();
    await page.keyboard.press('Enter');
    await expect(warnings(page)).toHaveText(['Crack model: low confidenceSupervised use only.']);
  });

  test(`${hash} raises no warning when the status marks no model, whatever the lots say`, async ({ page }) => {
    await mockApi(page, { status: statusWith({ modelUse: { ...STATUS.modelUse, CRACK: 'optimizer' } }) });
    await open(page, hash);
    await expect(page.locator('main')).toContainText('0.41');
    await expect(warnings(page)).toHaveCount(0);
  });

  for (const [name, answer] of [['fails', DOWN], ['leaves out model use', statusWith({ modelUse: undefined })], ['lists no model', statusWith({ modelUse: {} })]]) {
    test(`${hash} says model status could not be read when the status ${name}`, async ({ page }) => {
      await mockApi(page, { lots: NO_LOTS, status: answer });
      await open(page, hash);
      await expect(warnings(page)).toHaveText(['Model status could not be readA low-confidence model may not be flagged.']);
    });
  }

  test(`${hash} asks for model status only after the demo session exists`, async ({ page }) => {
    await mockApi(page, { lots: NO_LOTS });
    let session = false;
    await page.route('**/api/auth/config', route => route.fulfill(json(200, { authorizationMode: 'HACKATHON_DEMO' })));
    await page.route('**/api/auth/demo-session', async route => {
      await new Promise(resolve => setTimeout(resolve, 300));
      session = true;
      return route.fulfill(json(200, { ok: true }));
    });
    // As the server does, a caller without a session gets no model use.
    await page.route('**/api/status', route => route.fulfill(session ? json(200, STATUS) : statusWith({ modelUse: undefined })));
    await open(page, hash);
    await expect(warnings(page)).toHaveText(['Crack model: low confidenceSupervised use only.']);
  });
}

test('the model chart names a model that has no recorded score', async ({ page }) => {
  const modelAcceptance = { ...STATUS.modelAcceptance, models: STATUS.modelAcceptance.models.filter(model => model.defect !== 'PRINT') };
  await mockApi(page, { status: statusWith({ modelAcceptance }) });
  await open(page, '#/insights');
  const fit = page.getByRole('region', { name: 'How well the five models hold up' });
  await expect(fit.getByRole('listitem')).toHaveCount(4);
  await expect(fit).toContainText('No score is recorded for Print.');
});
