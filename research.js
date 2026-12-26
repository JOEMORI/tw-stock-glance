// 5.5.0 的「投資研究」拆回各頁。舊的書籤和通知連到這裡，直接轉過去
{ const [k, id] = location.hash.slice(1).split('/'), ok = /^\d{4,6}[A-Z]?$/.test(id || '') ? id : ''; location.replace({ chain: 'radar.html#cycle', funds: `etf.html${ok ? `#one=${ok}` : ''}`, timeline: ok ? `dashboard.html#${ok}/news` : 'dashboard.html', screens: 'radar.html#pick=sub', journal: 'plan.html#review' }[k] || 'plan.html#risk'); }
