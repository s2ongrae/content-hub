/**
 * js/reviewCheck.js — 승인·검수 화면이 같이 쓰는 원고 판정 (2026-12-29)
 *
 * 왜 있나: 빠른 승인이 원고를 보여 주지 않은 채 늘 88점을 서버에 보냈다. 80점 기준이 있으나 마나였다.
 *  - 블로그 글: '발행 전 글 점검'과 같은 js/blogLint.js 로 매긴 실제 점수를 쓴다.
 *  - 영상 대본: 기계가 볼 수 없는 항목이라 사람이 확인 칸을 눌러 점수를 만든다.
 *  - 본문이 없거나 빈칸 [ ] 이 남아 있으면 점수와 상관없이 넘기지 않는다(CLAUDE.md §3).
 * 글은 고치지 않는다. AI 의견도 읽을거리일 뿐 점수에 넣지 않는다.
 */

import { lintBlog } from './blogLint.js?v=20261127c';
import { blogBodyOf, photoCountOf } from './lintView.js?v=20261229a';
import { draftTextOf } from './draftView.js?v=20261229a';

export const PASS_SCORE = 80;

/** 영상(쇼츠·릴스·클립) 대본용 확인 칸 — 합계 100. 근거: docs/rules/content.md · daejeon-content 스킬 §2·§3 */
export const VIDEO_CHECKLIST = [
  { id: 'hook', label: '첫 2초에 커버 문구가 바로 나온다(인사·로고 없이)', w: 20 },
  { id: 'numbers', label: '커버와 첫 자막의 숫자가 같다(숫자가 없으면 체크)', w: 15 },
  { id: 'fact', label: '가격·시간·상호가 사실과 맞다', w: 20 },
  { id: 'track', label: '이 채널 소재와 말투가 맞다', w: 15 },
  { id: 'disclosure', label: '광고·AI 사용 표시를 확인했다(해당 없으면 체크)', w: 10 },
  { id: 'human', label: '내가 직접 읽고 판단했다', w: 20 }
];

/** 채워야 할 빈칸 수 — 본문 속 `[ ]` 와 `[채우기]` 만 센다. */
export function countSlots(text) {
  return (String(text || '').match(/\[(?:\s*|\s*채우기\s*)\]/g) || []).length;
}

export function reviewChannelOf(item) {
  return item && (item.brand === 'ppiyak_kimmary' || item.blog_status === 'SKIPPED') ? 'youtube_shorts' : 'naver_blog';
}

/** 카드 원고를 판정한다. blockers 가 비어야 승인할 수 있다(영상은 확인 칸 점수가 더 필요하다). */
export function evaluateReview(item, payload, rules) {
  const p = (payload && typeof payload === 'object') ? payload : {};
  const channel = reviewChannelOf(item);
  const isBlog = channel === 'naver_blog';
  const doc = (p.blog && typeof p.blog === 'object') ? p.blog : {};
  const body = isBlog ? blogBodyOf(doc) : draftTextOf(Object.assign({}, p, { blog: null }));
  const title = String((isBlog && doc.title) || item.blog_title || '').trim();
  const out = {
    kind: isBlog ? 'blog' : 'video', channel, title, body,
    chars: Array.from(body.trim()).length,
    slots: countSlots(title + '\n' + body),
    score: null, fixes: [], blockers: [], lint: null,
    lastReject: String(p.reject_reason || '').trim()
  };
  if (!body.trim()) {
    out.blockers.push(isBlog ? '블로그 본문이 비어 있어요' : '영상 대본이 비어 있어요');
    return out;
  }
  if (out.slots) out.blockers.push('채워야 할 빈칸이 ' + out.slots + '곳 남았어요');
  if (!isBlog) return out;

  const photos = photoCountOf(p);
  const r = lintBlog({
    title, body, keywords: item.target_keywords || '', tags: doc.hashtags,
    photoCount: photos == null ? undefined : photos
  }, rules);
  out.lint = r;
  out.score = r.score;
  out.fixes = r.items.filter((i) => i.state === 'warn').map((i) => ({ label: i.label, note: i.note || i.fix }));
  if (r.score < PASS_SCORE) out.blockers.push('점수 ' + r.score + '점 — ' + PASS_SCORE + '점이 넘어야 해요');
  if (r.hold) out.blockers.push('AI가 쓴 티가 나요: ' + (r.holdReasons || []).join(' · '));
  r.items.filter((i) => i.policy && i.state === 'warn').forEach((i) => out.blockers.push(i.label + ' — ' + i.value));
  return out;
}

/** 확인 칸 점수 */
export function checklistScore(list, checked) {
  return list.reduce((sum, c) => sum + (checked && checked[c.id] === true ? c.w : 0), 0);
}

/** 서버 기록용 항목 — 블로그는 점검 결과, 영상은 누른 확인 칸 */
export function reviewItems(review, checked) {
  const out = {};
  if (review.kind === 'video') VIDEO_CHECKLIST.forEach((c) => { out[c.id] = !!(checked && checked[c.id]); });
  else if (review.lint) review.lint.items.forEach((i) => { out[i.id] = i.state; });
  return out;
}

/** 검수 화면에서 기계가 대신 볼 수 있는 칸. 사람이 다시 끌 수 있다. */
export function autoChecks(review) {
  if (!review || !review.lint) return {};
  const r = review.lint;
  const kw = (r.aiTone && r.aiTone.keywords) || {};
  return {
    ai: !r.hold && !((r.aiTone && r.aiTone.count) > 0),
    keyword: kw.state === 'pass',
    disclosure: !r.items.some((i) => i.policy && i.state === 'warn')
  };
}

/* ───────────── 화면 조각 (textContent 전용) ───────────── */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/**
 * 원고 전문 + 고칠 것. 길면 접어 두지 않고 상자 안에서 넘겨 읽는다.
 * 못 넘기는 이유는 글보다 위에 둔다 — 폰에서 글 아래로 내려가야 보이면 버튼이 왜 꺼졌는지 모른다.
 * opts.byChecklist: 체크리스트로 점수를 매기는 화면이면 글 점검 점수를 '막는 이유'로 적지 않는다.
 */
export function manuscriptView(review, opts = {}) {
  const box = el('section', 'rv');
  if (review.lastReject) box.appendChild(el('p', 'rv-last', '지난번 고칠 점: ' + review.lastReject));
  const why = review.blockers.filter((b) => !(opts.byChecklist && b.indexOf('점수 ') === 0));
  if (why.length) {
    const list = el('ul', 'rv-block');
    why.forEach((b) => list.appendChild(el('li', null, b)));
    box.appendChild(list);
  }
  if (review.body.trim()) {
    box.appendChild(el('p', 'rv-head', (review.kind === 'blog' ? '블로그 글' : '영상 대본') + ' · ' + review.chars.toLocaleString('ko-KR') + '자'));
    const text = el('div', 'rv-text');
    text.setAttribute('tabindex', '0');
    text.setAttribute('role', 'region');
    text.setAttribute('aria-label', '원고 전문');
    review.body.trim().split(/\n{2,}/).forEach((para) => text.appendChild(el('p', null, para)));
    box.appendChild(text);
  }
  if (review.fixes.length) {
    const more = el('details', 'rv-fix');
    more.appendChild(el('summary', null, '고치면 좋은 곳 ' + review.fixes.length + '개'));
    const list = el('ul');
    review.fixes.forEach((f) => list.appendChild(el('li', null, f.label + (f.note ? ' — ' + f.note : ''))));
    more.appendChild(list);
    box.appendChild(more);
  }
  return box;
}

const AI_SKIP_TEXT = {
  SKIPPED_NO_API_KEY: '서버에 무료 AI 열쇠가 없어서 의견을 받지 못했어요.',
  SKIPPED_NO_BILLING_ACK: '이번 달 무료 사용 확인이 안 되어 AI를 부르지 않았어요.',
  SKIPPED_429: '오늘 쓸 수 있는 무료 AI를 다 썼어요. 내일 다시 눌러 주세요.',
  RATE_LIMITED: 'AI가 잠깐 바빠요. 1분 뒤에 다시 눌러 주세요.',
  BLOCKED_PII: '원고에 개인정보로 보이는 글자가 있어 AI에 보내지 않았어요.'
};

/** [AI 의견 받기] — 누를 때만 부른다. 원고를 고치지 않고 점수에도 넣지 않는다. */
export function aiOpinionBox(run, friendly) {
  const box = el('section', 'rv-ai');
  const btn = el('button', 'ghost-btn sm', 'AI 의견 받기');
  btn.type = 'button';
  const out = el('div', 'rv-ai-out');
  out.setAttribute('aria-live', 'polite');
  box.appendChild(btn);
  box.appendChild(out);
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = '읽는 중…';
    out.replaceChildren();
    try {
      const res = await run();
      const d = (res && res.data) || {};
      if (d.status !== 'OK') {
        out.appendChild(el('p', 'hint', AI_SKIP_TEXT[d.status] || 'AI 의견을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.'));
      } else {
        if (d.verdict) out.appendChild(el('p', 'rv-ai-line', d.verdict));
        [['좋은 점', d.good], ['약한 점', d.weak], ['확인할 사실', d.verify]].forEach((pair) => {
          if (!Array.isArray(pair[1]) || !pair[1].length) return;
          out.appendChild(el('b', null, pair[0]));
          const ul = el('ul');
          pair[1].forEach((t) => ul.appendChild(el('li', null, t)));
          out.appendChild(ul);
        });
        out.appendChild(el('p', 'hint', 'AI 의견은 참고용이에요. 점수에는 들어가지 않습니다.'));
      }
    } catch (err) {
      out.appendChild(el('p', 'hint', friendly(err)));
    } finally {
      btn.disabled = false;
      btn.textContent = 'AI 의견 받기';
    }
  });
  return box;
}
