# 停車模擬

在瀏覽器開車、倒車入庫的 3D 停車模擬：https://adam6313.github.io/parking-sim/

車位、柱子和車檔的尺寸由影片推估，實際停車以現場為準。

## 開發

```bash
npm install
npm run dev     # 本機開發
npm test        # 物理與示範路線的測試
npm run build   # 輸出到 dist/
```

## 結構

```
src/
  main.js      啟動與主迴圈
  game.js      流程：重來、示範、停好的判定
  state.js     目前的情境與操作狀態
  assets.js    載入模型與貼圖
  sound.js     即時合成的馬達、輪胎與碰撞聲
  sim/         車庫尺寸、物理引擎（Jolt）、撞擊與凹陷，不含畫面
  render/      渲染器、材質、著色器、色調，不知道場景裡有什麼
  scene/       車庫、車子、鏡頭，以及每一格的繪製順序
  ui/          儀表與操作
public/assets/ 模型、貼圖、烘焙好的光照圖與影子
tests/         用同一套物理把每條示範路線開一遍
```

依賴只往一個方向走：`sim` 和 `render` 互不相干，`scene` 用它們組場景，`game` 和 `ui` 在最上層。

## 流程

Trunk-Based：`main` 是唯一主幹，合併後自動測試並部署。改動開短分支，一天內用 PR 合回 `main`。

素材作者與授權見 [CREDITS.md](CREDITS.md)。
