// 公司間關係的來源證據：誰說的、哪份文件、原文怎麼寫。只存你登錄的資料，不由模型推測。
// 一筆的意思固定是「relatedId 是 companyId 的〔relation〕」，從另一家公司看時自動對調（客戶 ↔ 供應商）。
// 來自外部 4.0.0 的 supply-graph.js；沿用同一個儲存鍵 companyRelations，它登錄過的資料讀得到。
const clean = (x, n = 500) => String(x ?? '').trim().slice(0, n);
const TW = /^\d{4,6}[A-Z]?$/, US = /^[A-Z][A-Z.\-]{0,9}$/;

// [代號, 名稱, 從對方看的名稱]
export const RELATION_TYPES = [
  ['customer', '客戶', '供應商'], ['supplier', '供應商', '客戶'],
  ['manufacturing', '代工夥伴', '委託代工的公司'], ['technology', '技術合作', '技術合作'],
  ['competitor', '競爭對手', '競爭對手'], ['alternative', '替代供應商', '可能轉單過來的公司'], ['other', '其他關係', '其他關係'],
];
const TYPE = Object.fromEntries(RELATION_TYPES.map(([k, a, b]) => [k, { label: a, inverse: b }]));

export function normalizeEvidence(input = {}) {
  const share = input.revenueShare == null || String(input.revenueShare).trim() === '' ? null : Number(input.revenueShare);
  const row = {
    id: clean(input.id, 100), companyId: clean(input.companyId, 12), relatedId: clean(input.relatedId, 12).toUpperCase(),
    relatedName: clean(input.relatedName, 80), relation: clean(input.relation, 40), product: clean(input.product, 200),
    sourceName: clean(input.sourceName, 120), sourceTitle: clean(input.sourceTitle, 240), sourceUrl: clean(input.sourceUrl, 1000),
    publishedAt: clean(input.publishedAt, 10), excerpt: clean(input.excerpt, 1000), revenueShare: Number.isFinite(share) ? share : null,
    status: input.status === 'verified' ? 'verified' : 'needs-review', verificationNote: clean(input.verificationNote, 500),
    addedAt: clean(input.addedAt, 40) || new Date().toISOString(),
  };
  if (!row.id) row.id = `rel-${row.companyId}-${row.relatedId}-${row.relation}-${row.addedAt}`;
  return row;
}

export function validateEvidence(input = {}) {
  const r = normalizeEvidence(input);
  const errors = [];
  if (!TW.test(r.companyId)) errors.push('本公司代號不正確');
  if (!TW.test(r.relatedId) && !US.test(r.relatedId)) errors.push('對方代號不正確');
  if (r.companyId === r.relatedId) errors.push('不能和自己建立關係');
  if (!TYPE[r.relation]) errors.push('請選擇關係類型');
  if (!r.sourceName || !r.sourceTitle) errors.push('請填來源和文件標題');
  if (!r.excerpt) errors.push('請貼上原文摘錄');
  if (r.sourceUrl && !/^https?:\/\//i.test(r.sourceUrl)) errors.push('來源網址要以 http 開頭');
  if (r.publishedAt && !/^\d{4}-\d{2}-\d{2}$/.test(r.publishedAt)) errors.push('日期格式不正確');
  if (r.revenueShare != null && !(r.revenueShare >= 0 && r.revenueShare <= 100)) errors.push('營收占比要在 0 到 100 之間');
  if (r.status === 'verified' && (!r.sourceUrl || !r.verificationNote)) errors.push('標為已核實時，要有來源網址與核實說明');
  return { valid: !errors.length, errors, value: r };
}

// 從某一家公司看：對方是誰、對方是我的什麼
export function evidenceOf(list, id) {
  return (list || []).filter((r) => r.companyId === id || r.relatedId === id).map((r) => {
    const mine = r.companyId === id, t = TYPE[r.relation] || TYPE.other;
    const other = mine ? r.relatedId : r.companyId;
    // 營收占比是對登錄那家公司說的，換邊看就不成立
    return { ...r, other, kind: TW.test(other) ? 'tw' : 'us', name: mine ? r.relatedName : '', label: mine ? t.label : t.inverse, share: mine ? r.revenueShare : null };
  });
}

export async function loadEvidence() {
  const { companyRelations } = await chrome.storage.local.get('companyRelations');
  return Array.isArray(companyRelations) ? companyRelations.map(normalizeEvidence) : [];
}
export async function saveEvidence(input) {
  const c = validateEvidence(input);
  if (!c.valid) throw new Error(c.errors.join('；'));
  const all = await loadEvidence();
  await chrome.storage.local.set({ companyRelations: [...all.filter((x) => x.id !== c.value.id), c.value].slice(-2000) });
  return c.value;
}
export async function deleteEvidence(id) {
  await chrome.storage.local.set({ companyRelations: (await loadEvidence()).filter((x) => x.id !== id) });
}
