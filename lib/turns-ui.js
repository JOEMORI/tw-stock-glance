// 「有什麼變了」與選股的「營運轉折」。計算在 turns.js
import { esc, sPct, tone, md } from './format.js';
import { badge } from './cycle-ui.js';
import { TURNS, TURN_N, turnWord } from './turns.js';
const pt = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
const why = (l) => l.map((x) => (x.to ? `<span class="muted small">營運</span> ${badge(x.from)} → ${badge(x.to)}` : `<span class="${x.up ? 'up' : 'down'}">${x.up ? '▲' : '▼'} ${esc(x.k ? TURNS[x.k][0] : x.t)}</span>`)).join('　');
const MOVE = { new: ['新增', 'up'], out: ['剔除', 'down'] };
// d：{ now, old, groups, stocks, news:[{id,d,s}], etf:[…], clients:[{k,name,t}], idx:[…], hasMine }
export function diffHTML(d, { nameOf, fundOf, mine }) {
  const { now, old } = d, co = (id) => `<a href="dashboard.html#${esc(id)}">${esc(nameOf(id))}</a>`, B = (t, v, u, f) => { const a = v(now.breadth), b = v(old.breadth); return a == null || b == null ? '' : `<div><small>${t}</small><b class="num">${f(a)}${u}</b><small class="num">${Math.abs(a - b) < 0.5 ? '和那天差不多' : `那天 ${f(b)}${u}`}</small></div>`; };
  const r0 = (v) => Math.round(v).toLocaleString('en-US'), up = (b) => (b && b.adv + b.dec ? (b.adv / (b.adv + b.dec)) * 100 : null);
  const by = {}; for (const x of d.stocks) (by[x.id] ||= { why: [], li: [] }).why = x.why; for (const a of d.news) (by[a.id] ||= { why: [], li: [] }).li.push(`<span class="num muted">${md(a.d)}</span> <a href="dashboard.html#${esc(a.id)}/news">${esc(a.s.length > 60 ? a.s.slice(0, 59) + '…' : a.s)}</a>`);
  // ETF：新增、剔除一定寫；加減碼天天都有，只在一面倒（差三檔以上）時寫檔數
  const E = {}; for (const e of d.etf) ((E[e.id] ||= { new: new Set(), out: new Set(), add: new Set(), cut: new Set() })[e.kind]).add(e.fund);
  for (const [id, x] of Object.entries(E)) {
    const t = ['new', 'out'].filter((k) => x[k].size).map((k) => { const f = [...x[k]]; return `<span class="${MOVE[k][1]}">${MOVE[k][0]}</span> ${f.slice(0, 3).map((y) => `<a href="etf.html#one=${esc(y)}">${esc(fundOf(y))}</a>`).join('、')}${f.length > 3 ? ` 等 ${f.length} 檔` : ''}`; });
    if (Math.abs(x.add.size - x.cut.size) >= 3) t.push(`${x.add.size} 檔加碼、${x.cut.size} 檔減碼`);
    if (t.length) (by[id] ||= { why: [], li: [] }).li.push(`ETF　${t.join('　')}`);
  }
  const mineL = Object.entries(by).sort((a, b) => b[1].why.length + b[1].li.length - a[1].why.length - a[1].li.length);
  const good = (x) => x.why.filter((w) => w.up).length - x.why.filter((w) => !w.up).length, G = d.groups.slice().sort((a, b) => Math.abs(good(b)) - Math.abs(good(a)) || b.why.length - a.why.length);
  const gl = (l) => (l.length ? `<ul>${l.map((x) => `<li><a class="cy-n" href="radar.html#cycle=${encodeURIComponent(x.name)}">${mine.has(x.name) ? '● ' : ''}${esc(x.name)}</a><small>${why(x.why)}</small></li>`).join('')}</ul>` : '<p class="muted small">沒有。</p>');
  return `<div class="df-t">${B('當天上漲的股票', up, '%', r0)}${B('站上月線的股票', (b) => b?.above, '%', r0)}${B('創 20 日新高', (b) => b?.nh, ' 家', r0)}${B('創 20 日新低', (b) => b?.nl, ' 家', r0)}</div>
    <h3 class="sub-title">你的股票</h3>${!d.hasMine ? '<p class="empty">還沒有自選股。</p>' : mineL.length ? `<ul class="df-l">${mineL.map(([id, x]) => `<li><b>${co(id)}</b><div>${x.why.length ? `<p>${why(x.why)}</p>` : ''}${x.li.slice(0, 4).map((t) => `<p>${t}</p>`).join('')}${x.li.length > 4 ? `<p class="muted small">還有 ${x.li.length - 4} 則，在個股頁的新聞。</p>` : ''}</div></li>`).join('')}</ul>` : '<p class="muted small">這段期間沒有明顯的變化。</p>'}
    <h3 class="sub-title">產業</h3><div class="cy-two"><div><h4>變好</h4>${gl(G.filter((x) => good(x) > 0))}</div><div><h4>變差</h4>${gl(G.filter((x) => good(x) <= 0))}</div></div>
    ${d.clients.length || d.idx.length ? `<h3 class="sub-title">國外客戶與指數</h3><ul class="df-l">${d.clients.map((c) => `<li><b><a href="radar.html#client=${esc(c.k)}">${esc(c.name)}</a></b><div><p>${esc(c.t)}</p></div></li>`).join('')}${d.idx.map((x) => `<li><b><a href="etf.html#rev">${esc(x.name)}</a></b><div><p>${md(x.eff)} 起換成分股${x.add.length ? `，納入 ${x.add.map((r) => esc(r[1])).join('、')}` : ''}${x.out.length ? `，刪除 ${x.out.map((r) => esc(r[1])).join('、')}` : ''}</p></div></li>`).join('')}</ul>` : ''}
    <details class="cy-more"><summary>怎麼比的</summary><p class="small">用電腦裡已有的行情、法人、營收和季報，把那一天重新算一次再比，只用那天已經公布的數字。營收算到 ${esc(now.ym || '–')}，那天是 ${esc(old.ym || '–')}。法人看近 20 天外資加投信占成交的比例：股票從賣超變成買超 2% 以上、產業 0.5% 以上才算轉向。營運轉折過去有沒有用，寫在選股的「<a href="radar.html#pick=turn">營運轉折</a>」。</p></details>`;
}
const W = { yes: '過去有差', some: '有一點差別', no: '過去看不出差別' };
export function turnPickHTML(l, { key, nameOf, mine, ym, n = 40 }) {
  const count = Object.fromEntries(Object.keys(TURNS).map((k) => [k, l.filter((x) => x.f.includes(k)).length])), [name, what, [a, win, , beat]] = TURNS[key];
  const hit = l.filter((x) => x.f.includes(key)).sort((x, y) => mine.has(y.id) - mine.has(x.id) || (y.rs ?? 0) - (x.rs ?? 0)), c = (v, f) => `<td class="${tone(v)}">${v == null ? '–' : f(v)}</td>`;
  return `<div class="cat-seg" role="group" aria-label="選一種轉折">${Object.entries(TURNS).map(([k, t]) => `<button type="button" data-turn="${k}" aria-pressed="${k === key}">${t[0]} ${count[k]}</button>`).join('')}</div>
    <p><b>${name}：</b>${what}。</p>
    <p class="tp-w ${turnWord(key)}"><b>${W[turnWord(key)]}</b>　之後 60 個交易日平均比市場${a >= 0 ? '多' : '少'} ${Math.abs(a).toFixed(1)} 個百分點，${TURN_N} 期裡 ${win} 期比較好。${beat}% 的股票贏過平均${a > 0 && beat < 50 ? '，靠少數大漲的拉高' : ''}。</p>
    ${hit.length ? `<div class="table-box"><table class="tbl num"><thead><tr><th class="l">股票</th><th>單月營收年增</th><th>前三個月</th><th>近三月年增</th><th>毛利率年差</th><th>走勢</th><th>近 20 天</th><th class="l">同時還有</th></tr></thead><tbody>${hit.slice(0, n).map((x) => `<tr class="${mine.has(x.id) ? 'mine' : ''}"><td class="l"><a href="dashboard.html#${x.id}">${esc(nameOf(x.id))}</a> <span class="muted small">${x.id}</span></td>${c(x.mon[0], (v) => sPct(v, 0))}<td class="small">${x.mon.slice(1).reverse().map((v) => (v == null ? '–' : sPct(v, 0))).join(' → ')}</td>${c(x.now, (v) => sPct(v, 0))}${c(x.dgm, pt)}<td>${x.rs ?? '–'}</td>${c(x.r20, (v) => sPct(v, 1))}<td class="l small">${x.f.filter((k) => k !== key).map((k) => TURNS[k][0]).join('、') || '–'}</td></tr>`).join('')}</tbody></table></div>${hit.length > n ? `<button type="button" class="btn" data-turnmore>再看 40 檔（還有 ${hit.length - n} 檔）</button>` : ''}` : '<p class="empty">今天沒有符合的股票。</p>'}
    <ul class="muted small pk-how"><li>每天成交 2,000 萬元以上才列，金融和建商不看。你的自選股排最前面，其餘照走勢由強到弱。營收到 ${esc(ym || '–')}。</li><li>成績是 2019 年 7 月起，每月 13 日後第一個交易日選、隔天收盤買，和同一天所有合格股票的平均比，還沒扣買賣成本。六種都列出來，沒用的也照寫。拿來縮小研究範圍，不是買進名單。</li></ul>`;
}
