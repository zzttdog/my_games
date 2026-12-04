/* 姬路城 AI Worker：把 chooseMove 从主线程挪走，避免 hard 档最坏 233ms 卡住版图渲染。
 * 主线程只发「状态 JSON + 合法命令」，Worker 里加载同一份 data/engine/ai，
 * 算完把命令原样回传；异常时主线程自动退回主线程计算（ui.js 里有兜底）。
 * 注意：状态是去掉 snapshots/onUpdate 的纯 JSON，AI 不需要撤销栈。 */
self.window = self;
var V = self.location.search || '';   /* 主线程用 ?v=版本号 创建 Worker，三个脚本也带同一版本 */
importScripts('data.js' + V, 'engine.js' + V, 'ai.js' + V);

self.onmessage = function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  try {
    var g = JSON.parse(msg.state);
    var cmds = msg.cmds || [];
    var cmd = null;
    if (cmds.length) {
      cmd = self.WCAI.chooseMove(g, cmds) || cmds[0];
    }
    self.postMessage({ id: id, cmd: cmd });
  } catch (e) {
    self.postMessage({ id: id, error: String((e && e.stack) || e) });
  }
};
