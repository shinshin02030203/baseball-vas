(function (root) {
  'use strict';
  const S = root.VasSurvey;
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(label, run, className) {
    const node = el('button', label, className);
    node.type = 'button';
    if (run) node.addEventListener('click', run);
    return node;
  }
  function option(id, label) {
    const node = el('option', label);
    node.value = id;
    return node;
  }
  function field(label, control, id) {
    const box = el('div', null, 'field');
    const caption = el('label', label);
    control.id = id;
    caption.htmlFor = id;
    box.append(caption, control);
    return box;
  }
  const dateFormatter = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  function displayDate(value) {
    return value ? dateFormatter.format(value) : '—';
  }
  function durationLabel(record, group) {
    const state = S.summary(record, group);
    return state.label + '　' + state.count + ' / ' + state.total;
  }
  function participantLabel(record) {
    return record.id + (record.name ? '　' + record.name : '');
  }
  function participantState(record, localOnly) {
    if (localOnly) return '端末内のみ';
    const stats = root.VasStorage.queueInfo([record]);
    if (stats.conflicts) return '競合あり';
    if (stats.pending) return '端末内保存済み・同期待ち';
    return S.screenIds.some(function (key) { return S.screenOf(record, key).cloud; }) ? 'クラウド同期済み' : '確定回答なし';
  }
  function list(records, handlers, localOnly) {
    const wrap = el('section', null, 'flow');
    wrap.append(el('h1', 'データ管理'));
    const actions = el('div', null, 'actions');
    actions.append(button('初期画面', handlers.home), button('CSV出力', handlers.csv));
    if (!localOnly) actions.append(button('再同期', handlers.refresh));
    wrap.append(actions);
    const filters = el('div', null, 'filters');
    const search = el('input');
    search.type = 'search';
    search.placeholder = '参加者ID・氏名';
    search.value = handlers.filters.query;
    const group = el('select');
    group.append(option('all', '全アンケート'));
    Object.keys(S.groups).forEach(function (id) { group.append(option(id, S.groups[id].title)); });
    group.value = handlers.filters.group;
    const state = el('select');
    [['all','すべて'], ['回答済み','回答済み'], ['回答途中','回答途中'], ['未回答','未回答']]
      .forEach(function (item) { state.append(option(item[0], item[1])); });
    state.value = handlers.filters.state;
    filters.append(field('検索', search, 'admin-search'), field('アンケート', group, 'admin-group'),
      field('回答状況', state, 'admin-state'));
    const count = el('p', null, 'small muted');
    count.setAttribute('aria-live', 'polite');
    const scroll = el('div', null, 'table-scroll');
    const table = el('table');
    const header = el('tr');
    ['参加者ID', '氏名', '実験日', '実験前', '摩擦試験', '投球実験', '最終更新日時', '同期状態']
      .forEach(function (label) { const cell = el('th', label); cell.scope = 'col'; header.append(cell); });
    const head = el('thead');
    head.append(header);
    const body = el('tbody');
    table.append(head, body);
    scroll.append(table);
    wrap.append(filters, count, scroll);
    function filter() {
      handlers.filters.query = search.value;
      handlers.filters.group = group.value;
      handlers.filters.state = state.value;
      const query = search.value.trim().toLocaleLowerCase();
      const filtered = S.recordsSorted(records).filter(function (record) {
        if (query && !participantLabel(record).toLocaleLowerCase().includes(query)) return false;
        if (state.value === 'all') return true;
        if (group.value !== 'all') return S.summary(record, group.value).label === state.value;
        const states = Object.keys(S.groups).map(function (kind) { return S.summary(record, kind).label; });
        if (states.every(function (value) { return value === '回答済み'; })) return state.value === '回答済み';
        if (states.every(function (value) { return value === '未回答'; })) return state.value === '未回答';
        return state.value === '回答途中';
      });
      count.textContent = filtered.length + ' 人';
      body.textContent = '';
      filtered.forEach(function (record) {
        const row = el('tr');
        const id = el('td');
        id.append(button(record.id, function () { handlers.open(record.id); }));
        const pre = durationLabel(record, 'pre') + '　Q1・Q2 ' + S.status(S.screenOf(record, 'preBasic'));
        row.append(id, el('td', record.name || '—'), el('td', record.date), el('td', pre),
          el('td', durationLabel(record, 'friction')), el('td', durationLabel(record, 'pitching')),
          el('td', displayDate(record.updatedAt)), el('td', participantState(record, localOnly)));
        body.append(row);
      });
    }
    search.addEventListener('input', filter);
    group.addEventListener('change', filter);
    state.addEventListener('change', filter);
    filter();
    return wrap;
  }
  function readValues(key, entry) {
    if (!entry) return el('p', '確定済みの回答はありません．', 'muted');
    const spec = S.screens[key];
    const listNode = el('dl', null, 'read-values');
    function addText(label, value) {
      const row = el('div');
      row.append(el('dt', label), el('dd', value || '—', 'text'));
      listNode.append(row);
    }
    if (key === 'preBasic') {
      const frequency = S.frequency.find(function (item) { return item[0] === entry.payload.rosinFrequency; });
      addText(S.basicQuestions[0], entry.payload.pitchType);
      addText(S.basicQuestions[1], frequency ? frequency[1] : '');
      addText(S.basicQuestions[2], entry.payload.rosinReason);
      return listNode;
    }
    spec.items.forEach(function (item) {
      const value = entry.payload[item[0]];
      const name = item[2] ? item[1] + '\n' + item[2] : item[1];
      const position = el('dd', null, 'position');
      const mark = el('span');
      mark.style.left = value + '%';
      position.setAttribute('aria-hidden', 'true');
      position.append(mark);
      const row = el('div');
      row.append(el('dt', name), position, el('dd', value.toFixed(1), 'number'));
      listNode.append(row);
    });
    return listNode;
  }
  function detail(record, handlers, localOnly) {
    const wrap = el('section', null, 'flow');
    wrap.append(el('h1', participantLabel(record), 'record-heading'),
      el('p', record.date + '　' + participantState(record, localOnly), 'muted'));
    const actions = el('div', null, 'actions');
    actions.append(button('参加者一覧', handlers.back), button('個人別CSV出力', handlers.csv));
    wrap.append(actions);
    Object.keys(S.groups).forEach(function (kind) {
      const group = S.groups[kind];
      const section = el('section', null, 'admin-group');
      section.append(el('h2', group.title + '　' + durationLabel(record, kind)));
      if (kind === 'pre') section.append(el('p', S.screens.preUnapplied.prompt, 'prompt small'));
      group.screens.forEach(function (key) {
        const screen = S.screenOf(record, key);
        const current = S.latest(screen);
        const card = el('article', null, 'detail-card');
        const top = el('div', null, 'screen-head');
        top.append(el('h3', S.screens[key].title), button(screen.draft ? '下書きを編集' : current ? '修正' : '回答を入力',
          function () { handlers.edit(key); }));
        card.append(top, el('p', S.status(screen) + '　確定更新 ' + displayDate(current && current.updatedAt), 'small muted'),
          readValues(key, current));
        if (screen.conflict) {
          const alert = el('div', null, 'alert flow');
          alert.append(el('p', '他端末の回答と競合しています．採用する回答を選んでください．'));
          const pair = el('div', null, 'compare');
          const local = el('section');
          local.append(el('h3', 'この端末の確定回答'), el('p', displayDate(current.updatedAt), 'small'), readValues(key, current));
          const remote = el('section');
          remote.append(el('h3', 'クラウド側の確定回答'),
            el('p', displayDate(screen.conflict.remote && screen.conflict.remote.updatedAt), 'small'), readValues(key, screen.conflict.remote));
          pair.append(local, remote);
          const choices = el('div', null, 'actions');
          [true, false].forEach(function (useLocal) {
            choices.append(button(useLocal ? '端末側を採用' : 'クラウド側を採用', function () {
              handlers.resolve(key, useLocal, screen.conflict.remote ? screen.conflict.remote.version : 0, current.id);
            }));
          });
          alert.append(pair, choices);
          card.append(alert);
        }
        section.append(card);
      });
      wrap.append(section);
    });
    return wrap;
  }
  root.VasAdmin = { el, button, field, option, list, detail, displayDate, participantLabel, participantState };
}(window));
