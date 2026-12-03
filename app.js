(function (root) {
  'use strict';
  const S = root.VasSurvey;
  const Store = root.VasStorage;
  const Cloud = root.VasCloud;
  const CSV = root.VasCsv;
  const Admin = root.VasAdmin;
  const Response = root.VasResponse;
  const el = Admin.el;
  const button = Admin.button;
  const main = document.getElementById('main');
  const warning = document.getElementById('storage-warning');
  const section = document.getElementById('section');
  const scope = new URL('./', document.baseURI).pathname;
  const settings = 'baseball-vas:' + scope + ':' + (Cloud.configured ? Cloud.project : 'local') + ':';
  const sessionKey = settings + 'session';
  let session = null;
  let view = { page: 'loading' };
  let statusPanel = null;
  let csvUrl = null;
  let bootError = '';
  let workerState = '準備中';
  const storageMessage = '端末内への保存が完了していません．画面を閉じずに，操作をやり直してください．';

  function setting(key) {
    try { return root.localStorage.getItem(key); } catch (error) { return null; }
  }
  function setSetting(key, value) {
    try {
      if (value === null) root.localStorage.removeItem(key);
      else root.localStorage.setItem(key, value);
      return true;
    } catch (error) { return false; }
  }
  function showStorage(message) {
    warning.textContent = message || '';
    warning.hidden = !message;
  }
  function active(current) { return current === session; }
  function records(current) { return Array.from(current.records.values()); }
  function selected(id) { return session.records.get(id); }
  async function reload(current) {
    const data = await current.db.list();
    current.records = new Map(data.map(function (record) { return [record.id, record]; }));
  }
  async function setRecord(current, id, change) {
    const record = await current.db.change(id, change);
    current.records.set(id, record);
    if (active(current)) showStatus();
    return record;
  }
  function showStatus() {
    if (!session || !statusPanel || !statusPanel.isConnected) return;
    const stats = Store.queueInfo(records(session));
    const app = session;
    let state = 'クラウド接続未設定（ローカル検証モード）';
    if (Cloud.configured) {
      if (app.running) state = 'クラウド同期中';
      else if (stats.conflicts) state = 'クラウド同期失敗（競合あり）';
      else if (app.syncError && navigator.onLine !== false) state = 'クラウド同期失敗';
      else if (stats.pending) state = '端末内保存済み・同期待ち';
      else if (navigator.onLine === false) state = 'オフライン（端末内データを表示）';
      else if (app.lastSync) state = 'クラウド同期済み';
      else state = 'クラウド未確認';
    }
    statusPanel.querySelector('[data-sync]').textContent = state;
    statusPanel.querySelector('[data-last]').textContent = Admin.displayDate(app.lastSync);
    statusPanel.querySelector('[data-pending]').textContent = stats.pending ?
      stats.pending + ' 画面' + (stats.conflicts ? '（競合 ' + stats.conflicts + ' 画面）' : '') : 'なし';
    statusPanel.querySelector('[data-worker]').textContent = workerState;
    const conflicts = statusPanel.querySelector('[data-conflicts]');
    if (conflicts) conflicts.hidden = stats.conflicts === 0;
  }
  function go(next) {
    if (csvUrl) { URL.revokeObjectURL(csvUrl); csvUrl = null; }
    view = next;
    render(true);
    root.scrollTo(0, 0);
  }
  function resetToLogin(message) {
    const current = session;
    session = null;
    if (current) {
      current.db.close();
      current.records.clear();
    }
    bootError = message || '';
    showStorage('');
    go({ page: 'login' });
  }
  async function logout() {
    const current = session;
    if (!setSetting(sessionKey, null) && current && !current.localOnly) {
      try { await Cloud.signOut(); }
      catch (error) {
        showStorage('ログアウト情報を端末に保存できませんでした．端末をロックし，オンラインで再試行してください．');
        return;
      }
    }
    resetToLogin();
    if (current && !current.localOnly) await Cloud.signOut().catch(function () {});
  }
  async function openSession(uid, localOnly) {
    let db;
    try {
      db = await Store.open(JSON.stringify([scope, Cloud.configured ? Cloud.project : 'local', uid]));
      const current = {
        uid: uid, localOnly: localOnly, db: db, records: new Map(), running: false, needPull: false, needSend: false,
        syncError: false, lastSync: Number(setting(settings + 'sync:' + uid)) || 0,
        filters: { query: '', group: 'all', state: 'all' }
      };
      await reload(current);
      session = current;
      go({ page: 'home' });
      void sync(true);
    } catch (error) {
      if (db) db.close();
      resetToLogin('端末内データを開けません．通常のブラウズで開き直し，端末の空き容量とブラウザ設定を確認してください．');
    }
  }
  function markSync(current) {
    current.lastSync = Date.now();
    setSetting(settings + 'sync:' + current.uid, String(current.lastSync));
  }
  async function refreshCloud(current) {
    const remote = await Cloud.pull(current.uid);
    if (!active(current)) return false;
    await current.db.importRemote(remote);
    await reload(current);
    if (!active(current)) return false;
    markSync(current);
    return true;
  }
  async function sendQueue(current) {
    await reload(current);
    for (const item of records(current)) {
      for (const key of S.screenIds) {
        while (active(current) && navigator.onLine !== false) {
          const record = current.records.get(item.id);
          const screen = S.screenOf(record, key);
          const operation = screen.pending[0];
          if (!operation || screen.conflict) break;
          const result = await Cloud.send(current.uid, record, key, operation);
          if (!active(current)) return;
          await setRecord(current, record.id, function (latest) { Store.completeSend(latest, key, operation.id, result); });
          if (!result.conflict) markSync(current);
        }
      }
    }
  }
  function denied(current, error) {
    if (!active(current)) return false;
    if (error.message !== 'experimenter-denied' && error.message !== 'session-ended') return false;
    void logout();
    return true;
  }
  function updateManagement(current) {
    if (!active(current)) return;
    if (view.page === 'detail') render(false);
    if (view.page === 'admin' && !(document.activeElement && document.activeElement.closest('.filters'))) render(false);
  }
  function sync(pull) {
    const current = session;
    if (!current || current.localOnly || navigator.onLine === false) {
      showStatus();
      return Promise.resolve(false);
    }
    current.needPull = current.needPull || pull;
    current.needSend = true;
    if (current.job) return current.job;
    current.running = true;
    showStatus();
    current.job = (async function () {
      try {
        do {
          const refresh = current.needPull;
          current.needPull = false;
          current.needSend = false;
          if (refresh) await refreshCloud(current);
          if (active(current)) await sendQueue(current);
        } while (active(current) && (current.needPull || current.needSend));
        current.syncError = false;
        return true;
      } catch (error) {
        denied(current, error);
        current.syncError = true;
        return false;
      } finally {
        current.running = false;
        current.job = null;
        if (active(current)) {
          showStatus();
          updateManagement(current);
        }
      }
    }());
    return current.job;
  }
  function login() {
    const wrap = el('section', null, 'login flow');
    wrap.append(el('h1', '実験者ログイン'));
    if (bootError) wrap.append(el('p', bootError, 'alert'));
    if (!Cloud.configured) {
      wrap.append(el('p', Cloud.partial ? 'Firebase設定の必須項目が不足しています．' :
        'クラウド接続未設定．', 'notice'));
      wrap.append(button('ローカル検証を開始', function (event) {
        event.currentTarget.disabled = true;
        setSetting(sessionKey, 'validation');
        void openSession('validation', true);
      }, 'primary'));
      return wrap;
    }
    const form = el('form');
    const mail = el('input');
    mail.type = 'email';
    mail.required = true;
    mail.autocomplete = 'username';
    const password = el('input');
    password.type = 'password';
    password.required = true;
    password.autocomplete = 'current-password';
    const error = el('p', null, 'alert inline-message');
    error.hidden = true;
    error.setAttribute('role', 'alert');
    const submit = button('ログイン', null, 'primary');
    submit.type = 'submit';
    const actions = el('div', null, 'actions');
    actions.append(submit);
    form.append(Admin.field('メールアドレス', mail, 'experimenter-email'),
      Admin.field('パスワード', password, 'experimenter-password'), error, actions);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      submit.disabled = true;
      error.hidden = true;
      try {
        if (navigator.onLine === false) throw new Error('offline');
        const user = await Cloud.signIn(mail.value.trim(), password.value);
        password.value = '';
        if (!setSetting(sessionKey, user.uid)) throw new Error('session-storage');
        await openSession(user.uid, false);
      } catch (problem) {
        password.value = '';
        if (problem.message === 'session-storage') await Cloud.signOut().catch(function () {});
        error.textContent = problem.message === 'offline' ? '初回ログインにはインターネット接続が必要です．' :
          problem.message === 'experimenter-denied' ? 'このアカウントに実験者権限が設定されていません．' :
          problem.message === 'session-storage' ? '端末にログイン状態を保存できませんでした．ブラウザ設定を確認してください．' :
          'ログインできませんでした．入力内容，接続状態，Firebase設定を確認してください．';
        error.hidden = false;
      } finally { submit.disabled = false; }
    });
    wrap.append(form);
    return wrap;
  }
  function dashboard() {
    const wrap = el('section');
    wrap.append(el('h1', '野球投球に関する官能評価', 'house-title'));
    if (view.message) wrap.append(el('p', view.message, 'notice house-title'));
    const surveyMenu = el('div', null, 'home-grid');
    Object.keys(S.groups).forEach(function (key) {
      surveyMenu.append(button(S.groups[key].title, function () { go({ page: 'participant', group: key }); }, 'menu-button'));
    });
    const menu = el('div', null, 'actions secondary-menu');
    menu.append(button('データ管理', function () { openAdmin(); }), button('CSV出力', function () { go({ page: 'export' }); }));
    wrap.append(surveyMenu, menu);
    statusPanel = el('section', null, 'status-panel flow');
    const grid = el('div', null, 'status-grid');
    [
      ['ログイン状態', 'auth', session.localOnly ? 'ローカル検証中' : '実験者ログイン中'],
      ['クラウド同期状態', 'sync', ''], ['最終同期日時（日本時間）', 'last', ''],
      ['未同期データ', 'pending', ''], ['アプリのオフライン起動', 'worker', '']
    ].forEach(function (item) {
      const block = el('div');
      const value = el('span', item[2]);
      value.setAttribute('data-' + item[1], '');
      block.append(el('strong', item[0]), value);
      grid.append(block);
    });
    const tools = el('div', null, 'actions');
    if (!session.localOnly) {
      tools.append(button('再同期', function () { void sync(true); }));
      const conflict = button('競合の確認', function () { openAdmin(); });
      conflict.setAttribute('data-conflicts', '');
      tools.append(conflict);
    }
    tools.append(button('ログアウト', function () { void logout(); }));
    statusPanel.append(grid, tools, el('p', '端末の保存領域の消去に備え，定期的にCSVを保存してください．', 'small muted'));
    wrap.append(statusPanel);
    return wrap;
  }
  function openAdmin() {
    go({ page: 'admin' });
    void sync(true);
  }
  async function beginParticipant(frame, id, name, acceptedName) {
    const current = session;
    let record;
    try {
      record = await setRecord(current, id, function (item) {
        if (item.name && name !== item.name && item.name !== acceptedName) {
          const error = new Error('name-conflict');
          error.previous = item.name;
          throw error;
        }
        if (item.name !== name) item.updatedAt = Date.now();
        item.name = name;
      });
    } catch (error) {
      if (!active(current) || view !== frame) return;
      if (error.message === 'name-conflict') {
        go({ page: 'name-conflict', id: id, name: name, previous: error.previous, group: frame.group });
      } else {
        showStorage(storageMessage);
      }
      return;
    }
    if (!active(current) || view !== frame) return;
    showStorage('');
    if (frame.group === 'friction') {
      go({ page: 'conditions', id: id });
    } else {
      const order = S.groups[frame.group].screens;
      const next = order.find(function (key) {
        const screen = S.screenOf(record, key);
        return screen.draft || !S.latest(screen);
      });
      openEditor(id, next || order[0], false);
    }
  }
  function nameConflict(frame) {
    const wrap = el('section', null, 'narrow flow');
    wrap.append(el('h1', '氏名を確認'), el('p', '参加者ID「' + frame.id + '」には別の氏名が登録されています．'),
      el('p', '登録済み　' + frame.previous), el('p', '今回の入力　' + frame.name));
    const actions = el('div', null, 'actions');
    actions.append(button('入力画面に戻る', function () {
      go({ page: 'participant', group: frame.group, id: frame.id, name: frame.name });
    }), button('登録済みの氏名を使う', function () {
      void beginParticipant(frame, frame.id, frame.previous, frame.previous);
    }), button('今回の氏名に変更', function () {
      void beginParticipant(frame, frame.id, frame.name, frame.previous);
    }, 'primary'));
    wrap.append(actions);
    return wrap;
  }
  function openEditor(id, key, admin) {
    const record = selected(id);
    if (!record) return;
    go({ page: 'editor', id: id, screen: key, admin: admin, snapshot: Store.editSnapshot(record, key), saving: Promise.resolve(true) });
  }
  function copySnapshot(snapshot) {
    return { payload: Object.assign({}, snapshot.payload), base: Object.assign({}, snapshot.base) };
  }
  function saveDraft(frame, snapshot) {
    const current = session;
    const copy = copySnapshot(snapshot);
    frame.saving = setRecord(current, frame.id, function (record) {
      Store.saveDraft(record, frame.screen, copy);
    }).then(function () {
      if (active(current) && view === frame) showStorage('');
      return true;
    }, function () {
      if (active(current) && view === frame) showStorage(storageMessage);
      return false;
    });
    return frame.saving;
  }
  function answer(frame) {
    const group = S.screens[frame.screen].group;
    const order = S.groups[group].screens;
    const index = order.indexOf(frame.screen);
    const current = session;
    return Response.editor(frame, frame.snapshot, {
      change: function (snapshot) { void saveDraft(frame, snapshot); },
      back: async function () {
        if (!await frame.saving && !await saveDraft(frame, frame.snapshot)) return;
        if (view !== frame || !active(current)) return;
        if (frame.admin) go({ page: 'detail', id: frame.id });
        else if (group === 'friction') go({ page: 'conditions', id: frame.id });
        else if (index > 0) openEditor(frame.id, order[index - 1], false);
        else go({ page: 'home' });
      },
      confirm: async function (snapshot) {
        const copy = copySnapshot(snapshot);
        await frame.saving;
        if (view !== frame || !active(current)) return;
        try {
          await setRecord(current, frame.id, function (record) { Store.confirm(record, frame.screen, copy, current.localOnly); });
        } catch (error) {
          showStorage(storageMessage);
          return;
        }
        if (view !== frame || !active(current)) return;
        showStorage('');
        if (frame.admin) go({ page: 'detail', id: frame.id });
        else if (group === 'friction') go({ page: 'conditions', id: frame.id });
        else if (index + 1 < order.length) openEditor(frame.id, order[index + 1], false);
        else go({ page: 'home', message: S.groups[group].title + 'の回答を端末内に保存しました．' });
        void sync(false);
      }
    });
  }
  function management(frame) {
    const current = session;
    if (frame.page === 'admin') return Admin.list(records(current), {
      home: function () { go({ page: 'home' }); }, csv: function () { go({ page: 'export' }); },
      refresh: function () { void sync(true); }, filters: current.filters,
      open: function (id) { go({ page: 'detail', id: id }); }
    }, current.localOnly);
    return Admin.detail(selected(frame.id), {
      back: openAdmin,
      csv: function () { go({ page: 'export', id: frame.id, back: frame }); },
      edit: function (key) { openEditor(frame.id, key, true); },
      resolve: async function (key, useLocal, version, id) {
        try {
          await setRecord(current, frame.id, function (record) {
            if (!Store.resolveConflict(record, key, useLocal, version, id)) throw new Error('stale-choice');
          });
          if (active(current) && view === frame) render(false);
          void sync(true);
        } catch (error) {
          if (!active(current) || view !== frame) return;
          if (error.message === 'stale-choice') {
            await reload(current);
            render(false);
          } else showStorage(storageMessage);
        }
      }
    }, current.localOnly);
  }
  async function prepareCsv(frame, id, clicked) {
    const current = session;
    const notices = [];
    clicked.disabled = true;
    clicked.textContent = '出力を準備中…';
    try {
      if (current.localOnly) notices.push('ローカル検証モードの端末内データを出力します．');
      else {
        let verified = false;
        if (navigator.onLine !== false) {
          try { verified = await Cloud.deadline(refreshCloud(current), 4300); }
          catch (error) { if (denied(current, error)) return; }
        }
        if (!verified) notices.push('クラウドの最新状態を確認できませんでした．端末内で確認できる確定回答を出力します．');
      }
      if (!active(current) || view !== frame) return;
      try { await reload(current); } catch (error) {
        notices.push('端末の保存領域を再読込できませんでした．現在の画面で確認済みのデータを出力します．');
      }
      if (!active(current) || view !== frame) return;
      const chosen = id ? [current.records.get(id)].filter(Boolean) : records(current);
      const stats = Store.queueInfo(chosen);
      if (stats.conflicts) notices.push('未解決の競合が ' + stats.conflicts + ' 画面あります．該当画面は端末側の確定回答を出力します．');
      if (stats.pending) notices.push('未同期の確定回答を含みます（' + stats.pending + ' 画面）．');
      go({ page: 'csv-ready', csv: CSV.build(chosen), filename: CSV.filename(id), count: chosen.length, notices: notices, back: frame });
    } finally {
      clicked.disabled = false;
      clicked.textContent = id ? '個人別CSVを準備' : '全参加者CSVを準備';
    }
  }
  function exportPage(frame) {
    const wrap = el('section', null, 'flow narrow');
    wrap.append(el('h1', 'CSV出力'),
      el('p', '最新の確定済み回答を指定の33列で出力します．氏名はこの端末に登録されている場合に含まれます．', 'muted'));
    const select = el('select');
    select.append(Admin.option('', '参加者を選択'));
    S.recordsSorted(records(session)).forEach(function (record) { select.append(Admin.option(record.id, Admin.participantLabel(record))); });
    if (frame.id && selected(frame.id)) select.value = frame.id;
    const exportOne = button('個人別CSVを準備', function (event) {
      if (select.value) void prepareCsv(frame, select.value, event.currentTarget);
    });
    exportOne.disabled = !select.value;
    select.addEventListener('change', function () { exportOne.disabled = !select.value; });
    const actions = el('div', null, 'actions');
    actions.append(exportOne, button('全参加者CSVを準備', function (event) {
      void prepareCsv(frame, null, event.currentTarget);
    }, 'primary'));
    wrap.append(Admin.field('個人別出力の対象', select, 'csv-participant'), actions,
      button(frame.back ? '回答詳細に戻る' : '初期画面', function () { go(frame.back || { page: 'home' }); }));
    return wrap;
  }
  function csvReady(frame) {
    const wrap = el('section', null, 'flow');
    wrap.append(el('h1', 'CSVを保存'), el('p', frame.filename + '　' + frame.count + ' 人'));
    if (frame.notices.length) {
      const notice = el('div', null, 'notice');
      notice.setAttribute('role', 'status');
      frame.notices.forEach(function (text) { notice.append(el('p', text)); });
      wrap.append(notice);
    }
    const actions = el('div', null, 'actions');
    const blob = new Blob([frame.csv], { type: 'text/csv;charset=utf-8' });
    if (!csvUrl) csvUrl = URL.createObjectURL(blob);
    const download = el('a', 'CSVをダウンロード', 'button primary');
    download.href = csvUrl;
    download.download = frame.filename;
    actions.append(download);
    let file;
    try { file = new File([blob], frame.filename, { type: 'text/csv' }); } catch (error) {}
    const shareData = file ? { files: [file] } : null;
    const shareStatus = el('p', null, 'small muted');
    shareStatus.setAttribute('role', 'status');
    if (shareData && navigator.share && navigator.canShare && navigator.canShare(shareData)) {
      actions.append(button('共有・ファイルに保存', function () {
        navigator.share(shareData).catch(function (error) {
          if (error.name !== 'AbortError') shareStatus.textContent = '共有できませんでした．CSVを開くか，内容をコピーしてください．';
        });
      }));
    }
    const open = el('a', 'CSVを開く', 'button');
    open.href = csvUrl;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    actions.append(open);
    const fallback = el('details');
    fallback.append(el('summary', '保存できない場合はCSVの内容をコピー'));
    const source = el('textarea', null, 'csv-text');
    source.value = frame.csv;
    source.readOnly = true;
    fallback.append(Admin.field('CSVの内容', source, 'csv-copy'),
      button('すべて選択', function () { source.focus(); source.select(); source.setSelectionRange(0, source.value.length); }),
      el('p', '選択した内容をコピーし，UTF-8のテキストとして保存してください．', 'small muted'));
    wrap.append(actions, shareStatus, fallback, button('CSV出力に戻る', function () { go(frame.back); }));
    return wrap;
  }
  function render(focus) {
    statusPanel = null;
    main.className = view.page === 'editor' ? 'response' : '';
    let content;
    let heading = '';
    const frame = view;
    if (frame.page === 'loading') content = el('p', '端末内データを確認しています…');
    else if (frame.page === 'login' || !session) content = login();
    else if (frame.page === 'home') content = dashboard();
    else if (frame.page === 'participant' || frame.page === 'name-conflict' || frame.page === 'conditions') {
      heading = '実験者操作';
      if (frame.page === 'participant') {
        content = Response.participant(frame.group, records(session), {
          id: frame.id, name: frame.name, back: function () { go({ page: 'home' }); },
          open: function (id, name) { return beginParticipant(frame, id, name); }
        });
      } else if (frame.page === 'name-conflict') content = nameConflict(frame);
      else content = Response.chooseCondition(selected(frame.id), {
        open: function (key) { openEditor(frame.id, key, false); }, back: function () { go({ page: 'home' }); }
      });
    } else if (frame.page === 'editor') {
      heading = frame.admin ? '実験者用・回答修正' : 'アンケート回答';
      content = answer(frame);
    } else {
      heading = '実験者用';
      if (frame.page === 'admin' || frame.page === 'detail') content = management(frame);
      else if (frame.page === 'export') content = exportPage(frame);
      else if (frame.page === 'csv-ready') content = csvReady(frame);
    }
    section.textContent = heading;
    main.textContent = '';
    main.append(content);
    main.setAttribute('aria-busy', String(frame.page === 'loading'));
    if (focus) main.focus({ preventScroll: true });
    showStatus();
  }
  async function boot() {
    if ('serviceWorker' in navigator) {
      const updateWorker = function () {
        workerState = navigator.serviceWorker.controller ? '準備済み' : '準備中';
        showStatus();
      };
      navigator.serviceWorker.addEventListener('controllerchange', updateWorker);
      navigator.serviceWorker.register('./sw.js').then(updateWorker, function () {
        workerState = '利用できません';
        showStatus();
      });
    } else workerState = 'このブラウザでは利用できません';
    const uid = setting(sessionKey);
    if (!uid) go({ page: 'login' });
    else await openSession(uid, !Cloud.configured);
  }
  root.addEventListener('online', function () { void sync(true); });
  root.addEventListener('offline', showStatus);
  root.addEventListener('storage', function (event) {
    if (event.key === sessionKey && session && event.newValue !== session.uid) resetToLogin();
  });
  root.addEventListener('pageshow', function (event) {
    if (event.persisted && session && setting(sessionKey) !== session.uid) resetToLogin();
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && session) void sync(true);
  });
  root.setInterval(function () {
    if (!document.hidden && session) void sync(true);
  }, 60000);
  void boot();
}(window));
