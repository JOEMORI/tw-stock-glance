"""多因子排名（在 GitHub Actions 上執行）：參考 Qlib 與 Alphalens 的做法，
用全市場的價量特徵預測每檔股票「未來 20 個交易日相對全市場的強弱排名」，並用沒看過的期間驗證準不準。

用法：python scripts/model/factor_rank.py <history.json> <輸出 factor.json> [rev-yoy.json]

- 資料：scripts/history.mjs 回填的全市場日資料（收盤、張數、交易所校正除權息後的當日報酬）。
- 特徵（每天在全市場內轉成百分位）：5/20/60/120 日報酬、跳過最近一週的 20 日動能、20/60 日波動、
  波動比、量比、成交值、距 120 日高點、距月線、20 日最大單日漲幅、相對強度；
  營收（4.5 起）：最新月年增、近三個月最低的年增、年增比前三個月平均多幾點。次月 13 日起才算已知，避免偷看。
- 目標：未來 20 個交易日報酬減全市場平均後的百分位。
- 能不能用：看 walkforward.py 的七年驗證（LONG）。每晚另外用最後約 120 天（不參與訓練，中間空 20 天）檢查 IC，轉負就停用。
- 輸出：最新一天每檔股票 1 到 99 分（99 最看好）。行情未滿 1,800 天時只輸出累積進度。
"""
import json, math, os, sys
import numpy as np
import pandas as pd

HIST, OUT = sys.argv[1], sys.argv[2]
REV = sys.argv[3] if len(sys.argv) > 3 else None   # { '2026-11': { '2330': 年增% } }
H = 20            # 預測天數
VALID = 120       # 驗證期（交易日）
MIN_DAYS = 300
MIN_VALUE = 0.2e8  # 近 20 日平均成交值門檻（元）
MIN_PRICE = 10
MIN_STOCKS = int(__import__('os').environ.get('FACTOR_MIN_STOCKS', '50'))   # 每天至少幾檔才算

MARKET = __import__('os').environ.get('FACTOR_MARKET') == '1'


# 長期驗證（scripts/model/walkforward.py，2019-01 起的全市場資料，每 120 天重新訓練、只用當時已知的資料）。
# 只有「全部歷史＋營收」這個組合四個條件都過；只用近 560 天訓練時，前後 10% 的差只有 0.31%，沒過。
# 所以行情補到 NEED 天、營收表也在，才輸出分數；最近 120 天的 IC 轉負就先停用。
LONG = {'from': '2021-01-21', 'to': '2026-11-18', 'n': 71, 'ic': 0.0787, 't': 5.12, 'spread': 0.77, 'spreadT': 1.17, 'top': 0.86, 'topT': 2.21, 'cost': 0.6}
NEED = 1800


def passed(v):
    """和插件 lib/predict.js 的 factorTrusted 同一個規則：長期驗證過關，而且最近 120 天的 IC 是正的"""
    return LONG['ic'] > 0.02 and LONG['t'] > 2 and LONG['spread'] > LONG['cost'] and v['ic'] > 0


def load():
    with open(HIST) as f:
        raw = json.load(f)
    dates = raw['dates']
    ids = sorted({i for p in raw['prices'] for i in p if len(i) == 4 and i[0] != '0'})
    col = {i: k for k, i in enumerate(ids)}
    D, S = len(dates), len(ids)
    C = np.full((D, S), np.nan); V = np.full((D, S), np.nan); R = np.full((D, S), np.nan)
    for t, p in enumerate(raw['prices']):
        for i, x in p.items():
            k = col.get(i)
            if k is None:
                continue
            C[t, k], V[t, k] = x[0], x[1]
            R[t, k] = x[2] if abs(x[2]) < 0.11 else np.nan
    return dates, ids, C, V, R


def revenue(dates, ids):
    """每個交易日當時已公布的營收年增：[最新月, 近三月最低, 最新月減前三月平均]"""
    out = [np.full((len(dates), len(ids)), np.nan) for _ in range(3)]
    if not REV:
        return out
    with open(REV) as f:
        raw = json.load(f)
    M = {k: np.array([np.clip(raw[k][i], -100, 300) if i in raw[k] else np.nan for i in ids], float) for k in raw}
    back = lambda y, m, n: ((y * 12 + m - 1 - n) // 12, (y * 12 + m - 1 - n) % 12 + 1)
    for t, d in enumerate(dates):
        y, m, day = map(int, d.split('-'))
        ly, lm = back(y, m, 1 if day >= 13 else 2)
        q = [M.get('%d-%02d' % back(ly, lm, n)) for n in range(4)]
        if q[0] is None:
            continue
        out[0][t] = q[0]
        if q[1] is not None and q[2] is not None:
            out[1][t] = np.minimum(np.minimum(q[0], q[1]), q[2])
            if q[3] is not None:
                out[2][t] = q[0] - (q[1] + q[2] + q[3]) / 3
    return out


def xs_rank(a):
    """每天（每列）轉成 0~1 百分位，缺值維持缺值"""
    return pd.DataFrame(a).rank(axis=1, pct=True).values


def _features(dates, ids, C, V, R):
    D = len(dates)
    # 還原指數：用交易所校正後的當日報酬累乘，除權息不會變成假的大跌
    Rz = np.nan_to_num(R, nan=0.0)
    traded = ~np.isnan(C)
    L = np.cumsum(np.log1p(Rz), axis=0)          # 對數還原價
    L[~traded] = np.nan
    Lf = pd.DataFrame(L).ffill().values
    value = C * V * 1000

    def ret(k):
        out = np.full_like(Lf, np.nan)
        out[k:] = Lf[k:] - Lf[:-k]
        return out

    roll = lambda a, k, fn: getattr(pd.DataFrame(a).rolling(k, min_periods=int(k * 0.8)), fn)().values
    r5, r20, r60, r120 = ret(5), ret(20), ret(60), ret(120)
    mom = r20 - r5
    vol20 = roll(R, 20, 'std'); vol60 = roll(R, 60, 'std')
    vr = vol20 / vol60
    v5 = roll(V, 5, 'mean'); v60 = roll(V, 60, 'mean')
    volu = v5 / v60
    val20 = roll(value, 20, 'mean')
    hi120 = roll(Lf, 120, 'max')
    dhi = Lf - hi120
    ma20 = roll(np.exp(Lf), 20, 'mean')
    dma = np.exp(Lf) / ma20 - 1
    mx20 = roll(R, 20, 'max')
    rs = (2 / 3) * r60 + (1 / 3) * r20
    above = (dma > 0).astype(float); above[np.isnan(dma)] = np.nan
    # 站上月線比例與全市場 20 日報酬：同一天對每檔都一樣，排不出個股強弱，4.1 起預設不用。
    # FACTOR_MARKET=1 可以加回來做對照。
    breadth = np.nanmean(above, axis=1)
    mkt20 = np.nanmean(r20, axis=1)

    feats = {
        'r5': r5, 'r20': r20, 'r60': r60, 'r120': r120, 'mom': mom, 'vol20': vol20, 'vol60': vol60, 'vr': vr,
        'volu': volu, 'val20': np.log(val20), 'dhi': dhi, 'dma': dma, 'mx20': mx20, 'rs': rs,
    }
    if REV:
        feats.update(zip(('revYoy', 'revMin3', 'revAcc'), revenue(dates, ids)))
    ok = (val20 >= MIN_VALUE) & (C >= MIN_PRICE) & traded & ~np.isnan(r120)

    # 目標：未來 H 日報酬減全市場平均，再轉百分位
    fwd = np.full_like(Lf, np.nan)
    fwd[:-H] = Lf[H:] - Lf[:-H]
    fwd[~ok] = np.nan
    ex = fwd - np.nanmean(fwd, axis=1, keepdims=True)
    return feats, ok, ex, Lf, breadth, mkt20


def features(dates, ids, C, V, R):
    return _features(dates, ids, C, V, R)[:3]


def main():
    dates, ids, C, V, R = load()
    D = len(dates)
    need = MIN_DAYS if os.environ.get('FACTOR_SHORT') else NEED   # FACTOR_SHORT=1 只用來重現舊的短期驗證
    if D < need:
        with open(OUT, 'w') as f:
            json.dump({'status': 'collecting', 'days': D, 'need': need, 'date': dates[-1] if dates else None}, f)
        print(f'歷史資料 {D} 天，未滿 {need} 天，先累積')
        return

    feats, ok, ex, Lf, breadth, mkt20 = _features(dates, ids, C, V, R)
    names = list(feats) + (['breadth', 'mkt20'] if MARKET else [])
    X = {k: xs_rank(np.where(ok, v, np.nan)) for k, v in feats.items()}
    Y = xs_rank(ex)

    def rows(ts):
        out = []
        for t in ts:
            m = ok[t] & ~np.isnan(X['r120'][t])
            if m.sum() < MIN_STOCKS:
                continue
            f = np.column_stack([X[k][t, m] for k in feats] + ([np.full(m.sum(), breadth[t]), np.full(m.sum(), mkt20[t])] if MARKET else []))
            out.append((t, np.where(m)[0], f))
        return out

    first = 125
    last_label = D - 1 - H                       # 最後一個有答案的日子
    v_start = last_label - VALID + 1
    train_ts = [t for t in range(first, v_start - H, 5)]   # 每 5 天取一次，降低重複；中間空 H 天
    valid_ts = list(range(v_start, last_label + 1))
    if len(train_ts) < 40:
        with open(OUT, 'w') as f:
            json.dump({'status': 'collecting', 'days': D, 'need': first + H * 2 + VALID + 120, 'date': dates[-1]}, f)
        print('訓練期太短，先累積')
        return

    import lightgbm as lgb
    params = dict(objective='regression', learning_rate=0.03, num_leaves=15, min_data_in_leaf=200,
                  feature_fraction=0.8, bagging_fraction=0.8, bagging_freq=1, lambda_l2=10, verbose=-1, seed=19)

    def fit(ts):
        Xs, Ys = [], []
        for t, idx, f in rows(ts):
            y = Y[t, idx]
            keep = ~np.isnan(y)
            Xs.append(f[keep]); Ys.append(y[keep])
        return lgb.train(params, lgb.Dataset(np.vstack(Xs), np.concatenate(Ys)), num_boost_round=300)

    # 驗證：模型只看驗證期之前的資料
    model = fit(train_ts)
    validation_rows = []
    for t, idx, f in rows(valid_ts):
        y = ex[t, idx]
        keep = ~np.isnan(y)
        if keep.sum() < MIN_STOCKS:
            continue
        p = model.predict(f[keep])
        yy = y[keep]
        ic = pd.Series(p).rank().corr(pd.Series(yy).rank())
        n10 = max(1, len(p) // 10)
        o = np.argsort(p)
        spread = float(np.mean(yy[o[-n10:]]) - np.mean(yy[o[:n10]]))
        if np.isfinite(ic) and np.isfinite(spread):
            validation_rows.append((t, float(ic), spread))
    ics = np.array([x[1] for x in validation_rows]); spreads = np.array([x[2] for x in validation_rows])
    if not len(ics):
        raise RuntimeError('驗證期沒有足夠的有效截面資料，無法產生可靠的因子成績')
    # IC 每天重疊 H 天，有效樣本約 n/H
    n_eff = max(1, len(ics) / H)
    t_stat = float(ics.mean() / (ics.std(ddof=1) / math.sqrt(n_eff))) if len(ics) > 2 and ics.std() > 0 else 0.0
    # 將驗證期分成三段，確認優勢不是只出現在某一小段行情。
    periods = []
    for chunk in np.array_split(np.array(validation_rows, dtype=object), 3):
        if not len(chunk):
            continue
        ci = np.array([float(x[1]) for x in chunk])
        cs = np.array([float(x[2]) for x in chunk])
        periods.append({
            'from': dates[int(chunk[0][0])], 'to': dates[int(chunk[-1][0])], 'days': int(len(chunk)),
            'ic': round(float(ci.mean()), 4), 'icPos': round(float((ci > 0).mean()), 3),
            'spread': round(float(np.expm1(cs.mean())) * 100, 2),
        })
    valid = {
        'from': dates[validation_rows[0][0]], 'to': dates[validation_rows[-1][0]], 'days': int(len(ics)),
        'ic': round(float(ics.mean()), 4), 'icPos': round(float((ics > 0).mean()), 3), 't': round(t_stat, 2),
        'spread': round(float(np.expm1(spreads.mean())) * 100, 2),   # 前 10% 減後 10%，20 日超額報酬（%）
        'periods': periods,
    }
    # 正式模型：用到最後一個有答案的日子
    final = fit(list(range(first, last_label + 1, 5)))
    imp = dict(zip(names, final.feature_importance('gain')))
    tot = sum(imp.values()) or 1
    t = D - 1
    scores = {}
    for tt, idx, f in rows([t]):
        p = final.predict(f)
        pr = pd.Series(p).rank(pct=True).values
        for k, j in enumerate(idx):
            scores[ids[j]] = int(max(1, min(99, round(pr[k] * 100))))
    doc = {
        'status': 'ok', 'model': 'LightGBM 多因子', 'horizon': H, 'date': dates[-1], 'days': D,
        'train': {'from': dates[train_ts[0]], 'to': dates[train_ts[-1]]},
        'long': LONG, 'valid': valid,
        'importance': {k: round(v / tot, 3) for k, v in sorted(imp.items(), key=lambda x: -x[1])},
        'scores': scores,
        'note': '分數 1 到 99：模型預測未來 20 個交易日相對全市場的強弱排名，99 最看好。long 是七年的長期驗證，valid 是最近 120 天的檢查。',
    }
    if not passed(valid) or not REV:
        # 最近 120 天轉負就停用：只發布成績，不給分數；轉正會自動恢復
        doc['status'] = 'disabled'
        doc['scores'] = {}
    with open(OUT, 'w') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    print(f"多因子（{doc['status']}）：{len(scores)} 檔；驗證 IC {valid['ic']}（t={valid['t']}，正 {valid['icPos']:.0%}），前後 10% 差 {valid['spread']}%")


if __name__ == '__main__':
    main()
