/**
 * js/partners.js — 파트너스(어필리에이트) 등록부 로더 + 채널×프로그램 판정 (2026-12-08)
 *
 * 이 파일이 하는 일
 *   ① `seeds/partners_v1.json` 을 읽는다(로더). 값의 단일 출처는 그 시드 하나다.
 *   ② **채널 × 프로그램** 조합이 지금 쓸 수 있는지 판정한다(`judgeChannelProgram`).
 *      레이 님 2026-12-08 승인 기본값 — **쿠팡은 유튜브·클립·인스타만, 네이버 블로그는 쇼핑커넥트만.**
 *   ③ 대가성 문구를 프로그램별로 돌려준다(`noticeFor`). 공식 문장은 기존 상수에서 그대로 가져온다
 *      (`productShorts.SC_NOTICE_CLIP`·`AFFILIATE_NOTICE`, `blogCompliance.DISCLOSURE_TEXT`) — 문구를 두 곳에 적지 않는다.
 *   ④ 발행 직전 3조건(채널 허용 · 대가성 문구 · 추적 링크)을 한 번에 본다(`partnerGate`).
 *
 * 지키는 것
 *   · **모르는 값은 위험한 쪽으로** — 모르는 조합·확인 못 한 정책은 `review`(=확인 전 막음)다. 통과시키지 않는다.
 *   · 대가성 문구는 **변형 금지**. 공식 문장이 있는 프로그램은 그 문장 하나만(여러 문구를 겹쳐 넣지 않는다).
 *   · 이 파일은 순수 판정만 한다(저장·발행·네트월크 쓰기 없음). 링크 발급과 발행은 사람 몫.
 *
 * 화면 배선은 다음 단계다(카드 `studio.partner` 블록 · 보드 필터). 이번에는 등록부·판정·시험까지만.
 */

import { SC_NOTICE_CLIP, AFFILIATE_NOTICE } from './productShorts.js?v=20261129a';
import { DISCLOSURE_TEXT } from './blogCompliance.js?v=20261124b';

export const SEED_URL = 'seeds/partners_v1.json';

/** 대가성 문구 사전 — 열쇠만 시드에 적고 문장은 여기 한 곳에 둔다. */
export const NOTICES = {
  naver_sc: {
    label: '네이버 쇼핑커넥트',
    text: SC_NOTICE_CLIP,
    official: true,
    position: '본문 첫 부분 / 클립은 첫 번째 고정댓글',
    rule: '공식 지정 문장 — 한 글자도 바꾸지 않는다'
  },
  coupang: {
    label: '쿠팡 파트너스',
    text: '이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.',
    official: false,
    position: '제목 또는 본문 첫 부분(유튜브는 제목·영상 안에도)',
    rule: '권장 문장 — 공정위 추천·보증 지침을 따른다'
  },
  affiliate_generic: {
    label: '일반 제휴',
    text: AFFILIATE_NOTICE,
    official: false,
    position: '본문 첫 부분 또는 캡션 첫 줄',
    rule: '공식 문장이 없는 프로그램(오늘의집·링크프라이스·애드픽)에 쓴다'
  },
  sponsor: {
    label: '협찬·체험단',
    text: DISCLOSURE_TEXT,
    official: false,
    position: '본문 첫 부분',
    rule: '대가를 받고 쓴 글 — 수수료 고지와 다른 종류다'
  },
  clip_sponsor: {
    label: '클립 협찬',
    text: '이 클립은 광고(또는 협찬)의 일환으로 작성되었으며, 구매 시 일정한 대가를 받습니다.',
    official: true,
    position: '클립 본문 첫 부분([광고]/[협찬] 표기와 함께)',
    rule: '네이버 클립팀 안내 문장 — 쇼핑커넥트 태그가 없는 협찬 클립에만'
  }
};

/** 판정 값의 뜻 — 시드 `verdicts` 와 같아야 한다(시험이 대조). */
export const STATUS = {
  ok: { ok: true, label: '쓸 수 있다', note: '' },
  ok_no_challenge: { ok: true, label: '쓸 수 있다', note: '이 태그가 붙으면 #오늘클립챌린지 실적으로는 인정되지 않아요' },
  ok_desc: { ok: true, label: '쓸 수 있다', note: '클립 정보태그는 네이버 상품 전용이에요 — 링크는 설명란·첫 고정댓글에만' },
  ok_profile: { ok: true, label: '쓸 수 있다', note: '인스타는 캡션 링크가 눌리지 않아요 — 링크는 프로필에 두고 캡션에 안내' },
  ok_no_link: { ok: true, label: '쓸 수 있다', note: '이 채널은 외부 링크를 넣지 않아요 — 표기만' },
  review: { ok: false, label: '확인 전에는 안 된다', note: '이 조합의 공식 정책을 아직 확인하지 못했어요' },
  no: { ok: false, label: '안 된다', note: '이 채널에서는 이 프로그램을 쓰지 않아요' }
};

/** 카드에 붙는 채널 키 — track_channels.json 의 이름과 같다. */
export const PARTNER_CHANNELS = ['blog', 'clip', 'shorts', 'reels', 'feed', 'daangn'];

const HEAD400 = (t) => [...String(t || '')].slice(0, 400).join('');
const hostOf = (url) => {
  const s = String(url || '').trim();
  const m = /^https?:\/\/([^/?#]+)/i.exec(s);
  return m ? m[1].toLowerCase() : '';
};

/** 등록부 읽기 — 실패하면 던진다(조용히 빈 표로 넘어가면 판정이 전부 통과처럼 보인다). */
export async function loadPartnersSeed() {
  const res = await fetch(SEED_URL + '?v=1', { cache: 'no-cache' });
  if (!res || !res.ok) throw new Error('파트너스 등록부를 읽지 못했어요(' + (res && res.status) + ')');
  return res.json();
}

/** 시드가 쓸 수 있는 모양인지 — 어긋난 곳을 문장으로 돌려준다(없으면 빈 배열). */
export function seedProblems(seed) {
  const bad = [];
  if (!seed || typeof seed !== 'object') return ['등록부가 비었어요'];
  if (!seed.version) bad.push('version 이 없어요');
  const chans = seed.channels && typeof seed.channels === 'object' ? Object.keys(seed.channels) : [];
  if (!chans.length) bad.push('channels 가 비었어요');
  const progs = seed.programs && typeof seed.programs === 'object' ? Object.keys(seed.programs) : [];
  if (!progs.length) bad.push('programs 가 비었어요');
  for (const c of chans) {
    const rule = seed.channels[c] || {};
    for (const p of (rule.allow || []).concat(rule.deny || [])) if (progs.indexOf(p) < 0) bad.push(c + ' 규칙이 모르는 프로그램을 가리켜요: ' + p);
    if (!STATUS[rule.others || 'review']) bad.push(c + ' 의 others 값이 이상해요: ' + rule.others);
  }
  for (const id of progs) {
    const p = seed.programs[id] || {};
    if (!p.label) bad.push(id + ' 에 label 이 없어요');
    if (!p.notice) bad.push(id + ' 에 notice 가 없어요');
    else if (!NOTICES[p.notice]) bad.push(id + ' 의 notice 열쇠를 모르겠어요: ' + p.notice);
    const byCh = p.notice_by_channel || {};
    for (const c of Object.keys(byCh)) if (!NOTICES[byCh[c]]) bad.push(id + ' 의 ' + c + ' 문구 열쇠를 모르겠어요: ' + byCh[c]);
    for (const c of chans) {
      const v = (p.channels || {})[c];
      if (!v) bad.push(id + ' 에 ' + c + ' 판정이 없어요');
      else if (!STATUS[v]) bad.push(id + ' 의 ' + c + ' 판정값을 모르겠어요: ' + v);
    }
  }
  return bad;
}

/**
 * 채널 × 프로그램 판정.
 * 차례: ① 모르는 프로그램·채널 → 막음 ② 채널 규칙의 금지 → 막음 ③ 프로그램이 적은 값
 *       ④ 채널 규칙의 허용 → 통과 ⑤ 채널 규칙의 나머지(기본은 확인 전 막음)
 * @returns {{ok:boolean, status:string, reason:string, note:string, program:string, program_label:string, channel:string, channel_label:string}}
 */
export function judgeChannelProgram(seed, programId, channelId) {
  const s = seed || {};
  const channels = s.channels || {};
  const programs = s.programs || {};
  const ch = String(channelId || '').trim();
  const pid = String(programId || '').trim();
  const chLabel = (channels[ch] && channels[ch].label) || ch || '?';
  const out = (status, programLabel, reason) => ({
    ok: !!(STATUS[status] && STATUS[status].ok),
    status: STATUS[status] ? status : 'review',
    reason: reason,
    note: (STATUS[status] && STATUS[status].note) || '',
    program: pid,
    program_label: programLabel || pid,
    channel: ch,
    channel_label: chLabel
  });

  if (!programs[pid]) return out('no', pid, '등록부에 없는 프로그램이에요 — 먼저 등록해야 판정할 수 있어요');
  if (!channels[ch]) return out('no', programs[pid].label, '모르는 채널이에요: ' + (ch || '(빈 값)'));
  const program = programs[pid];
  const rule = channels[ch];

  if ((rule.deny || []).indexOf(pid) >= 0) {
    return out('no', program.label, program.label + ' 링크는 ' + chLabel + '에 쓰지 않아요' + (rule.note ? ' — ' + rule.note : ''));
  }
  const stated = (program.channels || {})[ch];
  if (stated) {
    if (!STATUS[stated]) return out('review', program.label, program.label + ' × ' + chLabel + ' — 판정값을 몰라 확인 전에는 막아요');
    return out(stated, program.label, program.label + ' × ' + chLabel + ' — ' + STATUS[stated].label + (STATUS[stated].note ? ' (' + STATUS[stated].note + ')' : ''));
  }
  if ((rule.allow || []).indexOf(pid) >= 0) return out('ok', program.label, program.label + ' × ' + chLabel + ' — 쓸 수 있어요');
  const fallback = rule.others || 'review';
  return out(fallback, program.label, program.label + ' × ' + chLabel + ' — ' + STATUS[fallback].label);
}

/** 대가성 문구 — 채널별 예외(`notice_by_channel`)가 있으면 그 문장. */
export function noticeFor(seed, programId, channelId) {
  const program = ((seed || {}).programs || {})[programId] || null;
  if (!program) return null;
  const byCh = program.notice_by_channel || {};
  const key = byCh[channelId] || program.notice;
  const n = NOTICES[key];
  if (!n) return null;
  return { key: key, label: n.label, text: n.text, position: n.position, official: !!n.official, rule: n.rule };
}

/**
 * 발행 직전 3조건 — ① 채널 허용 ② 대가성 문구 ③ 추적 링크.
 * @param {object} draft {channel, program, text, link}
 * @returns {{ok:boolean, verdict:object, notice:object|null, reasons:string[], warnings:string[]}}
 *   reasons = 막는 이유, warnings = 막지는 않지만 사람이 봐야 하는 것.
 */
export function partnerGate(seed, draft) {
  const d = draft || {};
  const verdict = judgeChannelProgram(seed, d.program, d.channel);
  const notice = noticeFor(seed, d.program, d.channel);
  const program = ((seed || {}).programs || {})[d.program] || null;
  const reasons = [];
  const warnings = [];

  if (!verdict.ok) reasons.push(verdict.reason);

  const text = typeof d.text === 'string' ? d.text : '';
  if (notice) {
    if (!text.trim()) reasons.push('본문이 없어요 — 대가성 문구를 넣을 곳이 없습니다');
    else if (text.indexOf(notice.text) < 0) reasons.push('대가성 문구가 빠졌어요 — "' + notice.text + '" 를 ' + notice.position + '에 넣어 주세요');
    else if (d.channel === 'blog' && HEAD400(text).indexOf(notice.text) < 0) reasons.push('대가성 문구가 뒤에 있어요 — 블로그는 첫 400자(본문 첫 부분)에 있어야 합니다');
  }

  if (program && program.link && program.link.issue !== 'none') {
    const host = hostOf(d.link);
    const hosts = (program.link.hosts || []).map((h) => String(h).toLowerCase());
    if (!host) reasons.push('추적 링크가 없어요 — ' + program.label + ' 화면에서 발급받은 링크를 넣어 주세요');
    else if (!hosts.length) warnings.push('이 프로그램의 추적 링크 주소를 아직 등록하지 못했어요 — 링크가 ' + host + ' 로 시작하는지 눈으로 확인해 주세요');
    else if (hosts.indexOf(host) < 0) warnings.push('상품 페이지 주소로 보여요(' + host + ') — 발급받은 추적 링크(' + hosts.join('·') + ')가 맞는지 확인해 주세요');
  }

  return { ok: reasons.length === 0, verdict: verdict, notice: notice, reasons: reasons, warnings: warnings };
}
