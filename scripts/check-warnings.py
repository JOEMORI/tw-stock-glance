#!/usr/bin/env python3
"""自選股警訊總表的驗證：四個警訊疊在一起，之後是不是更差。定義和插件相同（lib/warn-table.js）。
python3 scripts/check-warnings.py <history.json> <store.json>（store.json 含 rev:<年-月> 與 fq:<年>Q<季>）
每個月底用當時已公布的資料數警訊，隔天收盤起算 20、60 個交易日，和四項都有資料的所有股票比。沒扣交易成本，t 值用不重疊的期間算。"""
import json, math, re, sys
import numpy as np, pandas as pd

h = json.load(open(sys.argv[1])); D, P = h['dates'], h['prices']; T = len(D); st = json.load(open(sys.argv[2]))
ids = sorted({i for p in P for i in p if re.match(r'^[1-9]\d{3}$', i)}); ix = {i: k for k, i in enumerate(ids)}; N = len(ids)
R = np.full((T, N), np.nan); A = np.zeros((T, N))
for t, p in enumerate(P):
    for i, v in p.items():
        if i in ix and v[2] is not None: R[t, ix[i]] = v[2]; A[t, ix[i]] = v[0] * v[1] * 1000
live = ~np.isnan(R); L = np.cumsum(np.log1p(np.clip(np.nan_to_num(R), -.3, .3)), 0)
arr = lambda d: np.array([d.get(i, np.nan) for i in ids], float)
rev = {k[4:]: arr({i: (v[0] / v[2] - 1) * 100 for i, v in st[k].items() if v[0] is not None and v[2] and v[2] > 0}) for k in st if k.startswith('rev:')}
Q = {k[3:]: st[k] for k in st if k.startswith('fq:')}
def one(y, s):
    a, b, o = Q.get(f'{y}Q{s}'), Q.get(f'{y}Q{s-1}') if s > 1 else None, {}
    if not a or (s > 1 and not b): return o
    for i, v in a.items():
        p = [0, 0, 0] if s == 1 else b.get(i)
        if p and None not in v[:3] and None not in p[:3]: o[i] = [v[j] - p[j] for j in range(3)]
    return o
def known(d):
    y, x = int(d[:4]), d[5:]
    return (y, 3) if x >= '11-15' else (y, 2) if x >= '08-15' else (y, 1) if x >= '05-16' else (y - 1, 4) if x >= '04-01' else (y - 1, 3)
pm = lambda m, n: (lambda k: f'{k // 12}-{k % 12 + 1:02d}')(int(m[:4]) * 12 + int(m[5:]) - 1 - n)
rk = lambda a, ok: pd.Series(np.where(ok, a, np.nan)).rank(pct=True).values
rows = []
for m in sorted({d[:7] for d in D}):
    t = max(k for k, d in enumerate(D) if d[:7] == m); r = [rev.get(pm(m, n)) for n in (1, 2, 3, 4)]
    if t < 120 or t + 21 >= T or any(x is None for x in r): continue
    y, s = known(D[t]); c, p = one(y, s), one(y - 1, s)
    if len(c) < 500 or len(p) < 500: continue
    F = [np.minimum(np.minimum(r[0], r[1]), r[2]), r[0] - (r[1] + r[2] + r[3]) / 3,
         arr({i: (c[i][2] - p[i][2]) / p[i][0] for i in c if i in p and p[i][0] > 0}),
         arr({i: c[i][1] / c[i][0] - p[i][1] / p[i][0] for i in c if i in p and p[i][0] > 0 and c[i][0] > 0})]
    ok = (A[t - 19:t + 1].mean(0) >= 5e6) & live[t] & ~np.isnan(np.sum(F, 0))
    # 體質分和插件一樣用全部公司排名
    al = ~np.isnan(np.sum(F, 0)); cond = pd.Series(np.where(al, np.mean([rk(v, al) for v in F], 0), np.nan)).rank(pct=True).values
    W = {'營收連 2 月衰退': (r[0] < 0) & (r[1] < 0),
         '本業由賺轉虧': arr({i: 1.0 if i in p and c[i][2] < 0 <= p[i][2] else 0.0 for i in c}) == 1,
         '體質分最差五分之一': cond <= .2,
         '5 日內創 60 日新低': np.any([L[k] <= L[k - 59:k + 1].min(0) + 1e-9 for k in range(t - 4, t + 1)], 0)}
    n = np.sum([w.astype(int) for w in W.values()], 0)
    G = {**W, '0 個': n == 0, '1 個': n == 1, '2 個': n == 2, '3 個以上': n >= 3, '2 個以上': n >= 2}
    for H in (20, 60):
        if t + 1 + H >= T: continue
        f = np.expm1(L[t + 1 + H] - L[t + 1]); base, med = f[ok].mean(), np.median(f[ok])
        for k, g in G.items():
            g = g & ok
            if g.sum() >= 5: rows.append((m, H, k, (f[g].mean() - base) * 100, (f[g] < med).mean() * 100, g.sum(), ok.sum()))
df = pd.DataFrame(rows, columns='m H k ex loss n N'.split())
def tv(x, H):
    x = np.asarray(x); q = 1 if H == 20 else 3
    return np.nanmean([x[k::q].mean() / x[k::q].std(ddof=1) * math.sqrt(len(x[k::q])) for k in range(q)])
for (H, k), g in df.groupby(['H', 'k'], sort=False):
    print(f"{H} 日 {k}：{g.m.iloc[0]} 到 {g.m.iloc[-1]}｜平均 {g.ex.mean():+.2f}%（t {tv(g.ex, H):+.2f}，{(g.ex < 0).sum()}/{len(g)} 月較差）｜輸給中位數 {g.loss.mean():.0f}%｜每月 {g.n.mean():.0f}/{g.N.mean():.0f} 檔")
for k in ('2 個以上', '3 個以上'):
    g = df[(df.H == 60) & (df.k == k)]
    print(f'逐年（60 日，{k}）：' + '；'.join(f"{y} {x.ex.mean():+.1f}%" for y, x in g.groupby(g.m.str[:4])))
