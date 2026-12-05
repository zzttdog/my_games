/* 规则回归 + 冒烟测试（node test/run.js） */
global.window = {};
require('../js/data.js');
require('../js/engine.js');
const D = window.WCData, E = window.WCEngine;

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; }
  else { fail++; console.error('  ✗ FAIL:', name); }
}
function section(s) { console.log('\n== ' + s + ' =='); }
/* 走完开局选卡（含「任选 N 资源」等子选择），直到进入 play */
function finishDraft(g) {
  for (let i = 0; i < 60 && g.phase !== 'play'; i++) {
    const cmds = E.legalCommands(g).filter((c) => c.type !== 'undo');
    if (!cmds.length) break;
    E.apply(g, cmds[0]);
  }
}

/* ── 0. 静态校验：算子 / 图片 / 图集索引 / 房间颜色 / 仪式双面 ── */
section('静态校验');
{
  const r = require('./validate.js').run(D);
  r.warns.slice(0, 2).forEach((w) => console.log('  ! ' + w));
  if (r.warns.length > 2) console.log(`  ! …另有 ${r.warns.length - 2} 条已知近似`);
  ok(r.errors.length === 0, '数据表校验无错误' + (r.errors.length ? '：' + r.errors.slice(0, 3).join('; ') : ''));
  ok(r.warns.length > 0, '已知近似已登记为 warn（不是悄悄忽略）');
}

/* ── 1. 终局计分：只计 4 组（资源 / 时间 / 家臣 / 训练乘法）── */
section('终局计分 · 四组');
{
  const fakeG = {
    config: {},
    courtyard: { slots: [{ card: { id: 'x1', end: 5 } }, { card: { id: 'x2', end: 5 } }, { card: { id: 'x3', end: 5 } }] }
  };
  const p = {
    redFan: 8, goldFan: 0,
    coins: 5, seals: 0,                       // floor(5/5)=1（不计入）
    res: { iron: 3, food: 7, pearl: 0 },  // 铁3→1分, 食7→2分 = 3
    time: 11,                                  // 第三季 = 6
    clan: { gate: 2, floor1: 1, floor2: 0, floor3: 2 },  // 2×1+1×3+2×10 = 25
    samuraiTiles: ['bk_H_3', 'bk_H_4'],                // value 3+3=6, 城堡内 1+0+2=3 → 18
    gardeners: [{ cardId: 'x1' }, { cardId: 'x2' }, { cardId: 'x3' }] // 15（不计入）
  };
  const b = E.scoreBreakdown(fakeG, p);
  ok(b.coinsSeals === 1, `钱币组=1 (得 ${b.coinsSeals})`);
  ok(b.resPts === 3, `资源组=3 (得 ${b.resPts})`);
  ok(b.timePts === 6, `时间轨=11 → 6 金扇 (得 ${b.timePts})`);
  ok(b.clanPts === 25, `幕僚=25 (得 ${b.clanPts})`);
  ok(b.trainingPts === 6, `武士 = 标志数2 × 家臣3 = 6 (得 ${b.trainingPts})`);
  ok(b.gardenPts === 15, `园丁=15 (得 ${b.gardenPts})`);
  ok(b.excludedPts === 24, `不计分部分=24 (扇8+钱纹1+园丁15，得 ${b.excludedPts})`);
  ok(b.total === 64, `总分=64（7 项之和，含红扇）(得 ${b.total})`);
}

/* ── 1b. 左端骰：+1 影响力、放置后灯笼；右端不触发 ────────── */
section('左端骰 / 灯笼闭环');
{
  const g = E.newGame({ playerCount: 2, seed: 11 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  const t0 = p.time, before = g.bridges.coral.dice.length;
  const smallest = g.bridges.coral.dice[0].value;
  E.apply(g, { type: 'takeDie', bridge: 'coral', side: 'left' });
  ok(p.time === t0, `取左端骰不再直接改影响力（${t0}→${p.time}），影响力由灯笼区结算`);
  ok(g.inHand && g.inHand.lantern === true, '左端骰标记灯笼待结算');
  ok(g.bridges.coral.dice.length === before - 1, '左端骰从桥移除');
  ok(g.inHand.die.value === smallest, '左端＝点数最小的骰');
  const place = E.legalCommands(g).find((c) => c.type === 'placeDie');
  ok(!!place, '取骰后存在合法放置');
  E.apply(g, place);
  for (let i = 0; i < 20 && g.pending; i++) { const c = E.legalCommands(g).find((x) => x.type !== 'undo'); if (!c) break; E.apply(g, c); }
  const hasLog = g.log.some((l) => /当前灯笼区无效果|触发灯笼行动/.test(l.text));
  ok(hasLog, '放置成功后打印灯笼行动（空区也有提示）');
  ok(!g.inHand, '放置后手牌清空');

  /* 右端：不推进影响力、不标记灯笼 */
  const g2 = E.newGame({ playerCount: 2, seed: 12 });
  finishDraft(g2);
  const p2 = E.currentPlayer(g2);
  const t2 = p2.time;
  const largest = g2.bridges.coral.dice[g2.bridges.coral.dice.length - 1].value;
  E.apply(g2, { type: 'takeDie', bridge: 'coral', side: 'right' });
  ok(p2.time === t2, '取右端骰不推进影响力');
  ok(g2.inHand && g2.inHand.lantern === false, '右端骰不标记灯笼');
  ok(g2.inHand.die.value === largest, '右端＝点数最大的骰');
}

/* ── 1c. 主循环：3 轮 × 每人 3 回合 ───────────────────────── */
section('主循环 3 轮 × 3 回合');
{
  const g = E.newGame({ playerCount: 2, seed: 21 });
  finishDraft(g);
  const turns = [0, 0];
  let rounds = 1, guard = 0;
  while (g.phase !== 'gameEnd' && guard++ < 800) {
    const cmds = E.legalCommands(g).filter((c) => c.type !== 'undo');
    if (!cmds.length) break;
    if (g.phase === 'play' && !g.inHand && !g.pending && !g.awaitEnd) turns[E.currentPlayer(g).id]++;
    E.apply(g, cmds[0]);
  }
  rounds = g.round;
  ok(g.phase === 'gameEnd', `跑完 3 轮进入终局（phase=${g.phase}）`);
  ok(rounds === 3, `共 3 轮（${rounds}）`);
  ok(turns[0] === 9 && turns[1] === 9, `每人在 3 轮里各有 9 次取骰（${turns.join('/')}）`);
  ok(g.scores && g.scores.every((s) => s.breakdown.total === (s.breakdown.vp || 0) + s.breakdown.coinsSeals + s.breakdown.resPts + s.breakdown.timePts + s.breakdown.clanPts + s.breakdown.trainingPts + s.breakdown.gardenPts + (s.breakdown.redFan || 0)),
    '终局总分 = 7 项之和');
}

/* ── 1b. 本轮行动次数计数（UI 显示 N/3 或 N/4）────────────── */
section('行动次数计数');
{
  for (const exp of ['base', 'matcha']) {
    const g = E.newGame({ playerCount: 2, expansion: exp, seed: 12 });
    finishDraft(g);
    const p = E.currentPlayer(g);
    ok(Array.isArray(g.turnsTaken) && g.turnsTaken.every((n) => n === 0), `${exp}：开局每人已行动 0 次`);
    g.awaitEnd = true;
    E.apply(g, { type: 'endTurn' });
    ok(g.turnsTaken[p.id] === 1, `${exp}：结束第 1 次行动后计数=1`);
    ok(E.currentPlayer(g).id !== p.id, `${exp}：行动计数后轮到下一位玩家`);
  }
}

/* ── 2. 影响力轨：跨季付纹 / 付不起停本季 ─────────────── */
section('影响力轨检查点');
{
  const g = E.newGame({ playerCount: 2, seed: 7 });
  const p = g.players[0];
  p.time = 5; p.seals = 0;
  E._test.moveTime(g, p, 2);
  ok(p.time === 5, `纹不足停在本季（5 格） (得 ${p.time})`);
  p.seals = 2;
  /* 2026-10 改规则：跨季不再自动扣纹，而是弹「付 / 不付」二选一 */
  const moved = E._test.moveTime(g, p, 2);
  ok(moved === true && g.pending && g.pending.kind === 'timeMove', '跨第 6 格 → 弹出「付不付家纹」的选择');
  ok(g.pending.options.length === 2, '两个选项：付家纹继续前进 / 不付停在本季');
  E.apply(g, { type: 'choose', optionId: 0 });
  ok(p.time === 7 && p.seals === 1, `选择支付 → 跨第 6 格付 1 纹 (time=${p.time}, seals=${p.seals})`);
  /* 选择不付：应停在本季最后一格（第 5 格） */
  p.time = 5; p.seals = 2;
  E._test.moveTime(g, p, 2);
  E.apply(g, { type: 'choose', optionId: 1 });
  ok(p.time === 5 && p.seals === 2, `选择不付 → 影响力不增加、家纹保留 (time=${p.time}, seals=${p.seals})`);
  p.time = 8; p.seals = 1;
  p.time = 8; p.seals = 1;
  E._test.moveTime(g, p, 3);
  ok(E.inflScore(2) === 0 && E.inflScore(5) === 0 && E.inflScore(6) === 3 && E.inflScore(10) === 3 && E.inflScore(11) === 6 && E.inflScore(14) === 6 && E.inflScore(15) === 10 && E.inflScore(20) === 15, '影响力档位 0/3/6/10..15');
}

/* ── 3. 开局结构 ──────────────────────────────────────── */
section('开局结构');
{
  const g2 = E.newGame({ playerCount: 2, seed: 11 });
  ok(g2.phase === 'draft' && g2.pending.kind === 'draft', '2 人基础局始于 draft');
  ok(g2.pending.pairs.length === 3, 'P+1=3 对起始卡');
  ok(Object.keys(g2.bridges).length === 3, '基础 3 桥');
  ok(g2.bridges.coral.dice.length === 3, '每色 P+1=3 颗骰');
  ok(g2.castle.rooms.filter((r) => r.card).length === 1 && g2.castle.rooms.find((r) => r.def.id === 'r6').card, '只有天守阁有房间卡，其余 5 房是城郊卡');
  const r6 = g2.castle.rooms.find((r) => r.def.floor === 3);
  ok(!!r6 && r6.def.id === 'r6' && r6.def.name === '天守阁' && r6.def.colorTiles.length === 0, '第三层天守阁无骰子板块');
  const cy = g2.courtyard.slots;
  ok(cy.length === 6 && cy.filter((s) => s.layer === 'a').length === 3 && cy.filter((s) => s.layer === 'b').length === 3 && cy.every((s) => s.card), '庭院 a3+b3 各配卡');
  const area = (id) => g2.training.areas.find((a) => a.def.id === id);
  ok(g2.training.areas.length === 3 && area('c13').tiles.length === 2 && area('c14').tiles.length === 1 && area('c15').tiles.length === 1, '训练场：C13 两块、C14/C15 各一块');
  ok(area('c13').tiles.some((t) => t.side === 'blue') && area('c13').tiles.some((t) => t.side === 'yellow') && area('c14').tiles[0].tile.id.startsWith('bk_L') && area('c15').tiles[0].tile.id.startsWith('bk_H'), 'C13 = L+H，C14 = L，C15 = H');
  const os = g2.outskirts.slots;
  ok(os.length === 5 && os.filter((s) => s.layer === 'a').length === 3 && os.filter((s) => s.layer === 'b').length === 2 && os.every((s) => s.card), '基础局城郊 a3+b2 各配卡');
  ok(os.filter((s) => s.layer === 'a').every((s) => s.base === 3) && os.filter((s) => s.layer === 'b').every((s) => s.base === 4),
    '城郊骰位点数：地头层那排（layer a）= 3 点，使节层那排（layer b）= 4 点');
}

/* ── 4. 放骰区域：只有 城堡房间/墙外/水井/个人领地 ── */
section('放骰区域');
{
  const g = E.newGame({ playerCount: 2, seed: 31 });
  while (g.pending && g.pending.kind === 'draft') E.apply(g, { type: 'draftPick', pairIdx: 0 });
  while (g.pending) { const c = E.legalCommands(g).filter((x) => x.type !== 'undo'); if (!c.length) break; E.apply(g, c[0]); }
  const zones = new Set();
  for (const b of ['coral', 'black', 'white']) {
    for (const side of ['left', 'right']) {
      if (!g.bridges[b].dice.length) continue;
      E.apply(g, { type: 'takeDie', bridge: b, side });
      E.legalCommands(g).filter((c) => c.type === 'placeDie').forEach((c) => zones.add(c.slot.split(':')[0]));
      E.apply(g, { type: 'undo' });
    }
  }
  ok(!zones.has('training'), '训练场不接受骰子');
  ok(!zones.has('outskirts'), '城郊卡不接受骰子（2026-10-31 改回）');
  const expect = ['domain', 'room', 'wall', 'well'];
  const extra = [...zones].filter((z) => !expect.includes(z));
  ok(extra.length === 0, `无规则外放骰区域（多出：${extra.join(',') || '无'}）`);
  ok(expect.every((z) => zones.has(z)), `四类落点齐全（${[...zones].sort().join('/')}）`);
}

/* ── 4b. 起始卡「任选 N 资源」的选卡流程 ──────────────── */
section('起始卡 · 任选资源');
{
  let g = null;
  for (let s = 1; s < 90 && !g; s++) {
    const t = E.newGame({ playerCount: 2, seed: s });
    if (t.pending.pairs.some((p) => p.res.anyRes)) g = t;
  }
  ok(!!g, '能抽到含「任选资源」的起始卡');
  if (g) {
    const idx = g.pending.pairs.findIndex((p) => p.res.anyRes);
    const p = g.players[g.pending.playerId];
    E.apply(g, { type: 'draftPick', pairIdx: idx });
    ok(g.pending && g.pending.kind === 'gainAny', '任选资源进入 gainAny 待选');
    const need = g.pending.n;
    const before = p.res.iron + p.res.food + p.res.pearl;
    for (let i = 0; i < need; i++) E.apply(g, { type: 'choose', optionId: 'iron' });
    ok(p.res.iron + p.res.food + p.res.pearl === before + need, `选 ${need} 次资源后资源 +${need}`);
    ok(g.pending && g.pending.kind === 'draft', '选完自动回到选卡流程');
  }
}

/* ── 4b. 城郊卡位：放骰 = 拿卡 + 执行该骰色那一列 ──────── */
section('城郊卡不放骰');
{
  const g = E.newGame({ playerCount: 2, seed: 33 });
  finishDraft(g);
  /* 差值付不起就不许放（领地队列印 6 点，3 点骰要付 3 钱），
     这里先给足钱，确保断言只考「落点种类」而不被起始资源影响 */
  E.currentPlayer(g).coins = 20;
  g.inHand = { die: { id: 't1', color: 'coral', value: 3, owner: 0 }, bridge: 'coral', side: 'right', lantern: false };
  const slots = E.legalCommands(g).filter((c) => c.type === 'placeDie').map((c) => c.slot);
  ok(!slots.some((s) => s.startsWith('outskirts:')), `城郊卡位不是合法放骰位（${slots.join('/')}）`);
  ok(slots.some((s) => s.startsWith('room:')) && slots.some((s) => s.startsWith('wall:')) && slots.includes('well'),
    '骰子落点仍包含 城堡房间/墙外/水井');
  ok(slots.some((s) => s.startsWith('domain:')), '骰子落点仍包含个人领地队列');
}

/* ── 4b2. 个人面板队列：奖励格看「已派人数」，不看放骰次数 ──── */
section('领地队列 · 奖励格按已派人数');
{
  const g = E.newGame({ playerCount: 2, seed: 41 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  p.coins = 20;
  const label = (color) => {
    g.inHand = { die: { id: 'q_' + color, color, value: 6, owner: p.id }, bridge: color, side: 'right', lantern: false };
    const c = E.legalCommands(g).find((x) => x.type === 'placeDie' && x.slot === 'domain:' + color);
    return c ? c.label : '';
  };
  p.pools.clan = 5;     ok(label('coral').includes('+1食物'), `家臣已派 0 → +1食物（${label('coral')}）`);
  p.pools.clan = 4;     ok(label('coral').includes('+2食物'), `家臣已派 1 → +2食物（${label('coral')}）`);
  p.pools.clan = 2;     ok(label('coral').includes('+3食物') && label('coral').includes('+2钱'), `家臣已派 3 → +3食物+2钱（${label('coral')}）`);
  p.pools.clan = 0;     ok(label('coral').includes('+4食物') && label('coral').includes('+1家纹'), `家臣已派 5 → +4食物+2钱+1家纹（${label('coral')}）`);
  p.pools.gardener = 5; ok(label('black').includes('+1铁'), `园丁已派 0 → +1铁（${label('black')}）`);
  p.pools.gardener = 0; ok(label('black').includes('+4铁') && label('black').includes('灯笼'), `园丁已派 5 → +4铁+灯笼+2钱（${label('black')}）`);
  p.pools.samurai = 5;  ok(label('white').includes('+1珍珠'), `武士已派 0 → +1珍珠（${label('white')}）`);
  p.pools.samurai = 0;  ok(label('white').includes('+5珍珠') && label('white').includes('+1家纹') && label('white').includes('灯笼'), `武士已派 5 → +5珍珠+1家纹+灯笼（${label('white')}）`);
}

/* ── 4b3. 个人行动对照表：第 n 格含 n-1 及更早各格 ───────── */
section('个人行动对照表 · 累计奖励');
{
  const g = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 42 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  p.domain.actionCard = null;
  p.pools.clan = 3;                    // 已派 2 人 → 第 3 格
  g.inHand = { die: { id: 'qtab', color: 'coral', value: 6, owner: p.id }, bridge: 'coral', side: 'right', lantern: false };
  const c = E.legalCommands(g).find((x) => x.type === 'placeDie' && x.slot === 'domain:coral');
  ok(c && c.label.includes('+2食物') && c.label.includes('+1茶筅'), `扩展珊瑚第 3 格 = 本格 + 前两格（${c ? c.label : '无'}）`);
  ok(D.QUEUE_STRIPS.matcha.coral.rewards[3].some((e) => e.op === 'gain' && e.what === 'seals' && e.n === 1), '扩展珊瑚第 4 格按 Excel 是 1 家纹');
  ok(D.QUEUE_STRIPS.matcha.green.rewards[5].some((e) => e.op === 'gain' && e.what === 'seals' && e.n === 1), '扩展绿线第 6 格按 Excel 是 1 家纹');
}

/* ── 4c. 桥面骰子：端点取骰，剩下的骰子朝被取端补位滑动 ── */
section('城郊 5 卡 · 深色效果不整列同列');
{
  const darkCols = (c) => (c.dark || []).map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  const badColumn = (cards) => [0, 1, 2].find((col) => cards.every((c) => darkCols(c).includes(col)));
  let bad = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const g = E.newGame({ playerCount: 2, seed });
    const cards = g.outskirts.slots.filter((s) => s.card).map((s) => s.card);
    if (cards.length !== 5) { bad++; continue; }
    if (badColumn(cards) !== undefined) bad++;
  }
  ok(bad === 0, `2 人局 200 次开局，5 张城郊卡不会「效果1/2/3 某一列全深色」（异常 ${bad} 次）`);
  /* 多列深色的卡必须全部保留（b01/b07 = [浅,深,深]） */
  ok(darkCols(D.ART_CARDS_B.find((c) => c.id === 'ob01')).length === 2, '城郊b01 两列深色都保留');
  ok(darkCols(D.ART_CARDS_B.find((c) => c.id === 'ob07')).length === 2, '城郊b07 两列深色都保留');
}

/* ── 4c2. 训练板块：bk_H_8 与 bk_L_2 不能同局出现 ──────── */
section('训练板块 bH8 / bL2 不同局');
{
  const used = (g) => g.training.areas.flatMap((a) => a.tiles.map((t) => t.tile.id));
  let bad = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const ids = used(E.newGame({ playerCount: 2, seed }));
    if (ids.includes('bk_H_8') && ids.includes('bk_L_2')) bad++;
  }
  ok(bad === 0, `200 次开局，bk_H_8 与 bk_L_2 从未同时出现（异常 ${bad} 次）`);
  /* 只换 1 块：其余 3 块照常，且每局仍是 2 蓝 + 2 黄 */
  const g = E.newGame({ playerCount: 2, seed: 1 });
  const ids = used(g);
  ok(ids.filter((id) => id.startsWith('bk_L_')).length === 2 && ids.filter((id) => id.startsWith('bk_H_')).length === 2,
    '训练场仍是 2 蓝面 + 2 黄面');
}

/* ── 4c2. 数据总表备注：标「2人局不用」的城郊卡不入 2 人局牌堆 ── */
section('2 人局剔除城郊卡');
{
  const OUT2 = ['oa01', 'oa07', 'oa09', 'oa11', 'oa12', 'oa13', 'ob06', 'ob08', 'ob10'];
  const allOf = (g, layer) => g.outskirts.slots.filter((s) => s.layer === layer).map((s) => s.card)
    .concat(g.outskirts.decks[layer]);
  for (const seed of [1, 7, 33]) {
    const g2 = E.newGame({ playerCount: 2, seed });
    const ids = allOf(g2, 'a').concat(allOf(g2, 'b')).map((c) => c && c.id);
    ok(!OUT2.some((id) => ids.includes(id)), `2 人局（seed ${seed}）不含「2人局不用」的卡`);
    ok(allOf(g2, 'a').length === 9 && allOf(g2, 'b').length === 9, `2 人局（seed ${seed}）A 堆 9 张 / B 堆 9 张（15-6 / 12-3）`);
  }
  const g4 = E.newGame({ playerCount: 4, seed: 7 });
  const ids4 = allOf(g4, 'a').concat(allOf(g4, 'b')).map((c) => c && c.id);
  ok(allOf(g4, 'a').length === 15 && allOf(g4, 'b').length === 12, '4 人局 A 堆 15 张 / B 堆 12 张（全用）');
  ok(OUT2.every((id) => ids4.includes(id)), '4 人局含「2人局不用」的卡');
}

section('桥面骰子补位');
{
  const g = E.newGame({ playerCount: 2, seed: 5 });
  finishDraft(g);
  const br = g.bridges.coral;
  ok(br.dice.length === 3, '珊瑚桥发 3 颗（2 人局 = 人数+1）');
  ok(br.dice.every((d, i) => i === 0 || br.dice[i - 1].value <= d.value), '按点数升序排');
  const first = br.dice[0], second = br.dice[1], third = br.dice[2];
  E.apply(g, { type: 'takeDie', bridge: 'coral', side: 'left' });
  ok(g.bridges.coral.dice[0] === second, `取走左端后，原来第二颗补到左端（新左端 ${g.bridges.coral.dice[0].value} 点 = 原 ${second.value} 点）`);
  ok(g.bridges.coral.dice.length === 2 && g.bridges.coral.dice[1] === third, '其余骰子朝左靠拢，顺序不变');
  g.inHand = null;                              // 模拟已把手里的骰放掉
  E.apply(g, { type: 'takeDie', bridge: 'coral', side: 'right' });
  ok(g.bridges.coral.dice.length === 1 && g.bridges.coral.dice[0] === second,
    '再取右端：右端那颗被取走，剩中间那颗');
  void first;
}

/* ── 4c'. 桥面补位＝5 固定落点 + 定向补位（防回归）──
   规则（用户 2026-11-01）：桥面 5 个固定落点 1..5，2人占1/3/5、3人占1/2/4/5、4人占1..5；
   只能从落点 1（灯笼）或落点 5 取。取走落点 1 后，除 5 外最靠近 1 的骰补到 1、其余不动；
   取走落点 5 后，除 1 外最靠近 5 的骰补到 5、其余不动。每颗骰记 d.pos，坐标=(pos-1)/4。 */
section('桥面补位 · 5 固定落点 + 定向补位');
{
  const g2 = E.newGame({ playerCount: 2, seed: 7 }); finishDraft(g2);
  ok(g2.bridges.coral.dice.every(d => [1, 3, 5].indexOf(d.pos) >= 0), '2 人局骰子只占落点 1/3/5');
  const g3 = E.newGame({ playerCount: 3, seed: 7 }); finishDraft(g3);
  ok(g3.bridges.coral.dice.every(d => [1, 2, 4, 5].indexOf(d.pos) >= 0), '3 人局骰子只占落点 1/2/4/5');
  const g4 = E.newGame({ playerCount: 4, seed: 7 }); finishDraft(g4);
  ok(g4.bridges.coral.dice.every(d => [1, 2, 3, 4, 5].indexOf(d.pos) >= 0), '4 人局骰子占满落点 1..5');

  // 2 人局：取左端（落点1）→ 落点3补到1、落点5不动；再取右端（落点5）→ 落点5被取、无补位
  const b = g2.bridges.coral;
  E.apply(g2, { type: 'takeDie', bridge: 'coral', side: 'left' });
  g2.pending = null; g2.inHand = null;            // 仅测补位数学，跳过放骰/灯笼流程
  ok(b.dice.some(d => d.pos === 1) && !b.dice.some(d => d.pos === 3), '取左端：落点3补到1、落点3已空');
  ok(b.dice.some(d => d.pos === 5), '取左端：落点5的骰保持不动（其余不动）');
  E.apply(g2, { type: 'takeDie', bridge: 'coral', side: 'right' });
  g2.pending = null; g2.inHand = null;
  ok(b.dice.length === 1 && b.dice[0].pos === 1, '再取右端：落点5被取、无补位，剩落点1一颗');

  // 4 人局：连续从落点1取，每次只把最靠近1的挪到1，其余保持原位，最后只剩落点5一颗
  const b4 = g4.bridges.coral;
  let guard = 0;
  while (b4.dice.some(d => d.pos === 1) && guard++ < 10) {
    E.apply(g4, { type: 'takeDie', bridge: 'coral', side: 'left' });
    g4.pending = null; g4.inHand = null;
  }
  ok(b4.dice.length === 1 && b4.dice[0].pos === 5, '4人局连取左端：依次补位，最后剩落点5一颗（落点5始终未动）');
}

/* ── 4c''. 起始选卡＝人数+1 组，且选卡顺序＝行动顺序的逆序（后手先选、先手最后选）──
   用户 2026-11-01：起始资源卡 = 玩家人数+1 组；最先行动的最后选（后手 5 选 1）、
   最末行动的最先选（先手剩 2 选 1）；先手=第一行动、后手=最后行动、随机=任意行动序。 */
section('起始选卡 · 人数+1 组 + 逆行动顺序');
{
  ok(E.newGame({ playerCount: 2 }).pending.pairs.length === 3, '2 人局 = 人数+1 = 3 组起始卡');
  ok(E.newGame({ playerCount: 4 }).pending.pairs.length === 5, '4 人局 = 人数+1 = 5 组起始卡');
  // 先手：玩家 0 第一行动 → 玩家 0 最后选
  const gf = E.newGame({ playerCount: 4, seed: 9, order: 'first' });
  ok(gf.turnOrder[0] === 0 && gf.turnOrder[3] === 3, '先手：玩家0第一行动、玩家3最后行动');
  ok(gf.pending.order[0] === 3 && gf.pending.order[3] === 0, '先手：玩家3最先选、玩家0最后选（逆序）');
  // 后手：玩家 0 最后行动 → 玩家 0 最先选（5 选 1）
  const gs = E.newGame({ playerCount: 4, seed: 9, order: 'second', humanSeat: 0 });
  ok(gs.turnOrder[3] === 0, '后手：玩家0最后行动');
  ok(gs.pending.order[0] === 0, '后手：玩家0最先选（5 选 1）');
  // 随机：选卡顺序 = 行动顺序逆序
  const gr = E.newGame({ playerCount: 4, seed: 9, order: 'random' });
  ok(JSON.stringify(gr.pending.order) === JSON.stringify(gr.turnOrder.slice().reverse()), '随机：选卡顺序 = 行动顺序逆序');
  // 先手 = 不管坐哪个家族都第一个行动
  const gf2 = E.newGame({ playerCount: 4, seed: 9, order: 'first', humanSeat: 2 });
  ok(gf2.turnOrder[0] === 2, '先手：换了家族（seat 2）仍是你第一个行动');
  ok(gf2.pending.order[gf2.pending.order.length - 1] === 2, '先手：你最后选（剩 2 选 1）');
  // 后手 = 最后一个行动
  const gs2 = E.newGame({ playerCount: 4, seed: 9, order: 'second', humanSeat: 2 });
  ok(gs2.turnOrder[3] === 2, '后手：换了家族（seat 2）仍是你最后一个行动');
  // 随机：不同种子/不传种子都应打出不同的顺序（不是固定 1>2>3>0）
  const seen = new Set();
  for (let i = 0; i < 30; i++) seen.add(E.newGame({ playerCount: 4, order: 'random' }).turnOrder.join('>'));
  ok(seen.size > 1, `随机先手真的随机（30 局出现 ${seen.size} 种行动顺序）`);
}

/* ── 4d. 家纹兑换：随时可用，选择弹窗里也能换 ──────────── */
section('家纹兑换');
{
  const g = E.newGame({ playerCount: 2, seed: 41 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  g.inHand = { die: { id: 't2', color: 'coral', value: 6, owner: p.id }, bridge: 'coral', side: 'right', lantern: false };
  E.apply(g, { type: 'placeDie', slot: 'wall:0' });          // 墙外 → 一定弹出二选一
  ok(!!g.pending, '墙外放骰后进入选择界面');
  p.seals = 2;
  const s0 = p.seals, c0 = p.coins;
  ok(E.legalCommands(g).some((c) => c.type === 'exchange'), '选择界面里也能兑换家纹');
  E.apply(g, { type: 'exchange', id: 'seal2coin' });
  ok(p.seals === s0 - 1 && p.coins === c0 + 1, `1 家纹换 1 钱 (纹 ${p.seals}, 钱 ${p.coins})`);
  ok(g.pending && g.pending.kind === 'wallPick', '兑换完回到原来的选择弹窗');
  /* 2 纹换 1 资源：中间插一个「选资源」，选完还要回到原弹窗 */
  p.seals = 2;
  E.apply(g, { type: 'exchange', id: 'seal2res' });
  ok(g.pending && g.pending.kind === 'gainAny', '2 纹换资源先进入「选资源」');
  E.apply(g, { type: 'choose', optionId: 'iron' });
  ok(g.pending && g.pending.kind === 'wallPick', '选完资源后回到墙外二选一');
}

/* ── 4e. 付不起只跳过单条，链里其余效果照常 ─────────────── */
section('付不起跳过单条');
{
  const g = E.newGame({ playerCount: 2, seed: 77 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  p.res.pearl = 0; p.coins = 0;
  /* 链 = [支付2珍珠, +3铁, +2钱]：珍珠付不起 → 只跳过支付，铁和钱照拿 */
  const before = { iron: p.res.iron, coins: p.coins };
  // 直接走内部效果链：借一个 choose 弹窗注入（options 的 effects 会 runEffects）
  g.pending = {
    kind: 'choose', playerId: p.id, rest: [], ctx: null,
    options: [{ id: 0, label: '测试链', effects: [
      { op: 'gain', what: 'pearl', n: -2 },
      { op: 'gain', what: 'iron', n: 3 },
      { op: 'gain', what: 'coins', n: 2 }
    ] }]
  };
  E.apply(g, { type: 'choose', optionId: 0 });
  ok(p.res.pearl === 0, '付不起 2 珍珠 → 珍珠没扣（本来就没有）');
  ok(p.res.iron === before.iron + 3, `链里的 +3铁 照常结算（${before.iron}→${p.res.iron}）`);
  ok(p.coins === before.coins + 2, `链里的 +2钱 照常结算（${before.coins}→${p.coins}）`);
  ok(g.log.some((l) => /付不起 2 珍珠，跳过本条/.test(l.text)), '日志写明「跳过本条」');
}

/* ── 4e-2. 家纹支付必须可选：不自动扣，不付时跳过本条后续 ───── */
section('家纹支付可选');
{
  const mk = (seals) => {
    const g = E.newGame({ playerCount: 2, seed: 78 });
    finishDraft(g);
    const p = E.currentPlayer(g);
    p.seals = seals;
    return { g, p };
  };
  /* 付得起：点选项后先弹出支付/不支付，不能自动扣 */
  {
    const { g, p } = mk(1);
    const coins0 = p.coins, vp0 = p.vp || 0;
    g.pending = { kind: 'choose', playerId: p.id, rest: [], ctx: null,
      options: [{ id: 0, label: '测试链', effects: [
        { op: 'gain', what: 'seals', n: -1 },
        { op: 'gain', what: 'coins', n: 2 },
        { op: 'vp', n: 1 }
      ] }] };
    E.apply(g, { type: 'choose', optionId: 0 });
    ok(g.pending && g.pending.kind === 'paySeal', '支付家纹效果 → 弹出支付/不支付选择');
    ok(p.seals === 1, `未选择前不自动扣家纹（剩余 ${p.seals}）`);
    ok(g.pending.options.length === 2 && /支付 1 家纹/.test(g.pending.options[0].label), '付得起时提供「支付」选项');
    E.apply(g, { type: 'choose', optionId: 1 });   // 不支付
    ok(p.seals === 1, `选择不支付 → 家纹保留（剩余 ${p.seals}）`);
    ok(p.coins === coins0 && (p.vp || 0) === vp0, '选择不支付 → 本条后续 +2钱/+1分也不执行');
  }
  /* 付得起：选择支付才扣，后续正常结算 */
  {
    const { g, p } = mk(1);
    const coins0 = p.coins, vp0 = p.vp || 0;
    g.pending = { kind: 'choose', playerId: p.id, rest: [], ctx: null,
      options: [{ id: 0, label: '测试链', effects: [
        { op: 'gain', what: 'seals', n: -1 },
        { op: 'gain', what: 'coins', n: 2 },
        { op: 'vp', n: 1 }
      ] }] };
    E.apply(g, { type: 'choose', optionId: 0 });
    E.apply(g, { type: 'choose', optionId: 0 });   // 支付
    ok(p.seals === 0, `选择支付 → 扣 1 家纹（剩余 ${p.seals}）`);
    ok(p.coins === coins0 + 2 && (p.vp || 0) === vp0 + 1, '选择支付 → 后续 +2钱/+1分正常结算');
  }
  /* 付不起：只给「跳过」，不能强行扣成负数 */
  {
    const { g, p } = mk(0);
    const coins0 = p.coins;
    g.pending = { kind: 'choose', playerId: p.id, rest: [], ctx: null,
      options: [{ id: 0, label: '测试链', effects: [
        { op: 'gain', what: 'seals', n: -1 },
        { op: 'gain', what: 'coins', n: 2 }
      ] }] };
    E.apply(g, { type: 'choose', optionId: 0 });
    ok(g.pending && g.pending.kind === 'paySeal' && g.pending.options.length === 1, '家纹不足 → 只给「跳过」选项');
    E.apply(g, { type: 'choose', optionId: 0 });
    ok(p.seals === 0 && p.coins === coins0, '家纹不足 → 不扣家纹，后续 +2钱不执行');
  }
  /* 外层奖励不能被“不支付”误伤（绿线额外行动旁的印刷奖励） */
  {
    const { g, p } = mk(1);
    const vp0 = p.vp || 0;
    g.pending = { kind: 'choose', playerId: p.id, rest: [{ op: 'vp', n: 1 }], ctx: null,
      options: [{ id: 0, label: '额外行动', effects: [
        { op: 'gain', what: 'seals', n: -1 },
        { op: 'vp', n: 2 }
      ] }] };
    E.apply(g, { type: 'choose', optionId: 0 });
    E.apply(g, { type: 'choose', optionId: 1 });   // 不支付
    ok((p.vp || 0) === vp0 + 1, '不支付只跳过额外行动，外层 +1分仍结算');
  }
}

/* ── 4f. 武士板块多块时可选执行顺序（C13 蓝+黄两块）─────── */
section('武士顺序自选');
{
  const g = E.newGame({ playerCount: 2, seed: 88 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  p.pools.samurai = 1;
  p.res.iron = 10;
  const c13 = g.training.areas.find((a) => a.def.id === 'c13');
  ok(c13 && c13.tiles.length === 2, 'C13 有两块板块（蓝+黄）');
  const tilesBefore = p.samuraiTiles.length;
  // 触发武士行动（家臣令不在手 → 直接构造 action 效果链）
  g.pending = { kind: 'choose', playerId: p.id, rest: [], ctx: null,
    options: [{ id: 0, label: '武士行动', effects: [{ op: 'action', kind: 'samurai' }] }] };
  E.apply(g, { type: 'choose', optionId: 0 });
  ok(g.pending && g.pending.kind === 'samurai', '进入武士行动选择');
  const opt = g.pending.options.find((o) => o.id === 'c13');
  ok(/可自选顺序/.test(opt.label), `多板块区域标签带「可自选顺序」（${opt.label}）`);
  E.apply(g, { type: 'choose', optionId: g.pending.options.indexOf(opt) });
  ok(g.pending && g.pending.kind === 'orderPick', '派出后弹出「先执行哪块」顺序选择');
  ok(g.pending.options.length === 2 && /先执行：/.test(g.pending.options[0].label),
    `顺序选项 = 两块板块的效果（${g.pending.options.map((o) => o.label).join(' / ')}）`);
  const firstPick = g.pending.seqs[0];
  E.apply(g, { type: 'choose', optionId: 0 });   // 选第 1 块先执行
  ok(!g.pending || g.pending.kind !== 'orderPick', '选完顺序后效果链继续');
  ok(p.samuraiTiles.length === tilesBefore + 2, `两块板块的武士都派出（${p.samuraiTiles.length - tilesBefore} 块）`);
  void firstPick;
}

/* ── 4g. 个人领地队列：放骰走 QUEUE_STRIPS 逐格推进 ─────── */
section('领地队列奖励');
{
  const g = E.newGame({ playerCount: 2, seed: 99 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  p.res.food = 0;
  const placeQueue = (v) => {
    g.inHand = { die: { id: 'q' + v, color: 'coral', value: v, owner: p.id }, bridge: 'coral', side: 'right', lantern: false };
    E.apply(g, { type: 'placeDie', slot: 'domain:coral' });
  };
  /* 城郊卡是行动卡时 domainCardEffects 可能给人物行动；先换掉行动卡避免干扰：
     直接清空 actionCard，队列奖励就只剩 QUEUE_STRIPS 的格子 */
  p.domain.actionCard = null;
  placeQueue(6);                                    // 第 1 格 = +1 食物
  ok(p.domain.queues.coral.covered === 1, `放第 1 颗后队列推进到 1（${p.domain.queues.coral.covered}）`);
  ok(p.res.food === 1, `第 1 格奖励 +1 食物（食物 ${p.res.food}）`);
  ok(!g.pending, '无弹窗残留');
}

/* ── 5. 差值覆盖比较（定向） ──────────────────────────── */
section('差值覆盖比较');
{
  const g = E.newGame({ playerCount: 2, seed: 13 });
  // 过完 draft
  finishDraft(g);
  ok(g.phase === 'play', 'draft 完成进入 play');
  const p = E.currentPlayer(g);
  // 强制构造：左端骰设为 4 点，放水井（恒 1）→ 差值 +3 钱；水井收益再 +3 钱 + 1 纹 + 珠铁各 1
  const br = g.bridges.coral;
  br.dice.sort((a, b) => a.value - b.value);
  br.dice[0].value = 4;
  g.well.icons = ['iron', 'pearl'];   // 水井图标每局随机，测试里固定成铁/珍珠
  const coinsBefore = p.coins, sealsBefore = p.seals, ironBefore = p.res.iron;
  E.apply(g, { type: 'takeDie', bridge: 'coral', side: 'left' });
  E.apply(g, { type: 'placeDie', slot: 'well' });
  ok(p.coins === coinsBefore + 3, `水井 4 点盖 1：只结算差值 3 钱 (实得 ${p.coins - coinsBefore})`);
  ok(p.seals === sealsBefore + 1, `水井给 1 纹 (实得 ${p.seals - sealsBefore})`);
  ok(p.res.iron >= ironBefore + 1, '水井给 1 铁（灯笼可能再给）');
}

/* ── 5a. 水井只发 11/12 两块板块，不叠加固定珍珠/铁 ──────
   用户 2026-11-29 日志：水井出现 1铁/1纹/1铁/1珍珠/1纹 五条收益，
   原因是旧实现同时结算了 D.WELL.tiles（珍珠+铁）和 g.well.icons（两块随机板块）。
   规则：水井 = 1 家纹 + 格 11/12 的两块板块（可含家纹/铁/珍珠/任选资源/影响力等）。 */
section('水井 · 只按 11/12 两块板块');
{
  const g = E.newGame({ playerCount: 2, seed: 91 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  g.well.icons = ['seals', 'iron'];   // 复现用户日志中的两块板块
  const before = { coins: p.coins, seals: p.seals, iron: p.res.iron, pearl: p.res.pearl, dice: g.well.dice.length };
  g.inHand = { die: { id: 'well-test', color: 'black', value: 5, owner: p.id }, bridge: 'black', side: 'left', lantern: false };
  E.apply(g, { type: 'placeDie', slot: 'well' });
  ok(p.coins === before.coins + 4, `5 点水井只加差值 4 钱（实得 ${p.coins - before.coins}）`);
  ok(p.seals === before.seals + 2, `水井：1 基础家纹 + 1 板块家纹 = 2 纹（实得 ${p.seals - before.seals}）`);
  ok(p.res.iron === before.iron + 1, `水井只发 1 个板块铁，不叠加固定铁（实得 ${p.res.iron - before.iron}）`);
  ok(p.res.pearl === before.pearl, `水井不再额外发固定珍珠（实得 ${p.res.pearl - before.pearl}）`);
  ok(g.well.dice.length === before.dice + 1, '水井骰子正常落位');
  ok(g.log.some((l) => /结算水井：\+1 家纹 \+ seals\/iron/.test(l.text)), '水井日志显示两块板块');
}

/* ── 5b. 3/4 人局：同栏第二颗与第一颗比大小 ─────────────
   用户 2026-11-29 修正：3/4 人局同一位置放第二颗时，骰位点数不固定，
   以第一颗骰为基准：新骰大 → 拿差额的钱；新骰小 → 付差额的钱。
   第一颗仍与栏位印刷 base 比。 */
section('差值 · 3/4 人局同栏第二颗与第一颗比较');
{
  const g = E.newGame({ playerCount: 4, seed: 77 });   // 4 人局墙外容量=2，可放 2 颗
  finishDraft(g);
  const p = E.currentPlayer(g);
  p.coins = 50;
  // 第一颗 6 点放墙外0（base=5）→ 差值 +1
  g.inHand = { die: { id: 'w1', color: 'coral', value: 6, owner: p.id }, bridge: 'coral', side: 'right', lantern: false };
  let c = E.legalCommands(g).find((x) => x.type === 'placeDie' && x.slot === 'wall:0');
  ok(c && c.diff === 6 - 5, `墙外第一颗 6 点盖 base5：差值 ${c ? c.diff : 'NA'}（应 +1）`);
  E.apply(g, { type: 'placeDie', slot: 'wall:0' });
  g.pending = null; g.inHand = null;                    // 跳过墙外二选一弹窗，只测差值数学
  // 第二颗 3 点放墙外0：与第一颗 6 比 → 差值 -3（付 3）
  g.inHand = { die: { id: 'w2', color: 'coral', value: 3, owner: p.id }, bridge: 'coral', side: 'right', lantern: false };
  c = E.legalCommands(g).find((x) => x.type === 'placeDie' && x.slot === 'wall:0');
  ok(c && c.diff === 3 - 6, `墙外第二颗 3 点比第一颗 6 点：差值 ${c ? c.diff : 'NA'}（应 -3）`);
  const coinsBefore = p.coins;
  E.apply(g, { type: 'placeDie', slot: 'wall:0' });
  ok(p.coins === coinsBefore - 3, `第二颗比第一颗小：付 3 钱（实际 ${p.coins - coinsBefore}）`);
  g.pending = null; g.inHand = null;

  // 反向：第一颗 2 点、第二颗 6 点 → 第二颗拿 +4
  const g2 = E.newGame({ playerCount: 3, seed: 77 });   // 3 人局同样容量=2
  finishDraft(g2);
  const p2 = E.currentPlayer(g2);
  p2.coins = 50;
  g2.inHand = { die: { id: 'w3', color: 'coral', value: 2, owner: p2.id }, bridge: 'coral', side: 'right', lantern: false };
  E.apply(g2, { type: 'placeDie', slot: 'wall:0' });
  g2.pending = null; g2.inHand = null;
  const p2Coins = p2.coins;
  g2.inHand = { die: { id: 'w4', color: 'coral', value: 6, owner: p2.id }, bridge: 'coral', side: 'right', lantern: false };
  const c2 = E.legalCommands(g2).find((x) => x.type === 'placeDie' && x.slot === 'wall:0');
  ok(c2 && c2.diff === 6 - 2, `3 人局第二颗 6 点比第一颗 2 点：差值 ${c2 ? c2.diff : 'NA'}（应 +4）`);
  E.apply(g2, { type: 'placeDie', slot: 'wall:0' });
  ok(p2.coins === p2Coins + 4, `第二颗比第一颗大：拿 4 钱（实际 ${p2.coins - p2Coins}）`);
  g2.pending = null; g2.inHand = null;
}

/* ── 5b2. 房间同格第二颗：与第一颗骰比较 ──────────────────
   用户 2026-11-29：多人局同一房间位放第二颗时，以第一颗骰为基准比大小。 */
section('差值 · 房间同格第二颗与第一颗比较');
{
  const g = E.newGame({ playerCount: 4, seed: 79 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  p.coins = 50;
  let room = null, color = null, base = 0;
  for (const r of g.castle.rooms) {
    if (!r.def.colorTiles.length || r.dice.length) continue;
    const b = Math.min(...r.def.colorTiles.map((t) => t.num));
    for (const c of ['coral', 'black', 'white']) {
      g.inHand = { die: { id: 'r0', color: c, value: 6, owner: p.id }, bridge: c, side: 'right', lantern: false };
      const cmd = E.legalCommands(g).find((x) => x.type === 'placeDie' && x.slot === 'room:' + r.def.id);
      if (cmd) { room = r; color = c; base = b; break; }
    }
    if (room) break;
  }
  ok(!!room, `找到可放骰的房间（${room ? room.def.id : 'NA'}）`);
  if (room) {
    ok(base > 0, `房间第一颗按固定点数 base=${base}`);
    E.apply(g, { type: 'placeDie', slot: 'room:' + room.def.id });
    g.pending = null; g.inHand = null;          // 跳过房间效果弹窗，只测差值数学
    g.inHand = { die: { id: 'r1', color, value: 3, owner: p.id }, bridge: color, side: 'right', lantern: false };
    const c2 = E.legalCommands(g).find((x) => x.type === 'placeDie' && x.slot === 'room:' + room.def.id);
    ok(c2 && c2.diff === 3 - 6, `房间第二颗 3 点比第一颗 6 点：差值 ${c2 ? c2.diff : 'NA'}（应 -3）`);
    if (c2) E.apply(g, { type: 'placeDie', slot: 'room:' + room.def.id });
    g.pending = null; g.inHand = null;
    ok(room.dice.length === 2, `房间同格确实叠了 2 颗（${room.dice.length}）`);
  }
}

/* ── 5c. 水井图标「任选基础资源」必须真正弹窗 ─────────────
   用户 2026-11-19 日志：通过房间/训练板块的「水井效果」结算 anyBase 时，
   只看到 +1 食物 / +1 家纹，随后直接跳到「付不起 1 家纹」，
   从来没有出现选资源弹窗。根因是 applySpecial 的水井分支设置了
   g.pending 却 return false，外层效果链继续执行，把 gainAny 覆盖掉。 */
section('水井效果 · 任选资源不被后续效果覆盖');
{
  const g = E.newGame({ playerCount: 2, seed: 19 });
  finishDraft(g);
  const p = g.players[0];
  g.well.icons = ['anyBase', 'food'];
  const seals0 = p.seals, food0 = p.res.food, iron0 = p.res.iron, coins0 = p.coins;
  g.pending = {
    kind: 'choose', playerId: p.id,
    options: [{ id: 0, label: '水井效果', effects: [{ op: 'special', note: '水井效果' }, { op: 'gain', what: 'coins', n: 1 }] }]
  };
  E.apply(g, { type: 'choose', optionId: 0 });
  ok(g.pending && g.pending.kind === 'gainAny', '水井 anyBase 先挂起「选资源」，没有被后续 +钱 覆盖');
  ok(p.seals === seals0 + 1, '水井效果先给 1 家纹');
  ok(p.res.food === food0 && p.res.iron === iron0 && p.coins === coins0, '选资源前不提前发放食物/铁/钱');
  ok((g.pending.rest || []).some((e) => e.op === 'gain' && e.what === 'food'), '待选资源后仍保留水井另一图标（食物）');
  ok((g.pending.rest || []).some((e) => e.op === 'gain' && e.what === 'coins' && e.n === 1), '待选资源后仍保留外层 +1 钱');

  E.apply(g, { type: 'choose', optionId: 'iron' });
  ok(p.res.iron === iron0 + 1, '选择铁 → 获得 1 铁');
  ok(p.res.food === food0 + 1, '水井第二个图标 +1 食物继续结算');
  ok(p.coins === coins0 + 1, '外层 +1 钱继续结算');
  ok(!g.pending, '全部结算完毕，没有残留弹窗');
}

/* ── 5d. 放骰到水井：基础珍珠/铁也要实际发放 ─────────── */
section('放骰水井 · 基础板块收益');
{
  const g = E.newGame({ playerCount: 2, seed: 20 });
  finishDraft(g);
  const p = g.players[0];
  const pearl0 = p.res.pearl, iron0 = p.res.iron, seals0 = p.seals;
  g.well.icons = [];                                  // 只测水井基础收益，排除随机图标
  g.inHand = { die: { id: 'well1', color: 'coral', value: 1, owner: p.id }, bridge: 'coral', side: 'right', lantern: false };
  E.apply(g, { type: 'placeDie', slot: 'well' });
  ok(p.res.pearl === pearl0 + 1 && p.res.iron === iron0 + 1, `水井给珍珠/铁各 1（珠 +${p.res.pearl - pearl0}，铁 +${p.res.iron - iron0}）`);
  ok(p.seals === seals0 + 1, '水井给 1 家纹');
  ok(!g.pending, '无图标时水井结算完不留下弹窗');
}

/* ── 5. undo ──────────────────────────────────────────── */
section('撤销');
{
  const g = E.newGame({ playerCount: 2, seed: 17 });
  finishDraft(g);
  const before = JSON.stringify(g.bridges);
  E.apply(g, { type: 'takeDie', bridge: 'coral', side: 'left' });
  ok(!!g.inHand, '取骰后在手');
  E.apply(g, { type: 'undo' });
  ok(!g.inHand && JSON.stringify(g.bridges) === before, 'undo 恢复取骰前');

  /* 选择界面（pending）里也要能撤销 —— 2026-10 用户反馈「选择界面撤销不了」 */
  const g2 = E.newGame({ playerCount: 2, seed: 17 });
  finishDraft(g2);
  const p2 = g2.players[g2.turnOrder[g2.turnIdx]];
  const pid2 = p2.id;
  const seals0 = p2.seals, coins0 = p2.coins;
  g2.inHand = { die: { id: 'zz', color: 'coral', value: 6, owner: p2.id }, bridge: 'coral', side: 'right', lantern: false };
  E.apply(g2, { type: 'placeDie', slot: 'wall:0' });          // 墙外 → 一定弹出二选一
  ok(!!g2.pending, '墙外放骰后进入选择界面');
  const cmds = E.legalCommands(g2);
  ok(cmds.some((c) => c.type === 'undo'), '选择界面里 undo 仍是合法命令');
  E.apply(g2, { type: 'undo' });
  /* undo 会整份换掉 g（连 players 数组都是新的），所以必须重新按 id 取玩家对象 */
  const p2b = g2.players[pid2];
  ok(!g2.pending && !!g2.inHand && p2b.seals === seals0 && p2b.coins === coins0, 'undo 退回放骰前（pending 被清掉、骰子回到手里）');

  /* 撤销至回合开始：只退本回合，回到回合起点后不能再退 */
  const g3 = E.newGame({ playerCount: 2, seed: 31 });
  finishDraft(g3);
  const beforeTurn = JSON.stringify({
    round: g3.round, turnIdx: g3.turnIdx, phase: g3.phase, inHand: g3.inHand,
    bridges: g3.bridges, players: g3.players
  });
  ok(!E.canUndoTurn(g3), '回合刚开始时没有可撤回到的回合起点');
  const take3 = E.legalCommands(g3).find((c) => c.type === 'takeDie');
  ok(!!take3, '回合开始能取骰');
  E.apply(g3, take3);
  ok(E.canUndoTurn(g3), '本回合行动后可以撤销至回合开始');
  const place3 = E.legalCommands(g3).find((c) => c.type === 'placeDie');
  if (place3) {
    E.apply(g3, place3);
    ok(E.canUndoTurn(g3), '放骰后仍可以撤销至回合开始');
  }
  E.apply(g3, { type: 'undoTurn' });
  const afterTurn = JSON.stringify({
    round: g3.round, turnIdx: g3.turnIdx, phase: g3.phase, inHand: g3.inHand,
    bridges: g3.bridges, players: g3.players
  });
  ok(afterTurn === beforeTurn, '撤销至回合开始恢复取骰/放骰前的完整局面');
  ok(!E.canUndoTurn(g3), '回到回合起点后该按钮不可用');
}

/* ── 5b. 大名层：天守阁卡开局固定，不抽换、不拿走 ─────────── */
section('大名层固定卡');
{
  const g = E.newGame({ playerCount: 2, seed: 37 });
  finishDraft(g);
  const keep0 = g.castle.rooms.find((r) => r.def.id === 'r6');
  const cardId = keep0.card.id;
  const picksN = (keep0.card.picks || []).length;
  const p0 = g.players[g.turnOrder[g.turnIdx]];
  p0.clan.floor2 = Math.max(1, p0.clan.floor2);
  p0.res.pearl = Math.max(p0.res.pearl, 20);
  const up = { from: 'floor2', to: 'floor3', levels: 1, pearl: 0 };
  g.pending = { kind: 'retainer', playerId: p0.id, used: [], flags: {}, rest: [], ctx: null,
    options: [{ id: '23', label: '晋升至大名层', up }] };
  E.apply(g, { type: 'choose', optionId: 0 });
  ok(keep0.card && keep0.card.id === cardId, '第一次到大名层不换天守阁卡');
  ok(g.pending && g.pending.options && g.pending.options.length === picksN, '大名层弹出固定卡的 3 个效果');
  const firstOpt = g.pending.options[0];
  E.apply(g, { type: 'choose', optionId: firstOpt.id });
  ok(keep0.card.id === cardId, '选效果后卡仍固定');
  ok(keep0.card.used.includes(String(firstOpt.id)), '已选效果被记录');

  const p1 = g.players[1];
  p1.clan.floor2 = Math.max(1, p1.clan.floor2);
  p1.res.pearl = Math.max(p1.res.pearl, 20);
  g.pending = { kind: 'retainer', playerId: p1.id, used: [], flags: {}, rest: [], ctx: null,
    options: [{ id: '23', label: '晋升至大名层', up }] };
  E.apply(g, { type: 'choose', optionId: 0 });
  ok(keep0.card.id === cardId, '第二位玩家到大名层仍不换卡');
  ok(g.pending && g.pending.options.every((o) => o.id !== String(firstOpt.id)), '已用效果不会再次出现');
}

/* ── 6. AI 三档 ─────────────────────────────────────── */
section('AI 三档');
{
  require('../js/ai.js');
  const AI = window.WCAI;
  const mkg = (diff) => {
    const g = E.newGame({ playerCount: 2, seed: 21 });
    g.config.difficulty = diff;
    finishDraft(g);
    return g;
  };
  const legal = E.legalCommands(mkg('hard')).filter((c) => c.type !== 'undo');
  const easy = AI.chooseMove(mkg('easy'), null);
  const hard1 = AI.chooseMove(mkg('hard'), null);
  const hard2 = AI.chooseMove(mkg('hard'), null);
  ok(!!easy && legal.some((c) => c.type === easy.type), 'easy 返回合法走法');
  ok(!!hard1 && JSON.stringify(hard1) === JSON.stringify(hard2), 'hard 确定性（同种子同走法，无随机噪声）');
  ok(!!hard1 && legal.some((c) => c.type === hard1.type), 'hard 返回合法走法');
  ok(AI.PRESET.normal.targetScore === 80 && AI.PRESET.hard.targetScore === 120, '扩展 AI 目标分：普通80 / 困难120');
}

/* ── 7. smoke：随机合法走子 ───────────────────────────── */
section('smoke 随机对局');
function smoke(games, playerCount) {
  let steps = 0;
  for (let i = 0; i < games; i++) {
    const g = E.newGame({ playerCount: playerCount || 2, seed: 1000 + i });
    let guard = 0;
    while (g.phase !== 'gameEnd' && guard++ < 4000) {
      const cmds = E.legalCommands(g).filter((c) => c.type !== 'undo');
      if (!cmds.length) { console.error(`  ✗ 局 ${i} 死锁 phase=${g.phase} pending=${g.pending && g.pending.kind}`); fail++; return; }
      const cmd = cmds[Math.floor(Math.random() * cmds.length)];
      E.apply(g, cmd);
      steps++;
      const errs = E.assertInvariants(g);
      if (errs.length) { console.error(`  ✗ 局 ${i} 不变量:`, errs.slice(0, 3)); fail++; return; }
    }
    if (g.phase !== 'gameEnd') { console.error(`  ✗ 局 ${i} 未在步数内结束`); fail++; return; }
    if (!g.scores || g.scores.some((s) => s.breakdown.total < 0)) { console.error(`  ✗ 局 ${i} 计分异常`); fail++; return; }
  }
  pass++;
  console.log(`  ✓ 基础 ${games} 局 × ${playerCount || 2} 人完成（${steps} 步）`);
}
smoke(60, 2);
smoke(20, 3);
smoke(20, 4);

/* ── 嵌套行动链后必须进入「结束回合」状态（回归） ── */
{
  let dup = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const g = E.newGame({ playerCount: 3, seed });
    let acted = false, guard = 0;
    while (g.phase !== 'gameEnd' && guard++ < 1500) {
      const cs = E.legalCommands(g).filter((c) => c.type !== 'undo');
      if (!cs.length) break;
      const c = cs[0];
      if (c.type === 'endTurn') acted = false;
      if (c.type === 'placeDie') { if (acted) dup++; acted = true; }
      E.apply(g, c);
    }
  }
  ok(dup === 0, `回合内只能放骰一次（重复 ${dup}）`);
}
/* ── 园丁·派遣只卡食物，钱不够仍然能过去 ─────────────────
   用户 2026-11-19：庭院派遣只要付食物就能过去；到达后「付钱 + 后续行动」
   再看钱够不够。钱够可以选执行/不执行，不够就只放园丁、跳过后续效果。 */
section('园丁·派遣只卡食物');
{
  const mkg = (coins) => {
    const g = E.newGame({ playerCount: 2, seed: 7 });
    finishDraft(g);
    const p = E.currentPlayer(g);
    /* 注意：引擎里 coins/seals 是顶层字段，iron/food/pearl 在 p.res 下 */
    p.coins = coins; p.res.food = 30; p.res.iron = 30; p.res.pearl = 30; p.seals = 30;
    p.clan.gate = 3; p.pools.clan = 5; p.pools.samurai = 3; p.pools.gardener = 3;
    /* 个人面板三色都给园丁行动，确保放 coral 骰必触发园丁弹窗 */
    p.domain.actionCard = { name: '测试行动卡', isStartAction: false, fx3: [
      [{ op: 'action', kind: 'gardener' }],
      [{ op: 'action', kind: 'gardener' }],
      [{ op: 'action', kind: 'gardener' }]
    ] };
    /* 用 6 点骰放 coral 领地队列：差值 0（base=6），放置本身不付钱，
       从而把「园丁卡自身钱门槛」与「放骰差值付钱」正交隔离（后者会直接剔除放置点）。 */
    g.inHand = { die: { value: 6, color: 'coral' }, lantern: false };
    const place = E.legalCommands(g).find((c) => c.type === 'placeDie' && c.slot === 'domain:coral');
    E.apply(g, place);
    return g;
  };
  const noCoins = mkg(0);
  ok(noCoins.pending && noCoins.pending.kind === 'gardener', '放骰触发园丁弹窗');
  const idsNo = noCoins.pending.options.map((o) => o.id);
  const coinIds = noCoins.courtyard.slots
    .filter((s) => s.card && (s.card.reward || []).some((e) => e.op === 'gain' && e.what === 'coins' && e.n < 0))
    .map((s) => s.card.id);
  ok(coinIds.length > 0 && coinIds.every((id) => idsNo.includes(id)),
    `钱=0 时，需付钱的庭院卡(${coinIds.join('/')})仍在派遣列表里（只看食物）`);
  ok(idsNo.includes('g1'), '钱=0 时，纯食物成本的庭院卡(g1)仍可选');

  /* 钱=0 派到 g8：园丁落地，付钱/后续园丁行动整段跳过 */
  const p0 = noCoins.players[E.currentPlayer(noCoins).id];
  const gd0 = p0.gardeners.length;
  const idx8 = noCoins.pending.options.findIndex((o) => o.id === 'g8');
  E.apply(noCoins, { type: 'choose', optionId: idx8 });
  ok(p0.gardeners.length === gd0 + 1, '钱=0 仍能把园丁派到 g8');
  ok(p0.coins === 0 && !noCoins.pending, '钱不够：只保留园丁，不扣钱、不执行后续效果');

  const withCoins = mkg(10);
  const idsYes = withCoins.pending.options.map((o) => o.id);
  ok(idsYes.includes('g8'), '钱=10 时，需付 3 钱的庭院卡(g8)仍可选');
  const p1 = withCoins.players[E.currentPlayer(withCoins).id];
  const gd1 = p1.gardeners.length;
  const idx8b = withCoins.pending.options.findIndex((o) => o.id === 'g8');
  E.apply(withCoins, { type: 'choose', optionId: idx8b });
  ok(withCoins.pending && withCoins.pending.kind === 'choose', '钱够：派完后弹出「执行 / 不执行」选择');
  E.apply(withCoins, { type: 'choose', optionId: 1 });   // 不执行，只保留园丁
  ok(p1.gardeners.length === gd1 + 1 && p1.coins === 10, '选择不执行：园丁保留、钱不扣');

  /* 钱够选「执行」：付钱并执行后续奖励 */
  const g = E.newGame({ playerCount: 2, seed: 8 });
  finishDraft(g);
  const pp = g.players[0];
  const slot = g.courtyard.slots[0];
  slot.card = { id: 'testpay', name: '测试庭院', food: 2, end: 4, reward: [{ op: 'gain', what: 'coins', n: -3 }, { op: 'gain', what: 'seals', n: 2 }] };
  pp.res.food = 10; pp.coins = 3; pp.pools.gardener = 1;
  const sealsBefore = pp.seals;
  g.pending = { kind: 'gardener', playerId: pp.id, options: [{ id: 'testpay', label: '测试', card: slot.card, slot }] };
  E.apply(g, { type: 'choose', optionId: 0 });
  ok(g.pending && g.pending.kind === 'choose', '钱够时派完园丁进入「执行/不执行」选择');
  E.apply(g, { type: 'choose', optionId: 0 });          // 执行
  ok(pp.coins === 0, '选择执行：支付 3 钱');
  ok(pp.seals === sealsBefore + 2, '选择执行：后续 +2 家纹也结算');
}

/* ── 嵌套链中途兑换·保留 ctx/rest（回归：refreshPending 曾丢链） ── */
section('嵌套链中途兑换·保留 ctx');
{
  const mkg = () => {
    const g = E.newGame({ playerCount: 2, seed: 7 });
    finishDraft(g);
    const p = E.currentPlayer(g);
    p.seals = 30; p.coins = 30; p.food = 30; p.res.iron = 30; p.res.pearl = 30;
    p.clan.gate = 3; p.pools.samurai = 3; p.pools.gardener = 3;
    return { g, p };
  };
  /* seal2res：把弹窗变成 gainAny 时，应把原 pending 的 ctx 带进 gainAny；
     选资源恢复原弹窗后，ctx/rest 仍不丢 */
  {
    const { g, p } = mkg();
    g.pending = { kind: 'samurai', playerId: p.id, ctx: { after: 'place', playerId: p.id }, rest: [{ op: 'action', kind: 'retainer' }] };
    E.apply(g, { type: 'exchange', id: 'seal2res' });
    ok(g.pending && g.pending.kind === 'gainAny', 'seal2res 把弹窗变成 gainAny');
    ok(JSON.stringify(g.pending.ctx) === JSON.stringify({ after: 'place', playerId: p.id }), 'gainAny 携带了原 pending 的 ctx');
    ok(g.pending.resume && g.pending.resume.kind === 'samurai', 'gainAny 记住了原 samurai pending(resume)');
    const pick = E.legalCommands(g).find((c) => c.type === 'choose');
    E.apply(g, pick);
    ok(g.pending && g.pending.kind === 'samurai', '选资源后恢复 samurai 弹窗');
    ok(JSON.stringify(g.pending.ctx) === JSON.stringify({ after: 'place', playerId: p.id }), '恢复后 samurai 的 ctx 未丢');
    ok(JSON.stringify(g.pending.rest) === JSON.stringify([{ op: 'action', kind: 'retainer' }]), '恢复后 samurai 的 rest 未丢');
  }
  /* seal2coin：refreshPending 重算弹窗时也应保留 ctx/rest */
  {
    const { g, p } = mkg();
    g.pending = { kind: 'gardener', playerId: p.id, ctx: { after: 'place', playerId: p.id }, rest: [{ op: 'action', kind: 'samurai' }] };
    E.apply(g, { type: 'exchange', id: 'seal2coin' });
    ok(g.pending && g.pending.kind === 'gardener', 'seal2coin 后仍是 gardener 弹窗');
    ok(JSON.stringify(g.pending.ctx) === JSON.stringify({ after: 'place', playerId: p.id }), 'seal2coin 重算后 gardener 的 ctx 未丢');
    ok(JSON.stringify(g.pending.rest) === JSON.stringify([{ op: 'action', kind: 'samurai' }]), 'seal2coin 重算后 gardener 的 rest 未丢');
  }
}

/* ── 茶道扩展 · 基础接入（版图/新个人板/绿桥/绿骰）── */
section('茶道扩展 · 基础接入');
{
  for (const n of [2, 3, 4]) {
    const g = E.newGame({ playerCount: n, expansion: 'matcha', seed: 200 + n });
    ok(g.config.expansion === 'matcha', `${n} 人：config.expansion=matcha`);
    ok(!!g.bridges.green, `${n} 人：存在绿桥`);
    ok(g.bridges.green.dice.length === n + 1, `${n} 人：绿桥骰数=${n + 1}（实得 ${g.bridges.green.dice.length}）`);
    for (const p of g.players) {
      ok(p.res.chasen === 0, `${n} 人：初始茶筅=0`);
      ok(!!p.domain && !!p.domain.queues && !!p.domain.queues.green, `${n} 人：个人领地含 green 队列`);
    }
  }

  const g = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 203 });
  finishDraft(g);
  const p = E.currentPlayer(g);
  const chasen0 = p.res.chasen;
  /* 固定取一颗 3 点绿骰，验证规则书里「3 点 + 付 3 钱」特殊奖励。 */
  g.bridges.green.dice[0].value = 3;
  p.coins = Math.max(p.coins, 10);
  E.apply(g, { type: 'takeDie', bridge: 'green', side: 'left' });
  for (let i = 0; i < 20 && g.pending; i++) {
    const c = E.legalCommands(g).find((x) => x.type !== 'undo');
    if (!c) break; E.apply(g, c);
  }
  const places = E.legalCommands(g).filter((c) => c.type === 'placeDie');
  ok(places.length > 0, '绿骰取走后存在合法落点');
  ok(!places.some((c) => c.slot && c.slot.startsWith('room:')), '绿骰不能进城堡房间');
  const green = places.find((c) => c.slot === 'domain:green');
  ok(!!green, '绿骰可放在个人领地绿线');
  E.apply(g, green);
  for (let i = 0; i < 20 && g.pending; i++) {
    const c = E.legalCommands(g).find((x) => x.type === 'choose');
    if (!c) break; E.apply(g, c);
  }
  ok(p.res.chasen >= chasen0 + 3, `绿线 3 点特殊：至少 +3 茶筅（实得 ${p.res.chasen - chasen0}）`);

  /* 茶道 2 家纹兑换：按钮进入 gainAny 时必须把茶筅纳入可选项 */
  {
    const gx = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 205 });
    finishDraft(gx);
    const px = E.currentPlayer(gx);
    px.seals = 2;
    E.apply(gx, { type: 'exchange', id: 'seal2res' });
    ok(gx.pending && gx.pending.kind === 'gainAny', '茶道 2 纹兑换进入选资源');
    ok(gx.pending && gx.pending.pool.includes('chasen'), '茶道 2 纹兑换选项包含茶筅');
  }

  /* 绿线预览必须按骰值取格，不能固定第 1 格 */
  {
    const gp = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 206 });
    finishDraft(gp);
    const pp = E.currentPlayer(gp);
    const gd = gp.bridges.green.dice[0];
    gd.value = 5;
    gp.inHand = { die: gd, bridge: 'green', side: 'left', lantern: false };
    const gc = E.legalCommands(gp).find((c) => c.type === 'placeDie' && c.slot === 'domain:green');
    ok(!!gc, '绿线 5 点存在个人领地落点');
    ok(gc && gc.label.includes('+3茶筅') && gc.label.includes('+2钱') && gc.label.includes('任选'), `绿线 5 点预览按 Excel 累计第 1–5 格（${gc ? gc.label : '无'}）`);
  }

  /* 扩展二楼卡 ob13–ob15：下段必须落在 fx3[2]（r5 的 7 号格），深色 choose 真的要弹出来。
     2026-12-05 修：ob13–15 原来把下段写在 fx3[1]，而引擎只执行 fx3[0]/fx3[2]，
     表现为「卡面有深色效果、放骰后什么都不发生」。 */
  {
    const go = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 208 });
    finishDraft(go);
    const po = E.currentPlayer(go);
    const ob15 = D.ART_CARDS_B.find((c) => c.id === 'ob15');
    go.outskirts.slots[4].card = JSON.parse(JSON.stringify(ob15));
    go.markers.cells[2] = 'red';
    go.markers.cells[7] = 'black';
    go.inHand = { die: { id: 'test-ob15', color: 'black', value: 5 }, bridge: 'black', side: 'left', lantern: false };
    const cmd = E.legalCommands(go).find((c) => c.type === 'placeDie' && c.slot === 'room:r5');
    ok(!!cmd, 'ob15：黑骰可放二楼右房间');
    ok(cmd && /园丁|艺妓/.test(cmd.label), `ob15 落点预览显示深色 choose（${cmd ? cmd.label : '无'}）`);
    E.apply(go, cmd);
    ok(go.pending && go.pending.kind === 'choose' && go.pending.options.length === 2,
      'ob15 深色段：弹出「艺妓行动 / 园丁行动」二选一');
    const opts = (go.pending && go.pending.options || []).map((o) => o.label).join('|');
    ok(/艺妓行动/.test(opts) && /园丁行动/.test(opts), `ob15 二选一文案正确（${opts}）`);
  }

  /* 仪式板 cy-03「两张不同房间卡浅色」：浅色只列主板图地头层/使节层的城郊卡，
     不列天守阁大名卡；两次必须来自不同卡。 */
  {
    const gc = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 207 });
    finishDraft(gc);
    const p = E.currentPlayer(gc);
    const roomCardA = {
      id: 'test-room-a', name: '测试地头层卡A', layer: 'a', dark: [true, false, false],
      fx3: [[{ op: 'gain', what: 'iron', n: 1 }], [{ op: 'gain', what: 'food', n: 2 }], [{ op: 'gain', what: 'seals', n: 1 }]]
    };
    const roomCardB = {
      id: 'test-room-b', name: '测试地头层卡B', layer: 'a', dark: [false, false, false],
      fx3: [[{ op: 'gain', what: 'coins', n: 1 }], [], []]
    };
    gc.outskirts.slots.forEach((s) => { s.card = null; });
    gc.outskirts.slots[0].card = roomCardA;
    gc.outskirts.slots[1].card = roomCardB;
    gc.pending = {
      kind: 'choose', playerId: p.id, title: '测试浅色',
      options: [{ id: 0, label: '测试', effects: [{ op: 'castle', shade: 'light', n: 2, distinctCards: true }] }], rest: []
    };
    E.apply(gc, { type: 'choose', optionId: 0 });
    const opts = (gc.pending && gc.pending.options) || [];
    ok(gc.pending && gc.pending.kind === 'castle', '浅色效果进入房间卡选择');
    ok(opts.length === 3 && opts.filter((o) => o.cardId === 'test-room-a').length === 2, `浅色先列出两张卡的浅色效果（实际 ${opts.length}）`);
    ok(opts.every((o) => !/睡莲/.test(o.label)), '浅色没有把天守阁大名卡的睡莲效果列进来');
    ok(gc.pending && gc.pending.n === 2 && gc.pending.title.includes('还需 2 次'), '两次浅色先进入第 1 次选择');
    E.apply(gc, { type: 'choose', optionId: 0 });
    const second = (gc.pending && gc.pending.options) || [];
    ok(gc.pending && gc.pending.kind === 'castle' && gc.pending.n === 1, '第 1 次浅色后保留第 2 次选择');
    ok(second.length > 0 && second.every((o) => o.cardId !== 'test-room-a'), '第 2 次浅色排除已用过的卡，只能选另一张卡');
    ok(second.some((o) => o.cardId === 'test-room-b'), '第 2 次浅色能看到另一张房间卡');
    E.apply(gc, { type: 'choose', optionId: 0 });
    ok(!gc.pending, '两张不同房间卡浅色执行完毕');
  }

  /* 仪式板 cy-01「两张黄帘」：书法、花道各执行一次，不能同一副牌选两次。 */
  {
    const yc = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 208 });
    finishDraft(yc);
    const yp = E.currentPlayer(yc);
    const cal = { id: 'test-cal', name: '书法测试', deck: 'calligraphy', yellow: [{ op: 'gain', what: 'coins', n: 2 }], blue: [] };
    const flo = { id: 'test-flo', name: '花道测试', deck: 'flower', yellow: [{ op: 'gain', what: 'food', n: 2 }], blue: [] };
    yc.matcha.decks.calligraphy = [cal];
    yc.matcha.decks.flower = [flo];
    yc.pending = { kind: 'choose', playerId: yp.id, options: [{ id: 0, effects: [{ op: 'outskirtCurtain', curtain: 'yellow', n: 2, distinctDecks: true }] }] };
    E.apply(yc, { type: 'choose', optionId: 0 });
    const first = (yc.pending && yc.pending.options) || [];
    ok(yc.pending && yc.pending.kind === 'cardPick' && first.length === 2, '两张黄帘：先列书法/花道两张顶牌');
    const calOpt = first.find((o) => o.deck === 'calligraphy');
    ok(!!calOpt, '两张黄帘：能看到书法顶牌');
    if (calOpt) E.apply(yc, { type: 'choose', optionId: calOpt.id });
    const second = (yc.pending && yc.pending.options) || [];
    ok(yc.pending && yc.pending.kind === 'cardPick' && second.length === 1 && second[0].deck === 'flower', '两张黄帘：第 2 次只能选另一副牌');
    if (second[0]) E.apply(yc, { type: 'choose', optionId: second[0].id });
    ok(!yc.pending && yp.coins >= 2 && yp.res.food >= 2, '两张黄帘：两张顶牌各结算一次');
  }

  /* 仪式板 cy-08「两张武士黄面」：两张必须来自不同训练板块。 */
  {
    const tc = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 209 });
    finishDraft(tc);
    const tp = E.currentPlayer(tc);
    const tileY1 = { id: 'test-y1', side: 'yellow', yellow: [{ op: 'gain', what: 'food', n: 1 }], blue: [] };
    const tileY2 = { id: 'test-y2', side: 'yellow', yellow: [{ op: 'gain', what: 'coins', n: 2 }], blue: [] };
    tc.training.areas = [
      { def: { id: 'test-c13' }, tiles: [{ tile: tileY1, side: 'yellow' }] },
      { def: { id: 'test-c15' }, tiles: [{ tile: tileY2, side: 'yellow' }] }
    ];
    tc.pending = { kind: 'choose', playerId: tp.id, options: [{ id: 0, effects: [{ op: 'trainingYellow', n: 2, distinct: true }] }] };
    E.apply(tc, { type: 'choose', optionId: 0 });
    const first = (tc.pending && tc.pending.options) || [];
    ok(tc.pending && tc.pending.kind === 'trainYellow' && first.length === 2, '两张武士黄面：先列两张黄面');
    if (first[0]) E.apply(tc, { type: 'choose', optionId: 0 });
    const second = (tc.pending && tc.pending.options) || [];
    ok(tc.pending && tc.pending.kind === 'trainYellow' && second.length === 1 && second[0].id !== first[0].id, '两张武士黄面：第 2 次排除已选板块');
    if (second[0]) E.apply(tc, { type: 'choose', optionId: 0 });
    ok(!tc.pending && tp.res.food >= 1 && tp.coins >= 2, '两张武士黄面：两张板块各结算一次');
  }

  /* 仪式板 cy-02「两个睡莲板块奖励」：从池中 3 张奖励面朝上的睡莲板里选 2 张，
     不能按固定顺序拿前两张。 */
  {
    const lc = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 211 });
    finishDraft(lc);
    const lilyP = E.currentPlayer(lc);
    lc.matcha.lily = [
      { id: 'test-lily-a', name: '测试睡莲A', fx: [{ op: 'gain', what: 'coins', n: 2 }] },
      { id: 'test-lily-b', name: '测试睡莲B', fx: [{ op: 'gain', what: 'food', n: 3 }] },
      { id: 'test-lily-c', name: '测试睡莲C', fx: [{ op: 'gain', what: 'seals', n: 1 }] }
    ];
    const before = { coins: lilyP.coins, food: lilyP.res.food, seals: lilyP.res.seals };
    lc.pending = { kind: 'choose', playerId: lilyP.id, options: [{ id: 0, effects: [{ op: 'lily', n: 2 }] }] };
    E.apply(lc, { type: 'choose', optionId: 0 });
    const first = (lc.pending && lc.pending.options) || [];
    ok(lc.pending && lc.pending.kind === 'lilyPick' && first.length === 3, 'cy-02：先列出 3 张睡莲板块');
    ok(/还需 2 个/.test((lc.pending && lc.pending.title) || ''), 'cy-02：提示还需选择 2 个');
    if (first[1]) E.apply(lc, { type: 'choose', optionId: 1 });
    const second = (lc.pending && lc.pending.options) || [];
    ok(lc.pending && lc.pending.n === 1 && second.length === 2 && second.every((o) => o.tileId !== 'test-lily-b'), 'cy-02：第 2 次排除已选睡莲板块');
    if (second[0]) E.apply(lc, { type: 'choose', optionId: 0 });
    ok(!lc.pending, 'cy-02：两个睡莲板块奖励结算完毕');
    ok(lilyP.coins === before.coins + 2, 'cy-02：选中的两钱板块生效');
    ok(lilyP.res.food === before.food + 3, 'cy-02：选中的三食物板块生效');
    ok(lilyP.res.seals === before.seals, 'cy-02：未选中的家纹板块不生效');
  }

  /* 仪式板 cb-06「茶道免费移动1步」：只从茶道上的艺妓出发，入口艺妓不能用。 */
  {
    const bc = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 210 });
    finishDraft(bc);
    const bp = E.currentPlayer(bc);
    bp.geishas.forEach((x) => { x.loc = 'domain'; x.step = 0; x.room = null; });
    bp.geishas[0].loc = 'entrance';
    bp.geishas[1].loc = 'path'; bp.geishas[1].step = 2;
    bc.pending = { kind: 'choose', playerId: bp.id, options: [{ id: 0, effects: [{ op: 'geishaStepFree', n: 1, pathOnly: true }] }] };
    E.apply(bc, { type: 'choose', optionId: 0 });
    const opts = (bc.pending && bc.pending.options) || [];
    ok(bc.pending && bc.pending.kind === 'geishaPick', 'cb-06：进入艺妓移动选择');
    ok(opts.length > 0 && opts.every((o) => o.gei === 1), 'cb-06：只允许茶道上的艺妓移动，入口艺妓被排除');
  }


  /* 完整茶道 setup：扩展状态、仪式板、睡莲、牌堆、艺妓、个人仪式板 */
  ok(D.START_ACTION_CARDS.length === 8, 'starting-action总表：4 种各 2 张 = 8 张');
  ok(D.START_ACTION_CARDS.filter((c) => !c.matchaOnly).length === 6, '基础局过滤后起始行动卡 = 6 张');
  const sg = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 204 });
  ok(!!sg.matcha && sg.matcha.teaHouse.rooms.length === 3, '完整茶道：茶屋 3 间');
  ok(!!sg.matcha.pondCeremony && sg.matcha.lily.length === 3, '完整茶道：池畔仪式板 + 3 睡莲');
  ok(sg.matcha.decks.calligraphy.length === 6 && sg.matcha.decks.flower.length === 6, '2 人茶道：书法/花道各 6 张（移除 ♦ 牌）');
  ok(sg.matcha.decks.calligraphy.every((c) => !c.diamond) && sg.matcha.decks.flower.every((c) => !c.diamond), '2 人茶道：两副牌都不含 ♦ 标记牌');
  const sg3 = E.newGame({ playerCount: 3, expansion: 'matcha', seed: 204 });
  ok(sg3.matcha.decks.calligraphy.length === 8 && sg3.matcha.decks.flower.length === 8, '3 人茶道：书法/花道各 8 张全部保留');
  ok(sg3.matcha.decks.calligraphy.some((c) => c.diamond) && sg3.matcha.decks.flower.some((c) => c.diamond), '3 人茶道：♦ 牌保留');
  const sg4 = E.newGame({ playerCount: 4, expansion: 'matcha', seed: 204 });
  ok(sg4.matcha.decks.calligraphy.length === 8 && sg4.matcha.decks.flower.length === 8, '4 人茶道：书法/花道各 8 张全部保留');
  ok(sg.matcha.teaFields.length === 2 && sg.matcha.outskirts.length === 2, '完整茶道：茶园 2 格 / 城郊 2 格');
  ok(sg.matcha.teaFields[0].base === 3 && sg.matcha.teaFields[1].base === 5, '完整茶道：茶园自左向右 3 点 / 5 点');
  ok(sg.matcha.outskirts.every((s) => s.base === 5), '完整茶道：茶屋两个工位都是 5 点');
  ok(sg.matcha.outskirts[0].row === 'upper' && sg.matcha.outskirts[1].row === 'lower', '完整茶道：茶屋上排/下排');
  for (const p of sg.players) {
    ok(p.geishas.length === 5 && p.geishas.every((x) => x.loc === 'domain'), '完整茶道：每人 5 名艺妓在领地');
  }
  ok(sg.pending && sg.pending.pairs.every((pair) => !!pair.cer), '完整茶道：每组起始卡下面都配 1 张蓝面仪式板');
  ok(sg.pending && sg.pending.pairs.length === 3 && new Set(sg.pending.pairs.map((pair) => pair.act.id)).size === 3 && new Set(sg.pending.pairs.map((pair) => pair.res.id)).size === 3, '完整茶道：起始行动/资源牌堆不放回抽取，3 组互不重复');
  ok(sg.pending && new Set(sg.pending.pairs.map((pair) => pair.cer.id)).size === 3, '完整茶道：3 组的仪式板也互不重复');

  /* 扩展大名卡：茶道局把 rc11-rc13 并入基础房间牌堆一起随机抽，
     天守阁可能是基础房间卡，也可能是扩展大名卡；13 张牌一局不重复。 */
  const daimyoIds = new Set();
  let baseR6 = 0, extR6 = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const dg = E.newGame({ playerCount: 2, expansion: 'matcha', seed });
    const dc = dg.castle.rooms.find((r) => r.def.id === 'r6').card;
    daimyoIds.add(dc && dc.id);
    const poolIds = [dc.id].concat(dg.castle.deck.map((c) => c.id));
    ok(poolIds.length === 13 && new Set(poolIds).size === 13, `茶道大名卡：seed ${seed} 房间牌堆 13 张不重复`);
    ok(['rc11', 'rc12', 'rc13'].every((id) => poolIds.includes(id)), `茶道大名卡：seed ${seed} 三张扩展大名卡都在混合牌堆中`);
    ok(dc && (dc.picks || []).length === 3, `茶道大名卡：${dc && dc.id} 有三个可选效果`);
    if (dc && ['rc11', 'rc12', 'rc13'].includes(dc.id)) extR6++; else baseR6++;
  }
  ok(baseR6 > 0 && extR6 > 0, `茶道大名卡：天守阁既有基础卡也有扩展大名卡（基础 ${baseR6} / 扩展 ${extR6}）`);
  ok(daimyoIds.size > 1, '茶道大名卡：不同 seed 天守阁结果不同');

  /* 蓝帘免家纹：W02 / CB-01 这类“免支付”的蓝帘不能仍扣 1 家纹。 */
  const fb = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 221 });
  finishDraft(fb);
  const fp = E.currentPlayer(fb);
  fp.seals = 3;
  fb.matcha.decks.calligraphy = [D.MATCHA.cardDefs.find((c) => c.id === 'cal-01')];
  fb.matcha.decks.flower = [D.MATCHA.cardDefs.find((c) => c.id === 'flo-01')];
  fb.pending = { kind: 'choose', playerId: fp.id, options: [{ id: 0, effects: [{ op: 'outskirtCurtain', curtain: 'blue', n: 1, free: true }] }] };
  E.apply(fb, { type: 'choose', optionId: 0 });
  ok(fb.pending && fb.pending.kind === 'cardPick', '蓝帘免家纹：打开书法/花道顶牌选择');
  const fbOpts = fb.pending && fb.pending.options || [];
  ok(fbOpts.length > 0 && fbOpts.every((o) => /免家纹/.test(o.label)), '蓝帘免家纹：选项文案标明免家纹');
  if (fbOpts.length) {
    E.apply(fb, { type: 'choose', optionId: 0 });
    ok(fp.seals === 3, `蓝帘免家纹：不扣家纹（剩余 ${fp.seals}）`);
  }

  /* 两次园丁奖励：cy-06 从庭院场上 layer a（园丁卡左）实际摆放的卡中任选，
     不再固定读取 g13-g15；第一次挂起“任选资源”时第二次不能丢。
     把场上三张左侧卡固定为 g13/g14/g15，验证两次选择和结算链。 */
  const gg = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 222 });
  finishDraft(gg);
  const gp = E.currentPlayer(gg);
  const fieldA = gg.courtyard.slots.filter((s) => s.layer === 'a');
  const defA = (id) => D.COURTYARD_CARDS.find((c) => c.id === id);
  fieldA[0].card = defA('g13');
  fieldA[1].card = defA('g14');
  if (fieldA[2]) fieldA[2].card = defA('g15');
  gg.matcha.lily = [
    { id: 'test-garden-lily-1', name: '测试睡莲1', fx: [{ op: 'gain', what: 'coins', n: 1 }] },
    { id: 'test-garden-lily-2', name: '测试睡莲2', fx: [{ op: 'gain', what: 'coins', n: 1 }] },
    { id: 'test-garden-lily-3', name: '测试睡莲3', fx: [{ op: 'gain', what: 'coins', n: 1 }] }
  ];
  gg.pending = { kind: 'choose', playerId: gp.id, options: [{ id: 0, effects: [{ op: 'gardenGain', n: 2 }] }] };
  E.apply(gg, { type: 'choose', optionId: 0 });
  const gFirst = E.legalCommands(gg).find((c) => c.type === 'choose' && /睡莲奖励/.test(c.label));
  ok(!!gFirst, '两次园丁奖励：从场上园丁卡左组任选');
  if (gFirst) {
    E.apply(gg, gFirst);
    if (gg.pending && gg.pending.kind === 'lilyPick') {
      E.apply(gg, { type: 'choose', optionId: 0 });
    }
    for (let i = 0; i < 4 && gg.pending && gg.pending.kind === 'gainAny'; i++) {
      const rc = E.legalCommands(gg).find((c) => c.type === 'choose');
      if (!rc) break;
      E.apply(gg, rc);
    }
    const gSecond = E.legalCommands(gg).find((c) => c.type === 'choose' && /3茶筅/.test(c.label));
    ok(!!gSecond, '两次园丁奖励：第一次挂起选资源后，第二次仍可继续选');
    if (gSecond) E.apply(gg, gSecond);
    ok(gp.res.chasen >= 3, '两次园丁奖励：第二次奖励实际结算');
  }

  /* 茶园放骰 → 艺妓行动 A：付 2 钱入场 */
  finishDraft(sg);
  for (const p of sg.players) ok(!!p.personalCeremony, '完整茶道：每人选完起始卡后获得 1 张蓝面个人仪式板');
  const sp = E.currentPlayer(sg);
  sp.coins = Math.max(sp.coins, 10);
  sp.res.chasen = 5;
  const take = E.legalCommands(sg).find((c) => c.type === 'takeDie' && c.bridge === 'coral' && c.side === 'left');
  ok(!!take, '茶园测试：可取珊瑚骰');
  if (take) {
    E.apply(sg, take);
    for (let i = 0; i < 10 && sg.pending; i++) {
      const c = E.legalCommands(sg).find((x) => x.type === 'choose' && x.optionId !== 'end');
      if (!c) break; E.apply(sg, c);
    }
    const tp = E.legalCommands(sg).find((c) => c.type === 'placeDie' && c.slot === 'teafield:0');
    ok(!!tp, '茶园：骰子可放入茶园第 1 格');
    if (tp) {
      E.apply(sg, tp);
      ok(sg.pending && sg.pending.kind === 'geishaMenu', '茶园：放骰后触发艺妓行动菜单');
      const a = E.legalCommands(sg).find((c) => c.type === 'choose' && c.optionId === 'A');
      ok(!!a, '艺妓行动：菜单含「付 2 钱入场」');
      if (a) {
        E.apply(sg, a);
        const entered = sp.geishas.find((x) => x.loc === 'entrance');
        ok(!!entered, '艺妓行动 A：领地最左边艺妓进入入口');
        const b = E.legalCommands(sg).find((c) => c.type === 'choose' && c.optionId === 'B1');
        ok(!!b, '艺妓行动：入场后同一行动仍可付 2 茶筅前进 1 步');
        if (b) {
          E.apply(sg, b);
          /* 入口向右 1 步＝路壹；入口向左＝池塘。这里明确选“路壹”，验证右侧路线。 */
          const mv = E.legalCommands(sg).find((c) => {
            if (c.type !== 'choose') return false;
            const o = sg.pending.options[+c.optionId];
            return o && o.dest && o.dest.loc === 'path' && o.dest.step === 1;
          });
          const pondMv = E.legalCommands(sg).find((c) => {
            if (c.type !== 'choose') return false;
            const o = sg.pending.options[+c.optionId];
            return o && o.dest && o.dest.loc === 'pond';
          });
          ok(!!pondMv, '艺妓行动 B：入口向左可直接进池塘');
          if (mv) {
            const before = sp.lantern.length;
            E.apply(sg, mv);
            ok(!!sp.geishas.find((x) => x.loc === 'path' && x.step === 1), '艺妓行动 B：到达路径第 1 步');
            ok(sg.pending && sg.pending.kind === 'cardPick', '路径第 1 步：弹出书法/花道顶牌选择');
            const cp = E.legalCommands(sg).find((c) => c.type === 'choose');
            if (cp) E.apply(sg, cp);
            ok(sp.lantern.length === before + 1, '路径第 1 步：取走 1 张书法/花道卡进灯笼区');
            const end = E.legalCommands(sg).find((c) => c.type === 'choose' && c.optionId === 'end');
            if (end) E.apply(sg, end);
            ok(sp.res.chasen <= 3, '艺妓行动 B：支付 2 茶筅');
          }
        }
      }
    }
  }

  /* 城郊放骰 → 选顶牌、执行黄帘、进灯笼区 */
  const og = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 205 });
  finishDraft(og);
  const op = E.currentPlayer(og);
  const ot = E.legalCommands(og).find((c) => c.type === 'takeDie');
  if (ot) {
    E.apply(og, ot);
    if (og.inHand && og.inHand.die) og.inHand.die.value = 5; // 茶屋工位固定 5 点，避免新牌序把首颗骰变成 2 点
    for (let i = 0; i < 10 && og.pending; i++) {
      const c = E.legalCommands(og).find((x) => x.type === 'choose'); if (!c) break; E.apply(og, c);
    }
    const os = E.legalCommands(og).find((c) => c.type === 'placeDie' && c.slot === 'outskirt:0');
    ok(!!os, '城郊扩展：骰子可放入第 1 格');
    if (os) {
      E.apply(og, os);
      ok(og.pending && og.pending.kind === 'outskirtAction', '城郊扩展：放骰后同时结算书法/花道两张顶牌的黄帘');
      const before = op.lantern.length;
      let picked = 0;
      for (let i = 0; i < 6 && og.pending && og.pending.kind === 'outskirtAction'; i++) {
        const cp = E.legalCommands(og).find((c) => c.type === 'choose');
        if (!cp) break;
        E.apply(og, cp); picked++;
      }
      ok(picked >= 1, '城郊扩展：顶牌可依次执行');
      ok(op.lantern.length === before, '城郊扩展：执行黄帘不拿牌（牌留在城郊）');
    }
  }

  /* 茶屋下排工位 → 顶牌蓝帘（下面一行） */
  const ob = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 2051 });
  finishDraft(ob);
  const obp = E.currentPlayer(ob);
  obp.coins = 20;
  ob.inHand = { die: { value: 5, color: 'white' } };
  const obc = E.legalCommands(ob).find((c) => c.type === 'placeDie' && c.slot === 'outskirt:1');
  ok(!!obc && obc.label.indexOf('下排') >= 0, '茶屋下排工位：5 点');
  if (obc) {
    E.apply(ob, obc);
    ok(ob.pending && ob.pending.kind === 'outskirtAction' && ob.pending.pos === 'lower', '茶屋下排：pending 进入下排映射');
    ok(ob.pending && ob.pending.options.every((o) => /书法黄|花道蓝/.test(o.label)), '茶屋下排：书法黄 + 花道蓝');
    ok(ob.pending && ob.pending.options.some((o) => o.label.indexOf('书法黄') >= 0) && ob.pending.options.some((o) => o.label.indexOf('花道蓝') >= 0), '茶屋下排：两张牌分别映射书法黄/花道蓝');
    let picked = 0;
    for (let i = 0; i < 6 && ob.pending && ob.pending.kind === 'outskirtAction'; i++) {
      const cp = E.legalCommands(ob).find((c) => c.type === 'choose');
      if (!cp) break;
      E.apply(ob, cp); picked++;
    }
    ok(picked >= 1, '茶屋下排：两张顶牌可依次执行');
  }

  /* 茶屋上排工位 → 书法蓝 / 花道黄 */
  const ou = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 2052 });
  finishDraft(ou);
  const oup = E.currentPlayer(ou);
  oup.coins = 20;
  ou.inHand = { die: { value: 5, color: 'white' } };
  const ouc = E.legalCommands(ou).find((c) => c.type === 'placeDie' && c.slot === 'outskirt:0');
  ok(!!ouc && ouc.label.indexOf('上排') >= 0, '茶屋上排工位：5 点');
  if (ouc) {
    E.apply(ou, ouc);
    ok(ou.pending && ou.pending.kind === 'outskirtAction' && ou.pending.pos === 'upper', '茶屋上排：pending 进入上排映射');
    ok(ou.pending && ou.pending.options.some((o) => o.label.indexOf('书法蓝') >= 0) && ou.pending.options.some((o) => o.label.indexOf('花道黄') >= 0), '茶屋上排：书法蓝 + 花道黄');
  }

  /* 武士板块：茶道蓝面效果必须真正进入武士行动的效果链（以前只读 yellow，
     蓝面标签是「无奖励」，点了没有效果）。 */
  const mg = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 207 });
  finishDraft(mg);
  const mp = E.currentPlayer(mg);
  mp.pools.samurai = 1;
  mp.res.iron = 10;
  const marea = mg.training.areas.find((a) => a.def.id === 'c14');
  marea.tiles = [{ tile: D.MATCHA.samuraiTiles.find((t) => t.id === 'wb-02'), side: 'blue' }];
  mg.pending = { kind: 'choose', playerId: mp.id, options: [{ id: 0, label: '武士行动', effects: [{ op: 'action', kind: 'samurai' }] }] };
  E.apply(mg, { type: 'choose', optionId: 0 });
  ok(mg.pending && mg.pending.kind === 'samurai', '武士板块：进入武士行动选择');
  const mopt = mg.pending && mg.pending.options.find((o) => o.id === 'c14');
  ok(mopt && /蓝帘/.test(mopt.label), `武士板块：蓝面效果进入选项文案（${mopt ? mopt.label : 'NA'}）`);
  if (mopt) {
    E.apply(mg, { type: 'choose', optionId: mg.pending.options.indexOf(mopt) });
    ok(mg.pending && mg.pending.kind === 'cardPick', '武士板块：蓝面「蓝帘免纹」真正打开书法/花道选择');
  }

  /* 池塘：点选项必须消费 pending 并结算；支付 3 钱走池畔仪式板。 */
  const pg = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 208 });
  finishDraft(pg);
  const pp = E.currentPlayer(pg);
  pp.coins = 10;
  pg.matcha.pondCeremony = { id: 'cb-10', name: '测试池畔仪式板', fx: [{ op: 'gain', what: 'coins', n: 5 }] };
  pg.pending = {
    kind: 'geishaPick', playerId: pp.id, cost: 0, steps: 1, free: true, flags: {}, rest: [],
    options: [{ id: 0, gei: pp.geishas[0].i, dest: { loc: 'pond', side: 'pond', step: 0 }, label: '免费前进：池塘' }]
  };
  E.apply(pg, { type: 'choose', optionId: 0 });
  ok(pg.pending && pg.pending.kind === 'pondAction', '池塘：艺妓到达后弹出睡莲/仪式板选择');
  const payOpt = pg.pending && pg.pending.options.find((o) => o.id === 1);
  ok(payOpt && /支付 3 钱/.test(payOpt.label), `池塘：有支付 3 钱执行仪式板的选项（${payOpt ? payOpt.label : 'NA'}）`);
  if (payOpt) {
    const before = pp.coins;
    E.apply(pg, { type: 'choose', optionId: 1 });
    ok(pp.coins === before - 3 + 5, `池塘支付 3 钱后结算仪式板（钱 ${pp.coins - before}）`);
    ok(!pg.pending, '池塘：选完后 pending 被消费，不会卡住');
  }

  /* 池塘睡莲选项也必须结算 */
  const lg = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 209 });
  finishDraft(lg);
  const lp = E.currentPlayer(lg);
  lg.matcha.lily = [
    { id: 'lily-05', name: '两钱', fx: [{ op: 'gain', what: 'coins', n: 2 }] },
    { id: 'lily-05', name: '两钱', fx: [{ op: 'gain', what: 'coins', n: 2 }] },
    { id: 'lily-05', name: '两钱', fx: [{ op: 'gain', what: 'coins', n: 2 }] }
  ];
  lg.pending = {
    kind: 'geishaPick', playerId: lp.id, cost: 0, steps: 1, free: true, flags: {}, rest: [],
    options: [{ id: 0, gei: lp.geishas[0].i, dest: { loc: 'pond', side: 'pond', step: 0 }, label: '免费前进：池塘' }]
  };
  E.apply(lg, { type: 'choose', optionId: 0 });
  const lilyBefore = lp.coins;
  const lilyOpt = lg.pending && lg.pending.options.find((o) => o.id === 0);
  if (lilyOpt) E.apply(lg, { type: 'choose', optionId: 0 });
  ok(lp.coins === lilyBefore + 6, `池塘睡莲：3 张两钱 = +6 钱（实际 ${lp.coins - lilyBefore}）`);
  ok(!lg.pending, '池塘睡莲：选完后 pending 被消费');

  /* 轮末：绿桥还有骰 → 池畔艺妓再执行一次池塘奖励 */
  const rg = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 210 });
  finishDraft(rg);
  const rp = E.currentPlayer(rg);
  rp.geishas[0].loc = 'pond';
  rg.pending = null; rg.inHand = null;
  for (const b of Object.keys(rg.bridges)) rg.bridges[b].dice = [];
  rg.bridges.green.dice = [{ id: 'ge', color: 'green', value: 4 }];
  rg.turnOrder = [rp.id].concat(rg.players.filter((p) => p.id !== rp.id).map((p) => p.id));
  rg.turnIdx = 0;
  E.apply(rg, { type: 'endTurn' });
  ok(rg.phase === 'roundEnd' && rg.pending && rg.pending.kind === 'pondAction',
    '轮末：绿桥有剩骰时，池畔艺妓再弹一次池塘奖励');
  if (rg.pending && rg.pending.kind === 'pondAction') {
    E.apply(rg, { type: 'choose', optionId: 2 });   // 跳过，把轮末流程走完
    ok(rg.phase === 'play' && rg.round === 2, '轮末池塘奖励结算后进入下一轮');
  }

  /* 终局：艺妓位置分 + 茶屋 × 成员数 × 2 */
  const eg = E.newGame({ playerCount: 2, expansion: 'matcha', seed: 206 });
  const ep = eg.players[0];
  ep.geishas[0].loc = 'pond';
  ep.geishas[1].loc = 'entrance';
  ep.geishas[2].loc = 'path'; ep.geishas[2].side = 'house'; ep.geishas[2].step = 2;
  ep.geishas[3].loc = 'house'; ep.geishas[3].room = 0;
  ep.clan.gate = 1;
  ep.gardeners = [{ cardId: 'x', bridge: 'coral' }];
  const bd = E.scoreBreakdown(eg, ep);
  ok(bd.geishaPts >= 6, `终局：池畔2 + 入口1 + 路径3（艺妓位置分=${bd.geishaPts}）`);
  ok(bd.teaHousePts >= 2, `终局：茶屋房间按对应成员数×2（=${bd.teaHousePts}）`);
}

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);

