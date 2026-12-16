/**
 * js/threadsPost.js — 블로그 원고 → 스레드(Threads) 짧은 글 초안 (2026-12-15)
 *
 * 왜: 대전 청년 블로그 글을 스레드에도 한 번 더 알리고 싶다(프로젝트 목표 채널). 스레드는 짧은 글 플랫폼이라
 *   블로그 본문을 그대로 붙이면 잘리고 읽히지 않는다 — 제목 한 줄 + 핵심 몇 줄 + 블로그 링크 + 주제 태그 1개로 줄인다.
 *
 * 규칙(기준일 2026-12-15, 바뀔 수 있음 — Meta 개발자 문서 「Threads Posts」):
 *  · 본문 500자까지(이모지는 UTF-8 바이트로 세지만 여기서는 보수적으로 글자 수로 센다).
 *  · 주제 태그(topic tag)는 글 하나에 1개. 그래서 해시태그를 여러 개 붙이지 않는다.
 *  · 링크는 넣을 수 있다 — 블로그 주소를 마지막 줄에 둔다. 블로그 발행 전이면 자리만 남기고 알린다.
 *
 * 이 저장소의 규칙:
 *  · 대전 청년 트랙만(CLAUDE.md §2 — 김메리는 블로그를 운영하지 않는다). 다른 트랙은 만들지 않는다.
 *  · 팩트 슬롯 `[ ]` 이 남아 있으면 만들지 않는다(확인 안 한 숫자를 퍼뜨리지 않는다).
 *  · 협찬·제공 글이면 맨 앞에 [협찬] 을 붙인다(표기를 끄지 않는다).
 *  · 올리는 건 사람이다 — 이 파일은 글만 만든다(DOM·네트워크 없음, 노드에서 시험).
 */

export const THREADS_MAX = 500;
export const THREADS_LINE_MAX = 60;
export const THREADS_KEY_LINES = 4;
export const THREADS_BRANDS = ['daejeon_youth'];
export const THREADS_LINK_PLACEHOLDER = '(블로그 발행 뒤 여기에 링크를 붙여 주세요)';

const FACT_SLOT_RE = /\[\s*\]/;
const MARKER_LINE_RE = /^\s*\[[^\]]{0,30}\]\s*$/;            // [사진1] · [지도] 같은 자리 표시 줄
const HASH_ONLY_RE = /^\s*(#[^\s#]+\s*)+$/;                  // 해시태그만 있는 줄
const SPONSOR_RE = /(협찬|제공\s*받|원고료|광고\s*포함|유료\s*광고)/;

const len = (s) => Array.from(String(s || '')).length;

function clipLine(s, max) {
  const chars = Array.from(String(s || '').trim());
  if (chars.length <= max) return chars.join('');
  const cut = chars.slice(0, max - 1).join('');
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.·]+$/, '') + '…';
}

/** 주제 태그 1개 — 카드 키워드·블로그 해시태그 중 첫 번째. '#' 와 공백을 뗀다(스레드 주제는 한 덩어리). */
export function topicOf(input) {
  const i = input || {};
  const pool = []
    .concat(Array.isArray(i.hashtags) ? i.hashtags : String(i.hashtags || '').split(/[\s,]+/))
    .concat(String(i.keywords || '').split(','));
  for (const raw of pool) {
    const t = String(raw || '').replace(/^#+/, '').replace(/\s+/g, '').replace(/[^0-9A-Za-z가-힣_]/g, '');
    if (t) return Array.from(t).slice(0, 30).join('');
  }
  return '';
}

/** 본문에서 핵심 줄 고르기 — 자리 표시·해시태그 줄·너무 짧은 줄은 빼고, 문단 첫 문장 위주로. */
export function keyLinesOf(body, max) {
  const out = [];
  const seen = new Set();
  String(body || '').split(/\r?\n/).forEach((line) => {
    if (out.length >= (max || THREADS_KEY_LINES)) return;
    const t = line.replace(/^[\s>*\-•·]+/, '').trim();
    if (!t || MARKER_LINE_RE.test(t) || HASH_ONLY_RE.test(t) || /^https?:\/\//.test(t)) return;
    const first = (t.match(/^.+?[.!?。]|^.+$/) || [t])[0].trim();
    if (len(first) < 8) return;
    const c = clipLine(first, THREADS_LINE_MAX);
    if (seen.has(c)) return;
    seen.add(c);
    out.push(c);
  });
  return out;
}

/**
 * 스레드 글 초안.
 * input: { brand, title, body, blogUrl, hashtags, keywords }
 * 반환: { ok, text?, topic?, chars?, warnings:[], reason? }
 */
export function buildThreadsDraft(input) {
  const i = input || {};
  const warnings = [];
  if (THREADS_BRANDS.indexOf(String(i.brand || '')) < 0) {
    return { ok: false, warnings, reason: '스레드는 대전 청년 트랙만 운영해요(김메리는 블로그가 없어 옮길 글이 없어요).' };
  }
  const body = String(i.body || '');
  const title = String(i.title || '').trim();
  if (!body.trim() && !title) return { ok: false, warnings, reason: '블로그 원고가 아직 없어요 — 원고를 먼저 만들어 주세요.' };
  if (FACT_SLOT_RE.test(body) || FACT_SLOT_RE.test(title)) {
    return { ok: false, warnings, reason: '원고에 빈 팩트 칸 [ ] 이 남아 있어요 — 촬영 날 확인한 값으로 채운 뒤에 만들어요.' };
  }
  const sponsor = SPONSOR_RE.test(body) || SPONSOR_RE.test(title);
  const head = (sponsor ? '[협찬] ' : '') + clipLine(title || keyLinesOf(body, 1)[0] || '', THREADS_LINE_MAX);
  const url = String(i.blogUrl || '').trim();
  const linkOk = /^https:\/\/(m\.)?blog\.naver\.com\//.test(url);
  if (url && !linkOk) warnings.push('블로그 주소가 네이버 블로그(https://blog.naver.com/…) 모양이 아니에요 — 확인해 주세요.');
  if (!url) warnings.push('블로그 링크가 아직 없어요 — 블로그 발행 뒤 링크 자리를 채우고 올려 주세요.');
  const tail = '자세한 건 블로그에 정리해 뒀어요 👉 ' + (url || THREADS_LINK_PLACEHOLDER);
  const topic = topicOf(i);
  if (!topic) warnings.push('주제 태그로 쓸 키워드가 없어요 — 스레드 앱에서 주제를 하나 골라 주세요.');
  if (sponsor) warnings.push('협찬·제공 글이라 맨 앞에 [협찬] 을 붙였어요(지우지 마세요).');

  let lines = keyLinesOf(body, THREADS_KEY_LINES + 1).filter((l) => l !== head.replace(/^\[협찬\] /, ''));
  lines = lines.slice(0, THREADS_KEY_LINES);
  const compose = (ls) => [head, '', ...ls.map((l) => '· ' + l), '', tail].concat(topic ? ['#' + topic] : []).join('\n');
  let text = compose(lines);
  while (len(text) > THREADS_MAX && lines.length) { lines = lines.slice(0, -1); text = compose(lines); }
  if (len(text) > THREADS_MAX) return { ok: false, warnings, reason: '제목·링크만으로 ' + THREADS_MAX + '자를 넘어요 — 제목을 줄여 주세요.' };
  if (!lines.length) warnings.push('본문에서 옮길 핵심 줄을 못 찾았어요 — 한두 줄 직접 보태 주세요.');
  return { ok: true, text, topic, chars: len(text), warnings };
}
