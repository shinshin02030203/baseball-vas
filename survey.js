(function (root) {
  'use strict';
  const prePrompt = '以下のような条件のときのボールのすべりの程度について，ご自身の感覚で回答してください．左端を投げられないくらい粘つく（ひっかかる），右端を投げられないくらいすべる，真ん中を最も快適に違和感なく投げられる状態とします．経験がない場合でも想像でお答えください．';
  const basicQuestions = [
    '最も軸となる（投球数の多い）球種は何ですか？',
    '普段ロジンを使用しますか？',
    '使う／使わない理由は何ですか？'
  ];
  const frequency = [
    [5, 'ほぼ使わない（5％以下）'], [25, 'まれに使う（25％）'],
    [50, '時々使う（50％）'], [75, 'よく使う（75％）'], [95, 'ほぼいつも使う（95％以上）']
  ];
  const preItems = [
    ['npb', 'MIZUNO NPB公式球'], ['university', '大学公式球'], ['mlb', 'MLB公式球']
  ].map(function (ball) {
    return [ball[0], ball[1], '', '投げられないくらい粘つく（ひっかかる）', '投げられないくらいすべる'];
  });
  const friction = [
    ['slip', 'Q1．すべりやすさ', '指をすべらせたとき，どの程度すべりやすいと感じましたか？', 'まったくすべらない', '非常にすべりやすい'],
    ['force', 'Q2．力の加えやすさ', '指をすべらせている間，どの程度力を加えやすいと感じましたか？', '非常に力を加えにくい', '非常に力を加えやすい']
  ];
  const pitching = [
    ['slip', 'Q1．すべりやすさ', '投球したとき，どの程度すべりやすいと感じましたか？', 'まったくすべらない', '非常にすべりやすい'],
    ['grip', 'Q2．握りやすさ', '投球したとき，ボールをどの程度握りやすいと感じましたか？', '非常に握りにくい', '非常に握りやすい'],
    ['force', 'Q3．力の加えやすさ', '投球したとき，ボールにどの程度力を加えやすいと感じましたか？', '非常に力を加えにくい', '非常に力を加えやすい']
  ];
  const groups = {
    pre: { title: '実験前アンケート', screens: ['preBasic', 'preUnapplied', 'preRosin', 'prePineResin', 'preWater'], total: 12 },
    friction: { title: '摩擦試験アンケート', screens: ['frictionUnapplied', 'frictionWater', 'frictionRosin'], total: 6 },
    pitching: { title: '投球実験アンケート', screens: ['pitchingUnapplied', 'pitchingWater', 'pitchingRosin'], total: 9 }
  };
  const screens = { preBasic: { group: 'pre', title: 'Q1・Q2' } };
  [['Unapplied','何もつけない状態'], ['Rosin','ロジンをつけた状態'], ['PineResin','松やにをつけた状態'], ['Water','雨で濡れた状態']]
    .forEach(function (pair) { screens['pre' + pair[0]] = { group: 'pre', title: pair[1], items: preItems, prompt: prePrompt, midpoint: true }; });
  [['Unapplied','無塗布'], ['Water','水'], ['Rosin','ロジン']].forEach(function (pair) {
    screens['friction' + pair[0]] = { group: 'friction', title: pair[1], items: friction };
    screens['pitching' + pair[0]] = { group: 'pitching', title: pair[1], items: pitching };
  });
  const screenIds = [].concat(groups.pre.screens, groups.friction.screens, groups.pitching.screens);
  function emptyPayload(key) {
    if (key === 'preBasic') return { pitchType: '', rosinFrequency: null, rosinReason: '' };
    const payload = {};
    screens[key].items.forEach(function (item) { payload[item[0]] = 50; });
    return payload;
  }
  function cleanPayload(key, payload) {
    if (key === 'preBasic') {
      if (typeof payload.pitchType !== 'string' || payload.pitchType.length > 160 ||
          typeof payload.rosinReason !== 'string' || payload.rosinReason.length > 500 ||
          !frequency.some(function (option) { return option[0] === payload.rosinFrequency; })) {
        throw new Error('invalid-basic');
      }
      return { pitchType: payload.pitchType, rosinFrequency: payload.rosinFrequency, rosinReason: payload.rosinReason };
    }
    const result = {};
    screens[key].items.forEach(function (item) {
      const value = payload[item[0]];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) throw new Error('invalid-vas');
      result[item[0]] = Math.round(value * 10) / 10;
    });
    return result;
  }
  function dateJst(now) {
    return new Date((now === undefined ? Date.now() : now) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
  function safeId(input) {
    const id = input.trim();
    return id.length > 0 && id.length <= 100 && !/[\/\u0000-\u001f\u007f]/.test(id) &&
      id !== '.' && id !== '..' && !/^__.*__$/.test(id) ? id : null;
  }
  function screenOf(record, key) {
    return record.screens[key] || { cloud: null, pending: [], draft: null, conflict: null };
  }
  function latest(screen) {
    return screen.pending.length ? screen.pending[screen.pending.length - 1] : screen.cloud;
  }
  function status(screen) {
    if (screen.draft) return '回答途中';
    return latest(screen) ? '回答済み' : '未回答';
  }
  function summary(record, group) {
    const spec = groups[group];
    const states = spec.screens.map(function (key) { return screenOf(record, key); });
    const complete = states.every(function (screen) { return latest(screen) && !screen.draft; });
    const started = states.some(function (screen) { return latest(screen) || screen.draft; });
    const count = spec.screens.reduce(function (sum, key) {
      const items = screens[key].items;
      return sum + (items && latest(screenOf(record, key)) ? items.length : 0);
    }, 0);
    return { label: complete ? '回答済み' : started ? '回答途中' : '未回答', count: count, total: spec.total };
  }
  function recordsSorted(records) {
    return records.slice().sort(function (a, b) { return a.id.localeCompare(b.id, 'ja', { numeric: true }); });
  }
  root.VasSurvey = { groups, screens, screenIds, frequency, basicQuestions, emptyPayload, cleanPayload, dateJst, safeId, screenOf, latest, status, summary, recordsSorted };
}(typeof window === 'undefined' ? globalThis : window));
