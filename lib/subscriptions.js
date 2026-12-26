// 選股訂閱：把選股台的條件存起來，每天收盤後和上一次比，列出誰新進、誰退出、因為哪一項。
import { cleanSpec, FIELDS, pick, specText, specKey } from './lab.js';
import { todaySnapshot } from './lab-data.js';
const underLock=fn=>globalThis.navigator?.locks?.request('scans:write',fn)??fn();
export function compareScreen(s,t){
  const spec=cleanSpec(s.spec);
  const cols=Object.keys(spec).flatMap(k=>({rev:[spec.rev==='d2'?'y2':'y3'],warn:['y2','cd'],cond:['cd'],top:['rs']}[k]||[k]));
  const n=t?.id?.length;
  const blocked=msg=>({...s,pending:msg,changed:false});
  if(!t?.d||!(n>=100)||n<(s.count||0)*.8||s.date>t.d) return blocked('行情筆數不足或日期落後');
  if(s.date===t.d)return {...s,changed:false};
  if(cols.some(c=>!(t[c]?.filter(Number.isFinite).length>=n*.45)))return blocked('條件欄位尚不完整');
  const ids=pick(t,spec).map(i=>String(t.id[i])),set=new Set(ids);
  const before=new Set(s.ids||ids),index=new Map(t.id.map((id,i)=>[String(id),i]));
  const added=ids.filter(k=>!before.has(k)),left=[];
  for(const id of before){
    if(set.has(id))continue;
    const i=index.get(id);
    if(i!=null && cols.some(c=>!Number.isFinite(t[c][i])))return blocked(`${id} 缺少條件資料`);
    const why=i==null?['不在本次選股母體，請核對成交量、價格或行情']:Object.keys(spec).filter(k=>k!=='top'&&!FIELDS[k].opts.find(o=>o.v===spec[k]).f(t,i)).map(k=>specText({[k]:spec[k]}));
    left.push({id,why:why.join('、')||'跌出排名範圍'});
  }
  if(left.length>Math.max(8,before.size*.75)&&!added.length)return blocked('大量退出，請核對來源後手動重設基準');
  const log=[{date:t.d,ids,added,left},...(s.log||[])].slice(0,30);
  return {...s,log,count:n,ids,date:t.d,added,left,pending:'',changed:!!(added.length||left.length)};
}
export async function saveScan(name,conditions,t) {
  const spec=cleanSpec(conditions);
  if(!specKey(spec))throw Error('請先設定篩選條件');
  return underLock(async()=>{
    const {scans=[]}=await chrome.storage.local.get('scans');
    if(scans.some(x=>specKey(x.spec)===specKey(spec)))throw Error('已儲存相同條件');
    const s=compareScreen({name:name.trim().slice(0,40)||specText(spec),spec,key:crypto.randomUUID()},t);
    await chrome.storage.local.set({scans:[s,...scans]});
  });
}
export async function scanNow(market,info){
  const {scans=[]}=await chrome.storage.local.get('scans');
  if(!scans.length||!market?.dates?.length)return [];
  const t=await todaySnapshot(market,info);
  return underLock(async()=>{
    const {scans=[]}=await chrome.storage.local.get('scans');
    const updated=scans.map(s=>compareScreen(s,t));
    await chrome.storage.local.set({scans:updated});
    return updated.filter(x=>x.changed);
  });
}
export const removeScan = (key) => underLock(async () => { const { scans = [] } = await chrome.storage.local.get('scans'); await chrome.storage.local.set({ scans: scans.filter((x) => x.key !== key) }); });
export function scansHTML(scans, { nameOf, esc, md }) {
  if (!scans.length) return '<p class="empty">還沒有訂閱。到「選股台」設好條件，按「訂閱這組條件」。</p><button type="button" class="btn" data-new>去設條件</button>';
  const co = (id) => `<a href="dashboard.html#${id}">${esc(nameOf(id))}</a>`;
  return `<button type="button" class="btn" data-run>現在比對一次</button>${scans.map((s) => `<article class="sb"><div class="row-between"><h3>${esc(s.name)}</h3><span class="muted small">${s.date ? `${md(s.date)} 比對` : '還沒比對'}</span></div>
    <p class="muted small">${esc(specText(s.spec))}</p>${s.pending ? `<p class="small warn-t">這次沒有比對：${esc(s.pending)}。保留上一次的結果。</p>` : ''}
    <p><b>新進 ${s.added?.length || 0}</b>　${(s.added || []).map(co).join('、') || '沒有'}</p><p><b>退出 ${s.left?.length || 0}</b>　${(s.left || []).map((x) => `${co(x.id)}<small class="muted">（${esc(x.why)}）</small>`).join('、') || '沒有'}</p>
    <details><summary>目前符合 ${s.ids?.length || 0} 檔，以及最近的變化</summary><p>${(s.ids || []).map(co).join('、')}</p>${(s.log || []).filter((x) => x.added.length || x.left.length).slice(0, 10).map((x) => `<p class="small">${md(x.date)}　新進 ${x.added.map(co).join('、') || '無'}　退出 ${x.left.map((y) => co(y.id)).join('、') || '無'}</p>`).join('')}</details>
    <p><button type="button" class="btn" data-spec="${esc(JSON.stringify(s.spec))}">看過去成績</button> <button type="button" class="btn" data-del="${esc(s.key)}">刪除</button></p></article>`).join('')}`;
}
