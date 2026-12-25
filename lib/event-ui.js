// 大事拆解的畫面。一打開只有三件事：發生什麼、誰可能受影響、有沒有你的股票；新聞、個股、對答案都收在「看新聞和細節」裡。
// 家裡長輩也會看這一頁：外面的字不要再加，要補充的放進展開區（tests/event-ui.test.mjs 會數字數）。
// o：{ esc, sPct, tone, md, nameOf, link(id, name), mine: Set, maps(範本代號) → HTML }
const has = (side) => side.cats.length || side.ids?.length;
const pct = (v, o) => `<span class="${o.tone(Math.abs(v) < 0.05 ? 0 : v)}">${o.sPct(Math.abs(v) < 0.05 ? 0 : v, 1)}</span>`;
const SHOW = 6;

export const newsHTML = (list, o) => `<ul class="ev-news">${list.map((h) => `<li><a href="${/^https:\/\//.test(h.link || '') ? o.esc(h.link) : `https://news.google.com/search?q=${encodeURIComponent(h.title)}&hl=zh-TW&gl=TW`}" target="_blank" rel="noopener">${o.esc(h.title)}</a>${h.source ? ` <span class="muted small">${o.esc(h.source)}・${o.md(h.date)}</span>` : ''}</li>`).join('')}</ul>`;
export const pastText = (rec) => (rec.s.n ? `過去 ${rec.s.n} 次，猜對 ${rec.s.win} 次` : '第一次遇到');

const row = (k, ev, r, o) => {
  const side = ev[k], v = r?.now?.[k];
  if (!side.who) return '';
  return `<div class="ev-row"><span class="ev-k">${k === 'hurt' ? '可能受傷' : '可能受惠'}</span><span class="ev-who">${o.esc(side.who)}</span><span class="ev-num num">${v == null ? '' : `<span class="muted small">比大盤</span> <b>${pct(v, o)}</b>`}</span></div>`;
};
const stocks = (k, ev, r, o) => {
  const side = ev[k], l = r?.members?.[k] || [];
  if (!has(side)) return '';
  const show = [...l.filter((x) => o.mine.has(x.id)), ...l.filter((x) => !o.mine.has(x.id))].slice(0, SHOW);
  return `<div><h4>${k === 'hurt' ? '可能受傷' : '可能受惠'}的股票</h4><p>${o.esc(side.why)}。</p>${show.length ? `<ul class="ev-stocks">${show.map((x) => `<li>${o.link(x.id, o.nameOf(x.id))}${r.now ? ` <span class="num">${pct(x.r, o)}</span>` : ''}</li>`).join('')}</ul>${l.length > show.length ? `<p class="muted small">共 ${l.length} 檔，先列你的，再列成交多的。</p>` : ''}` : ''}</div>`;
};
export function scoreHTML(r, o) {
  if (!r) return '<p class="muted">行情補齊後才能算。</p>';
  if (!r.start) return '<p class="muted">5 天和 20 天後看結果。</p>';
  const d = r.soFar?.days || 0, one = (h) => { const x = r['d' + h]; return x ? `<li>${h} 天後：猜<b>${x.spread > 0 ? '對' : '錯'}</b>了（受傷 ${x.hurt == null ? '–' : pct(x.hurt, o)}、受惠 ${x.help == null ? '–' : pct(x.help, o)}）</li>` : `<li>${h} 天後：再等 ${h - d} 個交易日</li>`; };
  return `<ul class="ev-wrong num">${one(5)}${one(20)}</ul>`;
}

// 一件大事。x：activeEvents 的一筆；r：measure 的結果（行情不夠時是 null）
export function eventCard(x, r, o, open = false) {
  const { ev } = x, own = r ? ['hurt', 'help'].flatMap((k) => r.members[k].filter((y) => o.mine.has(y.id)).map((y) => [k, o.nameOf(y.id)])) : [];
  const say = (k, t) => { const l = own.filter((y) => y[0] === k).map((y) => y[1]); return l.length ? `${o.esc(l.join('、'))}（${t}）` : ''; };
  const mine = [say('hurt', '可能受傷'), say('help', '可能受惠')].filter(Boolean).join('；'), key = ev.id + x.date;
  return `<article class="ev">
    <h3>${o.esc(ev.name)} <span class="muted num">${o.md(x.date)}</span></h3>
    <p class="ev-stuck">${o.esc(ev.stuck)}。</p>
    ${row('hurt', ev, r, o)}${row('help', ev, r, o)}
    ${mine ? `<p class="ev-mine">你的股票：<b>${mine}</b></p>` : ''}
    <details class="ev-more" data-key="${o.esc(key)}"${open ? ' open' : ''}><summary>看新聞和細節<span class="muted">${pastText(x.rec)}</span></summary>
      <h4>新聞<span class="muted">程式只看標題，細節請點原文</span></h4>${newsHTML([...(x.heads || []), ...(x.latest || [])].slice(0, 3), o)}
      <div class="ev-sides">${stocks('hurt', ev, r, o)}${stocks('help', ev, r, o)}</div>
      ${r?.now ? `<p class="muted small">漲跌是消息前一天到 ${o.md(r.last)}，減掉全市場平均。</p>` : ''}
      <div class="ev-sides"><div><h4>什麼時候會猜錯</h4><ul class="ev-wrong">${ev.wrong.map((w) => `<li>${o.esc(w)}</li>`).join('')}</ul></div><div><h4>後來猜對了嗎</h4>${scoreHTML(r, o)}</div></div>
      ${o.maps(ev.id)}
    </details></article>`;
}
// 過去猜不準的：只留名稱和一則新聞，整段收起來
export function offHTML(list, o, open = false) {
  return list.length ? `<details class="ev-off" data-key="off"${open ? ' open' : ''}><summary>另外 ${list.length} 件大事<span class="muted">過去猜不準，只列新聞</span></summary>
    ${list.map((x) => `<div><p><b>${o.esc(x.ev.name)}</b> <span class="muted num">${o.md(x.date)}</span></p>${newsHTML((x.heads || []).slice(0, 1), o)}${o.maps(x.ev.id)}</div>`).join('')}</details>` : '';
}
// 最上面那一句。total：event-history.json 的 total
export function warnText(total) {
  const p = Math.round((total.d20.win / total.d20.n) * 100);
  return `幫你看懂新聞，不是叫你買賣。過去照著買，20 天後${p >= 45 && p <= 55 ? '對錯各一半' : `只對 ${p}%`}。`;
}
