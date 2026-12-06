/**
 * js/tokenMask.js — 연결 열쇠 화면 가림 (2026-12-06)
 *
 * 새 연결 열쇠를 화면에 보여 줄 때 원문을 그대로 그리면 캡처·어깨너머로 새어 나간다.
 * 기본은 가리고, 뒤 4자만 남겨 '복사한 값이 맞는지' 확인할 수 있게 한다.
 *  · 원문은 화면이 아니라 복사 버튼이 들고 있고, 필요한 사람만 [보기]로 펼친다.
 *  · 토큰이 8자 이하면 뒤 4자도 남기지 않는다(짧은 값을 추측할 실마리를 주지 않는다).
 */

const DOT = '•';

export function maskToken(tok) {
  const s = String(tok == null ? '' : tok);
  if (!s) return '';
  if (s.length <= 8) return DOT.repeat(Math.max(4, s.length));
  return DOT.repeat(8) + s.slice(-4);
}
