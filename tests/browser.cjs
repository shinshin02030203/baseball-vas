'use strict';
// Runs a buildless copy on a GitHub Pages-style subpath using an isolated browser profile.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const base = path.resolve(__dirname, '..');
const mount = '/baseball-vas/';
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith(mount)) return res.writeHead(404).end();
  const relative = url.pathname.slice(mount.length);
  if (relative === 'firebase-config.js') {
    return res.writeHead(200, { 'Content-Type': type['.js'] }).end('window.VAS_FIREBASE_CONFIG = {};');
  }
  const file = path.resolve(base, relative || 'index.html');
  if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': type[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
const executable = process.env.VAS_BROWSER || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find(file => fs.existsSync(file));
const temp = fs.realpathSync(os.tmpdir());
const profile = fs.mkdtempSync(path.join(temp, 'baseball-vas-test-'));

async function wait(get, description) {
  const expires = Date.now() + 10000;
  while (Date.now() < expires) {
    const result = await get();
    if (result) return result;
    await delay(80);
  }
  throw new Error('Timed out: ' + description);
}
function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const callbacks = new Map();
    let id = 0;
    socket.addEventListener('error', reject);
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      const callback = callbacks.get(message.id);
      if (!callback) return;
      callbacks.delete(message.id);
      if (message.error) callback.reject(new Error(message.error.message));
      else callback.resolve(message.result);
    });
    socket.addEventListener('open', () => {
      resolve({
        close: () => socket.close(),
        run: (method, params = {}) => new Promise((done, fail) => {
          callbacks.set(++id, { resolve: done, reject: fail });
          socket.send(JSON.stringify({ id, method, params }));
        })
      });
    });
  });
}

async function run() {
  assert.ok(executable, 'Set VAS_BROWSER to a Chrome or Edge executable.');
  let browser;
  let cdp;
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = spawn(executable, ['--headless=new', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--disable-gpu', '--remote-debugging-port=0',
      '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let spawnError;
    let stderr = '';
    browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2500); });
    browser.on('error', error => { spawnError = error; });
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await wait(() => {
      if (spawnError) throw spawnError;
      if (browser.exitCode !== null) throw new Error('Browser exited: ' + stderr);
      return fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').split('\n')[0];
    }, 'Chromium DevTools port');
    const debugOrigin = 'http://127.0.0.1:' + port;
    const targets = await (await fetch(debugOrigin + '/json/list')).json();
    cdp = await connect(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    const command = cdp.run;
    async function evaluate(expression) {
      const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
      return result.result.value;
    }
    const text = () => evaluate('document.querySelector("main").innerText');
    const expect = label => wait(async () => (await text()).includes(label), label);
    const click = label => evaluate(
      '(() => { const b = [...document.querySelectorAll("main button")].find(e => e.textContent.trim() === ' +
      JSON.stringify(label) + ' || e.firstChild?.textContent.trim() === ' + JSON.stringify(label) +
      '); if (!b || b.disabled) throw new Error("Unavailable button"); b.click(); })()');
    const value = (selector, val) => evaluate('(() => { const input = document.querySelector(' + JSON.stringify(selector) +
      '); input.value = ' + JSON.stringify(val) + '; input.dispatchEvent(new Event("input", { bubbles:true })); ' +
      'input.dispatchEvent(new Event("change", { bubbles:true })); })()');
    async function touch(selector, end, dragFrom) {
      const coords = await evaluate('(() => { const r = document.querySelector(' + JSON.stringify(selector) +
        ').getBoundingClientRect(); return [r.left + 2, r.right - 2, r.top + 22] })()');
      const point = (index) => [{ x: coords[index], y: coords[2] }];
      await command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(dragFrom === undefined ? end : dragFrom) });
      if (dragFrom !== undefined) {
        await command('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(end) });
      }
      await command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await command('Page.enable');
    await command('Network.enable');
    const product = (await command('Browser.getVersion')).product;
    await command('Emulation.setDeviceMetricsOverride', {
      width: 1024, height: 690, deviceScaleFactor: 1, mobile: true,
      screenOrientation: { type: 'landscapePrimary', angle: 90 }
    });
    await command('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await command('Page.navigate', { url: origin + mount });
    await expect('実験者ログイン');
    await click('ローカル検証を開始');
    await expect('実験前アンケート');
    await wait(() => evaluate('!!navigator.serviceWorker.controller'), 'Service Worker active');

    async function participant(kind, id = '  TEST01  ', name = '検証用氏名') {
      await click(kind);
      await expect('参加者情報');
      await value('#participant-id', id);
      await value('#participant-name', name);
      await click('開始');
    }
    await participant('実験前アンケート');
    await expect('Q1・Q2');
    assert.equal(await evaluate('document.documentElement.scrollHeight <= innerHeight'), true);
    await value('#pitch-type', '直球');
    await evaluate('[...document.querySelectorAll("input[name=rosin-frequency]")].find(e => e.value === "95").click()');
    await value('#rosin-reason', '理由,"記号"\n次の行');
    await click('次へ');
    await expect('1 / 4');
    assert.equal(await evaluate('document.querySelectorAll(".vas-mid").length'), 3);
    assert.equal(await evaluate('document.documentElement.scrollHeight <= innerHeight'), true);
    assert.equal(await evaluate('/50\.0|100\.0/.test(document.querySelector("main").innerText)'), false);
    await touch('.vas-item:nth-child(1) input', 0);
    await touch('.vas-item:nth-child(2) input', 1, 0);
    const values = () => evaluate('[...document.querySelectorAll("input[type=range]")].map(e => +e.value)');
    assert.deepEqual(await values(), [0, 100, 50]);
    assert.equal(await evaluate('scrollY'), 0);
    if (process.env.VAS_SCREENSHOT) {
      const screenshot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(process.env.VAS_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
    }
    // A draft survives a restart, and the first page with work outstanding is selected.
    await delay(170);
    await command('Page.reload');
    await expect('データ管理');
    await participant('実験前アンケート');
    await expect('1 / 4');
    assert.deepEqual(await values(), [0, 100, 50]);
    await click('次へ');
    await expect('2 / 4');
    await click('次へ');
    await expect('3 / 4');
    await click('次へ');
    await expect('4 / 4');
    await click('回答確定');
    await expect('実験前アンケートの回答を端末内に保存しました．');

    await participant('摩擦試験アンケート', 'TEST01', '別氏名');
    await expect('氏名を確認');
    await click('登録済みの氏名を使う');
    await expect('回答する条件を選択');
    await click('ロジン');
    await expect('まったくすべらない');
    assert.equal(await evaluate('document.querySelectorAll(".vas-mid").length'), 0);
    await value('.vas-item:nth-child(1) input', '100');
    await click('回答確定');
    await expect('回答する条件を選択');
    await click('無塗布');
    await expect('まったくすべらない');
    await click('回答確定');
    await expect('回答する条件を選択');
    await click('水');
    await expect('まったくすべらない');
    await click('回答確定');
    await expect('3条件すべての回答が完了しました．');
    await click('初期画面');

    await participant('投球実験アンケート');
    await expect('1 / 3');
    assert.equal(await evaluate('document.querySelector("h1").textContent'), '無塗布');
    assert.equal(await evaluate('document.documentElement.scrollHeight <= innerHeight'), true);
    await click('次へ');
    await expect('2 / 3');
    assert.equal(await evaluate('document.querySelector("h1").textContent'), '水');
    await click('次へ');
    await expect('3 / 3');
    assert.equal(await evaluate('document.querySelector("h1").textContent'), 'ロジン');
    await click('回答確定');
    await expect('投球実験アンケートの回答を端末内に保存しました．');

    await click('データ管理');
    await expect('12 / 12');
    await expect('6 / 6');
    await expect('9 / 9');
    await value('#admin-search', '該当なし');
    await expect('0 人');
    await value('#admin-search', 'TEST01');
    await click('TEST01');
    await expect('100.0');
    await click('修正');
    await expect('Q1・Q2');
    assert.equal(await evaluate('document.querySelector("#pitch-type").value'), '直球');
    await value('#pitch-type', '変更後');
    await click('回答確定');
    await expect('変更後');

    // Force a local write failure, then verify recovery and offline cold reload.
    await command('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
    });
    await command('Page.reload');
    await expect('データ管理');
    await participant('摩擦試験アンケート', 'TEST02', '保存確認');
    await expect('回答する条件を選択');
    await click('水');
    await expect('まったくすべらない');
    await evaluate('window.originalPut = IDBObjectStore.prototype.put; ' +
      'IDBObjectStore.prototype.put = function () { throw new DOMException("simulated", "QuotaExceededError"); }; true');
    await click('回答確定');
    await wait(() => evaluate('!document.querySelector("#storage-warning").hidden'), 'write failure displayed');
    await expect('まったくすべらない');
    await evaluate('IDBObjectStore.prototype.put = window.originalPut; true');
    await click('回答確定');
    await expect('回答する条件を選択');
    await click('初期画面');
    await click('CSV出力');
    await expect('個人別出力の対象');
    await value('#csv-participant', 'TEST01');
    await click('個人別CSVを準備');
    await expect('TEST01_VAS.csv');
    await command('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: profile });
    async function downloaded(filename) {
      const target = path.join(profile, filename);
      assert.equal(await evaluate('document.querySelector("a[download]").download'), filename);
      await evaluate('document.querySelector("a[download]").click()');
      await wait(() => fs.existsSync(target) && fs.statSync(target).size > 3, 'CSV downloaded');
      const contents = fs.readFileSync(target);
      assert.deepEqual(Array.from(contents.subarray(0, 3)), [239, 187, 191]);
      return contents.toString('utf8');
    }
    const singleCsv = await downloaded('TEST01_VAS.csv');
    assert.doesNotMatch(singleCsv, /TEST02/);
    await click('CSV出力に戻る');
    await click('全参加者CSVを準備');
    await expect('All_Participants_VAS.csv');
    const csv = await evaluate('document.querySelector("#csv-copy").value');
    assert.equal(csv.split('\n')[0].split(',').length, 33);
    assert.match(csv, /TEST01,検証用氏名,\d{4}-\d{2}-\d{2},変更後,95/);
    assert.match(csv, /TEST02,保存確認/);
    assert.match(await downloaded('All_Participants_VAS.csv'), /TEST02,保存確認/);
    await click('CSV出力に戻る');
    await click('初期画面');
    await click('ログアウト');
    await expect('実験者ログイン');
    await command('Page.reload');
    await expect('実験者ログイン');
    assert.doesNotMatch(await text(), /TEST01|検証用氏名/);
    console.log(product + ' PASS: 3 surveys; touch tap/drag and landscape; draft reload; confirmed edit; offline reload; storage failure/retry; individual/bulk CSV; logout.');
  } finally {
    if (cdp) cdp.close();
    if (browser) {
      browser.kill();
      await delay(350);
    }
    server.close();
    const resolved = path.resolve(profile);
    if (path.dirname(resolved) === temp && path.basename(resolved).startsWith('baseball-vas-test-')) {
      try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
      catch (error) { console.warn('The browser temporary profile could not be removed.'); }
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
