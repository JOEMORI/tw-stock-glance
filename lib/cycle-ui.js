// 產業頁的「景氣」與「資金輪動」，以及選股頁的「多重訊號」。計算在 cycle.js
import { esc, sPct, tone, md } from './format.js';
import { STATES, PAST, PAST_MULTI, FLOWS, flowOf } from './cycle.js';
export const badge = (s) => (s ? `<span class="cy-b s-${s}">${STATES[s][0]}</span>` : '<span class="muted small">看不出來</span>');
const heat = (v, full, t, title = '') => { if (v == null || !Number.isFinite(v)) return `<td class="cy-c muted">–</td>`; const k = Math.min(1, Math.abs(v) / full); return `<td class="cy-c num" style="--k:${(k * 34).toFixed(0)}%;--c:var(--${v >= 0 ? 'up' : 'down'})"${title ? ` title="${esc(title)}"` : ''}>${t}</td>`; };
const z = (v) => (v == null ? v : Math.round(v * 10) / 10 || 0); // 避免寫出「−0.0」
const pt = (x) => { const v = z(x); return v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`; };
const pastText = (k) => { const [a, w] = PAST[k]; return `${a === 0 ? '和市場差不多' : `${a > 0 ? '多漲' : '少漲'} ${Math.abs(a).toFixed(1)} 點`}（${w}% 贏過市場）`; };

export function heatHTML(rows, { open = '', nameOf }) {
  const order = { grow: 0, up: 1, turn: 2, mix: 3, weak: 4 };
  const l = rows.slice().sort((a, b) => (order[a.s] ?? 9) - (order[b.s] ?? 9) || (b.o.now ?? -999) - (a.o.now ?? -999));
  return `<div class="table-box"><table class="tbl cy-tbl"><thead><tr><th class="l">產業</th><th class="l">現在的狀態</th><th title="最近三個月營收合計，比去年同期">營收年增</th><th title="和更早的三個月相比，年增率變快還是變慢">比前一期</th><th title="最近一季毛利率，比去年同一季多幾個百分點">毛利率變化</th><th title="外資加投信近 20 天買賣超，占成交金額的比例">法人</th><th title="近 20 天平均漲跌，比全市場平均多幾個百分點">股價強弱</th></tr></thead><tbody>${l.map((x) => {
    const o = x.o, d = o.now != null && o.was != null ? o.now - o.was : null;
    return `<tr class="cy-r" data-g="${esc(x.name)}"><td class="l"><button type="button" class="cy-n" aria-expanded="${open === x.name}">${esc(x.name)}</button></td><td class="l">${badge(x.s)}</td>${heat(o.now, 60, sPct(o.now, 0), `${o.n} 家合計，${o.ym.replace('-', ' 年 ')} 月止`)}${heat(d, 30, pt(d))}${heat(o.dgm, 5, pt(o.dgm), o.ql ? `${o.ql} 毛利率 ${o.gm?.toFixed(1)}%` : '')}${heat(x.inst?.pct, 5, x.inst ? sPct(z(x.inst.pct), 1) : '–')}${heat(x.st?.ex, 12, pt(x.st?.ex))}</tr>${open === x.name ? `<tr class="cy-d"><td class="l" colspan="7">${detail(x, nameOf)}</td></tr>` : ''}`;
  }).join('')}</tbody></table></div>`;
}
function detail(x, nameOf) {
  const m = x.o.mon, hi = Math.max(10, ...m.map((v) => Math.abs(v[1] ?? 0))), neg = m.some((v) => v[1] < 0), H = 84, z = neg ? H * 0.68 : H, w = 46;
  const bars = m.map(([d, v], i) => { if (v == null) return ''; const h = Math.max(1, (Math.abs(v) / hi) * (v >= 0 ? z : H - z) * 0.82), y = v >= 0 ? z - h : z; return `<g><title>${d} ${sPct(v, 1)}</title><rect x="${i * w + 12}" y="${y.toFixed(1)}" width="22" height="${h.toFixed(1)}" rx="2" fill="var(--${v >= 0 ? 'up' : 'down'})"></rect><text x="${i * w + 23}" y="${(v >= 0 ? y - 4 : y + h + 12).toFixed(1)}" text-anchor="middle">${v.toFixed(0)}%</text><text class="ax" x="${i * w + 23}" y="${H + 26}" text-anchor="middle">${+d.slice(5)} 月</text></g>`; }).join('');
  const t = x.turn, note = [...t.good.map((s) => `<li class="up">${s}</li>`), ...t.bad.map((s) => `<li class="down">${s}</li>`)].join('');
  return `<div class="cy-dd"><div><b>合計營收年增率</b><svg viewBox="0 0 ${w * 6} ${H + 32}" class="cy-bars" role="img" aria-label="近六個月營收年增率"><line x1="0" x2="${w * 6}" y1="${z}" y2="${z}"></line>${bars}</svg></div>
    <div><b>${STATES[x.s]?.[0] || '看不出來'}</b><p>${STATES[x.s]?.[1] || '金融業 2026 年換會計制度，營收不能和去年比；建商交屋才認列營收，每月起伏很大。這兩種不判斷'}。</p><p>${x.o.n} 家裡 ${x.o.up == null ? '–' : Math.round((x.o.up * x.o.n) / 100)} 家營收成長。${x.o.gm == null ? '' : `毛利率 ${x.o.gm.toFixed(1)}%（${x.o.ql}）。`}</p>${note ? `<b>三個月來的變化</b><ul>${note}</ul>` : ''}</div>
    <div><b>公司</b><p>${x.ids.slice(0, 30).map((id) => `<a href="dashboard.html#${id}">${esc(nameOf(id))}</a>`).join('、')}${x.ids.length > 30 ? ` 等 ${x.ids.length} 家` : ''}</p>${x.map ? `<button type="button" class="btn" data-map="${esc(x.name)}">看上下游圖</button>` : ''}</div></div>`;
}
export function turnHTML(rows) {
  const g = rows.filter((x) => x.turn.good.length >= 2 || (x.turn.changed && x.turn.good.length && ['turn', 'up', 'grow'].includes(x.turn.to))), b = rows.filter((x) => !g.includes(x) && (x.turn.bad.length >= 2 || (x.turn.changed && x.turn.bad.length && ['weak', 'mix'].includes(x.turn.to))));
  const li = (x, k) => `<li><button type="button" class="cy-n" data-g="${esc(x.name)}">${esc(x.name)}</button>${x.turn.changed ? ` <span class="muted small">${STATES[x.turn.from][0]} → </span>${badge(x.turn.to)}` : ''}<small>${x.turn[k].join('、')}</small></li>`;
  return `<div class="cy-two"><div><h4>剛轉好 ${g.length}</h4>${g.length ? `<ul>${g.map((x) => li(x, 'good')).join('')}</ul>` : '<p class="muted small">目前沒有。</p>'}</div><div><h4>剛轉差 ${b.length}</h4>${b.length ? `<ul>${b.map((x) => li(x, 'bad')).join('')}</ul>` : '<p class="muted small">目前沒有。</p>'}</div></div>`;
}
export const cyclePast = () => `<p>狀態只說明公司營運好不好，不是買點。2019 年 7 月以來，之後三個月和全市場平均比：持續擴張${pastText('grow')}，持續疲弱${pastText('weak')}，所有產業平均${pastText('base')}。剛轉好的產業${pastText('better')}，沒有比較會漲。用 28 個官方產業別驗證；自己整理的主題是 2026 年才挑的，拿來算過去會太好看，所以不用。</p>`;

// 資金輪動圖：橫軸成交比重變化，縱軸比市場多漲多少。四個角落各代表一種狀況
export function flowSVG(rows, { mine = new Set() } = {}) {
  if (!rows.length) return '<p class="empty">全市場行情至少要 45 天才能比較，補齊後就會出現。</p>';
  const W = 760, H = 440, L = 46, R = 16, T = 26, B = 44, lim = (f, lo) => Math.max(lo, ...rows.map((x) => Math.abs(f(x)))) * 1.08, X = Math.min(120, lim((x) => x.chg, 20)), Y = Math.min(60, lim((x) => x.ex, 6));
  const sq = (v, m) => Math.sign(v) * Math.sqrt(Math.min(1, Math.abs(v) / m)); // 開根號：多數產業擠在中間，放大中間才看得清楚
  const px = (v) => L + ((sq(v, X) + 1) / 2) * (W - L - R), py = (v) => T + ((1 - sq(v, Y)) / 2) * (H - T - B), cx = px(0), cy = py(0);
  const big = Math.max(...rows.map((x) => x.share)), used = rows.map((x) => { const r = 5 + Math.sqrt(x.share / big) * 13, a = px(x.chg), b = py(x.ex); return [a - r, b - r, a + r, b + r]; }), lab = [];
  for (const x of rows.slice().sort((a, b) => b.share - a.share)) { // 字不重疊才寫，沒寫到的滑過去或看下面的表
    const a = px(x.chg), b = py(x.ex), r = 5 + Math.sqrt(x.share / big) * 13, d = r * 0.7, nm = x.name.split(' / ')[0], w = [...nm].reduce((s, c) => s + (c < '\u2e80' ? 7.5 : 12.5), 0); // 圖上寫簡稱：封測、矽光子
    for (const [dx, dy] of [[r + 4, 0], [-r - 4 - w, 0], [-w / 2, -r - 9], [-w / 2, r + 9], [d + 4, -d - 7], [d + 4, d + 7], [-d - 4 - w, -d - 7], [-d - 4 - w, d + 7]]) { const q = [a + dx, b + dy - 7, a + dx + w, b + dy + 7]; if (q[0] < 2 || q[2] > W - 2 || q[1] < T || q[3] > H - B || used.some((u) => q[0] < u[2] && q[2] > u[0] && q[1] < u[3] && q[3] > u[1])) continue; used.push(q); lab.push(`<text x="${(a + dx).toFixed(1)}" y="${(b + dy + 4).toFixed(1)}">${esc(nm)}</text>`); break; }
  }
  const Q = (k, x, y, an) => `<text class="q" x="${x}" y="${y}" text-anchor="${an}">${FLOWS[k][0]}</text>`;
  const side = Object.entries(FLOWS).map(([k, [t, d]]) => { const l = rows.filter((x) => flowOf(x) === k).sort((a, b) => b.share - a.share); return `<div><b><span class="cy-dot ${k}"></span>${t}</b><small>${d}</small><p>${l.map((x) => `<button type="button" class="cy-l${mine.has(x.name) ? ' mine' : ''}" data-g="${esc(x.name)}">${esc(x.name)}</button>`).join('') || '<span class="muted small">沒有</span>'}</p></div>`; }).join('');
  return `<div class="cy-fw"><svg viewBox="0 0 ${W} ${H}" class="cy-flow" role="img" aria-label="資金輪動圖"><rect class="hot" x="${cx}" y="${T}" width="${W - R - cx}" height="${cy - T}"></rect><line x1="${L}" x2="${W - R}" y1="${cy}" y2="${cy}"></line><line x1="${cx}" x2="${cx}" y1="${T}" y2="${H - B}"></line>
    ${Q('in', W - R - 6, T - 8, 'end')}${Q('calm', L + 4, T - 8, 'start')}${Q('trap', W - R - 6, H - B + 16, 'end')}${Q('out', L + 4, H - B + 16, 'start')}
    <text class="ax" x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle">成交比重變化，近 20 天比前 40 天，最右 +${X.toFixed(0)}%（中間放大顯示）</text><text class="ax" transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">比市場多漲　最上 +${Y.toFixed(0)} 點</text>
    ${rows.map((x) => { const r = 5 + Math.sqrt(x.share / big) * 13; return `<circle class="${flowOf(x)}${mine.has(x.name) ? ' mine' : ''}" data-g="${esc(x.name)}" tabindex="0" cx="${px(x.chg).toFixed(1)}" cy="${py(x.ex).toFixed(1)}" r="${r.toFixed(1)}"><title>${esc(x.name)}：成交比重 ${x.share.toFixed(1)}%，變化 ${sPct(x.chg, 0)}，比市場 ${pt(x.ex)} 點</title></circle>`; }).join('')}${lab.join('')}</svg><div class="cy-side">${side}</div></div>`;
}
export function flowTable(rows) {
  const l = rows.slice().sort((a, b) => b.chg - a.chg);
  return `<details class="cy-more"><summary>看數字</summary><div class="table-box"><table class="tbl num"><thead><tr><th class="l">產業</th><th>占全市場成交</th><th>比重變化</th><th>比市場多漲</th><th>贏過市場的公司</th><th class="l">狀況</th></tr></thead><tbody>${l.map((x) => `<tr><td class="l">${esc(x.name)}</td><td>${x.share.toFixed(1)}%</td><td class="${tone(x.chg)}">${sPct(x.chg, 0)}</td><td class="${tone(x.ex)}">${pt(x.ex)}</td><td>${Math.round(x.up)}%</td><td class="l">${FLOWS[flowOf(x)][0]}</td></tr>`).join('')}</tbody></table></div></details>`;
}
export const flowPast = () => `<p>只看成交比重變大沒有用，2019 年 7 月以來之後三個月${pastText('shareUp')}。比重變大而且股價也強的${pastText('in')}；比重變大、股價卻弱的${pastText('trap')}，要小心。</p>`;

export function multiHTML(l, { nameOf, mine, date }) {
  const s = (v) => (v == null ? '<span class="muted">–</span>' : v ? '<b class="cy-y">有</b>' : '<span class="muted">沒有</span>'), all = l.filter((x) => x.F && x.C && x.T).sort((a, b) => b.rs - a.rs), my = l.filter((x) => mine.has(x.id));
  const tr = (x, three) => `<tr><td class="l"><a href="dashboard.html#${x.id}">${esc(nameOf(x.id))}</a> <span class="muted small num">${x.id}</span></td>${three ? `<td>${s(x.F)}</td><td>${s(x.C)}</td><td>${s(x.T)}</td>` : ''}<td class="${tone(x.now)}">${x.now == null ? '–' : sPct(x.now, 0)}</td><td class="${tone(x.dgm)}">${pt(x.dgm)}</td><td class="${tone(x.chip)}">${sPct(x.chip, 1)}</td><td>${x.rs ?? '–'}</td><td class="${tone(x.r20)}">${sPct(x.r20, 1)}</td></tr>`;
  const T = (r, three = false) => `<div class="table-box"><table class="tbl num"><thead><tr><th class="l">股票</th>${three ? '<th>基本面</th><th>籌碼</th><th>技術</th>' : ''}<th>近三月營收年增</th><th>毛利率年差</th><th>法人買超占成交</th><th>走勢</th><th>近 20 天</th></tr></thead><tbody>${r.map((x) => tr(x, three)).join('')}</tbody></table></div>`;
  const [a, w, h1, h2, n] = PAST_MULTI.all;
  return `<p>三件事同時轉好：<b>${all.length} 檔</b>${date ? `（行情 ${md(date)}）` : ''}</p>${all.length ? T(all.slice(0, 40)) : '<p class="empty">今天沒有三項都符合的股票。</p>'}${my.length ? `<h3 class="sub-title">你的自選股</h3>${T(my, true)}` : ''}
    <ul class="muted small pk-how"><li>基本面：近三個月營收比去年多、比前一期快，而且毛利率比去年同季高。籌碼：外資加投信近 20 天買超占成交 2% 以上。技術：走勢在全市場前三成，股價在月線之上。每天成交 2,000 萬元以上才列。</li>
    <li>過去準不準：2022 年 10 月到 2026 年 9 月共 ${n.toLocaleString('en-US')} 次，之後三個月平均比全市場多漲 ${a} 個百分點（前半 ${h1}、後半 ${h2}），還沒扣買賣成本。但只有 ${w}% 贏過平均，是少數大漲的拉高，買一兩檔不一定遇得到。只有基本面加技術也有 ${PAST_MULTI.FT[0]}，籌碼幫助不大。這段期間大盤多半在漲。</li><li>拿來縮小研究範圍，不是買進名單。</li></ul>`;
}
