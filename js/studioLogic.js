/**
 * js/studioLogic.js — 제작·생성 스튜디오의 '계산' 부분 (화면 없음, 2026-11-21 O1/O2b)
 *
 * 왜 화면과 나누나: 포맷 3개·재료 4칸·사진 자동 배치·붙여넣기 키트·4:5 카드·AI 초안 요청은
 * 전부 규칙 계산이다. 노드에서 그대로 돌려 시험할 수 있게 화면(createStudio.js)과 분리한다.
 *
 * 원칙 (docs/CONTENT_STANDARD_v3.md · 확정 설계 2026-11-20 §4·§5)
 *  · 값은 지어내지 않는다 — 모르는 칸은 [채우기]로 남긴다.
 *  · 사용자 원문(메모)은 한 글자도 고치지 않는다. AI 는 USER 블록 **사이**에만 문장을 넣는다.
 *  · 사진 순서는 자동(외관→메뉴판→음식→분위기→마무리). 사용자가 직접 만진 순서는 존중한다.
 *  · 카드 payload 쓰기는 언제나 studio.formats.<format> 안으로만. 구 studio 루트는 읽기 폴백만(1줄 롤백).
 */

import { splitUserBlocks, sha256Hex, userBodyText } from './slot-engine.js?v=20261123c';
import { rhythmStats, lintRhythm, splitLongBlock } from './blogTone.js?v=20261127c';
import { analyzeCompliance, withDisclosureNote, stripProfitLinks, nativeSteps, mergePasteSteps, DISCLOSURE_TEXT } from './blogCompliance.js?v=20261124b';
import { buildStyleSkeleton, lintVoice as lintVoiceOf, lintQuality as lintQualityOf, kindOf as styleKindOf, titleOptions as styleTitleOptions, fillStyleSlots, clipChars, clipLine, STYLE_DNA } from './blogStyle.js?v=20261127c';
import { shortErrorText } from './uiState.js?v=20261126a';
import {
  KARAOKE_DEFAULT, normalizeKaraoke,
  normalizeSeries, applySeriesPreset, defaultDesign, normalizeDesign, hasCaptionDesign
} from './designModel.js?v=20261130d';
import { MODES as PLATFORM_MODES, choicePlatform, PLATFORM_CHOICES } from './safezone.js?v=20261129b';

/* ────────────────────────── 포맷 ────────────────────────── */

export const FORMATS = [
  { id: 'blog', label: '블로그 글', emoji: '📝', sub: '사진 + 장소 + 내용 → 초안·임시저장 키트' },
  { id: 'video', label: '영상 (숏폼·롱폼)', emoji: '🎬', sub: '영상·사진 → 대본·자막·TTS·렌더 완제품' },
  { id: 'feed', label: '인스타 피드/카드뉴스', emoji: '📷', sub: '사진 → 4:5 카드 + 캡션·해시태그' }
];
export const FORMAT_IDS = FORMATS.map((f) => f.id);
export const TRACK_B_NOTE = '반려동물 채널은 영상만 지원해 영상 스튜디오로 이동했어요';

/** 이 트랙에서 쓸 수 있는 포맷. 삐약 김메리(트랙 B)는 영상만. */
export function formatsFor(brand) {
  return brand === 'ppiyak_kimmary' ? ['video'] : FORMAT_IDS.slice();
}

/** 해시 라우트(create/blog …)에서 포맷을 고른다. 쓸 수 없는 포맷이면 빈 문자열(선택 화면). */
export function pickFormat(routePart, brand) {
  const id = String(routePart || '').trim().toLowerCase();
  if (FORMAT_IDS.indexOf(id) < 0) return '';
  return formatsFor(brand).indexOf(id) >= 0 ? id : '';
}

export function formatLabel(id) {
  const f = FORMATS.find((x) => x.id === id);
  return f ? f.label : '';
}

/* ────────────────────────── 개념·톤 ────────────────────────── */

export const CONCEPT_KINDS = [
  { id: 'review', label: '맛집 리뷰' },
  { id: 'story', label: '일상 썰' },
  { id: 'info', label: '정보성' }
];
export const TONES = [
  { id: 'plain', label: '담백' },
  { id: 'hype', label: '호들갑' },
  { id: 'chungcheong', label: '충청도 아저씨' }
];
export const VIDEO_LENGTHS = [15, 30, 60];

/* ────────────────────────── 뮤직비디오 모드(2026-11-21, Phase 1) ──────────────────────────
 *  영상 스튜디오 안의 토글 하나 — 새 라우트를 만들지 않는다(확정 설계 §3).
 *  음원은 _bgm 보관함(내 파일·무료 BGM)의 **이름**만 오더에 실린다 — 파일은 허브가 받아 두고 노트북이 가져간다.
 *  곡 생성(유료 API)은 Phase 3 이다. 여기서는 '이미 있는 곡'만 다룬다.
 */
export const MV_DENSITIES = [
  { id: 'fast_2beat', label: '빠르게 (2박)' },
  { id: 'normal_4beat', label: '기본 (1마디)' },
  { id: 'slow_1bar', label: '느리게 (2마디)' }
];
export const MV_MOODS = [
  { id: 'pop', label: '신나는 팝' },
  { id: 'ballad', label: '감성 발라드' },
  { id: 'comic', label: '코믹·병맛' },
  { id: 'rock', label: '밴드·락' }
];
export const MV_LYRIC_MODES = [
  { id: 'mine', label: '내가 쓴 가사' },
  { id: 'none', label: '가사 없음(연주곡)' }
];
export const MV_LENGTHS = [15, 30, 60, 0];         // 0 = 곡 끝까지
export const MV_AUDIO_EXT_RE = /\.(mp3|m4a|wav)$/i;
export const MV_AUDIO_MAX_BYTES = 30 * 1024 * 1024;  // wav 3분이 30MB 안팎 — mp3·m4a 를 권한다
export const MV_MAX_LYRICS = 8000;
/* 영상 컷(2026-11-27, P0 — 레이 님 결정: 사진 전용이 아니라 영상 컷까지 허용).
 *  · 영상 컷은 카드의 드라이브 폴더에 올라간 mp4·mov·m4v 의 **이름**만 오더에 실린다(파일은 허브가 받아 둔다).
 *  · 상한 8개는 일반 영상 inputs 와 같다(gas/Orders.gs RENDER_MAX_INPUTS). 사진 25장과 별개로 센다.
 */
export const MV_MAX_CLIPS = 8;
export const MV_VIDEO_EXT_RE = /\.(mp4|mov|m4v)$/i;

/** 뮤직비디오 상태의 기본값 — payload.studio.formats.video.mv 에 그대로 저장된다. */
export function defaultMv() {
  return {
    on: false,
    audio: { name: '', title: '', source: 'file' },   // source: file(내 파일) · library(보관함에서 고름)
    lyrics: '',
    lyric_mode: 'mine',
    mood: 'pop',
    density: 'normal_4beat',
    effects: 'pulse',
    length_sec: 0,
    bpm_hint: 0,
    clips: []          // 영상 컷 파일 이름(사진 materials.photos 와 별개)
  };
}

export function mvDensityLabel(id) {
  const d = MV_DENSITIES.find((x) => x.id === id);
  return d ? d.label : '기본 (1마디)';
}
/** 저장된 값을 읽어 빠진 칸을 채운다(모르는 값은 기본으로 돌린다 — 오더가 거절되지 않게). */
export function normalizeMv(raw) {
  const base = defaultMv();
  const o = raw && typeof raw === 'object' ? raw : {};
  const audio = o.audio && typeof o.audio === 'object' ? o.audio : {};
  const out = Object.assign(base, {
    on: o.on === true,
    audio: {
      name: String(audio.name || ''),
      title: String(audio.title || ''),
      source: ['file', 'library'].indexOf(String(audio.source)) >= 0 ? String(audio.source) : 'file'
    },
    lyrics: String(o.lyrics == null ? '' : o.lyrics).slice(0, MV_MAX_LYRICS),
    lyric_mode: MV_LYRIC_MODES.map((x) => x.id).indexOf(String(o.lyric_mode)) >= 0 ? String(o.lyric_mode) : 'mine',
    mood: MV_MOODS.map((x) => x.id).indexOf(String(o.mood)) >= 0 ? String(o.mood) : 'pop',
    density: MV_DENSITIES.map((x) => x.id).indexOf(String(o.density)) >= 0 ? String(o.density) : 'normal_4beat',
    effects: o.effects === 'none' ? 'none' : 'pulse'
  });
  const len = Number(o.length_sec);
  out.length_sec = MV_LENGTHS.indexOf(len) >= 0 ? len : 0;
  const bpm = Number(o.bpm_hint);
  out.bpm_hint = Number.isFinite(bpm) && bpm > 0 && bpm <= 300 ? Math.round(bpm * 10) / 10 : 0;
  if (!out.audio.name) out.audio.source = 'file';
  out.clips = mvClipNames(o.clips);
  return out;
}

/**
 * 영상 컷 이름 목록 — 서버 규칙(영문·숫자·한글·공백·._- , 80자)에 맞는 mp4·mov·m4v 만 남긴다.
 *  · 중복은 버리고 순서는 지킨다. 8개를 넘으면 앞에서 8개(오더가 거절되지 않게 화면이 먼저 자른다).
 *  · 폴더·경로(../, 앞의 .)는 버린다.
 */
export function mvClipNames(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  list.forEach((x) => {
    const n = String(x == null ? '' : x).trim();
    if (!n || n.length > 80) return;
    if (n.indexOf('..') !== -1 || n.charAt(0) === '.') return;
    if (!/^[A-Za-z0-9가-힣._ -]+$/.test(n) || !MV_VIDEO_EXT_RE.test(n)) return;
    if (out.indexOf(n) === -1 && out.length < MV_MAX_CLIPS) out.push(n);
  });
  return out;
}

/** 가사 줄만 — 빈 줄은 버리고 앞뒤 공백을 정리한다(카라오케 줄 수의 기준). */
export function mvLyricLines(text) {
  return String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);
}

/** 올리기 조각 크기 — 서버 bgm_put 상한(2MB)과 같다. */
export const MV_CHUNK_BYTES = 2 * 1024 * 1024;

/**
 * 브라우저가 고른 파일 이름을 서버 규칙(한글·공백·._- , 80자)에 맞춘다.
 *  · 음원(mp3·m4a·wav)이 아니면 ''를 돌려준다 — 화면이 그때 "올릴 수 없다"고 말한다.
 */
export function mvAudioFileName(name) {
  const raw = String(name || '내 노래.mp3');
  const extM = raw.match(/\.[^.]+$/);
  const ext = extM ? extM[0].toLowerCase() : '.mp3';
  if (!MV_AUDIO_EXT_RE.test(ext)) return '';
  let base = raw.slice(0, raw.length - (extM ? extM[0].length : 0))
    .replace(/[^A-Za-z0-9가-힣._ -]+/g, '-').replace(/-+/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/^[^A-Za-z0-9가-힣]+/, '').slice(0, 70).trim();
  if (!base) base = '내 노래';
  return base + ext;
}

/** 화면 한 줄 요약 — 음원·컷 밀도·가사 줄 수·이펙트. */
export function mvSummary(mv) {
  const m = normalizeMv(mv);
  const lines = m.lyric_mode === 'none' ? 0 : mvLyricLines(m.lyrics).length;
  return [
    m.audio.name ? (m.audio.title || m.audio.name) : '음원 고르기 전',
    m.clips.length ? '영상 컷 ' + m.clips.length + '개' : '',
    mvDensityLabel(m.density),
    m.lyric_mode === 'none' ? '가사 없음(연주곡)' : '가사 ' + lines + '줄',
    m.effects === 'pulse' ? '다운비트 번쩍임' : '이펙트 없음'
  ].filter(Boolean).join(' · ');
}

/**
 * 뮤직비디오 content_render 오더 payload — GAS hubRenderMvPayload_ 와 같은 모양.
 *  · 사진·영상 컷은 이름만 싣는다(파일은 허브 드라이브에 이미 올라가 있다).
 *  · 2026-11-27 P0: images(사진 25장까지) + inputs(영상 컷 8개까지)를 함께 실을 수 있다.
 *    영상 컷이 있으면 사진이 0장이어도 되고, 사진만이면 3장 이상이어야 한다(GAS 가 최종 확인).
 *  · 가사가 길면 그대로 싣는다 — GAS 가 큐 한도를 보고 lyrics 를 빼고 payload_source:'drive' 로 보낸다.
 *  · 길이 0 = 곡 끝까지.
 */
export function mvOrderPayload(input) {
  const i = input || {};
  const mv = normalizeMv(i.mv);
  const images = (Array.isArray(i.images) ? i.images : []).map(String).filter(Boolean).slice(0, 25);
  // 영상 컷 — 인자로 온 목록(i.inputs)을 우선하고, 없으면 저장된 mv.clips 를 쓴다. 사진과 같은 이름은 뺀다.
  const clips = mvClipNames(i.inputs === undefined ? mv.clips : i.inputs).filter((n) => images.indexOf(n) === -1);
  const out = {
    type: 'content_render',
    content_id: String(i.contentId || ''),
    brand: String(i.brand || ''),
    mode: 'mv',
    profile: 'captions',
    images: images,
    mv: {
      audio: mv.audio.name,
      density: mv.density,
      bpm_hint: mv.bpm_hint,
      effects: mv.effects,
      mood: mv.mood,
      length_sec: mv.length_sec,
      lyric_mode: mv.lyric_mode
    }
  };
  if (clips.length) out.inputs = clips;
  if (mv.lyric_mode !== 'none' && String(mv.lyrics).trim()) out.mv.lyrics = mv.lyrics;
  return out;
}

/** 사진·영상 컷 중 무엇으로 채울 수 있는지 — 화면 문구·오더 전 확인용. */
export function mvMediaPlan(input) {
  const i = input || {};
  const photos = Array.isArray(i.images) ? i.images.length : 0;
  const videos = mvClipNames(i.clips).length;
  return { photos: photos, videos: videos, ok: videos > 0 || photos >= 3, missing: videos > 0 ? 0 : Math.max(0, 3 - photos) };
}

export function conceptKindLabel(id) {
  const k = CONCEPT_KINDS.find((x) => x.id === id);
  return k ? k.label : '맛집 리뷰';
}
export function toneLabel(id) {
  const t = TONES.find((x) => x.id === id);
  return t ? t.label : '담백';
}
/* ────────────────────────── 사진 숏폼 렌더 오더 (2026-11-28) ──────────────────────────
 *  진단 §1-2: 사진 렌더 오더에 bgm·title·hook·template·motion 이 없어서
 *  '무음 슬라이드쇼 + 안내방송'이 나왔다. 여기서 오더 모양을 한 곳에서 만든다(순수 함수 · 시험용).
 *  계약은 hub-agent/notebook-agent/lib/render.js 와 같다 — 모르는 키는 버려지고, 키 이름이 틀리면 무시된다.
 */
export const SHORTS_BGM_VOLUME_DB = -18;
export const SHORTS_BGM_DUCK_DB = 8;

/** bgm 인자(이름 문자열 또는 {name}) → 이름. */
export function bgmNameOf(x) {
  if (!x) return '';
  if (typeof x === 'string') return x.trim();
  if (typeof x === 'object') return String(x.name || '').trim();
  return '';
}

/**
 * 기본 BGM — ①사람이 고른 곡(있으면 그대로) ②보관함 첫 곡(자동) ③없음.
 * 곡 이름만 싣는다 — 파일은 노트북이 허브 _bgm 보관함에서 받아 간다.
 */
export function pickBgmName(explicit, library) {
  const picked = bgmNameOf(explicit);
  if (picked) return picked;
  const list = Array.isArray(library) ? library : [];
  for (let i = 0; i < list.length; i += 1) {
    const n = bgmNameOf(list[i]);
    if (n) return n;
  }
  return '';
}

/** 자막·내레이션 큐를 render.js 가 아는 모양으로만 남긴다(배열 [start,end,text] · 객체). */
function cueListOf(raw) {
  return (Array.isArray(raw) ? raw : []).filter((c) => c && (Array.isArray(c) ? c.length >= 3 : Number.isFinite(Number(c.start !== undefined ? c.start : c.s))));
}

/** 문장 하나의 길이(초). 문장은 [시작, 끝, 글] 과 {start, end, text} 두 모양으로 온다. */
const cueSpan = (c) => (Array.isArray(c) ? c[1] - c[0] : (c.end !== undefined ? c.end : c.e) - (c.start !== undefined ? c.start : c.s)) || 0;

/**
 * 사진 숏폼 content_render 오더. 2026-11-28 선보정 — 진단 V1·V5.
 *  · bgm: 고른 곡 또는 보관함 첫 곡을 -18dB 로 자동(무음 방지). 보관함이 비면 안 싣는다.
 *  · title · hook · hook_sub: 카드 제목·대본 훅을 실제로 싣는다(첫 1초에 정보·궁금증).
 *  · template: 브랜드 시그니처를 고정한다(뱃지·아웃트로·질문형 훅).
 *  · narration: narrate:true 일 때만 싣는다(화면 기본은 켜짐 — 2026-12-29).
 *  · photo_seconds: 목소리가 없을 때만. 노트북은 길이를 모르면 장당 2초로 잡아, 15초를 골라도 5장이면 10초 · 22장이면 44초가 나왔다.
 *  · 톤 칩 → 내레이션 큐 톤(hype|calm). 자막은 captions 그대로다.
 */
export function photoRenderOrder(input) {
  const i = input || {};
  const brand = i.brand === 'ppiyak_kimmary' ? 'ppiyak_kimmary' : 'daejeon_youth';
  const images = (Array.isArray(i.images) ? i.images : []).map(String).filter(Boolean).slice(0, 25);
  const out = {
    type: 'content_render',
    content_id: String(i.contentId || ''),
    brand: brand,
    images: images,
    profile: 'captions',
    sub_style: String(i.subStyle || 'auto'),
    template: brand,
    motion: i.motion === 'none' ? 'none' : 'auto'
  };
  // 시리즈(2026-11-30, 피원 Q-20261130-133543-ov0f) — '대전 청년 추천 꿀템' 편 번호 프리셋.
  //  · 사진은 여백·테두리 없이 꽉 채운다(켄번즈가 이미 꽉 채우고, 영상 입력이 섞이면 fit=crop).
  //  · 담백 자막(얇은 흰 글씨·박스 없음) + 편 번호 태그 + 배지 담백 모드를 카드 design 으로 싣는다.
  const series = i.series && typeof i.series === 'object' ? normalizeSeries(i.series) : null;
  const designIn = i.design && typeof i.design === 'object' ? normalizeDesign(i.design, brand) : null;
  if (series) out.fit = 'crop';
  const clampText = (v, n) => Array.from(String(v == null ? '' : v).replace(/\s+/g, ' ').trim()).slice(0, n).join('');
  const titleText = clampText(i.title, 40);
  const hookText = clampText(i.hook, 16);
  const hookSub = clampText(i.hookSub, 6);
  if (titleText) out.title = titleText;
  if (hookText) out.hook = hookText;
  if (hookSub) out.hook_sub = hookSub;

  const bgmOff = String(typeof i.bgm === 'string' ? i.bgm : '').trim().toLowerCase() === 'none';
  const bgmName = bgmOff ? '' : pickBgmName(i.bgm, i.bgmLibrary);
  if (bgmName) {
    const vol = Number(i.bgmVolumeDb);
    out.bgm = {
      name: bgmName,
      volume_db: Number.isFinite(vol) ? Math.max(-40, Math.min(0, Math.round(vol * 10) / 10)) : SHORTS_BGM_VOLUME_DB,
      duck_db: SHORTS_BGM_DUCK_DB
    };
  }

  const captions = cueListOf(i.captions);
  if (captions.length) out.captions = captions;

  // 올릴 곳 · 자막 연출(2026-11-29) — 노트북 lib/safezone.js · lib/karaoke.js 와 같은 키.
  //   기본값(all · word)은 노트북 기본값과 같아 키를 만들지 않는다(칩을 안 건드린 카드의 오더는 글자까지 같다).
  const karaoke = normalizeKaraoke(i.karaoke);
  if (karaoke !== KARAOKE_DEFAULT) out.karaoke = karaoke;
  const platRaw = String(i.platform == null ? '' : i.platform).trim().toLowerCase();
  const platform = PLATFORM_MODES.indexOf(platRaw) >= 0 ? platRaw : (choicePlatform(i.platformChoice) || 'all');
  if (platform !== 'all') out.platform = platform;

  const cues = cueListOf(i.narration);
  if (i.narrate === true && (cues.length || captions.length)) {
    // 대본 내레이션이 없으면 노트북이 자막 문장을 읽는다(render.js narrate:true + captions).
    if (cues.length) out.narration = applyToneToCues(cues, i.tone);
    out.narrate = true;
  } else if (Number(i.lengthSec) > 0 && images.length) {
    /* 0.01초 자리에서 올린다. 반올림하면 사진 9장이 14.97초가 돼 15초 기준에 걸린다(2026-12-29) */
    const each = (Number(i.lengthSec) + PHOTO_XFADE * (images.length - 1)) / images.length;
    out.photo_seconds = Math.max(1, Math.min(15, Math.ceil(each * 100) / 100));
  }
  // 디자인 — 시리즈면 프리셋을 적용한 값을, 아니면 카드에 이미 있던 값을 그대로 싣는다.
  const designOut = series
    ? applySeriesPreset(designIn || defaultDesign(brand), series.id, series.ep, series.soft)
    : designIn;
  if (designOut && (designOut.series || hasCaptionDesign(designOut, brand) || designOut.segments.length)) out.design = designOut;
  return out;
}

const PHOTO_XFADE = 0.3;   // 노트북이 사진 사이를 겹치는 시간(lib/kenburns.js)

/** 사진만으로 구울 때 나올 길이(초) — 노트북 lib/kenburns.js planSegments 와 같은 계산(2026-12-29 대조). */
export function photoRenderSeconds(order) {
  const p = order || {};
  const n = (p.images || []).length;
  if (!n) return 0;
  const cues = p.narrate ? cueListOf(p.narration || p.captions) : [];
  const per = Math.max(1, Math.ceil(cues.length / n));   // 문장은 앞 사진부터 차례로 붙는다
  let total = 0;
  for (let k = 0; k < n; k += 1) {
    const said = cues.slice(k * per, (k + 1) * per).reduce((a, q) => a + cueSpan(q), 0);
    total += Math.min(15, said > 0 ? Math.max(2, said + 0.3) : (p.photo_seconds || (cues.length ? 1 : 2)));
  }
  return Math.round((total - PHOTO_XFADE * (n - 1)) * 100) / 100;
}

/**
 * 오더를 보내기 전에 사람에게 보여 줄 경고 — 지어내지 않고, 실제로 나쁜 결과가 나는 경우만.
 *  opts: { bgm, bgmLibrary, narrate(목소리를 켰는가), seconds(예상 길이, 모르면 0) }
 * @returns {{level:'warn'|'info', text:string}[]}
 */
export function photoRenderNotes(payload, opts) {
  const p = payload || {};
  const o = opts || {};
  const out = [];
  if (!p.bgm) {
    const deliberate = String(o.bgm || '').trim().toLowerCase() === 'none';
    out.push({
      level: 'warn',
      text: deliberate
        ? '음악 없음을 골랐습니다 — 현장음·자막만 남습니다.'
        : (pickBgmName(o.bgm, o.bgmLibrary)
          ? 'BGM 을 실지 못했습니다 — 무음으로 굽힐 수 있습니다.'
          : '보관함에 BGM 이 없습니다 — ⑥ 마무리에서 한 곡을 골라 두면 다음 렌더부터 음악이 깔립니다.')
    });
  }
  /* 지금 영상 기준(2026-12-29) — 어긋나면 검수에서 돌아온다 */
  if (!p.narrate && o.narrate) out.push({ level: 'warn', text: '대본이 없어 목소리 없이 나갑니다. [대본·자막·내레이션 만들기]를 먼저 누르세요.' });
  else if (!p.narrate && p.bgm) out.push({ level: 'warn', text: '목소리를 껐습니다. 지금 기준은 한국어 목소리가 꼭 들어가야 합니다.' });
  if (o.seconds && (o.seconds < 15 || o.seconds > 20.5)) {
    const shown = (o.seconds < 15 ? Math.floor(o.seconds * 10) : Math.round(o.seconds * 10)) / 10;   // 14.97초를 '15초'라고 적으면 왜 막는지 알 수 없다
    out.push({ level: 'warn', text: '예상 길이가 ' + shown + '초입니다. 지금 기준은 15~20초입니다.' });
  }
  if (!p.bgm && !p.narrate) {
    out.push({ level: 'warn', text: '지금 설정이면 음악도 내레이션도 없는 무음 영상이 됩니다 — 자막만 남습니다.' });
  }
  if (!p.title) out.push({ level: 'info', text: '제목이 비어 — 첫 장 제목 없이 굽습니다(첫 장에 가게 이름을 넣으면 첫 1초가 살아집니다).' });
  return out;
}

/** 톤 → 노트북 TTS 파라미터(설계 §5②). 화면에 그대로 보여 주고, 오더에는 id 로 보낸다. */
export const TTS_OF_TONE = {
  plain: { rate: '+6%', pitch: '+0Hz', volume: '+0%' },
  hype: { rate: '+18%', pitch: '+6Hz', volume: '+10%' },
  chungcheong: { rate: '-4%', pitch: '-3Hz', volume: '+0%' }
};

/**
 * 톤 → 글쓰기 지시문 (2026-11-28) — 칩이 TTS 속도만 바꾸던 것을 글·자막 쪽에도 잇는다.
 *  · 노트북 초안 프롬프트에는 concept.hint 가 '지시:' 한 줄로 들어간다(hub-agent/lib/draft.js:380).
 *    그래서 톤 지시를 hint 끝에 붙여 보낸다 — 새 계약·GAS 배포 없이 실제 글에 닿는 길이다.
 *  · 내레이션 큐 톤은 hype 만 노트북 어휘다(hype|calm). 담백·충청도는 calm 으로 읽힌다.
 */
export const TONE_BRIEF = {
  plain: [
    '톤: 담백 — 형용사 대신 사실, 감탄 대신 숫자.',
    '문장은 짧게 끝내고, 결론은 마지막에 한 번만 말한다.'
  ].join(' '),
  hype: [
    '톤: 호들갑 — “진짜”, “이건 못 참지”, “미쳤다” 같은 감탄을 문단마다 한 번까지.',
    '느낌표는 남발하지 말고 결정적인 한 곳에만. 과장은 사실 위에서만(숫자·경험을 바꾸지 않는다).'
  ].join(' '),
  chungcheong: [
    '톤: 충청도 아저씨 — “~유”, “~디유”, “그려”, “허여” 같은 어미와 느린 말투.',
    '비유는 동네 일상에서 가져오고, 칭찬도 겸손하게 돌려 말한다. 숫자·사실은 그대로 둔다.'
  ].join(' ')
};

/** AI 에게 가는 지시의 길이 — 허브 서버(gas/Orders.gs DRAFT_MAX_HINT)와 노트북(lib/draft.js)이 여기서 자른다. */
const HINT_MAX = 200;

/**
 * AI 에게 가는 한 줄 — 내 한 줄 지시 / 노하우 / 톤 (2026-12-29 노하우 추가).
 * 노하우는 중간에 자르면 뜻이 뒤집힐 수 있어, 톤까지 다 넣고 남는 자리에 들어가는 것만 싣는다. used = 실제로 실린 것.
 */
export function hintParts(hint, toneId, notes) {
  const user = String(hint == null ? '' : hint).replace(/\s+/g, ' ').trim().slice(0, 120);
  const brief = TONE_BRIEF[toneId] || TONE_BRIEF.plain;
  const join = (list) => [user, list.length ? '노하우: ' + list.map((k) => k.title).join(' · ') : '', brief].filter(Boolean).join(' / ');
  const used = [];
  (notes || []).forEach((k) => { if (join(used.concat(k)).length <= HINT_MAX) used.push(k); });
  return { text: join(used).slice(0, HINT_MAX), used: used };
}

export function toneHint(hint, toneId, notes) {
  return hintParts(hint, toneId, notes).text;
}

/** 내레이션 큐에 칩 톤을 입힌다 — 노트북이 아는 어휘는 hype · calm 둘뿐이다. */
export function applyToneToCues(cues, toneId) {
  const list = Array.isArray(cues) ? cues : [];
  const tone = toneId === 'hype' ? 'hype' : 'calm';
  return list.map((c) => {
    if (Array.isArray(c)) {
      const out = c.slice(0, 4);
      out[3] = tone;
      if (out.length < 4) out[3] = tone;
      return out;
    }
    if (c && typeof c === 'object') return Object.assign({}, c, { tone: tone });
    return c;
  });
}

/** hint 는 AI 에게만 가는 말, cover 는 피드 첫 장과 캡션에 그대로 찍히는 말이다(2026-12-29 분리). */
export function defaultConcept() {
  return { kind: 'review', tone: 'plain', hint: '', cover: '' };
}

/* ────────────────────────── 재료 ────────────────────────── */

export function emptyMaterials() {
  return {
    photos: [],
    place: { name: '', naver_url: '', kakao_url: '' },
    content: {
      memo: '', hours: '', closed_days: '', price_menu: '', parking: '', wait_time: '',
      tel: '', address: '', region_dong: '', category: ''
    },
    concept: defaultConcept(),
    /* 15초 · 목소리 켜짐 = 지금 영상 기준(docs/VIDEO_V3_TREND_STANDARD_v1.md §1, 2026-12-29) */
    video: { length_sec: 15, mv: defaultMv(), narrate: true, bgm: '', bgm_volume_db: -18, karaoke: KARAOKE_DEFAULT, platform: 'all', platform_choice: 'all', media: [], media_caption_size: 'md', media_karaoke: false },
    knowhow: {},   // 사람이 고른 노하우 { blog: [번호], video: [번호] } — 없으면 자동으로 고른다(js/knowhow.js)
    compliance: { paid: false, ownMoney: false, blogseTopic: '' }   // 공개 표시(협찬·내돈내산)와 블로그씨 주제
  };
}

/** 얕은 병합이 아니라 재료 한 벌을 통째로 맞춘다(빠진 키를 기본값으로 채운다). */
export function normalizeMaterials(raw) {
  const base = emptyMaterials();
  const m = raw && typeof raw === 'object' ? raw : {};
  const out = {
    photos: Array.isArray(m.photos) ? m.photos.map(normalizePhoto).filter((p) => p.name) : [],
    place: Object.assign(base.place, m.place && typeof m.place === 'object' ? m.place : {}),
    content: Object.assign(base.content, m.content && typeof m.content === 'object' ? m.content : {}),
    concept: Object.assign(base.concept, m.concept && typeof m.concept === 'object' ? m.concept : {}),
    video: Object.assign(base.video, m.video && typeof m.video === 'object' ? m.video : {}),
    knowhow: {}
  };
  const comp = m.compliance && typeof m.compliance === 'object' ? m.compliance : {};
  out.compliance = { paid: comp.paid === true, ownMoney: comp.ownMoney === true, blogseTopic: String(comp.blogseTopic || '') };
  ['blog', 'video'].forEach((f) => { if (m.knowhow && Array.isArray(m.knowhow[f])) out.knowhow[f] = m.knowhow[f].map(String); });
  const len = Number(out.video.length_sec);
  out.video.length_sec = VIDEO_LENGTHS.indexOf(len) >= 0 ? len : 15;
  out.video.mv = normalizeMv(out.video.mv);
  // 소리 — bgm '' = 자동(보관함 첫 곡), 'none' = 음악 없음(사람이 고른 값)
  out.video.narrate = out.video.narrate === true;
  out.video.bgm = String(out.video.bgm || '');
  out.video.bgm_volume_db = Number.isFinite(Number(out.video.bgm_volume_db)) ? Number(out.video.bgm_volume_db) : -18;
  /* 카드에 올린 영상 목록(2026-11-30, P2) — 값 정리는 js/videoMediaPlan.js 한 곳이 한다(여기서는 배열인지만 본다).
     창작된·모드른 저장값이 목록을 깨지 않게 배열만 보장하고, 화면이 열릴 때 normalizeMediaList 로 다시 정리한다. */
  out.video.media = Array.isArray(out.video.media) ? out.video.media : [];
  /* 자막 크기 프리셋 id — 단일 원천은 js/videoMediaPlan.js CAPTION_SIZES(test/run.js 가 대조한다). */
  const csz = String(out.video.media_caption_size || '');
  out.video.media_caption_size = ['sm', 'md', 'lg'].indexOf(csz) >= 0 ? csz : 'md';
  out.video.media_karaoke = out.video.media_karaoke === true;
  // 올릴 곳 · 자막 연출(2026-11-29) — 옛 저장값에는 없으므로 비면 기본(all · word).
  //   platform_choice 는 칩 위치(클립은 오더 값이 all 이라 따로 둔다), platform 은 오더에 실릴 값.
  //   옛 저장값이 platform 만 들고 있으면(칩이 없던 판) 그 값으로 칩 위치를 되살린다.
  const rawVideo = (m.video && typeof m.video === 'object') ? m.video : {};
  out.video.karaoke = normalizeKaraoke(out.video.karaoke);
  const plch = String(rawVideo.platform_choice == null ? '' : rawVideo.platform_choice).trim().toLowerCase();
  const plraw = String(rawVideo.platform == null ? '' : rawVideo.platform).trim().toLowerCase();
  out.video.platform_choice = PLATFORM_CHOICES.map((c) => c.id).indexOf(plch) >= 0 ? plch
    : (PLATFORM_MODES.indexOf(plraw) >= 0 && plraw !== 'off' ? plraw : 'all');
  out.video.platform = choicePlatform(out.video.platform_choice);
  if (CONCEPT_KINDS.map((k) => k.id).indexOf(out.concept.kind) < 0) out.concept.kind = 'review';
  if (TONES.map((t) => t.id).indexOf(out.concept.tone) < 0) out.concept.tone = 'plain';
  Object.keys(out.content).forEach((k) => { out.content[k] = out.content[k] == null ? '' : String(out.content[k]); });
  return out;
}

export function normalizePhoto(p) {
  const o = p && typeof p === 'object' ? p : {};
  return {
    id: String(o.id || ''),
    name: String(o.name || ''),
    role: String(o.role || ''),
    order: Number.isFinite(Number(o.order)) ? Number(o.order) : null,
    caption: String(o.caption || ''),
    /* 사진 한 줄 메모(2026-11-25) — 이 사진에서 내가 본 사실. 캡션·애드리브가 추정 대신 이걸 쓴다.
       60자 상한은 코드포인트 기준(이모지 경계에서 글자가 깨지지 않게, cue2 QA). */
    memo: clipChars(String(o.memo || ''), STYLE_DNA.caption.memo_max),
    bytes: Number(o.bytes) || 0,
    width: Number(o.width) || 0,
    height: Number(o.height) || 0,
    uploaded: !!o.uploaded,
    manual: !!o.manual
  };
}

/* ────────────────────────── 사진 역할·자동 배치 ────────────────────────── */

/* 설계 §4.1 기본 순서: 외관(1~2) → 메뉴판(1) → 음식(4~14) → 분위기(15~18) → 영수증·마무리(19~22) */
export const PHOTO_ROLES = ['외관', '메뉴판', '음식', '분위기', '마무리'];
const ROLE_ORDER = { '외관': 0, '메뉴판': 1, '음식': 2, '분위기': 3, '마무리': 4 };
const ROLE_RULES = [
  ['마무리', /(영수증|receipt|계산서|마무리|끝|leave|나오는)/i],
  ['메뉴판', /(메뉴판|메뉴|가격표|menu)/i],
  ['분위기', /(분위기|내부|인테리어|테이블|자리|야장|창가|사람|ambience|table|inside)/i],
  ['외관', /(외관|입구|간판|정문|가게|매장|건물|front|store|sign)/i],
  ['음식', /(음식|고기|삼겹|냉삼|찌개|국수|밥|술|안주|커피|디저트|food|dish|plate)/i]
];

/** 파일 이름으로 역할을 추정한다. 못 알아보면 '음식'(가운데)으로 둔다 — 순서만 정할 뿐 내용은 안 지어낸다. */
export function photoRole(name) {
  const s = String(name || '');
  for (let i = 0; i < ROLE_RULES.length; i++) if (ROLE_RULES[i][1].test(s)) return ROLE_RULES[i][0];
  return '음식';
}

/** 자동 순서 — 역할 순으로 안정 정렬한다(같은 역할 안에서는 올린 순서 그대로). */
export function autoOrderPhotos(photos) {
  const list = (Array.isArray(photos) ? photos : []).map((p, i) => {
    const n = normalizePhoto(p);
    return Object.assign({}, n, { id: n.id || 'p' + String(i + 1).padStart(2, '0'), role: n.role || photoRole(n.name), _i: i });
  });
  list.sort((a, b) => {
    const ra = ROLE_ORDER[a.role] === undefined ? 2 : ROLE_ORDER[a.role];
    const rb = ROLE_ORDER[b.role] === undefined ? 2 : ROLE_ORDER[b.role];
    return ra !== rb ? ra - rb : a._i - b._i;
  });
  return list.map((p, i) => {
    const out = Object.assign({}, p, { order: i + 1 });
    delete out._i;
    return out;
  });
}

const evenly = (list, n) => Array.from({ length: n }, (_, i) => list[n > 1 ? Math.round(i * (list.length - 1) / (n - 1)) : 0]);
const ROLE_FIRST = ['음식', '외관', '메뉴판', '분위기', '마무리'];   // 자리가 모자랄 때 먼저 넣을 역할

/**
 * 쓸 사진 고르기 — 역할마다 한 장씩 먼저 넣고, 남는 자리는 많이 찍은 역할부터 준다. 같은 역할 안에서는 고르게.
 * 앞에서만 자르면 음식과 마무리가 빠지고, 고르게만 고르면 한 장뿐인 메뉴판이 빠진다(2026-12-29).
 */
export function pickPhotos(list, count) {
  const groups = PHOTO_ROLES.map((role) => list.filter((p) => (ROLE_ORDER[p.role] === undefined ? '음식' : p.role) === role));
  const take = groups.map(() => 0);
  const want = (i) => (take[i] >= groups[i].length ? -1 : take[i] ? groups[i].length / (take[i] + 1) : 1000 - ROLE_FIRST.indexOf(PHOTO_ROLES[i]));
  for (let left = Math.min(count, list.length); left > 0; left -= 1) {
    take[groups.reduce((best, g, i) => (want(i) > want(best) ? i : best), 0)] += 1;
  }
  return [].concat(...groups.map((g, i) => evenly(g, take[i])));
}

/** 이 포맷에서 쓸 사진 장수. 블로그 18~22 · 영상 11/8/15 · 피드 6. 가진 장수가 모자라면 가진 만큼.
 *  15초가 11장인 이유: 지금 기준이 화면 전환 10번 이상 · 20.5초 이하다. 12장부터는 목소리를 넣으면 넘칠 수 있다(2026-12-29). */
export function photoCountFor(format, opts) {
  const o = opts || {};
  const have = Number(o.available);
  const target = (function () {
    if (format === 'blog') return 22;
    if (format === 'feed') return 6;
    if (format === 'video') {
      const len = Number(o.lengthSec);
      if (len === 15) return 11;
      if (len === 60) return 15;
      return 8;
    }
    return 0;
  })();
  if (!Number.isFinite(have) || have < 0) return target;
  return Math.min(have, target);
}

export function photoPlanFor(format, opts) {
  const o = opts || {};
  const ordered = autoOrderPhotos(o.photos || []);
  const target = photoCountFor(format, { lengthSec: o.lengthSec });
  const count = photoCountFor(format, { available: ordered.length, lengthSec: o.lengthSec });
  const min = format === 'video' ? 5 : 1;
  const photos = pickPhotos(ordered, count);
  return {
    count: count,
    target: target,
    min: min,
    enough: count >= min,              // 렌더·제작이 가능한 최소 장수
    meets_target: count >= target,     // 이 길이에 권장하는 장수(모자라도 렌더는 된다)
    missing: Math.max(0, target - count),
    photos: photos,
    rest: ordered.filter((p) => photos.indexOf(p) < 0)
  };
}

/** 영상에 사진이 어떻게 쓰이는지 한 줄로. */
export function photoPlanLine(plan) {
  const have = plan.photos.length + plan.rest.length;
  if (!plan.enough) return '사진이 ' + plan.min + '장은 있어야 만들 수 있어요(지금 ' + have + '장). 이 길이에는 ' + plan.target + '장이 좋습니다.';
  if (plan.rest.length) return '사진 ' + have + '장 중 ' + plan.count + '장을 고르게 씁니다(' + plan.photos.map((p) => p.order).join('·') + '번).';
  return '사진 ' + have + '장을 씁니다.' + (plan.meets_target ? '' : ' ' + plan.target + '장이면 화면이 더 자주 바뀌어 좋습니다.');
}

/** 접힌 재료 바에 보일 한 줄: "사진 12장 · 미미삼겹 · 맛집 리뷰" */
export function materialSummary(materials) {
  const m = normalizeMaterials(materials);
  const bits = [];
  bits.push('사진 ' + m.photos.length + '장');
  if (m.place.name.trim()) bits.push(m.place.name.trim());
  bits.push(conceptKindLabel(m.concept.kind) + (m.concept.hint.trim() ? ' · ' + m.concept.hint.trim().slice(0, 20) : ''));
  return bits.join(' · ');
}

/** 가게 팩트(슬롯 엔진·조립기가 쓰는 키)로 옮긴다. */
export function factsOf(materials) {
  const m = normalizeMaterials(materials);
  const c = m.content;
  return {
    place_name: m.place.name.trim(),
    region_dong: c.region_dong.trim(),
    category: c.category.trim(),
    cluster_id: '',
    target_keywords: '',
    naver_place_url: m.place.naver_url.trim(),
    hours: c.hours.trim(),
    closed_days: c.closed_days.trim(),
    parking: c.parking.trim(),
    wait_time: c.wait_time.trim(),
    price_menu: c.price_menu.trim(),
    tel: c.tel.trim(),
    address: c.address.trim(),
    receipt_verified: false
  };
}

export function hasMaterial(materials) {
  const m = normalizeMaterials(materials);
  return !!(m.place.name.trim() || m.content.memo.trim() || m.photos.length);
}

/* ────────────────────────── 블로그 키트(즉시·0토큰) ────────────────────────── */

const FILL = '[채우기]';

/** 가격 문자열에서 첫 숫자 덩어리만("삼겹 16,000원 · 짜파게티 6,500원" → "16,000원"). */
export function firstPrice(text) {
  const m = String(text || '').match(/([0-9][0-9,]{2,})\s*원/);
  return m ? m[1] + '원' : '';
}

export function titleOptions(materials, opts) {
  const m = normalizeMaterials(materials);
  const o = opts || {};
  return styleTitleOptions(m, {
    photoCount: o.photoCount,
    kind: m.concept.kind,
    topic: o.topic || ''
  });
}

/**
 * 사진을 문단 사이에 자동 배치한다. 사진 수가 문단보다 많으면 한 문단에 여러 장(첫 문단 앞=표지).
 * 사용자가 직접 순서를 만진 사진(manual)은 그 순서를 유지한다(자동 재정렬은 안 만진 것만).
 */
export function planPhotoPositions(blocks, photos) {
  const list = Array.isArray(blocks) ? blocks : [];
  const ps = Array.isArray(photos) ? photos : [];
  if (!ps.length) return [];
  const out = [];
  const slots = list.length + 1;               // 0 = 본문 앞(표지 자리)
  for (let i = 0; i < ps.length; i++) {
    const slot = i < slots ? i : (i % slots);
    out.push({ photo: ps[i].name, role: ps[i].role, caption: ps[i].caption || '', slot: slot, after_block: slot === 0 ? null : list[slot - 1].id || ('U' + String(slot).padStart(2, '0')) });
  }
  return out;
}

/** 빈 슬롯에만 15~25자 사실 묘사 캡션.
 *  우선순위(2026-11-26, cue2 QA — 문서 BLOG_TITLE_PHOTO_MEMO_v1 과 통일):
 *  사진 한 줄 메모(내가 본 사실) → 직접 쓴 캡션 → 역할 추정. */
export function captionFor(photo, materials) {
  const p = photo || {};
  if (String(p.memo || '').trim()) return clipLine(String(p.memo).trim(), STYLE_DNA.caption.max_chars);
  if (String(p.caption || '').trim()) return String(p.caption).trim();
  const m = normalizeMaterials(materials);
  const role = p.role || photoRole(p.name);
  const place = m.place.name.trim();
  const price = firstPrice(m.content.price_menu);
  const byRole = {
    '외관': place ? place + ' 입구 모습' : '가게 입구 모습',
    '메뉴판': price ? '메뉴판 — ' + price + '부터' : '메뉴판 사진',
    '음식': m.content.category.trim() ? m.content.category.trim() + ' 메뉴' : '주문한 메뉴',
    '분위기': place ? place + ' 안쪽 자리' : '매장 안쪽 분위기',
    '마무리': '계산하고 나오는 길'
  };
  return byRole[role] || '현장 사진';
}

/** 음식 글인가 — 메뉴 묘사 린터를 음식 글에만 강제한다(차·보험·예산 글에 메뉴를 요구하지 않는다). */
export function isFoodPost(materials) {
  const m = normalizeMaterials(materials);
  const s = [m.content.category, m.content.price_menu, m.concept.hint, m.place.name, m.content.memo].join(' ');
  return /(맛집|고기|삼겹|오겹|국밥|식당|분식|카페|커피|베이커리|빵|한식|일식|중식|양식|술집|호프|포차|계란|국물|안주|먹었|시켜|메뉴)/.test(s);
}

/**
 * 블로그 붙여넣기 키트 — 제목 3안 · 원문 그대로의 본문 · 사진 위치표 · 링크카드 자리 · 붙이는 순서.
 *  AI 없이 만든다(토큰 0). AI 초안은 이 키트의 '사이 문장·캡션·마무리'만 채운다.
 */
export function buildBlogKit(input) {
  const i = input || {};
  const materials = normalizeMaterials(i.materials);
  const blocks = (Array.isArray(i.blocks) ? i.blocks : splitUserBlocks(materials.content.memo))
    .filter((b) => b && String(b.text || '').trim());
  const ps = autoOrderPhotos(i.photos || materials.photos);
  const plan = planPhotoPositions(blocks, ps);
  const captions = plan.map((x) => {
    const p = ps.find((q) => q.name === x.photo) || {};
    /* auto = 허브가 지어낸 캡션(사진 메모·직접 쓴 캡션이 없을 때만). 메모는 내가 쓴 사실이라 AI 가 못 덮는다. */
    return { name: x.photo, role: x.role, text: captionFor(p, materials), auto: !String(p.memo || '').trim() && !String(p.caption || '').trim() };
  });
  const titles = titleOptions(materials, { photoCount: ps.length });
  // 추천 제목(SEO)에서 넘어왔으면 그 제목을 1안으로 둔다 — 내가 고른 제목을 다시 뽑지 않는다.
  const chosen = String(i.title || '').trim().slice(0, 80);
  const titleList = chosen ? [chosen].concat(titles.filter((t) => t !== chosen)) : titles;
  const links = (Array.isArray(i.links) ? i.links : []).filter((l) => l && String(l.url || '').trim())
    .map((l) => ({ url: String(l.url).trim(), title: String(l.title || '').trim() }));

  /* 공개 표시·네이버 기능 자동화(2026-11-24) — 사람이 체크하지 않아도 키트에 들어가게 한다.
     · 대가성: 메모에 체험·협찬 표현이 있거나 사용자가 [대가 받음]을 켰으면 본문 맨 앞에 표시 문구.
     · 충돌: 내돈내산 + 제휴 링크가 같이 있으면 제휴 링크 URL만 본문에서 걷어 링크 카드 자리로 옮긴다. */
  const baseText = blocks.map((b) => b.text).join('\n\n');
  const paidFlag = (i.compliance && i.compliance.paid === true) || analyzeCompliance(baseText).paid;
  const ownFlag = (i.compliance && i.compliance.ownMoney === true) || /내돈내산/.test(baseText);
  const disclosure = paidFlag ? withDisclosureNote(baseText) : { body: baseText, added: false };
  let compliance = analyzeCompliance(disclosure.body);
  let pulledLinks = [];
  let safeBlocks = blocks.map((b) => String(b.text || ''));
  if (compliance.conflict || (ownFlag && compliance.profitLinks.length)) {
    const strip = stripProfitLinks(safeBlocks.join('\n\n'));
    pulledLinks = strip.removed.slice();
    safeBlocks = safeBlocks.map((t) => stripProfitLinks(t).body);
    compliance = analyzeCompliance(safeBlocks.join('\n\n'));
  }
  const native = nativeSteps({
    place: materials.place.name, category: materials.content.category,
    memo: baseText, paid: paidFlag, blogseTopic: (i.blogseTopic || '')
  });
  if (ownFlag && !paidFlag) {
    /* 내돈내산을 골랐으면 '내돈내산 인증' 단계를 맨 앞으로 고정한다. */
    const idx = native.findIndex((n) => n.id === 'own_money');
    if (idx > 0) native.unshift(native.splice(idx, 1)[0]);
  }
  pulledLinks.forEach((u) => { if (!links.some((l) => l.url === u)) links.push({ url: u, title: '(내돈내산 글에서 뺀 제휴 링크)' }); });

  const lines = [];
  lines.push('■ 제목 후보 3');
  titles.forEach((t, n) => lines.push((n + 1) + ') ' + t));
  lines.push('');
  lines.push('■ 본문 — 내가 쓴 문단은 그대로, 사이 빈 줄에 사진을 넣습니다');
  if (paidFlag) lines.push(DISCLOSURE_TEXT, '');
  if (pulledLinks.length) lines.push('   ⛔ 내돈내산 글이라 제휴 링크 ' + pulledLinks.length + '개를 본문에서 뺐습니다 → [링크 카드 자리] 참고', '');
  const first = plan.filter((x) => x.slot === 0);
  first.forEach((x) => lines.push('   [표지 사진] ' + x.photo + ' — ' + (captions.find((c) => c.name === x.photo) || {}).text));
  blocks.forEach((b, n) => {
    lines.push('');
    lines.push(safeBlocks[n] != null ? safeBlocks[n] : b.text);
    plan.filter((x) => x.after_block === (b.id || 'U' + String(n + 1).padStart(2, '0'))).forEach((x) => {
      lines.push('   [사진] ' + x.photo + ' — ' + (captions.find((c) => c.name === x.photo) || {}).text);
    });
  });
  lines.push('');
  lines.push('■ 마무리 한 문단');
  lines.push(i.outro || (materials.place.name.trim()
    ? materials.place.name.trim() + ' — 위 내용은 직접 가서 확인한 것만 적었습니다. 가기 전에 영업시간은 한 번 더 확인하세요.'
    : FILL + ' 마무리 문단'));
  lines.push('');
  lines.push('■ 링크 카드 자리 ' + (links.length ? links.length + '개' : '(없음 — 넣을 내 글 링크를 정하세요)'));
  links.forEach((l, n) => lines.push((n + 1) + '. ' + (l.title || l.url) + ' → ' + l.url));

  const paste_steps = [
    '네이버 블로그 글쓰기 → 제목은 1안부터',
    '본문 첫 줄에 표지 사진을 넣고 캡션 한 줄',
    '문단을 붙여넣고, 표시된 자리에 사진을 순서대로 넣기(사진당 캡션 1줄)',
    '링크 카드를 ' + (links.length || 0) + '개 붙이기(본문에 URL 줄글 금지)',
    '지도·영업시간은 네이버 place 정보로 한 번 더 확인',
    '임시저장 → 내가 직접 읽고 발행'
  ];

  // 2줄 호흡 점검 — 원문은 그대로 두고 '지금 어떤 상태인지'만 계산한다(고치기는 사용자가 누를 때).
  const bodyText = safeBlocks.join('\n\n');
  const rhythm = {
    stats: rhythmStats(bodyText),
    issues: lintRhythm(bodyText),
    preset: (materials.concept && materials.concept.tone) || 'plain'
  };

  /* 레이 님 스타일 DNA 뼈대(2026-11-25, #50347) — 0토큰. kit.text(평문 키트)는 그대로 두고 따로 담는다.
     화면은 이 본문을 먼저 보여 주고, 예전 평문 키트는 '접어 두기'로 남긴다. */
  const styleOfKit = (function () {
    try {
      const kind = styleKindOf(materials.concept && materials.concept.kind, !!materials.place.name.trim());
      const bp = buildStyleSkeleton({
        materials: materials, links: links, kind: kind, photos: ps,
        self: String(i.self || '').trim(), topic: String(i.topic || '').trim()
      });
      return {
        kind: kind,
        text: bp.text,
        slots: bp.slots,
        facts_missing: bp.slots.length,
        food: isFoodPost(materials),
        photo_count: ps.length,
        lint: lintVoiceOf(bp.text, { kind: kind, photoCount: ps.length }),
        quality: lintQualityOf(bp.text, { kind: kind, food: isFoodPost(materials) }),
        version: '2026w48'
      };
    } catch (e) {
      return null;
    }
  })();

  return {
    titles: titleList,
    title_seed: chosen,
    blocks: blocks,
    photo_plan: plan,
    captions: captions,
    outro: i.outro || '',
    links: links,
    paste_steps: mergePasteSteps(paste_steps, native),
    native: native,
    compliance: { state: compliance.state, paid: paidFlag, own_money_flag: ownFlag, added: disclosure.added, conflict: compliance.conflict, own_money: compliance.ownMoney, profit_links: compliance.profitLinks, pulled_links: pulledLinks, notice: paidFlag ? DISCLOSURE_TEXT : '' },
    disclosure_body: paidFlag ? disclosure.body : '',
    text: lines.join('\n'),
    rhythm: rhythm,
    style: styleOfKit,
    user_body_sha256: ''
  };
}

/** 키트의 원문 해시(호출자가 채운다 — 브라우저·노드 모두 crypto.subtle 필요). */
export async function signKit(kit) {
  const text = userBodyText((kit && kit.blocks) || []);
  return Object.assign({}, kit, { user_body_sha256: await sha256Hex(text) });
}

/* ────────────────────────── 인스타 피드(4:5 카드 6장) ────────────────────────── */

export const FEED_CARDS = 6;

export function buildFeedCards(input) {
  const i = input || {};
  const materials = normalizeMaterials(i.materials);
  const ps = photoPlanFor('feed', { photos: i.photos || materials.photos }).photos;   // 6장보다 많으면 역할마다 한 장씩 먼저 — 앞에서만 쓰면 외관 사진만 이어졌다(2026-12-29)
  const c = materials.content;
  const place = materials.place.name.trim();
  const dong = c.region_dong.trim();
  const cat = c.category.trim();
  const firstBlock = (Array.isArray(i.blocks) ? i.blocks : splitUserBlocks(c.memo))[0];
  const pick = (n) => (ps.length ? ps[n % ps.length].name : '');

  const cards = [
    {
      no: 1, type: 'cover', kicker: [dong, cat].filter(Boolean).join(' · ') || FILL, headline: place || FILL,
      body: String(materials.concept.cover || '').trim() || '확인한 것만 적었습니다', photo: pick(0), role: '외관'
    },
    {
      no: 2, type: 'body', kicker: '가는 길 · 영업', headline: c.hours.trim() || FILL,
      body: [c.closed_days.trim() ? '휴무 ' + c.closed_days.trim() : '', c.parking.trim() ? '주차 ' + c.parking.trim() : '', c.address.trim(), c.tel.trim()].filter(Boolean).join(' · ') || FILL,
      photo: pick(1), role: '외관'
    },
    {
      no: 3, type: 'body', kicker: '메뉴 · 가격', headline: firstPrice(c.price_menu) || FILL,
      body: c.price_menu.trim() || FILL, photo: pick(2), role: '메뉴판'
    },
    {
      no: 4, type: 'body', kicker: '실제로 겪은 것', headline: (firstBlock && String(firstBlock.text || '').split('\n')[0].slice(0, 28)) || FILL,
      body: firstBlock ? String(firstBlock.text).slice(0, 120) : FILL, photo: pick(3), role: '음식'
    },
    {
      no: 5, type: 'quote', kicker: '알아두면', headline: c.wait_time.trim() || FILL,
      body: c.wait_time.trim() ? '대기 시간' : FILL,
      photo: pick(4), role: '분위기'
    },
    {
      no: 6, type: 'cta', kicker: '저장해 두세요', headline: (place ? place + ' · ' : '') + '저장해 두세요',
      body: [dong, cat].filter(Boolean).join(' · ') || FILL, photo: pick(5), role: '마무리'
    }
  ];
  return cards;
}

export function feedCaption(materials) {
  const m = normalizeMaterials(materials);
  const place = m.place.name.trim();
  const dong = m.content.region_dong.trim();
  const bits = [place ? '[' + (dong || '대전') + '] ' + place : FILL];
  bits.push(String(m.concept.cover || '').trim() || '확인한 것만 적었어요.');
  if (m.content.price_menu.trim()) bits.push('가격은 ' + (firstPrice(m.content.price_menu) || FILL) + '부터.');
  bits.push('자세한 건 사진 순서대로 보세요.');
  return bits.join(' ');
}

export function hashtagsOf(materials) {
  const m = normalizeMaterials(materials);
  const tags = [];
  const add = (t) => { const s = String(t || '').replace(/[^0-9A-Za-z가-힣_]/g, ''); if (s && tags.indexOf('#' + s) < 0) tags.push('#' + s); };
  if (m.content.region_dong.trim()) add(m.content.region_dong.trim());
  if (m.content.region_dong.trim() && m.content.category.trim()) add(m.content.region_dong.trim() + m.content.category.trim());
  if (m.content.category.trim()) add(m.content.category.trim());
  add(conceptKindLabel(m.concept.kind).replace(/\s+/g, ''));
  if (m.place.name.trim()) add(m.place.name.trim());
  add('대전맛집');
  return tags.slice(0, 5);
}

/* ────────────────────────── AI 초안 오더(content_draft) ────────────────────────── */

export const DRAFT_PAYLOAD_LIMIT = 3500;   // 큐 한도 4,000자 — 넘으면 payload_source:'drive'

/* 초안 모드 (2026-11-28, docs/REWRITE_MODE_v1.md)
 *  · preserve(기본): 원문 문단을 **글자 그대로** 두고 사이 문장만 받는다. 모드를 안 보내면 예전과 100% 같다.
 *  · rewrite: 원문은 재료로만 쓰고 문장·호흡·말맛을 새로 쓴다. 사실(숫자·가격·장소)은 사실 대조로 잠근다.
 *    rewrite 는 지금 블로그만 — 영상 대본은 장면·비트 검사와 엇갈릴 수 있어 다음 단계다. */
export const DRAFT_MODES = ['preserve', 'rewrite'];

/** 화면·오더의 모드 값을 계약 범위로 좁힌다(모르는 값·영상은 preserve). */
export function normalizeDraftMode(mode, format) {
  const f = format === 'video' ? 'video' : 'blog';
  const m = String(mode || '').toLowerCase();
  return (m === 'rewrite' && f === 'blog') ? 'rewrite' : 'preserve';
}

export function payloadChars(obj) {
  try { return JSON.stringify(obj || {}).length; } catch (e) { return 0; }
}

/**
 * 노트북에 보낼 content_draft 요청을 만든다. notes 는 이번 원고에 쓸 노하우(js/knowhow.js pickKnowhow).
 *  · USER 블록은 \n\n 단위로 쪼개 각각 sha256 을 붙인다 — 노트북이 사이에만 문장을 넣고,
 *    허브가 돌려받은 결과의 USER 블록을 다시 해싱해 다르면 폐기한다(3중 잠금).
 *  · 직렬화가 3,500자를 넘으면 blocks·facts 를 빼고 payload_source:'drive' 로 보낸다
 *    (워커가 get_content_detail 로 카드 payload 의 같은 값을 읽는다 — 먼저 카드에 저장해야 한다).
 */
export async function buildDraftRequest(input) {
  const i = input || {};
  const materials = normalizeMaterials(i.materials);
  const blocks = (Array.isArray(i.blocks) ? i.blocks : splitUserBlocks(materials.content.memo));
  const withHash = [];
  for (let n = 0; n < blocks.length; n++) {
    const b = blocks[n];
    withHash.push({
      id: b.id || 'U' + String(n + 1).padStart(2, '0'),
      origin: 'USER',
      text: String(b.text || ''),
      sha256: await sha256Hex(String(b.text || ''))
    });
  }
  const memo = String(materials.content.memo || '');
  const photos = autoOrderPhotos(i.photos || materials.photos).map((p) => {
    const o = { name: p.name, role: p.role };
    const memo = String(p.memo || '').trim();
    if (memo) o.memo = clipChars(memo, STYLE_DNA.caption.memo_max);
    return o;
  });
  const base = {
    type: 'content_draft',
    content_id: String(i.contentId || ''),
    brand: String(i.brand || 'daejeon_youth'),
    format: i.format === 'video' ? 'video' : 'blog',
    concept: { kind: materials.concept.kind, tone: materials.concept.tone, hint: toneHint(materials.concept.hint, materials.concept.tone, i.notes), tone_brief: TONE_BRIEF[materials.concept.tone] || TONE_BRIEF.plain },
    ask: Object.assign({ titles: 3, bridge: true, captions: true, outro: true, style: true }, i.ask || {}),
    memo_sha256: await sha256Hex(memo),
    media: photos,
    /* 공개 표시(2026-11-24) — 초안 AI 가 협찬 사실을 뒤집거나 '내돈내산'을 쓰지 않게 규칙을 함께 보낸다. */
    compliance: (function () {
      const a = analyzeCompliance(memo);
      return { paid: a.paid, own_money: a.ownMoney > 0, conflict: a.conflict, notice: a.paid ? DISCLOSURE_TEXT : '' };
    })()
  };
  if (i.format === 'video') base.length_sec = materials.video.length_sec;
  /* 모드(2026-11-28) — rewrite 일 때만 필드를 싣는다. preserve 는 필드 자체가 없어 예전 payload 와 같다. */
  if (normalizeDraftMode(i.mode, base.format) === 'rewrite') base.mode = 'rewrite';
  const inline = Object.assign({}, base, { facts: factsOf(materials), blocks: withHash });
  if (payloadChars(inline) <= DRAFT_PAYLOAD_LIMIT) return inline;
  const light = Object.assign({}, base, { payload_source: 'drive', user_body_sha256: await sha256Hex(userBodyText(blocks)) });
  if (payloadChars(light) > DRAFT_PAYLOAD_LIMIT) {
    // 사진 25장 목록까지 넘치면 이름을 줄인다(워커가 카드에서 다시 읽는다).
    light.media = photos.slice(0, 10);
  }
  return light;
}

/**
 * 재작성(rewrite) 초안의 새 본문 문단 — [{id, text}]. rewrite 가 아니거나 본문이 비면 빈 배열이다
 * (그때는 부르는 쪽이 preserve 조립으로 안전하게 돌아간다).
 */
export function rewriteBodyOf(draft) {
  const d = draft && typeof draft === 'object' ? draft : {};
  if (String(d.mode || '') !== 'rewrite') return [];
  const src = Array.isArray(d.body) ? d.body : [];
  return src.map((x, n) => ({
    id: String((x && x.id) || 'P' + String(n + 1).padStart(2, '0')),
    text: String(typeof x === 'string' ? x : ((x && x.text) || '')).replace(/\r\n?/g, '\n').trim()
  })).filter((p) => p.text);
}

/**
 * 승인 카드 한 줄 — 사실 대조·경고 (2026-11-28 rewrite).
 *  · ok:true  → '사실 12개 대조 통과 · 경고 3건'
 *  · ok:false → '사실 12개 대조 · 원문에 없는 숫자 2건 — 사실만 써야 합니다'
 * fact_check 가 없으면(예전 preserve 초안) 경고 수만 알린다.
 */
export function factCheckLine(factCheck, warnings) {
  const f = factCheck && typeof factCheck === 'object' ? factCheck : null;
  const warns = Array.isArray(warnings) ? warnings.length : 0;
  if (!f) return warns ? '경고 ' + warns + '건' : '';
  const checked = Number(f.checked) || 0;
  const invented = Array.isArray(f.invented) ? f.invented.length : 0;
  const missing = Array.isArray(f.missing) ? f.missing.length : 0;
  const head = invented
    ? '사실 ' + checked + '개 대조 · 원문에 없는 숫자 ' + invented + '건'
    : '사실 ' + checked + '개 대조 통과' + (missing ? ' · 원문 숫자 ' + missing + '개 빠짐' : '');
  return head + (warns ? ' · 경고 ' + warns + '건' : '');
}

/**
 * AI 초안 결과와 내 원문을 합쳐 '붙일 수 있는 본문'을 만든다.
 *  · preserve: USER 블록은 손대지 않는다. AI 문장은 블록 **사이**와 빈 캡션에만 들어간다.
 *    결과의 USER 블록이 원문과 다르면(해시 불일치) AI 문장을 버리고 원문만 남긴다 — 덮어쓰지 않는다.
 *  · rewrite: draft.body 문단이 곧 본문이다(원문 블록을 앞에 깔지 않는다). 원문은 화면의 '재료' 영역으로 간다.
 */
export function composeBlogWithDraft(kit, draft) {
  const k = kit || {};
  const d = draft && typeof draft === 'object' ? draft : {};
  const blocks = Array.isArray(k.blocks) ? k.blocks : [];
  const rewritten = rewriteBodyOf(d);
  if (rewritten.length) return composeRewriteBlog(k, d, rewritten);
  const aiBlocks = Array.isArray(d.blocks) ? d.blocks : [];
  const aiByUser = {};
  aiBlocks.forEach((b) => {
    const o = String((b && b.origin) || '').toUpperCase();
    if (o === 'AI_ADD' || o === 'AI') aiByUser[String(b.after || b.after_id || '')] = String(b.text || b.body || '');
  });
  const verified = verifyUserBlocks(blocks, aiBlocks);
  const bridges = Array.isArray(d.bridges) ? d.bridges : (Array.isArray(d.bridge) ? d.bridge : []);
  const lines = [];
  lines.push('■ 제목 후보 3');
  draftTitlesOf(k, d).forEach((t, n) => lines.push((n + 1) + ') ' + t));
  lines.push('');
  lines.push('■ 본문');
  if (k.compliance && k.compliance.paid) lines.push(DISCLOSURE_TEXT, '');
  blocks.forEach((b, n) => {
    lines.push('');
    lines.push(b.text);
    const after = b.id || 'U' + String(n + 1).padStart(2, '0');
    const add = aiByUser[after] || bridges[n] || '';
    // AI 가 쓴 사이 문장만 2줄 호흡으로 나눈다(USER 블록은 손대지 않는다).
    if (verified.ok && add) lines.push(splitLongBlock(add).join('\n\n'));
    const marks = (k.photo_plan || []).filter((x) => x.after_block === after);
    marks.forEach((x) => lines.push('   [사진] ' + x.photo + ' — ' + ((k.captions || []).find((c) => c.name === x.photo) || {}).text));
  });
  lines.push('');
  lines.push('■ 마무리 한 문단');
  lines.push(d.outro ? splitLongBlock(d.outro).join('\n\n') : (k.outro || FILL));
  const caps = Array.isArray(d.captions) ? d.captions : [];
  if (caps.length) {
    lines.push('');
    lines.push('■ 사진 캡션 (빈 칸만 AI — 직접 쓴 캡션은 그대로)');
    (k.captions || []).forEach((c) => {
      const hit = caps.find((x) => x && x.name === c.name);
      lines.push(c.name + ' — ' + (c.auto === false ? c.text : ((hit && hit.text) || c.text)));
    });
  }
  return {
    text: lines.join('\n'),
    mode: 'preserve',
    verified: verified,
    titles: (Array.isArray(d.titles) ? d.titles : k.titles || []).slice(0, 3),
    outro: d.outro || k.outro || '',
    captions: caps
  };
}

/**
 * '내 스타일 본문'의 빈 자리(⟦⟧)를 AI 초안의 첫인사·판정 한 줄·총평·펀치라인으로 채운다(2026-12-28).
 *  · 내가 쓴 문단은 건드리지 않는다. AI 가 안 준 자리는 빈 자리로 남긴다.
 *  · 원문이 바뀐 초안(verified.ok=false)은 채우지 않는다 — 조립본과 같은 규칙.
 */
export function fillStyleWithDraft(style, draft, verified) {
  if (!style || !style.text || !draft || (verified && verified.ok === false)) return style;
  // 노트북은 별점을 ★ 로 보낸다 — 레이 님 글과 점수표는 ⭐ 를 쓴다.
  const rating = (Array.isArray(draft.rating) ? draft.rating : []).map((r) => Object.assign({}, r, { stars: String((r && r.stars) || '').replace(/★/g, '⭐') }));
  const text = fillStyleSlots(style.text, Object.assign({}, draft, { rating: rating }));
  if (text === style.text) return style;
  return Object.assign({}, style, {
    text: text,
    filled: true,
    lint: lintVoiceOf(text, { kind: style.kind, photoCount: style.photo_count || 0 }),
    quality: lintQualityOf(text, { kind: style.kind, food: !!style.food })
  });
}

/**
 * 화면에 보일 제목 3안 — AI 제목이 있으면 그것, 없으면 키트 제목.
 * 추천 제목으로 시작한 작업은 AI 초안이 와도 그 제목을 1안에 남긴다(두 모드 같은 규칙).
 */
function draftTitlesOf(kit, draft) {
  const k = kit || {};
  const d = draft || {};
  const titles = (Array.isArray(d.titles) && d.titles.length ? d.titles : k.titles || []).slice(0, 3);
  const seed = String(k.title_seed || '');
  return seed && titles.indexOf(seed) < 0 ? [seed].concat(titles).slice(0, 3) : titles;
}

/**
 * rewrite 초안 조립 — 제목·본문·마무리·캡션은 AI 것을 쓰고, 원문은 재료로만 돌려준다.
 *  · 본문 문단 안의 줄바꿈(두 줄 호흡)은 그대로 살린다.
 *  · 사진 위치표([사진] …)는 새 문단과 짝이 없으므로 본문에 끼우지 않는다 — 사진 순서·캡션은 아래에 그대로 남는다.
 */
function composeRewriteBlog(kit, draft, body) {
  const k = kit || {};
  const d = draft || {};
  const lines = [];
  lines.push('■ 제목 후보 3');
  draftTitlesOf(k, d).forEach((t, n) => lines.push((n + 1) + ') ' + t));
  lines.push('');
  lines.push('■ 본문');
  if (k.compliance && k.compliance.paid) lines.push(DISCLOSURE_TEXT, '');
  // 첫인사(opener)는 본문과 따로 온다 — 빠뜨리면 글이 인사 없이 시작한다(2026-12-28). 본문이 이미 그 말로 시작하면 넣지 않는다.
  const flat = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
  const opener = String(d.opener == null ? '' : d.opener).trim();
  if (opener && flat(body[0].text).indexOf(flat(opener)) !== 0) lines.push('', opener);
  body.forEach((p) => { lines.push(''); lines.push(p.text); });
  const rating = (Array.isArray(d.rating) ? d.rating : []).filter((r) => r && r.row && (r.stars || r.note));
  if (rating.length) {
    lines.push('', '⭐ 총평');
    rating.forEach((r) => lines.push(r.row + (r.stars ? ' ' + r.stars : '') + (r.note ? ' (' + r.note + ')' : '')));
  }
  lines.push('');
  lines.push('■ 마무리 한 문단');
  lines.push(d.outro ? splitLongBlock(d.outro).join('\n\n') : (k.outro || FILL));
  const caps = Array.isArray(d.captions) ? d.captions : [];
  if (caps.length) {
    lines.push('');
    lines.push('■ 사진 캡션 (빈 칸만 AI — 직접 쓴 캡션은 그대로)');
    (k.captions || []).forEach((c) => {
      const hit = caps.find((x) => x && x.name === c.name);
      lines.push(c.name + ' — ' + (c.auto === false ? c.text : ((hit && hit.text) || c.text)));
    });
  }
  const originParas = (Array.isArray(k.blocks) ? k.blocks : []).map((b) => String(b.text || ''));
  const fact = d.fact_check && typeof d.fact_check === 'object' ? d.fact_check : null;
  return {
    text: lines.join('\n'),
    mode: 'rewrite',
    verified: { ok: true, changed: 0, note: '재작성본입니다 — 문단 해시 대신 사실 대조로 검사했습니다' },
    titles: (Array.isArray(d.titles) ? d.titles : k.titles || []).slice(0, 3),
    outro: d.outro || k.outro || '',
    captions: caps,
    body: body,
    origin_paras: originParas,
    fact_check: fact,
    fact_ok: !fact || fact.ok !== false,
    fact_line: factCheckLine(fact, d.warnings),
    body_chars: Number(d.body_chars) || body.reduce((a, p) => a + p.text.replace(/\s+/g, ' ').length, 0),
    warnings: Array.isArray(d.warnings) ? d.warnings : []
  };
}

/** 결과의 USER 블록이 원문과 같은가 — 화면(허브)에서 마지막으로 다시 본다. */
export function verifyUserBlocks(originBlocks, aiBlocks) {
  const origin = (Array.isArray(originBlocks) ? originBlocks : []).map((b) => String(b.text || ''));
  const fromAi = (Array.isArray(aiBlocks) ? aiBlocks : []).filter((b) => String((b && b.origin) || '').toUpperCase() === 'USER').map((b) => String(b.text || ''));
  if (!fromAi.length) return { ok: true, changed: 0, note: 'AI 가 원문 블록을 돌려주지 않았습니다 — 원문만 남깁니다' };
  let changed = 0;
  origin.forEach((t, i) => { if (fromAi[i] !== t) changed++; });
  return { ok: changed === 0 && fromAi.length === origin.length, changed, note: changed ? '원문 ' + changed + '문단이 달라졌습니다 — AI 문장을 버렸습니다' : '' };
}

/* ────────────────────────── 카드 payload(studio) 읽기·쓰기 ────────────────────────── */

/**
 * payload.studio 를 읽는다. 구 구조(studio 루트에 steps·inputs…)는 studio.formats.video 로 **읽기만** 폴백한다.
 *  · migrated=true 면 아직 구 구조다 — 다음 저장 때 studio.formats.video 로 옮겨진다(루트 키는 지우지 않는다).
 *  · 루트 studio 키를 남겨 두는 이유: 문제가 생기면 읽기 우선순위 한 줄만 되돌리면 원복된다.
 */
export function readStudio(payload) {
  const studio = (payload && payload.studio && typeof payload.studio === 'object') ? payload.studio : {};
  const formats = (studio.formats && typeof studio.formats === 'object') ? studio.formats : null;
  const rootLooksLikeVideo = !!(studio.steps || studio.inputs || studio.plan || studio.render || studio.srt || studio.make);
  const video = formats && formats.video && typeof formats.video === 'object'
    ? formats.video
    : (rootLooksLikeVideo ? studio : {});
  return {
    studio: studio,
    formats: formats || {},
    video: video || {},
    migrated: !(formats && formats.video),
    legacy_root: rootLooksLikeVideo
  };
}

/** studio.formats.<format> 만 바꾼 새 studio 객체(다른 포맷·구 루트 키는 건드리지 않는다). */
export function mergeFormat(studio, format, value) {
  const base = (studio && typeof studio === 'object') ? studio : {};
  const formats = Object.assign({}, (base.formats && typeof base.formats === 'object') ? base.formats : {});
  formats[format] = Object.assign({}, formats[format] || {}, value || {}, {
    saved_at: (value && value.saved_at) || new Date().toISOString()
  });
  const meta = Object.assign({}, base.meta || {}, { format: format, updated_at: new Date().toISOString() });
  return Object.assign({}, base, { meta: meta, formats: formats });
}

/** 재료(사진·장소·내용·컨셉)를 카드 payload 에 남기는 모양. */
export function studioMaterials(materials) {
  const m = normalizeMaterials(materials);
  return {
    place: { name: m.place.name.trim(), naver_url: m.place.naver_url.trim(), kakao_url: m.place.kakao_url.trim() },
    content: Object.assign({}, m.content),
    concept: Object.assign({}, m.concept),
    media: autoOrderPhotos(m.photos).map((p) => {
      const row = { name: p.name, kind: 'photo', role: p.role, order: p.order, caption: p.caption };
      if (!p.uploaded) row.uploaded = false;   // 못 올린 사진만 표시한다 — 다시 열 때 올라간 것으로 착각하지 않게
      const memo = String(p.memo || '').trim();
      if (memo) row.memo = memo;
      return row;
    }),
    video_options: Object.assign({}, m.video),   // 길이·소리·고른 영상 순서 — 카드를 다시 열 때 그대로 돌아오게(2026-12-29)
    knowhow: m.knowhow,
    compliance: m.compliance
  };
}

/**
 * 재료를 studio 문서에 넣는다 — media 는 studio.media(설계 §8), 나머지는 place·concept·content.
 * concept.hint 는 AI 에게 갈 말이다(긴 글은 노트북이 오더 대신 카드의 이 값을 읽는다). 내가 쓴 한 줄은 hint_user 에 둔다.
 */
export function mergeMaterialsIntoStudio(studio, materials, notes) {
  const base = (studio && typeof studio === 'object') ? studio : {};
  const m = studioMaterials(materials);
  return Object.assign({}, base, {
    place: m.place,
    concept: Object.assign({}, m.concept, { hint: toneHint(m.concept.hint, m.concept.tone, notes), hint_user: m.concept.hint }),
    content: m.content,
    media: m.media,
    video_options: m.video_options,
    knowhow: m.knowhow,
    compliance: m.compliance
  });
}

/** 카드 payload 의 재료를 다시 읽는다(사진 목록은 드라이브 목록과 합쳐 쓴다). */
export function materialsFromStudio(studio) {
  const s = (studio && typeof studio === 'object') ? studio : {};
  const out = emptyMaterials();
  if (s.place && typeof s.place === 'object') out.place = Object.assign(out.place, s.place);
  if (s.concept && typeof s.concept === 'object') {
    out.concept = Object.assign(out.concept, s.concept);
    if (typeof s.concept.hint_user === 'string') out.concept.hint = s.concept.hint_user;
    delete out.concept.hint_user;
  }
  out.knowhow = s.knowhow;
  out.compliance = s.compliance;
  if (s.content && typeof s.content === 'object') out.content = Object.assign(out.content, s.content);
  if (Array.isArray(s.media)) {
    out.photos = s.media.filter((x) => x && (x.kind === 'photo' || x.kind === 'PHOTO' || !x.kind))
      .map((x, i) => normalizePhoto(Object.assign({}, x, { id: x.id || 'card' + (i + 1), uploaded: x.uploaded !== false })));
  }
  const v = (s.formats && s.formats.video) || null;
  if (s.video_options && typeof s.video_options === 'object') out.video = Object.assign(out.video, s.video_options);
  else {   // 2026-12-29 전에 저장한 카드
    if (v && v.length_sec) out.video.length_sec = Number(v.length_sec) || 15;
    if (v && v.mv) out.video.mv = normalizeMv(v.mv);
  }
  return normalizeMaterials(out);
}

const AUTO_CARD_NAME = /^제작 스튜디오 \d{4}-\d{2}-\d{2}$/;

/** 이름을 안 적고 만들어서 날짜로 채워 둔 카드인가 */
export function isAutoCardName(name) {
  return AUTO_CARD_NAME.test(String(name || '').trim());
}

/** 카드 한 장(get_content_detail) → 재료 한 벌. 제작 화면에서 저장한 적 없는 카드(빠른 카드)는 카드 칸에서 채운다. */
export function materialsFromCard(detail) {
  const d = detail || {};
  const row = d.meta || {};
  const m = materialsFromStudio((d.payload || {}).studio);
  const fill = (box, key, value) => { if (!String(box[key] || '').trim()) box[key] = String(value || '').trim(); };
  fill(m.place, 'name', isAutoCardName(row.place_name) ? '' : row.place_name);
  fill(m.place, 'naver_url', row.naver_place_url);
  fill(m.content, 'region_dong', row.region_dong);
  fill(m.content, 'category', row.category);
  return m;
}

/** 재료의 지문 — 카드에 담은 뒤 바뀐 것이 있는지 본다. */
export function materialStamp(materials) {
  const s = JSON.stringify(studioMaterials(materials));
  let n = 5381;
  for (let i = 0; i < s.length; i++) n = ((n * 33) ^ s.charCodeAt(i)) >>> 0;
  return s.length + '-' + n.toString(36);
}

/* ────────────────────────── 화면 문구 ────────────────────────── */

/** 실패 문구 3종(설계 §6) — 문장은 js/uiState.js 한 곳에 있다(다른 화면과 같은 말을 쓰기 위해). */
export function errorText(code) {
  return shortErrorText(code);
}

/** 오더 상태 → 화면 한 줄. 종료 상태면 false(폴링 그만). */
export function orderLine(status, extra) {
  const s = String(status || '').toUpperCase();
  const tail = extra ? ' · ' + extra : '';
  if (s === 'DONE') return { text: '완료 — 결과를 카드에 담았습니다' + tail, done: true, kind: 'ok' };
  if (s === 'FAILED') return { text: '실패 — [다시 시도]를 눌러 주세요' + tail, done: true, kind: 'err' };
  if (s === 'REJECTED') return { text: '거절됨 — 입력을 확인해 주세요' + tail, done: true, kind: 'warn' };
  if (s === 'EXPIRED') return { text: '승인 시간이 지났습니다 — 다시 보내 주세요' + tail, done: true, kind: 'warn' };
  if (s === 'TIMEOUT_REVIEW') return { text: '응답이 없어 확인 대기로 넘겼습니다' + tail, done: true, kind: 'warn' };
  if (s === 'REVIEW_NEEDED') return { text: '사람 확인이 필요합니다' + tail, done: true, kind: 'warn' };
  if (s === 'WAITING_APPROVAL') return { text: '승인을 기다리는 중입니다' + tail, done: false, kind: 'info' };
  if (s === 'RUNNING') return { text: '노트북이 만드는 중입니다' + tail, done: false, kind: 'info' };
  if (s === 'PENDING') return { text: '오더가 접수됐습니다 — 노트북 차례를 기다립니다' + tail, done: false, kind: 'info' };
  return { text: '상태를 가져오는 중입니다' + tail, done: false, kind: 'info' };
}
