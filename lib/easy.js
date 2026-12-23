// 大字版（easy.html）的句子：把一檔股票今天的狀況寫成幾句白話，畫面和語音用同一份。純計算，可在 Node 測試。
export const dayText = (d) => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`;
const price = (p) => p.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: p < 50 ? 2 : p < 500 ? 1 : 0 });
const move = (p) => (Math.abs(p) < 0.05 ? '平盤' : `${p > 0 ? '漲' : '跌'} ${Math.abs(p).toFixed(1)}%`);
const tenth = (x) => { const n = Math.round(x * 10); return n < 1 ? '不到 1 檔' : `${n} 檔`; };

// 今天為什麼漲跌：decompose() 的結果
function why(d) {
  if (!d) return '';
  const w = d.r > 0 ? '漲' : '跌', k = d.why?.k;
  if (k === 'flat') return Math.abs(d.r) < 0.5 ? '幾乎沒動。' : '漲跌不大。';
  if (k === 'mkt') return `主要是整個股市都在${w}。`;
  if (k === 'peer') return `主要是${d.cat ? `「${d.cat}」這一類` : '同業'}一起${w}。`;
  if (k === 'own') return `大盤和同業沒有這樣${w}，主要是它自己的原因。`;
  return '大盤、同業和它自己的原因都有。';
}
function eventText(e) {
  const d = dayText(e.date), cash = String(e.note || '').match(/現金股利 ([\d.]+) 元/);
  if (/營收公布期限/.test(e.t)) return `${d}前會公布上個月的營收。`;
  if (/財報公布期限/.test(e.t)) return `${d}前會公布財報。`;
  if (/^法說會/.test(e.t)) return `${d}開法說會。`;
  if (/^除/.test(e.t)) return `${d}${e.t}${cash ? `，每股配 ${Number(cash[1])} 元` : ''}。`;
  return `${d}：${e.t}。`;
}
// x：{ name, close, pct, date, today, parts, hold, stop, alert, warn: { end, mins }, rs, revDown, opLoss, low60, high60, odds, events }
export function easyLines(x) {
  const alerts = [], notes = [], c = x.close;
  if (x.warn?.end) alerts.push(`被列為處置股到 ${dayText(x.warn.end)}，這段時間買賣比較慢成交。`);
  if (x.stop > 0 && c <= x.stop) alerts.push(`已經跌破你設的停損 ${price(x.stop)} 元。`);
  if (x.alert?.below > 0 && c < x.alert.below) alerts.push(`低於你設的提醒價 ${price(x.alert.below)} 元。`);
  if (x.alert?.above > 0 && c > x.alert.above) alerts.push(`高於你設的提醒價 ${price(x.alert.above)} 元。`);
  if (x.rs != null && x.rs <= 10) alerts.push('最近兩三個月的走勢，在全市場最弱的一成。過去這種股票後來多半比別人差，先弄清楚原因。');
  if (x.revDown >= 2) alerts.push(`營收已經連續 ${x.revDown} 個月比去年少。`);
  if (x.opLoss) alerts.push('本業從賺錢變成虧錢。');
  if (x.low60) alerts.push('股價創了三個月來的新低。');
  if (x.high60) notes.push('股價創了三個月來的新高。');
  for (const e of x.events || []) notes.push(eventText(e));
  const odds = x.odds ? `以前條件像它這樣的股票，接下來三個月內，每 10 檔大約有 ${tenth(x.odds.up)}漲過兩成、${tenth(x.odds.dn)}跌過兩成。` : '';
  return { price: c == null ? '今天沒有行情。' : `${x.date === x.today ? '今天' : dayText(x.date)}收 ${price(c)} 元，${move(x.pct)}。`, why: why(x.parts), alerts, notes, odds };
}
// 最上面的總結
export function easySummary({ index, rows, date, today }) {
  const up = rows.filter((r) => r.pct >= 0.05).length, dn = rows.filter((r) => r.pct <= -0.05).length, flat = rows.filter((r) => r.pct != null).length - up - dn, hot = rows.filter((r) => r.lines.alerts.length);
  return [
    index ? `${date === today ? '今天' : dayText(date)}大盤${move(index.pct)}。` : '',
    rows.length ? `你的 ${rows.length} 檔裡，漲 ${up} 檔、跌 ${dn} 檔${flat ? `、沒動 ${flat} 檔` : ''}。` : '還沒有自選股。',
    rows.length ? (hot.length ? `要注意的有 ${hot.length} 檔：${hot.map((r) => r.name).join('、')}。` : '沒有要特別處理的事。') : '',
  ].filter(Boolean);
}
// 給語音唸的版本：拿掉千分位、把百分比和符號改成唸得順的說法
export const spoken = (t) => String(t).replace(/(\d),(?=\d{3})/g, '$1').replace(/\.0%/g, '%').replace(/ ?(\d+(?:\.\d+)?)%/g, '百分之$1').replace(/[「」]/g, '').replace(/（([^）]*)）/g, '，$1，').replace(/-KY/g, '').replace(/\s+/g, ' ').trim();
export const speech = (r) => [r.name, r.lines.price, r.lines.why, ...r.lines.alerts, ...r.lines.notes].filter(Boolean).map(spoken);
