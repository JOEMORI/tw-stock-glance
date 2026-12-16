#!/usr/bin/env python3
"""產業鏈資料：櫃買中心「產業價值鏈資訊平台」每個產業的上中下游、環節、細項與公司。
輸出 data/chains.json，每季手動更新一次：python3 scripts/build_chains.py [輸出檔]
格式：{ source, generated, list: [{ code, name, segs: [{ code, name, stage, ids, us（知名外國企業）, subs: [{ name, ids }] }] }] }
只收上市、上櫃的四碼股票；興櫃與外國企業沒有全市場行情，外國企業只留名稱。"""
import datetime, html, json, re, subprocess, sys, time
from html.parser import HTMLParser

BASE = 'https://ic.tpex.org.tw/'
OUT = sys.argv[1] if len(sys.argv) > 1 else 'data/chains.json'
CACHE = sys.argv[2] if len(sys.argv) > 2 else None  # 測試用：已存下的頁面資料夾


def get(path, key):
    if CACHE:
        try:
            return open(f'{CACHE}/{key}.html', encoding='utf-8').read()
        except FileNotFoundError:
            pass
    for i in range(3):
        r = subprocess.run(['curl', '-sf', '-m', '40', BASE + path], capture_output=True)
        s = r.stdout.decode('utf-8', 'replace')
        if len(s) > 5000:
            if CACHE:
                open(f'{CACHE}/{key}.html', 'w', encoding='utf-8').write(s)
            time.sleep(2)
            return s
        time.sleep(6 * (i + 1))
    raise SystemExit(f'抓不到 {path}')


def text(s):
    return re.sub(r'\s+', '', html.unescape(re.sub(r'<[^>]*>', '', s))).replace('\xa0', '')


def companies(s):
    """依「本國上市公司」「知名外國企業」標題分段"""
    ids, us = [], []
    parts = re.split(r'<b>([^<]*(?:公司|企業)[^<]*)</b>', s)
    for head, body in zip(parts[1::2], parts[2::2]):
        if '知名外國' in head:
            us += [html.unescape(x) for x in re.findall(r'title="([^"]+)"', body)]
        elif '興櫃' in head or '創櫃' in head:
            continue
        else:
            ids += re.findall(r'stk_code=(\d{4})"', body)
    return sorted(set(ids)), list(dict.fromkeys(us))


def parse(s):
    panel = s[s.find('id="main_ic_panel"'):]
    cut = panel.find('id="companyList_')
    panel = panel[:cut] if cut > 0 else panel
    stage = ''
    order = []
    for m in re.finditer(r'chain-title-panel"[^>]*>(.*?)</div>|id="ic_link_([0-9A-Z]+)"', panel, re.S):
        if m.group(2):
            order.append((m.group(2), stage))
        else:
            stage = text(m.group(1))
    # 同一個環節的公司清單：先一份總表（x-hidden），點開的版本再列細項
    blocks = re.split(r'(?=<div id="companyList_)', s)
    segs = {}
    for b in blocks[1:]:
        m = re.match(r'<div id="companyList_([0-9A-Z]+)" title="([^"]*)"', b)
        if not m:
            continue
        code, name = m.group(1), text(m.group(2))
        ids, us = companies(re.split(r'id="sc_(?:link|company)_', b)[0])
        seg = segs.setdefault(code, {'name': name, 'ids': set(), 'us': [], 'subs': {}})
        seg['ids'] |= set(ids)
        seg['us'] += [x for x in us if x not in seg['us']]
        names = {c: re.sub(r'\(\d+家\)$', '', text(n)).lstrip('►') for c, n in re.findall(r'id="sc_link_([0-9A-Z]+)"[^>]*>(.*?)</div>', b, re.S)}
        for t in re.split(r'(?=<table id="sc_company_)', b)[1:]:
            c = re.match(r'<table id="sc_company_([0-9A-Z]+)"', t).group(1)
            x, u = companies(t.split('</table>')[0])
            seg['ids'] |= set(x)
            seg['us'] += [k for k in u if k not in seg['us']]
            if c in names:
                seg['subs'].setdefault(names[c], set()).update(x)
    out = []
    seen = set()
    for code, stage in order:
        if code in seen or code not in segs:
            continue
        seen.add(code)
        g = segs[code]
        row = {'code': code, 'name': g['name'], 'stage': stage, 'ids': sorted(g['ids'])}
        if g['us']:
            row['us'] = g['us'][:12]
        subs = [{'name': n, 'ids': sorted(v)} for n, v in g['subs'].items() if v]
        if subs:
            row['subs'] = subs
        out.append(row)
    return out, [c for c in segs if c not in seen]


def main():
    home = get('', 'home')
    codes = list(dict.fromkeys(re.findall(r'introduce\.php\?ic=([0-9A-Z]+)', home)))
    first = get('introduce.php?ic=D000', 'D000')
    names = dict((c, text(n)) for c, n in re.findall(r"<option value='([0-9A-Z]+)'[^>]*>(.*?)</option>", first, re.S))
    result = []
    for c in codes:
        segs, rest = parse(get(f'introduce.php?ic={c}', c))
        n = len({i for g in segs for i in g['ids']})
        print(c, names.get(c, c), f'{len(segs)} 環節 {n} 家', '沒有放進圖的環節：' + ','.join(rest) if rest else '', [g['stage'] for g in segs][:3])
        if segs:
            result.append({'code': c, 'name': names.get(c, c), 'segs': segs})
    json.dump({'source': BASE, 'generated': datetime.date.today().isoformat(), 'list': result}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    ids = {i for r in result for g in r['segs'] for i in g['ids']}
    print(f'{len(result)} 個產業、{sum(len(r["segs"]) for r in result)} 個環節、{len(ids)} 家公司')


if __name__ == '__main__':
    main()
