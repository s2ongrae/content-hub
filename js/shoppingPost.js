/**
 * js/shoppingPost.js — 📝 쇼핑커넥트 블로그 글 틀 (2026-12-23)
 *
 * 근거: docs/SHOPPING_POST_v1.md (스레드 @s2._.kkang 글의 쇼핑커넥트 글쓰기 기준 · 공정위 심사지침 2024-12-01 개정)
 *   · 일반 후기와 다른 순서로 쓴다: 고지문 → 구매 고민 → 해결 방법 → 제품 소개 → 장단점 → 추천 대상 → 구매 링크.
 *   · 없는 재료는 지어내지 않고 `[채울 것: …]` 칸으로 남긴다. 칸이 남아 있으면 발행 전 확인에서 막는다.
 *   · 안 써 본 제품은 써 본 것처럼 쓰지 않는다 — 그 사실을 본문에 밝히고, 사용 경험 문장이 있으면 막는다.
 *
 * 순수 계산만 한다(DOM·저장·네트워크 없음). 화면(productView)과 시험이 같이 부른다.
 */

import { normalizeFacts } from './productShorts.js?v=20261129a';
import { blogGate, blogNotice } from './shoppingConnect.js?v=20261223a';
import { rhythmPromptLines } from './blogTone.js?v=20261127c';

/** 글 재료 칸 — 화면이 이 표대로 그린다. slot 은 비었을 때 본문에 남기는 안내. */
export const POST_FIELDS = [
  { key: 'worry', label: '사기 전 고민', placeholder: '예) 좁은 싱크대에 들어갈까?', slot: '이 제품을 찾는 사람이 하는 고민' },
  { key: 'solve', label: '해결 방법·고르는 기준', placeholder: '예) 폭 30cm 이하인지 먼저 재기', slot: '고민을 푸는 방법이나 고르는 기준' },
  { key: 'pros', label: '장점', placeholder: '예) 분리해서 씻을 수 있음', slot: '확인한 장점' },
  { key: 'cons', label: '아쉬운 점', placeholder: '예) 색이 한 가지뿐', slot: '확인한 아쉬운 점' },
  { key: 'fit', label: '맞는 사람', placeholder: '예) 자취방 주방이 좁은 분', slot: '이 제품이 맞는 사람' },
  { key: 'unfit', label: '안 맞는 사람', placeholder: '예) 4인 이상 가족', slot: '이 제품이 안 맞는 사람' },
  { key: 'reviews', label: '구매자 후기 요약', placeholder: '예) 상품 페이지 후기에서 물빠짐 칭찬이 많음', slot: '' }
];
export const POST_FIELD_MAX = 600;
const SLOT_OPEN = '[채울 것: ';
/* 후기를 적지 않았으면 후기를 봤다고 쓰지 않는다. */
const notUsedLine = (hasReviews) => '직접 써 본 제품은 아니고, 상품 정보' + (hasReviews ? '와 구매자 후기' : '') + '를 확인해 정리한 글이에요.';

/** 저장된 값·화면 값을 믿고 쓸 모양으로. used 는 'yes' | 'no' | ''(아직 안 고름). */
export function normalizePost(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = { used: r.used === 'yes' || r.used === 'no' ? r.used : '' };
  POST_FIELDS.forEach((f) => { out[f.key] = String(r[f.key] == null ? '' : r[f.key]).slice(0, POST_FIELD_MAX); });
  return out;
}

const linesOf = (text) => String(text || '').split('\n').map((l) => l.replace(/^\s*[-·•]\s*/, '').trim()).filter(Boolean);
const won = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원';
const bullets = (list) => list.map((l) => '- ' + l).join('\n');

/** 제목에 쓸 상품명 — 길면 앞 낱말만. */
function titleName(name) {
  const words = String(name || '').trim().split(/\s+/);
  let out = words.shift() || '';
  while (words.length && (out + ' ' + words[0]).length <= 18) out += ' ' + words.shift();
  return out.slice(0, 22);
}

/** 제목 후보 — 적은 재료에 있는 것만 약속한다(개수도 실제로 적은 줄 수). */
export function postTitles(facts, post) {
  const f = normalizeFacts(facts);
  const p = normalizePost(post);
  const name = titleName(f.name);
  if (!name) return [];
  const worry = (linesOf(p.worry)[0] || '').slice(0, 24);
  const solve = linesOf(p.solve).length;
  const out = [];
  if (worry) out.push(name + ', ' + worry);
  if (solve > 1) out.push(name + ' 사기 전에 확인할 기준 ' + solve + '가지');
  if (linesOf(p.pros).length && linesOf(p.cons).length) out.push(name + ' 장단점 정리, 맞는 사람과 안 맞는 사람');
  if (p.used === 'yes') out.push(name + ' 직접 써 본 후기와 아쉬운 점');
  if (!out.length) out.push(name + ' 사기 전에 확인할 것');
  return out;
}

/**
 * 블로그 본문 틀. 빈 재료는 칸으로 남기고 missing 에 이름을 돌려준다.
 * @param {object} facts 상품 사실
 * @param {object} post 글 재료(POST_FIELDS + used)
 * @param {{url?:string, tags?:string[]}} [opts]
 * @returns {{text:string, titles:string[], missing:string[]}}
 */
export function buildShoppingPost(facts, post, opts) {
  const f = normalizeFacts(facts);
  const p = normalizePost(post);
  const o = opts || {};
  const url = String(o.url || '').trim();
  const missing = [];
  const listOf = (key) => {
    const field = POST_FIELDS.filter((x) => x.key === key)[0];
    const list = linesOf(p[key]);
    if (list.length) return list;
    missing.push(field.label);
    return [SLOT_OPEN + field.slot + ']'];
  };
  const name = f.name || '이 제품';
  const parts = [blogNotice(url)];

  parts.push(listOf('worry').join('\n'));
  parts.push('고르기 전에 볼 것\n' + bullets(listOf('solve')));

  const intro = ['제품 소개', name];
  if (p.used === 'no') intro.push(notUsedLine(linesOf(p.reviews).length > 0));
  if (!p.used) { missing.push('써 봤는지'); intro.push(SLOT_OPEN + '직접 써 봤는지 여부]'); }
  if (f.key_points.length) intro.push(bullets(f.key_points));
  if (f.price != null) {
    intro.push('- 가격: ' + won(f.price) + (f.discount_pct ? ' (정가 ' + won(f.original_price) + ')' : '') + ', 바뀔 수 있으니 링크에서 다시 확인해 주세요');
  }
  if (f.shipping) intro.push('- 배송: ' + f.shipping);
  parts.push(intro.join('\n'));

  parts.push('좋은 점\n' + bullets(listOf('pros')));
  parts.push('아쉬운 점\n' + bullets(listOf('cons')));
  const reviews = linesOf(p.reviews);
  if (reviews.length) parts.push('구매자 후기에서 확인한 것\n' + bullets(reviews));
  parts.push('이런 분께 맞아요\n' + bullets(listOf('fit')));
  parts.push('이런 분께는 안 맞아요\n' + bullets(listOf('unfit')));
  if (url) parts.push('상품 정보와 지금 가격은 아래 링크에서 확인할 수 있어요\n' + url);
  const tags = (Array.isArray(o.tags) ? o.tags : []).filter(Boolean);
  if (tags.length) parts.push(tags.join(' '));
  return { text: parts.join('\n\n'), titles: postTitles(f, p), missing: missing };
}

/** AI 에 그대로 붙여 넣을 지시문 — 확인한 사실만 주고, 없는 것은 쓰지 말라고 한다. */
export function shoppingPostPrompt(facts, post, opts) {
  const p = normalizePost(post);
  const draft = buildShoppingPost(facts, p, opts);
  const usedRule = p.used === 'yes'
    ? '직접 써 본 제품이다. 단, 아래 재료에 없는 경험은 만들지 않는다.'
    : '직접 써 본 제품이 아니다. 써 본 것처럼 쓰지 말고, 후기 내용은 구매자 후기라고 밝힌다.';
  return [
    '너는 네이버 블로그 쇼핑커넥트 글 편집자다. 아래 [글 틀]을 읽기 좋은 블로그 글로 다듬어라.',
    '',
    '[규칙]',
    '1. 순서를 지킨다: 고지문, 구매 고민, 해결 방법, 제품 소개, 장단점, 추천 대상, 구매 링크.',
    '2. 첫 줄 고지문과 구매 링크 주소는 한 글자도 바꾸지 않는다.',
    '3. ' + usedRule,
    '4. 가격, 할인율, 성분, 수치는 글 틀에 있는 것만 쓴다. 없는 것은 쓰지 않는다.',
    '5. "' + SLOT_OPEN + '…]" 칸은 지어내서 채우지 말고 그대로 둔다.',
    '6. 무조건 좋다고 하지 말고, 읽는 사람이 스스로 고를 수 있게 아쉬운 점과 안 맞는 사람도 남긴다.',
    '7. 제목은 검색해서 들어올 사람의 고민이 드러나게 3개를 따로 제안한다.',
    ...rhythmPromptLines().map((l) => '- ' + String(l).replace(/^[-·]\s*/, '')),
    '',
    '[제목 후보]',
    ...draft.titles.map((t) => '- ' + t),
    '',
    '[글 틀]',
    draft.text
  ].join('\n');
}

const USED_CLAIM_RE = /(써\s*보니|써\s*봤|써\s*본|사용해\s*보니|사용해\s*봤|사용해\s*본|먹어\s*보니|먹어\s*봤|입어\s*보니|입어\s*봤|직접\s*(?:구매|사용|써)|제가\s*(?:쓰는|쓰고|산)|내돈내산)/;
/* 남의 후기를 옮긴 문장·'안 써 봤다'는 문장은 사용 경험 주장이 아니다. */
const NOT_CLAIM_RE = /(후기|구매자|분들|않|아니)/;

/**
 * 완성한 글 점검 — 틀 그대로든 AI 가 다듬은 글이든 같은 기준으로 본다.
 * @returns {{ok:boolean, blockers:string[], warnings:string[]}}
 */
export function checkShoppingPost(text, ctx) {
  const c = ctx || {};
  const f = normalizeFacts(c.facts);
  const p = normalizePost(c.post);
  const t = String(text || '');
  const blockers = blogGate({ url: c.url, text: t }).blockers.slice();
  const warnings = [];
  if (!t.trim()) return { ok: false, blockers: blockers, warnings: warnings };

  const slots = t.split(SLOT_OPEN).length - 1;
  if (slots) blockers.push('아직 채우지 않은 칸이 ' + slots + '개 있습니다 — "' + SLOT_OPEN + '…]" 을 채우거나 그 문단을 지워 주세요');

  if (p.used !== 'yes') {
    const claim = t.split(/\n|(?<=[.!?])\s+/).filter((s) => USED_CLAIM_RE.test(s) && !NOT_CLAIM_RE.test(s))[0];
    if (claim) blockers.push('써 본 제품이라고 고르지 않았는데 써 본 것처럼 쓴 문장이 있습니다: "' + claim.trim().slice(0, 40) + '"');
  }

  const known = [f.price, f.original_price].filter((n) => n != null);
  const odd = (t.match(/\d[\d,]*\s*원/g) || []).filter((m) => known.indexOf(Number(m.replace(/[^\d]/g, ''))) < 0);
  if (odd.length) warnings.push('② 상품 사실에 없는 금액이 있습니다: ' + Array.from(new Set(odd)).slice(0, 3).join(', '));
  const pct = (t.match(/\d+(?:\.\d+)?\s*%/g) || []).filter((m) => parseFloat(m) !== f.discount_pct);
  if (pct.length) warnings.push('확인이 필요한 비율이 있습니다: ' + Array.from(new Set(pct)).slice(0, 3).join(', '));
  return { ok: blockers.length === 0, blockers: blockers, warnings: warnings };
}
