/* 静态校验（由 test/run.js 调用，也可单独 node test/validate.js）
   检查项：
     1. 效果 op 是否都在引擎 switch 中出现（防手滑写错算子）
     2. 引用的图片文件是否真的存在（防 assets 路径漂移）
     3. 图集索引是否越界（castle 8×2 / courtyard 12×3）
     4. 规则约束：每房 ≥2 种不同骰子颜色（基础 p02·步骤4）
   说明：ROOM_CARDS 的「三色深色行动相同」是已知近似（真实卡面读不出），只报 warn 不报错。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');

/* 从引擎源码里抽出它能处理的 op（自带维护，不会与引擎漂移） */
function engineOps() {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'engine.js'), 'utf8');
  const set = new Set();
  const re = /\bcase\s+'([A-Za-z]+)'\s*:/g;
  let m;
  while ((m = re.exec(src))) set.add(m[1]);
  return set;
}

function walk(node, visit, trail) {
  if (node == null) return;
  const t = trail || 'data';
  if (Array.isArray(node)) {
    node.forEach((v, i) => walk(v, visit, `${t}[${i}]`));
    return;
  }
  if (typeof node === 'object') {
    visit(node, t);
    for (const k of Object.keys(node)) walk(node[k], visit, `${t}.${k}`);
  }
}

function run(D, opts) {
  opts = opts || {};
  const errors = [];
  const warns = [];
  const ops = engineOps();

  const tables = ['ROOM_CARDS', 'COURTYARD_CARDS', 'TRAINING_TILES', 'ART_CARDS_A', 'ART_CARDS_B',
    'START_RESOURCE_CARDS', 'START_ACTION_CARDS', 'DAIMYO_CARDS', 'DECREE_CARDS', 'WELL', 'WALL_SLOTS',
    'QUEUE_STRIPS', 'OUTSKIRTS_SLOTS', 'MATCHA'];

  /* 1 + 2：算子与图片 */
  const seenImgs = new Set();
  for (const key of tables) {
    if (!D[key]) continue;
    walk(D[key], (node, trail) => {
      if (typeof node.op === 'string' && !ops.has(node.op)) {
        errors.push(`未知效果算子 op='${node.op}' @ ${trail}`);
      }
      for (const k of Object.keys(node)) {
        const v = node[k];
        if (typeof v !== 'string') continue;
        const isImgKey = /img|art/i.test(k);
        const looksFile = /\.(jpg|jpeg|png|webp)$/i.test(v);
        if (isImgKey && looksFile) {
          if (seenImgs.has(v)) continue;
          seenImgs.add(v);
          const full = path.join(ASSETS, v);
          /* 线上仓库为了体积只保留 .webp 时，原图回退可以缺席；只要孪生存在就算有图 */
          if (!fs.existsSync(full) && !fs.existsSync(full + '.webp')) errors.push(`图片不存在: assets/${v} @ ${trail}.${k}`);
        }
      }
    }, key);
  }

  /* 3：图集索引越界 */
  for (const c of D.ROOM_CARDS || []) {
    if (typeof c.img === 'number' && (c.img < 0 || c.img >= 8 * 2)) errors.push(`ROOM_CARDS ${c.id} img 越界: ${c.img} (需 0..15)`);
  }
  for (const c of D.COURTYARD_CARDS || []) {
    if (typeof c.img === 'number' && (c.img < 0 || c.img >= 12 * 3)) errors.push(`COURTYARD_CARDS ${c.id} img 越界: ${c.img} (需 0..35)`);
  }

  /* 4a：每房 ≥2 种不同颜色（基础 p02·步骤4）；第三层天守阁无骰子板块，豁免 */
  for (const r of D.ROOM_DEFS || []) {
    const tiles = r.colorTiles || [];
    if (!tiles.length && r.floor === 3) continue;
    const distinct = new Set(tiles.map((t) => t.color));
    if (tiles.length < 2) errors.push(`ROOM_DEFS ${r.id} 骰子板块少于 2 个`);
    if (distinct.size < 2) errors.push(`ROOM_DEFS ${r.id} 只有 ${distinct.size} 种骰子颜色（规则要求 ≥2 种）`);
  }

  /* 4c：桥数 */
  const nb = (D.BRIDGES || []).length;
  if (nb !== 3) errors.push(`BRIDGES 数量应为 3，实为 ${nb}`);

  /* 5：已知近似（warn） */
  for (const c of D.ROOM_CARDS || []) {
    const d = c.darkActions || {};
    const s = ['coral', 'black', 'white'].map((k) => JSON.stringify(d[k] || []));
    if (s[0] === s[1] && s[1] === s[2]) warns.push(`ROOM_CARDS ${c.id}「${c.name}」三色深色行动相同（已知近似，需卡面实拍才能分色）`);
  }

  /* 6：起始资源卡 —— res 只允许三种资源键
     （曾经 sp3 把 fx / fx3 误写进 res，卡背就悄悄失效了） */
  for (const c of D.START_RESOURCE_CARDS || []) {
    for (const k of Object.keys(c.res || {})) {
      if (!['iron', 'food', 'pearl'].includes(k)) {
        errors.push(`START_RESOURCE_CARDS ${c.id} 的 res 里有非法键 '${k}'（只允许 iron/food/pearl，效果请写到顶层 fx / fx3）`);
      }
    }
    /* 7：每张起始资源卡都要有 fx（= 卡背），否则进灯笼区后不提供任何图标 */
    if (!Array.isArray(c.fx) || !c.fx.length) errors.push(`START_RESOURCE_CARDS ${c.id} 缺少顶层 fx（卡背效果）`);
    /* 8：卡面上的小卷轴 → decree 类型必须在 DECREE_CARDS 里登记 */
    if (c.decree && !(D.DECREE_CARDS || {})[c.decree]) {
      errors.push(`START_RESOURCE_CARDS ${c.id} 的 decree '${c.decree}' 未在 DECREE_CARDS 登记`);
    }
  }

  /* 9：三张starting-action的卡背必须都是 +1 影响力 */
  for (const c of D.START_ACTION_CARDS || []) {
    /* 卡背效果必须写在 backFx 里：这张卡被城郊卡替换后进灯笼区时，
       lanternCardEffects 只认 backFx，不会再拿 fx（正面效果）当灯笼图标。 */
    const bfx = c.backFx || [];
    if (!bfx.some((e) => e.op === 'time' && e.n === 1)) {
      errors.push(`START_ACTION_CARDS ${c.id} 缺少 backFx（卡背 +1 影响力）——被替换进灯笼区时会少结算`);
    }
    /* 正面效果里不能混入「灯笼区才该有的」东西，防止误当卡背结算 */
    if (bfx.some((e) => e.op === 'action')) {
      errors.push(`START_ACTION_CARDS ${c.id} 的 backFx 混入了 action（正面效果），进灯笼区会白送一次行动`);
    }
  }
  checkArtSegments(D, errors);
  return { errors, warns };
}

/* 城郊卡分段可达性（2026-12-05 加）：
   二楼卡（layer=b）只会落在 r4/r5，骰点格映射到 fx3[0] 与 fx3[2]；
   fx3[1] 永远不会被执行。基础卡把 index 1 当重复填充无所谓，但扩展卡如果把
   有效的浅/深色段写在 1，就会像 ob13–ob15 一样「卡面有效果、游戏里永远不触发」。
   规则：index 1 的效果必须与 0 或 2 的某一项完全相同（纯重复），否则报错。 */
function checkArtSegments(D, errors) {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const c of D.ART_CARDS_B || []) {
    const fx3 = c.fx3 || [];
    const mid = fx3[1] || [];
    if (!mid.length) continue;
    const dup = eq(mid, fx3[0] || []) || eq(mid, fx3[2] || []);
    if (!dup) {
      errors.push(`ART_CARDS_B ${c.id}「${c.name}」的效果写在 fx3[1]，但二楼卡只执行 fx3[0]/fx3[2]（该段永远不会触发）`);
    }
  }
  for (const c of [...(D.ART_CARDS_A || []), ...(D.ART_CARDS_B || [])]) {
    const fx3 = c.fx3 || [];
    (c.dark || []).forEach((d, i) => {
      if (d && !(fx3[i] || []).length) errors.push(`ART_CARDS ${c.id} dark[${i}]=true 但 fx3[${i}] 为空`);
    });
    if (fx3.length !== 3) errors.push(`ART_CARDS ${c.id} fx3 应为 3 段，实为 ${fx3.length}`);
  }
}

module.exports = { run };

if (require.main === module) {
  global.window = {};
  require('../js/data.js');
  const r = run(window.WCData);
  r.warns.forEach((w) => console.log('  ! ' + w));
  if (r.errors.length) {
    r.errors.forEach((e) => console.error('  ✗ ' + e));
    console.error(`校验失败: ${r.errors.length} 项`);
    process.exit(1);
  }
  console.log(`校验通过（${r.warns.length} 条已知近似）`);
}
