// 每種資料更新到哪一天、什麼時候取得、多久更新一次。設定裡看得到
import { esc } from './format.js';
import { stampOf } from './remote.js';
import { localKeys } from './storage.js';
export async function dataStatus(now = Date.now()) {
  const keys = await localKeys(), last = (p) => keys.filter((k) => k.startsWith(p)).sort().at(-1)?.slice(p.length), g = await chrome.storage.local.get(['mktIndex', 'annsAt', 'annsMine', 'tdcc', 'pg:etf', 'pg:etf-w', 'pg:world', 'pg:insiders', 'stockinfo', 'usEarnings']), pg = (k) => g['pg:' + k], arc = keys.filter((k) => k.startsWith('arc:')).sort().slice(-12), A = await chrome.storage.local.get(arc);
  const arcDay = (p) => arc.filter((k) => A[k]?.[p] && Object.keys(A[k][p]).length > 300).at(-1)?.slice(4), idx = Object.entries(g.mktIndex || {}).filter(([, v]) => v === 'ok').map(([d]) => d), W = pg('world')?.v || {}, q = last('fq:');
  const R = (name, d, at, days, from, how) => ({ name, d: d || null, at, days, from, how, ...stampOf({ d, at, days, now }) });
  return [
    R('全市場股價', idx.sort().at(-1) || last('mkt:'), null, 6, '證交所、櫃買中心', '每個交易日下午'), R('三大法人', arcDay('i'), null, 6, '證交所、櫃買中心', '每個交易日下午'), R('融資融券', arcDay('m'), null, 6, '證交所、櫃買中心', '每個交易日晚上'),
    R('月營收', last('rev:'), null, 75, '公開資訊觀測站', '每月 10 日前後'), { name: '季財報', day: q ? q.replace('Q', ' 年第 ') + ' 季' : '還沒有', at: '', from: '公開資訊觀測站', how: '每季' }, R('重大訊息', g.annsAt ? new Date(g.annsAt + 8 * 3600e3).toISOString().slice(0, 10) : null, g.annsAt, 3, '證交所、櫃買中心', '打開時，兩小時一次'), R('大戶持股', Object.keys(g.tdcc?.data || {}).sort().at(-1), g.tdcc?.fetchedAt, 14, '集保結算所', '每週五'),
    R('ETF 淨值與規模', pg('etf')?.v.date, pg('etf')?.v.at, 6, '證交所', '每晚'), R('ETF 成分股', Object.values(pg('etf-w')?.v.w || {}).map((x) => x.d).sort().at(-1), pg('etf-w')?.v.at, 8, '投信、ETF 資訊網', '每晚'), R('董監持股與質押', pg('insiders')?.v.ym, pg('insiders')?.v.at, 75, '公開資訊觀測站', '每月'),
    ...[['fut', 7], ['pcr', 7], ['fx', 7], ['us', 7], ['m', 75], ['ord', 75], ['exp', 75], ['co', 150]].filter(([k]) => W[k]).map(([k, n]) => R(W[k].name, W[k].d, W[k].at, n, { fut: '期交所', pcr: '期交所', fx: '央行、Yahoo', us: '美國財政部', m: '央行', ord: '經濟部', exp: '財政部', co: 'Yahoo' }[k], n < 10 ? '每晚' : n < 100 ? '每月' : '每季')),
  ];
}
export const statusHTML = (l) => `<table class="tbl num ds"><thead><tr><th class="l">資料</th><th class="l">資料日</th><th class="l">取得時間</th><th class="l">來源</th><th class="l">多久更新</th></tr></thead><tbody>${l.map((x) => `<tr><td class="l">${esc(x.name)}</td><td class="l${x.stale ? ' warn-t' : ''}">${x.day === '不明' ? '還沒有' : esc(x.day)}${x.stale ? '（舊）' : ''}</td><td class="l">${esc(x.at) || '–'}</td><td class="l">${esc(x.from)}</td><td class="l">${esc(x.how)}</td></tr>`).join('')}</tbody></table>`;
