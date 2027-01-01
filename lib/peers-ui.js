// 同業與集團：同一張表換名單（同業、同環節、同一集團）、換欄位（股價、財務）。4.9 由三張表併成一張。
// initPeers({ state, nameOf, stockLink }) 之後呼叫 render()；只在打開「同業與關聯」時才算。
import { $, esc, fmtP, sPct, tone, segHTML } from './format.js';
import { priceDigits } from './indicators.js';
import { peerSet, peerRows } from './sectors.js';
import { loadChains, peerGroups, rankIn, finOf, singles } from './chain.js';
import { latestMonth } from './condition.js';
import { monthBack } from './cycle.js';
import { loadGroups, groupOf, relText } from './groups.js';
import { readPrefix, fundSnapshot } from './backfill.js';
import { equalWeightReturnIndex } from './market-index.js';
import { isFinancial } from './quality.js';
import { fineAll } from './classify.js';

// [鍵, 欄名, 說明]
export const COLS = {
  price: [['close', '收盤'], ['r1', '今日'], ['r5', '5 日'], ['r20', '20 日'], ['vr', '量比', '今天成交量除以前 20 天平均'], ['fs', '外資', '連續買超或賣超幾天'], ['pe', '本益比', '低的排前面'],
    ['revYoy', '營收年增', '最新一個月營收對去年同月'], ['epsYoy', 'EPS 年增', '今年累計 EPS 對去年同期'], ['corr', '相關', '每日漲跌的連動程度，1 代表完全同步']],
  fin: [['rev', '近四季營收'], ['share', '占比', '占這份名單裡台灣上市櫃公司營收的比例'], ['growth', '營收成長'], ['gm', '毛利率'], ['gmChg', '一年變化'], ['om', '營益率'], ['omChg', '一年變化']],
};
// 本身置頂，其餘依欄位由大到小（本益比由小到大），沒有資料的排最後。themed：同題材的排前面，只用在預設排序
export function sortRows(rows, k, themed = false) {
  const val = (x) => (x[k] == null || (k === 'pe' && !(x[k] > 0)) ? null : x[k]);
  return rows.slice().sort((a, b) => {
    if (!!a.self !== !!b.self) return a.self ? -1 : 1;
    if (themed && !!a.themed !== !!b.themed) return a.themed ? -1 : 1;
    const va = val(a), vb = val(b);
    if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
    return k === 'pe' ? va - vb : vb - va;
  });
}
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const num = (v, d = 1) => (v == null ? '–' : `<b class="num ${tone(v)}">${sPct(v, d)}</b>`);
// 一句話：近 20 日比大盤與名單、5 日名次、本益比貴或便宜。mk20：全市場近 20 日平均
export function priceSummary(rows, mk20 = null) {
  const self = rows.find((r) => r.self), others = rows.filter((r) => !r.self);
  if (!self || !others.length) return '';
  const out = [`近 20 日 ${num(self.r20)}${mk20 == null ? '' : `，全市場平均 ${num(mk20)}`}，名單裡其他 ${others.length} 檔平均 ${num(mean(others.map((r) => r.r20).filter((x) => x != null)))}`];
  const by5 = sortRows(rows.map((r) => ({ ...r, self: false, me: r.self })), 'r5').filter((r) => r.r5 != null), at = by5.findIndex((r) => r.me) + 1;
  if (at) out.push(`5 日漲幅排第 ${at}／${by5.length}`);
  const pes = others.map((r) => r.pe).filter((x) => x > 0).sort((a, b) => a - b), med = pes.length >= 3 ? pes[Math.floor((pes.length - 1) / 2)] : null;
  if (self.pe > 0 && med) out.push(`本益比 ${self.pe.toFixed(1)} 倍，中位數 ${med.toFixed(1)} 倍（${self.pe < med * 0.9 ? '比較便宜' : self.pe > med * 1.1 ? '比較貴' : '差不多'}）`);
  return out.join('。') + '。';
}
const rate = (v) => (v == null ? '–' : `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`);
const yi = (v) => (v == null ? '–' : `${(v / 1e8).toLocaleString('en-US', { maximumFractionDigits: v >= 1e10 ? 0 : 1 })} 億`);
// 財務名次四格與一句話。r：rankIn 的結果
export function finSummary(r) {
  const pp = (v) => (v == null ? '&nbsp;' : `一年${v >= 0 ? '增加' : '減少'} ${Math.abs(v).toFixed(1)} 個百分點`);
  const cell = (i) => (i.rank == null ? `<div class="vp"><span class="muted small">${i.label}</span><b>–</b><span class="muted small">資料不足</span></div>`
    : `<div class="vp"><span class="muted small">${i.label}</span><b class="num">第 ${i.rank}<small> / ${i.n} 家</small></b><span class="small num">${rate(i.value)}・中位數 ${rate(i.median)}</span><span class="muted small num">${pp(i.chg)}</span></div>`);
  const { up, down } = r;
  const trend = !up.length && !down.length ? '一年來變化不大。' : `一年來${up.length ? `${up.join('、')}<b>進步</b>` : ''}${up.length && down.length ? '，' : ''}${down.length ? `${down.join('、')}<b>退步</b>` : ''}。`;
  return `<div class="vp-row eq-row">${r.items.map(cell).join('')}</div><p class="small">${trend}</p>`;
}

// 逐季毛利率與逐月營收年增：看誰先轉彎。最多列營收最大的 12 家，自己一定在最上面
export function trendTable(ids, { fq, rev, nameOf, stockLink, id, size = () => 0, n = 12 }) {
  const list = [id, ...ids.filter((x) => x !== id).sort((a, b) => size(b) - size(a))].slice(0, n).map((x) => ({ id: x, q: new Map(singles(fq, x).map((s) => [s.k, s.rev > 0 && s.gp != null ? (s.gp / s.rev) * 100 : null])) }));
  const last = Math.max(0, ...list.flatMap((x) => [...x.q.keys()])), K = last ? Array.from({ length: 8 }, (_, i) => last - 7 + i) : [], ym = latestMonth(rev), M = ym ? Array.from({ length: 12 }, (_, i) => monthBack(ym, 11 - i)) : [];
  const c = (v, p) => (v == null ? '<td class="muted">–</td>' : `<td class="${p == null || Math.abs(v - p) < 0.5 ? '' : v > p ? 'up' : 'down'}">${rate(v)}</td>`), y = (x, m) => { const v = rev['rev:' + m]?.[x]; return v && v[0] != null && v[2] > 0 ? (v[0] / v[2] - 1) * 100 : null; };
  const nm = (x) => `<td class="l${x === id ? ' hold' : ''}">${stockLink(x, nameOf(x))}</td>`;
  return `<tbody><tr class="pt-h"><th class="l">毛利率</th>${K.map((k) => `<th>${String(Math.floor(k / 4)).slice(2)}Q${(k % 4) + 1}</th>`).join('')}<th colspan="${Math.max(1, 12 - K.length)}"></th></tr>${list.map((x) => `<tr>${nm(x.id)}${K.map((k, i) => c(x.q.get(k), i ? x.q.get(K[i - 1]) : null)).join('')}<td colspan="${Math.max(1, 12 - K.length)}"></td></tr>`).join('')}
    <tr class="pt-h"><th class="l">營收年增</th>${M.map((m) => `<th>${m.slice(2).replace('-', '/')}</th>`).join('')}</tr>${list.map((x) => `<tr>${nm(x.id)}${M.map((m) => { const v = y(x.id, m); return `<td class="${v == null ? 'muted' : tone(v)}">${v == null ? '–' : sPct(v, 0)}</td>`; }).join('')}</tr>`).join('')}</tbody>`;
}

export function initPeers({ state, nameOf, stockLink }) {
  const ui = { id: null, list: 'fine', seg: 0, view: 'price', sort: { price: 'corr', fin: 'rev' } };
  let memo = { fq: null, map: null }, seq = 0;

  function chg(x, n) {
    const d = x['d' + n], r = x['r' + n];
    if (r == null) return '–';
    return `${d == null ? '' : (d > 0 ? '+' : d < 0 ? '−' : '') + fmtP(Math.abs(d), priceDigits(x.close))}<small>${sPct(r, 1)}</small>`;
  }
  const CELL = {
    close: (x) => fmtP(x.close), r1: (x) => chg(x, 1), r5: (x) => chg(x, 5), r20: (x) => chg(x, 20), vr: (x) => (x.vr == null ? '–' : x.vr.toFixed(1)),
    fs: (x) => (x.fs > 0 ? `連 ${x.fs} 買` : x.fs < 0 ? `連 ${-x.fs} 賣` : '–'), pe: (x) => (x.pe > 0 ? x.pe.toFixed(1) : '–'),
    revYoy: (x) => (x.revYoy == null ? '–' : sPct(x.revYoy, 1)), epsYoy: (x) => (x.epsYoy == null ? '–' : sPct(x.epsYoy, 1)), corr: (x) => (x.self ? '–' : x.corr == null ? '–' : x.corr.toFixed(2)),
    rev: (x) => yi(x.rev), share: (x) => (x.share == null ? '–' : x.share.toFixed(1) + '%'), growth: (x) => (x.growth == null ? '–' : sPct(x.growth, 1)),
    gm: (x) => rate(x.gm), om: (x) => rate(x.om),
    gmChg: (x) => (x.gmChg == null ? '–' : (x.gmChg >= 0 ? '+' : '−') + Math.abs(x.gmChg).toFixed(1)), omChg: (x) => (x.omChg == null ? '–' : (x.omChg >= 0 ? '+' : '−') + Math.abs(x.omChg).toFixed(1)),
  };
  const TONED = new Set(['r1', 'r5', 'r20', 'fs', 'revYoy', 'epsYoy', 'growth', 'gmChg', 'omChg']);
  function table(view, rows, { rel = null, share = true } = {}) {
    const cols = COLS[view].filter(([k]) => share || k !== 'share'), k = ui.sort[view];
    return `<thead><tr><th class="l">股票</th>${rel ? '<th class="l">關係</th>' : ''}${cols.map(([c, l, t]) => `<th aria-sort="${c === k ? (c === 'pe' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-sort" data-k="${c}"${t ? ` title="${esc(t)}"` : ''}>${l}</button></th>`).join('')}</tr></thead><tbody>${rows.map((x) => `<tr${x.self ? ' class="self"' : ''}><td class="l${x.self || state.watch.includes(x.id) ? ' hold' : ''}">${x.self ? esc(nameOf(x.id)) : stockLink(x.id, nameOf(x.id))} <span class="muted small">${x.id}</span>${x.themed && !x.self ? ' <span class="tag small">同題材</span>' : ''}</td>${rel ? `<td class="l small">${esc(rel(x.id))}</td>` : ''}${cols.map(([c]) => `<td class="${/^r\d/.test(c) ? 'chg ' : ''}${TONED.has(c) ? tone(x[c]) : ''}">${CELL[c](x)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  }

  async function render() {
    const id = state.cur, me = ++seq;
    if (!id || state.tab !== 'rel') return;
    const [fq, chains, gr] = await Promise.all([readPrefix('fq:').catch(() => ({})), loadChains(), loadGroups()]);
    if (me !== seq) return;
    const m = state.market, ready = m?.dates?.length >= 2;
    state.fine ||= fineAll(state.clsOv || {});
    if (memo.fq !== fq) memo = { fq, map: new Map() };
    const fins = (x) => { if (!memo.map.has(x)) memo.map.set(x, finOf(fq, x)); return memo.map.get(x); };
    if (ui.id !== id) Object.assign(ui, { id, list: 'fine', seg: 0 });

    // 三種名單：同業（題材加細分類）、同環節（櫃買中心產業鏈）、同一集團
    const set = ready ? peerSet(m, state.info, id, state.fine) : null;
    const segs = peerGroups(chains, id, () => true, state.fine).filter((g) => g.src !== 'plugin').slice(0, 12), grp = groupOf(gr, id);
    const lists = [set?.ids.length > 1 && { v: 'fine', l: `同業 ${set.ids.length - 1} 檔` }, segs.length && { v: 'seg', l: '同環節' }, grp && { v: 'group', l: `${grp.name} ${grp.members.length} 檔` }].filter(Boolean);
    if (!lists.some((x) => x.v === ui.list)) ui.list = lists[0]?.v || 'fine';
    $('peerList').hidden = lists.length < 2;
    $('peerList').innerHTML = segHTML(lists, ui.list);
    $('peerView').innerHTML = segHTML([{ l: '股價', v: 'price' }, { l: '財務', v: 'fin' }, { l: '逐季走勢', v: 'trend' }], ui.view);
    const seg = segs[Math.min(ui.seg, segs.length - 1)];
    $('peerSeg').hidden = ui.list !== 'seg' || segs.length < 2;
    $('peerSeg').innerHTML = segs.map((g, i) => `<option value="${i}"${g === seg ? ' selected' : ''}>${esc(g.short.length > 22 ? g.short.slice(0, 21) + '…' : g.short)} ${g.ids.length} 家</option>`).join('');
    const out = (sum, tbl, note) => {
      $('peerSum').innerHTML = sum;
      $('peerTbl').innerHTML = tbl;
      $('peerBox').hidden = !tbl;
      $('peerNote').innerHTML = note;
    };
    if (!lists.length) return out(`<p class="empty">${ready ? '找不到同業分類，可以在上面的關聯脈絡自行加入比較對象。' : '全市場行情載入後顯示。'}</p>`, '', '');
    const cur = ui.list === 'fine' ? { ids: set.ids, themed: set.themed, name: [...new Set(set.sources)].join('、') } : ui.list === 'seg' ? { ids: seg.ids, name: seg.name, us: seg.us, code: seg.code } : { ids: grp.members.map((x) => x.id), name: '' };
    const rel = ui.list === 'group' ? (x) => { const y = grp.members.find((z) => z.id === x); return y ? relText(y, grp, nameOf) : ''; } : null;
    const from = `<a href="etf.html#find=${id}">哪些 ETF 有它</a>。` + (ui.list === 'group' ? `名單依證交所、櫃買中心公布的大股東與董事持股整理，同集團不代表會一起漲。<a href="radar.html#group=${id}">在產業關係看</a>。` : `名單：${esc(cur.name)}${cur.code ? `（<a href="radar.html#chain=${cur.code}">看這條產業鏈的資金動向</a>）` : ''}。`);

    if (ui.view === 'trend') {
      const rev = await readPrefix('rev:').catch(() => ({})); if (me !== seq) return;
      return out('', trendTable([id, ...cur.ids.filter((x) => x !== id)], { fq, rev, nameOf, stockLink, id, size: (x) => fins(x)?.rev || 0 }), from);
    }
    if (ui.view === 'fin') {
      if (!fins(id)) return out(`<p class="empty">${isFinancial((state.info[id]?.industries || []).join('、')) ? '金融業沒有毛利率，這裡的比法不適用。' : '財報資料還不足四季，補齊後才會出現。'}</p>`, '', from);
      const ids = cur.ids.filter((x) => fins(x)), r = rankIn({ ids }, id, fins);
      const rows = sortRows(r.rows.map((x) => ({ ...x, self: x.id === id })), ui.sort.fin === 'share' && rel ? 'rev' : ui.sort.fin);
      return out(rel || ids.length < 5 ? '' : finSummary(r), table('fin', rows, { rel, share: !rel }), `近四季，截至 ${r.me.label}${ids.length < cur.ids.length ? `；${cur.ids.length} 檔裡有 ${ids.length} 檔有財報可比` : ''}。${from}${rel ? '' : '營收是整家公司的，不是只有這個產品，產品線多的公司占比會偏大；占比只算台灣上市櫃公司，不是全球市占。'}${cur.us?.length ? `國外同業（官方名單，有些已被併購）：${esc(cur.us.join('、'))}。` : ''}`);
    }
    if (!ready) return out('<p class="empty">全市場行情載入後顯示。</p>', '', from);
    const { rows: base, days } = peerRows(m, state.info, id, cur.ids, cur.themed);
    state.peerFund ||= {};
    const draw = () => {
      const rows = sortRows(base.map((r) => ({ ...r, ...(state.peerFund[r.id] || {}) })), ui.sort.price, ui.list === 'fine' && ui.sort.price === 'corr');
      const ix = equalWeightReturnIndex(m), mk20 = ix.length > 20 ? (ix.at(-1).close / ix.at(-21).close - 1) * 100 : null;
      out(`<p class="small num">${priceSummary(rows, mk20)}</p>`, table('price', rows, { rel }), `${from}相關係數為近 ${days} 個交易日。點欄位名稱可以排序。`);
    };
    draw();
    // 本益比、營收、EPS：讀本機的全市場資料，讀到再補上
    const miss = base.map((r) => r.id).filter((x) => !(x in state.peerFund));
    if (!miss.length) return;
    const f = await fundSnapshot(miss).catch(() => ({}));
    for (const x of miss) state.peerFund[x] = f[x] || {};
    if (me === seq) draw();
  }

  $('peerList').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { ui.list = b.dataset.v; render(); } });
  $('peerView').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { ui.view = b.dataset.v; render(); } });
  $('peerSeg').addEventListener('change', (e) => { ui.seg = Number(e.target.value); render(); });
  $('peerTbl').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { ui.sort[ui.view] = b.dataset.k; render(); } });
  return { render };
}
