// 個股頁的價位表與隔日計畫（4.9 從隔日計畫頁併過來）。純計算與 HTML，可在 Node 測試。
// 買點、停損、目標整頁只有一組，都來自同一個 makePlan 的結果；預設就是體檢算的那一組。
import { esc, fmtP, fmtInt, sPct } from './format.js';
import { priceDigits } from './indicators.js';
import { isEtf, roundTick as tick, sizePosition, roundTrip, DEFAULT_COSTS } from './twrules.js';
import { entryText } from './nextday.js';

export const PLAN_SETTINGS = { capital: 500000, maxLoss: 5000, lotMode: 'lot', discount: 0.6, minFee: 20 };
export const planCosts = (ps) => ({ ...DEFAULT_COSTS, ...(isEtf(ps.product) ? {product: ps.product, taxRate: 0.001} : {}), discount: Number(ps.discount) || 1, minFee: Number(ps.minFee) || 0 });

// 「自己調整」的欄位；check 代表用體檢算的。最長持有 20 天和體檢的回測、跌幅估計同一段期間
export const PLAN_FORM = { entry: 'check', entryPrice: '', stop: 'check', stopVal: '', targetR: 'check', holdDays: '20' };
export const isDefault = (f) => ['entry', 'stop', 'targetR', 'holdDays'].every((k) => String(f[k]) === PLAN_FORM[k]);
export function formSpec(f, { check = null, setups = [] } = {}) {
  const own = f.targetR !== 'check';
  return {
    entry: f.entry === 'price' ? `price:${f.entryPrice}` : f.entry,
    stop: { atr: `atr:${f.stopVal || 1.5}`, pct: `pct:${f.stopVal || 5}`, price: `price:${f.stopVal}` }[f.stop] || f.stop,
    targetR: own ? Number(f.targetR) : 2, target: own ? null : 'check', holdDays: Number(f.holdDays), setups, check,
  };
}

// ---------- 價位表：由高到低，同一個價位合成一列 ----------
const TARGET = { res: '測試過兩次以上的壓力', hi60: '近 60 日高點', atr: '上方沒有壓力，用平常的波動幅度估' };
const OWN_ENTRY = { breakout: '今天高點再高 1 檔', open: '明天開盤買，先用今天收盤估' };
export function priceRows({ product, close, lv = {}, ma = null, check, plan, risk = null }) {
  const roundTick = (p,m) => tick(p,m,product);
  const dg = isEtf(product) ? 2 : priceDigits(close), P = (x) => fmtP(x, dg), rows = [];
  const add = (k, label, p, text = '') => { if (p > 0) rows.push({ k, label, p, text }); };
  if (plan?.ok) add('tgt', '目標', plan.target, plan.target === check.target ? TARGET[check.targetHow] : `停損距離的 ${plan.targetR} 倍`);
  if (lv.res2) add('res', '壓力 2', lv.res2.price, '站上後，近半年的壓力就都突破了');
  if (lv.res) add('res', '壓力', lv.res.price, `收盤站上 ${P(roundTick(lv.res.price * 1.01, 'up'))} 且帶量才算突破${lv.res.touches > 1 ? `，測試過 ${lv.res.touches} 次` : ''}`);
  if (ma) add('ma', '月線', ma, close >= ma ? '跌破後短線轉弱' : '站回後短線轉強');
  add('now', '今日收盤', close);
  if (plan?.ok) add('buy', '買點', plan.entry, plan.entrySpec !== 'check' ? OWN_ENTRY[plan.entrySpec] || '你設的買價'
    : check.breakout ? '今天帶量突破前 20 日高點' : check.nearSup ? '今天收盤就在支撐附近' : check.ideal ? '回到支撐附近，停損距離最短' : '下方沒有支撐，先用今天收盤');
  if (lv.sup) add('sup', '支撐', lv.sup.price, lv.sup.touches > 1 ? `守過 ${lv.sup.touches} 次` : '最近的支撐');
  if (lv.sup2) add('sup', '支撐 2', lv.sup2.price, '再跌破，近半年的低點區也失守');
  if (plan?.ok) add('stop', '停損', plan.stop, plan.stop !== check.stop ? '你設的停損' : check.sup ? '跌破支撐，再留一點平常波動的空間' : '下方沒有支撐，用平常的波動幅度估');
  if (risk) {
    add('low', '低點（五成）', roundTick(close * (1 - risk.half), 'near'), '20 天內一半的機會守得住');
    add('low', '低點（九成）', roundTick(close * (1 - risk.bad), 'near'), '20 天內十次有九次守得住');
  }
  rows.sort((a, b) => b.p - a.p);
  const out = [];
  for (const r of rows) {
    const t = out.at(-1);
    if (t && P(t.p) === P(r.p)) { t.label += `・${r.label}`; t.k += ` ${r.k}`; t.text = [t.text, r.text].filter(Boolean).join('；'); } else out.push({ ...r });
  }
  return out;
}
// 漲跌幅先取到小數兩位再四捨五入，價位表和計畫才不會一個寫 −3.7%、一個寫 −3.8%
const chg = (p, base) => sPct(Math.round((p / base - 1) * 1e4) / 100, 1);
export function priceTableHTML(rows, close, product) {
  const dg = isEtf(product) ? 2 : priceDigits(close);
  return `<div class="lad">${rows.map((r) => `<div class="lad-r ${r.k}"><b class="num">${fmtP(r.p, dg)}</b><span class="lad-k">${r.label}</span><small class="num">${r.p === close ? '' : chg(r.p, close)}</small><span class="lad-t">${esc(r.text)}</span></div>`).join('')}</div>`;
}

// ---------- 計畫：怎麼買、買幾張、賺賠多少 ----------
export function planSize(p, ps) {
  const costs = planCosts(ps), maxLoss = Math.round(ps.maxLoss);
  const size = sizePosition({ entry: p.entry, stop: p.stop, maxLoss, capital: ps.capital, lotMode: ps.lotMode, costs });
  return { ...size, maxLoss, win: size.shares ? roundTrip(p.entry, p.target, size.shares, costs).net : null };
}
export const sharesText = (n) => (n % 1000 === 0 ? `${n / 1000} 張` : `${fmtInt(n)} 股`);
// base、gap：預測模組對這檔的估計（明天的正常波動、開盤跳空）；liq：流動性
export function planWarnings(p, { base = null, gap = null, liq = null } = {}) {
  const out = [...p.warnings];
  if (base) {
    const down = (1 - base.day1[0]) * 100, dist = (1 - p.stop / p.refClose) * 100;
    if (dist < down) out.push(`這檔有一成的日子一天就跌超過 ${down.toFixed(1)}%，停損離今天收盤只有 ${dist.toFixed(1)}%，容易被平常的波動洗出場`);
  }
  if (gap && gap.f3 >= 0.08) out.push(`過去一年有 ${Math.round(gap.f3 * 100)}% 的日子開盤跳空超過 3%，停損可能以更差的價格成交`);
  return [...out, ...(liq?.warnings || [])];
}
export function planHTML(p, { ps, risk = null, warnings = [] }) {
  if (!p.ok) return p.errors.map((e) => `<p class="pnote err">${esc(e)}</p>`).join('');
  const dg = isEtf(ps.product) ? 2 : priceDigits(p.refClose), P = (x) => fmtP(x, dg), s = planSize(p, ps), pc = (x) => `${Math.round(x * 100)}%`;
  const card = (k, v, sub, cls = '') => `<div class="pcard"><span class="k">${k}</span><span class="v num ${cls}">${v}</span><span class="s num">${sub}</span></div>`;
  return `<p class="plan-how">${entryText(p, P)}。買到後跌到 <b class="down num">${P(p.stop)}</b> 停損、漲到 <b class="up num">${P(p.target)}</b> 賣出，最多抱 ${p.holdDays} 天，到期照收盤價賣。</p>
    <div class="pcards">
      ${card('風險報酬', `${p.targetR} 倍`, `到目標 ${chg(p.target, p.entry)}，到停損 ${chg(p.stop, p.entry)}`)}
      ${risk?.pStop == null ? '' : card('20 天內收盤碰到停損', pc(risk.pStop), '照這檔近期的波動估')}
      ${card('可以買', s.shares ? sharesText(s.shares) : '0', s.shares ? `約 ${fmtInt(s.cost)} 元` : esc(s.reason || ''))}
      ${s.shares ? card('碰到停損約虧', `${fmtInt(s.lossAtStop)} 元`, `單筆上限 ${fmtInt(s.maxLoss)} 元`, 'down') + card('到目標約賺', `${fmtInt(s.win)} 元`, `已扣手續費 ${ps.discount * 10} 折與稅`, 'up') : ''}
    </div>
    ${warnings.length ? `<ul class="plan-warn">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`;
}
