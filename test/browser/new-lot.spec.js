import { expect, test } from '@playwright/test';

// Every backend call this spec makes is answered here, so it stays off the per-IP API limit the
// other specs share. Values are test fixtures shaped like the real responses, not plant figures.
const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const SESSION = 'a'.repeat(32);
const LOT_ID = `LOT-HACK-${SESSION}-${'b'.repeat(12)}`;
const JOB_ID = `JOB-HACK-${SESSION}-${'c'.repeat(40)}`;
// The plan and the read-back carry different fingerprints, so a test can tell which one approval sends.
const FINGERPRINT = 'd'.repeat(64);
const READ_BACK_FINGERPRINT = 'f'.repeat(64);
const REVIEW_ID = '0b9a4c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d';

const PROFILE = {
  orderId: 'TEST-CLA/PO/2026/1047', itemCode: 'PKBX0041', customerId: 'CL-A', boxStyle: 'RSC', lengthMm: 400, widthMm: 300, heightMm: 250,
  ply: 5, fluteProfile: 'BC', topLinerGsm: 180, fluteGsm: 140, innerLinerGsm: 150, linerBf: 22, paperType: 'RECYCLED', paperSupplier: 'SUP-D',
  inkColors: 2, inkCoveragePct: 30, quantity: 1300,
};
const EXTRACTION = {
  ok: true, agent: 'extractOrder', source: 'vertex-gemini', isRealModelPrediction: true,
  reviewId: REVIEW_ID, reviewFingerprint: 'e'.repeat(64), missingFields: [], needsClarification: false,
  purchaseOrderDocument: { poNumber: 'CLA/PO/2026/1047', buyer: 'Client A' },
  lines: [{ lineIndex: 0, sourcePage: 1, extractedItemCode: 'PKBX0041', quantity: 1300, status: 'MATCHED', catalogStatus: 'MATCHED', candidates: [], resolvedItemCode: 'PKBX0041',
    orderProfile: { ply: 5, fluteProfile: 'BC', boxStyle: 'RSC', lengthMm: 400, widthMm: 300, heightMm: 250 } }],
};
const TARGET_USE = {
  WARP: { useClass: 'optimizer', reason: 'Counted.' }, DELAM: { useClass: 'optimizer', reason: 'Counted.' }, STRENGTH: { useClass: 'optimizer', reason: 'Counted.' },
  PRINT: { useClass: 'optimizer', reason: 'Counted.' }, CRACK: { useClass: 'advisory', reason: 'Low confidence.' },
};
const LEVERS = { sfSpeedMpm: 48, rollTempC: 162, gumApplication: 'HIGH', gumViscositySec: 32, pastingPressure: 'MED', dryingHours: 5, printSpeedSpm: 60 };
const BEST_LEVERS = { ...LEVERS, rollTempC: 170, gumApplication: 'MED' };
const BASE_RISK = { ratesPct: { WARP: 1.2, DELAM: 1.4, STRENGTH: 0.7, PRINT: 1.5, CRACK: 0.3 }, totalScrapPct: 4.8, totalScrapKg: 70.2, scrapCost: 3740, currency: 'INR', primaryDefect: 'PRINT', targetUse: TARGET_USE };
const BEST_RISK = { ratesPct: { WARP: 1.0, DELAM: 1.1, STRENGTH: 0.75, PRINT: 1.4, CRACK: 0.3 }, totalScrapPct: 4.25, totalScrapKg: 61.5, scrapCost: 3277, currency: 'INR', primaryDefect: 'PRINT', targetUse: TARGET_USE };
const CHANGES = [
  { lever: 'rollTempC', from: 162, to: 170, reason: 'Lower delamination.' },
  { lever: 'gumApplication', from: 'HIGH', to: 'MED', reason: 'Lower warp.' },
];
const CONDITIONS = { runDate: '2026-11-25', shift: 'DAY', ambientRhPct: 61, ambientTempC: 27.5, paperMoisturePct: 8.1 };
const OPTIMIZATION = { baseline: { levers: LEVERS, risk: BASE_RISK }, best: { levers: BEST_LEVERS, risk: BEST_RISK }, changes: CHANGES, savings: { kg: 8.7, inr: 463 }, modelPredicted: true };
const SHEET = {
  jobId: JOB_ID, status: 'DRAFT', order: { ...PROFILE, sourcePoNumber: 'CLA/PO/2026/1047', purchaseOrderLineIndex: 0 },
  conditions: { ...CONDITIONS, conditionSource: 'manual-entry', supervisorConfirmed: true },
  baseline: OPTIMIZATION.baseline, recommended: OPTIMIZATION.best, changes: CHANGES, savings: { kg: 8.7, inr: 463 },
  explanation: 'Stored explanation text.', evidence: [],
};
const REVISION = { lotId: LOT_ID, number: 1, fingerprint: FINGERPRINT, status: 'CURRENT' };
const READ_BACK_REVISION = { ...REVISION, fingerprint: READ_BACK_FINGERPRINT };
const PLAN = {
  ok: true, durable: true, jobId: JOB_ID, runId: 'run-1', completedStages: ['extractOrder', 'getConditions', 'predictRisk', 'optimizeLevers', 'findSimilarRuns', 'explainRisk', 'generateJobSheet'],
  orderProfile: PROFILE, conditions: { ...CONDITIONS, conditionSource: 'manual-entry', supervisorConfirmed: true },
  conditionSources: { ambientRhPct: 'weather', ambientTempC: 'plant', paperMoisturePct: 'plant' }, confidence: 'normal',
  prediction: BASE_RISK, humidityBand: { ambientRhPct: { low: 56, high: 66 }, ratesPct: { PRINT: { low: 1.3, high: 1.7 } } },
  optimization: OPTIMIZATION, evidence: [], explanation: 'Stored explanation text.', jobSheet: SHEET, revision: REVISION,
};
const STATUS = { ok: true, modelAcceptance: { status: 'accepted', models: [
  { defect: 'WARP', r2: 0.4682, sampleCount: 219 }, { defect: 'DELAM', r2: 0.5194, sampleCount: 219 }, { defect: 'STRENGTH', r2: 0.388, sampleCount: 219 },
  { defect: 'PRINT', r2: 0.6404, sampleCount: 219 }, { defect: 'CRACK', r2: 0.1081, sampleCount: 219 },
] } };

/**
 * Answers the routes the New Lot pages call. `overrides` replaces a route's reply by path key,
 * and every request is recorded so a test can check what was sent.
 */
async function mockBackend(page, overrides = {}) {
  const calls = [];
  await page.route('**/*', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const method = request.method();
    const key = `${method} ${pathname.replace(JOB_ID, ':job').replace(LOT_ID, ':lot')}`;
    const known = [
      'GET /api/auth/config', 'GET /api/status', 'POST /orders/extract', 'GET /conditions/weather', 'GET /conditions/current', 'POST /jobs',
      'GET /jobs/:job', 'POST /jobs/:job/approve', 'GET /lots/:lot', 'PUT /lots/:lot/conditions', 'POST /risk/explanation',
    ];
    if (pathname.startsWith('/samples/')) return route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 test' });
    if (pathname.startsWith('/api/') && !known.includes(key)) return route.fulfill(json(404, { ok: false, error: { code: 'ARC_NOT_ENABLED', message: 'Arc is not enabled.' } }));
    if (!known.includes(key)) return route.fallback();
    calls.push({ key, headers: request.headers(), body: request.postData(), json: (() => { try { return request.postDataJSON(); } catch { return undefined; } })() });
    if (overrides[key]) return route.fulfill(typeof overrides[key] === 'function' ? overrides[key](calls) : overrides[key]);
    switch (key) {
      case 'GET /api/auth/config': return route.fulfill(json(200, { enabled: false, provider: 'firebase-google' }));
      case 'GET /api/status': return route.fulfill(json(200, STATUS));
      case 'POST /orders/extract': return route.fulfill(json(200, EXTRACTION));
      case 'GET /conditions/weather': return route.fulfill(json(200, { ok: true, source: 'google-maps-weather', ambientRhPct: 61, ambientTempC: 27.5, observedAt: '2026-11-25T08:30:00Z', location: 'Pune' }));
      case 'GET /conditions/current': return route.fulfill(json(200, { ok: true, agent: 'getConditions', source: 'simulated-sensor', isRealModelPrediction: false, data: CONDITIONS, sensorSource: 'simulated', provenance: { timestamp: '2026-11-20T06:00:00Z', freshness: 'stale' } }));
      case 'POST /jobs': return route.fulfill(json(200, PLAN));
      case 'GET /jobs/:job': return route.fulfill(json(200, { ok: true, jobSheet: SHEET, revision: READ_BACK_REVISION }));
      case 'POST /jobs/:job/approve': return route.fulfill(json(200, { ok: true, jobSheet: { ...SHEET, status: 'APPROVED', approvedAt: '2026-11-25T09:00:00Z', cardUri: 'gs://prepagent-hack-data/jobcards/test.pdf' } }));
      case 'GET /lots/:lot': return route.fulfill(json(200, { ok: true, lot: { lotId: LOT_ID, stage: 'conditions', currentRevision: 1, currentJobId: JOB_ID }, revision: { jobId: JOB_ID, number: 1, status: 'SUPERSEDED', supersededReason: { field: 'paperMoisturePct', from: 8.1, to: 9, provenance: 'operator_entry', byRole: 'Supervisor session' } } }));
      case 'PUT /lots/:lot/conditions': return route.fulfill(json(200, { ok: true, lot: { lotId: LOT_ID, stage: 'conditions' }, superseded: { jobId: JOB_ID, number: 1, reason: { field: 'paperMoisturePct' } } }));
      case 'POST /risk/explanation': return route.fulfill(json(200, { ok: true, source: 'bigquery-ml-and-gemini', explanation: 'Higher roll temperature lowers the delamination estimate. The model attribution is not proof of cause. Similar past lots ran at the same settings.', rows: [] }));
    }
  });
  return calls;
}

const filled = (overrides = {}) => ({
  file: { name: 'PO1_ClientA_single_B1047.pdf', size: 13, sample: 'PO1' },
  context: { orderId: 'TEST-CLA/PO/2026/1047', paperType: 'RECYCLED', paperSupplier: 'SUP-D' },
  extraction: EXTRACTION, lineIndex: 0, itemCode: 'PKBX0041', quantity: '1300', checks: [true, true, true], orderConfirmed: true,
  conditions: { ambientRhPct: '61', paperMoisturePct: '8.1', ambientTempC: '27.5', runDate: '2026-11-25', shift: 'DAY' },
  sources: { ambientRhPct: { kind: 'weather', observedAt: '2026-11-25T08:30:00Z', location: 'Pune' }, ambientTempC: { kind: 'weather', observedAt: '2026-11-25T08:30:00Z', location: 'Pune' } },
  levers: Object.fromEntries(Object.entries(LEVERS).map(([key, value]) => [key, String(value)])),
  lotId: LOT_ID, plannedInputs: undefined, plan: PLAN,
  ...overrides,
});

/** Opens a step with the lot state already saved in this tab, as after a reload. */
async function openStep(page, hash, state) {
  await page.goto('about:blank');
  if (state) {
    const saved = { ...state, plannedInputs: state.plan ? { conditions: state.conditions, levers: state.levers } : undefined };
    // Only the first load seeds the state, so a reload shows what the page saved itself.
    await page.addInitScript((value) => { if (!sessionStorage.getItem('momentum-new-lot')) sessionStorage.setItem('momentum-new-lot', value); }, JSON.stringify(saved));
  }
  await page.goto('/app/' + hash);
  await expect(page.getByRole('heading', { level: 1, name: 'New lot' })).toBeVisible();
}

const STEPS = [
  { hash: '#/new-lot/order', step: 'Order', marker: 'What we read from the order' },
  { hash: '#/new-lot/conditions', step: 'Conditions', marker: 'Planned machine settings' },
  { hash: '#/new-lot/settings', step: 'Settings and risk', marker: '2 of 7 settings change' },
  { hash: '#/new-lot/approve', step: 'Review and approve', marker: 'Supervisor decision' },
];

for (const theme of ['dark', 'light']) {
  test(`each New Lot step renders in the ${theme} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await mockBackend(page);
    for (const { hash, step, marker } of STEPS) {
      await openStep(page, hash, filled());
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('.m')).toHaveCSS('background-color', theme === 'dark' ? 'rgb(18, 21, 25)' : 'rgb(238, 240, 242)');
      await expect(page.getByRole('list', { name: 'New lot steps' }).locator('[aria-current="step"]')).toContainText(step);
      await expect(page.getByRole('heading', { name: marker })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Lot' })).not.toContainText('Modelled on our plant');
      const text = await page.locator('main').innerText();
      expect(text).not.toMatch(/synthetic/i);
      expect(text).not.toMatch(/pass level/i);
      expect(text).not.toMatch(/8,640/);
    }
  });
}

test('approved samples use one select and a dismissed notice stays in the header', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/order');
  const samples = page.getByRole('combobox', { name: 'Approved samples' });
  await expect(samples.getByRole('option')).toHaveText([
    'Choose an approved sample', 'PO1 Single line', 'PO2 Multi-line', 'PO3 Fitment', 'PO4 Review', 'PO5 Scan',
  ]);
  await expect(samples).toHaveCSS('appearance', 'none');
  await expect(samples).toHaveCSS('background-image', /svg/);
  await samples.selectOption('PO1');
  await expect(samples).toHaveValue('PO1');
  await page.getByRole('button', { name: 'Read order with Gemini' }).click();
  await page.getByRole('button', { name: 'Dismiss: Order read' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
  const bell = page.getByRole('button', { name: 'Notifications' });
  await bell.click();
  const history = page.getByRole('region', { name: 'Recent notifications' });
  await expect(history.getByText('Order read')).toBeVisible();
  await expect(history.getByText('Check each value, then confirm.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(history).toBeHidden();
  await expect(bell).toBeFocused();
});

for (const open of [false, true]) {
  test(`the order step ${open ? 'offers' : 'does not offer'} an upload of your own order when upload is ${open ? 'on' : 'off'}`, async ({ page }) => {
    await mockBackend(page, { 'GET /api/status': json(200, { ...STATUS, runtimeAvailability: open ? { orderUploadOpen: true } : {} }) });
    const status = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/status');
    await openStep(page, '#/new-lot/order');
    await status;
    const card = page.locator('.purchase-order');
    await expect(card).toContainText(open ? 'Pick a sample or upload an order.' : 'Pick an approved sample.');
    await expect(card.getByText('Uploaded orders share the daily photo upload limit, are deleted after 30 days and can be recovered for up to 7 more.')).toHaveCount(open ? 1 : 0);
  });
}

test('the manual route reads the order, plans the lot and approves through the backend commands', async ({ page }) => {
  const calls = await mockBackend(page);
  await openStep(page, '#/new-lot/order');
  await expect(page.locator('main')).not.toContainText(/Reads the file once|Not read|Missing/);

  await page.getByRole('combobox', { name: 'Approved samples' }).selectOption('PO1');
  await expect(page.getByLabel('Order ID')).toHaveValue('TEST-CLA/PO/2026/1047');
  await page.getByRole('button', { name: 'Read order with Gemini' }).click();
  await expect(page.getByText('Read from the order by Gemini.', { exact: false })).toBeVisible();
  const extract = calls.find((call) => call.key === 'POST /orders/extract');
  expect(extract.body).toContain('name="orderId"');
  expect(extract.body).toContain('TEST-CLA/PO/2026/1047');
  await expect(page.locator('.ci.ok')).toHaveCount(3);
  await expect(page.locator('.rd').filter({ hasText: 'Customer' })).toContainText('Client A');
  await expect(page.locator('.rd').filter({ hasText: 'Board' })).toContainText('5-ply, BC flute');
  await expect(page.locator('.rd').filter({ hasText: 'Board' })).toContainText('Catalog item PKBX0041');
  const read = page.getByRole('region', { name: 'What we read from the order' });
  await expect(read).not.toContainText(/From order|From catalog|Draft, not confirmed/);

  const confirm = page.getByRole('button', { name: 'Confirm order' });
  await expect(confirm).toBeDisabled();
  const review = page.getByRole('region', { name: 'Confirm the order' });
  await expect(review.getByRole('checkbox')).toHaveCount(1);
  await review.getByRole('checkbox', { name: 'I confirm the source line, quantity, and matching catalog item.' }).check();
  await confirm.click();

  await expect(page).toHaveURL(/#\/new-lot\/conditions$/);
  await expect(page.getByLabel('Humidity')).toHaveValue('61');
  await expect(page.locator('#nl-ambientRhPct-src')).toHaveText('');
  await expect(page.locator('main')).not.toContainText(/Weather record|Entered by operator/);
  await expect(page.getByRole('main').getByText('10 fields left to confirm')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Lot' })).toContainText('Operator: confirm 10 fields');
  await page.getByLabel('Paper moisture').fill('8.1');
  await page.getByLabel('Run date').fill('2026-11-25');
  const shift = page.getByLabel('Shift');
  await shift.focus();
  await expect(shift).toHaveCSS('outline-style', 'none');
  await expect(shift).toHaveCSS('background-image', /svg/);
  await shift.selectOption('DAY');
  for (const [label, value] of [['Single-facer speed', '48'], ['Roll temperature', '162'], ['Gum viscosity', '32'], ['Drying time', '5'], ['Print speed', '60']]) await page.getByLabel(label).fill(value);
  await page.getByLabel('Gum application').selectOption('HIGH');
  await page.getByLabel('Pasting pressure').selectOption('MED');
  await expect(page.getByText('All 12 fields entered.')).toBeVisible();
  await page.getByRole('button', { name: 'Plan this lot' }).click();

  await expect(page).toHaveURL(/#\/new-lot\/settings$/);
  const plan = calls.find((call) => call.key === 'POST /jobs');
  expect(plan.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  for (const [field, value] of [['reviewId', REVIEW_ID], ['confirmedSourceLine', 'true'], ['conditionsConfirmed', 'true'], ['confirmedItemCode', 'PKBX0041'], ['paperMoisturePct', '8.1'], ['gumApplication', 'HIGH']]) {
    expect(plan.body).toMatch(new RegExp(`name="${field}"\\r\\n\\r\\n${value}\\r\\n`));
  }
  await expect(page.locator('.kr').filter({ hasText: 'Scrap for this lot' })).toContainText('70.2');
  await expect(page.locator('.kr').filter({ hasText: 'Scrap for this lot' })).toContainText('61.5');
  await expect(page.getByText('Totals leave out Crease cracking: low confidence, not counted.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Model fit scores' })).toContainText('Low confidence, not counted');
  await expect(page.getByText('Scored on 219 test lots.')).toBeVisible();

  await page.getByRole('button', { name: 'Explain' }).click();
  await expect(page.getByText('Higher roll temperature lowers', { exact: false })).toBeVisible();
  await expect(page.locator('#nl-explanation').getByText('Written by Gemini from the model attribution', { exact: false })).toBeVisible();
  await expect(page.locator('#nl-explanation').getByText('Generated by Gemini')).toHaveCount(0);
  const explanation = calls.find((call) => call.key === 'POST /risk/explanation').json;
  expect(Object.keys(explanation.conditions).sort()).toEqual(['ambientRhPct', 'ambientTempC', 'paperMoisturePct', 'runDate', 'shift']);
  expect(explanation.optimization).toEqual(OPTIMIZATION);

  await page.getByRole('link', { name: 'Review job card' }).click();
  await expect(page).toHaveURL(/#\/new-lot\/approve$/);
  await expect(page.getByRole('main').getByText('Rev 1 is stored and read back.')).toBeVisible();
  const settings = page.getByRole('table', { name: 'Settings on the card' });
  await expect(settings.getByRole('row').filter({ hasText: 'Roll temperature' })).toContainText('was 162');
  await expect(settings.getByRole('row').filter({ hasText: 'Drying time' })).toContainText('Entered value');
  await expect(page.locator('main')).not.toContainText(/Draft, not approved|Changed|Card checked/);
  const approve = page.getByRole('button', { name: 'Approve Rev 1' });
  await expect(approve).toBeDisabled();
  await page.getByLabel('I reviewed the settings and limits on this card.').check();
  await approve.click();

  const sent = calls.filter((call) => call.key === 'POST /jobs/:job/approve');
  expect(sent).toHaveLength(1);
  expect(sent[0].json).toEqual({ reviewConfirmed: true, revisionFingerprint: READ_BACK_FINGERPRINT });
  await expect(page.getByRole('link', { name: 'Open the job card PDF' })).toHaveAttribute('href', `/jobs/${JOB_ID}/card.pdf?lang=en&currency=INR`);
  await expect(page.locator('section').filter({ hasText: 'Supervisor decision' }).first()).toContainText('No machine setting changes until someone acts on the card.');
  await expect(page.locator('main')).not.toContainText(/demo session|simulated/i);
});

test('Approve stays disabled until the box is ticked, and nothing is sent before then', async ({ page }) => {
  const calls = await mockBackend(page);
  await openStep(page, '#/new-lot/approve', filled());
  const approve = page.getByRole('button', { name: 'Approve Rev 1' });
  const box = page.getByLabel('I reviewed the settings and limits on this card.');
  await expect(box).toBeEnabled();
  await expect(approve).toBeDisabled();
  await approve.click({ force: true });
  await box.check();
  await expect(approve).toBeEnabled();
  await box.uncheck();
  await expect(approve).toBeDisabled();
  expect(calls.filter((call) => call.key === 'POST /jobs/:job/approve')).toHaveLength(0);
  await expect(page.getByText('Approving saves the job card and its PDF. No machine setting changes.')).toBeVisible();
});

test('the plan names the readings the values were filled from, and drops the claim for an edited value', async ({ page }) => {
  const calls = await mockBackend(page);
  const weather = { kind: 'weather', observedAt: '2026-11-25T08:30:00Z', observationId: '11111111-2222-4333-8444-555555555555', location: 'Pune' };
  await openStep(page, '#/new-lot/conditions', filled({
    plan: undefined,
    sources: { ambientRhPct: weather, ambientTempC: weather, paperMoisturePct: { kind: 'dataset', simulated: true, recordedAt: '2026-11-20T06:00:00Z', readingId: 'READ-1' } },
  }));
  await page.getByRole('textbox', { name: 'Humidity' }).fill('58');
  await page.getByRole('button', { name: /^Plan/ }).click();
  await expect.poll(() => calls.some((call) => call.key === 'POST /jobs')).toBe(true);
  const body = calls.find((call) => call.key === 'POST /jobs').body;
  expect(body).toContain('name="ambientTempCObservationId"\r\n\r\n11111111-2222-4333-8444-555555555555');
  expect(body).toContain('name="paperMoisturePctReadingId"\r\n\r\nREAD-1');
  expect(body).not.toContain('ambientRhPctObservationId');
});

test('values filled by the weather and plant reading buttons are planned with their reading IDs', async ({ page }) => {
  const observationId = '11111111-2222-4333-8444-555555555555';
  const weather = { ok: true, source: 'google-maps-weather', ambientRhPct: 61, ambientTempC: 27.5, observedAt: '2026-11-25T08:30:00Z', observationId, location: 'Pune' };
  const reading = { ok: true, agent: 'getConditions', source: 'simulated-sensor', isRealModelPrediction: false, data: CONDITIONS, sensorSource: 'simulated', provenance: { readingId: 'READ-1', timestamp: '2026-11-20T06:00:00Z', freshness: 'stale' } };
  const calls = await mockBackend(page, { 'GET /conditions/weather': json(200, weather), 'GET /conditions/current': json(200, reading) });
  const planned = async (count) => {
    await page.getByRole('button', { name: 'Plan this lot' }).click();
    await expect.poll(() => calls.filter((call) => call.key === 'POST /jobs').length).toBe(count);
    return calls.filter((call) => call.key === 'POST /jobs').at(-1).body;
  };
  await openStep(page, '#/new-lot/conditions', filled({ plan: undefined, sources: {} }));
  await page.getByRole('button', { name: 'Use weather record' }).click();
  await expect(page.getByRole('button', { name: 'Use weather record' })).toBeEnabled();
  expect(await planned(1)).toContain(`name="ambientRhPctObservationId"\r\n\r\n${observationId}`);
  await page.goto('/app/#/new-lot/conditions');
  await page.getByRole('button', { name: 'Use last dataset value' }).click();
  await expect(page.getByRole('button', { name: 'Use last dataset value' })).toBeEnabled();
  const body = await planned(2);
  expect(body).toContain('name="paperMoisturePctReadingId"\r\n\r\nREAD-1');
  expect(body).not.toContain('ObservationId');
});

test('a card stored without sources says they were not recorded', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/approve', filled());
  await expect(page.locator('main')).toContainText('Humidity 61% (source not recorded), temperature 27.5 °C (source not recorded), moisture 8.1% (source not recorded).');
});

test('the card words each condition from the source stored on the job', async ({ page }) => {
  const entry = (field, label) => ({ field, label, provenance: 'operator_entry' });
  const sheet = { ...SHEET, conditions: { ...SHEET.conditions, conditionProvenance: [
    entry('ambientRhPct', 'Public weather record, not a plant sensor'), entry('ambientTempC', 'Confirmed by operator'), entry('paperMoisturePct', 'Example value'),
  ] } };
  await mockBackend(page, { 'GET /jobs/:job': json(200, { ok: true, jobSheet: sheet, revision: READ_BACK_REVISION }) });
  await openStep(page, '#/new-lot/approve', filled({ plan: { ...PLAN, jobSheet: sheet } }));
  await expect(page.locator('main')).toContainText('Humidity 61% (public weather record, not a plant sensor), temperature 27.5 °C (confirmed by operator), moisture 8.1% (example value).');
});

test('the explanation says Gemini did not write it when the response says so', async ({ page }) => {
  await mockBackend(page, { 'POST /risk/explanation': json(200, { ok: true, source: 'bigquery-ml-attribution-summary', explanation: 'Roll temperature has the largest attribution. Gum application is next. Drying time is third.', rows: [] }) });
  await openStep(page, '#/new-lot/settings', filled());
  await page.getByRole('button', { name: 'Explain' }).click();
  await expect(page.getByText('Roll temperature has the largest attribution.', { exact: false })).toBeVisible();
  await expect(page.getByText('Gemini did not write this text.', { exact: false })).toBeVisible();
  await expect(page.locator('#nl-explanation').getByText('Generated by Gemini')).toHaveCount(0);
});

const OTHER_LOT = () => filled({ lotId: undefined, plan: undefined, itemCode: 'PKBX0089', quantity: '6000', approved: undefined });

test('a card opened by its ID shows that stored card, approves it and leaves the lot in progress alone', async ({ page }) => {
  const calls = await mockBackend(page);
  await openStep(page, '#/new-lot/order', OTHER_LOT());
  await page.goto(`/app/#/new-lot/approve?job=${JOB_ID}`);
  await expect(page.getByRole('heading', { name: 'Job card, PKBX0041, Rev 1' })).toBeVisible();
  const approve = page.getByRole('button', { name: 'Approve Rev 1' });
  await expect(approve).toBeDisabled();
  await page.getByLabel('I reviewed the settings and limits on this card.').check();
  await approve.click();
  await expect(page.getByRole('link', { name: 'Open the job card PDF' })).toBeVisible();
  const sent = calls.find((call) => call.key === 'POST /jobs/:job/approve');
  expect(sent.json).toEqual({ reviewConfirmed: true, revisionFingerprint: READ_BACK_FINGERPRINT });
  const kept = await page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot')));
  expect([kept.itemCode, kept.quantity, kept.approved, kept.plan]).toEqual(['PKBX0089', '6000', undefined, undefined]);
});

test('a card opened by its ID that cannot be read says why and offers no approval', async ({ page }) => {
  await mockBackend(page, { 'GET /jobs/:job': json(404, { ok: false, error: { code: 'NOT_FOUND', message: 'The job sheet was not found.' } }) });
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, OTHER_LOT());
  await expect(page.getByRole('alert')).toHaveText('The job sheet was not found.');
  await expect(page.getByRole('button', { name: /Approve/ })).toHaveCount(0);
});

test('a replaced card opened by its ID cannot be approved', async ({ page }) => {
  await mockBackend(page, { 'GET /jobs/:job': json(200, { ok: true, jobSheet: SHEET, revision: { ...REVISION, status: 'SUPERSEDED' } }) });
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, OTHER_LOT());
  await expect(page.getByRole('heading', { name: 'This draft was replaced' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Approve/ })).toHaveCount(0);
});

test('the approval page follows a change of card in the address and returns to the lot in this tab', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, OTHER_LOT());
  await expect(page.getByRole('heading', { name: 'Job card, PKBX0041, Rev 1' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/new-lot/approve'; });
  await expect(page.getByRole('heading', { name: 'No draft yet' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Job card, PKBX0041, Rev 1' })).toBeVisible();
});

test('a card opened by its ID that the guard refuses as replaced cannot be approved again', async ({ page }) => {
  await mockBackend(page, { 'POST /jobs/:job/approve': json(409, { ok: false, error: { code: 'REVISION_SUPERSEDED', message: 'Replaced.' } }) });
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, OTHER_LOT());
  await page.getByLabel('I reviewed the settings and limits on this card.').check();
  await page.getByRole('button', { name: 'Approve Rev 1' }).click();
  await expect(page.getByRole('heading', { name: 'This draft was replaced' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Approve/ })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot')).stale)).toBeUndefined();
});

test('a card that is being approved elsewhere offers no second approval', async ({ page }) => {
  await mockBackend(page, { 'GET /jobs/:job': json(200, { ok: true, jobSheet: SHEET, revision: { ...REVISION, status: 'APPROVING' } }) });
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, OTHER_LOT());
  await expect(page.getByRole('heading', { name: 'Job card, PKBX0041, Rev 1' })).toBeVisible();
  await expect(page.getByLabel('I reviewed the settings and limits on this card.')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Approve Rev 1' })).toBeDisabled();
});

test('the address of the lot in this tab approves that lot, not a separate copy', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, filled());
  await page.getByLabel('I reviewed the settings and limits on this card.').check();
  await page.getByRole('button', { name: 'Approve Rev 1' }).click();
  await expect(page.getByRole('link', { name: 'Open the job card PDF' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot')).approved?.jobSheet.jobId)).toBe(JOB_ID);
});

test('moving to another card by its address starts that card unticked', async ({ page }) => {
  await mockBackend(page);
  const other = 'JOB-OTHER-CARD';
  await page.route(`**/jobs/${other}`, (route) => route.fulfill(json(200, { ok: true, jobSheet: { ...SHEET, jobId: other, order: { ...SHEET.order, itemCode: 'PKBX0089' } }, revision: REVISION })));
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, OTHER_LOT());
  await page.getByLabel('I reviewed the settings and limits on this card.').check();
  await page.evaluate((id) => { location.hash = `#/new-lot/approve?job=${id}`; }, other);
  await expect(page.getByRole('heading', { name: 'Job card, PKBX0089, Rev 1' })).toBeVisible();
  await expect(page.getByLabel('I reviewed the settings and limits on this card.')).not.toBeChecked();
});

test('a sample started from Home after the lot list shows this lot approved opens a new lot', async ({ page }) => {
  await mockBackend(page);
  const listed = { ok: true, mode: 'memory', events: [], lots: [{ lotId: JOB_ID, jobId: JOB_ID, orderId: 'TEST-CLA/PO/2026/1047', itemCode: 'PKBX0041', quantity: 1300, status: 'approved', updatedAt: '2026-11-25T09:00:00.000Z' }] };
  await page.route('**/api/lots', (route) => route.fulfill(json(200, listed)));
  await page.route('**/api/live', (route) => route.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: floor\ndata: ${JSON.stringify(listed)}\n\n` }));
  await openStep(page, '#/new-lot/order', filled());
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('table', { name: 'Recent lots' })).toContainText('Approved');
  await page.locator('main').getByRole('link', { name: 'Open a purchase order' }).first().click();
  await expect(page.getByRole('group', { name: 'Lot' })).toContainText('No order read');
});

test('a lot approved elsewhere is replaced by a new one when a sample starts', async ({ page }) => {
  const approved = { ...SHEET, status: 'APPROVED', approvedAt: '2026-11-25T09:00:00Z', cardUri: 'gs://prepagent-hack-data/jobcards/test.pdf' };
  await mockBackend(page, { 'GET /jobs/:job': json(200, { ok: true, jobSheet: approved, revision: { ...REVISION, status: 'APPROVED' } }) });
  await openStep(page, '#/new-lot/approve', filled());
  await expect(page.getByRole('link', { name: 'Open the job card PDF' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
  await page.locator('main').getByRole('link', { name: 'Open a purchase order' }).last().click();
  await expect(page.getByRole('group', { name: 'Lot' })).toContainText('No order read');
});

test('an approval read for the previous card is not recorded on a newer plan', async ({ page }) => {
  const approved = { ...SHEET, status: 'APPROVED', approvedAt: '2026-11-25T09:00:00Z', cardUri: 'gs://prepagent-hack-data/jobcards/test.pdf' };
  const newer = 'JOB-NEWER-PLAN';
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await mockBackend(page, { 'GET /jobs/:job': json(200, { ok: true, jobSheet: approved, revision: { ...REVISION, status: 'APPROVED' } }) });
  await page.route('**/jobs', async (route) => {
    await held;
    await route.fulfill(json(200, { ...PLAN, jobId: newer, jobSheet: { ...SHEET, jobId: newer }, revision: { ...REVISION, number: 2 } }));
  });
  await page.route(`**/jobs/${newer}`, (route) => route.fulfill(json(200, { ok: true, jobSheet: { ...SHEET, jobId: newer }, revision: { ...REVISION, number: 2 } })));
  await openStep(page, '#/new-lot/conditions', filled());
  await page.getByRole('button', { name: 'Plan this lot' }).click();
  await page.evaluate(() => { location.hash = '#/new-lot/approve'; });
  await expect(page.getByRole('link', { name: 'Open the job card PDF' })).toBeVisible();
  release();
  await page.evaluate(() => { location.hash = '#/new-lot/approve'; });
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot')).plan?.jobSheet.jobId)).toBe(newer);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot')).approved?.jobSheet.jobId ?? null)).toBeNull();
});

test('opening the sample link elsewhere keeps the approved lot in this tab', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/order', filled({ approved: { jobSheet: { ...SHEET, status: 'APPROVED' }, revision: REVISION } }));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
  await page.locator('main').getByRole('link', { name: 'Open a purchase order' }).first().click({ modifiers: ['Alt'] });
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot'))?.itemCode)).toBe('PKBX0041');
});

test('a card opened by its ID without a revision sends the reader Home, not to another lot', async ({ page }) => {
  await mockBackend(page, { 'GET /jobs/:job': json(200, { ok: true, jobSheet: SHEET }) });
  await openStep(page, `#/new-lot/approve?job=${JOB_ID}`, OTHER_LOT());
  await expect(page.getByRole('link', { name: 'Go to Home' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Plan this lot again' })).toHaveCount(0);
});

for (const [name, state, item] of [
  ['an approved lot', () => filled({ approved: { jobSheet: { ...SHEET, status: 'APPROVED' }, revision: REVISION } }), 'No order read'],
  ['a lot still in progress', OTHER_LOT, 'PKBX0089'],
]) {
  test(`starting a sample from Home with ${name} ${item === 'No order read' ? 'opens a new lot' : 'keeps it'}`, async ({ page }) => {
    await mockBackend(page);
    await openStep(page, '#/new-lot/order', state());
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
    await page.locator('main').getByRole('link', { name: 'Open a purchase order' }).first().click();
    await expect(page.getByRole('group', { name: 'Lot' })).toContainText(item);
  });
}

test('a stale revision conflict from the approve guard shows the Stale state', async ({ page }) => {
  const calls = await mockBackend(page, {
    'POST /jobs/:job/approve': json(409, { ok: false, error: { code: 'REVISION_SUPERSEDED', message: 'An input changed after this draft was prepared, so it is replaced and read only.' } }),
  });
  await openStep(page, '#/new-lot/approve', filled());
  await page.getByLabel('I reviewed the settings and limits on this card.').check();
  await page.getByRole('button', { name: 'Approve Rev 1' }).click();

  await expect(page.getByText('Out of date. Nothing has been approved.')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'An input changed after Rev 1 was prepared.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve Rev 1' })).toBeDisabled();
  await expect(page.getByText('Replaced, read only')).toHaveCount(0);
  await expect(page.locator('section').filter({ hasText: 'What changed' })).toContainText('Paper moisture');
  await expect(page.getByRole('link', { name: 'Plan this lot again' })).toHaveAttribute('href', '#/new-lot/conditions');
  expect(calls.filter((call) => call.key === 'POST /jobs/:job/approve')).toHaveLength(1);
});

test('editing a condition after planning records it on the lot and the replaced draft cannot be approved', async ({ page }) => {
  const calls = await mockBackend(page);
  await openStep(page, '#/new-lot/conditions', filled());
  await page.getByLabel('Paper moisture').fill('9');
  await page.getByLabel('Paper moisture').blur();
  await expect.poll(() => calls.filter((call) => call.key === 'PUT /lots/:lot/conditions').length).toBe(1);
  expect(calls.find((call) => call.key === 'PUT /lots/:lot/conditions').json).toEqual({ conditions: [{ field: 'paperMoisturePct', value: 9, source: 'typed' }] });
  await expect(page.getByRole('main').getByText('The draft is out of date')).toBeVisible();
  await page.goto('/app/#/new-lot/approve');
  await expect(page.getByText('Out of date. Nothing has been approved.')).toBeVisible();
});

test('Recovery keeps the finished numbers when the explanation step fails, and Retry plans again with the same key', async ({ page }) => {
  let attempts = 0;
  const failed = json(503, {
    ok: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'The evidence-grounded risk explanation is temporarily unavailable.' },
    blockedAt: 'explainRisk', orderProfile: PROFILE, conditions: PLAN.conditions, prediction: BASE_RISK, optimization: OPTIMIZATION, evidence: [{ lotId: 'L1', orderId: 'O1', runDate: '2026-09-02' }],
  });
  const calls = await mockBackend(page, { 'POST /jobs': () => (++attempts === 1 ? failed : json(200, PLAN)) });
  await openStep(page, '#/new-lot/conditions', filled({ plan: undefined, lotId: undefined }));
  await page.getByRole('button', { name: 'Plan this lot' }).click();

  await expect(page).toHaveURL(/#\/new-lot\/settings$/);
  await expect(page.getByText('Part of the analysis did not finish. The rest is kept.')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'The explanation is not available.' })).toBeVisible();
  await expect(page.locator('.st').filter({ hasText: 'Risk evidence' })).toContainText('Done, 1 similar lot found');
  await expect(page.locator('.st').filter({ hasText: 'Explanation' })).toContainText('Not available');
  await expect(page.locator('.kr')).toContainText('Roll temperature');
  await expect(page.getByRole('button', { name: /Continue|Hold/ })).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/Retry or continue|retry or hold/);

  await page.reload();
  await expect(page.getByText('Part of the analysis did not finish. The rest is kept.')).toBeVisible();

  await page.getByRole('button', { name: 'Retry explanation' }).click();
  await expect(page.getByRole('heading', { name: '2 of 7 settings change' })).toBeVisible();
  const keys = calls.filter((call) => call.key === 'POST /jobs').map((call) => call.headers['idempotency-key']);
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

test('a code typed over the read one is not shown as found in the catalog', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/order', filled({ plan: undefined, checks: [false, false, false], orderConfirmed: false }));
  const catalog = page.getByRole('region', { name: 'Catalog match' });
  await expect(catalog).toContainText('Item code found');
  await page.getByRole('button', { name: 'Edit Item code' }).click();
  await page.getByRole('textbox', { name: 'Item code' }).fill('XXXX');
  await expect(catalog).toContainText('Typed code, checked when you plan');
  await expect(catalog).not.toContainText(/Item code found|in the plant's item catalog\.|come from the catalog/);
  await expect(catalog).toContainText('Line 1, XXXX: not checked against the catalog yet.');
  await expect(page.locator('.rd').filter({ hasText: 'Board' })).toContainText('Not found');
  await page.getByRole('textbox', { name: 'Item code' }).fill('   ');
  await expect(catalog).not.toContainText(/Item code found|come from the catalog/);
  await page.getByRole('textbox', { name: 'Item code' }).fill(' PKBX0041 ');
  await expect(page.locator('.rd').filter({ hasText: 'Board' })).not.toContainText('Not found');
});

// ARC-FIN-UX-20: once the order is read, Catalog match lists every line, not only the chosen one.
const MULTI_LINE = { ...EXTRACTION, lines: [
  EXTRACTION.lines[0],
  { lineIndex: 1, sourcePage: 1, extractedItemCode: 'PKBX0107', quantity: 800, status: 'AMBIGUOUS', catalogStatus: 'AMBIGUOUS', candidates: ['PKBX0107', 'PKBX0107A'] },
  { lineIndex: 2, sourcePage: 1, extractedItemCode: 'ZZ-9', quantity: 250, status: 'UNKNOWN_CODE', catalogStatus: 'UNKNOWN_CODE', candidates: [] },
] };

test('Catalog match lists every read line with its status and catalog box', async ({ page }) => {
  await mockBackend(page, { 'POST /orders/extract': json(200, MULTI_LINE) });
  await openStep(page, '#/new-lot/order');
  const catalog = page.getByRole('region', { name: 'Catalog match' });
  await expect(catalog).toContainText('Read the order to match each line against the catalog.');
  await page.getByRole('combobox', { name: 'Approved samples' }).selectOption('PO1');
  await page.getByRole('button', { name: 'Read order with Gemini' }).click();

  const lines = catalog.getByRole('list', { name: 'Catalog match by line' }).getByRole('listitem');
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText('Line 1');
  await expect(lines.nth(0)).toContainText('PKBX0041');
  await expect(lines.nth(0)).toContainText('1,300 boxes');
  await expect(lines.nth(0)).toContainText('Matched');
  await expect(lines.nth(0)).toContainText('RSC, 5-ply, BC flute, 400 × 300 × 250 mm');
  await expect(lines.nth(1)).toContainText('PKBX0107');
  await expect(lines.nth(1)).toContainText('800 boxes');
  await expect(lines.nth(1)).toContainText('Needs a choice');
  await expect(lines.nth(1)).not.toContainText('ply');
  await expect(lines.nth(2)).toContainText('ZZ-9');
  await expect(lines.nth(2)).toContainText('Not in catalog');
  await expect(catalog).toContainText('3 lines read');

  await page.getByRole('button', { name: 'Line 2', exact: true }).click();
  await expect(lines.nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(lines.nth(0)).not.toHaveAttribute('aria-current', 'true');
  await expect(catalog.getByRole('group', { name: 'Catalog items this code matches' }).getByRole('button')).toHaveText(['PKBX0107', 'PKBX0107A']);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(lines).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

// ARC-FIN-UX-20: the constraints card lists the rules the search applied, with the allowed ranges.
test('Constraints for this comparison lists the applied rules and the allowed ranges', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/settings', filled());
  const card = page.getByRole('region', { name: 'Constraints for this comparison' });
  const rules = card.getByRole('list', { name: 'Constraints applied' }).getByRole('listitem');
  await expect(rules).toHaveCount(5);
  await expect(rules.nth(0)).toContainText('At most 3 of 7 settings change');
  await expect(rules.nth(0)).toContainText('2 settings change here.');
  await expect(rules.nth(1)).toContainText('Each setting stays within its allowed range');
  await expect(rules.nth(2)).toContainText('The entered plan is always a candidate');
  await expect(rules.nth(3)).toContainText('Crease cracking is advisory');
  await expect(rules.nth(3)).toContainText('not counted in the totals');
  await expect(rules.nth(4)).toContainText('Box strength risk rises');
  await expect(rules.nth(4)).toContainText('0.7% to 0.75%, against the entered plan.');
  const ranges = card.getByRole('definition');
  await expect(ranges).toHaveText([
    '20–60 m/min', '150–185 °C', 'LOW, MEDIUM, HIGH', '25–60 s', 'LOW, MEDIUM, HIGH', '2–16 h', '30–80 sheets/min',
  ]);
  await expect(card.getByRole('term').first()).toHaveText('Single-facer speed');
  await expect(card).toContainText('Typed constraints, such as keeping a setting as entered, are not available yet.');
  await expect(card).not.toContainText(/not connected/i);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(ranges).toHaveCount(7);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('letters in the quantity are named as such and cannot be confirmed', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/order', filled({ plan: undefined, checks: [false, false, false], orderConfirmed: false }));
  await page.getByRole('button', { name: 'Edit Quantity' }).click();
  await page.getByRole('textbox', { name: 'Quantity' }).fill('abc');
  await expect(page.locator('main')).toContainText('abc (not a whole number)');
  await expect(page.locator('main')).not.toContainText('NaN');
  await expect(page.getByLabel('I confirm the source line, quantity, and matching catalog item.')).toBeDisabled();
});

test('the first file keeps typed context, and choosing the same file again keeps it too', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/order');
  await page.getByLabel('Order ID').fill('TEST-MINE-1');
  const file = { name: 'mine.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 mine') };
  for (let i = 0; i < 2; i += 1) {
    await page.locator('input[type="file"]').setInputFiles(file);
    await expect(page.getByLabel('Order ID')).toHaveValue('TEST-MINE-1');
  }
});

test('a file that replaces a sample starts with a blank order ID and paper', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/order');
  await page.getByRole('combobox', { name: 'Approved samples' }).selectOption('PO1');
  await expect(page.getByLabel('Order ID')).toHaveValue('TEST-CLA/PO/2026/1047');
  await page.locator('input[type="file"]').setInputFiles({ name: 'other.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 other') });
  await expect(page.getByLabel('Order ID')).toHaveValue('');
  await expect(page.getByLabel('Paper type')).toHaveValue('');
  await expect(page.getByLabel('Paper supplier')).toHaveValue('');
});

test('a saved review survives a reload, so the order does not need to be read again', async ({ page }) => {
  const calls = await mockBackend(page);
  await openStep(page, '#/new-lot/order');
  await page.getByRole('combobox', { name: 'Approved samples' }).selectOption('PO1');
  await page.getByRole('button', { name: 'Read order with Gemini' }).click();
  await expect(page.locator('.rd').filter({ hasText: 'PO number' })).toContainText('CLA/PO/2026/1047');
  await page.reload();
  await expect(page.locator('.rd').filter({ hasText: 'PO number' })).toContainText('CLA/PO/2026/1047');
  await expect(page.getByText('Line 1 is selected')).toBeVisible();
  expect(calls.filter((call) => call.key === 'POST /orders/extract')).toHaveLength(1);
});

test('a read-back without a revision keeps Approve off and says why', async ({ page }) => {
  const calls = await mockBackend(page, { 'GET /jobs/:job': json(200, { ok: true, jobSheet: SHEET }) });
  await openStep(page, '#/new-lot/approve', filled());
  await expect(page.getByRole('alert').filter({ hasText: 'This draft has no registered revision.' })).toBeVisible();
  await expect(page.getByLabel('I reviewed the settings and limits on this card.')).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Approve/ })).toBeDisabled();
  expect(calls.filter((call) => call.key === 'POST /jobs/:job/approve')).toHaveLength(0);
});

test('planning again after the approve guard replaced the draft sends a new idempotency key', async ({ page }) => {
  const calls = await mockBackend(page, {
    'POST /jobs/:job/approve': json(409, { ok: false, error: { code: 'REVISION_SUPERSEDED', message: 'An input changed after this draft was prepared, so it is replaced and read only.' } }),
  });
  await openStep(page, '#/new-lot/conditions', filled({ plan: undefined }));
  await page.getByRole('button', { name: 'Plan this lot' }).click();
  await expect(page).toHaveURL(/#\/new-lot\/settings$/);
  await page.getByRole('link', { name: 'Review job card' }).click();
  await page.getByLabel('I reviewed the settings and limits on this card.').check();
  await page.getByRole('button', { name: 'Approve Rev 1' }).click();
  await expect(page.getByText('Out of date. Nothing has been approved.')).toBeVisible();

  // The inputs are unchanged, so only the stale signal can make the key change.
  await page.getByRole('link', { name: 'Plan this lot again' }).click();
  await page.getByRole('button', { name: 'Plan this lot' }).click();
  await expect(page).toHaveURL(/#\/new-lot\/settings$/);
  const keys = calls.filter((call) => call.key === 'POST /jobs').map((call) => call.headers['idempotency-key']);
  expect(keys).toHaveLength(2);
  expect(keys[1]).not.toBe(keys[0]);
});

test('a plan refused at the daily plan limit says so in plain words and stays on Conditions', async ({ page }) => {
  await mockBackend(page, { 'POST /jobs': json(429, { ok: false, error: { code: 'PLAN_DAILY_LIMIT_REACHED', message: "This session has planned today's limit of lots.", retryAfterSeconds: 3600 } }) });
  await openStep(page, '#/new-lot/conditions', filled({ plan: undefined }));
  await page.getByRole('button', { name: 'Plan this lot' }).click();
  await expect(page.getByText('This session has planned as many lots as it can today. Planning opens again at midnight IST (02:30 in Singapore).')).toBeVisible();
  await expect(page).toHaveURL(/#\/new-lot\/conditions$/);
});

test('a plan that comes back with a replaced revision is shown as stale, not approvable', async ({ page }) => {
  await mockBackend(page, { 'POST /jobs': json(200, { ...PLAN, revision: { ...REVISION, status: 'SUPERSEDED' } }) });
  await openStep(page, '#/new-lot/conditions', filled({ plan: undefined }));
  await page.getByRole('button', { name: 'Plan this lot' }).click();
  await expect(page).toHaveURL(/#\/new-lot\/settings$/);
  await page.goto('/app/#/new-lot/approve');
  await expect(page.getByText('Out of date. Nothing has been approved.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve Rev 1' })).toBeDisabled();
});

const PHONE_SCREENS = [
  ...STEPS.map(({ hash }) => ({ name: hash, hash, state: filled() })),
  { name: 'recovery', hash: '#/new-lot/settings', state: filled({ plan: undefined, partial: { outputs: { ...PLAN, jobSheet: undefined, revision: undefined, blockedAt: 'explainRisk' }, message: 'The explanation is unavailable.' } }) },
  { name: 'stale', hash: '#/new-lot/approve', state: filled({ stale: { jobId: JOB_ID, number: 1, message: 'Replaced.' } }) },
];

test('all six screens fit a phone screen, and nothing inside them scrolls sideways', async ({ context }) => {
  for (const { name, hash, state } of PHONE_SCREENS) {
    // A new tab per screen starts with empty session storage, so each state seeds cleanly.
    const fresh = await context.newPage();
    await fresh.setViewportSize({ width: 375, height: 800 });
    await mockBackend(fresh);
    await openStep(fresh, hash, state);
    await expect(fresh.locator('main .nl')).toBeVisible();
    const wide = await fresh.evaluate(() => {
      // Visually hidden text (clipped to nothing) is meant to overflow its 1 px box.
      const hidden = (element) => { for (let node = element; node; node = node.parentElement) if (getComputedStyle(node).clip !== 'auto') return true; return false; };
      return [...document.querySelectorAll('main *')]
        .filter((element) => element.scrollWidth > element.clientWidth + 1 && !hidden(element))
        .map((element) => `${element.tagName.toLowerCase()}.${element.className} ${element.scrollWidth}>${element.clientWidth}`);
    });
    expect(wide, name).toEqual([]);
    const overflow = await fresh.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, name).toBeLessThanOrEqual(0);
    await fresh.close();
  }
});

test('pressing the selected order line again keeps the plan made from it', async ({ page }) => {
  await mockBackend(page);
  await openStep(page, '#/new-lot/order', filled());
  await page.getByRole('button', { name: 'Line 1' }).click();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot')).plan !== undefined)).toBe(true);
});

test('leaving and returning while a plan runs sends it once and does not pull the page away', async ({ page }) => {
  const calls = await mockBackend(page);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/jobs', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    calls.push({ key: 'held POST /jobs' });
    await held;
    return route.fulfill(json(200, PLAN));
  });
  await openStep(page, '#/new-lot/conditions', filled({ plan: undefined }));
  await page.getByRole('button', { name: 'Plan this lot' }).click();
  await page.getByRole('link', { name: 'Back' }).click();
  await page.evaluate(() => { location.hash = '#/new-lot/conditions'; });
  await page.getByRole('button', { name: 'Plan this lot' }).click();
  await page.evaluate(() => { location.hash = '#/home'; });
  release();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('momentum-new-lot')).plan !== undefined)).toBe(true);
  await expect(page).toHaveURL(/#\/home$/);
  expect(calls.filter((call) => call.key === 'held POST /jobs')).toHaveLength(1);
});

test('a message is on screen on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockBackend(page);
  await openStep(page, '#/new-lot/order');
  await page.getByRole('combobox', { name: 'Approved samples' }).selectOption('PO1');
  await page.getByRole('button', { name: 'Read order with Gemini' }).click();
  const message = page.locator('.tst').first();
  await expect(message).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(message).toBeInViewport();
});

test('a session that has ended leaves no lot behind for the next account on the tab', async ({ page }) => {
  await page.addInitScript(() => {
    if (location.pathname.startsWith('/app')) sessionStorage.setItem('momentum-new-lot', JSON.stringify({ itemCode: 'PKBX0041' }));
  });
  const ended = json(401, { ok: false, error: { code: 'INVALID_AUTHENTICATION', message: 'Your session has ended. Sign in again.' } });
  await page.route((url) => /^\/(api|conditions|jobs|insights|evidence|impact)\b/.test(url.pathname), (route) => route.fulfill(ended));
  await page.goto('/app/#/new-lot/order');
  await page.waitForURL(/\/login/);
  expect(await page.evaluate(() => sessionStorage.getItem('momentum-new-lot'))).toBeNull();
});
