#!/usr/bin/env python3
"""跌幅風險模型：用過去波動估計「接下來 20 個交易日，收盤最低會跌到哪」，並檢查估得準不準。
python3 scripts/check-risk.py <history.json> [切分日，預設取前 60% 的日子來估參數]
做法：σ預測 = b0 + b1·近20日波動 + b2·近60日 + b3·近120日（用較早的期間估），
      再看「實際最大跌幅 ÷（σ預測 × √20）」的分布，當作 lib/risk.js 的換算表。之後的期間完全沒用來估，只拿來檢查。"""
import json, re, sys
import numpy as np

h = json.load(open(sys.argv[1])); D, P = h['dates'], h['prices']; T = len(D); H = 20
ids = sorted({i for p in P for i in p if re.match(r'^[1-9]\d{3}$', i)}); ix = {i: k for k, i in enumerate(ids)}; N = len(ids)
R = np.full((T, N), np.nan, np.float32); A = np.zeros((T, N), np.float32)
for t, p in enumerate(P):
    for i, v in p.items():
        if i in ix and v[2] is not None: R[t, ix[i]] = np.log1p(max(-.3, min(.3, v[2]))); A[t, ix[i]] = v[0] * v[1] * 1000
live = ~np.isnan(R); L = np.cumsum(np.nan_to_num(R).astype(float), 0)
X, Y, Z, W, G = [], [], [], [], []
for t in range(125, T - H, 5):
    ok = (A[t - 19:t + 1].mean(0) >= 5e6) & live[t] & (live[t - 119:t + 1].sum(0) >= 115) & (live[t + 1:t + H + 1].sum(0) >= 15)
    if ok.sum() < 300: continue
    s = lambda n: np.nanstd(R[t - n + 1:t + 1][:, ok], 0)
    s60 = s(60); x = np.column_stack([np.ones(ok.sum()), s(20), s60, s(120)])
    X.append(x); Y.append(np.nanstd(R[t + 1:t + H + 1][:, ok], 0)); Z.append(np.maximum(0, -(L[t + 1:t + H + 1][:, ok] - L[t][ok]).min(0))); W.append(np.full(ok.sum(), t))
X, Y, Z, W = np.vstack(X), np.concatenate(Y), np.concatenate(Z), np.concatenate(W)
cut = D.index(next(d for d in D if d >= sys.argv[2])) if len(sys.argv) > 2 else int(125 + (T - 125) * .6)
tr, te = W + H < cut, W >= cut
b = np.linalg.lstsq(X[tr], Y[tr], rcond=None)[0]; sg = X @ b
u = Z / (sg * np.sqrt(H)); ps = [.1, .2, .3, .4, .5, .6, .7, .8, .85, .9, .95, .98]
q = np.quantile(u[tr], ps)
print('期間', D[0], D[-1], '估參數到', D[cut], '樣本', tr.sum(), te.sum())
print('b =', [round(float(x), 4) for x in b]); print('q =', dict(zip(ps, [round(float(x), 3) for x in q])))
print('沒用過的期間：σ 排序相關', round(float(np.corrcoef(np.argsort(np.argsort(sg[te])), np.argsort(np.argsort(Y[te])))[0, 1]), 3), '（只用近60日', round(float(np.corrcoef(np.argsort(np.argsort(X[te, 2])), np.argsort(np.argsort(Y[te])))[0, 1]), 3), '）')
for p in (.5, .8, .9, .95): print(f'  估「{p:.0%} 的機會不會跌超過」→ 實際 {np.mean(u[te] <= q[ps.index(p)]):.1%}')
pr = lambda s, x: 1 - np.interp(x / (s * np.sqrt(H)), np.r_[0, q], np.r_[0.0, ps])
e = pr(sg[te], -np.log(.9)); a = Z[te] >= -np.log(.9)
for lo, hi in ((0, .1), (.1, .2), (.2, .3), (.3, .4), (.4, .5), (.5, 1)):
    m = (e >= lo) & (e < hi)
    if m.sum() > 500: print(f'  估計跌逾 10% 的機率 {lo:.0%} 到 {hi:.0%}：平均估 {e[m].mean():.0%}，實際 {a[m].mean():.0%}（{m.sum()} 筆）')
for y in sorted({D[int(t)][:4] for t in np.unique(W[te])}):
    m = te & np.array([D[int(t)][:4] == y for t in W]); print(' ', y, f'50% 線涵蓋 {np.mean(u[m] <= q[4]):.0%}、90% 線涵蓋 {np.mean(u[m] <= q[9]):.0%}')
# 檢查過後，用全部期間重估一次，才是 lib/risk.js 用的參數
b = np.linalg.lstsq(X, Y, rcond=None)[0]; q = np.quantile(Z / ((X @ b) * np.sqrt(H)), ps)
print('lib/risk.js：b', [round(float(x), 4) for x in b], 'q', [round(float(x), 3) for x in q])
