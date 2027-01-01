# 開發說明

[回到首頁](../README.md)

Chrome MV3，純 ES modules，不用建置。改完直接在 `chrome://extensions` 重新載入。

## 資料來源

| 資料 | 來源 | 怎麼抓 |
| --- | --- | --- |
| 日 K、除息 | Yahoo 財經 | 一檔一次請求兩年。缺收盤價的日子用證交所、櫃買中心的每月成交資訊補，美股用小時線補（`lib/gaps.js`） |
| 全市場行情、法人、融資融券、本益比、借券、外資持股 | 證交所、櫃買中心 | 每天公布的全市場檔，各抓一次存在本機，查詢次數和自選股檔數無關 |
| 月營收、季財報、股票清單、停券預告 | 交易所開放資料 | 最新一個月、最新一季 |
| 三年財報與營收歷史 | 公開資訊觀測站 | 第一次打開在背景補完，之後只補新的 |
| 股權分散 | 集保結算所 | 每週一次 |
| 盤中報價、台指期 | 證交所 MIS、期交所 | 約每 20 秒一次，被擋就放慢 |
| 分點 | 富邦證券「主力進出」公開頁面 | 連不上時改用 MoneyDJ、元大的同一套頁面 |
| 新聞 | Google 新聞 | 標題與連結 |
| 財報品質 | FinMind（不用金鑰） | 打開「基本面與估價」才查目前這一檔，每季一次 |
| ETF 清單、淨值、單位數 | 證交所 MIS 的 `all_etf.txt` | GitHub 每晚一次（`scripts/etf-data.mjs`） |
| ETF 成分股 | 元大、富邦、群益、野村、復華的公開頁，其他用 ETF 資訊網（前 50 檔） | 每晚一次，每個請求間隔 1.5 到 4 秒，同一天已有就不重抓，最多 7 分鐘 |
| 期貨、選擇權、匯率、貨幣、外銷訂單、出口、美債、海外客戶季報、董監持股 | 期交所、央行、經濟部、財政部、美國財政部、Yahoo、證交所開放資料 | 每晚一次（`scripts/world-data.mjs`） |
| 歷史公告 | 公開資訊觀測站 | 打開「新聞公告」才查那一檔，今年和去年各一次，被擋就停六小時 |

不使用任何金鑰，也不繞過網站的存取限制。被擋就等，不重試硬闖。

### 內建的資料檔

| 檔案 | 內容 | 更新 |
| --- | --- | --- |
| `data/companies.json` | 約 2,000 家的主要業務與產業鏈位置 | 每季 `python3 scripts/build_companies.py <工作資料夾> data/companies.json`（約一小時） |
| `data/chains.json` | 櫃買中心產業價值鏈，47 個產業、451 個環節 | 每季 `python3 scripts/build_chains.py` |
| `data/groups.json` | 集團名單，取自大股東與董監持股 | 每季 `python3 scripts/build_groups.py` |
| `data/lab.json.gz`、`data/odds.json` | 選股台的每月快照、勝算表 | `node scripts/build-lab.mjs <全市場行情> <營收與財報> <本益比資料夾> <0050 日線>`，之後的月份插件自己接上 |
| `data/event-history.json` | 大事拆解每種範本過去的成績 | `node scripts/check-events.mjs <全市場行情> [近兩個月新聞資料夾]` |

## 改族群名單

族群強弱、題材雷達、上下游圖共用 `lib/group-map.js` 一份名單。
- `MAPS`：每個族群的分段與公司。`FLOW`：每段在上中下游的哪一層、在做什麼、賣給誰。`LINKS`：族群之間誰影響誰。
- `NOT_COUNTED`：圖上有列、但不算進族群強弱的公司。
- `SHARE`：跨產業的題材（低軌衛星）才需要，每家寫這門生意占營收多少、哪一段期間、誰說的、網址。一成以上算強弱，過半才當主業，其他的個股頁先看主業那張圖（`isSide`）。
- 一家公司在好幾個族群時，`MAPS` 排前面的當主要那張。上游在別的族群時，`FLOW` 用 `from` 連過去。
- 近況、未來方向和來源在 `lib/group-outlook.js`；同一家公司在別的族群要寫不同的近況時放 `NOW_IN`。約每季更新，超過半年的近況畫面會標「較舊」。
- 沒有圖的兩個題材（無人機、減重新藥）在 `lib/sectors.js`，題材的關鍵字在 `lib/themes.js`。
- 加族群要在 `lib/group-net.js` 的 `AT` 補位置，測試會擋住重疊和線穿過別的框。
- 改了族群或關係要重跑 `node scripts/check-links.mjs --write [月營收檔.json]`，測試會提醒。新的關係沒給月營收檔就不會有營收的結果；檔案要含 KY 公司（觀測站 t21sc03 的 _1 頁）。
- 圖上的公司下市或很久沒有成交時，每晚的執行紀錄會出現警告，要從名單拿掉。

海外客戶的名單在 `lib/client-map.js`，每一條都要有出處，分 A（客戶公布）、C（媒體報導）兩級，沒有出處的不放。

一檔股票該畫哪張圖由 `lib/flow-map.js` 決定，畫面在 `lib/flow-ui.js`。

## 每晚的工作

`.github/workflows/pages.yml` 在每個交易日 17:05、21:45 執行，只用公開的全市場資料，不含任何人的自選股或持股：
1. 整理手機版要用的資料、題材雷達、公司公告、ETF、總經，發布到 GitHub Pages。ETF 和總經失敗不影響發布，插件會沿用上次的並標出日期。
   - 選填：在儲存庫的 Secrets 設定 `SEC_CONTACT`（格式「名稱 信箱」），才會向美國證管會要官方季報。
2. `scripts/history.mjs`、`scripts/chips-history.mjs` 往回補 2019 年起的行情與籌碼，供重驗訊號用，不進插件。
3. `scripts/model/kronos_forecast.py` 跑 Kronos 預測，結果在 `data/forecast.json`。模型失敗不影響網站發布。

推送到 `main` 時也會執行，約 5 分鐘後網站上的 zip 與 `version.json` 就是新版，插件會自己提醒更新。

## 測試

```
npm test
python3 scripts/check_pages.py [本機資料 JSON] [截圖資料夾] [每晚整理的資料夾]
```

- `npm test`：全部離線，不連網。`tests/indicators-golden.test.mjs` 固定 MA、RSI、KD、MACD 與訊號的結果，不可更動。
- `scripts/check_pages.py`：用瀏覽器實際打開每一頁，檢查程式錯誤、版面溢出與按鈕樣式，需要 playwright。
- `node scripts/check-cycle.mjs <歷史資料夾>`：重驗景氣狀態、資金輪動、多重訊號過去準不準，數字抄在 `lib/cycle.js`。
- `python3 scripts/check-turns.py <行情> <月營收> <季報>`：重驗營運轉折過去準不準，數字抄在 `lib/turns.js` 的 `TURNS`。
- 發布前另外要在真的 Chromium 按一次「現在更新」。

## 發布

1. 改 `manifest.json` 的版本，寫 `CHANGELOG.md`、`DEVLOG.md`。`CHANGELOG.md` 每一點的第一句會變成新版提醒的內容。
2. 功能或頁面有變，`README.md`、`docs/guide.md` 和 `docs/img/` 的圖要一起換。
3. 測試全部通過後推到 `main`。
