#!/usr/bin/env python3
"""驗證進場體檢的狀態有沒有用：python3 scripts/check-entry.py .model/history.json
用全市場每日報酬（scripts/history.mjs 產生）比較「某種狀態的股票」和同一天所有股票，之後 20 個交易日的差別。
以現在仍有資料的股票為主，已下市的可能不完整。lib/entry.js 的 STATE 說明文字用的就是這裡的結果。"""
import json, math, re, sys
import numpy as np

h = json.load(open(sys.argv[1])); D, P = h['dates'], h['prices']; T, H = len(D), 20
ids = sorted({i for p in P for i in p if re.match(r'^[1-9]\d{3}$', i)}); ix = {i: k for k, i in enumerate(ids)}
R = np.full((T, len(ids)), np.nan); A = np.zeros_like(R)
for t, p in enumerate(P):
    for i, v in p.items():
        if i in ix and v[2] is not None:
            R[t, ix[i]] = v[2]; A[t, ix[i]] = v[0] * v[1] * 1000
live = ~np.isnan(R)
C = np.exp(np.cumsum(np.log1p(np.clip(np.nan_to_num(R), -.3, .3)), 0))
cum = lambda x: np.vstack([np.zeros(len(ids)), np.cumsum(x, 0)])
cs, ca, cl = cum(C), cum(A), cum(live)
ma = lambda n, t: (cs[t + 1] - cs[t + 1 - n]) / n


def run(name, mode, minval=5e6):
    o = []
    for t in range(82, T - H):
        ok = (cl[t + 1] - cl[t - 79] >= 70) & live[t] & ((ca[t + 1] - ca[t - 19]) / 20 >= minval)
        c, a, b, bp = C[t], ma(20, t), ma(60, t), ma(60, t - 20)
        down = (c < b) & (b < bp); far = (c / a - 1 > .05) & ~down
        s = {'down': down, 'far': far, 'other': ~down & ~far}[mode] & ok
        if s.sum() < 5: continue
        f = C[t + H] / c - 1; low = C[t + 1:t + H + 1].min(0) / c - 1
        o.append((t // H, (f[s].mean() - f[ok].mean()) * 100, (f[s] > np.median(f[ok])).mean() * 100, (low[s] < -.1).mean() * 100, (low[ok] < -.1).mean() * 100))
    o = np.array(o); g = np.array([o[o[:, 0] == k][:, 1].mean() for k in np.unique(o[:, 0])])
    print(f'{name}：20 日比同日平均 {g.mean():+.2f}%（t {g.mean() / g.std(ddof=1) * math.sqrt(len(g)):.2f}，{len(g)} 段）'
          f'，贏過中位數 {o[:, 2].mean():.0f}%，途中跌逾 10% {o[:, 3].mean():.0f}%（全部 {o[:, 4].mean():.0f}%）')


print(D[82], '到', D[T - H - 1])
for n, m in (('下跌趨勢', 'down'), ('離月線 5% 以上', 'far'), ('其他', 'other')): run(n, m)
