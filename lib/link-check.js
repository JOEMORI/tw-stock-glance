// 族群關係用七年資料檢查的結果。LINK_CHECK 由 scripts/check-links.mjs --write 產生，不要手改數字。
// same：每週超額報酬的相關；v：lead 有先後、hint 有一點跡象、none 看不出先後、few 資料太少；
// in：哪一種期間；after：上游最強的三成時間之後，下游的超額報酬比平常多幾個百分點；
// rev：營收有沒有先後（lead、hint、none、few）；revR：上游這一季和下游下一季的等級偏相關
export const LINK_CHECK = {
  ...{"from":"2019-07-15","to":"2026-12-15","months":89,"lead":0,"hint":4,"total":31,"revFrom":"2018-12","revTo":"2026-11","revLead":1,"revHint":5},
  links: {
    "AI 伺服器>散熱": {"same":0.38,"v":"hint","in":"一個月","after":3.1,"times":27,"rev":"none"},
    "AI 伺服器>PCB / CCL": {"same":0.16,"v":"hint","in":"一個月","after":2.4,"times":27,"rev":"none"},
    "AI 伺服器>矽光子 / CPO": {"same":0.12,"v":"none","rev":"none"},
    "AI 伺服器>網通": {"same":0.17,"v":"none","rev":"none"},
    "AI 伺服器>被動元件": {"same":0.01,"v":"hint","in":"一個月","after":4,"times":25,"rev":"none"},
    "AI 伺服器>重電": {"same":0.08,"v":"none","rev":"none"},
    "AI 伺服器>記憶體": {"same":0.09,"v":"none","rev":"none"},
    "AI 伺服器>航運": {"same":-0.15,"v":"none","rev":"none"},
    "ASIC / IP 設計服務>晶圓代工": {"same":0.09,"v":"none","rev":"none"},
    "ASIC / IP 設計服務>AI 伺服器": {"same":0.11,"v":"none","rev":"hint","revR":0.32},
    "晶圓代工>AI 伺服器": {"same":0.17,"v":"none","rev":"lead","revR":0.62},
    "晶圓代工>封測 / 先進封裝": {"same":0.35,"v":"none","rev":"none"},
    "封測 / 先進封裝>AI 伺服器": {"same":0.25,"v":"none","rev":"hint","revR":0.46},
    "PCB / CCL>封測 / 先進封裝": {"same":0.43,"v":"none","rev":"none"},
    "矽光子 / CPO>封測 / 先進封裝": {"same":0.43,"v":"hint","in":"一個月","after":1.9,"times":26,"rev":"none"},
    "網通>矽光子 / CPO": {"same":0.1,"v":"none","rev":"none"},
    "網通>PCB / CCL": {"same":0,"v":"none","rev":"none"},
    "記憶體>網通": {"same":-0.04,"v":"none","rev":"none"},
    "記憶體>手機零組件": {"same":0.07,"v":"none","rev":"none"},
    "記憶體>封測 / 先進封裝": {"same":0.23,"v":"none","rev":"hint","revR":0.28},
    "手機零組件>被動元件": {"same":0.21,"v":"none","rev":"none"},
    "手機零組件>PCB / CCL": {"same":0.15,"v":"none","rev":"hint","revR":0.34},
    "晶圓代工>半導體材料與設備": {"same":0.37,"v":"none","rev":"hint","revR":0.45},
    "低軌衛星>PCB / CCL": {"same":0.4,"v":"none","rev":"none"},
    "低軌衛星>網通": {"same":0.14,"v":"none","rev":"none"},
    "晶圓代工>機器人": {"same":0.04,"v":"none","rev":"none"},
    "矽光子 / CPO>機器人": {"same":0.1,"v":"none","rev":"none"},
    "重電>晶圓代工": {"same":0.08,"v":"none","rev":"none"},
    "航運>耳機聲學": {"same":-0.12,"v":"few","rev":"none"},
    "金融>營建": {"same":0.66,"v":"none","rev":"none"},
    "營建>金融": {"same":0.66,"v":"none","rev":"none"},
  },
};
// 一條關係的檢查結果，畫面上接在原因後面
const together = (c) => (c >= 0.5 ? '常常同步' : c >= 0.25 ? '有時同步' : c > -0.25 ? '沒什麼關聯' : '方向常相反');
const sp = (n) => (/[A-Za-z]$/.test(n) ? `${n} ` : n); // 英文結尾的族群名後面空一格
export function linkNote(a, b) {
  const x = LINK_CHECK.links[`${a}>${b}`];
  if (!x) return '還沒有用股價檢查過';
  const rev = x.rev === 'lead' ? `營收：${sp(a)}成長加快，${sp(b)}常在下一季跟上，前後兩段時間都成立。` : x.rev === 'hint' ? `營收：${sp(a)}成長加快，${sp(b)}有時在下一季跟上，證據還不夠確定。` : '';
  if (x.v === 'few') return `${rev}股價資料太少，沒辦法檢查。`;
  const tail = x.v === 'none' ? '看不出誰先動' : `${sp(a)}最強的時候，${sp(b)}接下來${x.in}比平常多贏大盤 ${x.after.toFixed(1)} 個百分點，${x.v === 'lead' ? '前後兩段時間都成立' : '但證據還不夠確定'}`;
  return `${rev}股價：強弱${together(x.same)}（相關 ${x.same.toFixed(2).replace('-', '−')}），${tail}。`;
}
// 關係圖旁邊的一句話：七年資料看得到先後的才寫，看不出來的回傳空字串
export function linkShort(a, b) {
  const x = LINK_CHECK.links[`${a}>${b}`];
  if (!x) return '';
  return [x.rev === 'lead' ? '營收常在下一季跟上' : x.rev === 'hint' ? '營收有一點跡象' : '', x.v === 'lead' ? '股價常晚一步跟上' : x.v === 'hint' ? '股價有一點跡象' : ''].filter(Boolean).join('，');
}
// 圖解最下面的說明
export function linkSummary() {
  const c = LINK_CHECK, y = (d) => d?.slice(0, 7).replace('-', '/'), n = (l, h) => `${l ? `${l} 條看得出先後` : '沒有一條能確定誰先動'}，${h} 條有一點跡象`;
  if (!c.total) return '';
  return `族群關係是依產業關係寫的，另外檢查過 ${c.total} 條。股價（${y(c.from)} 到 ${y(c.to)}）${n(c.lead, c.hint)}，所以看到上游轉強，不能直接當成下游會跟漲。${c.revTo ? `營收（${y(c.revFrom)} 到 ${y(c.revTo)}）${n(c.revLead, c.revHint)}。` : ''}成分股用現在的名單回推，過去的強弱會偏高。`;
}
