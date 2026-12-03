(function (root) {
  'use strict';
  const S = root.VasSurvey;
  const U = root.VasAdmin;
  const el = U.el;
  const button = U.button;

  function participant(group, records, handlers) {
    const wrap = el('section', null, 'flow narrow');
    wrap.append(el('h1', S.groups[group].title), el('h2', '参加者情報'));
    const form = el('form');
    const chooser = el('select');
    chooser.append(U.option('', '参加者を選択'));
    S.recordsSorted(records).forEach(function (record) { chooser.append(U.option(record.id, U.participantLabel(record))); });
    const id = el('input');
    id.required = true;
    id.maxLength = 110;
    id.autocomplete = 'off';
    id.autocapitalize = 'off';
    id.spellcheck = false;
    const name = el('input');
    name.required = true;
    name.maxLength = 120;
    name.autocomplete = 'off';
    id.value = handlers.id || '';
    name.value = handlers.name || '';
    chooser.addEventListener('change', function () {
      const selected = records.find(function (record) { return record.id === chooser.value; });
      if (!selected) return;
      id.value = selected.id;
      name.value = selected.name;
    });
    wrap.append(el('p', '参加者IDには氏名やメールアドレスを含めないでください．氏名はこの端末内に保存します．', 'muted'));
    form.append(U.field('過去の参加者', chooser, 'past-participant'), U.field('参加者ID', id, 'participant-id'),
      U.field('氏名', name, 'participant-name'));
    const error = el('p', null, 'alert inline-message');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const footer = el('div', null, 'actions split');
    const submit = button('開始', null, 'primary');
    submit.type = 'submit';
    footer.append(button('初期画面', handlers.back), submit);
    form.append(error, footer);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      const clean = S.safeId(id.value);
      if (!clean || !name.value.trim()) {
        error.hidden = false;
        error.textContent = '参加者IDと氏名を確認してください．IDは100文字以内で，スラッシュを含めずに入力してください．';
        return;
      }
      submit.disabled = true;
      error.hidden = true;
      try { await handlers.open(clean, name.value.trim()); }
      finally { submit.disabled = false; }
    });
    wrap.append(form);
    return wrap;
  }
  function chooseCondition(record, handlers) {
    const wrap = el('section', null, 'flow narrow');
    wrap.append(el('h1', '摩擦試験アンケート'), el('h2', '回答する条件を選択'));
    const choices = el('div', null, 'choices');
    const statuses = S.groups.friction.screens.map(function (key) {
      const screen = S.screenOf(record, key);
      const node = button(S.screens[key].title, function () { handlers.open(key); }, 'choice-button');
      node.append(el('span', S.status(screen)));
      choices.append(node);
      return S.status(screen);
    });
    wrap.append(choices);
    if (statuses.every(function (status) { return status === '回答済み'; })) {
      wrap.append(el('p', '3条件すべての回答が完了しました．', 'notice'));
    }
    wrap.append(button('初期画面', handlers.back));
    return wrap;
  }
  function positionLabel(value) {
    if (value === 0) return '左端';
    if (value === 100) return '右端';
    if (value === 50) return '中央';
    return value < 50 ? '中央より左' : '中央より右';
  }
  function vasField(key, item, snapshot, handlers, admin) {
    const field = el('div', null, 'vas-item');
    const labelId = key + '-' + item[0];
    const title = el('h2', item[1]);
    title.style.fontSize = '18px';
    title.id = labelId + '-title';
    const score = admin ? el('output', snapshot.payload[item[0]].toFixed(1), 'score') : null;
    if (score) title.append(score);
    field.append(title);
    if (item[2]) field.append(el('p', item[2]));
    const wrap = el('div', null, 'vas-wrap');
    const track = el('span', null, 'vas-line');
    track.setAttribute('aria-hidden', 'true');
    wrap.append(track);
    if (S.screens[key].midpoint) {
      const mid = el('span', null, 'vas-mid');
      mid.setAttribute('aria-hidden', 'true');
      wrap.append(mid);
    }
    const input = el('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '0.1';
    input.value = snapshot.payload[item[0]];
    input.setAttribute('aria-labelledby', title.id);
    input.setAttribute('aria-describedby', labelId + '-ends');
    if (!admin) input.setAttribute('aria-valuetext', positionLabel(Number(input.value)));
    function save() {
      snapshot.payload[item[0]] = Number(input.value);
      if (score) score.textContent = snapshot.payload[item[0]].toFixed(1);
      else input.setAttribute('aria-valuetext', positionLabel(snapshot.payload[item[0]]));
      handlers.change(snapshot);
    }
    input.addEventListener('input', save);
    function place(clientX, started) {
      const box = input.getBoundingClientRect();
      const width = Math.max(1, box.width - 28);
      const value = Math.round(Math.min(1, Math.max(0, (clientX - box.left - 14) / width)) * 1000) / 10;
      if (Number(input.value) === value && !started) return;
      input.value = value;
      save();
    }
    if (root.PointerEvent && input.setPointerCapture) {
      let pointer = null;
      input.addEventListener('pointerdown', function (event) {
        if (pointer !== null || event.button !== 0) return;
        event.preventDefault();
        if (event.pointerType === 'mouse') input.focus({ preventScroll: true });
        pointer = event.pointerId;
        input.setPointerCapture(pointer);
        place(event.clientX, true);
      });
      input.addEventListener('pointermove', function (event) {
        if (event.pointerId === pointer) place(event.clientX);
      });
      input.addEventListener('pointerup', function (event) {
        if (event.pointerId !== pointer) return;
        place(event.clientX);
        pointer = null;
      });
      input.addEventListener('lostpointercapture', function () { pointer = null; });
    } else {
      ['touchstart', 'touchmove'].forEach(function (name) {
        input.addEventListener(name, function (event) {
          event.preventDefault();
          if (event.touches.length === 1) place(event.touches[0].clientX, name === 'touchstart');
        }, { passive: false });
      });
    }
    wrap.append(input);
    const ends = el('div', null, 'vas-ends');
    ends.id = labelId + '-ends';
    ends.append(el('span', item[3]), el('span', item[4]));
    field.append(wrap, ends);
    return field;
  }
  function basicFields(form, snapshot, handlers) {
    form.classList.add('basic');
    const pitch = el('input');
    pitch.required = true;
    pitch.maxLength = 160;
    pitch.value = snapshot.payload.pitchType;
    pitch.autocomplete = 'off';
    pitch.addEventListener('input', function () {
      snapshot.payload.pitchType = pitch.value;
      handlers.change(snapshot);
    });
    const reason = el('textarea');
    reason.rows = 2;
    reason.maxLength = 500;
    reason.value = snapshot.payload.rosinReason;
    reason.autocomplete = 'off';
    reason.addEventListener('input', function () {
      snapshot.payload.rosinReason = reason.value;
      handlers.change(snapshot);
    });
    const preferences = el('fieldset');
    preferences.append(el('legend', 'Q2．' + S.basicQuestions[1]));
    const grid = el('div', null, 'radio-grid');
    S.frequency.forEach(function (answer) {
      const label = el('label');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'rosin-frequency';
      radio.value = answer[0];
      radio.required = true;
      radio.checked = snapshot.payload.rosinFrequency === answer[0];
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        snapshot.payload.rosinFrequency = answer[0];
        handlers.change(snapshot);
      });
      label.append(radio, el('span', answer[1]));
      grid.append(label);
    });
    preferences.append(grid);
    const typeField = U.field('Q1．' + S.basicQuestions[0], pitch, 'pitch-type');
    typeField.append(el('p', '以下の質問では，主にその球種について回答してください．', 'muted'));
    form.append(el('p', '自由記述欄には，氏名など個人を特定できる情報を記入しないでください．', 'small muted'),
      typeField, preferences, U.field(S.basicQuestions[2], reason, 'rosin-reason'));
  }
  function editor(view, snapshot, handlers) {
    const spec = S.screens[view.screen];
    const order = S.groups[spec.group].screens;
    const index = order.indexOf(view.screen);
    const wrap = el('section');
    const header = el('div', null, 'screen-head');
    const name = el('div');
    name.append(el('p', S.groups[spec.group].title), el('h1', spec.title));
    header.append(name);
    if (spec.group === 'pitching' || (spec.group === 'pre' && index > 0)) {
      const progress = spec.group === 'pre' ? index + ' / 4' : (index + 1) + ' / 3';
      header.append(el('span', progress, 'progress'));
    }
    wrap.append(header);
    if (spec.prompt) wrap.append(el('p', spec.prompt, 'prompt'));
    const form = el('form');
    if (view.screen === 'preBasic') {
      basicFields(form, snapshot, handlers);
    } else {
      const stack = el('div', null, 'vas-stack');
      spec.items.forEach(function (item) { stack.append(vasField(view.screen, item, snapshot, handlers, view.admin)); });
      form.append(stack);
    }
    const footer = el('div', null, 'actions split answer-bar');
    const back = button('戻る', async function () {
      back.disabled = true;
      try { await handlers.back(); } finally { back.disabled = false; }
    });
    const last = index === order.length - 1;
    const submit = button(view.admin || last || spec.group === 'friction' ? '回答確定' : '次へ', null, 'primary');
    submit.type = 'submit';
    footer.append(back, submit);
    form.append(footer);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled || back.disabled) return;
      submit.disabled = true;
      back.disabled = true;
      const controls = Array.from(form.elements).filter(function (control) { return control !== submit && control !== back; });
      controls.forEach(function (control) { control.disabled = true; });
      try { await handlers.confirm(snapshot); }
      finally {
        submit.disabled = false;
        back.disabled = false;
        controls.forEach(function (control) { control.disabled = false; });
      }
    });
    wrap.append(form);
    return wrap;
  }
  root.VasResponse = { participant, chooseCondition, editor };
}(window));
