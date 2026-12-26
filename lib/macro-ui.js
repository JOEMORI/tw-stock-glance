// 市場頁的「國際與總經」：匯率、利率、貨幣、外銷訂單、出口、期貨與選擇權。每張卡寫一句現在怎樣、資料是哪一天的。
import { esc, sPct } from './format.js';
import { stampHTML } from './remote.js';
const at = (l, n) => l.at(-1 - Math.min(n, l.length - 1)), ym = (d) => `${+d.slice(5, 7)} 月`;
export function spark(l, { pct = false, zero = false } = {}) {
  const v = l.filter((x) => Number.isFinite(x[1])); if (v.length < 3) return ''; const W = 240, H = 54, y = v.map((x) => x[1]), lo = Math.min(...y, ...(zero ? [0] : [])), hi = Math.max(...y, ...(zero ? [0] : [])), s = hi - lo || 1, X = (i) => (i / (v.length - 1)) * (W - 8) + 2, Y = (a) => 4 + ((hi - a) / s) * (H - 8);
  const f = (n) => (pct ? `${n.toFixed(1)}%` : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
  return `<svg viewBox="0 0 ${W} ${H}" class="mc-sp" role="img" aria-label="走勢：從 ${f(y[0])} 到 ${f(y.at(-1))}">${zero && lo < 0 && hi > 0 ? `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}"></line>` : ''}<polyline points="${v.map((x, i) => `${X(i).toFixed(1)},${Y(x[1]).toFixed(1)}`).join(' ')}"></polyline><circle cx="${X(v.length - 1).toFixed(1)}" cy="${Y(y.at(-1)).toFixed(1)}" r="3.5"></circle>${v.map((x, i) => `<rect x="${(X(i) - (W / v.length) / 2).toFixed(1)}" y="0" width="${(W / v.length).toFixed(1)}" height="${H}"><title>${x[0]}　${f(x[1])}</title></rect>`).join('')}</svg>`;
}
const card = (w, key, t, big, say, line, days) => { const o = w[key]; return `<div class="mc"><h4>${t}</h4><b class="mc-v num">${big}</b><p>${say}</p>${line}<p>${stampHTML({ d: o.d, at: o.at, days, src: '來源', url: o.url }, { esc })}</p></div>`; };
const NAMES = { ele: '電子零組件', ict: '伺服器與資通訊', mach: '機械', elec: '電機', metal: '鋼鐵金屬', plas: '塑橡膠', opt: '光學儀器', trans: '運輸工具', text: '紡織' };
export function macroHTML(w) {
  if (!w) return '<p class="empty">每晚整理一次，第一次更新後才會出現。</p>';
  const out = { near: [], far: [] };
  if (w.fut?.v?.length) { const l = w.fut.v, [d, f, t] = l.at(-1), p = at(l, 1); out.near.push(card(w, 'fut', '外資台指期貨', `${f < 0 ? '淨空' : '淨多'} ${Math.abs(f).toLocaleString('en-US')} 口`, `${l.length > 1 && p[0] !== d ? `比前一天${f > p[1] ? '偏多' : '偏空'} ${Math.abs(f - p[1]).toLocaleString('en-US')} 口。` : ''}投信${t >= 0 ? '淨多' : '淨空'} ${Math.abs(t).toLocaleString('en-US')} 口。常是替手上的股票避險，淨空不等於看壞。`, spark(l.map((x) => [x[0], x[1]]), { zero: true }), 7)); }
  if (w.pcr?.v?.length) { const l = w.pcr.v, v = l.at(-1)[1], m = l.reduce((s, x) => s + x[1], 0) / l.length; out.near.push(card(w, 'pcr', '選擇權賣買權比', `${v.toFixed(0)}%`, `近 ${l.length} 天平均 ${m.toFixed(0)}%。比平常低，代表買買權的人相對多。`.replace('比平常低，代表買買權的人相對多', v < m - 10 ? '比平常低，買權相對多' : v > m + 10 ? '比平常高，賣權相對多' : '和平常差不多'), spark(l, { pct: true }), 7)); }
  if (w.fx?.v?.length) { const l = w.fx.v, v = l.at(-1)[1], b = at(l, 20)[1]; out.near.push(card(w, 'fx', '新台幣兌美元', v.toFixed(3), `比一個月前${v > b ? '貶值' : '升值'} ${Math.abs((v / b - 1) * 100).toFixed(1)}%。貶值對外銷電子的營收有利，進口成本變高。最近幾週用 Yahoo，央行公布後換成官方數字。`, spark(l), 7)); }
  if (w.us?.v?.length) { const l = w.us.v, x = l.at(-1), b = at(l, 20), g = x[2] - x[1]; out.near.push(card(w, 'us', '美國十年期公債利率', `${x[2].toFixed(2)}%`, `比一個月前${x[2] >= b[2] ? '高' : '低'} ${Math.abs(x[2] - b[2]).toFixed(2)} 點。兩年期 ${x[1].toFixed(2)}%，${g < 0 ? '短天期比較高，過去常出現在景氣放慢前' : '長天期比較高，屬正常'}。利率上升對高本益比股票不利。`, spark(l.map((r) => [r[0], r[2]]), { pct: true }), 7)); }
  if (w.m?.v?.length) { const l = w.m.v, x = l.at(-1), g = x[1] - x[2]; out.far.push(card(w, 'm', '貨幣供給年增率', `M1B ${x[1].toFixed(1)}%`, `M2 是 ${x[2].toFixed(1)}%。活錢（M1B）成長${g >= 0 ? '比較快，股市資金較充裕' : '比較慢，股市資金動能偏弱'}，相差 ${Math.abs(g).toFixed(1)} 點。`, spark(l.map((r) => [r[0], r[1]]), { pct: true }), 75)); }
  const yo = (l) => l.filter((x) => x[2] != null).map((x) => [x[0], x[2]]);
  if (w.ord?.v?.all?.length) { const v = w.ord.v, x = v.all.at(-1), p = v.all.at(-2); out.far.push(card(w, 'ord', '外銷訂單', `年增 ${sPct(x[2], 0)}`, `${ym(x[0])} ${(x[1] / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })} 億美元，上個月年增 ${sPct(p?.[2], 0)}。電子產品 ${sPct(v.ele?.at(-1)?.[2], 0)}、資訊通訊 ${sPct(v.ict?.at(-1)?.[2], 0)}。通常比出口早一到三個月反映。`, spark(yo(v.all), { pct: true, zero: true }), 75)); }
  if (w.exp?.v?.all?.length) { const v = w.exp.v, x = v.all.at(-1); out.far.push(card(w, 'exp', '出口', `年增 ${sPct(x[2], 0)}`, `${ym(x[0])} ${(x[1] / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })} 億美元。`, `${spark(yo(v.all), { pct: true, zero: true })}<ul class="mc-l">${Object.entries(NAMES).map(([k, n]) => [n, v[k]?.at(-1)?.[2]]).filter((r) => r[1] != null).sort((a, b) => b[1] - a[1]).map(([n, y]) => `<li><span>${n}</span><b class="num ${y > 0 ? 'up' : 'down'}">${sPct(y, 0)}</b></li>`).join('')}</ul>`, 75)); }
  return `<h3 class="sub-title">每天看</h3><div class="mc-g">${out.near.join('') || '<p class="empty">還沒有資料。</p>'}</div><h3 class="sub-title">每月看</h3><div class="mc-g">${out.far.join('') || '<p class="empty">還沒有資料。</p>'}</div>
    <p class="muted small">期貨與選擇權從 2026/12 起逐日累積，期交所的公開資料只給最新一天。這些是大環境，沒有驗證過能不能預測股價，也不列入綜合判斷。工業生產指數、美國聯準會資料庫目前沒有可以讓程式讀的公開來源，利率改用美國財政部公布的。</p>`;
}
