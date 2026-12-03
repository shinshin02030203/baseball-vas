'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../survey.js');
require('../storage.js');
require('../csv-export.js');
const S = globalThis.VasSurvey;
const D = globalThis.VasStorage;
const C = globalThis.VasCsv;

function parseCsv(csv) {
  const rows = [[]];
  let value = '';
  let quoted = false;
  for (let i = 1; i < csv.length; i += 1) {
    const char = csv[i];
    if (char === '"') {
      if (quoted && csv[i + 1] === '"') { value += '"'; i += 1; }
      else quoted = !quoted;
    } else if (!quoted && (char === ',' || char === '\r')) {
      rows[rows.length - 1].push(value);
      value = '';
      if (char === '\r') {
        assert.equal(csv[++i], '\n');
        if (i + 1 !== csv.length) rows.push([]);
      }
    } else value += char;
  }
  assert.equal(quoted, false);
  return rows;
}
function commit(record, key, payload, localOnly) {
  const edit = D.editSnapshot(record, key);
  Object.assign(edit.payload, payload);
  D.confirm(record, key, edit, localOnly);
}
function response(version, payload) {
  return { version, payload, updatedAt: 12345678 };
}

test('JST date boundary, participant ID normalization, and survey ordering', () => {
  assert.equal(S.safeId('　P01  '), 'P01');
  assert.equal(S.safeId('P/01'), null);
  assert.equal(S.safeId('__internal__'), null);
  assert.equal(S.dateJst(Date.parse('2026-12-03T14:59:59Z')), '2026-12-03');
  assert.equal(S.dateJst(Date.parse('2026-12-03T15:00:00Z')), '2026-12-04');
  assert.equal(S.screenIds.filter(key => S.screens[key].midpoint).length, 4);
  assert.deepEqual(S.groups.pitching.screens, ['pitchingUnapplied', 'pitchingWater', 'pitchingRosin']);
  assert.equal(S.screenIds.slice(1).reduce((sum, key) => sum + S.screens[key].items.length, 0), 27);
});

test('opening, draft editing, confirming, and re-editing preserve the correct states', () => {
  const record = D.newRecord('P01');
  const key = 'preUnapplied';
  const working = D.editSnapshot(record, key);
  assert.deepEqual(working.payload, { npb: 50, university: 50, mlb: 50 });
  assert.equal(S.latest(S.screenOf(record, key)), null);
  working.payload.npb = 0;
  D.saveDraft(record, key, working);
  assert.equal(S.status(S.screenOf(record, key)), '回答途中');
  assert.equal(S.summary(record, 'pre').count, 0);
  D.confirm(record, key, working, true);
  const edit = D.editSnapshot(record, key);
  assert.deepEqual(edit.payload, { npb: 0, university: 50, mlb: 50 });
  edit.payload.university = 100;
  D.saveDraft(record, key, edit);
  assert.equal(S.latest(S.screenOf(record, key)).payload.university, 50);
  D.confirm(record, key, edit, true);
  assert.equal(S.latest(S.screenOf(record, key)).payload.university, 100);
  assert.equal(S.summary(record, 'pre').count, 3);
  assert.throws(() => S.cleanPayload(key, { npb: 101, university: 0, mlb: 0 }));
  assert.equal(S.cleanPayload(key, { npb: 11.34, university: 0, mlb: 100 }).npb, 11.3);
});

test('saved queue survives a reload and acknowledgments rebase later local edits', () => {
  const key = 'frictionWater';
  let record = D.newRecord('P01');
  commit(record, key, { slip: 15 }, false);
  const mounted = D.editSnapshot(record, key);
  const first = S.screenOf(record, key).pending[0];
  commit(record, key, { slip: 22 }, false);
  record = JSON.parse(JSON.stringify(record));
  D.completeSend(record, key, first.id, { version: 1, remote: response(1, first.payload) });
  const screen = S.screenOf(record, key);
  assert.deepEqual(screen.pending[0].base, { version: 1 });
  assert.equal(S.latest(screen).payload.slip, 22);
  mounted.payload.force = 24;
  D.saveDraft(record, key, mounted);
  assert.deepEqual(screen.draft.base, { version: 1 });
  const second = screen.pending[0];
  D.completeSend(record, key, first.id, { version: 1, remote: response(1, first.payload) });
  assert.equal(screen.pending[0].id, second.id);
});

test('conflict decisions and new remote changes preserve independent conditions and drafts', () => {
  const key = 'frictionWater';
  const record = D.newRecord('P01');
  record.name = '端末氏名';
  commit(record, key, { slip: 33 }, false);
  const local = S.screenOf(record, key).pending[0];
  const remote = response(2, { slip: 100, force: 65 });
  D.completeSend(record, key, local.id, { conflict: true, remote });
  D.adoptRemote(record, { id: 'P01', date: '2026-12-03', updatedAt: 90000000,
    screens: { frictionRosin: response(1, { slip: 20, force: 33 }) } });
  assert.equal(record.name, '端末氏名');
  assert.equal(S.latest(S.screenOf(record, key)).payload.slip, 33);
  assert.equal(S.latest(S.screenOf(record, 'frictionRosin')).payload.slip, 20);
  assert.equal(D.resolveConflict(record, key, true, 1, local.id), false);
  assert.equal(D.resolveConflict(record, key, true, 2, local.id), true);
  const retry = S.screenOf(record, key).pending[0];
  assert.deepEqual(retry.base, { version: 2 });
  assert.notEqual(retry.id, local.id);
  const other = response(3, { slip: 70, force: 65 });
  D.completeSend(record, key, retry.id, { conflict: true, remote: other });
  assert.equal(D.resolveConflict(record, key, false, 3, retry.id), true);
  assert.equal(S.latest(S.screenOf(record, key)).payload.slip, 70);
  assert.deepEqual(D.queueInfo([record]), { pending: 0, conflicts: 0 });
});

test('CSV has the exact schema, quoted text, UTF-8 BOM, blanks, and formula protection', () => {
  const p2 = D.newRecord('P02', '2026-12-03');
  const p1 = D.newRecord('P01', '2026-12-03');
  p1.name = 'テスト，氏名';
  commit(p1, 'preBasic', { pitchType: '  =1+1', rosinFrequency: 95, rosinReason: '理由,"記号"\n次の行' }, false);
  commit(p1, 'frictionRosin', { slip: 100, force: 31.2 }, false);
  commit(p1, 'frictionUnapplied', { slip: 0 }, false);
  const draft = D.editSnapshot(p1, 'frictionUnapplied');
  draft.payload.slip = 77;
  D.saveDraft(p1, 'frictionUnapplied', draft);
  const csv = C.build([p2, p1]);
  assert.equal(Buffer.from(csv).subarray(0, 3).toString('hex'), 'efbbbf');
  const [headers, first, second] = parseCsv(csv);
  for (const row of [headers, first, second]) assert.equal(row.length, 33);
  assert.deepEqual(headers, C.columns);
  assert.deepEqual(first.slice(0, 6), ['P01', 'テスト，氏名', '2026-12-03', "'  =1+1", '95', '理由,"記号"\n次の行']);
  assert.deepEqual(first.slice(18, 24), ['0.0', '50.0', '', '', '100.0', '31.2']);
  assert.equal(second[0], 'P02');
  assert.equal(second[1], '');
  assert.equal(second[32], '');
  assert.equal(C.filename('P01'), 'P01_VAS.csv');
  assert.equal(C.filename(), 'All_Participants_VAS.csv');
});
