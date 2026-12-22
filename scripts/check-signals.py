#!/usr/bin/env python3
"""驗證「三件事」和提醒用的訊號有沒有用。
python3 scripts/check-signals.py <history.json> [store.json]
history.json：scripts/history.mjs 產生的全市場每日行情。store.json：含 rev:<年-月>（月營收）與 fq:<年>Q<季>（累計季報）的插件儲存。
每個訊號都和同一天（或同一期公布）的所有股票比之後的報酬；t 值用不重疊的期間算。以現在的名單回推，沒扣交易成本。"""
import json, math, re, sys
import numpy as np

h = json.load(open(sys.argv[1])); D, P = h['dates'], h['prices']; T = len(D)
ids = sorted({i for p in P for i in p if re.match(r'^[1-9]\d{3}$', i)}); ix = {i: k for k, i in enumerate(ids)}; N = len(ids)
R = np.full((T, N), np.nan); V = np.zeros((T, N)); A = np.zeros((T, N))
for t, p in enumerate(P):
    for i, v in p.items():
        if i in ix and v[2] is not None:
            R[t, ix[i]] = v[2]; V[t, ix[i]] = v[1]; A[t, ix[i]] = v[0] * v[1] * 1000
live = ~np.isnan(R); C = np.exp(np.cumsum(np.log1p(np.clip(np.nan_to_num(R), -.3, .3)), 0))
cum = lambda x: np.vstack([np.zeros(N), np.cumsum(x, 0)])
cs, ca, cl = cum(C), cum(A), cum(live)
ma = lambda n, t: (cs[t + 1] - cs[t + 1 - n]) / n
okf = lambda t: (cl[t + 1] - cl[t - 79] >= 70) & live[t] & ((ca[t + 1] - ca[t - 19]) / 20 >= 5e6)
tv = lambda x: x.mean() / x.std(ddof=1) * math.sqrt(len(x)) if len(x) > 2 else float('nan')


def daily(name, f, H=20):
    o = []
    for t in range(85, T - H):
        ok = okf(t); s = f(t) & ok
        if s.sum() < 3: continue
        r = C[t + H] / C[t] - 1
        o.append((t // H, (r[s].mean() - r[ok].mean()) * 100, (r[s] > np.median(r[ok])).mean() * 100))
    o = np.array(o); g = np.array([o[o[:, 0] == k][:, 1].mean() for k in np.unique(o[:, 0])])
    print(f'{name}：{H} 日 {g.mean():+.2f}%（t {tv(g):+.2f}，{len(g)} 段）贏過中位數 {o[:, 2].mean():.0f}%')


hi = lambda n, t: C[t - n:t].max(0)
lo = lambda n, t: C[t - n:t].min(0)
for n, f in {
    '創 60 日新低': lambda t: C[t] < lo(60, t), '跌破 20 日低點': lambda t: (C[t] < lo(20, t)) & (C[t - 1] >= lo(20, t - 1)),
    '當天跌破月線': lambda t: (C[t] < ma(20, t)) & (C[t - 1] >= ma(20, t - 1)), '當天站上月線': lambda t: (C[t] > ma(20, t)) & (C[t - 1] <= ma(20, t - 1)),
    '創 60 日新高': lambda t: C[t] > hi(60, t),
}.items(): daily(n, f)

if len(sys.argv) > 2:
    st = json.load(open(sys.argv[2]))
    first = lambda s: next((t for t, x in enumerate(D) if x >= s), None)

    def study(name, groups):  # groups：[(起算日索引, 入選, 對照)]
        for H in (20, 60):
            ex, w = [], []
            for t, sel, uni in groups:
                if t is None or t < 80 or t + H >= T: continue
                ok = okf(t); u = [ix[i] for i in uni if i in ix and ok[ix[i]]]; s = [ix[i] for i in sel if i in ix and ok[ix[i]]]
                if len(s) < 10: continue
                r = C[t + H] / C[t] - 1; ex.append((r[s].mean() - r[u].mean()) * 100); w.append((r[s] > np.median(r[u])).mean() * 100)
            if len(ex) < 3: continue
            x = np.array(ex); step = 1 if H == 20 else 3
            print(f'{name}：{H} 日 {x.mean():+.2f}%（不重疊 t {np.nanmean([tv(x[k::step]) for k in range(step)]):+.2f}）正的 {(x > 0).sum()}/{len(x)} 期，贏過中位數 {np.mean(w):.0f}%')

    rev = {(i, int(k[4:8]) * 12 + int(k[9:11])): (v[0] / v[2] - 1) * 100 for k in st if k.startswith('rev:') for i, v in st[k].items() if v[0] and v[2] and v[2] > 0}
    months = sorted({k for _, k in rev})

    def by_month(cond):
        out = []
        for k in months[2:]:
            y, m = k // 12, k % 12 + 1  # 次月
            uni = {i: [rev.get((i, k - j)) for j in range(3)] for i in ids}; uni = {i: v for i, v in uni.items() if None not in v}
            out.append((first(f'{y}-{m:02d}-13'), [i for i in uni if cond(uni[i])], list(uni)))
        return out
    study('營收年增連 2 個月為負', by_month(lambda v: v[0] < 0 and v[1] < 0))
    study('營收年增連 3 個月超過 20%', by_month(lambda v: min(v) > 20))

    q = {(i, int(k[3:7]) * 4 + int(k[8]) - 1): v for k in st if k.startswith('fq:') for i, v in st[k].items()}
    def one(i, k):
        v = q.get((i, k)); p = [0, 0, 0] if k % 4 == 0 else q.get((i, k - 1))
        return None if not v or not p or v[2] is None or p[2] is None else v[2] - p[2]
    due = {0: (0, 5, 16), 1: (0, 8, 15), 2: (0, 11, 15), 3: (1, 4, 1)}
    g = []
    for k in sorted({k for _, k in q}):
        a = {i: (one(i, k), one(i, k - 4)) for i in ids}; a = {i: v for i, v in a.items() if None not in v}
        dy, m, d = due[k % 4]
        if len(a) >= 300: g.append((first(f'{k // 4 + dy}-{m:02d}-{d:02d}'), [i for i, v in a.items() if v[0] < 0 <= v[1]], list(a)))
    study('單季本業由賺轉虧', g)
