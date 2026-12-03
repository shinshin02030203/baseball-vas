(function (root) {
  'use strict';
  const S = root.VasSurvey;
  function newRecord(id, date) {
    return { id: id, date: date || S.dateJst(), name: '', screens: {}, updatedAt: Date.now() };
  }
  function currentBase(screen) {
    const item = S.latest(screen);
    return screen.pending.length ? { after: item.id } : { version: item ? item.version : 0 };
  }
  function editSnapshot(record, key) {
    const screen = S.screenOf(record, key);
    const item = S.latest(screen);
    return screen.draft ?
      { payload: Object.assign({}, screen.draft.payload), base: Object.assign({}, screen.draft.base) } :
      { payload: item ? Object.assign({}, item.payload) : S.emptyPayload(key), base: currentBase(screen) };
  }
  function saveDraft(record, key, snapshot) {
    const screen = S.screenOf(record, key);
    screen.draft = { payload: Object.assign({}, snapshot.payload), base: settledBase(screen, snapshot.base) };
    record.screens[key] = screen;
    record.updatedAt = Date.now();
  }
  function randomId() {
    const bytes = new Uint8Array(16);
    root.crypto.getRandomValues(bytes);
    return Array.from(bytes, function (byte) { return ('0' + byte.toString(16)).slice(-2); }).join('');
  }
  function settledBase(screen, base) {
    const version = screen.receipts && screen.receipts[base.after];
    return version === undefined ? Object.assign({}, base) : { version: version };
  }
  function confirm(record, key, snapshot, localOnly) {
    const screen = S.screenOf(record, key);
    const payload = S.cleanPayload(key, snapshot.payload);
    const item = { id: randomId(), base: settledBase(screen, snapshot.base), payload: payload, updatedAt: Date.now() };
    if (localOnly) {
      screen.cloud = { payload: payload, version: (screen.cloud ? screen.cloud.version : 0) + 1, updatedAt: item.updatedAt };
    } else {
      screen.pending.push(item);
    }
    screen.draft = null;
    record.screens[key] = screen;
    record.updatedAt = item.updatedAt;
  }
  function newerCloud(screen, remote) {
    if (remote && (!screen.cloud || remote.version >= screen.cloud.version)) screen.cloud = remote;
  }
  function adoptRemote(record, remote) {
    S.screenIds.forEach(function (key) {
      if (!remote.screens[key]) return;
      const screen = S.screenOf(record, key);
      newerCloud(screen, remote.screens[key]);
      if (screen.conflict && (!screen.conflict.remote || screen.cloud.version > screen.conflict.remote.version)) {
        screen.conflict.remote = screen.cloud;
      }
      record.screens[key] = screen;
    });
    record.date = remote.date;
    record.updatedAt = Math.max(record.updatedAt, remote.updatedAt);
  }
  function rebase(record, key, from, to) {
    const screen = record.screens[key];
    const bases = screen.pending.concat(screen.draft ? [screen.draft] : []);
    bases.forEach(function (entry) {
      if (entry.base.after === from) entry.base = Object.assign({}, to);
    });
  }
  function completeSend(record, key, operationId, result) {
    const screen = S.screenOf(record, key);
    if (!screen.pending.length || screen.pending[0].id !== operationId) return;
    newerCloud(screen, result.remote);
    if (result.conflict) {
      screen.conflict = { remote: screen.cloud };
    } else {
      screen.pending.shift();
      screen.conflict = null;
      screen.receipts = screen.receipts || {};
      screen.receipts[operationId] = result.version;
      const ids = Object.keys(screen.receipts);
      if (ids.length > 32) delete screen.receipts[ids[0]];
      rebase(record, key, operationId, { version: result.version });
    }
    if (result.date) record.date = result.date;
    record.updatedAt = Math.max(record.updatedAt, result.remote ? result.remote.updatedAt : 0);
  }
  function resolveConflict(record, key, useLocal, expectedVersion, expectedLocalId) {
    const screen = S.screenOf(record, key);
    if (!screen.conflict || !screen.pending.length) return false;
    const remote = screen.conflict.remote;
    const last = screen.pending[screen.pending.length - 1];
    const version = remote ? remote.version : 0;
    if (version !== expectedVersion || last.id !== expectedLocalId) return false;
    const discarded = screen.pending.slice();
    screen.pending = [];
    screen.conflict = null;
    newerCloud(screen, remote);
    if (useLocal) {
      const replacement = { id: randomId(), base: { version: version }, payload: last.payload, updatedAt: Date.now() };
      screen.pending.push(replacement);
      rebase(record, key, last.id, { after: replacement.id });
    } else if (screen.draft && discarded.some(function (item) { return item.id === screen.draft.base.after; })) {
      screen.draft.base = { version: version };
    }
    record.updatedAt = Date.now();
    return true;
  }
  function queueInfo(records) {
    return records.reduce(function (stats, record) {
      S.screenIds.forEach(function (key) {
        const screen = S.screenOf(record, key);
        if (screen.pending.length) stats.pending += 1;
        if (screen.conflict) stats.conflicts += 1;
      });
      return stats;
    }, { pending: 0, conflicts: 0 });
  }
  function open(namespace) {
    return new Promise(function (resolve, reject) {
      const request = root.indexedDB.open('baseball-vas:' + namespace, 1);
      request.onupgradeneeded = function () { request.result.createObjectStore('participants', { keyPath: 'id' }); };
      request.onerror = request.onblocked = function () { reject(new Error('storage-unavailable')); };
      request.onsuccess = function () {
        const db = request.result;
        db.onversionchange = function () { db.close(); };
        function transaction(mode, run) {
          return new Promise(function (done, fail) {
            const tx = db.transaction('participants', mode);
            const store = tx.objectStore('participants');
            let value;
            let failure;
            tx.oncomplete = function () { done(value); };
            tx.onabort = tx.onerror = function () { fail(failure || new Error('storage-failed')); };
            run(store, function (result) { value = result; }, function (error) {
              failure = error;
              tx.abort();
            });
          });
        }
        const data = {
          list: function () {
            return transaction('readonly', function (store, done) {
              const req = store.getAll();
              req.onsuccess = function () { done(req.result); };
            });
          },
          change: function (id, change) {
            return transaction('readwrite', function (store, done, abort) {
              const req = store.get(id);
              req.onsuccess = function () {
                try {
                  const record = req.result || newRecord(id);
                  change(record);
                  store.put(record);
                  done(record);
                } catch (error) { abort(error); }
              };
            });
          },
          importRemote: function (remotes) {
            return transaction('readwrite', function (store) {
              remotes.forEach(function (remote) {
                const req = store.get(remote.id);
                req.onsuccess = function () {
                  const record = req.result || newRecord(remote.id, remote.date);
                  if (!req.result) record.updatedAt = 0;
                  adoptRemote(record, remote);
                  store.put(record);
                };
              });
            });
          },
          close: function () { db.close(); }
        };
        resolve(data);
      };
    });
  }
  root.VasStorage = { open, newRecord, editSnapshot, saveDraft, confirm, completeSend, adoptRemote, resolveConflict, queueInfo };
}(typeof window === 'undefined' ? globalThis : window));
