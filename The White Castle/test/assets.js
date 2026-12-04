/* 资源引用检查（CI 用）：node test/assets.js
   1. 数据表里引用的图片必须真实存在（复用 validate.js）
   2. net/client/img-list.js 的每条预加载路径必须存在，不能指向已删除的旧图
   3. 姬路城首屏 essential 预算：张数 / 体积超过阈值直接失败，防止又把茶道素材塞回首屏
   4. 有原图但没有 WebP 孪生的运行时图片只报 warn，便于后续补图 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const GAME_ROOT = path.join(ROOT, '..');
const ASSETS = path.join(ROOT, 'assets');
const LIST = path.join(GAME_ROOT, 'net', 'client', 'img-list.js');

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.error('  ✗ FAIL: ' + name); }
}

/* ── 1. 数据表校验 ── */
global.window = {};
require('../js/data.js');
const D = window.WCData;
const v = require('./validate.js').run(D);
v.errors.forEach((e) => console.error('  ✗ ' + e));
ok(v.errors.length === 0, `数据表校验无错误（${v.warns.length} 条已知近似）`);

/* ── 2. 图片清单存在性 ── */
const src = fs.readFileSync(LIST, 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(src, sandbox, { filename: LIST });
const lists = sandbox.window.MG_IMG_LIST || {};
ok(!!lists.castle && !!lists.harmonies, 'img-list.js 含 castle / harmonies 两组');

const bad = [];
let essCount = 0, essBytes = 0;
const seen = new Set();
/* 线上仓库可能只保留 .webp（原图回退缺席），检查时接受孪生 */
const hasAsset = (full) => fs.existsSync(full) || fs.existsSync(full + '.webp');
const assetPath = (full) => fs.existsSync(full) ? full : full + '.webp';
for (const game of Object.keys(lists)) {
  for (const group of ['essential', 'rest']) {
    for (const rel of lists[game][group] || []) {
      if (seen.has(game + '|' + rel)) continue;
      seen.add(game + '|' + rel);
      const full = game === 'castle' ? path.join(ROOT, rel) : path.join(GAME_ROOT, 'Harmonies', rel);
      if (!hasAsset(full)) bad.push(`${game}/${group}: ${rel}`);
      if (game === 'castle' && group === 'essential') {
        essCount++;
        try { essBytes += fs.statSync(assetPath(full)).size; } catch (e) {}
      }
    }
  }
}
bad.slice(0, 10).forEach((b) => console.error('  ✗ 清单里的文件不存在: ' + b));
ok(bad.length === 0, `预加载清单 ${seen.size} 条路径全部存在${bad.length ? `（缺 ${bad.length}）` : ''}`);

/* 首屏预算：2026-12 基线 90 张 / 4.3MB；给 20% 余量 */
ok(essCount <= 120, `姬路城 essential 张数 ${essCount} ≤ 120`);
ok(essBytes <= 6 * 1024 * 1024, `姬路城 essential 体积 ${(essBytes / 1048576).toFixed(1)}MB ≤ 6MB`);

/* ── 3. 运行时原图缺 WebP 的情况（warn）── */
const noWebp = [];
function walk(node, keyTrail) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((x) => walk(x, keyTrail)); return; }
  for (const k of Object.keys(node)) {
    const val = node[k];
    if (typeof val === 'string' && /img|art/i.test(k) && /\.(jpe?g|png)$/i.test(val)) {
      const full = path.join(ASSETS, val);
      if (fs.existsSync(full) && !fs.existsSync(full + '.webp')) noWebp.push(val);
    }
    walk(val, k);
  }
}
for (const t of ['ROOM_CARDS', 'COURTYARD_CARDS', 'TRAINING_TILES', 'ART_CARDS_A', 'ART_CARDS_B',
  'START_RESOURCE_CARDS', 'START_ACTION_CARDS', 'MATCHA']) walk(D[t], t);
const uniq = [...new Set(noWebp)];
if (uniq.length) console.log(`  ! ${uniq.length} 张运行时原图没有 WebP 孪生（不阻塞，建议补）: ${uniq.slice(0, 3).join(', ')}`);
ok(true, 'WebP 孪生检查完成（仅提示）');

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
