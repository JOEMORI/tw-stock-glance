#!/usr/bin/env python3
"""發布前檢查：用瀏覽器實際打開每一頁，抓程式錯誤、水平溢出、貼邊、沒有樣式的按鈕。
開發用，不會放進插件流程：pip install playwright 後執行 python3 scripts/check_pages.py [本機資料 JSON] [截圖資料夾] [每晚整理的資料夾]
本機資料 JSON 是 chrome.storage.local 的內容（可省略，省略時檢查剛安裝、什麼資料都沒有的狀態）。網路一律擋掉；給了第三個參數，joemori.github.io 的資料就從那裡讀。"""
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STORE = open(sys.argv[1], encoding='utf-8').read() if len(sys.argv) > 1 and sys.argv[1] else '{}'
SHOTS = (sys.argv[2] or None) if len(sys.argv) > 2 else None
DATA = sys.argv[3] if len(sys.argv) > 3 else None


def net(r):
    u = r.request.url
    f = DATA and 'joemori.github.io/tw-stock-glance/data/' in u and os.path.join(DATA, os.path.basename(u.split('?')[0]))
    if '127.0.0.1' in u:
        r.continue_()
    elif f and os.path.exists(f):
        r.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=open(f, 'rb').read())
    else:
        r.abort()


PAGES = ['radar.html#diff', 'radar.html#pick=turn', 'etf.html#rev', 'etf.html#find=2330', 'dashboard.html', 'etf.html', 'etf.html#one=0050', 'etf.html#compare=0050,00919', 'etf.html#mix', 'etf.html#div', 'radar.html#macro', 'radar.html#cycle', 'radar.html#chain', 'radar.html#client=MU', 'radar.html#pick=multi', 'radar.html#pick=sub', 'plan.html#risk', 'plan.html#review', 'dashboard.html#2330/news', 'radar.html', 'radar.html#theme', 'radar.html#map', 'radar.html#map=%E6%95%A3%E7%86%B1:3017', 'radar.html#chain=D000', 'radar.html#map=D000:3105', 'radar.html#map=R300:8044', 'radar.html#map=:2404', 'radar.html#map=%E8%88%AA%E9%81%8B', 'radar.html#group=2330', 'dashboard.html#6805/rel', 'weekly.html', 'intraday.html', 'plan.html', 'plan.html#2330', 'dashboard.html#2330/bt', 'dashboard.html#2330/mon', 'dashboard.html#2330/pred', 'dashboard.html#2330/fund', 'dashboard.html#2330/rel', 'radar.html#pick', 'radar.html#news', 'radar.html#event', 'radar.html#pick=avoid', 'easy.html', 'popup.html', 'panel.html']
PANEL = {1280: 400, 1000: 320}  # 側邊欄本來就窄，用側邊欄的寬度檢查
SHIM = """(()=>{if(location.hostname!=='127.0.0.1')return;const x=new XMLHttpRequest();x.open('GET','/__store',false);x.send();const mk=(d)=>({async get(k){if(k==null)return{...d};const ks=typeof k==='string'?[k]:Array.isArray(k)?k:Object.keys(k);const o={};for(const x of ks)if(x in d)o[x]=structuredClone(d[x]);return o},async set(o){Object.assign(d,structuredClone(o))},async remove(k){for(const x of [].concat(k))delete d[x]},async getKeys(){return Object.keys(d)}});
window.chrome={storage:{local:mk(JSON.parse(x.responseText)),sync:mk(%s),onChanged:{addListener(){}}},runtime:{getURL:p=>'/'+p,sendMessage:async()=>{},onMessage:{addListener(){}},getManifest:()=>({version:'__VER__'})},notifications:{create(){}},alarms:{create(){}},action:{setBadgeText(){},setBadgeBackgroundColor(){}},tabs:{create(){}}}})()"""
SHIM = SHIM.replace('__VER__', json.load(open(os.path.join(ROOT, 'manifest.json'), encoding='utf-8'))['version'])
SYNC = json.dumps({'watchlist': ['2330', '2454'], 'holdings': [{'hid': 'a', 'id': '2330', 'shares': 1000, 'cost': 1000}, {'hid': 'b', 'id': '2454', 'shares': 1000, 'cost': 1000}, {'hid': 'c', 'id': '2603', 'shares': 5000, 'cost': 150}]})


class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

    def do_GET(self):
        if self.path != '/__store':
            return super().do_GET()
        b = STORE.encode()
        self.send_response(200); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{srv.server_port}/'
    bad = 0
    with sync_playwright() as p:
        b = p.chromium.launch()
        for width in (1280, 1000):
            for page in PAGES:
                w = PANEL[width] if page == 'panel.html' else width
                c = b.new_context(viewport={'width': w, 'height': 900})
                c.add_init_script(SHIM % SYNC)
                c.route('**/*', net)
                g = c.new_page()
                errs = []
                g.on('pageerror', lambda e: errs.append(str(e)[:200]))
                g.goto(base + page)
                g.wait_for_timeout(3500)
                over = g.evaluate('document.documentElement.scrollWidth - innerWidth')
                if over > 2:
                    errs.append(f'水平溢出 {over} 像素')
                if page != 'popup.html':
                    left = g.evaluate("Math.min(...[...document.querySelectorAll('h1,.card')].filter(e=>e.offsetParent).map(e=>e.getBoundingClientRect().left))")
                    if left < 8:
                        errs.append(f'內容貼齊左邊（{left}）')
                    plain = g.evaluate("[...document.querySelectorAll('button')].filter(e=>e.offsetParent&&getComputedStyle(e).borderStyle.includes('outset')).map(e=>e.textContent.trim().slice(0,12))")
                    if plain:
                        errs.append('沒有樣式的按鈕：' + '、'.join(plain[:5]))
                if SHOTS:
                    g.screenshot(path=os.path.join(SHOTS, f"{page.replace('.html', '').replace('#', '_')}_{w}.png"), full_page=True)
                print(('FAIL ' if errs else 'ok   ') + f'{w} {page}', '；'.join(errs))
                bad += bool(errs)
                c.close()
        b.close()
    print('全部正常' if not bad else f'{bad} 項要處理')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
