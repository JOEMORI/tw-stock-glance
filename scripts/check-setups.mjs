// 型態掃描的五種型態、強勢股篩選（不含外資條件）有沒有用：node scripts/check-setups.mjs <history.json>
// 用全市場每日行情（scripts/history.mjs 產生）看隔天收盤買進後 5、20 天，和同一天所有符合成交門檻的股票比。
// 結果都沒有用，所以 4.9 拿掉選股的型態掃描與強勢股篩選；型態只留給時光機挑「過去同樣的日子」。
import fs from 'node:fs';
import { setBuiltin, fineAll } from '../lib/classify.js';
import { findSetups } from '../lib/nextday.js';
setBuiltin(JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url))));const fine=fineAll({});
const m=JSON.parse(fs.readFileSync(process.argv[2])),D=m.dates,P=m.prices,T=D.length;
const ids=new Set();for(const p of P)for(const i in p)if(/^[1-9]\d{3}$/.test(i))ids.add(i);
const idl=[...ids],N=idl.length;console.log('股票',N,'天',T);
const L=idl.map(()=>new Float64Array(T)),V=idl.map(()=>new Float64Array(T)),VO=idl.map(()=>new Float64Array(T)),C=idl.map(()=>new Float64Array(T)),ok=idl.map(()=>new Uint8Array(T));
idl.forEach((id,k)=>{let l=0;for(let t=0;t<T;t++){const p=P[t][id];if(p){ok[k][t]=1;if(Number.isFinite(p[2]))l+=Math.log1p(Math.max(-.3,Math.min(.3,p[2])));V[k][t]=p[0]*p[1]*1000;VO[k][t]=p[1];C[k][t]=p[0];}L[k][t]=l;}});
const res={};const add=(k,h,t,x)=>{((res[k]||={})[h]||=[]).push([t,x.reduce((a,b)=>a+b,0)/x.length,x.length,x.filter(y=>y>0).length]);};
const med=(a)=>{const s=[...a].sort((x,y)=>x-y);return s[s.length>>1];};
for(let t=80;t<T-22;t++){
  const liq=[];for(let k=0;k<N;k++)if(ok[k][t]&&C[k][t]>=10&&V[k][t]>=2e8)liq.push(k); // 和型態掃描同一條件：10 元以上、當天成交 2 億以上
  if(liq.length<50)continue;
  const F={};for(const h of [5,20]){const f={};let s=0;for(const k of liq){f[k]=Math.exp(L[k][t+1+h]-L[k][t+1])-1;s+=f[k];}F[h]={f,b:s/liq.length,m:med(liq.map(k=>f[k]))};}
  const G={};const put=(n,k)=>(G[n]||=[]).push(k);
  // 族群 5 日漲幅前三
  const g={};for(const k of liq){const c=fine[idl[k]];if(c)(g[c]||=[]).push(k);}
  const top=Object.entries(g).filter(([,l])=>l.length>=4).map(([c,l])=>[c,l.reduce((s,k)=>s+Math.exp(L[k][t]-L[k][t-5])-1,0)/l.length]).sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>x[0]);
  for(const k of liq){const c=[];for(let j=t-79;j<=t;j++)c.push(Math.exp(L[k][j]));
    for(const s of findSetups(c).tags)put(s,k);
    let v=0;for(let j=t-20;j<t;j++)v+=VO[k][j];v/=20;const vr=v>0?VO[k][t]/v:0;let ma=0;for(let j=t-19;j<=t;j++)ma+=Math.exp(L[k][j]);ma/=20;
    if(top.includes(fine[idl[k]])&&Math.exp(L[k][t])>ma&&vr>=1.5)put('強勢股（不含外資條件）',k);
  }
  for(const [n,l] of Object.entries(G))for(const h of [5,20])add(n,h,t,l.map(k=>F[h].f[k]-F[h].b));
}
const NM={breakout_20d:'20 日新高突破',bull_flag:'多頭旗形',reclaim_ma20:'站回月線',oversold:'超賣',oversold_bounce:'超賣反彈'};
for(const [n,o] of Object.entries(res))for(const h of [5,20]){const l=o[h],cnt=l.reduce((s,x)=>s+x[2],0),win=l.reduce((s,x)=>s+x[3],0);
  // 每天等權；t 值用不重疊的期間（每 h 天取一天，取各起點平均）
  const byT=new Map(l.map(x=>[x[0],x[1]]));const ts=[];for(let o0=0;o0<h;o0++){const v=[];for(let t=80+o0;t<T;t+=h)if(byT.has(t))v.push(byT.get(t));const m0=v.reduce((a,b)=>a+b,0)/v.length,sd=Math.sqrt(v.reduce((s,x)=>s+(x-m0)**2,0)/(v.length-1));ts.push(m0/sd*Math.sqrt(v.length));}
  const mean=l.reduce((s,x)=>s+x[1],0)/l.length;const yr={};for(const x of l)(yr[D[x[0]].slice(0,4)]||=[]).push(x[1]);
  console.log((NM[n]||n).padEnd(12),h+'日','次數',cnt,'天',l.length,'比平均',(mean*100).toFixed(2)+'%','t',(ts.reduce((a,b)=>a+b,0)/ts.length).toFixed(2),'贏過平均',Math.round(win/cnt*100)+'%',h===20?Object.entries(yr).map(([y,v])=>y.slice(2)+':'+(v.reduce((a,b)=>a+b,0)/v.length*100).toFixed(1)).join(' '):'');}
