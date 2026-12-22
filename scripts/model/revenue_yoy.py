"""月營收年增表（多因子用）：起始檔加上證交所、櫃買中心每月公布的最新一個月。
python3 scripts/model/revenue_yoy.py <起始檔 rev-yoy.json.gz> <輸出 rev-yoy.json>
格式 { '2026-11': { '2330': 年增% } }，限制在 -100 到 300。起始檔由公開資訊觀測站的月營收統計表整理（2018-08 到 2026-11）。"""
import gzip, json, os, sys, time, urllib.request

SEED, OUT = sys.argv[1:3]
with gzip.open(SEED, 'rt') as f:
    y = json.load(f)
if os.path.exists(OUT):
    for k, m in json.load(open(OUT)).items():
        y.setdefault(k, {}).update(m)
for u in ('https://openapi.twse.com.tw/v1/opendata/t187ap05_L', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O'):
    rows = None
    for k in range(4):
        try:
            rows = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60)); break
        except Exception as e:
            print('抓不到', u, e); time.sleep(10 * (k + 1))
    if not rows: continue
    n = 0
    for r in rows:
        ym, i = str(r.get('資料年月', '')), str(r.get('公司代號', '')).strip()
        try:
            cur, last = float(r['營業收入-當月營收']), float(r['營業收入-去年當月營收'])
        except (KeyError, ValueError):
            continue
        if len(ym) < 5 or len(i) != 4 or last <= 0: continue
        y.setdefault(f'{int(ym[:-2]) + 1911}-{ym[-2:]}', {})[i] = round(max(-100, min(300, (cur / last - 1) * 100))); n += 1
    print(u.split('/')[-1], n)
os.makedirs(os.path.dirname(OUT) or '.', exist_ok=True)
json.dump(y, open(OUT, 'w'), separators=(',', ':'))
print('月份', min(y), max(y), len(y))
