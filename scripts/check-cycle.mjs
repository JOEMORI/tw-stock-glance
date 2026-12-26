// 驗證 lib/cycle.js：產業狀態、轉折、成交比重、多重訊號出現之後，一到三個月和全市場平均比。結果抄在 cycle.js 的 PAST、PAST_MULTI。
// 用法：node scripts/check-cycle.mjs <資料夾>，裡面要有 rev7.json（歷年月營收）、fin.json、fq-old.json（季報）、chips/*.json.gz（三大法人，chips-history.mjs 產生）
import fs from 'node:fs'; import zlib from 'node:zlib'; import { groupOps, stateOf, sum3, monthBack as back } from '../lib/cycle.js'; import { singles } from '../lib/chain.js';
const W=process.argv[2].replace(/\/?$/,'/'),ROOT=new URL('..',import.meta.url).pathname,J=(f)=>JSON.parse(fs.readFileSync(f)),G=(f)=>JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
const lab=G(ROOT+'data/lab.json.gz').months,cos=J(ROOT+'data/companies.json').list,r7=J(W+'rev7.json'),fin=J(W+'fin.json'),old=J(W+'fq-old.json');
const rev={};for(const [k,v] of Object.entries(r7))rev['rev:'+k]=v;for(const k of Object.keys(fin))if(k.startsWith('rev:')&&!rev[k])rev[k]=fin[k];
const fq={};for(const [k,v] of Object.entries(old))fq['fq:'+k]={...v.sii,...v.otc,...(v.sii?{}:v)};for(const k of Object.keys(fin))if(k.startsWith('fq:'))fq[k]={...(fq[k]||{}),...fin[k]};
const known=(d)=>{const y=+d.slice(0,4),x=d.slice(5);return x>='11-15'?y*4+2:x>='08-15'?y*4+1:x>='05-16'?y*4:x>='04-01'?(y-1)*4+3:(y-1)*4+2;};
const chips={};for(const f of fs.readdirSync(W+'chips'))if(/gz$/.test(f))Object.assign(chips,G(W+'chips/'+f));const CD=Object.keys(chips).sort();
const inst=(d)=>{const l=CD.filter((x)=>x<=d).slice(-20);if(l.length<20||l[0]<'2022')return null;const o={};for(const x of l)for(const m of ['twI','otcI'])for(const [id,v] of Object.entries(chips[x][m]||{}))o[id]=(o[id]||0)+(v[0]||0)+(v[1]||0);return o;};
const ret=(m,i)=>m.g?.length===4?m.g.reduce((a,s)=>a*(1+s[i]/1000),1)-1:null;
const by=(f)=>{const o={};for(const [id,c] of Object.entries(cos)){const k=f(c);if(k)(o[k]||=[]).push(id);}return o;};
const sets={產業:by((c)=>c[1]),環節:by((c)=>c[3])};
const avg=(a)=>a.length?a.reduce((x,y)=>x+y,0)/a.length:NaN;
const out={};
for(const [sn,gs] of Object.entries(sets)){
  const rec=[];const hist={};
  for(let t=0;t<lab.length;t++){const m=lab[t],ym=back(m.d.slice(0,7),1),q=known(m.d),idx=new Map(m.id.map((x,i)=>[String(x),i])),I=inst(m.d);
    const f=(n)=>{const o={};if(t+n>lab.length-1)return null;const cur=new Map();for(let k=0;k<n;k++){const mm=lab[t+k];if(!mm.g)return null;const ix=new Map(mm.id.map((x,i)=>[String(x),i]));for(const id of idx.keys()){const i=ix.get(id);const r=i==null?0:ret(mm,i);cur.set(id,(cur.get(id)??1)*(1+r));}}return cur;};
    const f1=f(1),f3=f(3);if(!f1)continue;const mk1=avg([...f1.values()])-1,mk3=f3?avg([...f3.values()])-1:null,tot=m.va.reduce((a,b)=>a+b,0);
    const fqk=Object.fromEntries(Object.entries(fq).filter(([k])=>+k.slice(3,7)*4+ +k.slice(8)-1<=q));
    for(const [g,ids0] of Object.entries(gs)){const ids=ids0.filter((x)=>idx.has(x));if(ids.length<4)continue;
      const o=groupOps(ids,{rev,fq:fqk,ym}),st=stateOf(o);const e1=avg(ids.map((x)=>f1.get(x)))-1-mk1,e3=f3?avg(ids.map((x)=>f3.get(x)))-1-mk3:null;
      const sh=ids.reduce((a,x)=>a+m.va[idx.get(x)],0)/tot*100,rs=avg(ids.map((x)=>m.rs[idx.get(x)])),amt=ids.reduce((a,x)=>a+m.va[idx.get(x)]*1e7*20,0),net=I?ids.reduce((a,x)=>a+(I[x]||0)*1000*m.px[idx.get(x)],0)/amt*100:null;
      const h=(hist[g]||=[]);const p=h.at(-3),p1=h.at(-1);const r={d:m.d,g,st,e1,e3,sh,rs,net,now:o.now,was:o.was,dgm:o.dgm,shp:p&&p.sh>0?(sh/p.sh-1)*100:null,rsp:p?.rs,netp:p1?.net,pst:p?.st,dgmp:p?.dgm};h.push(r);rec.push(r);}
  }
  out[sn]=rec;
  const show=(name,f)=>{const a=rec.filter((r)=>r.e3!=null&&f(r)),e=a.map((r)=>r.e3*100),e1=a.map((r)=>r.e1*100);const byM={};for(const r of a)(byM[r.d]||=[]).push(r.e3*100);const ms=Object.values(byM).map(avg);const mid=Math.floor(Object.keys(byM).length/2),so=Object.keys(byM).sort();console.log(sn,name.padEnd(26),'次',String(a.length).padStart(5),'月',ms.length,'1月',avg(e1).toFixed(2),'3月',avg(e).toFixed(2),'月平均',avg(ms).toFixed(2),'勝率',(e.filter((x)=>x>0).length/e.length*100).toFixed(0),'前半',avg(so.slice(0,mid).map((k)=>avg(byM[k]))).toFixed(2),'後半',avg(so.slice(mid).map((k)=>avg(byM[k]))).toFixed(2));};
  show('全部',()=>true);for(const s of ['grow','up','turn','mix','weak'])show('狀態 '+s,(r)=>r.st===s);
  show('轉好 weak→其他',(r)=>r.pst==='weak'&&['turn','up','grow'].includes(r.st));show('轉差 grow/up→mix/weak',(r)=>['grow','up'].includes(r.pst)&&['mix','weak'].includes(r.st));
  show('成交占比 3 月升 20%+',(r)=>r.shp>=20);show('成交占比升且走勢強',(r)=>r.shp>=20&&r.rs>=55);show('成交占比升但走勢弱',(r)=>r.shp>=20&&r.rs<45);show('成交占比降 20%+',(r)=>r.shp<=-20);
  show('走勢平均>=60',(r)=>r.rs>=60);show('走勢平均<=40',(r)=>r.rs<=40);show('法人買超 >2%',(r)=>r.net>2);show('法人賣超 <-2%',(r)=>r.net<-2);
  show('毛利率年增 1 點以上',(r)=>r.dgm>=1);show('毛利率年減 1 點以上',(r)=>r.dgm<=-1);
  const turned=(r)=>[(r.now>0&&r.was<=0),(r.dgm>0&&r.dgmp<=0),(r.net>0&&r.netp<=0),(r.rs>=50&&r.rsp<50)].filter(Boolean).length;
  show('四項中 2 項以上剛轉好',(r)=>turned(r)>=2);show('四項中 3 項以上剛轉好',(r)=>turned(r)>=3);
}
// 個股多重訊號
const rows=[];for(let t=0;t<lab.length-3;t++){const m=lab[t];if(!m.g||m.d<'2022-10')continue;const I=inst(m.d);if(!I)continue;const ym=back(m.d.slice(0,7),1),q=known(m.d);const fqk=Object.fromEntries(Object.entries(fq).filter(([k])=>+k.slice(3,7)*4+ +k.slice(8)-1<=q));
  const c1=m.id.map((x,i)=>ret(m,i)),mk=avg(c1);const nx=[1,2].map((k)=>new Map(lab[t+k].id.map((x,i)=>[x,lab[t+k].g?ret(lab[t+k],i):null])));const c3=m.id.map((x,i)=>(1+c1[i])*(1+(nx[0].get(x)??0))*(1+(nx[1].get(x)??0))-1),mk3=avg(c3);
  m.id.forEach((x,i)=>{const id=String(x),a=sum3(rev,id,ym),b=sum3(rev,id,ym,3);if(!a||!b)return;const n=a[0]/a[1]-1,w=b[0]/b[1]-1,s=singles(fqk,id),z=s.at(-1),y=z&&s.find((v)=>v.k===z.k-4),gmu=z&&y&&z.rev>0&&y.rev>0&&z.gp!=null&&y.gp!=null?z.gp/z.rev-y.gp/y.rev:null;
    rows.push({d:m.d,F:n>0&&n>w&&gmu>0,F2:n>0.1&&gmu>0,C:(I[id]||0)*1000*m.px[i]/(m.va[i]*1e7*20)>0.02,T:m.rs[i]>=70&&m.bi[i]>=0,e1:(c1[i]-mk)*100,e3:(c3[i]-mk3)*100});});}
const s2=(n,f)=>{const a=rows.filter(f);const bm={};for(const r of a)(bm[r.d]||=[]).push(r.e3);const ks=Object.keys(bm).sort(),h=ks.length>>1;console.log('個股',n.padEnd(22),a.length,'1月',avg(a.map((r)=>r.e1)).toFixed(2),'3月',avg(a.map((r)=>r.e3)).toFixed(2),'贏',(a.filter((r)=>r.e3>0).length/a.length*100).toFixed(0),'前半',avg(ks.slice(0,h).map((k)=>avg(bm[k]))).toFixed(2),'後半',avg(ks.slice(h).map((k)=>avg(bm[k]))).toFixed(2),'月勝',(ks.filter((k)=>avg(bm[k])>0).length/ks.length*100).toFixed(0));};
s2('全部',()=>true);s2('基本面',(r)=>r.F);s2('籌碼',(r)=>r.C);s2('技術',(r)=>r.T);s2('基本+籌碼',(r)=>r.F&&r.C);s2('基本+技術',(r)=>r.F&&r.T);s2('籌碼+技術',(r)=>r.C&&r.T);s2('三項都有',(r)=>r.F&&r.C&&r.T);s2('三項都有(營收>10%)',(r)=>r.F2&&r.C&&r.T);s2('三項都沒有',(r)=>!r.F&&!r.C&&!r.T);
