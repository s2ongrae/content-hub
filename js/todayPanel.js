/**
 * js/todayPanel.js — 현황 맨 위 '오늘 할 일' 계산 (2026-12-29)
 * 화면은 app.js 가 그리고, 여기는 무엇을 보여 줄지만 정한다(시험하기 쉽게).
 * '직접 확인' 카드는 위쪽 배너가 이미 알리므로 여기서 또 세지 않는다.
 */

/** @param {(item) => boolean} missingLink 발행했는데 주소 기록이 빈 카드인지 */
export function todayRows(contents, missingLink) {
  const list = Array.isArray(contents) ? contents : [];
  const pick = (fn) => list.filter(fn);
  const rows = [
    { text: '읽고 승인할 원고', items: pick((c) => c.status === 'REVIEW'), hash: '#/approve' },
    { text: '보고 승인할 카드뉴스', items: pick((c) => c.ig_feed_status === 'draft_ready'), hash: '#/approve' },
    { text: '고쳐 쓸 원고', items: pick((c) => c.status === 'EDITING'), col: '검수·수정' },
    { text: '올릴 콘텐츠', items: pick((c) => c.status === 'READY'), col: '발행 준비' },
    { text: '올린 주소를 적을 카드', items: pick((c) => c.status === 'PUBLISHED' && missingLink(c)), col: '일부 발행' }
  ];
  return rows.filter((r) => r.items.length).map((r) => ({
    text: r.text, count: r.items.length, hash: r.hash || '', col: r.col || '',
    /* 한 장뿐이면 칸으로 내려가지 않고 그 카드를 바로 연다 */
    id: !r.hash && r.items.length === 1 ? r.items[0].content_id : ''
  }));
}

/** 밤에 만든 요약 — 어제·오늘 것만 쓴다. 오래된 요약을 오늘 일처럼 보여 주지 않는다. */
export function briefLine(brief, today) {
  if (!brief || brief.found !== true || brief.status !== 'OK') return '';
  const age = (Date.parse(today) - Date.parse(String(brief.day || '').slice(0, 10))) / 86400000;
  if (!(age >= 0 && age <= 1)) return '';
  return String(brief.summary_1line || '').trim();
}
