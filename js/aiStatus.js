/**
 * js/aiStatus.js — 무료 AI 가 답을 못 준 이유를 화면 말로 바꾼다 (2026-12-29)
 *
 * 서버(gas/AiReview.gs · gas/IgCardDraft.gs · gas/Knowhow.gs)는 부르지 못해도 오류를 던지지 않고
 * status·code 만 돌려준다. AI 를 쓰는 화면이 늘어도 같은 이유는 같은 말로 보이게 여기 한 곳에 둔다.
 */
const BUSY = 'AI가 잠깐 바빠요. 1분 뒤에 다시 눌러 주세요.';
const USED_UP = '오늘 쓸 수 있는 무료 AI를 다 썼어요. 내일 다시 눌러 주세요.';
const PRIVATE = '글에 개인정보로 보이는 글자가 있어 AI에 보내지 않았어요.';

const TEXT = {
  SKIPPED_NO_API_KEY: '서버에 무료 AI 열쇠가 없어서 AI를 부르지 못했어요.',
  SKIPPED_NO_BILLING_ACK: '이번 달 무료 사용 확인이 안 되어 AI를 부르지 않았어요.',
  SKIPPED_429: USED_UP,
  ERR_GEMINI_QUOTA: USED_UP,
  SKIPPED_BUDGET: USED_UP,
  ERR_IG_CARD_BUDGET: USED_UP,
  RATE_LIMITED: BUSY,
  ERR_GEMINI_RATE: BUSY,
  ERR_BUSY: BUSY,
  BLOCKED_PII: PRIVATE,
  ERR_BLOCKED_PII: PRIVATE
};

export function aiSkipText(code) {
  return TEXT[String(code || '')] || 'AI 답을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.';
}
