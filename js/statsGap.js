/**
 * js/statsGap.js — 블로그 로그인 통계(blog_stats_ingest) 공백 감지 · 표본 표기 · 최근 전송 결과 (2026-12-16)
 *
 * 왜: 2026-12-12~15 네이버 로그인이 풀려 4일치 통계가 비었는데, 화면은 오류 없이 '조용히 빈 값'으로 보였다.
 *     빈 날을 0으로 그려 비교하면 거짓 하락이 된다 → 빠진 날은 '없음'으로 두고, 그 사실을 화면에 적는다.
 *
 * 규칙(서버 gas/Blog.gs blogStatsGap_ 와 같다 — 시험이 두 곳을 같은 값으로 고정한다)
 *  · 피클은 매일 새벽 '어제' 하루치를 보낸다 → 정상이면 마지막 수집일(last_day) = 어제.
 *  · 빠진 날 = 어제 − last_day (일). last_day 가 오늘−2일보다 과거면(= 빠진 날 2일 이상) 공백.
 *  · 수집 기록이 한 번도 없으면 'none'(공백으로 본다, 일수는 모름).
 * DOM 을 모른다(노드 시험 대상).
 */

export const GAP_MIN_DAYS = 2;

export function kstDay(offsetDays = 0, nowMs = Date.now()) {
  return new Date(nowMs + 9 * 3600 * 1000 + offsetDays * 86400000).toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  const x = Date.parse(String(a).slice(0, 10) + 'T00:00:00Z');
  const y = Date.parse(String(b).slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(x) || Number.isNaN(y)) return null;
  return Math.round((y - x) / 86400000);
}

function addDays(day, n) {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

/**
 * @param {string} lastDay 마지막으로 통계가 들어온 날(YYYY-MM-DD) — 받은 시각이 아니라 '데이터의 날짜'
 * @param {string} today   오늘(KST)
 * @returns {{state:'ok'|'gap'|'none', missing:number|null, lastDay:string}}
 */
export function statsGap(lastDay, today) {
  const last = String(lastDay || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last)) return { state: 'none', missing: null, lastDay: '' };
  const diff = daysBetween(last, today);
  const missing = diff == null ? null : Math.max(0, diff - 1);
  return { state: missing != null && missing >= GAP_MIN_DAYS ? 'gap' : 'ok', missing, lastDay: last };
}

/** 배지 한 줄. 공백이 아니면 빈 문자열(배지를 그리지 않는다 — 닫기 버튼 없이 데이터가 채워지면 사라진다). */
export function gapBadgeText(g) {
  if (!g || g.state === 'ok') return '';
  if (g.state === 'none') return '통계 공백 · 아직 수집 기록 없음 — 이 기간 비교는 참고용입니다.';
  return '통계 공백 ' + g.missing + '일 · 마지막 수집 ' + g.lastDay + ' — 이 기간 비교는 참고용입니다.';
}

/** [from, to] 안에서 기록이 없는 날 목록. 빠진 날을 0으로 채우지 않고 '없음'으로 센다. */
export function missingDaysIn(days, from, to) {
  const have = new Set((days || []).map((d) => String(d).slice(0, 10)));
  const out = [];
  const n = daysBetween(from, to);
  if (n == null || n < 0) return out;
  for (let i = 0; i <= n; i++) {
    const d = addDays(from, i);
    if (!have.has(d)) out.push(d);
  }
  return out;
}

export function sampleNote(missingCount) {
  return missingCount > 0 ? '표본 ' + missingCount + '일 빠짐' : '';
}

/**
 * 두 기간 비교 — 날짜별 값 맵에서 있는 날만 쓴다. 두 쪽 날 수가 다르면 합이 아니라 '하루 평균'으로 비교한다
 * (빠진 날을 0으로 세면 거짓 하락이 된다). 한쪽이라도 빠진 날이 있으면 shortSample=true.
 * @param {Map<string,number>} byDay
 * @returns {{sum:number|null, days:number, missing:number, pct:number|null, shortSample:boolean, prevDays:number, prevMissing:number}}
 */
export function compareWindows(byDay, cur, prev) {
  const take = (w) => {
    let s = 0, n = 0;
    const len = daysBetween(w.from, w.to) + 1;
    for (let i = 0; i < len; i++) {
      const d = addDays(w.from, i);
      if (byDay.has(d)) { s += Number(byDay.get(d)) || 0; n++; }
    }
    return { s, n, len };
  };
  const a = take(cur), b = take(prev);
  let pct = null;
  if (a.n && b.n) {
    const avgA = a.s / a.n, avgB = b.s / b.n;
    if (avgB > 0) pct = Math.round(((avgA - avgB) / avgB) * 100);
  }
  return {
    sum: a.n ? a.s : null, days: a.n, missing: a.len - a.n,
    prevDays: b.n, prevMissing: b.len - b.n,
    pct, shortSample: (a.len - a.n) > 0 || (b.len - b.n) > 0
  };
}

/** 비교 문장 — 공백이 끼면 '표본 부족' 라벨을 붙인다. */
export function compareText(pct, shortSample, label = '앞 7일보다') {
  if (pct == null) return '';
  return label + ' ' + (pct >= 0 ? '+' : '') + pct + '%' + (shortSample ? ' · 표본 부족' : '');
}

/** 서버가 준 최근 전송 결과(최대 5건) → 화면 한 줄씩. 값·토큰·주소는 서버도 남기지 않는다. */
export function ingestLogRows(log) {
  return (Array.isArray(log) ? log : []).slice(0, 5).map((e) => {
    const at = String((e && e.at) || '').slice(0, 16).replace('T', ' ');
    if (e && e.ok) {
      return { ok: true, at, text: String(e.day || '') + ' 하루치 · ' + (Number(e.rows) || 0) + '건 받음' };
    }
    const code = String((e && e.code) || 'ERR_INTERNAL');
    return { ok: false, at, code, text: '거절 · ' + code };
  });
}
