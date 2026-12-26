// 海外客戶和台股的關聯。每一條都要有出處，分兩級：
//   A 客戶自己公布的（年報、新聞稿、供應商名單、官方活動名單）
//   C 媒體或法人報導，兩家公司都沒有正式說過
// 沒有出處的不放。這裡只說「有供貨關係」，不代表有新訂單，也不代表占比。
export const SRC = {
  nv10k: ['NVIDIA 2026 會計年度年報', 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000021/nvda-20260125.htm', '2026-02-25'],
  nvPr: ['NVIDIA 新聞稿：擴大供應鏈合作', 'https://nvidianews.nvidia.com/news/nvidia-expands-commitments-with-supply-chain-partners-to-support-ai-infrastructure-buildout', '2026'],
  nvMgx: ['NVIDIA 在台北公開的 MGX 夥伴名單（聯合報整理）', 'https://udn.com/news/story/124074/9534208', '2026-05-29'],
  setn: ['三立新聞：Vera Rubin 供應鏈', 'https://www.setn.com/news/1880693', '2026-07'],
  amdPr: ['AMD 新聞稿：投資台灣供應鏈', 'https://www.amd.com/en/newsroom/press-releases/2026-5-20-amd-announces-more-than-10-billion-in-taiwan-ecos.html', '2026-05-21'],
  apple: ['Apple 供應商名單（2023 會計年度）', 'https://s203.q4cdn.com/367071867/files/doc_downloads/2024/04/Apple-Supplier-List.pdf', '2024-04'],
  msMeta: ['聯合報引述摩根士丹利', 'https://udn.com/news/story/7251/9255810', '2026-01'],
  metaDc: ['聯合報：Meta 資料中心台灣供應鏈', 'https://udn.com/news/story/7240/9327607', '2026-02-13'],
  asic: ['經濟日報：自研晶片供應鏈', 'https://money.udn.com/money/amp/story/5607/9201600', '2025-12'],
  tpu: ['經濟日報引述美銀', 'https://money.udn.com/money/amp/story/5607/9337957', '2026-02'],
  muTl: ['聯合報：美光銅鑼廠揭牌', 'https://udn.com/news/story/7240/9404970', '2026-03-26'],
  muSup: ['聯合報：美光台灣供應鏈', 'https://udn.com/news/story/7251/9587217', '2026-06-25'],
};
const L = (lv, src, list) => list.split(' ').map((x) => { const [id, role] = x.split(':'); return { id, role, lv, src }; });
export const CLIENTS = [
  { k: 'NVDA', cik: 1045810, name: 'NVIDIA', zh: '輝達', what: 'AI 晶片與伺服器平台', see: '資料中心營收、庫存', sup: [
    ...L('A', 'nv10k', '2330:晶圓代工 2317:組裝測試 3231:組裝測試'), ...L('A', 'nvPr', '3711:先進封裝 3189:載板'),
    ...L('A', 'nvMgx', '2308:電源 2301:電源 2383:銅箔基板 3037:載板 4958:電路板 6269:軟板 3017:散熱 3324:散熱 3338:散熱 3653:均熱片 6805:轉軸與快接頭 3665:連接線 6290:連接線 3533:連接器 2059:滑軌 6584:滑軌 8210:機殼 2474:機殼 5426:機構件'),
    ...L('C', 'setn', '2382:伺服器組裝 6669:伺服器組裝 2449:測試')] },
  { k: 'AMD', cik: 2488, name: 'AMD', zh: '超微', what: 'AI 晶片與處理器', see: '資料中心營收、庫存', sup: [
    ...L('A', 'amdPr', '2330:晶圓代工 3711:先進封裝 6239:封裝測試 3037:載板 8046:載板 3189:載板 6669:機櫃組裝 3231:機櫃組裝 2356:機櫃組裝')] },
  { k: 'MSFT', cik: 789019, name: 'Microsoft', zh: '微軟', what: '雲端資料中心', see: '資本支出', capex: true, sup: L('C', 'msMeta', '6669:伺服器組裝') },
  { k: 'META', cik: 1326801, name: 'Meta', zh: '臉書', what: '雲端資料中心', see: '資本支出', capex: true, sup: [
    ...L('C', 'msMeta', '6669:伺服器組裝'), ...L('C', 'metaDc', '2317:伺服器組裝 2382:伺服器組裝 3231:伺服器組裝 2356:伺服器組裝 2324:伺服器組裝 2308:電源 3017:散熱')] },
  { k: 'GOOGL', cik: 1652044, name: 'Google', zh: '谷歌', what: '雲端資料中心與自研晶片', see: '資本支出', capex: true, sup: [
    ...L('C', 'asic', '2454:晶片設計 2308:電源 3017:散熱 2059:滑軌'), ...L('C', 'tpu', '2330:晶圓代工 2449:測試 3711:封裝')] },
  { k: 'AMZN', cik: 1018724, name: 'Amazon', zh: '亞馬遜', what: '雲端資料中心與自研晶片', see: '資本支出', capex: true, sup: L('C', 'asic', '3661:晶片設計 2317:伺服器組裝 6669:伺服器組裝 2345:交換器 6805:快接頭 2308:電源 3324:散熱 3017:散熱 2059:滑軌') },
  { k: 'AAPL', cik: 320193, name: 'Apple', zh: '蘋果', what: '手機、電腦', see: '營收', sup: L('A', 'apple', '2330:晶圓代工 2317:組裝 4938:組裝 2382:筆電組裝 2324:組裝 3231:組裝 3008:鏡頭 3406:鏡頭 3711:封裝測試 2308:電源 2301:零組件 2474:機殼 3376:轉軸 4958:電路板 2313:電路板 3037:電路板 3044:電路板 8046:載板 2367:電路板 6269:軟板 6153:軟板 6121:電池模組 2327:被動元件 3042:石英元件 2344:記憶體 6278:表面黏著 6176:背光 2392:連接線 4915:周邊 4966:晶片') },
  { k: 'MU', cik: 723125, name: 'Micron', zh: '美光', what: '記憶體', see: '營收、庫存', sup: [...L('C', 'muTl', '6770:銅鑼廠合作'), ...L('C', 'muSup', '6239:封裝測試')],
    note: '同業看記憶體價格，不是供貨關係：南亞科（2408）、華邦電（2344）' },
];
export const LV = { A: ['客戶公布', '客戶自己的文件或名單寫到'], C: ['媒體報導', '兩家公司都沒有正式說過，僅供參考'] };
export const clientsOf = (id) => CLIENTS.flatMap((c) => c.sup.filter((s) => s.id === id).map((s) => ({ c, ...s })));
