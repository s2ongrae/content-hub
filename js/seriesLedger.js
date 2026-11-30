/**
 * js/seriesLedger.js — 시리즈 편 번호 발행 대장 (2026-11-30, 피원 Q-20261130-170448-thko)
 *
 * 왜 필요한가
 *  · '대전 청년 추천 꿀템' 은 영상 위쪽에 편 번호 태그(대전 청년 추천 꿀템 #06)를 굽는다.
 *  · 편 번호는 자동 증가가 아니다(사람이 넣는다). 그래서 **어디까지 썼는지**를 한 곳에 적어 두지 않으면
 *    같은 번호를 두 번 쓰거나 번호를 건너뛴다.
 *
 * 이 파일이 하는 일
 *  · seeds/series_ledger_kkultem.json(원본)을 읽어 라운드·편 목록을 만든다.
 *  · 편 하나가 여러 채널에 올라가므로 링크는 `links: { youtube, instagram, clip }` 로 적는다
 *    (2026-11-30 1차 5편 3채널 15건 반영). 채널 표는 LEDGER_CHANNELS 하나만 본다.
 *  · 사람이 화면에서 고친 값(제목·상태·발행일·링크)은 이 기기의 localStorage 에만 덮어 저장한다.
 *    → 시트·Drive 에 쓰지 않는다(원본 시드는 건드리지 않는다). 기기를 바꾸면 원본 값이 보인다.
 *  · 다음 편 번호·발행 편수·남은 편수를 계산한다(화면·시험이 같은 함수를 본다).
 *
 * 지키는 선
 *  · 없는 값을 지어내지 않는다 — 확인하지 않은 제목·링크·발행일은 빈 칸으로 둔다.
 *  · 상태 이름은 아래 LEDGER_STATUS 안의 값만 쓴다(모르는 값은 PLANNED 로 되돌린다).
 *  · 이 파일은 브라우저 모듈이지만 DOM 을 쓰지 않는다(node 시험에서 그대로 import 한다).
 */

export const LEDGER_URL = 'seeds/series_ledger_kkultem.json';
export const LEDGER_KEY = 'contenthub.series_ledger.v1';

/** 대장 상태 — 화면 칩·시험이 같은 표를 본다. */
export const LEDGER_STATUS = [
  { id: 'PLANNED', label: '계획' },
  { id: 'SHOOTING', label: '촬영 중' },
  { id: 'EDITING', label: '편집 중' },
  { id: 'READY', label: '업로드 준비' },
  { id: 'UPLOADING', label: '올리는 중' },
  { id: 'PUBLISHED', label: '발행 완료' },
  { id: 'SKIPPED', label: '건너뜀' }
];
export const LEDGER_STATUS_IDS = LEDGER_STATUS.map((s) => s.id);
export const LEDGER_STATUS_DEFAULT = 'PLANNED';

/**
 * 채널 링크 — 편 하나가 여러 곳에 올라간다(유튜브·인스타·클립).
 * 화면·시험이 같은 표를 본다: 라벨과 그리는 순서를 여기서만 정한다.
 */
export const LEDGER_CHANNELS = [
  { id: 'youtube', label: '유튜브', placeholder: 'https://youtube.com/shorts/…' },
  { id: 'instagram', label: '인스타', placeholder: 'https://www.instagram.com/reel/…' },
  { id: 'clip', label: '클립', placeholder: 'https://naver.me/…' }
];
export const LEDGER_CHANNEL_IDS = LEDGER_CHANNELS.map((c) => c.id);

/** 링크 묶음 정리 — 빈 칸은 빼고 문자열만 남긴다(모르는 채널 키는 그대로 두되 화면은 위 표만 그린다). */
export function normalizeLinks(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(r).forEach((k) => {
    const v = String(r[k] == null ? '' : r[k]).trim();
    if (v) out[k] = v;
  });
  return out;
}

/** 채널 이름 — 모르는 id 는 id 그대로. */
export function channelLabel(id) {
  const hit = LEDGER_CHANNELS.filter((c) => c.id === id)[0];
  return hit ? hit.label : String(id == null ? '' : id);
}

/** 편의 링크 목록 — 화면이 그리는 순서(유튜브·인스타·클립)로, 있는 것만. */
export function episodeLinks(ep) {
  const links = normalizeLinks(ep && ep.links);
  return LEDGER_CHANNELS.filter((c) => links[c.id]).map((c) => ({ channel: c.id, label: c.label, url: links[c.id] }));
}

/** http(s) 링크인지 — 확인한 링크만 적었는지 검사에 쓴다. */
export function isHttpUrl(v) {
  return /^https?:\/\/\S+$/i.test(String(v == null ? '' : v).trim());
}

export function statusLabel(id) {
  const hit = LEDGER_STATUS.filter((s) => s.id === id)[0];
  return hit ? hit.label : LEDGER_STATUS[0].label;
}

export function normalizeStatus(v) {
  const k = String(v == null ? '' : v).trim().toUpperCase();
  return LEDGER_STATUS_IDS.indexOf(k) >= 0 ? k : LEDGER_STATUS_DEFAULT;
}

/** '#06' · '6' · 6 → 6 (숫자가 아니면 null). */
export function parseNo(v) {
  const s = String(v == null ? '' : v).trim().replace(/^#/, '');
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/** 6 → '#06' (두 자리로 채운다. 100 이상은 그대로). */
export function formatNo(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  const r = Math.round(v);
  return '#' + (r < 10 ? '0' + r : String(r));
}

/** 편 하나의 모양을 맞춘다(손상·옛 파일 방어). 모르는 필드는 버리지 않고 그대로 둔다. */
export function normalizeEntry(raw, fallback) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : {};
  const pick = (k) => (r[k] !== undefined ? r[k] : fb[k]);
  const out = {
    no: String(pick('no') == null ? '' : pick('no')).trim(),
    round_ep: Number(pick('round_ep')) > 0 ? Math.round(Number(pick('round_ep'))) : null,
    product: String(pick('product') == null ? '' : pick('product')).trim(),
    title: String(pick('title') == null ? '' : pick('title')).trim(),
    url: String(pick('url') == null ? '' : pick('url')).trim(),
    links: normalizeLinks(pick('links')),
    status: normalizeStatus(pick('status')),
    published_at: String(pick('published_at') == null ? '' : pick('published_at')).trim(),
    note: String(pick('note') == null ? '' : pick('note')).trim()
  };
  const meta = pick('meta');
  if (meta && typeof meta === 'object') out.meta = meta;
  return out;
}

/** 라운드 목록 → 편 평면 목록. 화면·계산이 같은 순서를 본다. */
export function flattenEpisodes(ledger) {
  const out = [];
  const rounds = ledger && Array.isArray(ledger.rounds) ? ledger.rounds : [];
  rounds.forEach((rd) => {
    const episodes = rd && Array.isArray(rd.episodes) ? rd.episodes : [];
    episodes.forEach((ep) => {
      const e = normalizeEntry(ep);
      if (!e.no) return;
      out.push(Object.assign({ round: Number(rd.round) || 0, round_label: String(rd.label || '') }, e));
    });
  });
  return out;
}

/** 대장 검사 — 시험과 화면(읽은 직후)이 같이 본다. */
export function validateLedger(ledger) {
  const errors = [];
  if (!ledger || typeof ledger !== 'object') return { ok: false, errors: ['대장이 객체가 아닙니다'] };
  const meta = ledger.meta || {};
  if (!meta.series_id) errors.push('meta.series_id 가 없습니다');
  if (!Array.isArray(ledger.rounds) || !ledger.rounds.length) errors.push('rounds 가 비어 있습니다');
  const eps = flattenEpisodes(ledger);
  if (!eps.length) errors.push('편이 하나도 없습니다');
  const seen = {};
  const seenLinks = {};
  eps.forEach((e) => {
    if (parseNo(e.no) === null) errors.push('편 번호가 이상합니다: ' + e.no);
    if (seen[e.no]) errors.push('편 번호가 겹칩니다: ' + e.no);
    seen[e.no] = true;
    episodeLinks(e).forEach((L) => {
      if (!isHttpUrl(L.url)) errors.push(e.no + ' ' + L.label + ' 링크가 http(s) 주소가 아닙니다');
      if (seenLinks[L.url]) errors.push('같은 링크가 두 편에 적혀 있습니다: ' + L.url);
      seenLinks[L.url] = true;
    });
  });
  return { ok: errors.length === 0, errors };
}

/** 대장에 새로 적을 번호 — 대장에 적힌 가장 큰 번호 + 1 (없으면 #01). */
export function nextEpisodeNo(ledger) {
  const nums = flattenEpisodes(ledger).map((e) => parseNo(e.no)).filter((n) => n !== null);
  if (!nums.length) return formatNo(1);
  return formatNo(Math.max.apply(null, nums) + 1);
}

/** 아직 만들지 않은 첫 편 — 영상에 넣을 번호는 이것(대장에 미리 적어 둔 편이 있으면 그 번호). */
export const PRODUCE_STATUSES = ['PLANNED', 'SHOOTING', 'EDITING', 'READY'];
export function nextToProduce(ledger) {
  const eps = flattenEpisodes(ledger);
  const hit = eps.filter((e) => PRODUCE_STATUSES.indexOf(e.status) >= 0)[0];
  return hit ? hit.no : nextEpisodeNo(ledger);
}

/** 발행 편수·남은 편수·다음 번호. */
export function ledgerStats(ledger) {
  const eps = flattenEpisodes(ledger);
  const published = eps.filter((e) => e.status === 'PUBLISHED').length;
  const skipped = eps.filter((e) => e.status === 'SKIPPED').length;
  const nextOpen = eps.filter((e) => e.status !== 'PUBLISHED' && e.status !== 'SKIPPED')[0];
  const links = eps.reduce((n, e) => n + episodeLinks(e).length, 0);
  return {
    total: eps.length,
    published: published,
    skipped: skipped,
    links: links,
    open: eps.length - published - skipped,
    next_no: nextEpisodeNo(ledger),          // 새로 적을 번호(대장 끝 + 1)
    next_produce_no: nextToProduce(ledger),  // 영상에 넣을 번호(아직 안 만든 첫 편)
    next_open_no: nextOpen ? nextOpen.no : ''
  };
}

/** 시리즈 태그 문구 — 영상에 굽는 것과 같은 문자열. */
export function seriesTagLine(no, name) {
  const n = parseNo(no);
  const nm = String(name == null ? '대전 청년 추천 꿀템' : name).trim() || '대전 청년 추천 꿀템';
  return nm + (n ? ' ' + formatNo(n) : '');
}

/**
 * 원본 시드 + 사람이 고친 값 합치기.
 * saved: { entries: { '#06': {title,status,...} } } — no 로 찾는다(라운드가 바뀌어도 번호는 그대로).
 */
export function mergeSaved(seed, saved) {
  const src = seed && typeof seed === 'object' ? seed : { meta: {}, rounds: [] };
  const overrides = saved && saved.entries && typeof saved.entries === 'object' ? saved.entries : {};
  const rounds = (Array.isArray(src.rounds) ? src.rounds : []).map((rd) => {
    const episodes = (Array.isArray(rd.episodes) ? rd.episodes : []).map((ep) => {
      const base = normalizeEntry(ep);
      const patch = base.no ? overrides[base.no] : null;
      return patch ? normalizeEntry(patch, base) : base;
    });
    return Object.assign({}, rd, { episodes: episodes });
  });
  return Object.assign({}, src, { rounds: rounds });
}

/** 저장값 읽기 — localStorage 가 없거나 깨졌으면 빈 대장. */
export function readSaved(store) {
  const s = store || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return { entries: {} };
  try {
    const v = JSON.parse(s.getItem(LEDGER_KEY) || '{}');
    if (!v || typeof v !== 'object' || !v.entries || typeof v.entries !== 'object') return { entries: {} };
    return { entries: v.entries };
  } catch (e) {
    return { entries: {} };
  }
}

/** 저장값 쓰기 — 실패(용량·사생활 모드)해도 화면을 멈추지 않는다. */
export function writeSaved(value, store) {
  const s = store || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return false;
  try {
    s.setItem(LEDGER_KEY, JSON.stringify(value || { entries: {} }));
    return true;
  } catch (e) {
    return false;
  }
}

/** 편 하나 고치기 — 저장값을 새로 만들어 돌려준다(화면이 그대로 다시 그린다). */
export function patchEntry(saved, no, patch) {
  const cur = saved && saved.entries ? saved : { entries: {} };
  const key = String(no == null ? '' : no).trim();
  if (!key) return cur;
  const before = cur.entries[key] && typeof cur.entries[key] === 'object' ? cur.entries[key] : {};
  const next = { entries: Object.assign({}, cur.entries) };
  next.entries[key] = Object.assign({}, before, patch || {}, { no: key });
  return next;
}
