# 橡皮筋武鬥場 RUBBER FIGHT

手機網頁即時對戰:第一人稱、課桌上的微縮戰場、用彈弓射橡皮筋、把炸彈拍給別人,或是躲開戴著貓咪頭套的朋友。

- **單人練習**:你和 3 名電腦(電腦之間也會互打)
- **雙人對戰**、**四人混戰**:每人一支手機,真連線;四人局空位可補電腦
- **大螢幕觀戰**:自動導播、手動切換、賽後精華回放,不占玩家名額

## 玩法

開房後由房主選,單人練習則在開打前選:

- **一般**:彈弓對射,只有一條命,撐到最後一人獲勝
- **炸彈**:炸彈隨機落在一人身上,靠近並面向對手拍下去就能傳走,傳遞不會重新計時。10~20 秒內隨機爆炸,只有最後 5 秒看得到倒數,時間越少持有者跑得越快(最多 1.2 倍)。每人 3 條命,最多 120 秒
- **貓咪**:一人先戴上貓咪頭套,其他人有 3 秒可以跑。被貓拍到就跟著變成貓。每回合 30 秒(雙人 20 秒),撐到時間到得 2 分,抓到一人得 1 分。共 4 回合,輪流先當貓
- **隨機**、**各玩一遍**:每按一次「再來一局」就換一種

炸彈模式每 15~25 秒會有一次干擾:**墨水突襲**(隨機一人的畫面被遮住一部分)或 **煙霧瀰漫**(全場遠處看不清)。

## 立即開玩(同一個 Wi-Fi)

需要 Node.js(以 26 版實測)。

```powershell
npm install
npm run lan
```

終端機會印出手機與大螢幕網址。手機開 `/play` 建房,其他人掃 QR 或輸入四碼代碼。連不上時,先確認同一個 Wi-Fi,並允許 Node.js / workerd 通過 Windows 防火牆。

程式碼改過後請重新執行 `npm run lan`(會先建置再啟動)。

## 操作

| | 手機 | 電腦 |
|---|---|---|
| 移動 | 左側搖桿 | WASD |
| 視角 | 右側空白處滑動 | 滑鼠 |
| 射擊 | 按住蓄力、放開發射(左右各一顆) | 左鍵 |
| 傳炸彈、貓抓人 | 靠近後按同一顆鈕,亮起時就拍得到 | 左鍵 |
| 閃避 | 閃避鈕,2 秒冷卻 | 空白鍵或右鍵 |
| 上高處 | 沿簿本階梯直接走上去 | 同左 |

大螢幕:`1–4` 追蹤玩家、`V` 第一/第三人稱、`O` 全場、`A` 自動導播、`F` 全螢幕、`H` 隱藏介面、`P` 連線資訊。

設定裡的「顯示連線與效能資訊」會在畫面上顯示延遲、抖動、FPS 與每秒更新次數。

## 空投道具

聽到提示後看箭頭。落地前吃不到。四人場同時最多 2 個,雙人場 1 個,約 8 秒補一個。

| 道具 | 效果 |
|---|---|
| 護貝膜 | 無敵 3 秒 |
| 跳跳糖 | 加速 5 秒 |
| 強力膠 | 其他人變慢 3.5 秒 |
| 三連發 | 接下來 3 發各射三條 |
| 特大號 | 接下來 2 發更大、更痛、擊退更遠 |
| 超級彈力 | 接下來 4 發最多彈 6 次,傷害不減 |
| OK 繃 | 回復 35 體力 |
| 隱形墨水 | 隱形 5 秒,只剩腳下影子,出手就現形 |
| 換座位 | 和隨機一名對手互換位置 |
| 抽抽樂 | 以上隨機,也可能害自己變慢 |

## 部署到 Render

遊戲頁面、API 與 WebSocket 由同一個 Node 服務提供,設定都在 [render.yaml](render.yaml)。

1. 把專案推上 GitHub。
2. 到 Render 選 **New → Blueprint**,連結 GitHub 並選這個 repo,按 **Apply**。
3. 完成後用 Render 給的網址:`/play` 給手機、`/spectate` 給大螢幕。

之後推新版到 GitHub,Render 會自動重新部署。

- 免費方案閒置 15 分鐘會休眠,下次開啟約等 1 分鐘。開玩前先打開網址叫醒它。
- 房間存在記憶體:休眠、重啟或重新部署後,進行中的房間會消失。
- 只能開一個執行個體。開多個時,同一房的玩家可能連到不同主機。
- 免費方案只有 0.1 CPU,適合一桌;多桌同時玩請升級。

本機試跑同一個伺服器:

```powershell
npm run build:node
```

```powershell
npm start
```

## 部署到 Cloudflare(另一種選擇)

前端、API、WebSocket 與房間(Durable Object)是同一個 Worker,一個指令部署:

```powershell
npx wrangler login
```

```powershell
npm run deploy
```

完成後 wrangler 會顯示 `https://rubber-fight.<你的子網域>.workers.dev`。`/play` 給手機、`/spectate` 給大螢幕。

- 免費方案可用 SQLite 型 Durable Objects(設定檔已採用),額度以 Cloudflare 當期公告為準。
- 正式環境務必讓 `TEST_SECONDS` 保持空白;填了會變成計時測試局。
- 要把前端另外放在 Pages:建置時設定 `VITE_API_ORIGIN=https://你的worker網址`。Worker 端目前以同網域使用為主,分開部署前請先確認跨網域請求。
- 更新版本會中斷進行中的對局;座位會保留,玩家可用原連結回到房間。

## 調整平衡

全部在 [shared/config.ts](shared/config.ts),單人、AI 與伺服器共用同一份。

| 想改什麼 | 參數 |
|---|---|
| 改回 120 秒計分制 | `DEFAULT_RULES = 'timed'` |
| 每人幾條命 | `BAL.lives` |
| 傷害、蓄力時間、射速 | `minDamage` `maxDamage` `maxChargeSeconds` `fireCooldown` |
| 移動與閃避 | `moveSpeed` `dodgeCooldown` `dodgeInvuln` |
| 空投數量與間隔 | `ITEMS.max` `ITEMS.every` |
| 某種道具的出現機率 | `ITEMS.weight`(0 = 不出現) |
| AI 強度 | `BOTS` |
| 炸彈模式:命數、時間、爆炸秒數、傳遞距離與角度 | `BOMB` |
| 危急加速:平時倍率、各秒數的倍率、變化快慢 | `BOMB.rushBase` `BOMB.rush` `BOMB.rushRate` |
| 貓咪模式:回合數、秒數、貓的跑速與冷卻、分數 | `CAT` |
| 墨水與煙霧:間隔、機率、持續時間、濃度 | `JAM` |
| 「各玩一遍」的順序 | `PLAYLIST` |

## 程式結構

- `shared/`:規則、物理、AI、協定(前後端共用)
- `shared/bomb.ts`、`shared/bombAi.ts`:炸彈與貓咪模式的判定、電腦玩家
- `server/roomCore.ts`:房間邏輯(60Hz 權威運算、30Hz 快照),兩種主機共用
- `server/node/`:Render 用的 Node 伺服器;`server/worker.ts`、`server/room.ts`:Cloudflare 版
- `client/src/play`、`client/src/spectate`:手機端與大螢幕
- `client/src/view`:3D 場景、角色、彈弓、特效、合成音效

模型、貼圖、音效與音樂都由程式產生,沒有使用外部素材。字型為 Barlow Condensed(OFL)。

測試方式與結果見 [docs/TESTING.md](docs/TESTING.md)。
