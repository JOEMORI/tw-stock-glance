#!/usr/bin/env python3
# 整理全市場上市櫃公司的分類資料，產生 data/companies.json（插件內建，不必每次開啟才抓）。
#   公司清單：證交所 openapi t187ap03_L（上市）、櫃買中心 mopsfin_t187ap03_O（上櫃）
#   產業鏈位置：櫃買中心產業價值鏈資訊平台，一個產業鏈一頁、按位置列出公司（約 50 頁）
#   主要經營業務：公開資訊觀測站基本資料 t05st03，一家一次（約 1,800 次，間隔 1.5 秒）
# 用法：python3 scripts/build_companies.py <工作資料夾> <輸出 json>
# 抓過的存在工作資料夾，中斷後重跑會接著抓。每季重跑一次即可（新上市公司、公司轉型）。
import json, os, re, subprocess, sys, time, html

WORK, OUT = sys.argv[1], sys.argv[2]
os.makedirs(WORK, exist_ok=True)
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36'

def curl(url, data=None, timeout=40):
    cmd = ['curl', '-s', '-m', str(timeout), '-A', UA]
    if data: cmd += ['-X', 'POST', '--data-raw', data]
    cmd.append(url)
    r = subprocess.run(cmd, capture_output=True)
    return r.stdout.decode('utf-8', 'replace')

def cached(name, fn):
    p = os.path.join(WORK, name)
    if os.path.exists(p) and os.path.getsize(p) > 200:
        return open(p, encoding='utf-8').read()
    t = fn()
    open(p, 'w', encoding='utf-8').write(t)
    return t

INDUSTRY = {'01': '水泥工業', '02': '食品工業', '03': '塑膠工業', '04': '紡織纖維', '05': '電機機械', '06': '電器電纜', '08': '玻璃陶瓷',
  '09': '造紙工業', '10': '鋼鐵工業', '11': '橡膠工業', '12': '汽車工業', '14': '建材營造業', '15': '航運業', '16': '觀光餐旅',
  '17': '金融保險業', '18': '貿易百貨業', '19': '綜合', '20': '其他', '21': '化學工業', '22': '生技醫療業', '23': '油電燃氣業',
  '24': '半導體業', '25': '電腦及週邊設備業', '26': '光電業', '27': '通信網路業', '28': '電子零組件業', '29': '電子通路業',
  '30': '資訊服務業', '31': '其他電子業', '32': '文化創意業', '33': '農業科技業', '34': '電子商務', '35': '綠能環保',
  '36': '數位雲端', '37': '運動休閒', '38': '居家生活', '80': '管理股票', '91': '存託憑證'}

# 1. 公司清單
L = json.loads(cached('L.json', lambda: curl('https://openapi.twse.com.tw/v1/opendata/t187ap03_L')))
O = json.loads(cached('O.json', lambda: curl('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O')))
co = {}
for r in L:
    co[r['公司代號'].strip()] = {'n': r['公司簡稱'].strip(), 'i': INDUSTRY.get(str(r['產業別']).zfill(2), ''), 'm': 'twse'}
for r in O:
    i = (r.get('SecuritiesCompanyCode') or r.get('公司代號') or '').strip()
    if i: co[i] = {'n': (r.get('CompanyAbbreviation') or r.get('公司簡稱') or '').strip(), 'i': INDUSTRY.get(str(r.get('SecuritiesIndustryCode') or r.get('產業別') or '').zfill(2), ''), 'm': 'tpex'}
print('公司', len(co), flush=True)

# 2. 產業價值鏈：每個鏈一頁，companyList_XXXX 的 title 是位置名稱
first = cached('ic_D000.html', lambda: curl('https://ic.tpex.org.tw/introduce.php?ic=D000'))
chains = re.findall(r"<option value='([A-Z0-9]{4})'[^>]*>([^<]+)</option>", first)
seen = {}
for code, cname in chains:
    s = cached(f'ic_{code}.html', lambda: (time.sleep(1), curl(f'https://ic.tpex.org.tw/introduce.php?ic={code}'))[1])
    for m in re.finditer(r'<div id="companyList_([A-Z0-9]+)" title="([^"]*)"[^>]*>(.*?)(?=<div id="companyList_|<span class="company-number">|$)', s, re.S):
        seg = html.unescape(m.group(2)).replace('<br/>', '').strip()
        for sid in set(re.findall(r'stk_code=([0-9A-Z]+)', m.group(3))):
            arr = seen.setdefault(sid, [])
            key = f'{cname}>{seg}'
            if key not in arr: arr.append(key)
print('產業鏈', len(chains), '有位置的公司', len(seen), flush=True)

# 3. 主要經營業務（一家一次）。兩條線同時抓：公開資訊觀測站從代號小的往大，Yahoo 股市從大的往小，各自控制間隔。
#    請求太密時觀測站會回一個沒有資料的頁面（不一定寫「查詢過於頻繁」），沒拿到就放慢重試，不記錄空白。
import threading, collections
bizf = os.path.join(WORK, 'biz.json')
biz = json.load(open(bizf, encoding='utf-8')) if os.path.exists(bizf) else {}
biz = {k: v for k, v in biz.items() if v}
todo = collections.deque(i for i in sorted(co) if i not in biz)
print('主要業務待抓', len(todo), flush=True)
lock = threading.Lock()
def strip(s):
    t = html.unescape(re.sub(r'<[^>]+>', '|', s))
    t = re.sub(r'\s+', ' ', t)
    return re.sub(r'(\s*\|\s*)+', '|', t)
def from_mops(i):
    t = strip(curl('https://mopsov.twse.com.tw/mops/web/ajax_t05st03', f'encodeURIComponent=1&step=1&firstin=1&off=1&keyword4=&code1=&TYPEK2=&checkbtn=&queryName=co_id&inpuType=co_id&TYPEK=all&co_id={i}'))
    a = t.find('|主要經營業務|'); b = t.find('|公司成立日期|', a)
    return '、'.join(x.strip() for x in t[a + 8:b].split('|') if x.strip()) if a >= 0 and b > a else None
def from_yahoo(i):
    sym = f"{i}.{'TWO' if co[i]['m'] == 'tpex' else 'TW'}"
    s = curl(f'https://tw.stock.yahoo.com/quote/{sym}/profile')
    m = re.search(r'"business":"((?:[^"\\]|\\.)*)"', s)
    if not m: return None
    txt = json.loads('"' + m.group(1) + '"')
    return '、'.join(x.strip() for x in re.split(r'[\r\n]+', txt) if x.strip())
def worker(fn, pop, gap, name):
    miss = 0
    while True:
        with lock:
            if not todo: return
            i = pop()
        got = None
        for k in range(3):
            got = fn(i)
            if got is not None: break
            time.sleep(10 * (k + 1))
        with lock:
            if got: biz[i] = got
            elif name == 'mops': todo.append(i)  # 觀測站沒拿到，留給 Yahoo 那條線試
            n = len(biz)
            if n % 25 == 0:
                json.dump(biz, open(bizf, 'w', encoding='utf-8'), ensure_ascii=False)
                print('主要業務', n, '/', len(co), flush=True)
        if not got:
            miss += 1
            if miss > 40: print(name, '連續拿不到，停止這條線', flush=True); return
        else: miss = 0
        time.sleep(gap)
# 觀測站對連續查詢比較敏感，放慢到 4 秒；Yahoo 兩條線各 1.5 秒
ts = [threading.Thread(target=worker, args=(from_mops, todo.popleft, 4.0, 'mops'))] + [threading.Thread(target=worker, args=(from_yahoo, todo.pop, 1.5, 'yahoo')) for _ in range(2)]
for t in ts: t.start()
for t in ts: t.join()
json.dump(biz, open(bizf, 'w', encoding='utf-8'), ensure_ascii=False)
print('主要業務完成', len(biz), '/', len(co), '沒抓到', len([i for i in co if i not in biz]), flush=True)

# 4. 輸出：{ id: [簡稱, 官方產業別, 主要業務（前 80 字）, "產業鏈>位置|…"] }
out = {}
for i, c in sorted(co.items()):
    out[i] = [c['n'], c['i'], (biz.get(i) or '')[:80], '|'.join(seen.get(i, []))]
json.dump({'generated': time.strftime('%Y-%m-%d'), 'n': len(out), 'list': out}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('完成', len(out), OUT, os.path.getsize(OUT), 'bytes', flush=True)
