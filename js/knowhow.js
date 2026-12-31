/**
 * js/knowhow.js — 노하우: 이 기기에 적고, 서버와 맞추고, 원고에 쓸 것을 고른다 (2026-12-29)
 *
 *  · 먼저 이 기기에 적는다 — 연결이 없어도 잃지 않는다. 서버(gas/Knowhow.gs)로는 syncKnowhow 가 올린다.
 *  · 서버가 아직 옛 판이면 예전처럼 이 기기에만 남고, 새 판이 배포되면 그때 올라간다.
 *  · 저장 자리는 예전 화면과 같다 — 그동안 적어 둔 것이 그대로 이어진다.
 *  · AI 에게 가는 것은 비결 한 줄(title)뿐이다. 메모·링크는 나만 본다.
 */
import { isDeployGap } from './uiState.js?v=20261126a';

const KEY = 'contenthub.knowhow.v1';
const LAST = 'contenthub.knowhow.last.';   // 마지막으로 서버와 맞춰 본 때(브랜드별)
const SEND = 20;               // 한 번에 올리는 개수
const FRESH_MS = 5 * 60000;    // 제작 화면을 오갈 때마다 서버를 부르지 않는다
const AUTO_PICK = 3;
export const TITLE_MAX = 40;   // gas/Knowhow.gs KNOWHOW_TITLE_MAX_ 와 같은 값
export const MEMO_MAX = 5000;  // gas/Knowhow.gs KNOWHOW_MEMO_MAX_ 와 같은 값
export const USES = [{ id: 'blog', label: '블로그' }, { id: 'video', label: '영상' }, { id: 'feed', label: '카드뉴스' }];

/* ────────────────────────── 이 기기 ────────────────────────── */

const line = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const lines = (v, max) => (Array.isArray(v) ? v : []).map(line).filter(Boolean).slice(0, max);

/** 한 건을 같은 모양으로 맞춘다. 40자가 넘는 예전 제목은 줄이고, 전체 문장은 메모에 남긴다. */
function tidy(raw) {
  const k = raw && typeof raw === 'object' ? raw : {};
  const full = line(k.title);
  const title = full.slice(0, TITLE_MAX).replace(/[\uD800-\uDBFF]$/, '').trim();
  const memo = String(k.memo || '').trim();
  const out = {
    id: String(k.id || ''), brand: String(k.brand || ''), title: title,
    memo: (title === full ? memo : full + (memo ? '\n' + memo : '')).slice(0, MEMO_MAX),
    url: String(k.url || '').trim(), tags: lines(k.tags, 10),
    uses: USES.map((u) => u.id).filter((u) => Array.isArray(k.uses) && k.uses.indexOf(u) >= 0),
    at: String(k.at || '')
  };
  if (k.synced) out.synced = true;     // 서버에 있는 것과 같다
  if (k.deleted) out.deleted = true;   // 지웠지만 서버에 아직 못 알린 것
  return out;
}

function readAll() {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY));
    return Array.isArray(list) ? list.map(tidy).filter((k) => k.id) : [];
  } catch (e) { return []; }
}

function writeAll(list) {
  window.localStorage.setItem(KEY, JSON.stringify(list));
}

/** 이 브랜드의 노하우 — 최신순 */
export function readKnowhow(brand) {
  return readAll().filter((k) => k.brand === brand && !k.deleted).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** 새로 적거나(id 없음) 고친다(id 있음). */
export function saveKnowhow(brand, note) {
  const n = note || {};
  const saved = tidy(Object.assign({}, n, {
    id: n.id || 'KH-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    brand: brand, at: n.at || new Date().toISOString(), synced: false, deleted: false
  }));
  writeAll([saved].concat(readAll().filter((k) => k.id !== saved.id)));
  return saved;
}

/** 지운다. 서버에 알릴 때까지 '지움' 표시만 남긴다. */
export function removeKnowhow(brand, id) {
  writeAll(readAll().map((k) => (k.id === id && k.brand === brand ? { id: k.id, brand: k.brand, deleted: true } : k)));
}

/* ────────────────────────── 서버와 맞추기 ────────────────────────── */

const forServer = (k) => (k.deleted ? { id: k.id, deleted: true }
  : { id: k.id, title: k.title, memo: k.memo, url: k.url, tags: k.tags, uses: k.uses, at: k.at });

const queue = {};

/**
 * 이 기기에서 바뀐 것을 올리고, 서버 목록을 받아 합친다. 던지지 않는다.
 * → { ok:true } | { ok:false, gap: 서버가 아직 옛 판인가, err }
 */
export function syncKnowhow(api, brand) {
  try { window.localStorage.setItem(LAST + brand, String(Date.now())); } catch (e) { /* 다음에 또 부를 뿐이다 */ }
  const job = (queue[brand] || Promise.resolve()).then(() => syncOnce(api, brand))
    .then(() => ({ ok: true }), (err) => ({ ok: false, gap: isDeployGap(err), err: err }));
  queue[brand] = job;
  return job;
}

/** 제작 화면용 — 최근에 맞췄으면 다시 부르지 않는다. */
export function refreshKnowhow(api, brand) {
  let last = 0;
  try { last = Number(window.localStorage.getItem(LAST + brand)) || 0; } catch (e) { last = 0; }
  return Date.now() - last < FRESH_MS ? Promise.resolve({ ok: true }) : syncKnowhow(api, brand);
}

async function syncOnce(api, brand) {
  const waiting = readAll().filter((k) => k.brand === brand && !k.synced);
  for (let i = 0; i < waiting.length; i += SEND) {
    const part = waiting.slice(i, i + SEND).map(forServer);
    await api.post('save_knowhow', { brand: brand, items: part });
    const sent = {};
    part.forEach((p) => { sent[p.id] = JSON.stringify(p); });
    // 올리는 사이에 고친 것은 표시하지 않는다 — 다음에 다시 올라간다.
    writeAll(readAll().filter((k) => !(k.deleted && sent[k.id])).map((k) =>
      (sent[k.id] === JSON.stringify(forServer(k)) ? Object.assign(k, { synced: true }) : k)));
  }
  const data = ((await api.post('list_knowhow', { brand: brand })) || {}).data || {};
  const gone = Array.isArray(data.deleted_ids) ? data.deleted_ids : [];
  const fresh = (Array.isArray(data.items) ? data.items : []).map((x) => tidy(Object.assign({}, x, { brand: brand, synced: true })));
  const now = readAll();
  const editing = now.filter((k) => k.brand === brand && !k.synced);
  const taken = editing.map((k) => k.id).concat(fresh.map((k) => k.id), gone);
  // 서버가 지웠다고 하지 않았는데 목록에 없는 것(시트를 백업으로 되돌린 경우)은 버리지 않고 다시 올린다.
  const lost = now.filter((k) => k.brand === brand && k.synced && taken.indexOf(k.id) < 0).map((k) => Object.assign(k, { synced: false }));
  writeAll(editing.concat(fresh.filter((k) => !editing.some((e) => e.id === k.id)), lost, now.filter((k) => k.brand !== brand)));
}

/* ────────────────────────── 원고에 쓸 것 고르기 ────────────────────────── */

/** 이 쓸 곳에 맞는 노하우 — 글에 나온 말(태그)이 있는 것 먼저, 그다음 최신순. */
export function rankKnowhow(notes, use, text) {
  const hits = (k) => k.tags.filter((t) => String(text || '').indexOf(t) >= 0).length;
  return (notes || []).filter((k) => !k.uses.length || k.uses.indexOf(use) >= 0)
    .map((k, i) => ({ k: k, i: i, n: hits(k) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.k);
}

/** 이번 원고에 쓸 노하우. ids 는 사람이 고른 것(빈 목록도 선택이다), 없으면 앞에서부터 3개. */
export function pickKnowhow(notes, opts) {
  const o = opts || {};
  const list = rankKnowhow(notes, o.use, o.text);
  return Array.isArray(o.ids) ? list.filter((k) => o.ids.indexOf(k.id) >= 0) : list.slice(0, AUTO_PICK);
}
