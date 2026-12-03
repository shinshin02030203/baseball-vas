(function (root) {
  'use strict';
  const S = root.VasSurvey;
  const config = root.VAS_FIREBASE_CONFIG || {};
  const fields = ['apiKey', 'authDomain', 'projectId', 'appId'];
  const configured = fields.every(function (key) { return typeof config[key] === 'string' && config[key].trim(); });
  const partial = !configured && fields.some(function (key) { return Boolean(config[key]); });
  const sdk = 'https://www.gstatic.com/firebasejs/13.3.0/';
  let loading;
  let clients;

  function deadline(promise, ms) {
    let timer;
    const timeout = new Promise(function (resolve, reject) {
      timer = setTimeout(function () { reject(new Error('network-timeout')); }, ms || 7500);
    });
    return Promise.race([promise, timeout]).finally(function () { clearTimeout(timer); });
  }
  function script(file) {
    return new Promise(function (resolve, reject) {
      const element = document.createElement('script');
      const timer = setTimeout(function () {
        element.remove();
        reject(new Error('sdk-timeout'));
      }, 5000);
      element.src = sdk + file;
      element.crossOrigin = 'anonymous';
      element.onload = function () { clearTimeout(timer); resolve(); };
      element.onerror = function () { clearTimeout(timer); element.remove(); reject(new Error('sdk-unavailable')); };
      document.head.appendChild(element);
    });
  }
  function initialize() {
    if (clients) return Promise.resolve(clients);
    if (loading) return loading;
    loading = (async function () {
      if (!root.firebase) await script('firebase-app-compat.js');
      await Promise.all([
        root.firebase.auth ? Promise.resolve() : script('firebase-auth-compat.js'),
        root.firebase.firestore ? Promise.resolve() : script('firebase-firestore-compat.js')
      ]);
      const app = root.firebase.apps.length ? root.firebase.app() : root.firebase.initializeApp(config);
      const auth = app.auth();
      const db = app.firestore();
      await deadline(new Promise(function (resolve, reject) {
        const unsubscribe = auth.onAuthStateChanged(function () { unsubscribe(); resolve(); }, reject);
      }));
      clients = { auth: auth, db: db };
      return clients;
    }()).finally(function () { loading = null; });
    return loading;
  }
  function requireUser(c, uid) {
    if (!c.auth.currentUser || c.auth.currentUser.uid !== uid) throw new Error('session-ended');
  }
  async function verify(uid) {
    const c = await initialize();
    requireUser(c, uid);
    try {
      await deadline(c.db.collection('experimenters').doc(uid).get({ source: 'server' }));
    } catch (error) {
      if (error.code === 'permission-denied') throw new Error('experimenter-denied');
      throw error;
    }
    requireUser(c, uid);
    return c.auth.currentUser;
  }
  async function signIn(email, password) {
    const c = await initialize();
    await c.auth.setPersistence(root.firebase.auth.Auth.Persistence.LOCAL);
    const result = await c.auth.signInWithEmailAndPassword(email, password);
    try {
      return await verify(result.user.uid);
    } catch (error) {
      await c.auth.signOut();
      throw error;
    }
  }
  async function signOut() {
    if (clients) await clients.auth.signOut();
  }
  function timestamp(value) {
    return value && typeof value.toMillis === 'function' ? value.toMillis() : 0;
  }
  function decodeResponse(data, key) {
    if (!data) return null;
    return { payload: S.cleanPayload(key, data.payload), version: data.version, updatedAt: timestamp(data.updatedAt), updatedBy: data.updatedBy };
  }
  function decodeRecord(doc) {
    const data = doc.data();
    const screens = {};
    S.screenIds.forEach(function (key) {
      if (data[key]) screens[key] = decodeResponse(data[key], key);
    });
    return { id: doc.id, date: data.date, screens: screens, updatedAt: timestamp(data.updatedAt) };
  }
  async function pull(uid) {
    const c = await initialize();
    await verify(uid);
    const result = await deadline(c.db.collection('participants').get({ source: 'server' }));
    requireUser(c, uid);
    return result.docs.map(decodeRecord);
  }
  async function send(uid, record, key, operation) {
    const c = await initialize();
    requireUser(c, uid);
    const participant = c.db.collection('participants').doc(record.id);
    const receipt = participant.collection('receipts').doc(operation.id);
    const payload = S.cleanPayload(key, operation.payload);
    const result = await deadline(c.db.runTransaction(async function (tx) {
      requireUser(c, uid);
      const snapshot = await tx.get(participant);
      const prior = await tx.get(receipt);
      const data = snapshot.exists ? snapshot.data() : {};
      const remote = decodeResponse(data[key], key);
      if (prior.exists) return { version: prior.data().version };
      const version = remote ? remote.version : 0;
      if (operation.base.version !== version) return { conflict: true, remote: remote };
      const serverTime = root.firebase.firestore.FieldValue.serverTimestamp();
      const patch = { updatedAt: serverTime, updatedBy: uid, changedScreen: key };
      patch[key] = { payload: payload, version: version + 1, mutationId: operation.id, updatedAt: serverTime, updatedBy: uid };
      if (snapshot.exists) {
        tx.update(participant, patch);
      } else {
        patch.participantId = record.id;
        patch.date = record.date;
        patch.createdAt = serverTime;
        tx.set(participant, patch);
      }
      tx.set(receipt, { screen: key, version: version + 1, updatedAt: serverTime, updatedBy: uid });
      return { version: version + 1 };
    }), 12000);
    if (result.conflict) return result;
    const confirmed = await deadline(participant.get({ source: 'server' }));
    result.remote = decodeResponse(confirmed.data()[key], key);
    result.date = confirmed.data().date;
    return result;
  }
  root.VasCloud = { configured, partial, project: config.projectId, initialize, verify, signIn, signOut, pull, send, deadline };
}(window));
