// 族群圖解的畫面：市場頁的整張圖、個股頁的「在產業的位置」、大事拆解的族群連結。純字串，可在 Node 測試。
// opt：{ esc, link(id, name?), nameOf(id), mine:Set, calc(ids) 或 null, nums(id) 或 null, sPct, tone, md, today, events }。
// nums 是 co-nums.js 的 coNums（月營收年增、近四季毛利率），沒有就只看文字。
// 行情還沒下載完時 calc 是 null，只看文字。events：{ 範本代號: { rec, active } }，沒有就不顯示成績。
import { MAPS, NOT_COUNTED, SHARE, idsOf, isSide, linksOf, mainPlacesOf, mapOf, mapsOfEvent, placesOf } from './group-map.js';
import { curatedChart, inChart } from './flow-map.js';
import { flowHTML, whereText, legendHTML, bizText } from './flow-ui.js';
import { topAnn } from './co-anns.js';
import { OUTLOOK, OUTLOOK_DATE, STALE_DAYS, isOldNow, nowOf } from './group-outlook.js';
import { stageNums, whereOf } from './co-nums.js';
import { linkNote, linkSummary } from './link-check.js';

export const mapHref = (name, id = '') => `radar.html#map=${encodeURIComponent(name)}${id ? `:${id}` : ''}`;
// 一則近況：年月、誰說的、內容、來源連結。超過半年標「較舊」，沒留下出處的照實寫
function nowHTML(id, { esc, today = Date.now() }, map = '') {
  const n = nowOf(id, map);
  if (!n) return '';
  const old = isOldNow(n[0], today);
  return `<p class="gmap-now${old ? ' old' : ''}">${esc(n[0])}${old ? '<span class="gmap-stale">較舊</span>' : ''} ${n[2] === '整理' || n[1].startsWith(n[2]) ? '' : `${esc(n[2])}：`}${esc(n[1])}${n[3] ? ` <a href="${esc(n[3])}" target="_blank" rel="noopener">來源</a>` : n[2] === '財報' ? '' : '<span class="muted">（沒留下出處）</span>'}</p>`;
}
// 這門生意占那家公司營收多少，附期間、誰說的、來源；沒有數字的寫原因
const NOSHARE = { 沒公布: (w) => `公司沒有公布${w}占營收多少`, 開發中: (w) => `${w}產品還在開發或驗證，還沒量產`, 已接單: (w) => `接到${w}訂單，還沒大量出貨`, 小量出貨: (w) => `${w}產品小量出貨，沒有公布占比`, 暫停過: (w) => `${w}業務曾經暫停` };
export function shareText(id, map) {
  const s = SHARE[map]?.of[id], w = SHARE[map]?.word;
  return !s ? '' : s[0] == null ? NOSHARE[s[1]](w) : `${w}占營收${/^\d/.test(s[1]) ? ' ' : ''}${s[1]}（${s[2]}，${s[3]}）`;
}
const shareHTML = (id, map, esc) => { const t = shareText(id, map), u = SHARE[map]?.of[id]?.[4]; return t ? `<p class="gmap-share">${esc(t)}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">來源</a>` : ''}</p>` : ''; };
// 官方公告：圖上每家一則，個股頁全部。anns：代號 → [{ d, k, s }]，沒載入就不顯示
const annLine = (x, { esc, md = String }) => `<span class="gmap-kind">${esc(x.k)}</span>${esc(md(x.d))} ${esc(x.s)}`;
function annHTML(id, opt, all = false) {
  const l = opt.anns?.[id];
  if (!opt.anns) return '';
  if (!l?.length) return all ? '<p class="muted small">近 45 天沒有和營運有關的公告。</p>' : '';
  if (!all && !topAnn(l)) return '';
  return all ? `<p class="small"><b>近 45 天的公司公告</b></p><ul class="gmap-anns">${l.map((x) => `<li>${annLine(x, opt)}</li>`).join('')}</ul>` : `<p class="gmap-ann">${annLine(topAnn(l), opt)}</p>`;
}
const annNote = (opt) => (opt.anns ? '<p class="muted small">公告取自證交所、櫃買中心每天公布的重大訊息，保留 45 天，圖上每家列和營運最有關的一則，個股頁最多三則。金額照公告寫的，有好幾筆時不列。例行公告（法說會通知、股利、人事、背書保證）不列。</p>' : '');
const ageDays = (today, at) => Math.floor((today - Date.parse(at)) / 864e5);
const oldNote = (today, at = OUTLOOK_DATE) => (ageDays(today, at) > STALE_DAYS ? `<p class="gmap-old">這些內容是 ${at.replaceAll('-', '/')} 整理的，已經 ${ageDays(today, at)} 天，可能過期。</p>` : '');
const move = (ids, { calc, sPct, tone }) => { const r = calc?.(ids); return r ? `<p class="small"><span class="num ${tone(r.ex5)}">近 5 日比大盤 ${sPct(r.ex5, 1)}</span>${r.n > 1 ? `<span class="muted num">，${r.n} 檔有 ${Math.round(r.up * r.n)} 檔贏</span>` : ''}</p>` : ''; };
const nob = (l) => l.map((x) => `<span class="gmap-nb">${x}</span>`).join(' ');
const p1 = (v) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
const big = (v, sPct) => (v > 999 ? '+999% 以上' : sPct(v, 1));
// 一家公司的營收與毛利率；括號是和前一年比（百分點）
function numHTML(id, { nums, sPct, tone }) {
  const x = nums?.(id);
  if (!x) return '';
  const y = x.kind === 'build' ? x.growth : x.yoy, out = [];
  if (y != null) out.push(`${x.kind === 'build' ? '近四季' : `${Number(x.ym.slice(5))} 月`}營收 <span class="${tone(y)}">${big(y, sPct)}</span>`);
  if (x.gm != null) out.push(`毛利率 ${p1(x.gm)}${x.gmChg == null ? '' : Math.abs(x.gmChg) < 0.05 ? '（持平）' : `<span class="${tone(x.gmChg)}">（${x.gmChg >= 0 ? '+' : '−'}${Math.abs(x.gmChg).toFixed(1)}）</span>`}`);
  return out.length ? `<p class="gmap-num num">${nob(out)}</p>` : '';
}
// min 1：個股頁的上下游只列公司名，只有一家時也要看得到數字
function stageNumHTML(ids, { nums, sPct, tone }, min = 2) {
  if (!nums) return '';
  const s = stageNums(ids, nums, min), out = [];
  if (s.yoy != null) out.push(`${s.build ? '近四季營收' : '營收年增'} <span class="${tone(s.yoy)}">${big(s.yoy, sPct)}</span>`);
  if (s.gm != null) out.push(`毛利率 ${p1(s.gm)}`);
  return out.length ? `<p class="small num">${s.n > 1 ? '<span class="muted">中位數</span> ' : ''}${nob(out)}</p>` : '';
}
const numNote = (ids, nums) => (nums && ids.some((id) => nums(id)) ? '<p class="muted small">營收是最新一個月和去年同月比，毛利率是最近四季合計，括號是和前一年比（百分點），資料來自公開資訊觀測站。建商交屋才認列，改列近四季營收；金融業沒有毛利率，不列。</p>' : '');

// 大事拆解的成績。成績算的是大事拆解那兩組股票，不是圖上這一段，所以只當參考
export function recordText(e) {
  const s = e?.rec?.s;
  if (!s?.n) return '沒有過去成績';
  const n = `20 天後 ${s.n} 次對 ${s.win} 次`;
  return e.rec.verdict === 'bad' ? `${n}，沒有用` : e.rec.verdict === 'few' ? `${n}，次數太少` : `${n}，可能是運氣`;
}

export function mapHTML(m, opt) {
  const { esc, link, mine, md = String, today = Date.now(), events = null } = opt;
  const o = OUTLOOK[m.name], skip = NOT_COUNTED[m.name] || [], scored = !!events && m.events.some((e) => e[3]); // 沒有任何對應的事件就不列成績那一欄
  const co = ([id, role]) => `<li class="${[mine.has(id) ? 'mine' : '', opt.focus === id ? 'find' : ''].filter(Boolean).join(' ')}" data-co="${esc(id)}"><div class="gmap-co">${link(id)} <span class="muted small num">${esc(id)}</span>${mine.has(id) ? '<span class="tag small">自選</span>' : ''}${skip.includes(id) ? ' <span class="muted small" title="主業不在這個族群，不算進族群強弱">不計強弱</span>' : ''}</div><p>${esc(role)}</p>${shareHTML(id, m.name, esc)}${numHTML(id, opt)}${nowHTML(id, { esc, today }, m.name)}${annHTML(id, opt)}</li>`;
  const { into, out } = linksOf(m.name);
  const notes = [...into, ...out].map((x) => `<li><b>${esc(x[0])} → ${esc(x[1])}</b><br><span class="muted small">${esc(linkNote(x[0], x[1]))}</span></li>`).join('');
  const evRow = (e) => {
    const x = e[3] ? events?.[e[3]] : null, on = x?.active;
    const rec = !scored ? '' : `<td class="l small">${e[3] ? `${esc(recordText(x))}${on ? `<br><a href="radar.html#event" data-goto-event>${md(on.date)} 有新聞，看拆解</a>` : ''}` : '<span class="muted">沒有對應的紀錄</span>'}</td>`;
    return `<tr class="${on ? 'gmap-on' : ''}">${e.slice(0, 3).map((c) => `<td class="l">${esc(c)}</td>`).join('')}${rec}</tr>`;
  };
  const evs = scored ? m.events.slice().sort((a, b) => !!events[b[3]]?.active - !!events[a[3]]?.active) : m.events;
  return `<details class="gmap-more" data-key="text"><summary>每一段怎麼賺、每家公司的近況（文字版）</summary>
    <dl class="gmap-base"><div><dt>需求從哪來</dt><dd>${esc(o.demand)}</dd></div><div><dt>獲利怎麼決定</dt><dd>${esc(o.profit)}</dd></div></dl>
    <div class="gmap-flow">${m.stages.map((s, i) => { const d = o.stage[s.name]; return `<section class="gmap-stage"><h4><span class="gmap-no num">${i + 1}</span>${esc(s.name)}</h4>${move(s.cos.map((c) => c[0]), opt)}${stageNumHTML(s.cos.map((c) => c[0]), opt)}<div class="gmap-hit"><p><b>變動時</b>${esc(s.hit)}</p><p><b>怎麼賺</b>${esc(d[0])}</p><p><b>先看</b>${esc(whereOf(d[1]))}</p></div><ul>${s.cos.map(co).join('')}</ul></section>`; }).join('')}</div>
    ${numNote(idsOf(m), opt.nums)}${annNote(opt)}</details>
    <h4 class="tr-sub">未來 1 到 3 年可能的方向</h4>
    ${oldNote(today, o.at)}
    <div class="table-box"><table class="tbl gmap-dir"><thead><tr><th class="l">方向</th><th class="l">進度</th><th class="l">為什麼</th><th class="l">可能受惠</th><th class="l">用什麼確認</th></tr></thead><tbody>${o.dirs.map((d) => `<tr><td class="l"><b>${esc(d[0])}</b></td><td class="l"><span class="gmap-st">${esc(d[1])}</span></td>${d.slice(2).map((x) => `<td class="l">${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="gmap-risk"><b>可能出錯的地方</b>${esc(o.risk)}</p>
    <h4 class="tr-sub">發生這些事，先影響哪一段</h4>
    <div class="table-box"><table class="tbl gmap-ev"><thead><tr><th class="l">事件</th><th class="l">先影響</th><th class="l">再來</th>${scored ? '<th class="l">大事拆解的過去成績</th>' : ''}</tr></thead><tbody>${evs.map(evRow).join('')}</tbody></table></div>
    ${scored ? '<p class="muted small">成績算的是大事拆解的受傷組與受惠組，不是圖上這一段；50% 就等於丟銅板。</p>' : ''}
    <details class="gmap-check"><summary>族群之間的關係準不準：用七年資料檢查的結果</summary>${notes ? `<ul>${notes}</ul>` : ''}<p class="muted small">${esc(linkSummary())}</p></details>
    <p class="muted small">方向與近況的來源：${o.src.map((x) => `<a href="${esc(x[1])}" target="_blank" rel="noopener">${esc(x[0])}</a>（${esc(x[2])}）`).join('、')}。近況寫「公司」的，是公司在法說會或對外的說法，多半從新聞或法說整理看到，沒有逐則對公告原文。</p>`;
}

// 公司名去掉 -KY、* 再比對，方向的「為什麼」「可能受惠」有提到的才算和它有關
const plain = (n) => String(n || '').replace(/-KY$|\*$/, '').trim();
const about = (d, name) => name.length >= 2 && (d[2].includes(name) || d[3].includes(name));

// 個股頁：只占它一部分生意的題材，不畫整張圖，寫一小段
export function sideHTML(id, opt) {
  const { esc, nameOf, today = Date.now() } = opt, main = mainPlacesOf(id).length > 0;
  return placesOf(id).filter((p) => isSide(p.m.name, id)).map(({ m, role }) => {
    const n = nowOf(id, m.name), again = main && n === nowOf(id); // 主業那張圖已經寫過同一則近況
    return `<article class="gmap-place gmap-also"><div class="row-between"><h4>也在${esc(m.name)}：${esc(whereText(curatedChart(m), id, nameOf(id)))}</h4><a href="${mapHref(m.name, id)}">看整張關係圖</a></div>
      <p class="gmap-role">${esc(role)}</p>${shareHTML(id, m.name, esc)}${again ? '' : nowHTML(id, { esc, today }, m.name)}</article>`;
  }).join('');
}
// 個股頁：這檔在每張圖的哪一段、上下游是誰、先看什麼、和它有關的方向。主業沒有圖解的回傳空字串
export function placeHTML(id, opt) {
  const { esc, link, nameOf, mine, today = Date.now() } = opt, list = mainPlacesOf(id);
  if (!list.length) return '';
  const name = plain(nameOf(id));
  return `${list.map(({ m, i, stage, role }, at) => {
    const o = OUTLOOK[m.name], d = o.stage[stage.name],
      dirs = o.dirs.filter((x) => about(x, name));
    return `<article class="gmap-place"><div class="row-between"><h4>${esc(m.name)}：${esc(whereText(curatedChart(m), id, nameOf(id)))}</h4><a href="${mapHref(m.name, id)}">看整張關係圖</a></div>
      ${flowHTML(curatedChart(m), { ...opt, focus: id })}${at ? '' : legendHTML(mine.size > 0, SHARE[m.name])}
      <p class="gmap-role">${esc(role)}</p>${shareHTML(id, m.name, esc)}${at ? '' : `${numHTML(id, opt)}${nowHTML(id, { esc, today }, m.name)}${annHTML(id, opt, true)}`}
      <dl class="gmap-base"><div><dt>這一段怎麼賺</dt><dd>${esc(d[0])}</dd></div><div><dt>先看哪個數字</dt><dd>${esc(whereOf(d[1], opt.nums?.(id) ? '看上方' : '財報'))}</dd></div><div><dt>變動時會怎樣</dt><dd>${esc(stage.hit)}</dd></div></dl>
      <p class="small"><b>${dirs.length ? '和它有關的方向' : '這個族群的方向'}</b></p><ul class="gmap-dirs">${(dirs.length ? dirs : o.dirs).map((x) => `<li><span class="gmap-st">${esc(x[1])}</span> ${esc(x[0])}。<span class="muted">確認方式：${esc(x[4])}</span></li>`).join('')}</ul>
      <p class="gmap-risk"><b>可能出錯的地方</b>${esc(o.risk)}</p></article>`;
  }).join('')}${sideHTML(id, opt)}${oldNote(today)}${numNote([id], opt.nums)}${annNote(opt)}<p class="muted small">上下游只列代表公司，不代表彼此有直接交易。未來方向是推論，沒有驗證過股價。</p>`;
}

// 個股頁：主業不在人工整理的族群裡的，用官方產業鏈或同類公司畫同一種圖
export function officialPlaceHTML(id, charts, opt) {
  const { esc, nameOf, mine, biz = '' } = opt, c = charts[0];
  if (!c) return '<p class="muted small">官方和插件都還沒有這檔的產業分類，多半是剛掛牌。</p>';
  return `<article class="gmap-place"><div class="row-between"><h4>${esc(c.name)}：${esc(whereText(c, id, nameOf(id)))}</h4><a href="${mapHref(c.key, id)}">看整張關係圖</a></div>
    ${flowHTML(c, { ...opt, focus: id })}${legendHTML(mine.size > 0)}
    ${bizText(biz) ? `<p class="gmap-role">${esc(bizText(biz))}</p>` : ''}${numHTML(id, opt)}</article>${sideHTML(id, opt)}
    ${charts.filter((x) => x.kind !== 'map').length > 1 ? `<p class="small">也在：${charts.slice(1).filter((x) => x.kind !== 'map').slice(0, 6).map((x) => `<a href="${mapHref(x.key, id)}">${esc(x.name)}</a>`).join('、')}</p>` : ''}${chartNote(c, esc)}`;
}
export const chartNote = (c, esc = String) => (c.kind === 'chain' ? `<p class="muted small">「${esc(c.name)}」的上中下游照櫃買中心產業價值鏈的分類，一家公司可能同時在好幾段。每段先列成交金額最大的幾家。</p>` : '');
// 圖旁邊的公司說明：做什麼、營收和毛利率、近況、公告、集團
export function coHTML(id, chart, opt) {
  const { esc, nameOf, mine, today = Date.now(), biz = '', group = null, others = [] } = opt;
  const p = chart.kind === 'map' ? placesOf(id).find((x) => x.m.name === chart.key) : null;
  return `<h3 class="fl-name">${esc(nameOf(id))} <span class="num muted">${esc(id)}</span>${mine.has(id) ? '<span class="tag small">自選</span>' : ''}</h3>
    ${p ? `<p>${esc(p.role)}</p>${shareHTML(id, chart.key, esc)}` : bizText(biz) ? `<p>${esc(bizText(biz))}</p>` : ''}${numHTML(id, opt)}${nowHTML(id, { esc, today }, chart.key)}${annHTML(id, opt)}
    ${p ? `<p class="small"><b>這一段變動時</b> ${esc(p.stage.hit)}</p>` : ''}
    ${others.length ? `<p class="small">也在：${others.map((c) => `<button type="button" class="link-btn" data-map="${esc(c.key)}" data-id="${esc(id)}">${esc(c.name)}</button>`).join('、')}</p>` : ''}
    <div class="fl-act"><button type="button" class="btn" data-open="${esc(id)}">看這檔股票</button>${group ? `<button type="button" class="btn" data-group="${esc(id)}">${esc(group.name)}有 ${group.members.length} 檔</button>` : ''}</div>`;
}

// 整理給 AI 用的純文字
export function placeLines(id, nums = null) {
  const x = nums?.(id), fin = x && x.gm != null ? `近四季毛利率 ${p1(x.gm)}${x.gmChg != null ? `，比前一年 ${x.gmChg >= 0 ? '+' : '−'}${Math.abs(x.gmChg).toFixed(1)} 個百分點` : ''}。` : '';
  return mainPlacesOf(id).map(({ m, i, stage, role }, at) => {
    const n = nowOf(id, m.name), sh = shareText(id, m.name), d = OUTLOOK[m.name].stage[stage.name], s = nums ? stageNums(stage.cos.map((c) => c[0]), nums) : {};
    return `${m.name}的第 ${i + 1} 段「${stage.name}」（共 ${m.stages.length} 段）：${role}。${sh ? `${sh}。` : ''}獲利方式：${d[0]}。先看：${whereOf(d[1], '財報')}。${at ? '' : fin}${s.gm != null ? `這一段的毛利率中位數 ${p1(s.gm)}。` : ''}${!at && n ? `${n[0]} 的狀況（${n[2]}${isOldNow(n[0]) ? '，超過半年' : ''}）：${n[1]}。` : ''}`;
  });
}

// 大事拆解的卡片：影響到圖上的哪些族群
export function eventMapsHTML(tpl, { esc }) {
  const l = mapsOfEvent(tpl);
  return l.length ? `<div class="gmap-hits"><b>看產業關係：</b>${l.map((x) => `<span><button type="button" class="gmap-go" data-map="${esc(x.map)}">${esc(x.map)}</button> ${esc(x.first)}</span>`).join('')}</div>` : '';
}
// 只占一部分生意的題材，給 AI 的文字
export const sideLines = (id) => placesOf(id).filter((p) => isSide(p.m.name, id)).map(({ m, stage, role }) => { const n = nowOf(id, m.name); return `也和${m.name}有關（主業不在這裡），在「${stage.name}」：${role}。${shareText(id, m.name)}。${n && (n !== nowOf(id) || !mainPlacesOf(id).length) ? `${n[0]} 的狀況（${n[2]}）：${n[1]}。` : ''}`; });
// 主業不在人工整理的族群裡的，給 AI 的文字用官方分類
export const officialLines = (id, charts) => charts.slice(0, 3).filter((c) => c.kind === 'chain').map((c) => `官方產業鏈「${c.name}」：${inChart(c, id).slice(0, 4).map((s) => `${c.flat ? '' : `${s.col}的`}「${s.name}」`).join('、')}。`);
export const gistOf = (name) => mapOf(name)?.gist || '';
