'use strict';
// Two independent compat SDK clients against the Firestore Emulator.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const firebase = require('firebase/compat/app');
require('firebase/compat/firestore');
require('../survey.js');
require('../storage.js');
const S = globalThis.VasSurvey;
const D = globalThis.VasStorage;
const uid = 'Cc651tPKQDbiFPs3darg6z8frli2';
const script = readFileSync(join(__dirname, '..', 'firebase-service.js'), 'utf8');
const loadService = vm.runInThisContext('(function (window) {\n' + script + '\n})');

function client(label) {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  assert.ok(host, 'Use firebase emulators:exec.');
  const url = new URL('http://' + host);
  const config = { projectId: 'demo-baseball-vas', apiKey: 'demo', authDomain: 'example.test', appId: 'demo' };
  const app = firebase.initializeApp(config, label);
  const db = app.firestore();
  db.useEmulator(url.hostname, Number(url.port), { mockUserToken: { sub: uid } });
  const mockAuth = {
    currentUser: { uid },
    onAuthStateChanged: callback => { queueMicrotask(callback); return () => {}; }
  };
  const root = {
    VasSurvey: S,
    VAS_FIREBASE_CONFIG: config,
    firebase: { apps: [app], auth: {}, firestore: firebase.firestore,
      app: () => ({ auth: () => mockAuth, firestore: () => db }) }
  };
  loadService(root);
  return { cloud: root.VasCloud, app, db };
}
function commit(record, key, payload) {
  const edit = D.editSnapshot(record, key);
  Object.assign(edit.payload, payload);
  D.confirm(record, key, edit, false);
  return S.screenOf(record, key).pending[0];
}

test('iPad and PC clients sync only confirmed, whitelisted values and reconcile independent edits', async () => {
  const ipad = client('iPad-fixture');
  const pc = client('pc-fixture');
  try {
    const a = D.newRecord('TEST-SYNC', '2026-12-03');
    a.name = '端末の氏名';
    const first = D.editSnapshot(a, 'frictionWater');
    first.payload.slip = 0;
    D.saveDraft(a, 'frictionWater', first);
    assert.equal((await pc.cloud.pull(uid)).some(row => row.id === a.id), false);
    const op = commit(a, 'frictionWater', { force: 100, name: a.name });
    const written = await ipad.cloud.send(uid, a, 'frictionWater', op);
    assert.equal(written.version, 1);
    assert.equal(written.remote.payload.slip, 0);
    assert.equal(written.remote.payload.force, 100);
    assert.ok(written.remote.updatedAt > 0);
    D.completeSend(a, 'frictionWater', op.id, written);
    const b = D.newRecord(a.id);
    D.adoptRemote(b, (await pc.cloud.pull(uid)).find(row => row.id === a.id));
    assert.equal(b.name, '');
    assert.equal(b.date, '2026-12-03');
    assert.equal(S.latest(S.screenOf(b, 'frictionWater')).payload.slip, 0);
    const raw = (await pc.db.collection('participants').doc(a.id).get()).data();
    assert.equal(JSON.stringify(raw).includes(a.name), false);
    assert.equal(Object.hasOwn(raw.frictionWater.payload, 'name'), false);

    const pcChange = commit(b, 'frictionWater', { slip: 35.1 });
    await ipad.db.disableNetwork();
    const ipadQueued = commit(a, 'frictionWater', { slip: 88.8 });
    assert.equal(D.queueInfo([a]).pending, 1);
    const pcAck = await pc.cloud.send(uid, b, 'frictionWater', pcChange);
    D.completeSend(b, 'frictionWater', pcChange.id, pcAck);
    await ipad.db.enableNetwork();
    const retry = await ipad.cloud.send(uid, a, 'frictionWater', op);
    assert.equal(retry.version, 1);
    assert.equal(retry.remote.version, 2);
    const conflict = await ipad.cloud.send(uid, a, 'frictionWater', ipadQueued);
    assert.equal(conflict.conflict, true);
    assert.equal(conflict.remote.payload.slip, 35.1);
    D.completeSend(a, 'frictionWater', ipadQueued.id, conflict);

    const rosin = commit(a, 'frictionRosin', { slip: 67.9 });
    const rosinAck = await ipad.cloud.send(uid, a, 'frictionRosin', rosin);
    D.completeSend(a, 'frictionRosin', rosin.id, rosinAck);
    assert.equal(D.resolveConflict(a, 'frictionWater', true, 2, ipadQueued.id), true);
    const retryLocal = S.screenOf(a, 'frictionWater').pending[0];
    const resolved = await ipad.cloud.send(uid, a, 'frictionWater', retryLocal);
    D.completeSend(a, 'frictionWater', retryLocal.id, resolved);
    assert.equal(resolved.version, 3);
    const downloaded = (await pc.cloud.pull(uid)).find(row => row.id === a.id);
    assert.equal(downloaded.screens.frictionWater.payload.slip, 88.8);
    assert.equal(downloaded.screens.frictionRosin.payload.slip, 67.9);
    assert.equal(a.name, '端末の氏名');
    assert.deepEqual(D.queueInfo([a]), { pending: 0, conflicts: 0 });
  } finally {
    await Promise.all([ipad.app.delete(), pc.app.delete()]);
  }
});
