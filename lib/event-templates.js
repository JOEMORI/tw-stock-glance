// 大事拆解的範本：同一種大事，用同一套推論（卡住哪個環節 → 誰直接受傷 → 誰間接受惠 → 什麼情況代表推論錯了）。
// 推論方向與股票分組在 2026-12-23 看任何股價之前就寫定；再用 2019 年以來真實發生過的日期驗證（scripts/event-dates.json → scripts/check-events.mjs），成績在 data/event-history.json。
// q：Google 新聞搜尋字；must：標題每一組都要符合；not：標題符合就不算。
// cats：台股細分類（lib/classify.js）；ids：另外指定的股票。who：畫面上一眼看得懂的寫法，沒有就是空的。
const AI = ['2317', '2382', '3231', '6669', '2356', '2376', '3706', '2345', '3017', '3324', '2308', '2383', '3665', '8210'];

export const EVENTS = [
  { id: 'chipban', name: '美國收緊晶片出口管制', q: '(出口管制 OR 晶片禁令 OR 禁售) (晶片 OR 半導體)',
    must: [/出口管制|禁令|禁售|出口限制|管制(法案|措施|新規)/, /晶片|半導體|AI|輝達|設備/i], not: /放寬|鬆綁|解除|取消|暫緩|豁免|獲准|允許|恢復/,
    stuck: '高階晶片和製造設備賣不進中國', hurt: { who: '半導體設備、AI 伺服器', why: '設備商少了中國訂單，AI 伺服器少了中國客戶', cats: ['半導體設備'], ids: AI }, help: { who: '記憶體、成熟製程晶圓代工', why: '中國記憶體和成熟製程擴產變慢，台灣同業的競爭壓力變小', cats: ['記憶體'], ids: ['2303', '5347', '6770'] },
    wrong: ['法案沒簽署，或最後給台灣廠商豁免', '中國改買國產設備，擴產沒有變慢', '市場整體大跌，受惠的股票一起被賣'] },
  { id: 'tariffup', name: '美國加徵關稅', q: '(美國 OR 川普) 關稅 (加徵 OR 課徵 OR 調高 OR 開徵)',
    must: [/關稅/, /加徵|課徵|調高|開徵|上調|提高|祭出|再加|課\s?\d/], not: /暫緩|延後|調降|豁免|取消|降至|下調|退稅|協議|違法|休戰|暫停/,
    stuck: '賣到美國的成本變高', hurt: { who: '機械、紡織、運動用品、汽車零件', why: '出口美國比重高、利潤薄，很難自己吸收關稅', cats: ['機械自動化', '紡織', '運動休閒', '汽車與零件'] }, help: { who: '電信、食品、百貨', why: '生意都在台灣，不受關稅影響，資金會躲過來', cats: ['電信', '食品', '零售百貨'] },
    wrong: ['台灣拿到比競爭對手低的稅率', '客戶提前拉貨，短期訂單反而增加'] },
  { id: 'tariffdown', name: '關稅降溫或延後', q: '關稅 (暫緩 OR 延後 OR 調降 OR 豁免 OR 協議)',
    must: [/關稅/, /暫緩|延後|調降|豁免|取消|降至|下調|達成協議|休戰|暫停/, /美國|美方|川普|白宮|美中|中美|台美|對台/], not: /取消豁免|不(會)?(暫緩|延後|豁免|取消)|破局|加拿大|印度|越南|歐盟|墨西哥|巴西/,
    stuck: '出口美國的壓力減輕', hurt: { who: '電信、食品、百貨', why: '之前躲進內需股的資金會離開', cats: ['電信', '食品', '零售百貨'] }, help: { who: '機械、紡織、運動用品、汽車零件', why: '出口股先前跌得多，壓力減輕後反彈', cats: ['機械自動化', '紡織', '運動休閒', '汽車與零件'] },
    wrong: ['只是延後，期限到了又加回來', '台灣不在這次的名單裡'] },
  { id: 'fedhike', name: '美國升息', q: '聯準會 升息',
    must: [/聯準會|Fed|FOMC/i, /升息\s?(\d|一|兩|二|三|半)\s?碼|宣布升息|轉向升息|啟動升息|重啟升息/], not: /降息|暫停升息|停止升息|不升息|機率|預期|可能|押注|料|估|會前/,
    stuck: '借錢變貴，債券價格下跌', hurt: { who: '營建、保險', why: '建商和買房的人利息變重；壽險手上的債券跌價', cats: ['營建房地產', '保險'] }, help: { who: '銀行', why: '放款利息收得比較多', cats: ['銀行'] },
    wrong: ['市場早就預期到，公布後反而反彈', '台灣央行沒有跟著升'] },
  { id: 'fedcut', name: '美國降息', q: '聯準會 降息',
    must: [/聯準會|Fed|FOMC/i, /降息\s?(\d|一|兩|二|三|半)\s?碼|宣布降息|啟動降息|重啟降息|如期降息/], not: /不降息|暫停降息|升息|機率|預期|可能|押注|料|估|應降|呼籲|川普|會前/,
    stuck: '借錢變便宜，債券價格上漲', hurt: { who: '銀行', why: '放款利息收得比較少', cats: ['銀行'] }, help: { who: '營建、保險', why: '利息負擔減輕；壽險手上的債券漲價', cats: ['營建房地產', '保險'] },
    wrong: ['降息是因為景氣變差', '台灣利率沒有跟著降，或同時有打房'] },
  { id: 'housing', name: '央行打房', q: '央行 (打房 OR 信用管制 OR 限貸)',
    must: [/央行|信用管制|限貸/, /打房|信用管制|限貸|成數|緊縮房貸/, /第.{1,3}[波次度]|加碼|祭出|收緊|再出手|出手|調降.*成數|降至|擴大|新增|重手|限縮|升級/], not: /鬆綁|放寬|解除|刪除|取消|拉高|鬆手|不打房|不受|調查/,
    stuck: '買房和買地借不到那麼多錢', hurt: { who: '營建', why: '房子賣得慢，建商資金壓力變大', cats: ['營建房地產'] }, help: { who: '', why: '沒有明顯受惠的產業', cats: [] },
    wrong: ['管制比市場預期輕', '建案早就賣完，等著完工認列獲利'] },
  { id: 'twdup', name: '台幣急升', q: '新台幣 (急升 OR 狂升 OR 飆升 OR 升破 OR 大升)',
    must: [/台幣/, /急升|狂升|大升|飆升|升破|暴升|勁升|強升/], not: /貶/,
    stuck: '外銷收到的美元換回來變少', hurt: { who: '工業電腦、機械、紡織、保險', why: '報價用美元的外銷廠有匯兌損失；壽險的海外資產縮水', cats: ['工業電腦', '機械自動化', '紡織', '保險'] }, help: { who: '食品、造紙、航空', why: '原料用美元買進、賣給台灣人，成本下降', cats: ['食品', '造紙', '航空'] },
    wrong: ['幾天內又貶回去', '公司事先做了避險'] },
  { id: 'twddown', name: '台幣急貶', q: '新台幣 (急貶 OR 重貶 OR 貶破 OR 大貶)',
    must: [/台幣/, /急貶|重貶|大貶|貶破|狂貶|暴貶/], not: /升/,
    stuck: '進口原料變貴', hurt: { who: '食品、造紙、航空', why: '原料用美元買進、賣給台灣人，成本上升', cats: ['食品', '造紙', '航空'] }, help: { who: '工業電腦、機械、紡織', why: '報價用美元，換回台幣變多', cats: ['工業電腦', '機械自動化', '紡織'] },
    wrong: ['貶值是因為外資大賣台股', '客戶要求降價，把匯差拿走'] },
  { id: 'oilup', name: '油價大漲', q: '(油價 OR 原油) (大漲 OR 飆漲 OR 暴漲 OR 飆升 OR 急漲)',
    must: [/油價|原油|布蘭特|西德州/, /大漲|飆|暴漲|急漲|勁揚|噴|漲逾|破百/], not: /跌|回落|中油|汽油|柴油/,
    stuck: '燃料和石化原料變貴', hurt: { who: '航空、物流、輪胎', why: '燃料是最大成本，運費很難馬上調漲', cats: ['航空', '物流運輸', '輪胎橡膠'] }, help: { who: '塑化', why: '手上的庫存變貴，產品報價跟著漲', cats: ['塑化'], ids: ['6505'] },
    wrong: ['衝突很快結束，油價回跌', '需求太弱，塑化產品漲不上去'] },
  { id: 'shipblock', name: '航線受阻', q: '(紅海 OR 蘇伊士 OR 巴拿馬運河 OR 塞港 OR 荷莫茲) (航運 OR 貨櫃 OR 運價)',
    must: [/紅海|蘇伊士|巴拿馬運河|塞港|荷莫茲|霍爾木茲|繞道|碼頭.*罷工|罷工.*碼頭/, /航運|貨櫃|運價|貨輪|商船|航商|船/], not: /復航|恢復|解除|重返|重啟/,
    stuck: '船要繞路或排隊，可以用的船變少', hurt: { who: '輪胎、紡織、居家用品', why: '貨送得慢、運費變貴，出口廠要多付錢', cats: ['輪胎橡膠', '紡織', '居家生活'] }, help: { who: '海運', why: '運價上漲，船公司賺更多', cats: ['海運'] },
    wrong: ['航線很快恢復', '新船太多，運價漲不久'] },
  { id: 'quake', name: '台灣強震', q: '地震 (停工 OR 台積電 OR 晶圓廠 OR 竹科 OR 南科)',
    must: [/地震|強震/, /停工|台積電|晶圓|竹科|南科|中科|產線|疏散|停機/], not: /日本|能登|土耳其|演練|年前|周年|週年|熊本|加州/,
    stuck: '晶圓和面板產線停機，在製品報廢', hurt: { who: '晶圓代工、面板', why: '停機和報廢會影響當季獲利', cats: ['晶圓代工', '面板'] }, help: { who: '水泥、鋼鐵', why: '修復和重建需要材料', cats: ['水泥', '鋼鐵'] },
    wrong: ['一兩天就復工，損失很小', '停產讓報價上漲，受傷的反而漲'] },
  { id: 'memup', name: '記憶體漲價', q: '(記憶體 OR DRAM OR NAND) (漲價 OR 缺貨 OR 調漲 OR 供不應求)',
    must: [/記憶體|DRAM|NAND|HBM/i, /漲價|缺貨|調漲|供不應求|喊漲|合約價.*漲|報價.*漲/], not: /跌|下滑|砍|降價|止漲/,
    stuck: '記憶體供給不夠', hurt: { who: '電腦、伺服器', why: '記憶體是筆電和電腦的重要成本，漲價會吃掉利潤', cats: ['電腦與伺服器'] }, help: { who: '記憶體、封裝測試', why: '報價和庫存價值一起上升', cats: ['記憶體', '封裝測試'] },
    wrong: ['股價早就漲過頭', '客戶已經囤貨，之後反而減少下單'] },
  { id: 'capexup', name: '雲端大廠增加資本支出', q: '資本支出 (微軟 OR Google OR Meta OR 亞馬遜 OR 雲端 OR CSP)',
    must: [/資本支出|資本開支/, /微軟|谷歌|Google|Alphabet|Meta|亞馬遜|Amazon|雲端|CSP|甲骨文|四大/i, /上調|上修|調高|增加|提高|擴大|大增|加碼|新高|倍|飆/], not: /下修|削減|調降|縮減|放緩|疑慮|泡沫/,
    stuck: 'AI 伺服器和零件需求變大', hurt: { who: '', why: '沒有明顯受傷的產業', cats: [] }, help: { who: 'AI 伺服器、散熱、電源、電路板材料、光通訊', why: '伺服器組裝、散熱、電源、電路板材料和光通訊的訂單增加', cats: ['散熱', '電源', 'PCB材料', '光通訊'], ids: AI },
    wrong: ['數字沒有超過市場預期', '錢花在自研晶片或土地，不是伺服器'] },
  { id: 'aidoubt', name: 'AI 需求疑慮', q: 'AI (泡沫 OR 砍單 OR 過度投資 OR 需求疑慮)',
    must: [/AI|人工智慧|DeepSeek/i, /泡沫|砍單|過度投資|過剩|需求疑慮|取消.*資料中心|削減/], not: /無虞|消除|化解|不是泡沫|沒有泡沫|非泡沫|沒泡沫|未泡沫/,
    stuck: '市場懷疑 AI 訂單能不能持續', hurt: { who: 'AI 伺服器、散熱、電源、電路板材料、光通訊', why: '先前漲最多、估值最高，最先被賣', cats: ['散熱', '電源', 'PCB材料', '光通訊'], ids: AI }, help: { who: '電信、食品、金控', why: '獲利穩定，資金會躲過來', cats: ['電信', '食品', '金控'] },
    wrong: ['大廠財報證明訂單還在增加', '只是短期獲利了結'] },
  { id: 'tsmccapex', name: '台積電擴產', q: '台積電 (資本支出 OR 擴廠 OR 擴產 OR 加碼投資)',
    must: [/台積/, /資本支出|擴廠|擴產|加碼|新廠|建廠|蓋廠/, /上調|上修|調高|擴大|加碼|增加|新高|擴產|擴廠|新廠|建廠|蓋廠/], not: /下修|調降|延後|放緩|暫停|縮減/,
    stuck: '設備、材料和無塵室的需求變大', hurt: { who: '', why: '沒有明顯受傷的產業', cats: [] }, help: { who: '半導體設備、廠務工程、半導體材料', why: '蓋廠和裝機的訂單增加', cats: ['半導體設備', '廠務工程', '半導體材料'] },
    wrong: ['廠蓋在國外，台灣供應商分不到', '市場早就知道'] },
  { id: 'powerup', name: '電價調漲', q: '電價 (調漲 OR 漲幅 OR 審議會)',
    must: [/電價/, /調漲|漲幅|漲\s?\d|上漲|調升/], not: /凍漲|不漲|不調|緩漲|調降|降價/,
    stuck: '用電多的工廠成本上升', hurt: { who: '鋼鐵、水泥、造紙、塑化', why: '電費佔成本高，產品又很難漲價', cats: ['鋼鐵', '水泥', '造紙', '塑化'] }, help: { who: '綠能、重電', why: '自己發電、省電和電網更新變得更划算', cats: ['綠能', '重電'] },
    wrong: ['漲幅比預期小，或大用戶不漲', '產品報價跟著調漲'] },
  { id: 'rareearth', name: '中國管制稀土出口', q: '稀土 (管制 OR 出口限制 OR 禁令)',
    must: [/稀土|鎵|鍺/, /管制|限制|禁止|許可|斷供|禁令/], not: /放寬|暫停|解除|恢復|取消|暫緩/,
    stuck: '馬達、磁鐵和部分晶片材料缺料', hurt: { who: '汽車零件、機器人零件', why: '電動車和機器人的馬達需要稀土磁鐵', cats: ['汽車與零件'], ids: ['2049', '4540', '1590', '2359', '4583', '8374'] }, help: { who: '貴金屬回收', why: '回收和提煉貴重金屬的公司報價上漲', cats: [], ids: ['1785', '9955', '8390'] },
    wrong: ['只管軍事用途，民用照常出貨', '中美談成協議，很快解除'] },
  { id: 'drill', name: '中國對台軍演', q: '軍演 (台海 OR 解放軍 OR 圍台 OR 環台)',
    must: [/軍演|演習|圍台|環台/, /台海|解放軍|共軍|中共|環台|圍台|東部戰區/], not: /美菲|美韓|漢光|結束|日本|菲律賓/,
    stuck: '旅客和航班受影響，外資擔心風險', hurt: { who: '觀光、航空', why: '旅客取消行程，航班要繞道', cats: ['觀光餐旅', '航空'] }, help: { who: '航太國防、無人機', why: '國防預算和無人機需求增加', cats: ['航太國防'], ids: ['8033', '2645', '4572', '5222'] },
    wrong: ['幾天就結束，市場不當一回事', '軍工股只漲一天'] },
  { id: 'copperup', name: '銅價大漲', q: '銅價 (大漲 OR 新高 OR 飆漲 OR 飆升)',
    must: [/銅價|倫銅|期銅/, /創.*高|新高|大漲|飆|突破|勁揚|暴漲/], not: /跌|回落/,
    stuck: '銅原料變貴', hurt: { who: '家電、連接器', why: '用銅多，成本上升但很難馬上漲價', cats: ['家電', '連接器'] }, help: { who: '電線電纜', why: '電線電纜照銅價報價，手上的庫存變貴', cats: ['電線電纜'] },
    wrong: ['銅價很快回跌，庫存變成損失', '需求不好，漲價轉嫁不出去'] },
  { id: 'steelup', name: '鋼價調漲', q: '(中鋼 OR 鋼價) (調漲 OR 漲價 OR 盤價)',
    must: [/中鋼|鋼價|寶鋼/, /調漲|漲價|全面漲|漲\s?\d|上漲/], not: /跌|降|平盤|股價|工會|調薪/,
    stuck: '鋼材變貴', hurt: { who: '機械、機構件、汽車零件', why: '用鋼多，成本上升', cats: ['機械自動化', '機構件', '汽車與零件'] }, help: { who: '鋼鐵', why: '報價和庫存價值上升', cats: ['鋼鐵'] },
    wrong: ['只是反映原料成本，利差沒變大', '下游買氣很弱，漲價撐不住'] },
];

// ---------- 從新聞標題判斷有沒有發生 ----------
// 兩天內至少 4 家不同媒體報導，而且是前 28 天平均的 3 倍以上；平常就天天有人報的題材，要 20 家以上而且是平均的 2 倍以上。
// 觸發後 28 天內不重複。20 家那一條是用 2026-12-10 聯準會升息、12-22 晶片出口管制法案校正的：只看 3 倍會漏掉這兩件。
export const RULE = { minSources: 4, ratio: 3, bigSources: 20, bigRatio: 2, look: 28, cool: 28 };
export const isBig = (n, avg) => { const b = Math.max(0.5, avg); return (n >= RULE.minSources && n >= RULE.ratio * b) || (n >= RULE.bigSources && n >= RULE.bigRatio * b); };
const FORUM = /股市爆料同學會|PTT|Mobile01|Dcard|論壇|口袋證券|口袋學堂|股感|StockFeel/i;
const dec = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
const twDate = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// 不用 DOMParser，背景程式和 Node 都能跑
export function parseRss(xml) {
  return [...String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, x]) => {
    const g = (t) => dec((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || '');
    const source = g('source'), at = Date.parse(g('pubDate'));
    let title = g('title');
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
    return { title, link: g('link'), source, at, date: Number.isFinite(at) ? twDate(at) : '' };
  }).filter((x) => x.title && x.date && /^https:\/\//.test(x.link) && !FORUM.test(x.source + x.title));
}
export const matches = (ev, title) => ev.must.every((r) => r.test(title)) && !ev.not.test(title);
export const newsUrl = (q, from, to) => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} after:${from} before:${to}`)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`;

// days：{ 日期: 那天報導的媒體（陣列）或家數 } → 從 from 到 to 每一次觸發 [{ date, n }]
const size = (v) => (Array.isArray(v) ? v.length : v || 0);
export function triggers(days, from, to, last = null) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (last && d <= addDays(last, RULE.cool)) continue;
    const a = days[d], b = days[addDays(d, -1)];
    const n = Array.isArray(a) && Array.isArray(b) ? new Set([...a, ...b]).size : size(a) + size(b);
    if (n < RULE.minSources) continue;
    let base = 0;
    for (let k = 2; k < 2 + RULE.look; k++) base += size(days[addDays(d, -k)]);
    if (!isBig(n, base / (RULE.look / 2))) continue;
    out.push({ date: d, n });
    last = d;
  }
  return out;
}
export function byDay(items) {
  const o = {};
  for (const x of items) { const l = (o[x.date] ||= []); if (!l.includes(x.source)) l.push(x.source); }
  return o;
}
// 一堆講同一件事的標題裡，挑和其他標題用字最像的（最能代表這件事），每家媒體一則
const grams = (t) => { const s = t.replace(/[\s\p{P}\p{S}]/gu, ''), g = new Set(); for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2)); return g; };
export function headlines(items, date, n = 4) {
  const near = items.filter((i) => i.date === date || i.date === addDays(date, -1)).slice(0, 80), cnt = {}, G = near.map((x) => grams(x.title));
  for (const g of G) for (const k of g) cnt[k] = (cnt[k] || 0) + 1;
  const score = near.map((x, i) => [x, [...G[i]].reduce((s, k) => s + cnt[k] - 1, 0) / Math.sqrt(G[i].size + 4), G[i]]).sort((a, b) => b[1] - a[1]);
  const seen = new Set(), out = [];
  for (const [x, , g] of score) {
    // 同一家只留一則，幾乎一樣的標題（轉載）也只留一則
    if (seen.has(x.source) || out.some((o) => { let c = 0; for (const k of g) if (o.g.has(k)) c++; return c > 0.7 * Math.min(g.size, o.g.size); })) continue;
    seen.add(x.source); out.push({ g, x });
    if (out.length >= n) break;
  }
  return out.map(({ x }) => ({ title: x.title, link: x.link, source: x.source, date: x.date }));
}
