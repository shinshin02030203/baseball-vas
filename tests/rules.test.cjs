'use strict';
// This suite runs only against the Firestore Emulator.
const { before, after, test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { deleteDoc, doc, getDoc, setDoc, serverTimestamp, writeBatch } = require('firebase/firestore');
const uid = 'Cc651tPKQDbiFPs3darg6z8frli2';
let environment;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Use firebase emulators:exec.');
  environment = await initializeTestEnvironment({
    projectId: 'demo-baseball-vas',
    firestore: { rules: readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8') }
  });
});
after(async () => { if (environment) await environment.cleanup(); });

function write(db, id, options = {}) {
  const mutation = options.mutation || '0'.repeat(32);
  const value = options.score === undefined ? 50 : options.score;
  const version = options.version || 1;
  const key = options.key || 'frictionWater';
  const now = serverTimestamp();
  const data = {
    changedScreen: key, updatedAt: now, updatedBy: uid,
    [key]: { payload: { slip: value, force: 0, ...options.extraPayload }, version, updatedAt: now, updatedBy: uid, mutationId: mutation }
  };
  const batch = writeBatch(db);
  const parent = doc(db, 'participants', id);
  if (options.extra) Object.assign(data, options.extra);
  if (options.update) batch.update(parent, data);
  else batch.set(parent, { ...data, participantId: id, createdAt: now, date: '2026-12-03' });
  if (!options.noReceipt) {
    batch.set(doc(parent, 'receipts', mutation), { screen: key, version, updatedAt: now, updatedBy: uid });
  }
  return batch.commit();
}

test('rules enforce the allowlist, strict response schema, and atomic versioned writes', async () => {
  const admin = environment.authenticatedContext(uid).firestore();
  const stranger = environment.authenticatedContext('stranger').firestore();
  const nobody = environment.unauthenticatedContext().firestore();
  await assertSucceeds(write(admin, 'P01'));
  await assertSucceeds(getDoc(doc(admin, 'participants', 'P01')));
  await assertSucceeds(getDoc(doc(admin, 'experimenters', uid)));
  await assertFails(getDoc(doc(stranger, 'experimenters', 'stranger')));
  await assertFails(getDoc(doc(nobody, 'participants', 'P01')));
  await assertFails(getDoc(doc(stranger, 'participants', 'P01')));
  await assertFails(getDoc(doc(stranger, 'participants', 'P01', 'receipts', '0'.repeat(32))));
  await assertFails(write(nobody, 'P00'));
  await assertFails(write(stranger, 'P02'));
  await assertFails(setDoc(doc(stranger, 'experimenters', 'stranger'), { enabled: true }));
  await assertFails(deleteDoc(doc(admin, 'participants', 'P01')));
  await assertFails(write(admin, 'P03', { extra: { name: 'fixture' } }));
  await assertFails(write(admin, 'P03A', { extraPayload: { name: 'fixture' } }));
  await assertFails(write(admin, 'P04', { score: 100.1 }));
  await assertFails(write(admin, 'P04A', { score: -0.1 }));
  await assertFails(write(admin, 'P05', { score: '50.0' }));
  await assertFails(write(admin, 'P06', { noReceipt: true }));
  await assertFails(write(admin, 'P01', { update: true, version: 1, mutation: '1'.repeat(32) }));
  await assertSucceeds(write(admin, 'P01', { update: true, version: 2, mutation: '2'.repeat(32), score: 99.9 }));
  await assertSucceeds(write(admin, 'P01', { update: true, version: 1, mutation: '3'.repeat(32), key: 'frictionRosin' }));
  const result = (await getDoc(doc(admin, 'participants', 'P01'))).data();
  if (result.frictionWater.payload.slip !== 99.9 || result.frictionRosin.payload.slip !== 50) {
    throw new Error('Independent screens were not preserved.');
  }
});
