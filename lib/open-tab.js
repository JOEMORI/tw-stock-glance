// 打開插件的頁面：已經有開著的分頁就切過去，不要一直開新的
export async function openTab(path) {
  const url = chrome.runtime.getURL(path), base = chrome.runtime.getURL(path.split('#')[0]);
  const all = (await chrome.runtime.getContexts?.({ contextTypes: ['TAB'] }).catch(() => [])) || [];
  const hit = all.find((c) => c.documentUrl?.split('#')[0] === base);
  if (!hit) return chrome.tabs.create({ url });
  await chrome.tabs.update(hit.tabId, { active: true, ...(path.includes('#') ? { url } : {}) });
  return chrome.windows.update(hit.windowId, { focused: true });
}
