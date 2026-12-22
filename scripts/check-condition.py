#!/usr/bin/env python3
"""體質分驗證：每個月底用當時已公布的營收與季報算分數，隔天收盤起算 20、60 個交易日，和當時所有股票比。
python3 scripts/check-condition.py <history.json> <store.json>（store.json 含 rev:<年-月> 與 fq:<年>Q<季>）
沒扣交易成本。t 值用不重疊的期間算。"""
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
    F = {'近三月營收最低': np.minimum(np.minimum(r[0], r[1]), r[2]), '營收加速': r[0] - (r[1] + r[2] + r[3]) / 3,
         '本業獲利增減': arr({i: (c[i][2] - p[i][2]) / p[i][0] for i in c if i in p and p[i][0] > 0}),
         '毛利率增減': arr({i: c[i][1] / c[i][0] - p[i][1] / p[i][0] for i in c if i in p and p[i][0] > 0 and c[i][0] > 0})}
    ok = (A[t - 19:t + 1].mean(0) >= 5e6) & live[t] & ~np.isnan(np.sum(list(F.values()), 0))
    X = {k: rk(v, ok) for k, v in F.items()}; X['體質分'] = np.mean(list(X.values()), 0)
    for H in (20, 60):
        if t + 1 + H >= T: continue
        f = np.expm1(L[t + 1 + H] - L[t + 1])[ok]
        for k, x in X.items():
            o = np.argsort(x[ok], kind='stable'); n = len(o) // 5
            rows.append((m, H, k, (f[o[:n]].mean() - f.mean()) * 100, (f[o[-n:]].mean() - f.mean()) * 100, (f[o[:n]] < np.median(f)).mean() * 100, pd.Series(x[ok]).rank().corr(pd.Series(f).rank())))
df = pd.DataFrame(rows, columns='m H k lo hi loss ic'.split())
def tv(x, H):
    x = np.asarray(x); s = 1 if H == 20 else 3
    return np.nanmean([x[k::s].mean() / x[k::s].std(ddof=1) * math.sqrt(len(x[k::s])) for k in range(s)])
for (H, k), g in df.groupby(['H', 'k'], sort=False):
    print(f"{H} 日 {k}：{g.m.iloc[0]} 到 {g.m.iloc[-1]} 共 {len(g)} 月｜最差五分之一 {g.lo.mean():+.2f}%（t {tv(g.lo, H):+.2f}，{(g.lo < 0).sum()}/{len(g)} 月較差，輸給中位數 {g.loss.mean():.0f}%）｜最好五分之一 {g.hi.mean():+.2f}%（t {tv(g.hi, H):+.2f}，{(g.hi > 0).sum()}/{len(g)}）｜IC {g.ic.mean():+.3f}")
g = df[(df.H == 60) & (df.k == '體質分')]
print('逐年（60 日）：' + '；'.join(f"{y} 最差 {x.lo.mean():+.1f}%、最好 {x.hi.mean():+.1f}%" for y, x in g.groupby(g.m.str[:4])))
