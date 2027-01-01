# 驗證 lib/turns.js 的營運轉折。用法：python3 check-turns.py 行情.json 月營收.json 季報.json
# 標籤，2019/07 起，每月 13 日後第一個交易日判斷、隔天收盤買，60 個交易日，和同日合格股票平均比
import json,sys,re,statistics as S
h=json.load(open(sys.argv[1]));D,P=h['dates'],h['prices'];R=json.load(open(sys.argv[2]))
st=json.load(open(sys.argv[3]))
FQ={k[3:]:v for k,v in st.items() if k.startswith('fq:')}
def back(y,n):
    k=int(y[:4])*12+int(y[5:])-1-n;return f'{k//12}-{k%12+1:02d}'
def qk(s):return int(s[:4])*4+int(s[5])-1
cum={qk(k):v for k,v in FQ.items()}
def single(id,k):
    a=cum.get(k,{}).get(id)
    if not a or a[0] is None:return None
    if k%4==0:return a[:3]
    b=cum.get(k-1,{}).get(id)
    if not b:return None
    return [x-y if x is not None and y is not None else None for x,y in zip(a[:3],b[:3])]
def known(d):
    y=int(d[:4]);x=d[5:];return y*4+2 if x>='11-15' else y*4+1 if x>='08-15' else y*4 if x>='05-16' else (y-1)*4+3 if x>='04-01' else (y-1)*4+2
idx=[]
for i,d in enumerate(D):
    m=d[:7]
    if int(d[8:])>=13 and d>='2019-07' and (not idx or D[idx[-1]][:7]!=m):idx.append(i)
res={}
for t in idx:
    if t+61>=len(D) or t<120:continue
    ym=back(D[t][:7],1);q=known(D[t]);E={};r20={}
    for id,p in P[t].items():
        if not re.match(r'^[1-9]\d{3}$',id) or p[0]<10 or p[0]*p[1]<2e4*.5:continue
        w=[P[j].get(id) for j in range(t-19,t+1)]
        if any(x is None for x in w) or sum(x[0]*x[1] for x in w)/20<2e4 or id not in P[t-119]:continue
        r=1
        for j in range(t+2,t+62):
            x=P[j].get(id) if j<len(P) else None
            if x and x[2] is not None:r*=1+x[2]
        E[id]=r-1;z=1
        for x in w:z*=1+(x[2] or 0)
        r20[id]=z-1
    if len(E)<100:continue
    mk=S.mean(E.values());m20=S.mean(r20.values());F={}
    for id in E:
        ys=[]
        for i in range(6):
            a=(R.get(back(ym,i)) or {}).get(id);ys.append(a[0]/a[2]-1 if a and a[2] and a[0] is not None else None)
        def s3(o):
            v=[(R.get(back(ym,o+i)) or {}).get(id) for i in range(3)]
            if any(not a or not a[2] or a[0] is None for a in v):return None
            return sum(a[0] for a in v)/sum(a[2] for a in v)-1
        n,w=s3(0),s3(3);f=[]
        if all(y is not None for y in ys[:4]) and ys[0]>ys[1]>ys[2]>ys[3]:f.append('連續回溫')
        if ys[0] is not None and ys[1] is not None and ys[0]>0>ys[1]:f.append('營收轉正')
        if n is not None and w is not None:
            if n>w:f.append('增速提高')
            if n>w and n>0 and r20[id]<m20:f.append('股價落後')
            if n>0 and n-w>.1:f.append('增速快10點且成長')
        a,b,c,y=[single(id,q-i) for i in (0,1,2,4)]
        g=lambda s:s[1]/s[0] if s and s[0] and s[0]>0 and s[1] is not None else None
        if a and b and a[2] is not None and b[2] is not None and a[2]>0>b[2]:f.append('本業轉盈')
        if None not in (g(a),g(b),g(c)) and g(a)>g(b)>g(c):f.append('毛利連升')
        if a and y and None not in (a[0],a[2],y[0],y[2]) and a[0]>y[0] and a[2]<y[2]:f.append('獲利背離')
        for k in f:F.setdefault(k,[]).append(E[id]-mk)
    for k,v in F.items():
        if len(v)>=3:res.setdefault(k,[]).append((D[t],S.mean(v)*100,len(v),sum(x>0 for x in v)/len(v)*100))
print('標籤 期數 平均超額% t(每三期取一) 贏的期數 每期中位檔數 贏平均的比例')
for k,v in res.items():
    e=[x[1] for x in v];ts=[]
    for o in range(3):
        u=e[o::3];ts.append(S.mean(u)/(S.stdev(u)/len(u)**.5))
    half=len(e)//2
    print(k,len(e),round(S.mean(e),2),round(S.mean(ts),1),sum(x>0 for x in e),S.median(x[2] for x in v),round(S.mean(x[3] for x in v)),'前後半',round(S.mean(e[:half]),1),round(S.mean(e[half:]),1))
