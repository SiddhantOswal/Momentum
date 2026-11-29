import test from "node:test";
import assert from "node:assert/strict";
import { createLiveStore } from "../src/google-cloud/live-store.js";

const fixedNow = () => new Date("2026-11-21T09:30:00.000Z");
const lot = { lotId: "JOB-1", jobId: "JOB-1", orderId: "TEST-CLA/PO/2026/1047", itemCode: "SKU-TEST-42", quantity: 100, status: "planned", totalScrapPct: 9.8, primaryDefect: "DELAM" };

test("memory store pushes lots and events to every watcher", async () => {
  const store = createLiveStore({ now: fixedNow });
  const seenA = [], seenB = [];
  const stopA = await store.watch((v) => seenA.push(v));
  await store.watch((v) => seenB.push(v));
  assert.equal(await store.publish({ lot, event: { type: "lot.planned", lotId: "JOB-1", text: "Lot SKU-TEST-42 planned" } }), true);
  assert.deepEqual(seenA.at(-1).lots.map((l) => l.lotId), ["JOB-1"]);
  assert.equal(seenB.at(-1).events[0].type, "lot.planned");
  assert.equal(seenB.at(-1).lots[0].updatedAt, "2026-11-21T09:30:00.000Z");
  stopA();
  await store.publish({ lot: { ...lot, status: "approved" } });
  assert.equal(seenA.at(-1).lots[0].status, "planned", "an unsubscribed watcher hears nothing more");
  assert.equal(seenB.at(-1).lots[0].status, "approved");
});

test("invalid records are rejected without throwing", async () => {
  const store = createLiveStore({ now: fixedNow });
  assert.equal(await store.publish({ lot: { ...lot, status: "lost" } }), false);
  assert.equal(await store.publish({ event: { type: "lot.planned", text: "" } }), false);
});

test("firestore mode writes through the collections and fans one listener out", async () => {
  const writes = [];
  let snapshotCallbacks = 0;
  const collection = (name) => ({
    doc: (id) => ({ set: async (data, opts) => writes.push({ name, id, data, opts }) }),
    add: async (data) => writes.push({ name, data }),
    orderBy: () => ({ limit: () => ({ onSnapshot: (next) => { snapshotCallbacks++; next({ docs: [{ data: () => ({ name }) }] }); return () => {}; } }) }),
  });
  const store = createLiveStore({ enabled: true, now: fixedNow, firestore: async () => ({ collection }) });
  assert.equal(store.mode, "firestore");
  await store.publish({ lot: { ...lot, lotId: "JOB/1" }, event: { type: "order.read", text: "Order read" } });
  assert.equal(writes[0].name, "lots");
  assert.equal(writes[0].id, "JOB_1", "document ids are made safe");
  assert.deepEqual(writes[0].opts, { merge: true });
  assert.equal(writes[1].name, "events");
  const views = [];
  await store.watch((v) => views.push(v));
  await store.watch(() => {});
  assert.equal(snapshotCallbacks, 2, "one lots listener and one events listener, shared by all watchers");
  assert.deepEqual(views.at(-1).events, [{ name: "events" }]);
});

test("absent optional fields are dropped before writing (Firestore rejects undefined)", async () => {
  const writes = [];
  const collection = (name) => ({ doc: () => ({ set: async (data) => writes.push({ name, data }) }), add: async (data) => writes.push({ name, data }), orderBy: () => ({ limit: () => ({ onSnapshot: () => () => {} }) }) });
  const store = createLiveStore({ enabled: true, now: fixedNow, firestore: async () => ({ collection }) });
  assert.equal(await store.publish({ lot: { ...lot, totalScrapPct: undefined }, event: { type: "defect.logged", text: "Delamination spotted", actor: undefined } }), true);
  for (const w of writes) assert.ok(Object.values(w.data).every((v) => v !== undefined), `${w.name} has no undefined values`);
  assert.equal("actor" in writes[1].data, false);
});

test("a live lot names its low-confidence targets and may omit an abstain target's rate", async () => {
  const { liveLot } = await import("../src/commands/live-events.js");
  const targetUse = Object.fromEntries(["WARP", "DELAM", "STRENGTH", "PRINT", "CRACK"].map((defect) => [
    defect, { useClass: { CRACK: "advisory", PRINT: "abstain" }[defect] ?? "optimizer", reason: "fixture" },
  ]));
  const risk = { ratesPct: { WARP: 2, DELAM: 1, STRENGTH: 1, CRACK: 0.4 }, totalScrapPct: 4, primaryDefect: "WARP", currency: "INR", targetUse };
  const built = liveLot({ jobId: "JOB-2", order: { orderId: "PO-2", itemCode: "SKU-2", quantity: 10 }, recommended: { risk } }, "planned");
  assert.deepEqual(built.lowConfidence, ["CRACK"]);
  assert.deepEqual(built.abstain, ["PRINT"]);
  const store = createLiveStore({ now: fixedNow });
  assert.equal(await store.publish({ lot: built }), true);
  const { DELAM: _delam, ...missingDelam } = built.ratesPct;
  assert.equal(await store.publish({ lot: { ...built, ratesPct: missingDelam } }), false,
    "a missing rate is allowed only for an abstain target");
  assert.equal(await store.publish({ lot: { ...built, ratesPct: { ...built.ratesPct, PRINT: 1 } } }), false,
    "an abstain target must not carry a rate");
  assert.equal(await store.publish({ lot: { ...built, abstain: undefined } }), false);
  const { targetUse: _none, ...legacyRisk } = risk;
  const legacy = liveLot({ jobId: "JOB-3", order: { orderId: "PO-3", itemCode: "SKU-3", quantity: 10 }, recommended: { risk: legacyRisk } }, "planned");
  assert.equal("lowConfidence" in legacy, false, "sheets stored before use classes add nothing");
});

test("account feeds read and write under the verified account scope", async () => {
  const collections = new Map();
  const collectionAt = (path) => {
    if (!collections.has(path)) collections.set(path, new Map());
    const rows = collections.get(path);
    return {
      doc: (id) => ({
        collection: (name) => collectionAt(`${path}/${id}/${name}`),
        set: async (data) => rows.set(id, data),
      }),
      add: async (data) => rows.set(rows.size, data),
      orderBy: () => ({
        limit: () => ({
          onSnapshot: (listener) => {
            listener({ docs: [...rows.values()].map((data) => ({ data: () => data })) });
            return () => {};
          },
        }),
      }),
    };
  };
  const options = { enabled: true, now: fixedNow, firestore: async () => ({ collection: collectionAt }) };
  const ownerId = "a".repeat(32);
  const owner = createLiveStore({ ...options, ownerId });
  await owner.publish({ lot, event: { type: "order.read", text: "Order read" } });

  const read = async (store) => {
    let view;
    const stop = await store.watch((snapshot) => { view = snapshot; });
    stop();
    return view;
  };
  assert.deepEqual(await read(createLiveStore({ ...options, ownerId: "b".repeat(32) })), { lots: [], events: [] });
  assert.deepEqual(await read(createLiveStore(options)), { lots: [], events: [] });
  const reopened = await read(createLiveStore({ ...options, ownerId }));
  assert.equal(reopened.lots[0].lotId, lot.lotId);
  assert.equal(reopened.events[0].type, "order.read");
});

test("a retired draft leaves the view and drops below every listed lot in Firestore", async () => {
  const rows = new Map();
  const collection = (name) => ({
    doc: (id) => ({
      get: async () => ({ exists: rows.has(`${name}/${id}`), data: () => rows.get(`${name}/${id}`) }),
      set: async (data) => rows.set(`${name}/${id}`, { ...rows.get(`${name}/${id}`), ...data }),
      update: async (data) => rows.set(`${name}/${id}`, { ...rows.get(`${name}/${id}`), ...data }),
    }),
    add: async () => {},
    // Newest first with a limit, as the real query reads.
    orderBy: (field) => ({ limit: (count) => ({ onSnapshot: (listener) => {
      listener({ docs: [...rows.entries()].filter(([key]) => key.startsWith(`${name}/`)).map(([, data]) => data)
        .sort((a, b) => String(b[field]).localeCompare(String(a[field]))).slice(0, count).map((data) => ({ data: () => data })) });
      return () => {};
    } }) }),
  });
  let tick = 0;
  const store = createLiveStore({ enabled: true, firestore: async () => ({ collection }),
    now: () => new Date(Date.UTC(2026, 10, 21, 9, 0, tick++)) });
  await store.publish({ lot: { ...lot, lotId: "JOB-WAITING", jobId: "JOB-WAITING" } });
  for (let index = 0; index < 60; index += 1) {
    await store.publish({ lot: { ...lot, lotId: `JOB-OLD-${index}`, jobId: `JOB-OLD-${index}` } });
    assert.equal(await store.retire(`JOB-OLD-${index}`), true);
  }
  assert.equal(await store.retire("JOB-MISSING"), true);
  assert.equal(rows.size, 61, "nothing is deleted or added by retiring");
  let view;
  (await store.watch((snapshot) => { view = snapshot; }))();
  assert.deepEqual(view.lots.map((entry) => entry.lotId), ["JOB-WAITING"]);
});

test("retiring reports an unreachable store without throwing", async () => {
  const unreachable = async () => { throw Object.assign(new Error("unavailable"), { code: 14 }); };
  const store = createLiveStore({ enabled: true, firestore: async () => ({ collection: () => ({ doc: () => ({ get: unreachable, update: unreachable }) }) }) });
  assert.equal(await store.retire("JOB-1"), false);
});

test("Firestore retiring leaves an approved card alone and reports a failed write", async () => {
  const writes = [];
  let status = "approved";
  const store = createLiveStore({ enabled: true, firestore: async () => ({ collection: () => ({ doc: () => ({
    get: async () => ({ exists: true, data: () => ({ status }) }),
    update: async (data) => { writes.push(data); throw Object.assign(new Error("unavailable"), { code: 14 }); },
  }) }) }) });
  assert.equal(await store.retire("JOB-1"), true);
  assert.deepEqual(writes, []);
  status = "planned";
  assert.equal(await store.retire("JOB-1"), false);
  assert.equal(writes.length, 1);
});
