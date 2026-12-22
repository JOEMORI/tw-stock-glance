"""多因子模型的長期驗證：每 120 個交易日重新訓練一次，只用當時已經知道的資料，把七年的每一段都測過。
python3 scripts/model/walkforward.py <history.json> [rev-yoy.json]
過關條件（2026-12-22 測之前就定好，沒有看結果再改）：
  1. 平均 IC 大於 0.02  2. t 大於 2（每 20 天算一個獨立樣本）  3. 三段至少兩段為正
  4. 前 10% 減後 10% 的 20 日報酬大於 0.6%（一趟手續費加證交稅）"""
import json, math, sys, importlib.util, os
import numpy as np, pandas as pd, lightgbm as lgb

spec = importlib.util.spec_from_file_location('fr', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'factor_rank.py'))
sys.argv = [sys.argv[0], sys.argv[1], '/dev/null'] + sys.argv[2:]
fr = importlib.util.module_from_spec(spec); spec.loader.exec_module(fr)
H, STEP, FIRST, MINTR = fr.H, 120, 125, 375
ROLL = int(os.environ.get('ROLL', 0))  # 只用最近幾天訓練；0 代表用全部。每晚排程約有 700 天行情，可訓練的約 560 天
dates, ids, C, V, R = fr.load(); T = len(dates)
F, ok, ex = fr.features(dates, ids, C, V, R)
names = list(F); X = {k: fr.xs_rank(np.where(ok, v, np.nan)).astype(np.float32) for k, v in F.items()}; Y = fr.xs_rank(ex)
P = dict(objective='regression', learning_rate=0.03, num_leaves=15, min_data_in_leaf=200, feature_fraction=0.8, bagging_fraction=0.8, bagging_freq=1, lambda_l2=10, verbose=-1, seed=19, num_threads=2)
def rows(ts, cols):
    A, B, M = [], [], []
    for t in ts:
        m = ok[t] & ~np.isnan(X['r120'][t]) & ~np.isnan(Y[t])
        if m.sum() < fr.MIN_STOCKS: continue
        A.append(np.column_stack([X[k][t, m] for k in cols])); B.append(Y[t, m]); M.append((t, m))
    return A, B, M
sets = {'價量 14 項': [k for k in names if not k.startswith('rev')]}
if len(names) > 14: sets['價量加營收'] = names
for label, cols in sets.items():
    res = []
    for s in range(FIRST + MINTR, T - H, STEP):
        A, B, _ = rows(range(max(FIRST, s - H - ROLL) if ROLL else FIRST, s - H, 5), cols)
        model = lgb.train(P, lgb.Dataset(np.vstack(A), np.concatenate(B)), num_boost_round=300)
        for t in range(s, min(s + STEP, T - H)):
            A1, _, M = rows([t], cols)
            if not A1: continue
            p = model.predict(A1[0]); y = ex[t][M[0][1]]; o = np.argsort(p); n = max(1, len(p) // 10)
            res.append((t, pd.Series(p).rank().corr(pd.Series(y).rank()), np.expm1(y[o[-n:]]).mean() - np.expm1(y[o[:n]]).mean(), np.expm1(y[o[-n:]]).mean()))
    r = np.array(res); ic = r[:, 1]; n = len(ic) / H; t = ic.mean() / (ic.std(ddof=1) / math.sqrt(n))
    # 不重疊的每 20 天一組，看多空價差的 t
    g = np.array([r[k::H, 2].mean() / (r[k::H, 2].std(ddof=1) / math.sqrt(len(r[k::H]))) for k in range(H)]).mean()
    g1 = np.array([r[k::H, 3].mean() / (r[k::H, 3].std(ddof=1) / math.sqrt(len(r[k::H]))) for k in range(H)]).mean()
    parts = [float(c[:, 1].mean()) for c in np.array_split(r, 3)]
    good = ic.mean() > .02 and t > 2 and sum(x > 0 for x in parts) >= 2 and r[:, 2].mean() > .006
    print(f'\n{label}：{dates[int(r[0, 0])]} 到 {dates[int(r[-1, 0])]}，{len(ic)} 天（約 {n:.0f} 個獨立樣本）')
    print(f'  IC {ic.mean():.4f}，t {t:.2f}，正的日子 {np.mean(ic > 0):.0%}；前 10% 減後 10% {r[:, 2].mean():+.2%}（t {g:.2f}），只看前 10% {r[:, 3].mean():+.2%}（t {g1:.2f}）；三段 IC {[round(x, 3) for x in parts]} → {"過關" if good else "沒過關"}')
    for y in sorted({dates[int(x)][:4] for x in r[:, 0]}):
        m = np.array([dates[int(x)][:4] == y for x in r[:, 0]]); print(f'    {y}：IC {ic[m].mean():+.3f}，前減後 {r[m, 2].mean():+.2%}，只看前 10% {r[m, 3].mean():+.2%}')
