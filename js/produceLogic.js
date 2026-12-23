/**
 * js/produceLogic.js — 제작 스텝퍼의 순수 계산(DOM·네트워크 없음, 노드에서 그대로 시험된다)
 *
 * 규격의 원본은 docs/CONTENT_STANDARD_v3.md(표1 클린 마스터·표3 캡컷 7단계)다. 숫자가 어긋나면 그 문서가 우선.
 * 노트북 content_render 오더 계약 v1 과 같은 규칙으로 입력을 검사한다(노트북·GAS 가 각자 한 번 더 검사한다).
 *
 * 2026-11-20: ① 영상 올리기(구글 드라이브 조각 업로드의 계산)와 ③ 컷 목록 → ④ 오더의 cuts 를 더했다.
 * 2026-11-20(2): ④ 오더에 fit(프레이밍)을 더했다 — crop · blur · pad, 비우면 노트북이 원본 방향으로 정한다.
 * 2026-11-20(3): ⑤ 자막(AI 초안 → 사람 확정) · ⑥ 마무리(자막 굽기·BGM·커버) 단계와 그 오더(stage)를 더했다.
 * 2026-11-27: ③ 시각 타임라인 작업공간(A단계) — 컷마다 클립(파일번호)을 고를 수 있다.
 *   저장 모양은 cut_list 의 clip(0부터, inputs 순서) 하나이고, 오더는 지금까지의 cuts [from,to,파일번호] 그대로다(새 키 0).
 *   clip 이 없는 지금까지의 카드는 예전과 글자 하나 다르지 않게 나간다.
 * 영상 바이트를 읽거나 보내는 일은 js/uploadVideo.js 가 한다(여기는 계산만).
 */

import { tcToSec } from './yt/edl.js?v=20261223a';
import { buildTemplateFields, TEMPLATE_IDS } from './videoTemplate.js?v=20261126c';
import { hasDesign, normalizeDesign, defaultDesign, KARAOKE_DEFAULT, KARAOKE_IDS, normalizeKaraoke, KARAOKE_SCALE_DEFAULT } from './designModel.js?v=20261130d';
import { MODES as PLATFORM_MODES, choicePlatform } from './safezone.js?v=20261129b';
import { normalizeQrOverlay } from './shoppingConnect.js?v=20261223a';
import { isDeployGap } from './uiState.js?v=20261126a';

export const CONTENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;   // 첫 글자는 영문·숫자(포털 큐·노트북과 같은 규칙)
export const FILE_RE = /^[A-Za-z0-9가-힣._ -]{1,80}$/;
export const EXT_RE = /\.(mp4|mov|m4v)$/i;
export const MAX_INPUTS = 8;
export const MAX_CUTS = 150;                 // 노트북·GAS 와 같은 값(큐 payload 4000자 한도)
export const MAX_CUT_SPAN_S = 3600;
export const FITS = ['crop', 'blur', 'pad'];  // 프레이밍 — 노트북 lib/render.js · GAS RENDER_FITS 와 같은 값
export const SUB_STYLES = ['auto', 'shorts', 'long'];   // 자막 스타일 — 180초 기준 자동
/* 플랫폼 세이프존 · 어절 카라오케(2026-11-29) — 노트북 lib/safezone.js · lib/karaoke.js · 허브 GAS 와 같은 값.
   칩에서 고른 [올릴 곳]은 오더에 platform 으로, [자막 연출]은 karaoke 로 실린다.
   기본(all · word)은 노트북 기본값과 같아 키를 만들지 않는다 — 칩을 건드리지 않은 카드의 오더는 글자까지 같다. */
export const PLATFORM_DEFAULT = 'all';
export const PLATFORM_CHIPS = ['all', 'reels', 'shorts', 'tiktok', 'clip'];   // 칩 id(클립→all 로 굽는다)
export const KARAOKE_DEFAULT_ID = KARAOKE_DEFAULT;
/* 카라오케 크기 · 목소리 정리(2026-12-15) — 노트북 lib/karaoke.js(karaoke_scale 100~120, 기본 112)·
   lib/voice_chain.js(LEVELS off·light·strong, 기본 light) 와 같은 값. 노트북엔 있었지만 화면에 버튼이 없었다.
   기본값은 싣지 않는다(노트북 기본값과 같아 예전 카드의 오더는 글자까지 같다). */
export const KARAOKE_SCALE_CHOICES = [
  { id: 100, label: '그대로', note: '말하는 어절도 크기는 그대로 — 색만 바뀐다' },
  { id: KARAOKE_SCALE_DEFAULT, label: '기본', note: '말하는 어절을 ' + KARAOKE_SCALE_DEFAULT + '%로 살짝 키운다(지금까지와 같다)' },
  { id: 120, label: '크게', note: '말하는 어절을 120%로 — 한 줄이 짧은 숏폼에서 더 눈에 띈다' }
];
export const KARAOKE_SCALE_MIN = 100;
export const KARAOKE_SCALE_MAX = 120;
export const VOICE_CLEAR_CHOICES = [
  { id: 'light', label: '가볍게', note: '잡음 조금 줄이고 목소리를 또렷하게(기본 — 지금까지와 같다)' },
  { id: 'strong', label: '강하게', note: '바람·차 소리처럼 잡음이 많거나 목소리가 작을 때' },
  { id: 'off', label: '끔', note: '현장음 그대로 — 음악·공연처럼 소리 자체가 내용일 때' }
];
export const VOICE_CLEAR_IDS = VOICE_CLEAR_CHOICES.map((c) => c.id);
export const VOICE_CLEAR_DEFAULT = 'light';
export function normalizeVoiceClear(v) {
  const k = String(v == null ? '' : v).trim().toLowerCase();
  return VOICE_CLEAR_IDS.indexOf(k) >= 0 ? k : VOICE_CLEAR_DEFAULT;
}
export function normalizeKaraokeScale(v) {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !isFinite(n) || n < KARAOKE_SCALE_MIN || n > KARAOKE_SCALE_MAX) return KARAOKE_SCALE_DEFAULT;
  return Math.round(n);
}

/** 칩 id → 오더 platform. 모르는 칩·빈 값은 기본(all). */
export function platformOfChoice(id) {
  return choicePlatform(id);
}
// 첫 프레임 잠금(2026-11-21) — 노트북 lib/framelock.js 와 같은 값. 기본 1프레임(0.04초).
export const FRAME_LOCK_SECONDS = { min: 0.02, max: 0.5, default: 0.04 };
export const FRAME_LOCK_IMAGE_RE = /\.(jpe?g|png|webp)$/i;
/* 자동 줌·모션(2026-11-21) — 노트북 lib/motion.js · 허브 GAS RENDER_MOTIONS · 포털 qqRenderMotionOf_ 와 같은 값.
   기본 auto: 오늘 오더도 클립마다 줌인/줌아웃이 붙고 훅 끝에 펀치 한 번. none 이면 예전과 똑같다. */
export const MOTION_IDS = ['auto', 'dynamic', 'calm', 'none'];
export const MOTION_LABELS = { auto: '자동(추천)', dynamic: '다이나믹', calm: '차분하게', none: '끔' };
export const MOTION_QUALITIES = ['standard', 'high'];
/* 템포 프리셋(2026-11-23) — 노트북 lib/pace.js · 허브 GAS RENDER_PACES 와 같은 값.
   fast: 컷 1.0~1.8초 · 자막 최소 0.6초 · 모션 dynamic · 가로 원본 blur 여백 덜 어둡게.
   standard 는 지금까지와 같은 값이라 오더에 싣지 않는다(큐 글자 절약). */
export const PACE_IDS = ['calm', 'standard', 'fast'];
export const PACE_LABELS = { calm: '차분 (컷 2~4초)', standard: '기본 (컷 1.4~3초)', fast: '긴박 (컷 1~1.8초·쇼츠 몰아치기)' };
export const PACE_NOTES = {
  calm: '한 장면을 오래 보여 주는 설명형. TTS 도 느리다.',
  standard: '지금까지의 기본값. 컷 1.4~3초 · 자막 0.8초부터 · 모션 자동.',
  fast: '1~1.8초 컷 전환 · 자막 0.6초부터 · 모션 다이나믹 · TTS 더 빠르게 · 블러 여백 덜 어둡게. 긴박한 쇼츠용.'
};
/* 완제품(2026-11-20): 자막 번인·내레이션. 큐가 많으면 큐 payload(4,000자)를 넘으므로 40큐까지 인라인,
   그보다 많으면 payload_source:'drive' 로 보내고 노트북이 카드 payload(production)에서 읽는다. */
export const MAX_CUES_INLINE = 40;
export const MAX_PAYLOAD_CHARS = 3800;
export const MAX_CUES = 400;                  // 노트북 상한과 같은 값
const MAX_CUE_TEXT = 200;
/* 스토리 5비트(2026-11-23) — 노트북 lib/story.js 와 같은 값. 자막 배열 4번째가 이 비트다. */
export const STORY_BEATS = ['hook', 'info', 'build', 'climax', 'payoff'];
export const STORY_BEAT_LABELS = { hook: '훅', info: '핵심 정보', build: '빌드업', climax: '클라이맥스', payoff: '한 줄 결론' };

/* 내 육성 녹음(2026-11-23) — 허브 gas/Bgm.gs·Orders.gs · 노트북 lib/voice.js 와 같은 값.
   기본은 'tts' 다. human 일 때만 오더에 voice_mode·voice_file 이 실리고, TTS 화면·오더는 글자 하나 바뀌지 않는다. */
export const VOICE_MODES = ['tts', 'human'];
export const VOICE_EXT_RE = /\.(mp3|m4a|wav)$/i;
export const VOICE_NAME_RE = /^[A-Za-z0-9가-힣][A-Za-z0-9가-힣._ -]{0,79}\.(mp3|m4a|wav)$/i;
export const VOICE_PART_BYTES = 2 * 1024 * 1024;
export const VOICE_MAX_BYTES = 30 * 1024 * 1024;
export const VOICE_MIN_BYTES = 8 * 1024;
export const VOICE_MAX_PARTS = 16;
export const VOICE_OFFSET_LIMIT_MS = 3000;
export const VOICE_CUES_PER_PART = 8;         // 녹음 카드 한 파트 = 8큐(기획 §4-1)
export const VOICE_GAP_S = 1.2;               // 문장 사이 쉼(카드에 그대로 적는다)
export const VOICE_LONG_WARN_S = 60;          // 60초가 넘으면 화면이 한 번 더 물어본다

/* ── 영상 올리기(구글 드라이브) — GAS gas/Upload.gs 와 같은 값 ── */
export const UPLOAD_PART_BYTES = 2 * 1024 * 1024;
export const UPLOAD_MAX_BYTES = 1500 * 1024 * 1024;
export const UPLOAD_MAX_PARTS = 800;
const UPLOAD_NAME_OK = /^[A-Za-z0-9가-힣][A-Za-z0-9가-힣._ -]{0,79}$/;

/** 음량 프로필 — 표1. tpTarget 은 오더에 쓰는 목표, tpMax 는 검수 한도(목표에 여유를 둔다). */
export const PROFILES = {
  captions: { label: '자막만 얹을 때', lufs: -14.0, tol: 0.5, tpMax: -1.8, tpTarget: -2.0 },
  bgm: { label: 'BGM·효과음을 얹을 때', lufs: -16.0, tol: 0.5, tpMax: -2.0, tpTarget: -2.5 }
};

/** 최종본 규격 — 표3 ⑥: 최종 -14.0±0.5 LUFS · TP -1.5 이하. (PROFILES 는 클린 마스터용이라 ① 의 선택 목록에 쓰이므로 따로 둔다) */
export const FINAL_STANDARD = { label: '최종본', lufs: -14.0, tol: 0.5, tpMax: -1.5, tpTarget: -1.8 };

export const BGM_NAME_RE = /^[A-Za-z0-9가-힣][A-Za-z0-9가-힣._ -]{0,79}\.(mp3|wav|m4a|aac)$/i;

/** 트랙별 마무리 값 — 표3 ②④. 키는 brand 값 그대로(트랙 분기는 brand 하나로만). */
export const BRAND_FINISH = {
  daejeon_youth: { font: 'Pretendard Bold', fontFallback: 'Noto Sans KR Bold', color: '#FF7A1A', cpl: 12 },
  ppiyak_kimmary: { font: 'NanumSquareRound ExtraBold', fontFallback: '빙그레체 Bold', color: '#E08A56', cpl: 11 }
};
export function finishOf(brand) { return BRAND_FINISH[brand] || BRAND_FINISH.daejeon_youth; }

/**
 * ⑦ 사람 확인 7가지 — 허브가 이미 만든 것(컷·9:16·음량·자막 굽기·BGM·커버)을 사람이 눈과 귀로 확인한다.
 * 아이디 r1~r7 은 저장값 호환을 위해 그대로 둔다. brand 로 달라지는 칸은 finishOf 로 채운다.
 */
export function reviewSteps(brand, opts) {
  const f = finishOf(brand);
  const human = !!(opts && opts.voiceMode === 'human');
  return [
    { id: 'r1', title: '화면·소리 규격', rule: '⑥ 결과 표에 FAIL 이 없고, 1080×1920 · 30fps · 최종 -14.0±0.5 LUFS · 진짜 피크 -1.5 이하' },
    { id: 'r2', title: '자막 글자 대조', rule: '상호·메뉴·가격·숫자를 영상과 대조했어요(AI 가 그럴듯하게 틀리는 곳). 확인 못 한 숫자는 [채우기]' },
    { id: 'r3', title: '자막 위치·글꼴', rule: '글꼴 ' + f.font + '(없으면 ' + f.fontFallback + ') · 훅은 위쪽, 본문은 아래쪽 안전영역 · 줄당 ' + f.cpl + '자·2줄 · 가장자리에 안 잘림' },
    { id: 'r4', title: '자막 흐름', rule: '말과 자막이 맞게 나오고, 한 줄 읽을 시간이 있어요(1.0초 이상). 강조할 말이 있으면 ' + f.color + ' 로 표시할지 정해요' },
    { id: 'r5', title: 'AI 보조 안내', rule: human
      ? 'AI 가 자막을 만들었다면 마지막 2초 우측 "AI 자막 보조"가 보여요 + 업로드 본문에 "자막: AI 보조" 한 줄. 음성은 내 목소리(육성)라 AI 가 아니에요 — 인스타 AI 표기는 끄고, 클립만 "AI 활용"을 켜요'
      : 'AI 가 자막을 만들었다면 마지막 2초 우측 "AI 자막 보조"가 보여요 + 업로드 본문에 "자막: AI 보조" 한 줄' },
    { id: 'r6', title: 'BGM·소리 균형', rule: '말소리가 BGM 에 묻히지 않아요(현장음 있으면 -24dB, 없으면 -16dB) · 끝 1초 페이드아웃 · 남의 음원을 쓰지 않았어요' },
    { id: 'r7', title: '커버·제목', rule: '커버(1080×1080) 피사체 중앙 · 눈 감음 없음 · 제목 4단어 이내 · 커버 문구와 첫 자막의 숫자가 같아요' }
  ];
}

/** 단계 정의 — 화면 순서. */
export const STEPS = [
  { key: 'material', no: 1, title: '재료' },
  { key: 'plan', no: 2, title: '기획' },
  { key: 'cuts', no: 3, title: '컷 목록' },
  { key: 'render', no: 4, title: '클린 마스터' },
  { key: 'srt', no: 5, title: '자막 (AI 초안 → 사람 확정)' },
  { key: 'make', no: 6, title: '마무리 (자막 굽기·BGM·커버)' },
  { key: 'finish', no: 7, title: '사람 확인' }
];

/** 오더를 보내는 단계 → 상태에 저장하는 오더 칸 이름(진행 상태 표시·폴링이 쓴다). */
export const ORDER_KEY_OF_STEP = { render: 'render', srt: 'order_tr', make: 'order_fin' };

export function defaultMake() { return { burn: true, ai_notice: true, bgm: '', bgm_db: '', cover_t: 1, bgm_credit: '', bgm_cr: false }; }
export function defaultSrt() { return { confirmed: false, skipped: false, ai: true, hash: '', cues: 0, at: '' }; }

export function defaultState() {
  return { v: 1, inputs: [], profile: 'captions', crop_x: '', plan: false, cuts: false, cut_list: [], cut_input: '', srt: defaultSrt(), make: defaultMake(), order_tr: null, order_fin: null, fin_report: null, review: {}, render: null, burn: true, narrate: false, sub_style: 'auto', voice: '', voice_mode: 'tts', voice_file: '', voice_offset_ms: 0, voice_fallback_tts: false, voice_meta: null, template: 'auto', title: '', badge: '', hook: '', hook_sub: '', outro: '', hook_pos: '', hook_hold: '', frame_lock: false, frame_lock_image: '', frame_lock_seconds: '', motion: 'auto', motion_quality: 'standard', pace: 'standard', design: null, platform: 'all', platform_choice: 'all', karaoke: KARAOKE_DEFAULT, karaoke_scale: KARAOKE_SCALE_DEFAULT, voice_clear: VOICE_CLEAR_DEFAULT };
}

/** 저장된 값을 믿지 않고 모양을 다시 맞춘다(손상·옛 버전 방어). */
/** 브랜드 트랙 값을 받는다(2026-11-30) — 워터마크 기본 문구가 트랙 계정이다(A @daejeon_daily · B @m2ow.mari). */
export function normalizeState(raw, brand) {
  const s = defaultState();
  if (!raw || typeof raw !== 'object') return s;
  if (Array.isArray(raw.inputs)) s.inputs = raw.inputs.filter((x) => typeof x === 'string').slice(0, MAX_INPUTS);
  if (raw.profile === 'bgm' || raw.profile === 'captions') s.profile = raw.profile;
  if (raw.crop_x === '' || raw.crop_x == null) s.crop_x = '';
  else if (Number.isFinite(Number(raw.crop_x))) s.crop_x = Number(raw.crop_x);
  s.plan = raw.plan === true;
  s.cuts = raw.cuts === true;
  if (Array.isArray(raw.cut_list)) {
    s.cut_list = raw.cut_list.map((c) => {
      const o = c && typeof c === 'object' ? c : {};
      const row = { type: ['MANUAL', 'DEAD', 'FILLER', 'REPEAT'].indexOf(o.type) >= 0 ? o.type : 'DEAD', from: Number(o.from), to: Number(o.to), on: o.on !== false, text: String(o.text || '').slice(0, 60) };
      // 컷마다 클립(2026-11-27) — 0부터의 파일번호. 없거나 범위 밖이면 키를 만들지 않는다(기본 영상).
      const clip = Number(o.clip);
      if (Number.isInteger(clip) && clip >= 0 && clip < MAX_INPUTS) row.clip = clip;
      return row;
    }).filter((c) => Number.isFinite(c.from) && Number.isFinite(c.to) && c.from >= 0 && c.to > c.from).slice(0, MAX_CUTS);
  }
  if (typeof raw.cut_input === 'string') s.cut_input = raw.cut_input.slice(0, 80);
  s.burn = raw.burn !== false;                       // 자막이 있으면 기본으로 굽는다
  s.narrate = raw.narrate === true;                  // 내레이션은 명시적으로 켜야 한다
  s.sub_style = SUB_STYLES.indexOf(String(raw.sub_style || '')) >= 0 ? String(raw.sub_style) : 'auto';
  s.voice = typeof raw.voice === 'string' && /^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/.test(raw.voice) ? raw.voice : '';
  // 내 육성 녹음(2026-11-23) — 옛 저장값에는 없으므로 비면 tts(기본)로 돈다.
  s.voice_mode = raw.voice_mode === 'human' ? 'human' : 'tts';
  s.voice_file = typeof raw.voice_file === 'string' && VOICE_NAME_RE.test(raw.voice_file) ? raw.voice_file.slice(0, 80) : '';
  s.voice_offset_ms = Number.isFinite(Number(raw.voice_offset_ms)) && Math.round(Number(raw.voice_offset_ms)) === Number(raw.voice_offset_ms) && Math.abs(Number(raw.voice_offset_ms)) <= VOICE_OFFSET_LIMIT_MS ? Number(raw.voice_offset_ms) : 0;
  s.voice_fallback_tts = raw.voice_fallback_tts === true;
  s.voice_meta = (raw.voice_meta && typeof raw.voice_meta === 'object') ? {
    duration_s: Number.isFinite(Number(raw.voice_meta.duration_s)) && Number(raw.voice_meta.duration_s) > 0 ? Math.round(Number(raw.voice_meta.duration_s) * 10) / 10 : null,
    bytes: Number.isFinite(Number(raw.voice_meta.bytes)) && Number(raw.voice_meta.bytes) > 0 ? Math.round(Number(raw.voice_meta.bytes)) : null,
    uploaded_at: String(raw.voice_meta.uploaded_at || '').slice(0, 40)
  } : null;
  // 채널 템플릿(2026-11-21) — 고른 값·문구를 상태에 남겨 새로고침해도 유지한다.
  s.template = TEMPLATE_IDS.indexOf(String(raw.template || '')) >= 0 ? String(raw.template) : 'auto';
  ['title', 'badge', 'hook', 'outro'].forEach((k) => {
    if (typeof raw[k] === 'string') s[k] = raw[k].slice(0, k === 'title' ? 40 : (k === 'badge' ? 14 : (k === 'hook' ? 16 : 24)));
  });
  // 무음 보조 글자(2026-11-21) — 질문 훅 바로 아래 6자 이내.
  if (typeof raw.hook_sub === 'string') s.hook_sub = raw.hook_sub.slice(0, 6);
  // 첫 프레임 잠금 — 켰을 때만 사진·길이를 싣는다(기본 1프레임 0.04초).
  s.frame_lock = raw.frame_lock === true;
  if (typeof raw.frame_lock_image === 'string') s.frame_lock_image = raw.frame_lock_image.slice(0, 80);
  s.frame_lock_seconds = Number.isFinite(Number(raw.frame_lock_seconds)) && Number(raw.frame_lock_seconds) >= FRAME_LOCK_SECONDS.min && Number(raw.frame_lock_seconds) <= FRAME_LOCK_SECONDS.max ? Math.round(Number(raw.frame_lock_seconds) * 100) / 100 : '';
  s.hook_pos = raw.hook_pos === 'center' || raw.hook_pos === 'top' ? raw.hook_pos : '';
  s.hook_hold = typeof raw.hook_hold === 'number' && raw.hook_hold >= 1 && raw.hook_hold <= 4 ? Math.round(raw.hook_hold * 10) / 10 : '';
  // 자동 줌·모션(2026-11-21) — 옛 저장값에는 없으므로 비면 auto(기본값)로 돈다.
  s.motion = MOTION_IDS.indexOf(String(raw.motion || '')) >= 0 ? String(raw.motion) : 'auto';
  s.motion_quality = MOTION_QUALITIES.indexOf(String(raw.motion_quality || '')) >= 0 ? String(raw.motion_quality) : 'standard';
  // 템포(2026-11-23) — 옛 저장값에는 없으므로 비면 standard(지금까지와 같다).
  s.pace = PACE_IDS.indexOf(String(raw.pace || '')) >= 0 ? String(raw.pace) : 'standard';
  // 플랫폼 세이프존·어절 카라오케(2026-11-29) — 옛 저장값에는 없으므로 비면 기본(all · word).
  //   'clip' 칩은 오더 값(all)으로 풀어 저장한다 — 화면이 칩 위치를 되살릴 수 있게 칩 id 로 남긴다.
  const pl = String(raw.platform == null ? '' : raw.platform).trim().toLowerCase();
  s.platform = pl === 'clip' ? 'all' : (PLATFORM_MODES.indexOf(pl) >= 0 ? pl : 'all');
  const plChoice = String(raw.platform_choice == null ? '' : raw.platform_choice).trim().toLowerCase();
  s.platform_choice = PLATFORM_CHIPS.indexOf(plChoice) >= 0 ? plChoice : (PLATFORM_CHIPS.indexOf(pl) >= 0 ? pl : 'all');
  s.karaoke = normalizeKaraoke(raw.karaoke);
  // 카라오케 크기 · 목소리 정리(2026-12-15) — 옛 저장값에는 없으므로 비면 기본(112 · light).
  s.karaoke_scale = normalizeKaraokeScale(raw.karaoke_scale);
  s.voice_clear = normalizeVoiceClear(raw.voice_clear);
  // 글자 디자인·워터마크(2026-11-25) — 기본값(워터마크 ON)과 같으면 null 로 둔다.
  //   null 이면 '기본값'이라는 뜻이고, 렌더는 기본값으로 워터마크를 넣는다(카드 payload 를 키우지 않는다).
  (function () {
    const d = raw.design && typeof raw.design === 'object' ? normalizeDesign(raw.design, brand) : null;
    s.design = d && JSON.stringify(d) !== JSON.stringify(defaultDesign(brand)) ? d : null;
  })();
  if (raw.review && typeof raw.review === 'object') {
    Object.keys(raw.review).forEach((k) => { if (/^r[1-7]$/.test(k)) s.review[k] = raw.review[k] === true; });
  }
  s.render = normOrder(raw.render, true);
  s.order_tr = normOrder(raw.order_tr, false);
  s.order_fin = normOrder(raw.order_fin, false);
  if (raw.fin_report && typeof raw.fin_report === 'object' && !Array.isArray(raw.fin_report)) s.fin_report = raw.fin_report;
  if (raw.srt && typeof raw.srt === 'object') {
    const r = raw.srt;
    s.srt = { confirmed: r.confirmed === true, skipped: r.skipped === true, ai: r.ai !== false, hash: String(r.hash || '').slice(0, 40), cues: Math.max(0, Math.min(500, Math.floor(Number(r.cues)) || 0)), at: String(r.at || '').slice(0, 40) };
    if (s.srt.confirmed) s.srt.skipped = false;
    if (r.stale === true && !s.srt.confirmed) s.srt.stale = true;   // ④를 다시 만들어 확정이 풀린 상태(⑤에 안내)
  }
  if (raw.make && typeof raw.make === 'object') {
    const m = raw.make;
    s.make = { burn: m.burn !== false, ai_notice: m.ai_notice !== false, bgm: String(m.bgm || '').slice(0, 80), bgm_db: '', cover_t: 1, bgm_credit: '', bgm_cr: false };
    // 허브에서 고른 곡의 출처 문구(CC BY 는 영상 설명란에 넣어야 한다) — 곡 이름이 있을 때만 남긴다
    if (s.make.bgm) { s.make.bgm_credit = String(m.bgm_credit || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 500); s.make.bgm_cr = m.bgm_cr === true && !!s.make.bgm_credit; }
    if (m.bgm_db !== '' && m.bgm_db != null && Number.isFinite(Number(m.bgm_db))) s.make.bgm_db = Number(m.bgm_db);
    if (Number.isFinite(Number(m.cover_t)) && Number(m.cover_t) >= 0 && Number(m.cover_t) <= 3600) s.make.cover_t = Number(m.cover_t);
  }
  return s;
}

/** 저장된 오더 칸의 모양을 다시 맞춘다(손상·옛 버전 방어). withReport 는 ④ 의 규격 대조 결과를 함께 지킨다. */
function normOrder(r, withReport) {
  if (!r || typeof r !== 'object') return null;
  const o = {
    order_id: String(r.order_id || '').slice(0, 60),
    status: String(r.status || '').slice(0, 30),
    sent_at: String(r.sent_at || '').slice(0, 40),
    needs_approval: r.needs_approval === true,
    approval_expires_at: String(r.approval_expires_at || '').slice(0, 40),
    note: String(r.note || '').slice(0, 200)
  };
  if (withReport) o.report = (r.report && typeof r.report === 'object') ? r.report : null;
  return o;
}

/** 입력 칸(줄바꿈·쉼표로 나눈 파일 이름) → { names, errors }. 경로·확장자·개수를 여기서 막는다. */
export function parseInputs(text) {
  const errors = [];
  const names = [];
  String(text || '').split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean).forEach((n) => {
    if (names.indexOf(n) >= 0) return;
    if (n.indexOf('..') >= 0 || n[0] === '.') errors.push('"' + n + '" — 점으로 시작하거나 ..이 들어간 이름은 안 돼요');
    else if (!FILE_RE.test(n)) errors.push('"' + n + '" — 파일 이름만 적어 주세요(폴더 경로·특수문자 불가, 80자 이내)');
    else if (!EXT_RE.test(n)) errors.push('"' + n + '" — mp4 · mov · m4v 만 가능해요');
    else names.push(n);
  });
  if (names.length > MAX_INPUTS) errors.push('파일은 ' + MAX_INPUTS + '개까지예요(지금 ' + names.length + '개)');
  return { names: names.slice(0, MAX_INPUTS), errors };
}

/* ── ③ 컷 목록 ── */

/** buildEDL 결과의 컷(타임코드 글자) → 상태에 저장하는 초 단위 목록. 전부 켜진 채로 시작한다. */
export function cutsFromEdl(result) {
  const list = [];
  ((result && result.cuts) || []).forEach((c) => {
    const from = tcToSec(c.from), to = tcToSec(c.to);
    if (from === null || to === null || !(to > from)) return;
    list.push({ type: c.type, from: Math.round(from * 100) / 100, to: Math.round(to * 100) / 100, on: true, text: String(c.text || '').slice(0, 60) });
  });
  return list;
}

/** 켜진 컷의 개수·잘라낼 초·남는 길이(원본 길이를 알 때). */
export function cutSummary(list, sourceSeconds) {
  const on = (list || []).filter((c) => c.on !== false);
  const sec = on.reduce((a, c) => a + (c.to - c.from), 0);
  const out = { count: on.length, seconds: Math.round(sec * 100) / 100, left: null };
  if (Number.isFinite(sourceSeconds) && sourceSeconds > 0) out.left = Math.round((sourceSeconds - sec) * 100) / 100;
  return out;
}

/**
 * 켜진 컷 → 오더에 싣는 짧은 모양. 영상이 하나면 [from,to], 둘 이상이면 [from,to,파일번호].
 *  · 파일번호는 컷마다 고른 clip(③ 타임라인)을 먼저 쓰고, 없으면 예전처럼 cut_input 하나를 쓴다.
 *  · 영상이 여럿인데 어느 영상의 컷인지(컷의 clip 도, cut_input 도) 정하지 못한 컷이 있으면 오류.
 */
export function cutsForOrder(state, inputs) {
  const s = normalizeState(state);
  const on = s.cut_list.filter((c) => c.on !== false);
  if (!on.length) return { ok: true, cuts: [] };
  const names = Array.isArray(inputs) ? inputs : s.inputs;
  if (on.length > MAX_CUTS) return { ok: false, error: '컷은 ' + MAX_CUTS + '곳까지예요(지금 ' + on.length + '곳). 덜 중요한 것을 꺼 주세요.' };
  let dflt = null;
  if (names.length > 1) {
    dflt = names.indexOf(s.cut_input);
    // 컷마다 클립을 골랐으면 cut_input 이 없어도 된다(2026-11-27). 정말 아무것도 못 정한 컷만 막는다.
    const missing = on.some((c) => {
      const idx = Number.isInteger(c.clip) && c.clip >= 0 && c.clip < names.length ? c.clip : null;
      return idx === null && dflt < 0;
    });
    if (missing) return { ok: false, error: '컷이 어느 영상의 것인지 ③에서 골라 주세요(영상이 ' + names.length + '개예요).' };
  } else if (names.length === 0) {
    return { ok: false, error: '컷을 자를 영상이 없어요. ①에서 영상을 먼저 정해 주세요.' };
  }
  const cuts = on.map((c) => {
    const f = Math.round(c.from * 100) / 100, t = Math.round(c.to * 100) / 100;
    if (names.length <= 1) return [f, t];
    const own = Number.isInteger(c.clip) && c.clip >= 0 && c.clip < names.length ? c.clip : null;
    return [f, t, own === null ? dflt : own];
  });
  for (const c of cuts) {
    if (!(c[1] > c[0]) || c[1] - c[0] > MAX_CUT_SPAN_S) return { ok: false, error: '컷 구간이 올바르지 않아요(' + c[0] + '~' + c[1] + '초).' };
  }
  return { ok: true, cuts };
}

/* ── ① 영상 올리기 ── */

/** 드라이브 보관·노트북 inbox 에서 쓸 수 있는 이름으로 바꾼다(허용 밖 글자 → _). 바뀌었는지도 알려 준다. */
export function safeUploadName(name) {
  const orig = String(name || '').trim();
  let n = orig.replace(/[^A-Za-z0-9가-힣._ -]/g, '_').replace(/\.{2,}/g, '_').replace(/^[^A-Za-z0-9가-힣]+/, '');
  const m = n.match(/^(.*?)(\.[A-Za-z0-9]+)?$/);
  let base = (m && m[1]) || '';
  const ext = (m && m[2]) || '';
  if (base.length + ext.length > 80) base = base.slice(0, 80 - ext.length);
  n = base + ext;
  return { name: n, changed: n !== orig };
}

/** 올릴 파일 검사 → { ok, name, renamed, parts, errors }. 이름은 안전한 이름으로 고쳐서 돌려준다. */
export function checkUploadFile(file) {
  const errors = [];
  const f = file || {};
  const fixed = safeUploadName(f.name);
  if (!UPLOAD_NAME_OK.test(fixed.name) || !EXT_RE.test(fixed.name)) errors.push('"' + String(f.name || '').slice(0, 40) + '" — mp4 · mov · m4v 영상만 올릴 수 있어요');
  const size = Number(f.size);
  if (!Number.isFinite(size) || size < 1) errors.push('파일이 비어 있어요');
  else if (size > UPLOAD_MAX_BYTES) errors.push('파일이 너무 커요(' + Math.round(size / 1048576) + 'MB, 최대 ' + Math.round(UPLOAD_MAX_BYTES / 1048576) + 'MB)');
  const parts = Number.isFinite(size) && size > 0 ? Math.ceil(size / UPLOAD_PART_BYTES) : 0;
  if (parts > UPLOAD_MAX_PARTS) errors.push('조각이 너무 많아요');
  return { ok: errors.length === 0, name: fixed.name, renamed: fixed.changed, parts, errors };
}

/** 바이트 수 → '12.3MB' 같은 짧은 글자. */
export function formatBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return '-';
  if (v < 1024 * 1024) return Math.max(1, Math.round(v / 1024)) + 'KB';
  if (v < 1024 * 1024 * 1024) return (v / 1048576).toFixed(1) + 'MB';
  return (v / 1073741824).toFixed(2) + 'GB';
}

/** 자막·내레이션 큐 검사 — [{start,end,text}] 또는 [start,end,text,톤?]. 노트북과 같은 규칙(조금 느슨하게). */
export function normalizeCues(raw, label, opts) {
  const o = opts || {};
  const errors = [];
  const cues = [];
  if (raw === undefined || raw === null || raw === '') return { cues, errors };
  if (!Array.isArray(raw)) { errors.push(label + ' 는 큐 목록이어야 해요'); return { cues, errors }; }
  if (raw.length > MAX_CUES) { errors.push(label + ' 는 ' + MAX_CUES + '큐까지예요(지금 ' + raw.length + '큐)'); return { cues, errors }; }
  raw.forEach((c, i) => {
    let start, end, text, extra;
    if (Array.isArray(c)) { start = Number(c[0]); end = Number(c[1]); text = String(c[2] == null ? '' : c[2]); extra = c[3]; }
    else if (c && typeof c === 'object') { start = Number(c.start); end = Number(c.end); text = String(c.text == null ? '' : c.text); extra = o.tones ? c.tone : c.beat; }
    else { errors.push(label + ' ' + (i + 1) + '번 큐 모양이 올바르지 않아요'); return; }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) { errors.push(label + ' ' + (i + 1) + '번 큐의 시작·끝(초)이 올바르지 않아요'); return; }
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t) { errors.push(label + ' ' + (i + 1) + '번 큐의 문장이 비어 있어요'); return; }
    if (t.length > MAX_CUE_TEXT) { errors.push(label + ' ' + (i + 1) + '번 큐의 문장이 너무 길어요(' + MAX_CUE_TEXT + '자까지)'); return; }
    if (o.tones && extra !== undefined && extra !== null && extra !== '' && o.tones.indexOf(String(extra)) < 0) { errors.push(label + ' ' + (i + 1) + '번 큐의 톤은 ' + o.tones.join(' · ') + ' 중 하나여야 해요'); return; }
    // 자막은 4번째를 비트로 보존한다(2026-11-23) — 렌더·검사가 장면 중계인지 판단하는 데 쓴다.
    const beat = !o.tones && extra !== undefined && extra !== null && STORY_BEATS.indexOf(String(extra)) >= 0 ? String(extra) : '';
    const row = [Math.round(start * 100 + 1e-9) / 100, Math.round(end * 100 + 1e-9) / 100, t];
    if (o.tones && extra) row.push(String(extra));
    else if (beat) row.push(beat);
    cues.push(row);
  });
  return { cues, errors };
}

/** 오더 payload 만들기 — 계약 v1(+ cuts·자막·내레이션). 하나라도 어긋나면 { ok:false, errors }. */
export function buildRenderPayload({ contentId, brand, inputs, profile, cropX, cuts, fit, captions, narration, burnSubtitles, subStyle, narrate, payloadSource, voice, voiceMode, voiceFile, voiceOffsetMs, voiceFallback, template, title, badge, hook, hookSub, outro, hookPos, hookHold, frameLock, frameLockImage, frameLockSeconds, motion, motionQuality, pace, design, platform, karaoke, karaokeScale, voiceClear, qrOverlay }) {
  const errors = [];
  if (!CONTENT_ID_RE.test(String(contentId || ''))) errors.push('콘텐츠 ID 형식이 맞지 않아요(영문·숫자·_·- 40자 이내)');
  if (brand !== 'daejeon_youth' && brand !== 'ppiyak_kimmary') errors.push('트랙을 알 수 없어요');
  const list = Array.isArray(inputs) ? inputs : [];
  if (!list.length) errors.push('영상 파일 이름을 하나 이상 적어 주세요');
  const chk = parseInputs(list.join('\n'));
  errors.push(...chk.errors);
  const prof = profile || 'captions';
  if (!PROFILES[prof]) errors.push('음량 프로필이 올바르지 않아요');
  const payload = { content_id: String(contentId || ''), brand, inputs: chk.names, profile: prof };
  if (cropX !== '' && cropX != null) {
    const n = Number(cropX);
    if (!Number.isFinite(n) || n < 0 || n > 1) errors.push('crop_x 는 0~1 사이 숫자예요(0=왼쪽, 0.5=가운데, 1=오른쪽)');
    else payload.crop_x = n;
  }
  if (fit !== undefined && fit !== null && fit !== '') {
    const f = String(fit).trim().toLowerCase();
    if (FITS.indexOf(f) < 0) errors.push('프레이밍(fit)은 ' + FITS.join(' · ') + ' 중 하나여야 해요');
    else payload.fit = f;
  }
  // 시리즈(2026-11-30) — 풀블리드: 사진/영상이 여백·테두리 없이 화면을 꽉 채운다.
  //   사용자가 프레이밍을 직접 고르면 그 값이 이긴다. 사진으로 만드는 영상은 켄번즈가 이미 꽉 채운다.
  const seriesOn = !!(design && typeof design === 'object' && design.series && design.series.id);
  if (seriesOn && !payload.fit) payload.fit = 'crop';
  if (cuts !== undefined && cuts !== null) {
    if (!Array.isArray(cuts)) errors.push('cuts 는 구간 목록이어야 해요');
    else if (cuts.length > MAX_CUTS) errors.push('컷은 ' + MAX_CUTS + '곳까지예요');
    else {
      cuts.forEach((c, i) => {
        const good = Array.isArray(c) && c.length >= 2 && c.length <= 3 && Number.isFinite(c[0]) && Number.isFinite(c[1]) && c[0] >= 0 && c[1] > c[0] && c[1] - c[0] <= MAX_CUT_SPAN_S
          && (c.length === 2 ? chk.names.length === 1 : (Number.isInteger(c[2]) && c[2] >= 0 && c[2] < chk.names.length));
        if (!good) errors.push('컷 ' + (i + 1) + '번 구간이 올바르지 않아요');
      });
      if (cuts.length && !errors.length) payload.cuts = cuts;
    }
  }
  // ── 완제품 옵션(2026-11-20) — 자막 번인·내레이션 ──
  const cap = normalizeCues(captions, '자막');
  const nar = normalizeCues(narration, '내레이션', { tones: ['hype', 'calm'] });
  errors.push(...cap.errors, ...nar.errors);
  const wantSource = String(payloadSource || '').trim().toLowerCase();
  if (wantSource && ['inline', 'drive'].indexOf(wantSource) < 0) errors.push('payload_source 는 inline · drive 중 하나여야 해요');
  let source = wantSource === 'drive' ? 'drive' : 'inline';
  let sub = String(subStyle || 'auto').trim().toLowerCase();
  if (SUB_STYLES.indexOf(sub) < 0) { errors.push('자막 스타일은 ' + SUB_STYLES.join(' · ') + ' 중 하나여야 해요'); sub = 'auto'; }
  const totalCues = cap.cues.length + nar.cues.length;
  if (source === 'inline' && totalCues > MAX_CUES_INLINE) source = 'drive';   // 40큐가 넘으면 카드에서 읽는다
  // 글자 디자인·워터마크(2026-11-25) — 값은 카드(studio.formats.video.design)에만 있다. 큐는 고정 키로 payload 를 다시 만들므로
  //   디자인을 실으면 조용히 사라진다 → 오더에는 payload_source:'drive' 만 싣고 노트북이 카드에서 읽는다(기획안 §4).
  //   워터마크가 기본 ON 이라 '값이 없어도' designOn 이다. 자막이 없으면 구울 것이 없으니 카드로 보내지 않는다.
  const designOn = hasDesign(design, brand);
  if (designOn && cap.cues.length > 0) source = 'drive';
  if (errors.length) return { ok: false, errors };
  if (source === 'drive') {
    payload.payload_source = 'drive';
    // 디자인·워터마크 때문에 카드로 보내는 경우(자막이 40큐 이내)에는 자막을 함께 실어 둔다.
    //   허브 GAS 가 payload 를 다시 만들 때 drive 면 자막을 떨어뜨리므로(고정 규칙) 실제 큐에는 안 남을 수 있다.
    //   그래도 남겨 두는 이유: GAS 를 거치지 않는 직접/CLI 오더에서는 카드 읽기가 실패해도 자막만으로 렌더가 끝난다.
    //   (허브 경유 오더는 카드 payload 의 production.captions 를 노트북이 읽는다 — 그것이 정상 경로다.)
    if (designOn && totalCues <= MAX_CUES_INLINE) {
      if (cap.cues.length) payload.captions = cap.cues;
      if (nar.cues.length) payload.narration = nar.cues;
    }
  } else {
    if (cap.cues.length) payload.captions = cap.cues;
    if (nar.cues.length) payload.narration = nar.cues;
  }
  if (narrate === true) payload.narrate = true;
  if (voice) payload.voice = String(voice);
  // 내 육성 녹음(2026-11-23) — human 일 때만 싣는다. TTS 오더는 payload 가 지금과 글자까지 같다.
  const vm = String(voiceMode || 'tts').trim().toLowerCase();
  if (VOICE_MODES.indexOf(vm) < 0) errors.push('내레이션 방식은 ' + VOICE_MODES.join(' · ') + ' 중 하나여야 해요');
  if (vm === 'human') {
    const vf = String(voiceFile || '').trim();
    if (!vf) errors.push('내 육성 녹음을 고르셨는데 녹음 파일이 없어요 — ④에서 파일을 올려 주세요');
    else if (!VOICE_NAME_RE.test(vf) || vf.indexOf('..') >= 0) errors.push('녹음 파일 이름이 올바르지 않아요(mp3·m4a·wav 이름만)');
    else payload.voice_mode = 'human';
    if (payload.voice_mode === 'human') {
      payload.voice_file = vf;
      const off = Math.round(Number(!voiceOffsetMs ? 0 : voiceOffsetMs));
      if (!Number.isFinite(off) || Math.abs(off) > VOICE_OFFSET_LIMIT_MS) errors.push('녹음 앞 자를 길이는 ±' + VOICE_OFFSET_LIMIT_MS + 'ms 안이어야 해요');
      else if (off) payload.voice_offset_ms = off;
      if (voiceFallback === true) payload.voice_fallback_tts = true;
    }
  }
  // 채널 시그니처 템플릿 — template 은 'auto' 도 늘 싣는다(노트북이 브랜드 기본을 고른다).
  const tf = buildTemplateFields({ template, title, badge, hook, hook_sub: hookSub, outro, hookPos, hookHold });
  errors.push(...tf.errors);
  if (!tf.ok) return { ok: false, errors };
  if (tf.ok) Object.assign(payload, tf.fields);
  // 첫 프레임 잠금(2026-11-21) — 켰을 때만 싣는다. 사진 이름은 inbox 의 사진(jpg·png·webp)만.
  if (frameLock === true) {
    payload.frame_lock = true;
    const img = String(frameLockImage || '').trim();
    if (img) {
      if (!FRAME_LOCK_IMAGE_RE.test(img) || img.indexOf('..') >= 0) errors.push('첫 프레임 사진은 jpg·png·webp 파일 이름만 적어 주세요(폴더 경로 불가)');
      else payload.frame_lock_image = img;
    }
    if (frameLockSeconds !== '' && frameLockSeconds != null) {
      const n = Number(frameLockSeconds);
      if (!Number.isFinite(n) || n < FRAME_LOCK_SECONDS.min || n > FRAME_LOCK_SECONDS.max) errors.push('첫 프레임 정지 길이는 ' + FRAME_LOCK_SECONDS.min + '~' + FRAME_LOCK_SECONDS.max + '초 사이예요');
      else payload.frame_lock_seconds = Math.round(n * 100) / 100;
    }
  }
  // 자동 줌·모션(2026-11-21) — motion 은 'auto' 도 늘 싣는다(클립별 계획은 노트북이 만든다). none 이면 예전과 똑같다.
  const mo = String(motion || 'auto').trim().toLowerCase();
  if (MOTION_IDS.indexOf(mo) < 0) errors.push('자동 줌은 ' + MOTION_IDS.join(' · ') + ' 중 하나여야 해요');
  else payload.motion = mo;
  const mq = String(motionQuality || 'standard').trim().toLowerCase();
  if (MOTION_QUALITIES.indexOf(mq) < 0) errors.push('모션 화질은 ' + MOTION_QUALITIES.join(' · ') + ' 중 하나여야 해요');
  else if (mq !== 'standard') payload.motion_quality = mq;
  // 템포(2026-11-23) — standard 는 지금까지와 같은 값이라 싣지 않는다(큐 글자 절약).
  const pc = String(pace || 'standard').trim().toLowerCase();
  if (pc && PACE_IDS.indexOf(pc) < 0) errors.push('템포는 ' + PACE_IDS.join(' · ') + ' 중 하나여야 해요');
  else if (pc !== 'standard') payload.pace = pc;
  // 플랫폼 세이프존 · 어절 카라오케(2026-11-29) — 기본값(all · word)은 노트북 기본값과 같아 싣지 않는다.
  //   칩에서 고른 [올릴 곳]은 클립처럼 오더 값이 다른 경우가 있어 platformOfChoice 로 풀어서 검사한다.
  const pf = String(platform == null ? '' : platform).trim().toLowerCase();
  if (pf && PLATFORM_MODES.indexOf(pf) < 0) errors.push('[올릴 곳]은 ' + PLATFORM_MODES.join(' · ') + ' 중 하나여야 해요');
  else if (pf && pf !== PLATFORM_DEFAULT) payload.platform = pf;
  const kr = String(karaoke == null ? '' : karaoke).trim().toLowerCase();
  if (kr && KARAOKE_IDS.indexOf(kr) < 0) errors.push('[자막 연출]은 ' + KARAOKE_IDS.join(' · ') + ' 중 하나여야 해요');
  else if (kr && kr !== KARAOKE_DEFAULT_ID) payload.karaoke = kr;
  // 카라오케 크기 · 목소리 정리(2026-12-15) — 기본(112 · light)은 싣지 않는다. 카라오케를 끄면 크기는 의미가 없어 싣지 않는다.
  if (karaokeScale !== undefined && karaokeScale !== null && karaokeScale !== '') {
    const ks = Number(karaokeScale);
    if (!isFinite(ks) || ks < KARAOKE_SCALE_MIN || ks > KARAOKE_SCALE_MAX) errors.push('[카라오케 크기]는 ' + KARAOKE_SCALE_MIN + '~' + KARAOKE_SCALE_MAX + '% 사이여야 해요');
    else if (Math.round(ks) !== KARAOKE_SCALE_DEFAULT && (kr || KARAOKE_DEFAULT_ID) !== 'off') payload.karaoke_scale = Math.round(ks);
  }
  const vc = String(voiceClear == null ? '' : voiceClear).trim().toLowerCase();
  if (vc && VOICE_CLEAR_IDS.indexOf(vc) < 0) errors.push('[목소리 정리]는 ' + VOICE_CLEAR_IDS.join(' · ') + ' 중 하나여야 해요');
  else if (vc && vc !== VOICE_CLEAR_DEFAULT) payload.voice_clear = vc;
  /* QR 오버레이(2026-11-30) — 쇼핑커넥트 카드의 QR 자리(1080×1920 픽셀)를 그대로 싣는다.
     노트북이 이 자리에 QR 픽셀을 굽는다(⑥ 마무리도 같은 키를 싣는다 — 안 실으면 마무리에서 QR 이 사라진다).
     기본값이 없다: 값이 없으면 키를 만들지 않아 쇼핑커넥트를 안 쓰는 카드의 오더는 글자까지 같다. */
  if (qrOverlay !== undefined && qrOverlay !== null) {
    const q = normalizeQrOverlay(qrOverlay);
    errors.push(...q.errors);
    if (q.ok) payload.qr_overlay = q.value;
  }
  if (errors.length) return { ok: false, errors };
  const willBurn = burnSubtitles !== false && (cap.cues.length > 0 || source === 'drive');  if (!willBurn && burnSubtitles === false && (cap.cues.length > 0 || source === 'drive')) payload.burn_subtitles = false;
  else if (willBurn && sub !== 'auto') payload.sub_style = sub;
  if (JSON.stringify(payload).length > MAX_PAYLOAD_CHARS && source === 'inline') {
    // 글자 수가 넘으면 인라인을 포기하고 카드에서 읽게 한다(문장을 자르지 않는다).
    delete payload.captions;
    delete payload.narration;
    payload.payload_source = 'drive';
  }
  return { ok: true, payload, notes: { cues: cap.cues.length, narration: nar.cues.length, source: payload.payload_source || 'inline', burn: willBurn, template: payload.template, design: designOn, platform: payload.platform || PLATFORM_DEFAULT, karaoke: payload.karaoke || KARAOKE_DEFAULT_ID } };
}

/**
 * 2·3단계 오더 payload — 계약: content_render + stage. 원본 이름 없이 클린 마스터를 이어받는다.
 *  transcribe : { content_id, brand, stage }
 *  finish     : { content_id, brand, stage, burn, ai_notice, bgm?{name,volume_db?}, cover?{t},
 *                 platform?, karaoke?, design? }
 * state.srt·state.make 를 읽는다. 자막을 굽는다고 했는데 확정된 자막이 없으면 오류.
 * ⑤⑥ 도 자막을 다시 굽는 단계라 ④ 와 같은 [올릴 곳]·[자막 연출]·글자 디자인을 싣는다(2026-11-29 후속).
 *   기본값(all · word · 기본 글자 디자인)은 싣지 않는다 — 노트북 기본값과 같아 예전 오더는 글자까지 같다.
 */
export function buildStagePayload(stage, { contentId, brand, state, qrOverlay }) {
  const errors = [];
  if (!CONTENT_ID_RE.test(String(contentId || ''))) errors.push('콘텐츠 ID 형식이 맞지 않아요(영문·숫자·_·- 40자 이내)');
  if (brand !== 'daejeon_youth' && brand !== 'ppiyak_kimmary') errors.push('트랙을 알 수 없어요');
  if (stage !== 'transcribe' && stage !== 'finish') errors.push('단계를 알 수 없어요');
  const st = normalizeState(state, brand);
  const payload = { content_id: String(contentId || ''), brand, stage };
  if (stage === 'finish') {
    const m = st.make;
    const canBurn = st.srt.confirmed === true;
    payload.burn = m.burn && canBurn;
    if (m.burn && !canBurn && !st.srt.skipped) errors.push('자막을 굽으려면 ⑤에서 자막을 확정하거나, "자막 없이 진행"을 눌러 주세요');
    payload.ai_notice = payload.burn && m.ai_notice === true;
    const name = String(m.bgm || '').trim();
    if (name) {
      if (!BGM_NAME_RE.test(name) || name.indexOf('..') >= 0) errors.push('BGM 파일 이름은 mp3·wav·m4a·aac 이름만 적어 주세요(폴더 경로 불가)');
      else {
        payload.bgm = { name };
        if (m.bgm_db !== '') {
          if (!(m.bgm_db >= -40 && m.bgm_db <= 0)) errors.push('BGM 볼륨은 -40~0 사이 숫자예요');
          else payload.bgm.volume_db = m.bgm_db;
        }
      }
    }
    if (!(m.cover_t >= 0 && m.cover_t <= 3600)) errors.push('커버 시점은 0~3600초 사이 숫자예요');
    else payload.cover = { t: Math.round(m.cover_t * 100) / 100 };
    /* 플랫폼 세이프존 · 어절 카라오케 · 글자 디자인(2026-11-29 후속) — ⑥ 에서 확정 자막을 다시 굽는다.
       이 세 가지가 없으면 노트북이 기본값(all · word)으로 굽고, 글자 디자인에서 옮긴 자막 자리는 사라진다.
       규칙은 ④(buildRenderPayload)와 같다: 상태를 normalizeState 로 한 번 거친 값이라 모르는 값은 이미 기본값이고,
       기본값과 같은 값은 싣지 않는다(예전 카드의 마무리 오더는 글자까지 그대로). */
    if (st.platform !== PLATFORM_DEFAULT) payload.platform = st.platform;
    if (st.karaoke !== KARAOKE_DEFAULT_ID) payload.karaoke = st.karaoke;
    if (st.karaoke !== 'off' && st.karaoke_scale !== KARAOKE_SCALE_DEFAULT) payload.karaoke_scale = st.karaoke_scale;
    if (st.voice_clear !== VOICE_CLEAR_DEFAULT) payload.voice_clear = st.voice_clear;
    /* QR 오버레이(2026-11-30) — ⑥ 마무리는 클린 마스터에서 다시 구우므로 QR 도 여기서 다시 실어야 한다.
       (④ 완제품에 구운 QR 을 마무리가 이어받는 것이 아니라 같은 자리에 다시 굽는다.) */
    if (qrOverlay !== undefined && qrOverlay !== null) {
      const q = normalizeQrOverlay(qrOverlay);
      if (!q.ok) errors.push(...q.errors);
      else payload.qr_overlay = q.value;
    }
    // 글자 디자인은 normalizeState 가 '기본값과 같으면 null' 로 두므로, null 이 아니면 사용자가 만진 카드다.
    //   노트북 마무리 단계는 카드에서 디자인을 읽지 않고 오더 값만 본다 — 그래서 여기 실어야 옮긴 자리가 굽힌다.
    if (st.design) payload.design = st.design;
  }
  return errors.length ? { ok: false, errors } : { ok: true, payload };
}

/* ── 내 육성 녹음(2026-11-23) — 화면 보조 계산(DOM·네트워크 없음) ── */

/** 서버가 쓰는 이름 — <content_id>_voice.<ext>. 화면은 이름을 고르지 않는다(사용자가 아무 이름으로 보내도 된다). */
export function voiceServerName(contentId, fileName) {
  const m = /\.(mp3|m4a|wav)$/i.exec(String(fileName || ''));
  const ext = m ? m[1].toLowerCase() : 'm4a';
  return String(contentId || '') + '_voice.' + ext;
}

/**
 * 녹음 파일 자체 검사 — 올리기 전에 화면에서 먼저 막는다(서버도 같은 상한을 본다).
 * 반환 { ok, ext, name, parts, errors, warnings }
 */
export function checkVoiceFile(file, contentId) {
  const errors = [];
  const warnings = [];
  const f = file || {};
  const raw = String(f.name || '');
  if (!file) errors.push('파일이 없습니다.');
  else {
    if (!VOICE_EXT_RE.test(raw)) errors.push('녹음은 mp3 · m4a · wav 만 올릴 수 있어요: ' + raw.slice(0, 40));
    const size = Number(f.size);
    if (!Number.isFinite(size) || size <= 0) errors.push('파일이 비어 있어요');
    else if (size < VOICE_MIN_BYTES) errors.push('파일이 너무 작아요(' + Math.max(1, Math.round(size / 1024)) + 'KB) — 녹음이 제대로 됐는지 확인해 주세요');
    else if (size > VOICE_MAX_BYTES) errors.push('파일이 너무 커요(' + Math.round(size / 1048576) + 'MB, 최대 ' + Math.round(VOICE_MAX_BYTES / 1048576) + 'MB)');
    if (Number.isFinite(size) && size > 5 * 1024 * 1024) warnings.push('파일이 큽니다 — 1분 통녹음이 보통 1MB 안팎이에요(더 긴 녹음인가요?)');
  }
  const parts = Number.isFinite(Number(f.size)) && Number(f.size) > 0 ? Math.ceil(Number(f.size) / VOICE_PART_BYTES) : 0;
  if (parts > VOICE_MAX_PARTS) errors.push('파일이 너무 큽니다(조각 ' + parts + '개, 최대 ' + VOICE_MAX_PARTS + ')');
  return { ok: errors.length === 0, ext: (VOICE_EXT_RE.exec(raw) || [])[1] || '', name: voiceServerName(contentId, raw), parts, errors, warnings };
}

const TONE_KO = { hype: '호들갑', calm: '차분' };

/**
 * 녹음 카드 — 사용자가 폰을 보고 읽는 글(기획 §4-1). 큐가 8개를 넘으면 파트로 나뉜다(파일도 파트별).
 * AI 호출 없이 카드의 production.narration 만으로 만든다(토큰 0).
 * 반환 { ok, parts:[{no, from, to, text}], text, cues, seconds, perPart }
 */
export function buildRecordingCard(o) {
  const opt = o || {};
  const contentId = String(opt.contentId || '');
  const brandLabel = opt.brand === 'ppiyak_kimmary' ? '삐약 김메리' : '대전 청년';
  const kind = opt.kind === 'reels' ? '릴스' : '쇼츠';
  const cues = Array.isArray(opt.narration) ? opt.narration : [];
  const perPart = Math.max(1, Math.min(20, Number(opt.perPart) || VOICE_CUES_PER_PART));
  if (!cues.length) return { ok: false, error: '카드에 내레이션 대본이 없어요 — 허브 기획에서 대본을 먼저 만들어 주세요.', parts: [], text: '', cues: 0, seconds: 0, perPart };
  const head = '녹음 카드 — ' + contentId + ' (' + brandLabel + ' · ' + kind + ')' +
    '\n※ 조용한 방에서, 폰을 수건 위에 두고 입에서 20~30cm. 평소보다 10% 천천히.' +
    '\n※ 시작 전 3초 쉬고, 문장 사이는 ' + VOICE_GAP_S + '초씩 쉬어 주세요. 실수하면 그 문장만 다시 읽으면 됩니다(앞부분은 잘라냅니다).';
  const chunk = (list, offset) => list.map((c, i) => {
    const start = Number(Array.isArray(c) ? c[0] : c.start) || 0;
    const end = Number(Array.isArray(c) ? c[1] : c.end) || 0;
    const text = String(Array.isArray(c) ? c[2] : c.text || '').trim();
    const tone = String((Array.isArray(c) ? c[3] : c.tone) || 'calm');
    const sec = Math.max(0.5, Math.round((end - start) * 10) / 10);
    return '[#' + String(offset + i + 1).padStart(2, '0') + '] ' + sec.toFixed(1) + '초 · ' + text.length + '자 · ' + (TONE_KO[tone] || '차분') + '\n"' + text + '"\n(' + VOICE_GAP_S + '초)';
  });
  const parts = [];
  for (let i = 0; i < cues.length; i += perPart) {
    const slice = cues.slice(i, i + perPart);
    const from = i + 1, to = i + slice.length;
    const title = cues.length > perPart ? '[파트 ' + (parts.length + 1) + ' · ' + from + '~' + to + '번]' : '[전체 ' + from + '~' + to + '번]';
    parts.push({ no: parts.length + 1, from, to, text: head + '\n\n' + title + '\n' + chunk(slice, i).join('\n') + '\n\n다 읽었으면 이 파일을 채팅으로 보내 주세요(이름은 아무래도 됩니다).' });
  }
  const seconds = Math.round(cues.reduce((a, c) => a + Math.max(0, (Number(Array.isArray(c) ? c[1] : c.end) || 0) - (Number(Array.isArray(c) ? c[0] : c.start) || 0)), 0) * 10) / 10;
  return { ok: true, parts, text: parts.map((p) => p.text).join('\n\n———\n\n'), cues: cues.length, seconds, perPart };
}

/** 대본 길이(초) vs 실제 녹음 길이 — 재녹음 판단의 근거(기획 §8). */
export function voiceLengthGap(scriptSeconds, voiceSeconds) {
  const s = Number(scriptSeconds), v = Number(voiceSeconds);
  if (!Number.isFinite(s) || s <= 0 || !Number.isFinite(v) || v <= 0) return null;
  const diff = Math.round((v - s) * 10) / 10;
  const pct = Math.round((v / s - 1) * 100);
  return { script_s: Math.round(s * 10) / 10, voice_s: Math.round(v * 10) / 10, diff_s: diff, pct, long: pct > 20 };
}

/** 큐 상태 코드 → 화면 문구(코드값은 화면에 그대로 보이지 않는다). 모르는 값은 '확인 필요'로. */

const ORDER_STATUS_KO = {
  WAITING_APPROVAL: '승인 대기', PENDING: '실행 대기', RUNNING: '실행 중', DONE: '완료', FAILED: '실패',
  REJECTED: '거절됨', EXPIRED: '승인 기한 지남', REVIEW_NEEDED: '확인 필요', TIMEOUT_REVIEW: '확인 필요', PARTIAL: '일부만 진행'
};
export function orderStatusLabel(code) {
  const c = String(code || '').toUpperCase();
  if (!c) return '접수됨';
  return ORDER_STATUS_KO[c] || '확인 필요';
}

/* ── 오더 진행 상태 자동 표시 (hub_order_status 폴링) ───────────────────────── */

/** 더 기다려도 바뀌지 않는 상태 — 폴링을 멈춘다. */
export const ORDER_TERMINAL = ['DONE', 'FAILED', 'REJECTED', 'EXPIRED', 'REVIEW_NEEDED', 'TIMEOUT_REVIEW'];
export const POLL_INTERVAL_MS = 15000;
export const POLL_MAX_FAILS = 3;

export function isTerminalStatus(code) {
  return ORDER_TERMINAL.indexOf(String(code || '').toUpperCase()) >= 0;
}

/** 서버(GAS)가 이 액션을 아직 모르는 코드들 — 판정 목록은 js/uiState.js 한 곳에 있다. */
export function isNotDeployedCode(code) {
  return isDeployGap(code);
}

/** 승인 기한까지 남은 시간 → '12분 03초' / 지났으면 null. 기한을 모르면 null. */
export function approvalRemaining(expiresAt, nowMs) {
  const t = Date.parse(String(expiresAt || ''));
  if (!Number.isFinite(t)) return null;
  const left = Math.floor((t - nowMs) / 1000);
  if (left <= 0) return null;
  const m = Math.floor(left / 60), sec = left % 60;
  return m + '분 ' + String(sec).padStart(2, '0') + '초';
}

function minutesSince(iso, nowMs) {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((nowMs - t) / 60000));
}

/**
 * 큐가 준 상태 → 화면 문구. 코드값(WAITING_APPROVAL 등)은 그대로 보이지 않는다.
 * live = { status, approval_expires_at, started_at, created_at, result, error }
 * 반환 { kind: 'info'|'ok'|'warn'|'err', title, text }
 */
export function describeOrder(live, nowMs) {
  const l = live || {};
  const c = String(l.status || '').toUpperCase();
  const first = (v) => String(v || '').split(/\r?\n/).find((x) => x.trim()) || '';
  switch (c) {
    case 'WAITING_APPROVAL': {
      if (!Date.parse(String(l.approval_expires_at || ''))) {
        return { kind: 'info', title: '승인 대기', text: '포털 오더함에서 [승인]을 눌러 주세요(15분 안에).' };   // 기한을 모르면 지났다고 단정하지 않는다
      }
      const left = approvalRemaining(l.approval_expires_at, nowMs);
      return left
        ? { kind: 'info', title: '승인 대기', text: '포털 오더함에서 [승인]을 눌러 주세요. 남은 시간 ' + left + '.' }
        : { kind: 'warn', title: '승인 대기', text: '승인 기한이 지났을 수 있어요. 포털 오더함에서 확인해 주세요.' };
    }
    case 'PENDING':
      return { kind: 'info', title: '실행 대기', text: '승인됐어요. 노트북이 곧 집어 가요(1분 안팎).' };
    case 'RUNNING': {
      const m = minutesSince(l.started_at || l.created_at, nowMs);
      return { kind: 'info', title: '실행 중', text: '노트북에서 만들고 있어요' + (m !== null ? ' · 시작한 지 ' + m + '분' : '') + '. 영상 길이에 따라 몇 분 걸려요.' };
    }
    case 'DONE':
      return { kind: 'ok', title: '완료', text: (first(l.result) ? first(l.result) + ' ' : '') + '결과가 아래에 나와요(안 나오면 [다시 가져오기]나 포털 오더함 결과를 붙여 넣어 주세요).' };
    case 'FAILED':
      return { kind: 'err', title: '실패', text: (first(l.error) || first(l.result) || '노트북에서 실패했어요.') + ' — 원인은 포털 오더함에서 확인해 주세요.' };
    case 'REJECTED':
      return { kind: 'warn', title: '거절됨', text: '승인에서 거절됐어요. 필요하면 다시 보내 주세요.' };
    case 'EXPIRED':
      return { kind: 'warn', title: '승인 기한 지남', text: '15분 안에 승인되지 않아 실행되지 않았어요. 다시 보내 주세요.' };
    case 'REVIEW_NEEDED':
    case 'TIMEOUT_REVIEW':
      return { kind: 'warn', title: '확인 필요', text: '실행 결과를 사람이 확인해야 해요. 포털 오더함에서 확인해 주세요.' };
    default:
      return { kind: 'info', title: orderStatusLabel(c), text: '' };
  }
}

const CHECK_STATUS = ['PASS', 'WARN', 'FAIL'];

/** 노트북 결과(report) 모양 검사 — 문자열(JSON)도 받는다. 숫자가 숫자가 아니면 거부한다(지어내지 않는다). */
/**
 * 노트북이 올려 둔 결과 보고가 '이번 오더'의 것인가. 이번 실행이 허브에 결과를 못 올리면 예전 보고가 남아 있어서,
 * 그걸 이번 결과로 보여 주면 안 된다. finished_at 이 오더를 보낸 때(sent_at)보다 앞서면 예전 것으로 본다(두 기계 시계 차이 2분 허용).
 * 시각을 모르면(옛 보고·직접 붙여넣기) 막지 않는다.
 */
export function reportIsFresh(text, sentAt) {
  let r;
  try { r = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { return true; }
  const fin = Date.parse((r && r.finished_at) || '');
  const sent = Date.parse(sentAt || '');
  if (!Number.isFinite(fin) || !Number.isFinite(sent)) return true;
  return fin >= sent - 120000;
}

/** 허브에 올라온 결과 파일(노트북이 올린 최종 영상·커버) 이름 규칙 — gas/Result.gs 와 같다. */
export const RESULT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(mp4|jpg)$/;

/** BGM 찾기 빠른 검색어 — 곡 제목·태그가 영어라 영어 한 단어로 찾는다(여러 단어는 전부 들어간 곡만 나와서 결과가 적다. 실측 2026-11-21). */
export const BGM_QUICK_TERMS = [
  { label: '잔잔한', q: 'calm' }, { label: '편안한', q: 'relaxing' }, { label: '밝은', q: 'happy' }, { label: '신나는', q: 'energetic' },
  { label: '어쿠스틱', q: 'acoustic' }, { label: '재즈', q: 'jazz' }, { label: '시네마틱', q: 'cinematic' }, { label: '칠', q: 'chill' }
];

/** 곡 길이(초) → '3:05' */
export function fmtDuration(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
}

/** 검색어 정리(앞뒤 공백·여러 공백·제어문자 제거, 40자). 비면 ''. */
export function cleanBgmQuery(q) {
  return String(q == null ? '' : q).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function parseReport(input) {
  let r = input;
  if (typeof input === 'string') {
    try { r = JSON.parse(input); } catch (e) { return { ok: false, error: 'JSON 형식이 아니에요' }; }
  }
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, error: '결과 형식이 아니에요' };
  const num = (k) => (r[k] === null || r[k] === undefined || r[k] === '') ? null : Number(r[k]);
  const out = { out: String(r.out || ''), width: num('width'), height: num('height'), fps: num('fps'),
    duration: num('duration'), lufs: num('lufs'), tp: num('tp'), checks: [] };
  for (const k of ['width', 'height', 'fps', 'duration', 'lufs', 'tp']) {
    if (out[k] !== null && !Number.isFinite(out[k])) return { ok: false, error: k + ' 값이 숫자가 아니에요' };
  }
  if (!Array.isArray(r.checks)) return { ok: false, error: 'checks 목록이 없어요' };
  for (const c of r.checks.slice(0, 40)) {
    const st = String((c && c.status) || '').toUpperCase();
    if (CHECK_STATUS.indexOf(st) < 0) return { ok: false, error: 'checks 의 status 는 PASS·WARN·FAIL 이어야 해요' };
    out.checks.push({ id: String((c && c.id) || '').slice(0, 40), status: st, msg: String((c && c.msg) || '').slice(0, 200) });
  }
  // 마무리(finish) 보고의 추가 정보 — 화면이 글꼴·BGM·커버·자막 경고를 그대로 보여 준다(짧게 줄여 저장)
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  if (r.cover) out.cover = str(r.cover, 80);
  if (r.out_dir) out.out_dir = str(r.out_dir, 200);
  if (r.ai_notice !== undefined) out.ai_notice = r.ai_notice === true;
  if (r.burn && typeof r.burn === 'object') out.burn = { cues: Number(r.burn.cues) || 0, font: str(r.burn.font, 60), font_preferred_missing: r.burn.font_preferred_missing === true, font_preferred: str(r.burn.font_preferred, 60), warnings: (Array.isArray(r.burn.warnings) ? r.burn.warnings : []).slice(0, 10).map((x) => str(x, 100)) };
  if (r.bgm && typeof r.bgm === 'object') out.bgm = { name: str(r.bgm.name, 80), volume_db: Number(r.bgm.volume_db), source: str(r.bgm.source, 10), credit: str(r.bgm.credit, 500), credit_required: r.bgm.credit_required === true };
  if (r.limiter && typeof r.limiter === 'object') out.limiter = { measured_lufs: Number(r.limiter.measured_lufs), gain_db: Number(r.limiter.gain_db), ceiling_db: Number(r.limiter.ceiling_db) };
  if (r.cuts && typeof r.cuts === 'object') out.cuts = { applied: Number(r.cuts.applied) || 0, removed_seconds: Number(r.cuts.removed_seconds) || 0 };
  // 내 육성 녹음(2026-11-23) — 노트북 report 의 voice_* 를 화면에 그대로 보여 준다(숨기지 않는다)
  if (r.voice_mode) {
    const num = (v) => (v === null || v === undefined || v === '') ? null : (Number.isFinite(Number(v)) ? Number(v) : null);
    out.voice = {
      mode: str(r.voice_mode, 10), used: r.voice_used === true, status: str(r.voice_status, 20),
      cues: Number(r.voice_cues) || 0, score_avg: num(r.voice_score_avg), drift_ms_max: num(r.voice_drift_ms_max),
      snr_db: num(r.voice_snr_db), tempo: num(r.voice_tempo),
      mismatch: (Array.isArray(r.voice_mismatch_cues) ? r.voice_mismatch_cues : []).slice(0, 10).map(Number),
      low: (Array.isArray(r.voice_low_score_cues) ? r.voice_low_score_cues : []).slice(0, 10).map(Number),
      fallback_reason: str(r.voice_fallback_reason, 200), error: str(r.voice_error, 200),
      notes: (Array.isArray(r.voice_notes) ? r.voice_notes : []).slice(0, 5).map((x) => str(x, 140))
    };
  }
  return { ok: true, report: out };
}

/** 표1 과 대조 — 노트북이 잰 값을 화면이 한 번 더 규격에 맞춰 본다(값이 없으면 '확인 못 함'). */
export function compareStandard(report, profile) {
  const p = profile === 'final' ? FINAL_STANDARD : (PROFILES[profile] || PROFILES.captions);
  const rows = [];
  const add = (id, label, status, msg) => rows.push({ id, label, status, msg });
  const has = (v) => v !== null && v !== undefined && Number.isFinite(v);
  add('size', '해상도 1080×1920', !has(report.width) || !has(report.height) ? 'WARN' : (report.width === 1080 && report.height === 1920 ? 'PASS' : 'FAIL'),
    has(report.width) && has(report.height) ? report.width + '×' + report.height : '확인 못 함');
  add('fps', '프레임 30fps', !has(report.fps) ? 'WARN' : (Math.abs(report.fps - 30) < 0.01 ? 'PASS' : 'FAIL'), has(report.fps) ? report.fps + 'fps' : '확인 못 함');
  add('len', '길이 3.0~90.0초', !has(report.duration) ? 'WARN' : (report.duration >= 3 && report.duration <= 90 ? 'PASS' : 'FAIL'),
    has(report.duration) ? report.duration.toFixed(1) + '초' : '확인 못 함');
  add('lufs', '음량 ' + p.lufs.toFixed(1) + '±' + p.tol + ' LUFS', !has(report.lufs) ? 'WARN' : (Math.abs(report.lufs - p.lufs) <= p.tol ? 'PASS' : 'FAIL'),
    has(report.lufs) ? report.lufs.toFixed(2) + ' LUFS' : '확인 못 함');
  add('tp', '진짜 피크 ' + p.tpMax.toFixed(1) + ' dBTP 이하', !has(report.tp) ? 'WARN' : (report.tp <= p.tpMax ? 'PASS' : 'FAIL'),
    has(report.tp) ? report.tp.toFixed(2) + ' dBTP' : '확인 못 함');
  return rows;
}

/** 단계별 완료 여부 — 화면 머리의 진행 표시용. 렌더는 '오더 접수'가 아니라 '규격 대조 FAIL 0'이어야 끝이다. */
export function stepStatus(state, brand) {
  const s = normalizeState(state, brand);
  const parsed = parseInputs(s.inputs.join('\n'));
  const rep = s.render && s.render.report;
  let renderDone = false;
  if (rep) {
    const rows = compareStandard(rep, s.profile);
    renderDone = rows.every((r) => r.status !== 'FAIL') && rep.checks.every((c) => c.status !== 'FAIL');
  }
  let makeDone = false;
  const fr = s.fin_report;
  if (fr && Array.isArray(fr.checks)) {
    makeDone = compareStandard(fr, 'final').every((r) => r.status !== 'FAIL') && fr.checks.every((c) => c.status !== 'FAIL');
  }
  const reviewDone = reviewSteps(brand, { voiceMode: s.voice_mode }).every((x) => s.review[x.id] === true);
  return {
    material: parsed.names.length > 0 && parsed.errors.length === 0,
    plan: s.plan,
    cuts: s.cuts,
    render: renderDone,
    srt: s.srt.confirmed === true || s.srt.skipped === true,
    make: makeDone,
    finish: reviewDone
  };
}
