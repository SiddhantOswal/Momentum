// Renders the built Momentum interface (web/ build in a v3 checkout) for the deck.
//
// Usage: node tools/pitch/capture-ui.cjs <v3-checkout> <out-dir>
//
// The server runs locally with every cloud switch off. API answers are mocked with the same
// response shapes the repository's browser tests use (test/browser/arc-screens.spec.js), filled
// with the PKBX0041 reference run in docs/arc/delivery/data/PKBX0041-m2-rerun.md. These are
// renders of the real interface with documented values, not captures from the live service.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const [root, outDir] = process.argv.slice(2);
if (!root || !outDir) throw new Error('Usage: node capture-ui.cjs <v3-checkout> <out-dir>');
fs.mkdirSync(outDir, { recursive: true });
const PORT = process.env.CAPTURE_PORT ?? '4291';
const BASE = `http://127.0.0.1:${PORT}`;

const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const NOT_ENABLED = json(404, { ok: false, error: { code: 'ARC_NOT_ENABLED', message: 'Arc is not enabled on this deployment.' } });
const SESSION_ID = '3f0c9a1e5b7d4c2a8e6f1b0d9c7a5e34';
const LOT_ID = `LOT-HACK-${SESSION_ID}-a1b2c3d4e5f6`;
const JOB_ID = `JOB-HACK-${SESSION_ID}-0123456789abcdef0123456789abcdef01234567`;
const REVIEW_ID = '7d2f0a3c-1b4e-4c8a-9e6d-5f3a2b1c0d9e';
const FINGERPRINT = 'f'.repeat(16) + '0'.repeat(48);
const RUN_ID = 'b1c2d3e4-f5a6-4b7c-8d9e-0a1b2c3d4e5f';
const NOW = '2026-11-29T10:00:00.000Z';

const session = (patch = {}) => json(200, { ok: true, session: {
  authorizationMode: 'HACKATHON_DEMO', identityLabel: 'Supervisor session', expiresAt: '2026-11-30T10:00:00.000Z',
  activeLots: [], jobIds: [], activeTaskRunId: null, resumable: false, turnCount: 0, ...patch,
} });

const LABELS = {
  read_order: 'Reading the order', set_conditions: 'Saving the conditions', plan_lot: 'Planning the lot',
  get_status: 'Reading the data', confirm_order: 'Confirming the order', confirm_conditions: 'Saving the conditions',
  list_samples: 'Listing the sample orders', approve: 'Waiting for your approval',
};
const label = (tool) => LABELS[tool] ?? 'Working on this step';
const frames = (events) => ': keep-alive\n\n' + events.map((e) =>
  `${e.sequence > 0 ? `id: ${e.sequence}\n` : ''}event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const sse = (events) => ({ status: 200, contentType: 'text/event-stream; charset=utf-8', headers: { 'Arc-Turn': 'accepted' }, body: frames(events) });

function oneStep(clientTurnId, { tool, kind, resultRef = null }) {
  const base = { clientTurnId };
  const step = { ...base, stepId: 'step_1', tool, label: label(tool) };
  return [
    { ...base, sequence: 1, type: 'run.started', taskRunId: RUN_ID, kind },
    { ...step, sequence: 2, type: 'step.started' },
    { ...step, sequence: 3, type: 'step.succeeded', resultRef },
    { ...base, sequence: 4, type: 'answer', resultRef: { kind: 'turn', id: clientTurnId } },
    { ...base, sequence: 5, type: 'run.completed' },
  ];
}
function actionRun(clientTurnId, { steps, waitingFor }) {
  const base = { clientTurnId };
  let sequence = 0;
  const events = [{ ...base, sequence: ++sequence, type: 'run.started', taskRunId: RUN_ID, kind: 'lot_preparation' }];
  steps.forEach(({ tool, resultRef = null }, index) => {
    const step = { ...base, stepId: `step_${index + 1}`, tool, label: label(tool) };
    events.push({ ...step, sequence: ++sequence, type: 'step.started' }, { ...step, sequence: ++sequence, type: 'step.succeeded', resultRef });
  });
  if (waitingFor) {
    events.push({ ...base, sequence: ++sequence, type: 'step.waiting_for_user', stepId: `step_${steps.length + 1}`, tool: waitingFor, label: label(waitingFor), waitingFor });
  }
  events.push({ ...base, sequence: ++sequence, type: 'answer', resultRef: { kind: 'turn', id: clientTurnId } });
  if (!waitingFor) events.push({ ...base, sequence: ++sequence, type: 'run.completed' });
  return events;
}

// PKBX0041 reference run: docs/arc/delivery/data/PKBX0041-m2-rerun.md
const levers = (patch = {}) => ({ sfSpeedMpm: 48, rollTempC: 162, gumApplication: 'HIGH', gumViscositySec: 32, pastingPressure: 'MED', dryingHours: 5, printSpeedSpm: 60, ...patch });
const risk = (totalScrapPct, totalScrapKg, scrapCost, ratesPct) => ({ ratesPct, totalScrapPct, totalScrapKg, scrapCost, currency: 'INR', primaryDefect: 'DELAM' });
const DRAFT = {
  jobId: JOB_ID, createdAt: NOW, plantId: 'PUNE-01', status: 'DRAFT',
  order: { orderId: 'TEST-CLA/PO/2026/1047', itemCode: 'PKBX0041', customerId: 'CLA', boxStyle: 'RSC', ply: 5, fluteProfile: 'BC',
    paperType: 'RECYCLED', paperSupplier: 'SUP-D', quantity: 1300 },
  conditions: { runDate: '2026-11-29', shift: 'DAY', ambientRhPct: 42.0, ambientTempC: 18.5, paperMoisturePct: 7.3, conditionSource: 'manual-entry' },
  baseline: { levers: levers(), risk: risk(6.38, 62.9, 3355, { WARP: 1.482, DELAM: 1.779, STRENGTH: 0.743, PRINT: 1.754, CRACK: 0.621 }) },
  recommended: { levers: levers({ rollTempC: 170, gumApplication: 'MED', gumViscositySec: 45 }),
    risk: risk(5.58, 55.1, 2934, { WARP: 1.064, DELAM: 1.740, STRENGTH: 0.738, PRINT: 1.472, CRACK: 0.567 }) },
  changes: [
    { lever: 'rollTempC', from: 162, to: 170, reason: '' },
    { lever: 'gumApplication', from: 'HIGH', to: 'MED', reason: '' },
    { lever: 'gumViscositySec', from: 32, to: 45, reason: '' },
  ],
  evidence: [], explanation: '', savings: { kg: 7.8, amount: 421, currency: 'INR' },
  approvedAt: null, cardUri: null, approvalAudit: null,
};
const REVISION = { lotId: LOT_ID, number: 1, fingerprint: FINGERPRINT, status: 'CURRENT' };
const APPROVED = {
  ...DRAFT, status: 'APPROVED', approvedAt: NOW, cardUri: `gs://prepagent-hack-data/jobcards/${JOB_ID}.pdf`,
  approvalAudit: { jobId: JOB_ID, actorUid: 'session:3f0c', actorType: 'SESSION', authorizationMode: 'HACKATHON_DEMO', action: 'APPROVE',
    previousStatus: 'DRAFT', newStatus: 'APPROVED', decidedAt: NOW, correlationId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    decisionId: '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', cardUri: `gs://prepagent-hack-data/jobcards/${JOB_ID}.pdf` },
};
const LOT = { lotId: LOT_ID, stage: 'conditions', currentRevision: 0, currentJobId: null, version: 3, updatedAt: NOW, draftConditions: [] };
const REVIEW = { reviewId: REVIEW_ID, expiresAt: '2026-11-30T10:30:00.000Z', readByGemini: true,
  lines: [{ lineIndex: 0, sourcePage: 1, itemCode: 'PKBX0041', quantity: 1300, status: 'MATCHED' }] };

async function mockApi(page, scripts) {
  const answers = new Map();
  let posts = 0;
  await page.route('**/api/**', (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/api/auth/config') return route.fulfill(json(200, { enabled: false, provider: 'firebase-google' }));
    if (p === '/api/status') return route.fulfill(json(200, { ok: true }));
    if (p === '/api/arc/session') return route.fulfill(session());
    if (p === '/api/arc/turns' && route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      const script = scripts[Math.min(posts++, scripts.length - 1)];
      answers.set(body.clientTurnId, { script, input: body.input });
      return route.fulfill(sse(script.events(body.clientTurnId)));
    }
    const turn = p.match(/^\/api\/arc\/turns\/([0-9a-f-]{36})$/);
    if (turn) {
      const { script, input } = answers.get(turn[1]);
      return route.fulfill(json(200, { ok: true, turn: {
        clientTurnId: turn[1], taskRunId: script.taskRunId === undefined ? RUN_ID : script.taskRunId, status: 'complete', createdAt: NOW, errorCode: null,
        input: input.kind === 'text' ? input : { kind: 'action', actionId: input.actionId },
        answer: script.answer ?? { text: 'Arc finished the requested steps.', generatedByGemini: false, writerOutcome: 'not_called', blocks: [] },
      } }));
    }
    if (/^\/api\/arc\/reviews\//.test(p)) return route.fulfill(json(200, { ok: true, review: REVIEW }));
    return route.fulfill(NOT_ENABLED);
  });
  await page.route(/\/lots\/[^/]+$/, (route) => route.fulfill(json(200, { ok: true, lot: { ...LOT, order: { itemCode: 'PKBX0041', quantity: 1300 } }, revision: null })));
  await page.route(/\/jobs\/[^/]+$/, (route) => route.fulfill(json(200, { ok: true, jobSheet: DRAFT, revision: REVISION })));
  await page.route(/\/jobs\/[^/]+\/approve$/, (route) => route.fulfill(json(200, { ok: true, agent: 'approveJob', jobSheet: APPROVED, cardUri: APPROVED.cardUri })));
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${BASE}/health`)).ok) return; } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Server did not start');
}

(async () => {
  const server = spawn('node', ['index.mjs'], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT, K_SERVICE: '',
    USTAAD_ENABLE_DEMO_MODE: 'false', USTAAD_ENABLE_LIVE_MODEL_CALLS: 'false', USTAAD_ENABLE_RISK_PREDICTION: 'false',
    USTAAD_ENABLE_HISTORICAL_EVIDENCE: 'false', USTAAD_ENABLE_IMPACT_SUMMARY: 'false', USTAAD_ENABLE_JOB_STORAGE: 'false',
    USTAAD_ENABLE_BIGQUERY_WRITES: 'false', USTAAD_ENABLE_FEEDBACK_WRITES: 'false', USTAAD_ENABLE_FIREBASE_AUTH: 'false' } });
  const browser = await chromium.launch();
  try {
    await waitForServer();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1300 }, deviceScaleFactor: 2, colorScheme: 'light' });
    const page = await ctx.newPage();
    const blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur());
    const shot = (name) => page.screenshot({ path: path.join(outDir, `${name}.png`) });
    const cardShot = (name) => panel.getByRole('article').last().screenshot({ path: path.join(outDir, `${name}-card.png`) });
    const focusShot = async (name) => {
      await panel.getByRole('article').last().evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(250);
      await panel.screenshot({ path: path.join(outDir, `${name}-focus.png`) });
    };
    const panelShot = (name) => panel.screenshot({ path: path.join(outDir, `${name}.png`) });

    await mockApi(page, [
      { events: (id) => oneStep(id, { tool: 'list_samples', kind: 'lot_preparation' }) },
      { events: (id) => actionRun(id, { steps: [{ tool: 'read_order', resultRef: { kind: 'po_review', id: REVIEW_ID } }], waitingFor: 'confirm_order' }) },
      { events: (id) => actionRun(id, { steps: [{ tool: 'confirm_order', resultRef: { kind: 'lot', id: LOT_ID } }], waitingFor: 'confirm_conditions' }) },
      { events: (id) => actionRun(id, { steps: [{ tool: 'confirm_conditions', resultRef: { kind: 'lot', id: LOT_ID } },
        { tool: 'plan_lot', resultRef: { kind: 'job', id: JOB_ID } }], waitingFor: 'approve' }) },
    ]);
    await page.goto('about:blank');
    await page.goto(`${BASE}/app/#/new-lot/order`);
    await page.getByRole('button', { name: 'Open Arc by Momentum' }).click();
    var panel = page.getByRole('dialog', { name: 'Arc by Momentum' });
    await panel.waitFor();
    await panel.getByRole('heading', { name: 'What do you need done?' }).waitFor();
    await shot('arc-start');

    await panel.getByRole('button', { name: /^New lot/ }).click();
    await panel.getByRole('heading', { name: 'Choose the purchase order' }).waitFor();
    await panelShot('arc-source');

    await panel.getByRole('button', { name: 'Read this order' }).click();
    await panel.getByRole('heading', { name: 'Check what was read' }).waitFor();
    await panelShot('arc-review');
    await cardShot('arc-review');
    await focusShot('arc-review');
    for (const box of await panel.getByRole('checkbox').all()) await box.check();
    await panel.getByRole('button', { name: 'Confirm order' }).click();

    const card = panel.getByRole('article').last();
    await card.getByRole('heading', { name: "Confirm today's conditions" }).waitFor();
    const conditions = card.getByRole('region', { name: 'Conditions' });
    await conditions.getByLabel('Humidity').fill('42');
    await conditions.getByLabel('Ambient temperature').fill('18.5');
    await conditions.getByLabel('Run date').fill('2026-11-29');
    await conditions.getByLabel('Shift').selectOption('DAY');
    await blur();
    await panelShot('arc-conditions');
    await cardShot('arc-conditions');
    await focusShot('arc-conditions');
    await card.getByRole('tab', { name: /Planned settings/ }).click();
    const settings = card.getByRole('region', { name: 'Planned settings' });
    for (const [name, value] of [['Single facer speed', '48'], ['Roll temperature', '162'], ['Gum viscosity', '32'], ['Drying time', '5'], ['Print speed', '60']]) {
      await settings.getByLabel(name).fill(value);
    }
    await settings.getByLabel('Gum application').selectOption('HIGH');
    await settings.getByLabel('Pasting pressure').selectOption('MED');
    await panelShot('arc-settings');
    await cardShot('arc-settings');
    await focusShot('arc-settings');
    await card.getByRole('button', { name: 'Confirm conditions' }).click();

    await panel.getByRole('heading', { name: 'Compare the two plans' }).waitFor();
    await panelShot('arc-compare');
    await cardShot('arc-compare');
    await focusShot('arc-compare');
    await panel.getByRole('button', { name: 'Prepare job-card draft' }).click();
    await panel.getByRole('heading', { name: 'Approve the job card' }).waitFor();
    await panelShot('arc-approve');
    await cardShot('arc-approve');
    await focusShot('arc-approve');
    await panel.getByRole('checkbox', { name: 'I reviewed the settings and limits on this card.' }).check();
    await panelShot('arc-approve-ticked');
    await cardShot('arc-approve-ticked');
    await panel.getByRole('button', { name: 'Approve job card' }).click();
    await panel.getByRole('heading', { name: 'Job card approved' }).waitFor();
    await panelShot('arc-receipt');
    await cardShot('arc-receipt');
    await focusShot('arc-receipt');

    // Arc answering a data question: held-out R2 per model, from config/model-acceptance.json
    const series = [['Warp', 0.4682], ['Delamination', 0.5194], ['Strength', 0.388], ['Print', 0.6404], ['Crack', 0.1081]];
    const chart = { blockId: 'b1', kind: 'chart', title: 'Holdout R2 per model', labels: ['Modeled, tested on 219 lots'],
      note: 'They come from modeled history, not measured production.',
      series: series.map(([name, value]) => ({ name, value, unit: null, labels: ['Modeled, tested on 219 lots'] })) };
    const page2 = await ctx.newPage();
    await mockApi(page2, [{ events: (id) => oneStep(id, { tool: 'get_status', kind: 'data_question', resultRef: { kind: 'metric', id: 'model_scores' } }),
      answer: { text: 'Print scores highest at 0.64 on held-out lots.', generatedByGemini: true, writerOutcome: 'shown', blocks: [chart] } }]);
    await page2.goto(`${BASE}/app/#/insights`);
    await page2.getByRole('button', { name: 'Open Arc by Momentum' }).click();
    const panel2 = page2.getByRole('dialog', { name: 'Arc by Momentum' });
    const box = panel2.getByRole('textbox', { name: 'Message Arc' });
    await box.fill('Which model is strongest?');
    await box.press('Enter');
    await panel2.getByRole('table', { name: 'Holdout R² per model' }).waitFor();
    await page2.waitForTimeout(400);
    await panel2.screenshot({ path: path.join(outDir, 'arc-answer-chart.png') });

    // The manual route: the same New lot page without the Arc panel
    const page3 = await ctx.newPage();
    await mockApi(page3, []);
    await page3.goto(`${BASE}/app/#/new-lot/order`);
    await page3.getByRole('heading', { name: 'New lot' }).waitFor();
    await page3.waitForTimeout(400);
    await page3.screenshot({ path: path.join(outDir, 'dashboard-new-lot.png') });
    console.log('captured', fs.readdirSync(outDir).filter((f) => f.endsWith('.png')).join(', '));
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((err) => { console.error(err); process.exit(1); });
