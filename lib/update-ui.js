// 有新版時的提醒條：按一下就更新（lib/self-update.js），手動更新的步驟收在下面。收盤速覽和大字版共用。
import { checkUpdate, ZIP_URL } from './update.js';
import { canUpdate, savedFolder, updateNow } from './self-update.js';
import { esc } from './format.js';

// 重新載入會把插件的頁面關掉，背景程式醒來後再打開 page
export async function reloadApp(page) {
  await chrome.storage.local.set({ reopen: { at: Date.now(), page } }).catch(() => {});
  chrome.runtime.reload();
}

export async function renderUpdate(bar, { page = 'dashboard.html', force = false } = {}) {
  const cur = chrome.runtime.getManifest().version, u = await checkUpdate({ current: cur, force }).catch(() => null);
  bar.hidden = !u;
  if (!u) return;
  // 第一次選資料夾，第二次 Chrome 會再問一次能不能修改檔案；選了「每次造訪都允許」之後才真的按一下就好
  const auto = canUpdate(), dir = auto ? await savedFolder() : null, ok = dir && (await dir.queryPermission({ mode: 'readwrite' }).catch(() => '')) === 'granted';
  const hint = !dir ? '第一次要選插件的資料夾：就是當初在 chrome://extensions 載入的那一個，裡面看得到 manifest.json。Chrome 問能不能修改檔案時選「允許」。'
    : ok ? '會下載新版、覆蓋檔案，再自動重新開啟。' : 'Chrome 會問能不能修改檔案，選「每次造訪都允許」（Allow on every visit），以後就不會再問。';
  bar.innerHTML = `<p><b>有新版 ${esc(u.version)}</b>（你現在用 ${esc(cur)}）${u.notes.length ? `：${u.notes.slice(0, 3).map(esc).join('、')}` : ''}</p>
    ${auto ? `<div class="upd-go"><button class="btn main" type="button" data-upd="now">現在更新</button><span class="small" role="status" data-upd="msg">${hint}</span></div>` : ''}
    <details class="upd-man"${auto ? '' : ' open'}><summary class="small">按了沒反應，改用手動更新</summary><ol><li><a href="${ZIP_URL}">下載新版壓縮檔</a></li><li>解壓縮，把裡面全部的檔案複製到原本的插件資料夾，選「取代」</li><li><button class="btn" type="button" data-upd="reload">都複製好了，重新載入插件</button></li></ol></details>
    <p class="muted small">自選股、持股與累積的資料都會保留。</p>`;
  const q = (k) => bar.querySelector(`[data-upd="${k}"]`), now = q('now'), msg = q('msg');
  q('reload').addEventListener('click', () => reloadApp(page));
  now?.addEventListener('click', async () => {
    const say = (t, bad) => { msg.textContent = t; msg.classList.toggle('upd-bad', !!bad); };
    now.disabled = true;
    try {
      const x = await updateNow({ want: u.version, running: cur, onStep: (t) => say(t) });
      say(`已更新到 ${x.version}（換了 ${x.changed} 個檔案），重新開啟中`);
      setTimeout(() => reloadApp(page), 900);
    } catch (e) {
      now.disabled = false;
      if (!e.cancel) bar.querySelector('.upd-man').open = true;
      say(e.cancel ? e.message : `沒有更新成功：${e.message}`, !e.cancel);
    }
  });
}
