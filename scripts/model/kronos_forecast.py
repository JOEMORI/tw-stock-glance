"""Kronos K 線模型每日預測（在 GitHub Actions 上執行，結果放到 GitHub Pages 給插件讀）。

用法：python scripts/model/kronos_forecast.py <universe.json> <輸出 forecast.json> <快取資料夾> [Kronos 原始碼路徑]

- 股票範圍：universe.json 的 ids（成交值前段與題材成分股，全是公開資料，不含任何人的自選股或持股）。
- 資料：Yahoo 財經日 K（不需要帳號），快取後每天只補新的幾天。
- 模型：NeoQuasar/Kronos-small（MIT），每檔取最近 256 天，預測 5 個交易日。
  Kronos 內建的 sample_count 會把多條路徑平均成一條，看不出機率；這裡把同一檔複製 PATHS 份一起丟進去，
  每份各自抽樣，得到 PATHS 條獨立路徑，再算分位數與上漲機率。
- 輸出比例（預測價 ÷ 今日收盤），插件再乘回價格。
"""
import json, os, sys, time, math, urllib.request, urllib.parse, urllib.error
from datetime import date, timedelta

import numpy as np
import pandas as pd

UNIVERSE, OUT, CACHE = sys.argv[1], sys.argv[2], sys.argv[3]
KRONOS_SRC = sys.argv[4] if len(sys.argv) > 4 else 'Kronos'
sys.path.insert(0, KRONOS_SRC)

CONTEXT = int(os.environ.get('KRONOS_CONTEXT', '256'))
HORIZON = 5
PATHS = int(os.environ.get('KRONOS_PATHS', '16'))
BATCH = int(os.environ.get('KRONOS_BATCH', '8'))        # 一次幾檔
MIN_DAYS = 200
TOKEN = os.environ.get('FINMIND_TOKEN', '')
TIME_BUDGET = float(os.environ.get('KRONOS_BUDGET_MIN', '25')) * 60

os.makedirs(CACHE, exist_ok=True)


def yahoo(stock_id, start):
    """Yahoo 財經日 K（不需要帳號、沒有查詢上限）。先試上市 .TW，再試上櫃 .TWO。回傳 FinMind 相同欄位的 list。"""
    for suffix in ('TW', 'TWO'):
        url = f'https://query1.finance.yahoo.com/v8/finance/chart/{stock_id}.{suffix}?range=2y&interval=1d'
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
                with urllib.request.urlopen(req, timeout=60) as r:
                    body = json.load(r)
                res = (body.get('chart') or {}).get('result')
                if not res:
                    break
                res = res[0]
                off = res['meta'].get('gmtoffset', 0)
                q = res['indicators']['quote'][0]
                # 用 Yahoo adjclose / close 的比例回溯調整 OHLC，將現金股利造成的價格缺口一併還原。
                # 若資料源沒有 adjclose，退回原始 OHLC；不改動成交量。
                adj_rows = (res.get('indicators', {}).get('adjclose') or [{}])[0].get('adjclose') or []
                out = []
                for i, t in enumerate(res.get('timestamp') or []):
                    c = q['close'][i]
                    if not c:
                        continue
                    adj = adj_rows[i] if i < len(adj_rows) else None
                    factor = (adj / c) if adj and c and adj > 0 else 1.0
                    op = q['open'][i] or c
                    hi = q['high'][i] or c
                    lo = q['low'][i] or c
                    c_adj = c * factor
                    d = time.strftime('%Y-%m-%d', time.gmtime(t + off))
                    if d < start:
                        continue
                    v = q['volume'][i] or 0
                    out.append({'date': d, 'open': op * factor, 'max': hi * factor, 'min': lo * factor, 'close': c_adj,
                                'Trading_Volume': v, 'Trading_money': v * c_adj})
                if out:
                    return out
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:   # 不是這個市場的代號，換下一個
                    break
                print(f'  {stock_id}.{suffix} 第 {attempt + 1} 次失敗：{e}')
                time.sleep(3 * (attempt + 1))
            except Exception as e:
                print(f'  {stock_id}.{suffix} 第 {attempt + 1} 次失敗：{e}')
                time.sleep(3 * (attempt + 1))
    return None


def load_prices(stock_id, latest, online=True):
    """快取 + 增量更新到最新交易日 latest。回傳依日期排序的 DataFrame（open/high/low/close/volume/amount）。"""
    path = os.path.join(CACHE, f'{stock_id}.adj.json')
    rows = []
    if os.path.exists(path):
        with open(path) as f:
            rows = json.load(f)
    start = (date.fromisoformat(rows[-1][0]) + timedelta(days=1)).isoformat() if rows else (date.today() - timedelta(days=760)).isoformat()
    if online and (not rows or rows[-1][0] < latest):
        new = yahoo(stock_id, start)
        if new:
            have = {r[0] for r in rows}
            for d in new:
                if d['date'] in have or not d.get('close'):
                    continue
                rows.append([d['date'], d['open'], d['max'], d['min'], d['close'], d['Trading_Volume'], d['Trading_money']])
            rows.sort(key=lambda r: r[0])
            rows = rows[-800:]
            with open(path, 'w') as f:
                json.dump(rows, f)
    if not rows:
        return None
    df = pd.DataFrame(rows, columns=['date', 'open', 'high', 'low', 'close', 'volume', 'amount'])
    df = df[(df.close > 0) & (df.volume > 0)]
    df['date'] = pd.to_datetime(df['date'])
    return df.reset_index(drop=True)


def future_days(last, n):
    out, d = [], last
    while len(out) < n:
        d = d + pd.Timedelta(days=1)
        if d.weekday() < 5:
            out.append(d)
    return pd.Series(out)


def main():
    t0 = time.time()
    with open(UNIVERSE) as f:
        uni = json.load(f)
    ids = uni['ids']
    latest_day = uni.get('date') or date.today().isoformat()   # 全市場行情的最新交易日
    from model import Kronos, KronosTokenizer, KronosPredictor
    import torch
    torch.manual_seed(19)
    np.random.seed(19)
    tok = KronosTokenizer.from_pretrained('NeoQuasar/Kronos-Tokenizer-base')
    mdl = Kronos.from_pretrained('NeoQuasar/Kronos-small')
    pred = KronosPredictor(mdl, tok, device='cpu', max_context=512)

    data = {}
    online = True
    for i, sid in enumerate(ids):
        try:
            df = load_prices(sid, latest_day, online)
        except RuntimeError as e:
            print('停止下載，其餘只用快取：', e)
            online = False
            df = load_prices(sid, latest_day, False)
        if df is not None and len(df) >= MIN_DAYS:
            data[sid] = df.tail(CONTEXT).reset_index(drop=True)
        if online:
            time.sleep(0.3)
    print(f'資料：{len(data)}／{len(ids)} 檔，{time.time() - t0:.0f} 秒')

    # 只預測最後一天是最新交易日的股票（停牌、資料延遲的跳過）
    latest = max((df.date.iloc[-1] for df in data.values()), default=None)
    ready = [sid for sid, df in data.items() if df.date.iloc[-1] == latest]
    out = {}
    cols = ['open', 'high', 'low', 'close', 'volume', 'amount']
    for b in range(0, len(ready), BATCH):
        if time.time() - t0 > TIME_BUDGET:
            print('超過時間預算，剩下的明天再算')
            break
        chunk = ready[b:b + BATCH]
        dfs, xs, ys = [], [], []
        for sid in chunk:
            df = data[sid]
            yt = future_days(df.date.iloc[-1], HORIZON)
            for _ in range(PATHS):
                dfs.append(df[cols])
                xs.append(df['date'])
                ys.append(yt)
        res = pred.predict_batch(dfs, xs, ys, pred_len=HORIZON, T=1.0, top_p=0.9, sample_count=1, verbose=False)
        for k, sid in enumerate(chunk):
            c0 = float(data[sid].close.iloc[-1])
            paths = np.array([r['close'].values for r in res[k * PATHS:(k + 1) * PATHS]]) / c0   # PATHS × HORIZON
            # 台股單日漲跌幅 ±10%：超出的路徑夾回合理範圍
            lo = np.cumprod(np.full(HORIZON, 0.9)); hi = np.cumprod(np.full(HORIZON, 1.1))
            paths = np.clip(paths, lo, hi)
            end = paths[:, -1]
            q = np.quantile(end, [0.1, 0.25, 0.5, 0.75, 0.9])
            out[sid] = {
                'q': [round(float(x), 4) for x in q],
                'pUp': round(float(((end > 1).sum() + 0.5) / (len(end) + 1)), 3),
                'med': [round(float(x), 4) for x in np.median(paths, axis=0)],
            }
        print(f'  {min(b + BATCH, len(ready))}/{len(ready)} 檔，{time.time() - t0:.0f} 秒')

    doc = {
        'model': 'Kronos-small', 'horizon': HORIZON, 'paths': PATHS, 'context': CONTEXT,
        'date': latest.strftime('%Y-%m-%d') if latest is not None else None,
        'builtAt': pd.Timestamp.now(tz='UTC').isoformat(), 'stocks': out,
        'note': '比例 = 預測收盤 ÷ 今日還原收盤。歷史 OHLC 使用 Yahoo adjclose 比例調整；q 為第 5 個交易日的 10/25/50/75/90 百分位，med 為每天的中位數路徑。',
    }
    with open(OUT, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    print(f'完成：{len(out)} 檔，{time.time() - t0:.0f} 秒')


if __name__ == '__main__':
    main()
