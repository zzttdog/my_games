/* 撤销快照压缩：把「每条都是完整 JSON」的快照尾改成「首条完整 + 后续差异」。
 *
 * 背景：姬路城 4 人茶道局整局 g.snapshots 约 20MB；存档只保本回合尾部也有 1MB+，
 * localStorage 5MB 配额在复盘包/局面存档一起写时很容易被顶满，表现为「刷新后只剩 1 步撤销」。
 * 相邻两步只差几名玩家资源、骰子和一条日志，差量通常 1–3KB，压缩率约 20–40 倍。
 *
 * 对外：
 *   MGUndoCodec.pack(snaps: string[], turnStartIdx) -> {v:1, base, patches, turnStartIdx}
 *   MGUndoCodec.unpack(packed) -> {snaps: string[], turnStartIdx}
 *   MGUndoCodec.diff(a, b) / applyPatch(obj, patch)  （调试与测试用）
 * 纯 JSON 差量，不依赖第三方库；Node 下也可 require 做回归。
 */
(function (root) {
  'use strict';

  function isObj(v) { return !!v && typeof v === 'object'; }
  function isPlain(v) { return isObj(v) && !Array.isArray(v); }
  function eq(a, b) {
    if (a === b) return true;
    if (!isObj(a) || !isObj(b)) return false;
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
  }

  /* 把 a→b 的差异写进 out。op：
     ['s', path, value]  设置
     ['d', path]         删除对象键
     ['t', path, n]      数组截断到 n
     ['a', path, items]  数组尾部追加 */
  function diffInto(a, b, path, out) {
    if (eq(a, b)) return;
    if (isPlain(a) && isPlain(b)) {
      for (var ka in a) {
        if (!Object.prototype.hasOwnProperty.call(b, ka)) out.push(['d', path.concat(ka)]);
      }
      for (var kb in b) {
        if (!Object.prototype.hasOwnProperty.call(b, kb)) out.push(['s', path.concat(kb), b[kb]]);
        else diffInto(a[kb], b[kb], path.concat(kb), out);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      var p = 0, n = Math.min(a.length, b.length);
      while (p < n && eq(a[p], b[p])) p++;
      /* 日志是「新条目插到头部 + 超上限丢尾部」：一次动作可能插入 1–6 条，
         整段下标都会错位。先识别「头部前插 k 条」，存这几条而不是把 200 条日志写成 s 操作。 */
      if (b.length) {
        var kmax = Math.min(8, b.length);
        for (var k = 1; k <= kmax; k++) {
          /* 至少留 1 条旧元素做「锚」，否则等于整段替换，交给普通数组 diff */
          if (b.length - k < 1 || b.length - k > a.length) continue;
          var shifted = true;
          for (var j = 0; j < b.length - k; j++) {
            if (!eq(b[k + j], a[j])) { shifted = false; break; }
          }
          if (shifted) {
            out.push(['u', path, b.slice(0, k)]);
            /* unshift 后长度 +k；原数组已到上限时 b.length <= a.length，要截回去 */
            if (b.length < a.length + k) out.push(['t', path, b.length]);
            return;
          }
        }
      }
      if (p === a.length && b.length >= a.length) {
        if (b.length > a.length) out.push(['a', path, b.slice(a.length)]);
        return;
      }
      if (p === b.length && a.length >= b.length) {
        if (a.length > b.length) out.push(['t', path, b.length]);
        return;
      }
      /* 保留 a 的现有元素再逐项改：先截断会把后面要 diff 的对象丢掉，
         后续 ['s',[...,i,'field']] 就只能凭空造一个新对象（已踩过）。 */
      for (var i = p; i < n; i++) diffInto(a[i], b[i], path.concat(i), out);
      if (b.length > n) out.push(['a', path, b.slice(n)]);
      else if (a.length > b.length) out.push(['t', path, b.length]);
      return;
    }
    out.push(['s', path, b]);
  }

  function diff(a, b) {
    var out = [];
    diffInto(a, b, [], out);
    return out;
  }

  function walkParent(rootObj, path) {
    var parent = rootObj;
    for (var i = 0; i < path.length - 1; i++) {
      var k = path[i];
      if (parent[k] == null) parent[k] = typeof path[i + 1] === 'number' ? [] : {};
      parent = parent[k];
    }
    return parent;
  }

  function applyPatch(rootObj, patch) {
    for (var i = 0; i < patch.length; i++) {
      var op = patch[i], t = op[0], path = op[1] || [], val = op[2];
      if (!path.length) continue;                 // 根节点整体替换不使用
      var parent = walkParent(rootObj, path);
      var key = path[path.length - 1];
      if (t === 'd') delete parent[key];
      else if (t === 's') parent[key] = val;
      else if (t === 't') { if (Array.isArray(parent[key])) parent[key].length = val; }
      else if (t === 'a') { if (Array.isArray(parent[key])) parent[key] = parent[key].concat(val); }
      else if (t === 'u') {
        if (Array.isArray(parent[key])) {
          if (Array.isArray(val)) parent[key].unshift.apply(parent[key], val);
          else parent[key].unshift(val);
        }
      }
    }
    return rootObj;
  }

  function pack(snaps, turnStartIdx) {
    if (!Array.isArray(snaps) || !snaps.length) return { v: 1, base: '', patches: [], turnStartIdx: 0 };
    var base = snaps[0], patches = [], prev = JSON.parse(base);
    for (var i = 1; i < snaps.length; i++) {
      var next = JSON.parse(snaps[i]);
      patches.push(diff(prev, next));
      prev = next;
    }
    return { v: 1, base: base, patches: patches, turnStartIdx: Math.max(0, Number(turnStartIdx) || 0) };
  }

  function unpack(packed) {
    if (!packed || typeof packed.base !== 'string') return { snaps: [], turnStartIdx: 0 };
    var snaps = [packed.base], prev = JSON.parse(packed.base);
    var list = Array.isArray(packed.patches) ? packed.patches : [];
    for (var i = 0; i < list.length; i++) {
      var next = JSON.parse(JSON.stringify(prev));
      applyPatch(next, list[i]);
      var s = JSON.stringify(next);
      snaps.push(s);
      prev = next;
    }
    return { snaps: snaps, turnStartIdx: Math.max(0, Number(packed.turnStartIdx) || 0) };
  }

  var api = { pack: pack, unpack: unpack, diff: diff, applyPatch: applyPatch };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MGUndoCodec = api;
})(typeof window !== 'undefined' ? window : globalThis);
