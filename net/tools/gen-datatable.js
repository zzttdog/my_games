/* 生成《数据总表.md》—— node net/tools/gen-datatable.js
 * 以前这份表是手工维护，扩展卡加进来后逐渐和 data.js 对不上。
 * 现在直接从 data.js + engine.describeEffects 生成，改数据后重跑即可；
 * 生成文件顶部会写「勿手改」，避免又出现两套口径。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const GAME = path.join(ROOT, 'The White Castle');
global.window = {};
require(path.join(GAME, 'js', 'data.js'));
require(path.join(GAME, 'js', 'engine.js'));
const D = window.WCData, E = window.WCEngine;

const out = [];
const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const fx = (list) => {
  try { return esc(E.describeEffects(list || []) || '—'); } catch (e) { return '—'; }
};
const img = (file) => file ? `![](assets/${file})` : '';
const pc = (v) => Math.round(Number(v) * 10000) / 100;   /* 0–1 → 0–100，保留 2 位 */
const head = (s) => { out.push('', `## ${s}`, ''); };
const table = (cols, rows) => {
  out.push('| ' + cols.join(' | ') + ' |');
  out.push('| ' + cols.map(() => '---').join(' | ') + ' |');
  rows.forEach((r) => out.push('| ' + r.join(' | ') + ' |'));
};

out.push('# 姬路城 · 数据总表（自动生成）');
out.push('');
out.push('> 本文件由 `net/tools/gen-datatable.js` 从 `js/data.js` 生成，**不要手改**。');
out.push('> 改完数据后运行：`node net/tools/gen-datatable.js`。');
out.push(`> 生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`);

head('一、基础版图骰位');
table(['#', '区域', 'X%', 'Y%', '骰点/基础值', '说明'], (() => {
  const B = D.BOARD_ART.base, rows = [];
  for (const r of D.ROOM_DEFS) {
    if (!B.rooms[r.id] || !B.rooms[r.id].die) continue;
    const base = (r.colorTiles || []).length ? Math.min(...r.colorTiles.map((t) => t.num)) : '—';
    rows.push([rows.length + 1, '城堡·' + r.name, pc(B.rooms[r.id].die[0]), pc(B.rooms[r.id].die[1]), base, '房间骰位']);
  }
  (B.wall || []).forEach((xy, i) => rows.push([rows.length + 1, '墙外' + (i + 1), pc(xy[0]), pc(xy[1]), D.WALL_SLOTS[i].base, '二选一行动']));
  if (B.well) rows.push([rows.length + 1, '水井', pc(B.well[0]), pc(B.well[1]), D.WELL.base, '恒 1']);
  return rows;
})());

head('二、茶道扩展版图坐标（相对扩展条 0–100）');
table(['区域', 'X%', 'Y%', '说明'], (() => {
  const Z = D.MATCHA.zones, rows = [];
  rows.push(['书法牌堆', Z.decks.calligraphy[0], Z.decks.calligraphy[1], '紫色书卷垫中心']);
  rows.push(['花道牌堆', Z.decks.flower[0], Z.decks.flower[1], '绿色纹样垫中心']);
  Z.teaHouse.ceremony.forEach((p, i) => rows.push([`茶屋仪式板 ${i + 1}`, p.x, p.y, '黄面，房间带右侧竖框']));
  rows.push(['池畔仪式板', Z.pond.ceremony[0], Z.pond.ceremony[1], '蓝面，池心']);
  Z.teaHouse.rooms.forEach((r, i) => rows.push([`茶屋房间 ${i + 1}`, r.x, r.y, ['园丁', '武士', '家臣'][i] || '']));
  return rows;
})());

head('三、房间卡（' + D.ROOM_CARDS.length + ' 张）');
table(['图', '编号', '名称', '深色行动（按骰色）', '浅色行动', '灯笼图标', '晋升三选一'], D.ROOM_CARDS.map((c) => [
  img(c.imgFile), '`' + c.id + '`', esc(c.name),
  ['coral', 'black', 'white'].map((k) => `${k}:${fx((c.darkActions || {})[k])}`).join('<br>'),
  fx(c.lightActions), fx(c.lantern),
  (c.picks || []).map((p, i) => `${i + 1}.${fx(p)}`).join('<br>')
]));

head('四、庭院卡（' + D.COURTYARD_CARDS.length + ' 张）');
table(['图', '编号', '名称', '食物', '奖励', '终局金扇'], D.COURTYARD_CARDS.map((c) => [
  img(c.imgFile), '`' + c.id + '`', esc(c.name), c.food, fx(c.reward), c.end
]));

head('五、城郊卡 A（一楼，' + D.ART_CARDS_A.length + ' 张）');
table(['图', '编号', '名称', '第 1 段', '第 2 段', '第 3 段', '卡背', '人数'], D.ART_CARDS_A.map((c) => [
  img(c.imgFile), '`' + c.id + '`', esc(c.name),
  `${(c.dark || [])[0] ? '**深色**' : '浅色'}：${fx(c.fx3[0])}`,
  `${(c.dark || [])[1] ? '**深色**' : '浅色'}：${fx(c.fx3[1])}`,
  `${(c.dark || [])[2] ? '**深色**' : '浅色'}：${fx(c.fx3[2])}`,
  fx(c.back), (c.minPlayers || 2) + ' 人+'
]));

head('六、城郊卡 B（二楼，' + D.ART_CARDS_B.length + ' 张）');
table(['图', '编号', '名称', '上段（1/2 号格）', '下段（6/7 号格）', '卡背', '人数'], D.ART_CARDS_B.map((c) => [
  img(c.imgFile), '`' + c.id + '`', esc(c.name),
  `${(c.dark || [])[0] ? '**深色**' : '浅色'}：${fx(c.fx3[0])}`,
  `${(c.dark || [])[2] ? '**深色**' : '浅色'}：${fx(c.fx3[2])}`,
  fx(c.back), (c.minPlayers || 2) + ' 人+'
]));

head('七、起始资源 / 起始行动卡');
table(['图', '编号', '名称', '正面资源', '茶筅', '钱', '家纹', '卡背 fx'], D.START_RESOURCE_CARDS.map((c) => [
  img(c.imgFile), '`' + c.id + '`', esc(c.name), esc(JSON.stringify(c.res || {})),
  c.chasen == null ? '—' : c.chasen, c.coins == null ? '—' : c.coins, c.seals == null ? '—' : c.seals, fx(c.fx)
]));
out.push('');
table(['图', '编号', '名称', '正面 fx3[0]', '卡背 fx'], D.START_ACTION_CARDS.map((c) => [
  img(c.imgFile), '`' + c.id + '`', esc(c.name), fx((c.fx3 || [])[0]), fx(c.backFx)
]));

head('八、训练区与武士板块');
table(['图', '编号', '名称', '黄面', '蓝面'], D.TRAINING_TILES.map((t) => [
  img(t.imgY), '`' + t.id + '`', esc(t.name), fx(t.yellow), fx(t.blue)
]));
out.push('');
table(['图', '编号', '名称', '面', '效果'], D.MATCHA.samuraiTiles.map((t) => [
  img(t.imgY), '`' + t.id + '`', esc(t.name), t.side === 'blue' ? '蓝' : '黄', fx(t.side === 'blue' ? t.blue : t.yellow)
]));

head('九、仪式板');
table(['编号', '名称', '效果'], D.MATCHA.ceremonyYellow.map((c) => ['`' + c.id + '`', esc(c.name), fx(c.fx)]));
out.push('');
table(['编号', '名称', '效果'], D.MATCHA.ceremonyBlue.map((c) => ['`' + c.id + '`', esc(c.name), fx(c.fx)]));

head('十、书法 / 花道卡（' + D.MATCHA.cardDefs.length + ' 张）');
table(['图', '编号', '名称', '黄帘', '蓝帘', '卡背'], D.MATCHA.cardDefs.map((c) => [
  img(c.imgFile), '`' + c.id + '`', esc(c.name), fx(c.yellow), fx(c.blue), fx(c.backFx)
]));

head('十一、睡莲奖励');
table(['编号', '名称', '效果'], D.MATCHA.lilyRewards.map((c) => ['`' + c.id + '`', esc(c.name), fx(c.fx)]));

fs.writeFileSync(path.join(GAME, '数据总表.md'), out.join('\n') + '\n', 'utf8');
console.log('written:', path.join(GAME, '数据总表.md'), fs.statSync(path.join(GAME, '数据总表.md')).size, 'bytes');
