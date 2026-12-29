# 停車模擬

可以在瀏覽器開車、倒車入庫的 3D 停車模擬：https://adam6313.github.io/parking-sim/

| 按鍵 | 動作 |
|---|---|
| ↑ ↓ | 前進、倒車 |
| ← → | 轉方向盤 |
| Shift | 慢慢動 |
| C | 方向盤回正 |
| 1 2 3 | 車內、車後、俯視 |
| H | 顯示儀表 |

尺寸由影片推估，實際停車以現場為準。

## 開發流程

採 Trunk-Based：`main` 是唯一主幹，推上去就會部署。改動開短分支，一天內用 PR 合回 `main`，合完刪分支。

## 素材來源

非商業作品，與各車廠無關。車模都經過修改（尺寸、材質、減面、壓縮；Model Y 另外拆件並移除尾翼）。

- [2026 Tesla Model Y Performance](https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847)：BloxBloger，[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
- [2025 Honda CR-V](https://sketchfab.com/3d-models/91c6673859444597bf006a0ef8570005)：palma123.jaat，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- [2021 Toyota RAV4 Hybrid](https://sketchfab.com/3d-models/de74fe4e98004c92b1103947597d1b53)：tonielpro520，CC BY 4.0
- [Honda Civic Type R](https://sketchfab.com/3d-models/b9604dd71c6546ec842702682019492a)：tiedtke，CC BY 4.0
- [Tesla M3 model](https://sketchfab.com/3d-models/3a602469d7874d1397efa67182198705)：wintrez，CC BY 4.0
- [three.js](https://threejs.org)：MIT
