// 時光機的畫面：把一個計畫重播一萬次，加上過去同樣型態的回測（4.6 以前在隔日計畫頁）
import { esc, fmtP, fmtInt, tone } from './format.js';
import { uiScale } from './ui.js';
import { volScale } from './forecast.js';
import { LABEL } from './nextday.js';
import { simulate, history } from './timemachine.js';

const f2 = (v) => (v == null || Number.isNaN(v) ? '–' : Number(v).toFixed(2));
const OUTCOME = { target: '<span class="up">目標</span>', stop: '<span class="down">停損</span>', neither: '到期', no_entry: '<span class="muted">沒觸發</span>' };

// 回傳模擬結果，視窗改大小時可以重畫
export function renderTimeMachine(out, { plan: p, bars, tags = [], spec, costs }) {
  const vs = volScale(bars);
  const r = simulate(bars, p, { costs, volScale: vs });
  if (!r.ok) { out.innerHTML = `<p class="pnote err">${esc(r.error)}</p>`; return null; }
  const h = history(bars, spec, tags.length ? tags : null);
  const sh = r.share, hc = h.counts;
  const pc = (v) => (v * 100).toFixed(1) + '%';
  const card = (k, v, s, cls = '') => `<div class="pcard"><span class="k">${k}</span><span class="v num ${cls}">${v}</span><span class="s num">${s}</span></div>`;
  const histTitle = tags.length ? `過去出現「${tags.map((t) => LABEL[t]).join('、')}」的日子` : '今天沒有型態，改用過去每一個交易日';
  out.innerHTML = `
    <div class="tm-bar" role="img" aria-label="重播結果比例">
      <span class="t" style="width:${sh.target * 100}%"></span><span class="s" style="width:${sh.stop * 100}%"></span>
      <span class="n" style="width:${sh.neither * 100}%"></span><span class="x" style="width:${sh.no_entry * 100}%"></span>
    </div>
    <div class="tm-legend num">
      <span class="up">先到目標 ${pc(sh.target)}</span><span class="down">先到停損 ${pc(sh.stop)}</span>
      <span>持有到期 ${pc(sh.neither)}</span><span class="muted">沒觸發進場 ${pc(sh.no_entry)}</span>
    </div>
    <p class="tm-verdict">${esc(r.verdict.line)}</p>
    ${r.verdict.notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}
    <div class="pcards">
      ${card('平均 R（有進場者）', f2(r.avgR), '扣成本後 ' + f2(r.avgRNet), tone(r.avgR))}
      ${card('平均持有', (r.avgDays ?? 0).toFixed(1) + ' 天', '共 ' + fmtInt(r.triggered) + ' 次進場')}
      ${card('抽樣基礎', r.poolDays + ' 天', fmtInt(r.replays) + ' 次重播・種子 ' + r.seed + (Math.abs(vs - 1) >= 0.05 ? `・依近期波動 ×${vs.toFixed(2)}` : ''))}
    </div>
    <canvas class="tm-fan"></canvas>
    <p class="note">深色帶是 25% 到 75%、淺色帶是 5% 到 95% 的收盤價範圍，中線是中位數。</p>
    <h3>歷史回測：${esc(histTitle)}，套用同一套規則</h3>
    ${h.fired ? `<p class="num">出現 ${h.fired} 次：<span class="up">到目標 ${hc.target}</span>、<span class="down">到停損 ${hc.stop}</span>、持有到期 ${hc.neither}、沒觸發 ${hc.no_entry}${h.avgR != null ? `；平均 R <span class="${tone(h.avgR)}">${f2(h.avgR)}</span>` : ''}</p>
    <div class="tbl-wrap tm-hist-wrap"><table class="tbl num">
      <thead><tr><th class="l">訊號日</th><th class="l">結果</th><th>進場</th><th>出場</th><th>天數</th><th>R</th></tr></thead>
      <tbody>${h.rows.slice().reverse().map((x) => `<tr><td class="l">${esc(x.date)}</td><td class="l">${OUTCOME[x.outcome]}</td><td>${x.entry == null ? '–' : fmtP(x.entry)}</td><td>${x.exit == null ? '–' : fmtP(x.exit)}</td><td>${x.day ?? '–'}</td><td class="${tone(x.R)}">${x.R == null ? '–' : f2(x.R)}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="empty">兩年內沒有出現過同樣的型態</p>'}
    <p class="note">K 線已還原除權息。同一根 K 棒同時碰到停損與目標一律算停損；隔天跳空穿過停損或目標以開盤價出場。法說、財報、重大消息可能造成過去兩年沒出現過的走勢。</p>`;
  drawFan(out.querySelector('.tm-fan'), r.bands, p);
  return r;
}

// 扇形圖（canvas）
export function drawFan(canvas, bands, plan) {
  const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
  const dpr = (window.devicePixelRatio || 1) * uiScale();
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `12px ${getComputedStyle(document.body).fontFamily}`;
  const padR = 64, top = 10, bottom = H - 24;
  const all = bands.flat().concat([plan.stop, plan.target, plan.entry]);
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const n = bands.length - 1;
  const x = (k) => 12 + (k / n) * (W - padR - 24);
  ctx.strokeStyle = '#F3F1EC'; ctx.fillStyle = css('--muted'); ctx.lineWidth = 1; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4, yy = Math.round(y(v)) + 0.5;
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
    ctx.fillText(fmtP(v), W - padR + 6, yy);
  }
  const area = (i0, i1, alpha) => {
    ctx.beginPath();
    bands.forEach((b, k) => (k ? ctx.lineTo(x(k), y(b[i1])) : ctx.moveTo(x(k), y(b[i1]))));
    for (let k = n; k >= 0; k--) ctx.lineTo(x(k), y(bands[k][i0]));
    ctx.closePath(); ctx.globalAlpha = alpha; ctx.fillStyle = css('--ma2'); ctx.fill(); ctx.globalAlpha = 1;
  };
  area(0, 4, 0.12); area(1, 3, 0.24);
  ctx.strokeStyle = css('--ma2'); ctx.lineWidth = 2; ctx.beginPath();
  bands.forEach((b, k) => (k ? ctx.lineTo(x(k), y(b[2])) : ctx.moveTo(x(k), y(b[2]))));
  ctx.stroke();
  const hline = (v, color, label) => {
    ctx.save(); ctx.strokeStyle = color; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, Math.round(y(v)) + 0.5); ctx.lineTo(W - padR, Math.round(y(v)) + 0.5); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = color; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.fillText(`${label} ${fmtP(v)}`, W - padR - 4, y(v) - 2); ctx.restore();
  };
  hline(plan.target, css('--up'), '目標'); hline(plan.entry, css('--ma2'), '買點'); hline(plan.stop, css('--down'), '停損');
  ctx.fillStyle = css('--muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((W - padR) / 64)))); // 天數多時隔幾天標一次，字才不會疊在一起
  for (let k = 0; k <= n; k += step) ctx.fillText(k ? `第 ${k} 天` : '今天', x(k), H - 6);
}
