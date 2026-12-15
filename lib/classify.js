import { fetchWithTimeout } from './net.js';
// 自選股的細分類：官方產業別太粗（安普新是「其他電子業」、海悅是「其他」），Yahoo 用的也是官方分類。
// 判斷順序：
//   1. 你自己改過的分類（chrome.storage.sync 的 clsOverride）
//   2. 常見大型股對照表（多角化或申報寫法會誤導的公司，例如鴻海申報寫連接器）
//   3. 依官方產業別決定用哪一組規則：
//      半導體：先看櫃買中心產業價值鏈的位置（記憶體、封測、晶圓製造…最準），再看公司申報的主要經營業務
//      金融、航運、通信網路、電機機械：用公司名稱與主要業務細分（金控／銀行／保險／證券、海運／航空…）
//      電子類與「其他」：先看主要經營業務（取最前面提到的），再看產業價值鏈
//      其餘傳產：官方分類已經夠具體，直接用
//   4. 都判斷不出來時用官方產業別
// 資料：公開資訊觀測站「基本資料」（主要經營業務）、櫃買中心「產業價值鏈資訊平台」（所屬產業鏈），一檔各一次，存 90 天。

const MOPS = 'https://mopsov.twse.com.tw/mops/web/ajax_t05st03';
const CHAIN = 'https://ic.tpex.org.tw/company_chain.php?stk_code=';
const KEEP = 90 * 864e5;

// 規則：[類別, 正規式]。同一組規則裡，主要業務取「最前面出現」的那個（公司通常先寫主業），產業鏈依規則順序
// 半導體：先找具體的類別（主要業務與產業鏈都看），找不到才用 IC 設計／晶圓代工這種大分類。
// 櫃買中心產業鏈頁的位置叫「IC/晶圓製造」，裡面有「IC」兩字，不能直接當成 IC 設計
const SEMI_SPECIFIC = [
  ['記憶體', /記憶體|DRAM|快閃記憶|NAND|Flash/i],
  ['封裝測試', /封裝測試|IC封裝|封裝|測試服務/],
  ['矽晶圓', /矽晶圓|晶棒|晶圓材料/],
  ['封裝材料', /導線架|封裝材料/],
  ['功率元件', /二極體|分離式|功率元件|功率半導體|MOSFET|整流/i],
  ['半導體材料', /光罩|特用化學|特殊氣體|化學品/],
  ['半導體設備', /設備/],
  ['IC通路', /IC通路/],
];
const SEMI_GENERIC = [
  ['IC設計', /IC設計|IP設計|積體電路設計|(?<!\/)IC(?!\/)|積體電路|ASIC|SoC/i],
  ['晶圓代工', /IC\/晶圓製造|晶圓製造|晶圓代工|代工/],
];
const SEMI = [...SEMI_SPECIFIC, ...SEMI_GENERIC];
const FIN = [['金控', /金融控股|金控/], ['保險', /人壽|產物|保險/], ['證券', /證券|期貨/], ['銀行', /銀行|存、放款|存放款/]];
const SHIP = [['造船', /造船|船艦建造|船舶及其零件製造|船舶製造/], ['航太國防', /航空器|飛機|航太|軍用/], ['航空', /航空運輸|民用航空|國際航線|航空客運/], ['物流運輸', /物流|宅配|承攬|高速鐵路|港埠|倉儲|汽車貨運/], ['海運', /海運|船舶|貨櫃|水上|散裝|航運/]];
const TEL = [['電信', /電信事業|行動電話業務|^通訊業|電信預付卡/], ['網通', /./]];
// 「發電、輸電、配電機械製造業」是常見的營業登記項目，不代表主業是重電，所以只認更具體的字
const MACH = [['重電', /變壓器|配電盤|輸配電|電力設備|重電|開關設備|電網/], ['機械自動化', /./]];
const ELEC = [
  ['聲學', /耳機|揚聲器|喇叭|麥克風|聲學|音響|電聲|受話器|音訊產品/],
  ['光通訊', /光通訊|光纖通訊|光收發|光纖被動|波分多工|光纖及光纖|光主動元件/],
  ['營建房地產', /不動產|代銷|仲介|建設|興建|住宅|大樓開發|營造|都市更新/],
  ['被動元件', /被動元件|電阻|電容|電感|石英|保護元件|鐵心|磁性元件|線圈/],
  ['PCB材料', /銅箔基板|黏合片|粘合片|壓合板|銅箔|玻纖布/],
  ['PCB', /印刷電路板|PCB|載板|軟板|電路板/i],
  ['連接器', /連接器|端子|線纜|連接線/],
  ['散熱', /散熱|風扇|熱管|均熱板|水冷/],
  ['電源', /電源供應|電源管理|不斷電|電源(?!線)/],
  ['機構件', /導軌|滑軌|鉸鏈|樞紐|轉軸|機殼|殼體|機構件|沖壓|模具/],
  ['光學鏡頭', /光學鏡頭|鏡頭|鏡片|光學(?!膜)/],
  ['面板', /液晶|面板|顯示器|顯示系統|TFT|觸控|偏光板|導光板|背光|薄化|光學膜|導電玻璃/],
  ['安控與影像', /監控|攝影機|安防|影像感測|影像處理|影像相關/],
  ['LED', /LED|發光二極體|照明/],
  ['電池', /電池|鋰/],
  ['綠能', /太陽能|風力|綠能|儲能|氫能|再生能源|能源工程/],
  ['重電', /變壓器|配電盤|輸配電|電力設備/],
  ['工業電腦', /工業電腦|嵌入式|車載電腦|強固型/],
  ['電腦與伺服器', /伺服器|資料中心|筆記型電腦|主機板|板卡|電腦系統|電腦產品|商用電腦|桌上型電腦|電腦週邊|讀卡機|POS|3C ?資訊/],
  ['網通', /網路設備|路由器|交換器|通訊設備|通信器材|通信零組件|通信機械|網通|電腦網路|無線通訊|光通訊/],
  ['電信', /電信事業|行動電話業務/],
  ['封裝測試', /封裝測試/],
  ['晶圓代工', /晶圓製造/],
  ['半導體設備', /半導體設備|製程設備|檢測設備/],
  ['廠務工程', /無塵室|廠務|機電工程|機電系統|機電製程|空調工程|機電空調/],
  ['檢測驗證', /技術分析服務|材料分析|檢測分析|認證|驗證|檢測服務/],
  ['電子支付', /第三方支付|電子支付|支付|刷卡機|匯兌/],
  ['電子材料', /應用材料|金屬遮罩|特用化學|電子材料|功能材料|靶材|光阻|網版|表面處理|聚醯亞胺|銲錫|焊錫/],
  ['IC設計', /積體電路|IC(?!卡|覆晶|載板)/],
  ['資安', /資安|資訊安全|網路安全|資通安全|資通訊安全/],
  ['軟體與資訊服務', /軟體|資訊服務|系統整合(?!工程)|雲端服務|雲端平台|雲端數|SaaS/],
  ['生技醫療', /醫療器材|醫材|製藥|藥品|新藥/],
  ['汽車與零件', /汽車|車用|車燈|胎壓/],
  ['電商', /無店面零售|電子商務|網路購物|電商/],
  ['零售百貨', /零售|便利商店|百貨|量販/],
];
// 官方歸「其他」「綜合」的傳產公司：用主要業務細分
const TRAD = [
  ['營建房地產', /不動產|代銷|仲介|建設|興建|住宅|大樓|營造|都市更新|裝修|裝潢/],
  ['水泥', /水泥|預拌/],
  ['環保', /水處理|污水|廢水|環保|廢棄物|資源回收|VOC|廢氣|空氣污染/],
  ['居家生活', /家具|板材|寢飾|衛浴/],
  ['造紙', /造紙|紙器|紙品/],
  ['印刷', /印刷/],
  ['投資控股', /一般投資業|創業投資|投資控股|控股/],
  ['融資租賃', /融資租賃|租賃業務|分期付款/],
  ['五金工具', /手工具|五金|扳手|螺絲|扣件|螺帽/],
  ['紡織', /紡織|紗|成衣|針織|梭織|纖維|寢具|布料|不織布/],
  ['食品', /食品|飲料|水產|養殖|漁業|肉品|農產|烘焙|鮮蛋|蛋品|畜牧|飼料/],
  ['鋼鐵', /不銹鋼|鋼|鐵|金屬加工|鋁/],
  ['塑化', /塑膠|樹脂|塑化|石化|聚氨|熱塑性/],
  ['化學', /化學|化工|塗料|油墨|肥料|清潔用品|膠帶|標籤|黏著/],
  ['輪胎橡膠', /橡膠|輪胎/],
  ['汽車與零件', /汽車|機車|車燈|車用|小客車|租車/],
  ['觀光餐旅', /旅館|飯店|餐飲|餐廳|旅遊|觀光/],
  ['運動休閒', /高爾夫|自行車|健身|運動|休閒|球具|鞋/],
  ['生技醫療', /醫療|藥|生技|保健/],
  ['零售百貨', /零售|百貨|量販|超商|便利商店/],
  ['生活服務', /保全|清潔|物業管理|人力派遣|物流|倉儲|殯葬|教育|補習|教材/],
  ['文化創意', /遊戲|影視|娛樂|出版|文創|廣告|演唱會|展演/],
  ['機械自動化', /機械|自動化|工具機|加工機|雕刻機|割字機|設備/],
  ['貿易', /國際貿易|進出口|貿易/],
];
const CABLE = [['家電', /家電|冰箱|冷氣|洗衣|電視|電化|空調|電器批發|電器製造/], ['電線電纜', /電線|電纜|線材|銅/]];
// 官方產業別 → 預設類別（去掉「業」「工業」，傳產直接用）
const OFFICIAL = {
  水泥工業: '水泥', 食品工業: '食品', 塑膠工業: '塑化', 紡織纖維: '紡織', 電機機械: '機械自動化', 電器電纜: '電線電纜',
  化學工業: '化學', 生技醫療業: '生技醫療', 玻璃陶瓷: '玻璃陶瓷', 造紙工業: '造紙', 鋼鐵工業: '鋼鐵', 橡膠工業: '輪胎橡膠',
  汽車工業: '汽車與零件', 建材營造: '營建房地產', 航運業: '航運', 觀光餐旅: '觀光餐旅', 觀光事業: '觀光餐旅', 金融保險業: '金融',
  貿易百貨: '零售百貨', 油電燃氣業: '油電燃氣', 綜合: '綜合', 綠能環保: '綠能', 數位雲端: '軟體與資訊服務', 運動休閒: '運動休閒',
  居家生活: '居家生活', 半導體業: '半導體', 電腦及週邊設備業: '電腦與伺服器', 光電業: '光電', 通信網路業: '網通',
  電子零組件業: '電子零組件', 電子通路業: '電子通路', 資訊服務業: '軟體與資訊服務', 其他電子業: '其他電子', 其他: '其他',
  建材營造業: '營建房地產', 貿易百貨業: '零售百貨', 文化創意業: '文化創意', 文化創意: '文化創意', 農業科技業: '農業科技', 農業科技: '農業科技',
  電子商務: '電商', 存託憑證: '存託憑證', 管理股票: '管理股票',
};
// 多角化、或申報寫法會誤導的常見大型股
export const CURATED = {
  2330: '晶圓代工', 2303: '晶圓代工', 5347: '晶圓代工', 6770: '晶圓代工',
  2408: '記憶體', 2344: '記憶體', 2337: '記憶體', 3260: '記憶體', 8299: '記憶體',
  3711: '封裝測試', 2449: '封裝測試', 6239: '封裝測試',
  6488: '矽晶圓', 5483: '矽晶圓', 3532: '矽晶圓',
  2317: '電子代工', 4938: '電子代工', 2354: '機構件',
  2308: '電源', 2301: '電源',
  2382: '電腦與伺服器', 3231: '電腦與伺服器', 6669: '電腦與伺服器', 2356: '電腦與伺服器', 2324: '電腦與伺服器',
  2353: '電腦與伺服器', 2357: '電腦與伺服器', 2377: '電腦與伺服器', 2376: '電腦與伺服器',
  3017: '散熱', 3324: '散熱', 3653: '散熱', 2421: '散熱',
  2412: '電信', 3045: '電信', 4904: '電信',
  2912: '零售百貨', 2207: '汽車與零件', 1216: '食品',
  2059: '機構件', 8454: '電商', 6805: '機構件', 6584: '機構件',
  8046: 'PCB', 3189: 'PCB', 3037: 'PCB', 6668: '光學鏡頭',
  1342: '紡織', 8261: '功率元件', 3090: '被動元件', 3130: '軟體與資訊服務', 3289: '檢測驗證', 3587: '檢測驗證', 4976: '光學鏡頭', 5536: '廠務工程', 8215: '面板', 3714: 'LED', 3485: '半導體設備', 8099: '軟體與資訊服務', 6697: '軟體與資訊服務',
  // 2026-12-14 全市場複查修正（主要業務寫法會誤導的）
  1785: '電子材料', 3163: '光通訊', 3234: '光通訊', 3363: '光通訊', 4908: '光通訊', 7717: '光通訊', 3491: '網通', 3710: '連接器', 6127: '電子材料', 8071: '機構件',
  3529: 'IC設計', 6423: 'IC設計', 6552: '封裝材料', 6192: '電子通路', 3288: 'IC設計', 4760: '封裝材料',
  2433: '電子通路', 2614: '文化創意', 8932: '紡織', 9927: '環保',
  2419: '網通', 3047: '網通', 3152: '被動元件', 3380: '網通', 6142: '網通', 6152: '網通', 6216: '網通', 6486: '網通', 8011: '網通', 8101: '網通', 2450: '電信', 6184: '電信',
  2355: 'PCB', 2455: '光通訊', 3624: '被動元件', 4979: '光通訊', 5469: 'PCB', 6124: '散熱', 8155: 'PCB', 8213: 'PCB', 8289: '被動元件', 8358: 'PCB材料', 5498: 'PCB材料',
  5234: '電子材料', 6126: '連接器', 7788: '被動元件',
  2385: '電腦與伺服器', 3005: '工業電腦', 6290: '連接器', 6409: '電源', 8093: '電源',
  2352: '電腦與伺服器', 2393: 'LED', 2485: '網通', 2489: '電子代工', 3031: 'LED', 3128: '安控與影像', 3230: '機構件', 3376: '機構件', 6739: '廠務工程', 6176: '面板', 8240: '面板',
  2321: '網通', 3019: '光學鏡頭', 3694: '網通', 4588: '重電', 6123: '軟體與資訊服務', 6183: '資安', 6277: '電腦與伺服器', 6938: '軟體與資訊服務',
  2630: '航太國防', 2634: '航太國防', 2645: '航太國防', 4541: '航太國防', 4572: '航太國防', 8222: '航太國防', 2610: '航空', 5609: '物流運輸', 2611: '物流運輸', 2633: '物流運輸', 2636: '物流運輸', 2642: '物流運輸', 2643: '物流運輸', 5607: '物流運輸',
  3257: 'IC設計', 6138: 'IC設計', 6719: 'IC設計', 6706: '半導體設備',
  3030: '半導體設備', 3114: '電子通路', 3498: '機械自動化', 6207: '電子材料', 6426: '光通訊', 6530: '光通訊', 6722: '汽車與零件',
  3311: '機構件', 3081: '光通訊', 4903: '光通訊', 6146: '檢測驗證', 6217: '連接器', 6442: '光通訊', 6588: '光通訊', 6561: '軟體與資訊服務', 8249: '安控與影像', 8234: '工業電腦', 2495: '電腦與伺服器', 7812: '網通', 3450: '光通訊',
  3577: '工業電腦', 5258: '電子支付', 6245: '資安', 6414: '工業電腦', 6416: '工業電腦', 7805: '電腦與伺服器', 8210: '機構件', 6236: '資安',
  2312: '電子代工', 2453: '軟體與資訊服務', 2480: '軟體與資訊服務', 3023: '連接器', 3306: '網通', 3665: '連接器', 6199: '生活服務',
  5222: 'IC設計', 5468: 'IC設計', 5471: 'IC設計', 6233: 'IC設計', 8054: 'IC設計', 8102: 'IC設計', 6789: '晶圓代工', 6854: 'LED', 7768: '半導體材料', 7751: '半導體設備', 7810: '半導體設備',
  6182: '矽晶圓', 8028: '矽晶圓', 3016: '矽晶圓', 2483: '連接器', 3669: '安控與影像', 3704: '網通', 2605: '海運', 2904: '物流運輸', 6929: '零售百貨',
  2230: '汽車與零件', 5903: '零售百貨', 5904: '零售百貨', 2640: '生活服務',
  2371: '重電', 6196: '廠務工程', 6613: '廠務工程', 6667: '廠務工程', 7703: '廠務工程', 9933: '廠務工程', 8255: '汽車與零件', 9917: '生活服務', 9925: '生活服務', 6592: '融資租賃', 9941: '融資租賃', 7855: '生活服務',
  1538: '五金工具', 1540: '機械自動化', 4503: '機械自動化',
  3551: '半導體設備', 6234: '機械自動化', 7610: '化學', 7820: '環保', 9930: '環保', 9955: '環保', 8476: '環保', 6947: '環保', 8423: '環保', 6887: '環保',
};
export const CATEGORIES = [...new Set([...Object.values(CURATED), ...[SEMI, FIN, SHIP, TEL, MACH, ELEC, TRAD, CABLE].flat().map((r) => r[0]), ...Object.values(OFFICIAL), 'ETF'])];

// 主要業務：取最前面出現的類別
function earliest(rules, text) {
  let best = null;
  for (const [cat, re] of rules) {
    const m = String(text || '').match(re);
    if (m && (best == null || m.index < best.i)) best = { cat, i: m.index, hit: m[0] };
  }
  return best;
}
// 產業鏈：依規則順序，跳過「其他…」這種沒資訊的位置
function byOrder(rules, segs) {
  const useful = (segs || []).filter((s) => s.seg && !/^其他/.test(s.seg));
  for (const [cat, re] of rules) {
    const s = useful.find((x) => re.test(x.seg));
    if (s) return { cat, hit: `${s.chain}・${s.seg}` };
  }
  return null;
}

// info：{ name, ind（官方產業別）, biz（主要經營業務）, chain: [{ chain, seg }] }；override：你改過的類別
export function classify(id, info = {}, override = null) {
  if (override) return { cat: override, src: 'override', why: '你設定的分類' };
  if (/^00/.test(id)) return { cat: 'ETF', src: 'official', why: 'ETF' };
  if (CURATED[id]) return { cat: CURATED[id], src: 'curated', why: '常見大型股對照' };
  const ind = info.ind || '';
  const text = `${info.name || ''} ${info.biz || ''}`;
  // 說明：列出命中的那一項主要業務（申報時用頓號、斜線分項）
  const item = (txt, i) => {
    const parts = String(txt).split(/[、\/;；]/);
    let n = 0;
    for (const p of parts) {
      if (i < n + p.length + 1) { const k = i - n; return (k > 12 ? '…' + p.slice(k - 4) : p).trim().slice(0, 24); }
      n += p.length + 1;
    }
    return '';
  };
  const fromBiz = (rules) => { const r = earliest(rules, info.biz); return r && { cat: r.cat, src: 'biz', why: `主要業務：${item(info.biz, r.i)}` }; };
  const fromChain = (rules) => { const r = byOrder(rules, info.chain); return r && { cat: r.cat, src: 'chain', why: `產業鏈：${r.hit}` }; };
  const sub = (rules) => { const r = earliest(rules, text); return r && { cat: r.cat, src: 'biz', why: r.i < (info.name || '').length ? `公司名稱：${info.name}` : `主要業務：${item(info.biz, r.i - (info.name || '').length - 1)}` }; };
  let r = null;
  if (/半導體/.test(ind)) r = fromChain(SEMI_SPECIFIC) || fromBiz(SEMI_SPECIFIC) || fromChain(SEMI_GENERIC) || fromBiz(SEMI_GENERIC);
  else if (/金融/.test(ind)) r = /金$/.test(info.name || '') ? { cat: '金控', src: 'biz', why: `公司名稱：${info.name}` } : /銀$/.test(info.name || '') ? { cat: '銀行', src: 'biz', why: `公司名稱：${info.name}` } : sub(FIN);
  else if (/航運/.test(ind)) r = sub(SHIP);
  else if (/通信網路/.test(ind)) r = (earliest(TEL.slice(0, 1), text) ? { cat: '電信', src: 'biz', why: '主要業務：電信' } : null) || fromBiz(ELEC) || fromChain(ELEC);
  else if (/電機機械/.test(ind)) r = fromBiz([MACH[0], ['汽車與零件', /機車|汽車|車輛/], ['運動休閒', /腳踏車|自行車/]]);
  else if (/電器電纜/.test(ind)) r = fromBiz(CABLE);
  else if (/綠能環保/.test(ind)) r = fromBiz(TRAD.filter(([c]) => c === '環保').concat(ELEC.filter(([c]) => c === '綠能')));
  else if (/電子通路/.test(ind)) r = null; // 代理商依賣的產品分類沒意義，用官方的「電子通路」
  else if (/^其他$|綜合|^$|其他電子|數位雲端/.test(ind)) r = fromBiz([...ELEC, ...TRAD]) || fromChain(ELEC);
  else if (/電子|電腦|光電|資訊服務|數位雲端/.test(ind)) r = fromBiz(ELEC) || fromChain(ELEC);
  if (r) return r;
  return { cat: OFFICIAL[ind] || ind || '其他', src: 'official', why: ind ? `官方產業別：${ind}` : '沒有產業資料' };
}

// ---------- 解析 ----------
const strip = (s) => String(s).replace(/<[^>]*>/g, '|').replace(/&nbsp;/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/(\s*\|\s*)+/g, '|');
// 公開資訊觀測站基本資料 → { name, ind, biz }
export function parseBiz(html) {
  const t = strip(html);
  const after = (k) => { const i = t.indexOf('|' + k + '|'); return i < 0 ? '' : t.slice(i + k.length + 2).split('|')[0].trim(); };
  const i = t.indexOf('|主要經營業務|'), j = t.indexOf('|公司成立日期|', i);
  const biz = i >= 0 && j > i ? t.slice(i + 8, j).split('|').map((x) => x.trim()).filter(Boolean).join('、') : '';
  const name = after('公司名稱');
  if (!name && !biz) return null;
  return { name, ind: after('產業類別'), biz };
}
// 櫃買中心產業價值鏈 → [{ chain, seg }]
export function parseChain(html) {
  const out = [];
  const s = String(html);
  const k = s.indexOf('所屬產業鏈如下');
  if (k < 0) return out;
  for (const m of s.slice(k).matchAll(/<h4>[\s\S]*?<a [^>]*>([^<]+)<\/a>(?:&nbsp;|\s)*&gt;(?:&nbsp;|\s)*([^<]+)<\/h4>/g)) out.push({ chain: m[1].trim(), seg: m[2].replace(/&nbsp;/g, ' ').trim() });
  return out;
}

// ---------- 抓取（只抓自選股，一檔各一次，存 90 天） ----------
let at = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function slot(gap) { const t = Math.max(Date.now(), at + gap); at = t; if (t > Date.now()) await sleep(t - Date.now()); }
async function getText(url, opt) {
  const r = await fetchWithTimeout(url, { cache: 'no-store', credentials: 'omit', ...opt }, 15_000);
  if (!r.ok) throw new Error(String(r.status));
  return r.text();
}
export async function fetchClassInfo(id) {
  await slot(2000);
  const biz = parseBiz(await getText(MOPS, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `encodeURIComponent=1&step=1&firstin=1&off=1&keyword4=&code1=&TYPEK2=&checkbtn=&queryName=co_id&inpuType=co_id&TYPEK=all&co_id=${id}` }).catch(() => ''));
  await slot(800);
  const chain = parseChain(await getText(CHAIN + id).catch(() => ''));
  return { at: Date.now(), ...(biz || {}), chain };
}
// 回傳 { id: info }，缺的或過期的會補抓（ETF 不抓）
export async function ensureClassInfo(ids, onEach) {
  const keys = ids.map((id) => 'cls:' + id);
  const got = await chrome.storage.local.get(keys);
  const out = {};
  for (const id of ids) {
    const c = got['cls:' + id];
    if (c && Date.now() - c.at < KEEP) { out[id] = c; continue; }
    if (/^00/.test(id)) continue;
    try {
      const info = await fetchClassInfo(id);
      if (info.name || info.chain.length) { out[id] = info; await chrome.storage.local.set({ ['cls:' + id]: info }); onEach?.(id, info); }
    } catch (e) { /* 下次再抓 */ }
  }
  return out;
}
export async function readClassInfo(ids) {
  const got = await chrome.storage.local.get(ids.map((id) => 'cls:' + id));
  return Object.fromEntries(ids.map((id) => [id, got['cls:' + id]]).filter(([, v]) => v));
}

// 依產業排列時，同一大類的排在一起（半導體 → 電子零組件 → 電腦網通 → 傳產 → 生技 → 金融 → ETF）
const FAMILY = [
  ['晶圓代工', 'IC設計', '記憶體', '封裝測試', '封裝材料', '功率元件', '矽晶圓', '半導體材料', '半導體設備', 'IC通路', '半導體'],
  ['被動元件', 'PCB', 'PCB材料', '連接器', '散熱', '電源', '機構件', '聲學', '光學鏡頭', '安控與影像', '電池', 'LED', '面板', '光電', '電子零組件'],
  ['電子代工', '電腦與伺服器', '工業電腦', '網通', '光通訊', '電信', '資安', '軟體與資訊服務', '電子支付', '電商', '電子通路', '檢測驗證', '廠務工程', '電子材料', '其他電子'],
  ['重電', '綠能', '環保', '機械自動化', '五金工具', '電線電纜', '家電', '汽車與零件', '輪胎橡膠', '鋼鐵', '塑化', '化學', '水泥', '玻璃陶瓷', '造紙', '印刷', '紡織', '食品',
    '營建房地產', '造船', '海運', '航空', '航太國防', '物流運輸', '航運', '觀光餐旅', '零售百貨', '運動休閒', '居家生活', '生活服務', '油電燃氣', '文化創意', '農業科技', '貿易', '投資控股', '綜合'],
  ['生技醫療'],
  ['金控', '銀行', '保險', '證券', '融資租賃', '金融'],
  ['ETF', '存託憑證', '管理股票', '其他'],
];
const RANK = new Map(FAMILY.flatMap((g, i) => g.map((c, j) => [c, i * 100 + j])));
// 你自己取的類別名稱不在表裡，排在金融之後、ETF 之前
export const catRank = (c) => RANK.get(c) ?? 580;

// ---------- 內建的全市場資料（scripts/build_companies.py 產生，每季更新） ----------
// data/companies.json：{ generated, list: { id: [簡稱, 官方產業別, 主要業務, "產業鏈>位置|…"] } }
let builtin = null;
export async function loadBuiltin() {
  if (builtin) return builtin;
  try { builtin = await (await fetch(chrome.runtime.getURL('data/companies.json'))).json(); } catch (e) { builtin = { list: {} }; }
  return builtin;
}
export function setBuiltin(j) { builtin = j; } // 測試用
export function infoFromRow(row) {
  if (!row) return null;
  const [name, ind, biz, chain] = row;
  return { name, ind, biz, chain: chain ? chain.split('|').map((x) => { const k = x.indexOf('>'); return { chain: x.slice(0, k), seg: x.slice(k + 1) }; }) : [] };
}
export const builtinInfo = (id) => infoFromRow(builtin?.list?.[id]);
export const builtinDate = () => builtin?.generated || '';
// 全市場每檔的細分類（同業比較用）；overrides 是你改過的
export function fineAll(overrides = {}) {
  const out = {};
  for (const [id, row] of Object.entries(builtin?.list || {})) out[id] = classify(id, infoFromRow(row), overrides[id]).cat;
  for (const [id, c] of Object.entries(overrides)) out[id] = c;
  return out;
}
