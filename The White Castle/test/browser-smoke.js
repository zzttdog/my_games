/* 本地 headless Chrome 冒烟：node test/browser-smoke.js
   需要先启动 http://127.0.0.1:8765 与 Chrome --remote-debugging-port=9222。
   检查：页面无 JS 异常 / 无 404、版图底图只建一次、AI Worker 能连续走子、
   书法/花道/仪式板坐标按最新配置渲染。 */
'use strict';
const BASE = process.env.SMOKE_CDP || 'http://127.0.0.1:9222';
const URL = process.env.SMOKE_URL || 'http://127.0.0.1:8765/The%20White%20Castle/index.html?game=castle';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const t = await (await fetch(BASE + '/json/new?about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const waiting = new Map();
  const errors = [];
  const warns = [];
  const net404 = [];
  let workerLoaded = false;
  let loaded = false;
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EX: ' + (m.params.exceptionDetails.text || '') + ' ' + (m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || ''));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console: ' + m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'warning') warns.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (m.method === 'Network.responseReceived') {
      const u = m.params.response.url, st = m.params.response.status;
      if (u.indexOf('ai-worker.js') >= 0 && st < 400) workerLoaded = true;
      if (st >= 400 && u.indexOf('favicon.ico') < 0) net404.push(st + ' ' + u);
    }
    if (m.method === 'Page.loadEventFired') loaded = true;
  };
  const send = (method, params) => new Promise((resolve) => {
    const mid = ++id;
    waiting.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result && r.result.result && r.result.result.value;
  };
  await new Promise((r) => { ws.onopen = r; });
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Page.navigate', { url: URL });
  for (let i = 0; i < 60 && !loaded; i++) await sleep(200);
  await sleep(+(process.env.SMOKE_WAIT || 2500));

  await evalJs(`(() => {
    const E = window.WCEngine;
    if (!window.__workerPatched) {
      window.__workerPatched = true;
      window.__workerCreated = 0;
      const OW = window.Worker;
      window.Worker = function (u) { window.__workerCreated++; return new OW(u); };
      window.Worker.prototype = OW.prototype;
    }
    const g = E.newGame({ playerCount: 2, seed: 5, expansion: 'base' });
    for (let i = 0; i < 80 && g.phase !== 'play'; i++) {
      const cs = E.legalCommands(g).filter(c => c.type !== 'undo');
      if (!cs.length) break;
      E.apply(g, cs[0]);
    }
    g.players.forEach(p => { p.isAI = true; });
    window.__testG = g;
    window.WCUI.setGame(g); window.WCUI.showGame(); window.WCUI.render(); window.WCUI.drive();
    return g.phase;
  })()`);
  await sleep(+(process.env.SMOKE_AFTER || 3500));

  const out = await evalJs(`(() => {
    const g = window.__testG;
    const board = document.querySelector('#board');
    const base = document.querySelector('#boBase');
    const imgBefore = document.querySelector('#board .bimg');
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) window.WCUI.render();
    const renderMs = (performance.now() - t0) / 10;
    const imgKept = document.querySelector('#board .bimg') === imgBefore;
    const fn = (sel) => Array.from(document.querySelectorAll(sel)).map(e => e.style.left + '/' + e.style.top);
    return {
      phase: g.phase,
      logLen: g.log.length,
      aiTurns: g.turnsTaken,
      pending: g.pending && g.pending.kind,
      inHand: !!g.inHand,
      cur: (window.WCEngine.currentPlayer(g) || {}).name,
      shell: board.dataset.shell,
      imgs: board.querySelectorAll('img').length,
      cards: board.querySelectorAll('.bcard').length,
      baseChildren: base.children.length,
      deckPos: fn('.deck-slot'),
      ceremonyPos: fn('.house-ceremony'),
      loadedImgs: Array.from(document.images).filter(i => i.complete && i.naturalWidth > 0).length,
      totalImgs: document.images.length,
      hasWorker: typeof Worker !== 'undefined',
      workerCreated: window.__workerCreated || 0,
      renderMs: Math.round(renderMs * 10) / 10,
      imgKept: imgKept
    };
  })()`);

  console.log(JSON.stringify(out, null, 1));

  /* 茶道局：检查扩展版图 / 书法花道牌堆 / 茶屋仪式板坐标（2026-12-05 微调值） */
  await evalJs(`(() => {
    const E = window.WCEngine;
    const g = E.newGame({ playerCount: 2, seed: 9, expansion: 'matcha' });
    for (let i = 0; i < 120 && g.phase !== 'play'; i++) {
      const cs = E.legalCommands(g).filter(c => c.type !== 'undo');
      if (!cs.length) break;
      E.apply(g, cs[0]);
    }
    window.__testG2 = g;
    window.WCUI.setGame(g); window.WCUI.showGame(); window.WCUI.render();
    return g.phase;
  })()`);
  await sleep(1200);
  const m = await evalJs(`(() => {
    const fn = (sel) => Array.from(document.querySelectorAll(sel)).map(e => e.style.left + '/' + e.style.top);
    return {
      shell: document.querySelector('#board').dataset.shell,
      deckPos: fn('.deck-slot'),
      ceremonyPos: fn('.house-ceremony'),
      housePos: fn('.house-room'),
      extChildren: document.querySelector('#boExt') ? document.querySelector('#boExt').children.length : -1
    };
  })()`);
  console.log(JSON.stringify(m, null, 1));

  /* 直接问一次 Worker：返回的 cmd 必须是合法命令之一 */
  const wr = await evalJs(`new Promise((resolve) => {
    const E = window.WCEngine;
    const g = E.newGame({ playerCount: 2, seed: 21, expansion: 'base' });
    for (let i = 0; i < 80 && g.phase !== 'play'; i++) {
      const cs = E.legalCommands(g).filter(c => c.type !== 'undo');
      if (!cs.length) break;
      E.apply(g, cs[0]);
    }
    const cmds = E.legalCommands(g).filter(c => c.type !== 'undo');
    const w = new Worker('js/ai-worker.js');
    const timer = setTimeout(() => resolve({ timeout: true }), 8000);
    w.onerror = (e) => { clearTimeout(timer); resolve({ error: String(e.message || 'worker error') }); };
    w.onmessage = (ev) => {
      clearTimeout(timer);
      const cmd = ev.data && ev.data.cmd;
      resolve({ type: cmd && cmd.type, ok: !!cmd && cmds.some(c => JSON.stringify(c) === JSON.stringify(cmd)), err: ev.data && ev.data.error || null });
      w.terminate();
    };
    w.postMessage({ id: 1, state: JSON.stringify(g, (k, v) => (k === 'snapshots' || k === 'onUpdate') ? undefined : v), cmds: cmds });
  })`);
  console.log('worker=' + JSON.stringify(wr));

  if (net404.length) console.log('HTTP >=400:\n' + net404.slice(0, 10).join('\n'));
  if (errors.length) console.log('JS errors:\n' + errors.slice(0, 10).join('\n'));
  if (warns.length) console.log('WARN:\n' + warns.slice(0, 10).join('\n'));
  const posOk = m.deckPos.join(',') === '65.9%/48.3%,73.3%/48.3%' &&
    m.ceremonyPos.join(',') === '53.5%/25%,53.5%/54%,53.5%/82%' &&
    m.housePos.join(',') === '50%/34%,50%/63%,50%/91%';
  const ok = !errors.length && !net404.length && out.cards > 0 && out.loadedImgs > 20 && out.logLen > 3 &&
    (out.workerCreated > 0) && m.shell === 'matcha' && posOk && wr && wr.ok && out.imgKept;
  console.log('workerCreated=' + out.workerCreated + ' workerLoaded=' + workerLoaded + ' posOk=' + posOk);
  console.log(ok ? 'SMOKE PASS' : 'SMOKE FAIL');
  await send('Page.close');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
