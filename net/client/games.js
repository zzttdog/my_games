/* 由 games.json 生成，勿手改；修改请改 games.json 后重跑 net/tools/gen-games-js.py */
window.MG_GAMES = {
  "version": 1,
  "games": {
    "harmonies": {
      "order": 1,
      "theme": "harmonies",
      "title": "Harmonies",
      "subtitle": "自然和弦（含律动扩）",
      "dir": "Harmonies",
      "entry": "Harmonies/index.html",
      "netEntry": "net/client/play.html?game=harmonies",
      "phoneEntry": "net/client/phone.html?game=harmonies",
      "phoneShell": false,
      "soloLabel": "玩家 vs AI",
      "soloNote": "单机 · 可选 2/3/4 人",
      "pvpLabel": "玩家 vs 玩家",
      "pvpNote": "联机 · 4 位房间号",
      "saveKey": "mygames.save.harmonies",
      "preload": "harmonies",
      "imageRoot": "Harmonies/Images",
      "mods": [
        "pulse",
        "spirit",
        "cres",
        "sanct"
      ],
      "netDefaults": {
        "humans": 2,
        "aiCount": 0,
        "firstSeat": 0,
        "side": "A",
        "mods": {
          "pulse": true,
          "spirit": false,
          "cres": false,
          "sanct": false
        }
      }
    },
    "castle": {
      "order": 2,
      "theme": "castle",
      "title": "The White Castle",
      "subtitle": "姬路城 + 茶道扩 Matcha",
      "dir": "The White Castle",
      "entry": "The White Castle/index.html",
      "netEntry": "net/client/play.html?game=castle",
      "phoneEntry": "net/client/phone.html?game=castle",
      "phoneShell": true,
      "soloLabel": "玩家 vs AI",
      "soloNote": "单机 · 可选 AI 难度",
      "pvpLabel": "玩家 vs 玩家",
      "pvpNote": "联机 · 4 位房间号",
      "saveKey": "mygames.save.castle",
      "preload": "castle",
      "imageRoot": "The White Castle/assets",
      "mods": [],
      "netDefaults": {
        "humans": 2,
        "aiCount": 0,
        "firstSeat": 0,
        "difficulty": "normal",
        "order": "first",
        "expansion": "base"
      }
    }
  },
  "runtime": {
    "wbappBase": "https://wbapp-taclc6bwvig7d6rf6gthdt.apps.workbuddy.host",
    "sharecode": "EMNYQY6XAD"
  }
};
