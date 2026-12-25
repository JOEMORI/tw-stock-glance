// 族群圖解的畫面：市場頁的整張圖、個股頁的「在產業的位置」、大事拆解的族群連結。純字串，可在 Node 測試。
// opt：{ esc, link(id, name?), nameOf(id), mine:Set, calc(ids) 或 null, sPct, tone, md, today, events }。
// 行情還沒下載完時 calc 是 null，只看文字。events：{ 範本代號: { rec, active } }，沒有就不顯示成績。
import { MAPS, NOT_COUNTED, idsOf, linksOf, mapsOfEvent, placesOf } from './group-map.js';
import { OUTLOOK, NOW, OUTLOOK_DATE, STALE_DAYS } from './group-outlook.js';

export const mapHref = (name) => `radar.html#map=${encodeURIComponent(name)}`;
const nowOf = (m, id, now) => (now ? [m.asOf.replace('-', '/'), now] : NOW[id] || null);
const ageDays = (today) => Math.floor((today - Date.parse(OUTLOOK_DATE)) / 864e5);
const oldNote = (today) => (ageDays(today) > STALE_DAYS ? `<p class="gmap-old">這些內容是 ${OUTLOOK_DATE.replaceAll('-', '/')} 整理的，已經 ${ageDays(today)} 天，可能過期。</p>` : '');
const move = (ids, { calc, sPct, tone }) => { const r = calc?.(ids); return r ? `<p class="small"><span class="num ${tone(r.ex5)}">近 5 日比大盤 ${sPct(r.ex5, 1)}</span></p>` : ''; };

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
  const co = ([id, role, now]) => { const n = nowOf(m, id, now); return `<li class="${mine.has(id) ? 'mine' : ''}"><div class="gmap-co">${link(id)} <span class="muted small num">${esc(id)}</span>${mine.has(id) ? '<span class="tag small">自選</span>' : ''}${skip.includes(id) ? '<span class="muted small" title="主業不在這個族群，不算進族群強弱">不計強弱</span>' : ''}</div><p>${esc(role)}</p>${n ? `<p class="gmap-now">${esc(n[0])}：${esc(n[1])}</p>` : ''}</li>`; };
  const { into, out } = linksOf(m.name);
  const rel = (l, k) => (l.length ? `<ul class="gmap-rel">${l.map((x) => `<li><button type="button" class="gmap-go" data-map="${esc(x[k])}">${esc(x[k])}</button><span>${esc(x[2])}</span></li>`).join('')}</ul>` : '<p class="muted small">沒有列出直接的關係</p>');
  const evRow = (e) => {
    const x = e[3] ? events?.[e[3]] : null, on = x?.active;
    const rec = !scored ? '' : `<td class="l small">${e[3] ? `${esc(recordText(x))}${on ? `<br><a href="radar.html#event" data-goto-event>${md(on.date)} 有新聞，看拆解</a>` : ''}` : '<span class="muted">沒有對應的紀錄</span>'}</td>`;
    return `<tr class="${on ? 'gmap-on' : ''}">${e.slice(0, 3).map((c) => `<td class="l">${esc(c)}</td>`).join('')}${rec}</tr>`;
  };
  const evs = scored ? m.events.slice().sort((a, b) => !!events[b[3]]?.active - !!events[a[3]]?.active) : m.events;
  return `<p class="gmap-gist">${esc(m.gist)}</p>
    <dl class="gmap-base"><div><dt>需求從哪來</dt><dd>${esc(o.demand)}</dd></div><div><dt>獲利怎麼決定</dt><dd>${esc(o.profit)}</dd></div></dl>
    <h4 class="tr-sub">上下游：誰在哪一段</h4>
    <div class="gmap-flow">${m.stages.map((s, i) => { const d = o.stage[s.name]; return `<section class="gmap-stage"><h4><span class="gmap-no num">${i + 1}</span>${esc(s.name)}</h4>${move(s.cos.map((c) => c[0]), opt)}<div class="gmap-hit"><p><b>變動時</b>${esc(s.hit)}</p><p><b>怎麼賺</b>${esc(d[0])}</p><p><b>先看</b>${esc(d[1])}</p></div><ul>${s.cos.map(co).join('')}</ul></section>`; }).join('')}</div>
    <h4 class="tr-sub">未來 1 到 3 年可能的方向</h4>
    ${oldNote(today)}
    <div class="table-box"><table class="tbl gmap-dir"><thead><tr><th class="l">方向</th><th class="l">進度</th><th class="l">為什麼</th><th class="l">可能受惠</th><th class="l">用什麼確認</th></tr></thead><tbody>${o.dirs.map((d) => `<tr><td class="l"><b>${esc(d[0])}</b></td><td class="l"><span class="gmap-st">${esc(d[1])}</span></td>${d.slice(2).map((x) => `<td class="l">${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="gmap-risk"><b>可能出錯的地方</b>${esc(o.risk)}</p>
    <h4 class="tr-sub">發生這些事，先影響哪一段</h4>
    <div class="table-box"><table class="tbl gmap-ev"><thead><tr><th class="l">事件</th><th class="l">先影響</th><th class="l">再來</th>${scored ? '<th class="l">大事拆解的過去成績</th>' : ''}</tr></thead><tbody>${evs.map(evRow).join('')}</tbody></table></div>
    ${scored ? '<p class="muted small">成績算的是大事拆解的受傷組與受惠組，不是圖上這一段；50% 就等於丟銅板。</p>' : ''}
    <div class="gmap-two"><div><h4 class="tr-sub">哪些族群會影響它</h4>${rel(into, 0)}</div><div><h4 class="tr-sub">它會影響哪些族群</h4>${rel(out, 1)}</div></div>
    <p class="muted small">方向與近況的來源：${o.src.map((x) => `<a href="${esc(x[1])}" target="_blank" rel="noopener">${esc(x[0])}</a>（${esc(x[2])}）`).join('、')}</p>`;
}

// 公司名去掉 -KY、* 再比對，方向的「為什麼」「可能受惠」有提到的才算和它有關
const plain = (n) => String(n || '').replace(/-KY$|\*$/, '').trim();
const about = (d, name) => name.length >= 2 && (d[2].includes(name) || d[3].includes(name));

// 個股頁：這檔在每張圖的哪一段、上下游是誰、先看什麼、和它有關的方向。沒有圖解的回傳空字串
export function placeHTML(id, opt) {
  const { esc, link, nameOf, mine, today = Date.now() } = opt, list = placesOf(id);
  if (!list.length) return '';
  const name = plain(nameOf(id));
  const step = (m, s, i, at) => `<li class="${i === at ? 'on' : ''}"><div class="gmap-step"><span class="gmap-no num">${i + 1}</span>${esc(s.name)}${i === at ? '<span class="tag small">在這裡</span>' : ''}</div>${move(s.cos.map((c) => c[0]), opt)}<p class="small">${s.cos.filter((c) => c[0] !== id).map((c) => `${link(c[0])}${mine.has(c[0]) ? '<span class="muted small">（自選）</span>' : ''}`).join('、') || '<span class="muted">這一段只列了它</span>'}</p></li>`;
  return `${list.map(({ m, i, stage, role, now }, at) => {
    const o = OUTLOOK[m.name], d = o.stage[stage.name], n = now || (at ? null : NOW[id]) || null, // 同一則近況只寫一次
      dirs = o.dirs.filter((x) => about(x, name));
    return `<article class="gmap-place"><div class="row-between"><h4>${esc(m.name)}：第 ${i + 1} 段「${esc(stage.name)}」</h4><a href="${mapHref(m.name)}">看整張圖解</a></div>
      <p>${esc(role)}${n ? `<br><span class="gmap-now">${esc(n[0])}：${esc(n[1])}</span>` : ''}</p>
      <ol class="gmap-steps">${m.stages.map((s, k) => step(m, s, k, i)).join('')}</ol>
      <dl class="gmap-base"><div><dt>這一段怎麼賺</dt><dd>${esc(d[0])}</dd></div><div><dt>先看哪個數字</dt><dd>${esc(d[1])}</dd></div><div><dt>變動時會怎樣</dt><dd>${esc(stage.hit)}</dd></div></dl>
      <p class="small"><b>${dirs.length ? '和它有關的方向' : '這個族群的方向'}</b></p><ul class="gmap-dirs">${(dirs.length ? dirs : o.dirs).map((x) => `<li><span class="gmap-st">${esc(x[1])}</span> ${esc(x[0])}。<span class="muted">確認方式：${esc(x[4])}</span></li>`).join('')}</ul>
      <p class="gmap-risk"><b>可能出錯的地方</b>${esc(o.risk)}</p></article>`;
  }).join('')}${oldNote(today)}<p class="muted small">上下游只列代表公司，不代表彼此有直接交易。方向是推論，沒有驗證過股價。</p>`;
}

// 整理給 AI 用的純文字
export function placeLines(id) {
  return placesOf(id).map(({ m, i, stage, role, now }) => { const d = OUTLOOK[m.name].stage[stage.name], n = now || NOW[id]; return `${m.name}的第 ${i + 1} 段「${stage.name}」（共 ${m.stages.length} 段）：${role}。獲利方式：${d[0]}。先看：${d[1]}。${n ? `${n[0]} 的狀況：${n[1]}。` : ''}`; });
}

// 大事拆解的卡片：影響到圖上的哪些族群
export function eventMapsHTML(tpl, { esc }) {
  const l = mapsOfEvent(tpl);
  return l.length ? `<div class="gmap-hits"><b>在族群圖解的哪一段：</b>${l.map((x) => `<span><button type="button" class="gmap-go" data-map="${esc(x.map)}">${esc(x.map)}</button> ${esc(x.first)}</span>`).join('')}</div>` : '';
}
export const hasPlace = (id) => MAPS.some((m) => idsOf(m).includes(id));
