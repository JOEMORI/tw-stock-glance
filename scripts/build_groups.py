#!/usr/bin/env python3
"""集團股名單：python3 scripts/build_groups.py [原始檔資料夾]　→ data/groups.json（每季更新一次）

資料：證交所、櫃買中心開放資料的「持股逾 10% 大股東」「董監事持股餘額」「公司基本資料」。
規則：某家公司（或它的投資公司）持股 20% 以上，或列為 10% 以上大股東且有董事席次，就算同一集團；
      有好幾家符合時只認持股最多的那一家。持股不到 20%、對方自己底下又有三檔以上的，視為策略投資，不合併。
      靠未上市公司控股的家族集團，用 SETS 的共同法人股東串起來。
"""
import collections, datetime, json, os, re, subprocess, sys, tempfile, unicodedata

TW, TP = 'https://openapi.twse.com.tw/v1/opendata/', 'https://www.tpex.org.tw/openapi/v1/'
SRC = {'infoL': TW + 't187ap03_L', 'infoO': TP + 'mopsfin_t187ap03_O', 'bigL': TW + 't187ap02_L', 'bigO': TP + 'mopsfin_t187ap02_O', 'dirL': TW + 't187ap11_L', 'dirO': TP + 'mopsfin_t187ap11_O'}

# 集團旗下的未上市投資公司 → 上市母公司
VEH = {
    '神達電腦': '3706', '日月光半導體製造': '3711', '明基電通': '2352', '台聚投資': '1304', '聯聚國際投資': '1304', '中盈投資開發': '2002', '遠鼎投資': '1402',
    '國喬投資開發': '1312', '大亞創業投資': '1609', '宏碁智聯網投資控股': '2353', '家登創業投資': '3680', '永豐餘典範投資': '1907', '永豐餘建設開發': '1907', '神基投資控股': '3005',
    '統一國際開發': '1216', '緯創數技投資控股': '3231', '緯創生技投資控股': '3231', '鴻揚創業投資': '2317', '寶鑫國際投資': '2317', '鴻元國際投資': '2317', 'FOXCONN': '2317',
    '樺成國際投資': '6414', '和展投資': '2207', '大富媒體科技': '3045',
}
# 沒有單一上市母公司、或關係在境外控股公司的集團。holders：有這些法人股東或法人董事的公司就算；members：另外查證後加入，附理由
SETS = {
    '1229': {'holders': ['神通電腦', '義源投資']},
    '2603': {'holders': ['長榮國際']},
    '1402': {'holders': ['裕鼎實業', '大聚化學纖維']},
    '2201': {'holders': ['台元紡織']},
    '5522': {'holders': ['遠東建設事業', '遠雄國際投資']},
    '1409': {'holders': ['台灣新光實業', '新光醫療財團法人', '濟真', '紘恩']},
    '1444': {'holders': ['順煜投資']},
    '2882': {'members': {'2501': '共同大股東 萬寶開發'}},
    '2881': {'members': {'3045': '同屬富邦集團'}},
    '1301': {'members': {'1303': '台塑四寶交叉持股', '1326': '台塑四寶交叉持股'}},
    '2324': {'members': {'2312': '同屬金仁寶集團'}},
    '2317': {'members': {'2354': '鴻海關聯企業', '3413': '法人董事 鴻揚創投', '5243': '鴻海關聯企業', '6456': '鴻海關聯企業'}},
    # 鴻準、乙盛、GIS 由境外公司持股，名單看不出來；依口袋證券 2026/12/18 整理的鴻海第三季財報
    # 工商時報 2025/3/21 列出的台鋼集團公司，且目前仍有台鋼體系的法人股東或董事
    '5009': {'holders': ['台灣鋼鐵', '台鋼科技控股', '台鋼民生控股', '台鋼鋼鐵控股', '易昇鋼鐵', '慶欣欣鋼鐵', '榮剛投資']},
}
NAMES = {'1229': '聯華神通', '2603': '長榮', '1402': '遠東', '2201': '裕隆', '5522': '遠雄', '1409': '新光', '1444': '力麗', '2882': '國泰（霖園）', '2881': '富邦', '1301': '台塑', '2324': '金仁寶', '5009': '台鋼',
         '2352': '明基佳世達', '1605': '華新麗華', '3711': '日月光', '2207': '和泰', '2915': '潤泰', '9945': '潤泰', '2412': '中華電信', '3231': '緯創', '1304': '台聚', '2327': '國巨'}
KEEP = {('2317', '6414'), ('1605', '2492'), ('6462', '8054'), ('1402', '1102')}  # 持股不到 20% 但確實同集團
CUT = {('2357', '2395'), ('5269', '3036'), ('5009', '5478')}  # 換股結盟或財務投資，不算同集團：華碩與研華、祥碩與文曄、榮剛與智冠
HEAD = {'1402', '1229', '2915'}  # 互相持股時誰當代表
PASSIVE = re.compile('銀行|信託|投信|管理委員會|私募|有限合夥|保險|人壽|證券|輔導委員會|基金管理')

nk = lambda s: unicodedata.normalize('NFKC', s or '').replace('臺', '台')


def norm(s):
    s = re.sub(r'[\s　,.]', '', nk(s))
    s = re.sub(r'\([^)]*(\)|$)', '', s).upper()
    s = re.sub(r'(股份有限公司|有限公司|公司|LIMITED|LTD|CO)$', '', s)
    return 'FOXCONN' if s.startswith('FOXCONN') else s


def load(folder):
    out = {}
    for k, u in SRC.items():
        f = os.path.join(folder, k + '.json')
        for _ in range(4):
            if not os.path.exists(f):
                subprocess.run(['curl', '-s', '--compressed', '-m', '180', '-o', f, u])
            try:
                out[k] = json.load(open(f, encoding='utf-8'))
                break
            except Exception:  # 櫃買中心常只傳一半，重抓
                if os.path.exists(f):
                    os.remove(f)
        else:
            sys.exit(f'{u} 抓不完整')
    return out


def build(d):
    info, code, shares = {}, {}, {}
    for r in d['infoL']:
        c = r['公司代號']; info[c] = r['公司簡稱'].strip(); code[norm(r['公司名稱'])] = c; shares[c] = int(r['已發行普通股數或TDR原股發行股數'] or 0)
    for r in d['infoO']:
        c = r['SecuritiesCompanyCode']; info[c] = r['CompanyAbbreviation'].strip(); code[norm(r['CompanyName'])] = c; shares[c] = int(r['IssueShares'] or 0)
    H = collections.defaultdict(dict)  # 公司 → 法人股東 → {股數, 大股東, 董事, 名稱}

    def put(c, name, sh, key):
        n = norm(name)
        is_corp = n in code or n in VEH or re.search('公司|基金會|財團法人|LTD|LIMITED|HOLD|INC|CORP|控股|投資', nk(name).upper())
        if not is_corp or c not in info or code.get(n) == c:
            return
        x = H[c].setdefault(n, {'sh': 0, 'big': False, 'dir': False})
        x['sh'] = max(x['sh'], sh); x[key] = True

    for f in ('dirL', 'dirO'):
        for r in d[f]:
            t = r['職稱']; sh = int(re.sub(r'\D', '', r.get('目前持股') or '0') or 0)
            if '本人' not in t or '獨立' in t:
                continue
            if '大股東' in t: put(r['公司代號'], r['姓名'], sh, 'big')
            elif '董事' in t: put(r['公司代號'], r['姓名'], sh, 'dir')
    for f, k in (('bigL', '公司代號'), ('bigO', 'SecuritiesCompanyCode')):
        for r in d[f]: put(r[k], r['大股東名稱'], 0, 'big')

    # 1. 每家公司認一個母公司
    par = {}
    pct = lambda c, x: x['sh'] / shares[c] * 100 if shares.get(c) else 0
    for c in info:
        by = {}  # 同一母公司可能用好幾家投資公司持股，合併計算
        for n, x in H[c].items():
            p = code.get(n) or VEH.get(n)
            if not p and (PASSIVE.search(n) or not x['big']): continue
            if p == c or (p, c) in CUT: continue
            v = pct(c, x)
            y = by.setdefault(p or '#' + n, {'p': p or '#' + n, 'via': None, 'pct': 0, 'big': False, 'dir': False, 'top': -1})
            y['pct'] += v; y['big'] |= x['big']; y['dir'] |= x['dir']
            if v > y['top']: y['top'] = v; y['via'] = None if code.get(n) else n
        ok = [y for y in by.values() if y['pct'] >= 20 or (y['big'] and y['dir'])]
        if ok: par[c] = max(ok, key=lambda y: y['pct'])
    n_un = collections.Counter(v['p'] for v in par.values())
    par = {c: v for c, v in par.items() if v['p'][0] != '#' or n_un[v['p']] >= 2}
    # 2. 共同法人股東的家族集團
    fam = {}
    for head, s in SETS.items():
        for c, why in s.get('members', {}).items():
            if c in info: fam[c] = (head, why)
        for c in info:
            if c == head or c in fam: continue
            hit = [n for n in s.get('holders', []) if n in H[c]]
            if hit:
                x = H[c][hit[0]]; v = pct(c, x)
                fam[c] = (head, f'{hit[0]} 持股 {v:.0f}%' if v >= 5 else f'法人董事 {hit[0]}')
    for c, (head, why) in fam.items():
        p = par.get(c)
        kin = p and (p['p'] == head or fam.get(p['p'], ('',))[0] == head)
        if p and p['p'][0] != '#' and (p['pct'] >= 20 or kin) and c not in SETS[head].get('members', {}): continue  # 有上市母公司的照母公司
        par[c] = {'p': head, 'via': None, 'pct': 0, 'dir': True, 'why': why}
    for h in set(SETS) & set(par): del par[h]
    # 3. 策略投資不合併：持股不到 20%、自己底下又有三檔以上
    kids = collections.defaultdict(set)
    for c, v in par.items(): kids[v['p']].add(c)

    def below(c, seen):
        for k in kids[c]:
            if k not in seen: seen.add(k); below(k, seen)
        return seen
    for c in list(par):
        v = par[c]
        if 'why' in v or v['pct'] >= 20 or (v['p'], c) in KEEP: continue
        if len(below(c, set()) - {c}) >= 3: del par[c]
    # 4. 找代表公司
    def root(c):
        path = [c]
        while c in par:
            c = par[c]['p']
            if c in path:
                loop = path[path.index(c):]
                return next((x for x in loop if x in HEAD), max(loop, key=lambda x: shares.get(x, 0)))
            path.append(c)
        return c
    G = collections.defaultdict(list)
    for c in info: G[root(c)].append(c)
    out = []
    for h, ms in G.items():
        if len(ms) < 2: continue
        rows = []
        for c in ms:
            if c == h:
                core = c in par or (h in SETS and h != '2317')  # 互相持股或家族集團，沒有單一母公司
                rows.append({'id': c, 'why': '集團核心公司'} if core else {'id': c}); continue
            v = par[c]
            r = {'id': c}
            if 'why' in v: r['why'] = v['why']
            else:
                if v['p'][0] != '#': r['p'] = v['p']
                if v['via']: r['via'] = v['via']
                r['pct'] = round(v['pct'], 1)
            rows.append(r)
        short = re.sub(r'\*|-KY.*|-創.*|投控$', '', info.get(h, h.lstrip('#')))
        name = NAMES.get(h) or short
        out.append({'id': h.lstrip('#'), 'name': name + ('（共同大股東）' if h[0] == '#' else '集團'), 'members': sorted(rows, key=lambda r: (r['id'] != h, -r.get('pct', 0)))})
    out.sort(key=lambda g: (-len(g['members']), g['id']))
    roc = d['bigL'][0]['出表日期']
    return {'generated': datetime.date.today().isoformat(), 'asOf': f'{int(roc[:3]) + 1911}-{roc[3:5]}-{roc[5:7]}', 'list': out}, info


if __name__ == '__main__':
    folder = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
    res, info = build(load(folder))
    p = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'groups.json')
    json.dump(res, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f"{len(res['list'])} 個集團、{sum(len(g['members']) for g in res['list'])} 檔，三檔以上 {sum(len(g['members']) >= 3 for g in res['list'])} 個 → {p}")
