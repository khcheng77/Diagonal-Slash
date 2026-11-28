# Diagonal Slash

中世紀風格的網頁 3D 動作遊戲（Vite + Three.js）。用滑鼠拖曳或手指滑動，把怪物一刀兩段。

線上試玩：https://khcheng77.github.io/Diagonal-Slash/

```bash
npm install
npm run dev
```

## 操作

| 裝置 | 移動 | 斬擊 |
| --- | --- | --- |
| 桌機 | WASD／方向鍵 | 按住滑鼠左鍵快速拖過怪物 |
| 手機 | 左半螢幕按住拖曳（虛擬搖桿） | 右半螢幕快速滑過怪物 |

手機可以一指移動、一指斬擊同時進行。滑太慢、或超過一刀的有效長度的部分不算數（刀光會變暗）。

擊殺獲得經驗值，升級後斬擊變長、變粗、傷害更高、一刀可連砍更多隻；Lv3 起會出現需要多刀的精英怪。

右上角的按鈕（或 Esc／P 鍵）可以暫停，調整音量、靜音、顯示 FPS，或清除進度重新開始。切到其他分頁會自動暫停。
進度（等級、經驗、擊殺數、位置）會自動存在瀏覽器裡，下次打開會接著玩。

## 敵人

| 種類 | 出現等級 | 特色 |
| --- | --- | --- |
| 哥布林 | Lv1 | 直直追過來 |
| 斥候 | Lv2 | 小隻、很快、蛇行衝刺 |
| 弓手 | Lv3 | 保持距離射箭；拉弓時會發光，箭可以在空中斬落 |
| 食人魔 | Lv4 | 大隻血厚；出手前會發紅光蓄力，可趁機退開或先砍死 |
| Boss：惡魔領主 | Lv3、6、9… | 地面出現紅色警示圈後重踏，會召喚小兵 |

任何一般敵人都可能是精英（Lv3 起，體型更大、血更厚）。音效全部即時合成，第一次點擊畫面後開始播放。

地圖約 1.2 km 見方，有起伏的丘陵、森林與石頭，走到哪裡就載入到哪裡。出生點北邊有一座村莊。樹也可以一刀兩段：橫砍會留下樹樁、上半截往前倒下；直劈會把整棵樹縱向剖開往兩側倒。Lv5 起可以一刀把建築切成兩半，切下的上半部會沿切面滑落、倒下並揚起煙塵。

開發約定與分階段計畫見 [CLAUDE.md](./CLAUDE.md)。

## 素材來源

- 建築：[Medieval Village MegaKit](https://quaternius.com/packs/medievalvillagemegakit.html) by Quaternius（CC0，免費版）。授權檔見 `public/assets/village/`。
- 怪物：[Ultimate Monsters](https://quaternius.com/packs/ultimatemonsters.html) by Quaternius（CC0）。哥布林＝Orc、斥候＝Ninja、弓手＝Tribal、食人魔＝Yeti、Boss＝Demon。
