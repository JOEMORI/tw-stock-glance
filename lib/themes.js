// 題材雷達的題材字典：中文關鍵字（台灣新聞、PTT）、英文關鍵字（國外新聞）、美股對照。
// 成分股和族群強弱同一份（sectors.js 的 THEMES，來源是 lib/group-map.js），這裡只放關鍵字。
import { THEMES } from './sectors.js';

const WORDS = {
  '低軌衛星': { zh: ['低軌衛星', '衛星通訊', '星鏈'], en: ['Starlink', 'Amazon Leo satellite', 'Kuiper satellite', 'low earth orbit satellite', 'satellite broadband'], us: ['ASTS', 'IRDM', 'RKLB', 'VSAT'] },
  'AI 伺服器': { zh: ['AI 伺服器', 'GB300', 'GB200', '輝達伺服器'], en: ['AI server', 'Nvidia GB300', 'Blackwell server'], us: ['NVDA', 'SMCI', 'DELL'] },
  'ASIC / IP 設計服務': { zh: ['ASIC', '客製化晶片', '自研晶片'], en: ['custom ASIC', 'AI accelerator chip', 'Trainium', 'TPU'], us: ['AVGO', 'MRVL'] },
  '半導體材料與設備': { zh: ['半導體設備', '矽晶圓', '再生晶圓', '無塵室'], en: ['semiconductor equipment', 'silicon wafer prices', 'wafer fab equipment'], us: ['AMAT', 'LRCX', 'KLAC', 'ENTG'] },
  '晶圓代工': { zh: ['晶圓代工', '先進製程', '2奈米'], en: ['TSMC', 'foundry 2nm'], us: ['TSM', 'INTC'] },
  '封測 / 先進封裝': { zh: ['CoWoS', '先進封裝', 'SoIC', '面板級封裝'], en: ['CoWoS', 'advanced packaging', 'chiplet packaging'], us: ['AMKR', 'AMAT'] },
  '散熱': { zh: ['液冷', '散熱', '水冷'], en: ['liquid cooling data center', 'immersion cooling'], us: ['VRT'] },
  '矽光子 / CPO': { zh: ['矽光子', 'CPO', '共同封裝光學', '光通訊'], en: ['silicon photonics', 'co-packaged optics', 'optical transceiver'], us: ['COHR', 'LITE', 'FN'] },
  'PCB / CCL': { zh: ['ABF 載板', 'PCB', '銅箔基板', 'CCL'], en: ['ABF substrate', 'printed circuit board AI'], us: ['TTMI'] },
  '記憶體': { zh: ['記憶體', 'DRAM', 'HBM', 'NAND'], en: ['DRAM prices', 'HBM memory', 'NAND prices'], us: ['MU', 'WDC'] },
  '網通': { zh: ['網通股', '交換器', 'Wi-Fi 7'], en: ['800G switch', 'data center switch', 'Wi-Fi 7 router'], us: ['ANET', 'CLS', 'CSCO'] },
  '重電': { zh: ['重電', '電網', '變壓器', '台電強韌電網'], en: ['power grid transformer', 'grid equipment demand'], us: ['GEV', 'ETN', 'VRT'] },
  '機器人': { zh: ['人形機器人', '機器人', '減速機'], en: ['humanoid robot', 'Optimus robot', 'robotics actuator'], us: ['TSLA', 'ISRG'] },
  '無人機 / 國防': { zh: ['無人機', '非紅供應鏈', '軍工股'], en: ['drone maker', 'defense drone', 'military drones Taiwan'], us: ['AVAV', 'KTOS', 'RCAT'] },
  '減重新藥': { zh: ['減重藥', 'GLP-1', '瘦瘦針'], en: ['GLP-1 obesity drug', 'weight loss drug'], us: ['LLY', 'NVO'] },
  '資安': { zh: ['資安', '資安概念股', '網路攻擊', '駭客', '零信任', '後量子密碼', 'PQC'], en: ['cybersecurity stocks', 'ransomware attack', 'zero trust security', 'post-quantum cryptography'], us: ['CRWD', 'PANW', 'ZS', 'FTNT'] },
  '航運': { zh: ['航運', '運價', '貨櫃'], en: ['container shipping rates', 'freight rates'], us: ['ZIM', 'MATX'] },
  '被動元件': { zh: ['被動元件', 'MLCC', '積層陶瓷電容'], en: ['MLCC shortage', 'passive components', 'multilayer ceramic capacitor'], us: ['VSH'] },
  '手機零組件': { zh: ['摺疊手機', '智慧手機', '手機鏡頭'], en: ['foldable iPhone', 'smartphone shipments', 'foldable phone'], us: ['AAPL', 'QCOM', 'SWKS'] },
  '耳機聲學': { zh: ['電競耳機', '藍牙耳機', '耳機代工'], en: ['gaming headset', 'wireless earbuds'], us: ['LOGI', 'SONY', 'TBCH'] },
  '金融': { zh: ['金控', '壽險', '銀行股'], en: ['Taiwan banks', 'Taiwan life insurers'], us: ['XLF', 'KBE'] },
  '營建': { zh: ['營建股', '房市', '預售屋'], en: ['Taiwan housing market', 'Taiwan property market'], us: [] },
};
export const THEME_DEFS = THEMES.map((t) => ({ name: t.name, ...WORDS[t.name], ids: t.ids }));
// 合併名單的日期：在這之前記下的營收、籌碼、放量訊號用的是舊名單（訊號驗證會註明）
export const LIST_SINCE = '2026-12-25';
// 之後又換過成分股的題材
export const LIST_LATER = [['低軌衛星', '2026-12-30']];
