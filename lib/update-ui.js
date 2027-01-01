// 有新版時的提醒條：按一下就更新（lib/self-update.js），手動更新的步驟收在下面。收盤速覽和大字版共用。
import { diskVersion, lookUpdate, newer, ZIP_URL } from './update.js';
import { canUpdate, savedFolder, updateNow } from './self-update.js';
import { esc } from './format.js';

// 重新載入會把插件的頁面關掉，背景程式醒來後再打開 page
export async function reloadApp(page) {
  await chrome.storage.local.set({ reopen: { at: Date.now(), page } }).catch(() => {});
  chrome.runtime.reload();
}

// 回傳 { state, version }：new 有新版、reload 檔案換好了只差重新載入、latest 已經最新、offline 連不上
export async function renderUpdate(bar, { page = 'dashboard.html', force = false } = {}) {
  const cur = chrome.runtime.getManifest().version, [{ info: u, ok: online }, disk] = await Promise.all([lookUpdate({ current: cur, force }).catch(() => ({ info: null, ok: false })), diskVersion()]);
  const ready = disk && newer(disk, cur) && !(u && newer(u.version, disk)), state = ready ? 'reload' : u ? 'new' : online ? 'latest' : 'offline', version = ready ? disk : u?.version || cur;
  if (bar.dataset.busy) return { state, version }; // 正在更新，不要把畫面換掉
  bar.hidden = !ready && !u;
  const key = `${state} ${version}`;
  if (bar.hidden || bar.dataset.key === key) { if (bar.hidden) delete bar.dataset.key; return { state, version }; }
  bar.dataset.key = key;
  if (ready) {
    bar.innerHTML = `<p><b>${esc(disk)} 的檔案已經換好了</b>，按一下就開始用（現在還是 ${esc(cur)}）。</p><div class="upd-go"><button class="btn main" type="button" data-upd="reload">重新載入插件</button><span class="small">會關掉這一頁再自動打開，自選股和累積的資料都會保留。</span></div>`;
    bar.querySelector('[data-upd="reload"]').addEventListener('click', () => reloadApp(page));
    return { state, version };
  }
  // 第一次選資料夾，第二次 Chrome 會再問一次能不能修改檔案；選了「每次造訪都允許」之後才真的按一下就好
  const auto = canUpdate(), dir = auto ? await savedFolder() : null, ok = dir && (await dir.queryPermission({ mode: 'readwrite' }).catch(() => '')) === 'granted';
  const hint = !dir ? '第一次要選插件的資料夾：就是當初在 chrome://extensions 載入的那一個，裡面看得到 manifest.json。Chrome 問能不能修改檔案時選「允許」。'
    : ok ? '會下載新版、覆蓋檔案，再自動重新開啟。' : 'Chrome 會問能不能修改檔案，選「每次造訪都允許」（Allow on every visit），以後就不會再問。';
  bar.innerHTML = `<p><b>有新版 ${esc(u.version)}</b>（你現在用 ${esc(cur)}）${u.notes.length ? `：${u.notes.slice(0, 3).map(esc).join('、')}` : ''}</p>
    ${auto ? `<div class="upd-go"><button class="btn main" type="button" data-upd="now">現在更新</button><span class="small" role="status" data-upd="msg">${hint}</span></div>` : ''}
    <details class="upd-man"${auto ? '' : ' open'}><summary class="small">按了沒反應，改用手動更新</summary><ol><li><a href="${ZIP_URL}">下載新版壓縮檔</a></li><li>解壓縮，把裡面全部的檔案複製到原本的插件資料夾，選「取代」</li><li><button class="btn" type="button" data-upd="reload">都複製好了，重新載入插件</button></li></ol></details>
    <p class="small"><b>更新前先看一下：</b>chrome://extensions 右上角的「開發人員模式」要開著。關著的話，更新完 Chrome 會把插件停用，每一頁都打不開；打開它就會恢復，資料還在。</p>
    <p class="muted small">自選股、持股與累積的資料都會保留。不要按「移除」，會一起刪掉。</p>`;
  const q = (k) => bar.querySelector(`[data-upd="${k}"]`), now = q('now'), msg = q('msg');
  q('reload').addEventListener('click', () => reloadApp(page));
  now?.addEventListener('click', async () => {
    const say = (t, bad) => { msg.textContent = t; msg.classList.toggle('upd-bad', !!bad); };
    now.disabled = true;
    bar.dataset.busy = '1';
    try {
      const x = await updateNow({ want: u.version, running: disk || cur, onStep: (t) => say(t) });
      say(`已更新到 ${x.version}（換了 ${x.changed} 個檔案），重新開啟中`);
      setTimeout(() => reloadApp(page), 900);
    } catch (e) {
      now.disabled = false;
      delete bar.dataset.busy;
      if (!e.cancel) bar.querySelector('.upd-man').open = true;
      say(e.cancel ? e.message : `沒有更新成功：${e.message}`, !e.cancel);
    }
  });
  return { state, version };
}
// 頁面一直開著沒關：切回這個分頁時再查一次
export function watchUpdate(bar, opt = {}) {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') renderUpdate(bar, opt).catch(() => {}); });
  return renderUpdate(bar, opt);
}
export const updateText = ({ state, version }) => ({ latest: `已經是最新版（${version}）`, new: `有新版 ${version}，按頁面最上面的「現在更新」`, reload: `${version} 已經換好，按頁面最上面的「重新載入插件」`, offline: '連不上網站，等一下再試' }[state]);
