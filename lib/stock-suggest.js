// 股票輸入框的候選選單：打一個字就列出名稱開頭或含有這個字的股票；
// 打兩個字以上，名稱差一個字也列得出來（記錯字時用）。代號照開頭比對，四碼以上差一碼也列。
// 資料來源沿用各頁原本填好的 <datalist id="stockList">（option 的值是「2330 台積電」）。

const norm = (s) => String(s || '').normalize('NFKC').replace(/臺/g, '台').replace(/\s+/g, '').toUpperCase();

function lev(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// 名稱裡最接近 q 的一段，差幾個字
function nearest(q, n) {
  const lens = q.length === 2 ? [2] : [q.length - 1, q.length, q.length + 1];
  let best = Infinity;
  for (const L of lens) {
    if (L < 1) continue;
    if (L > n.length) { best = Math.min(best, lev(q, n)); continue; }
    for (let i = 0; i + L <= n.length; i++) best = Math.min(best, lev(q, n.slice(i, i + L)));
  }
  return best;
}

// 回傳 0 代表不列；分數越高排越前面。near 表示是「相近」而不是完全符合
export function scoreStock(query, code, name) {
  const q = norm(query);
  if (!q) return { score: 0 };
  const c = norm(code), n = norm(name);
  const lead = q.match(/^\d{2,6}[A-Z]?/);
  if (lead && lead[0] === q) {
    if (c.startsWith(q)) return { score: 1000 - c.length };
    if (q.length >= 4 && lev(q, c.slice(0, q.length)) <= 1) return { score: 300, near: true };
    return { score: 0 };
  }
  if (lead) { // 「2330台積電」這種代號加名稱
    return c === lead[0] ? { score: 990 } : { score: 0 };
  }
  if (n === q) return { score: 950 };
  if (n.startsWith(q)) return { score: 900 - n.length };
  const at = n.indexOf(q);
  if (at >= 0) return { score: 800 - at * 5 - n.length };
  if (q.length < 2) return { score: 0 };
  const d = nearest(q, n);
  const allow = q.length >= 5 ? 2 : 1;
  if (d <= allow) return { score: 500 - d * 100 - n.length, near: true };
  return { score: 0 };
}

// list：[{ code, name }]
export function rankStocks(list, query, limit = 8) {
  const out = [];
  for (const s of list) {
    const r = scoreStock(query, s.code, s.name);
    if (r.score > 0) out.push({ ...s, score: r.score, near: !!r.near });
  }
  out.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  return out.slice(0, limit);
}

// ---------------------------------------------------------------- 畫面
function readList(dl) {
  if (!dl) return [];
  const sig = dl.options.length + '|' + (dl.options[0]?.value || '');
  if (dl._sig === sig) return dl._list;
  dl._sig = sig;
  dl._list = Array.from(dl.options, (o) => {
    const v = o.value.trim(), i = v.indexOf(' ');
    return i > 0 ? { code: v.slice(0, i), name: v.slice(i + 1).trim() } : { code: v, name: '' };
  });
  return dl._list;
}

// 表單裡沒有其他要填的欄位才在選好後直接送出（持股表單還要填股數，就只填好代號）
function soleField(input) {
  const f = input.form;
  if (!f) return false;
  return !Array.from(f.querySelectorAll('input')).some((x) => x !== input && !x.hidden && x.type !== 'hidden' && (x.required || x.type === 'number'));
}

// 搜尋框（#findInput）除了股票，也列出功能與產業。由 shell.js 設定，回傳 [{ name, href, tag }]
let extras = null;
export const setExtras = (fn) => { extras = fn; };

function attach(input, dl) {
  input.removeAttribute('list');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  const box = document.createElement('ul');
  box.className = 'sg-box';
  box.setAttribute('role', 'listbox');
  box.id = 'sg-' + Math.random().toString(36).slice(2, 8);
  box.hidden = true;
  document.body.appendChild(box);
  input.setAttribute('aria-controls', box.id);
  let items = [], sel = -1;

  const place = () => {
    const r = input.getBoundingClientRect();
    box.style.left = Math.round(r.left) + 'px';
    box.style.top = Math.round(r.bottom + 2) + 'px';
    box.style.minWidth = Math.max(220, Math.round(r.width)) + 'px';
  };
  const close = () => { box.hidden = true; items = []; sel = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = () => {
    Array.from(box.children).forEach((li, i) => li.setAttribute('aria-selected', String(i === sel)));
    if (sel >= 0) { input.setAttribute('aria-activedescendant', box.children[sel].id); box.children[sel].scrollIntoView({ block: 'nearest' }); }
  };
  const show = () => {
    items = rankStocks(readList(dl), input.value);
    if (extras && input.id === 'findInput') { const x = extras(input.value), sure = items.filter((s) => !s.near); items = [...sure.slice(0, x.length ? 5 : 8), ...x, ...(x.length ? [] : items.filter((s) => s.near))].slice(0, 9); }
    sel = -1;
    box.textContent = '';
    if (!items.length) {
      if (input.value.trim().length >= 2) {
        const li = document.createElement('li');
        li.className = 'sg-none';
        li.textContent = input.id === 'findInput' ? '找不到，換個說法試試' : '找不到相近的股票';
        box.appendChild(li);
        place(); box.hidden = false;
      } else close();
      return;
    }
    items.forEach((s, i) => {
      const li = document.createElement('li');
      li.id = box.id + '-' + i;
      li.setAttribute('role', 'option');
      const c = document.createElement('span'); c.className = 'sg-code num'; c.textContent = s.href ? s.tag : s.code;
      const n = document.createElement('span'); n.className = 'sg-name'; n.textContent = s.name;
      li.append(c, n);
      if (s.href) li.classList.add('sg-go');
      if (s.near) { const t = document.createElement('span'); t.className = 'sg-near'; t.textContent = '相近'; li.appendChild(t); }
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
      box.appendChild(li);
    });
    place();
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const pick = (i) => {
    const s = items[i];
    if (!s) return;
    if (s.href) { input.value = ''; close(); input.blur(); const [p, h] = s.href.split('#'); if (p === location.pathname.split('/').pop()) { if (location.hash === '#' + (h || '')) window.dispatchEvent(new Event('hashchange')); else location.hash = h || ''; } else location.href = s.href; return; }
    input.value = s.name ? `${s.code} ${s.name}` : s.code;
    close();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (soleField(input)) input.form.requestSubmit();
    else {
      const next = Array.from(input.form?.querySelectorAll('input') || []).find((x) => x !== input && !x.value && !x.hidden);
      next?.focus();
    }
  };

  input.addEventListener('input', show);
  input.addEventListener('focus', () => { if (input.value.trim()) show(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 注音、拼音選字中
    if (box.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % items.length; mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + items.length) % items.length; mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(sel >= 0 ? sel : 0); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') close();
  });
  window.addEventListener('resize', () => { if (!box.hidden) place(); });
  window.addEventListener('scroll', () => { if (!box.hidden) place(); }, true);
}

// 套用到頁面上所有用 stockList 的輸入框
export function installStockSuggest(root = document) {
  const dl = root.getElementById ? root.getElementById('stockList') : document.getElementById('stockList');
  if (!dl) return;
  root.querySelectorAll('input[list="stockList"]').forEach((el) => attach(el, dl)); // attach 會拿掉 list 屬性，重複呼叫不會裝兩次
}
