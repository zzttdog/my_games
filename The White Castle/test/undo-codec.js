/* 撤销快照压缩回归：node test/undo-codec.js
   用真实 4 人茶道局的快照尾做 pack/unpack，要求逐条 JSON 完全一致，并统计压缩率。 */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'net', 'client', 'undo-codec.js'));

global.window = {};
require('../js/data.js');
require('../js/engine.js');
require('../js/ai.js');
const E = window.WCEngine, A = window.WCAI;

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.error('  ✗ FAIL: ' + name); }
}

/* 构造一个多层对象，覆盖增删键、数组追加/截断/改元素 */
const a = {
  log: [{ t: 'a' }, { t: 'b' }],
  players: [{ coins: 1, res: { iron: 2, food: 0 } }, { coins: 3, res: { iron: 0, food: 1 } }],
  dice: [{ v: 1 }, { v: 2 }, { v: 3 }],
  pending: null,
  nested: { x: [1, 2], y: 'old' }
};
const b = JSON.parse(JSON.stringify(a));
b.log.push({ t: 'c' });
b.players[0].coins = 9;
b.players[1].res.food = 5;
b.dice.pop();
b.pending = { kind: 'choose' };
delete b.nested.y;
b.nested.z = true;
const p = C.diff(a, b);
const back = C.applyPatch(JSON.parse(JSON.stringify(a)), p);
ok(JSON.stringify(back) === JSON.stringify(b), 'diff/apply 覆盖增删键、数组追加/截断/改元素');
ok(JSON.stringify(C.applyPatch(JSON.parse(JSON.stringify(b)), C.diff(b, a))) === JSON.stringify(a), '反向 diff 可还原');
ok(Array.isArray(p) && p.length > 5, `差量 op 数 ${p.length}`);

/* 真实对局：跑到中后期取一段 24 条快照 */
function finish(g) {
  for (let i = 0; i < 80 && g.phase !== 'play'; i++) {
    const cs = E.legalCommands(g).filter((c) => c.type !== 'undo');
    if (!cs.length) break;
    E.apply(g, cs[0]);
  }
}
const g = E.newGame({ playerCount: 4, expansion: 'matcha', seed: 12 });
finish(g);
let steps = 0;
while (g.phase !== 'gameEnd' && steps < 260) {
  const cs = E.legalCommands(g).filter((c) => c.type !== 'undo');
  if (!cs.length) break;
  E.apply(g, A.chooseMove(g, cs) || cs[0]);
  steps++;
}
const all = g.snapshots.filter((s) => typeof s === 'string');
const tail = all.slice(-24);
ok(tail.length >= 10, `真实快照尾 ${tail.length} 条（第 ${steps} 步）`);
const t0 = Math.max(0, g.turnStartIdx - 8);
const packed = C.pack(tail, 8);
const unpacked = C.unpack(packed);
const raw = tail;
function canon(s) {
  const v = JSON.parse(s);
  const walk = (x) => {
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') {
      const o = {};
      Object.keys(x).sort().forEach((k) => { o[k] = walk(x[k]); });
      return o;
    }
    return x;
  };
  return JSON.stringify(walk(v));
}
let same = true;
for (let i = 0; i < raw.length; i++) if (canon(raw[i]) !== canon(unpacked.snaps[i])) { same = false; break; }
ok(same, '真实快照 pack→unpack 逐条语义完全一致（键序无关）');
ok(unpacked.turnStartIdx === 8, 'turnStartIdx 保留');
const rawBytes = Buffer.byteLength(JSON.stringify(tail), 'utf8');
const zipBytes = Buffer.byteLength(JSON.stringify(packed), 'utf8');
console.log(`  · 原始 ${(rawBytes / 1048576).toFixed(2)}MB → 压缩 ${(zipBytes / 1024).toFixed(1)}KB（${(rawBytes / zipBytes).toFixed(1)}×）`);
ok(zipBytes * 8 < rawBytes, `压缩率 ≥ 8×（实测 ${(rawBytes / zipBytes).toFixed(1)}×）`);

/* 大数组（日志 300 条）只追加 1 条时，差量不应复制整段日志 */
const logs0 = Array.from({ length: 300 }, (_, i) => ({ at: i, text: '日志' + i }));
const logs1 = logs0.concat([{ at: 300, text: '新日志' }]);
const pl = C.diff({ log: logs0 }, { log: logs1 });
ok(pl.length === 1 && pl[0][0] === 'a' && pl[0][2].length === 1, '300 条日志追加 1 条只存 1 条差量');

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
