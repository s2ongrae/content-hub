/**
 * js/videoMediaPlan.js · 일반 영상의 「카드에 올린 영상 선택」 계산 (2026-11-30, P2)
 *
 * 왜 이 파일이 있나
 *   지금까지 일반 영상은 **사진만** 골라 굽는 길(photoRenderOrder)과, 뮤직비디오의 컷 선택이 따로 있었다.
 *   이 파일은 화면(#/create/video › 일반 영상)이 고른 **사진+영상 섞인 한 줄 목록**을
 *   ① 사람이 읽는 요약(합계·초과) ② 오더 payload ③ 노트북이 실제로 아는 키(sequence) 로 옮긴다.
 *
 * 지켜야 하는 것
 *   · 화면에 보이는 것 = 오더에 실리는 것. 스펙(docs/VIDEO_MEDIA_ORDER_v1.md)의 `media[]`·`caption_options` 를
 *     그대로 싣고, **같은 뜻을 노트북의 기존 계약**(inputs · images · sequence · cuts · karaoke · platform)으로도 싣는다.
 *     노트북은 모르는 키를 버리므로, 여기서 옮겨 싣지 않으면 화면의 순서·트림이 조용히 사라진다.
 *   · 값은 지어내지 않는다 · 영상 길이를 모르면(카드에 올린 파일만 있고 원본을 안 골랐으면) 0 으로 두고
 *     "모르는 영상"으로 표시한다. 모르는 채로 합계를 맞추지 않는다.
 *   · DOM·네트워크 없음(순수 계산) · node 시험이 그대로 부른다.
 *
 * 한도(스펙 P2 제안값 → 실제 코드로 확인한 값)
 *   · 영상 8개 = MV_MAX_CLIPS · gas/Orders.gs RENDER_MAX_INPUTS 와 같은 값
 *   · 파일 500MB(화면 제한) / 카드 선택 합계 1.5GB = uploadVideo.UPLOAD_MAX_BYTES 와 같은 상한
 *   · 트림 후 합계 180초(3분) · 클립 하나 120초 · 최소 컷 0.5초
 *   · sequence 로 옮길 때: 노트북 lib/edit_seq.js MIN/MAX_VIDEO_S(0.3~12초)·MAX_ITEMS(60) 안으로 쪼갠다.
 */

import { photoRenderOrder, MV_MAX_CLIPS, MV_VIDEO_EXT_RE } from './studioLogic.js?v=20261130d';
import { choicePlatform, caption as safeCaption, profile as safeProfile } from './safezone.js?v=20261129b';

export const KINDS = ['video', 'photo'];

export const VM = {
  MAX_VIDEOS: MV_MAX_CLIPS,                       // 8
  CLIP_MAX_SEC: 120,
  TOTAL_MAX_SEC: 180,                             // 3분
  MIN_CLIP_SEC: 0.5,
  FILE_MAX_BYTES: 500 * 1024 * 1024,              // 500MB (화면 제한 · 서버 상한 1.5GB 보다 보수적)
  SELECTION_MAX_BYTES: 1500 * 1024 * 1024,        // 카드의 선택 영상 합계 1.5GB
  PHOTO_SEC_MIN: 1,
  PHOTO_SEC_MAX: 5,
  PHOTO_SEC_DEFAULT: 2,
  PHOTO_ONLY_MIN: 5,                  // 사진만 고른 목록의 최소 장수 — 노트북 lib/kenburns.js MIN_IMAGES
  /* 노트북 lib/edit_seq.js 와 같은 값 · sequence 한 항목의 길이 한도 */
  SEQ_ITEM_MAX_SEC: 12,
  SEQ_ITEM_MIN_SEC: 0.3,
  SEQ_PHOTO_MIN_SEC: 0.6,
  SEQ_PHOTO_MAX_SEC: 15,
  SEQ_MAX_ITEMS: 60,
  THUMB_STEP_SEC: 3
};

/**
 * 자막 크기 프리셋.
 *  스펙의 36/44/52px 은 **미리보기 기준 제안값**이었고, 실제 굽는 캔버스는 1080×1920 이다.
 *  노트북 lib/safezone.js 표의 자막 기본은 68px(all·reels·shorts)·62px(tiktok)이고 줄 길이(cpl)도 그 값에 맞춰져 있다.
 *  44px 를 캔버스로 옮기면 122px 이 되어 안전 상자(cpl 12)를 넘치므로, 스펙의 **비율**(36:44:52 = 0.82:1:1.18)을
 *  지켜 56/68/80 으로 앉혔다. 화면 미리보기는 previewPx 로 그리고, 오더에는 canvas px(size_px)를 싣는다.
 */
export const CAPTION_SIZES = [
  { id: 'sm', label: '작게', px: 56, previewPx: 36 },
  { id: 'md', label: '기본', px: 68, previewPx: 44 },
  { id: 'lg', label: '크게', px: 80, previewPx: 52 }
];
export const CAPTION_SIZE_DEFAULT = 'md';

export function captionSizeById(id) {
  const k = String(id == null ? '' : id).trim().toLowerCase();
  return CAPTION_SIZES.filter((c) => c.id === k)[0] || CAPTION_SIZES[1];
}

/** 화면 미리보기 폭(px)에 맞춘 글자 크기 · 결과(1080 캔버스)와 같은 비율로 보인다. */
export function previewCaptionPx(id, previewWidth) {
  const s = captionSizeById(id);
  const w = Number(previewWidth) > 0 ? Number(previewWidth) : 390;
  return Math.max(8, Math.round((s.px * w) / 1080));
}

/* ────────────────────────── 값 정리 ────────────────────────── */

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(num(v) * 100) / 100;

export function isVideoName(name) {
  return MV_VIDEO_EXT_RE.test(String(name || ''));
}

/**
 * 목록 한 줄 정리. 모르는 줄은 null.
 *  video: { name, kind:'video', trim_start, trim_end, duration_sec, bytes }
 *  photo: { name, kind:'photo', photo_sec }
 */
export function normalizeMediaItem(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const name = String(o.name || '').trim();
  if (!name) return null;
  const kind = String(o.kind || '').trim().toLowerCase() === 'photo' ? 'photo' : (isVideoName(name) ? 'video' : 'photo');
  if (kind === 'photo') {
    const sec = num(o.photo_sec) > 0 ? Math.min(VM.PHOTO_SEC_MAX, Math.max(VM.PHOTO_SEC_MIN, num(o.photo_sec))) : VM.PHOTO_SEC_DEFAULT;
    return { name: name, kind: 'photo', photo_sec: r2(sec) };
  }
  const duration = Math.max(0, r2(o.duration_sec));
  let start = Math.max(0, r2(o.trim_start));
  let end = num(o.trim_end) > 0 ? r2(o.trim_end) : duration;
  if (duration > 0) {
    if (start > duration) start = 0;
    end = Math.min(duration, end > 0 ? end : duration);
    if (end <= start) { start = 0; end = duration; }
  } else {
    end = 0;
    start = 0;
  }
  return { name: name, kind: 'video', trim_start: start, trim_end: end, duration_sec: duration, bytes: Math.max(0, Math.round(num(o.bytes))) };
}

/** 목록 정리 · 같은 이름은 한 번만(순서는 처음 나온 자리). */
export function normalizeMediaList(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  list.forEach((it) => {
    const n = normalizeMediaItem(it);
    if (!n) return;
    if (out.some((x) => x.name === n.name)) return;
    out.push(n);
  });
  return out;
}

/* ────────────────────────── 요약·검사 ────────────────────────── */

/** 트림한 실제 재생 길이(초). 사진은 노출 길이. */
export function itemSeconds(it) {
  if (!it) return 0;
  if (it.kind === 'photo') return num(it.photo_sec) || VM.PHOTO_SEC_DEFAULT;
  const d = num(it.duration_sec);
  if (!d) return 0;
  const s = num(it.trim_start);
  const e = num(it.trim_end) > 0 ? num(it.trim_end) : d;
  return Math.max(0, Math.min(d, e) - Math.max(0, s));
}

/** 초 → 'm:ss' (합계 표시용). */
export function tc(sec) {
  const s = Math.max(0, Math.round(num(sec)));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export function formatBytes(n) {
  const v = num(n);
  if (v <= 0) return '0MB';
  if (v < 1024 * 1024) return Math.max(1, Math.round(v / 1024)) + 'KB';
  if (v < 1024 * 1024 * 1024) return (v / 1048576).toFixed(1).replace(/\.0$/, '') + 'MB';
  return (v / 1073741824).toFixed(2) + 'GB';
}

/**
 * 사람이 보는 요약 + 막아야 할 것.
 *  반환 { videos, photos, totalSec, unknownVideos, bytes, overVideos, overTotal, overBytes, issues[] }
 *  issues: [{ code, level:'warn'|'err', text }] · text 는 화면에 그대로 쓴다(스펙 문구).
 */
export function mediaSummary(raw) {
  const media = normalizeMediaList(raw);
  const videos = media.filter((m) => m.kind === 'video');
  const photos = media.filter((m) => m.kind === 'photo');
  const unknown = videos.filter((v) => !num(v.duration_sec));
  const totalSec = media.reduce((n, m) => n + itemSeconds(m), 0);
  const bytes = videos.reduce((n, v) => n + num(v.bytes), 0);
  const issues = [];
  if (videos.length > VM.MAX_VIDEOS) {
    issues.push({ code: 'too_many_videos', level: 'err', text: '영상은 카드당 ' + VM.MAX_VIDEOS + '개까지예요(지금 ' + videos.length + '개).' });
  }
  videos.forEach((v) => {
    const d = num(v.duration_sec);
    if (d > VM.CLIP_MAX_SEC) {
      issues.push({ code: 'clip_too_long', level: 'err', text: '"' + v.name.slice(0, 30) + '" 이(가) ' + tc(d) + ' 로 ' + Math.round(VM.CLIP_MAX_SEC / 60) + '분을 넘어요. 트림해서 ' + Math.round(VM.CLIP_MAX_SEC / 60) + '분 안으로 줄여 주세요.' });
    }
    if (d > 0 && itemSeconds(v) < VM.MIN_CLIP_SEC) {
      issues.push({ code: 'clip_too_short', level: 'err', text: '"' + v.name.slice(0, 30) + '" 의 남는 구간이 ' + VM.MIN_CLIP_SEC + '초보다 짧아요. 트림을 조금 넓혀 주세요.' });
    }
    if (num(v.bytes) > VM.FILE_MAX_BYTES) {
      issues.push({ code: 'file_too_big', level: 'err', text: '"' + v.name.slice(0, 30) + '" 이(가) ' + formatBytes(v.bytes) + ' · 한 파일 ' + formatBytes(VM.FILE_MAX_BYTES) + ' 까지예요.' });
    }
  });
  if (bytes > VM.SELECTION_MAX_BYTES) {
    issues.push({ code: 'selection_too_big', level: 'err', text: '고른 영상 합계가 ' + formatBytes(bytes) + ' · 카드당 ' + formatBytes(VM.SELECTION_MAX_BYTES) + ' 까지예요. 영상을 줄여 주세요.' });
  }
  if (totalSec > VM.TOTAL_MAX_SEC) {
    /* 스펙 문구 그대로 · 예시 시각은 실제 값으로 채운다 */
    issues.push({ code: 'total_too_long', level: 'err', text: '선택한 구간이 3분을 넘었어요 (예: ' + tc(totalSec) + ' / 3:00). 컷을 줄이거나 트림해 주세요.' });
  }
  /* 사진만 고른 목록은 노트북이 5장부터 받는다(lib/kenburns.js MIN_IMAGES) —
     여기서 막지 않으면 오더는 접수되고 노트북에서 늦게 실패한다(승인 뒤에 알게 된다). */
  if (!videos.length && photos.length && photos.length < VM.PHOTO_ONLY_MIN) {
    issues.push({ code: 'photos_too_few', level: 'err', text: '사진만으로 만드는 영상은 ' + VM.PHOTO_ONLY_MIN + '장 이상이 필요해요(지금 ' + photos.length + '장). 영상을 하나 넣거나 사진을 더 골라 주세요.' });
  }
  if (unknown.length) {
    issues.push({ code: 'unknown_duration', level: 'warn', text: '길이를 모르는 영상 ' + unknown.length + '개는 합계에서 빠져 있어요. 원본 파일을 한 번 고르면 길이·썸네일을 읽습니다.' });
  }
  return {
    media: media,
    videos: videos.length,
    photos: photos.length,
    totalSec: totalSec,
    unknownVideos: unknown.length,
    bytes: bytes,
    overVideos: videos.length > VM.MAX_VIDEOS,
    overTotal: totalSec > VM.TOTAL_MAX_SEC,
    overBytes: bytes > VM.SELECTION_MAX_BYTES,
    blocking: issues.filter((i) => i.level === 'err'),
    issues: issues
  };
}

/** 파일을 고른 직후 검사 · 확장자·500MB. { ok, text } */
export function checkPickFile(file) {
  const f = file || {};
  const name = String(f.name || '');
  if (!isVideoName(name)) return { ok: false, text: 'mp4 · mov · m4v 영상만 올릴 수 있어요: ' + name.slice(0, 30) };
  const size = num(f.size);
  if (size <= 0) return { ok: false, text: '파일이 비어 있어요: ' + name.slice(0, 30) };
  if (size > VM.FILE_MAX_BYTES) {
    return { ok: false, text: name.slice(0, 30) + ' 이(가) ' + formatBytes(size) + ' · 한 파일 ' + formatBytes(VM.FILE_MAX_BYTES) + ' 까지예요. 길이를 줄여 다시 올려 주세요.' };
  }
  return { ok: true, text: '' };
}

/* ────────────────────────── 순서·트림 → sequence ────────────────────────── */

/**
 * 영상 한 구간을 sequence 항목으로 쪼갠다(노트북 edit_seq 는 한 항목 12초까지).
 *  반환 [{ from, to, index }] · index 는 inputs 배열에서의 자리.
 */
export function splitSpan(start, end, index) {
  const s = Math.max(0, r2(start));
  const e = Math.max(s, r2(end));
  const total = e - s;
  if (total < VM.SEQ_ITEM_MIN_SEC) return [];
  const parts = Math.max(1, Math.ceil(total / VM.SEQ_ITEM_MAX_SEC));
  const step = total / parts;
  const out = [];
  for (let i = 0; i < parts; i++) {
    const from = r2(s + step * i);
    const to = i === parts - 1 ? r2(e) : r2(s + step * (i + 1));
    if (to - from < VM.SEQ_ITEM_MIN_SEC) continue;
    out.push({ from: from, to: to, index: index });
  }
  return out;
}

/**
 * 고른 순서 목록 → 노트북 계약.
 *  반환 { inputs, images, sequence, totalSec, ok, reason }
 *  · ok=false 면 sequence 를 만들 수 없다(길이를 모르는 영상이 있다) · 그때는 inputs/images 만 보낸다.
 *  · sequence 가 있으면 노트북은 cuts 보다 sequence 를 먼저 쓴다(lib/render.js).
 */
export function mediaToSequence(raw) {
  const media = normalizeMediaList(raw);
  const inputs = [];
  const images = [];
  const sequence = [];
  let totalSec = 0;
  let unknown = false;
  media.forEach((m) => {
    if (m.kind === 'photo') {
      if (images.indexOf(m.name) < 0) images.push(m.name);
      const sec = Math.min(VM.SEQ_PHOTO_MAX_SEC, Math.max(VM.SEQ_PHOTO_MIN_SEC, itemSeconds(m)));
      sequence.push({ image: m.name, seconds: r2(sec) });
      totalSec += sec;
      return;
    }
    if (inputs.indexOf(m.name) < 0) inputs.push(m.name);
    const d = num(m.duration_sec);
    if (!d) { unknown = true; return; }
    const index = inputs.indexOf(m.name);
    splitSpan(m.trim_start, m.trim_end || d, index).forEach((p) => {
      sequence.push([p.from, p.to, p.index]);
      totalSec += p.to - p.from;
    });
  });
  const ok = !unknown && sequence.length > 0 && sequence.length <= VM.SEQ_MAX_ITEMS;
  return {
    inputs: inputs,
    images: images,
    sequence: ok ? sequence : [],
    totalSec: Math.round(totalSec * 100) / 100,
    ok: ok,
    reason: unknown ? 'unknown_duration' : (sequence.length > VM.SEQ_MAX_ITEMS ? 'too_many_items' : (sequence.length ? '' : 'empty'))
  };
}

/* ────────────────────────── 자막 ────────────────────────── */

/** 자막 큐 정리 · [{start,end,text}] 만 남긴다(숫자·문장). 정렬은 노트북이 한다. */
export function captionsOf(raw) {
  return (Array.isArray(raw) ? raw : []).map((c) => {
    if (Array.isArray(c)) return { start: num(c[0]), end: num(c[1]), text: String(c[2] == null ? '' : c[2]).trim() };
    if (c && typeof c === 'object') return { start: num(c.start), end: num(c.end), text: String(c.text == null ? '' : c.text).trim() };
    return null;
  }).filter((c) => c && c.text && c.end > c.start);
}

/**
 * 자막 옵션 · 화면의 프리셋·토글을 그대로 싣는다(스펙 키).
 *  karaoke_word 는 문장 시각만 있으면 노트북이 어절로 나눠 칠한다(lib/karaoke.js tokens).
 *  그래서 문장이 하나도 없을 때만 끌 수 없다(켜 두면 아무 것도 칠할 곳이 없다).
 */
export function captionOptions(input) {
  const i = input || {};
  const size = captionSizeById(i.sizeId);
  const hasCues = captionsOf(i.captions).length > 0;
  const platform = choicePlatform(i.platformChoice || i.platform || 'all');
  return {
    font: 'Pretendard',
    size_px: size.px,
    karaoke_word: i.karaokeWord === true && hasCues,
    safe_zone: platform
  };
}

/** 어절 카라오케 토글을 켤 수 있는가 · 문장이 있어야 한다. { enabled, why } */
export function karaokeToggle(captions) {
  const n = captionsOf(captions).length;
  return n
    ? { enabled: true, why: '문장 ' + n + '개 · 노트북이 어절을 나눠 말하는 곳만 칠합니다.' }
    : { enabled: false, why: '자막 문장이 아직 없어요. [대본·자막 만들기]를 먼저 누르면 어절 강조를 켤 수 있어요.' };
}

/* ────────────────────────── 오더 payload ────────────────────────── */

/** media[] · 스펙 키 그대로(순서는 배열 자리 = order). */
export function mediaPayload(raw) {
  return normalizeMediaList(raw).map((m, i) => {
    if (m.kind === 'photo') return { name: m.name, kind: 'photo', order: i, exposure_sec: m.photo_sec };
    return {
      name: m.name, kind: 'video', order: i,
      trim_start: m.trim_start, trim_end: m.trim_end, duration_sec: m.duration_sec
    };
  });
}

/**
 * 일반 영상 완제품 오더 · 화면이 고른 것을 그대로.
 *  input: { contentId, brand, media, captions, narration, captionOptions, title, hook, hookSub,
 *           narrate, tone, bgm, bgmVolumeDb, karaoke, platform, series, design, photoSeconds }
 *  반환: photoRenderOrder 의 값 + media[] + caption_options + inputs/sequence
 */
export function videoMediaOrder(input) {
  const i = input || {};
  const media = normalizeMediaList(i.media);
  const seq = mediaToSequence(media);
  const opts = i.captionOptions && typeof i.captionOptions === 'object' ? i.captionOptions : captionOptions({ captions: i.captions, sizeId: i.sizeId, karaokeWord: i.karaokeWord, platformChoice: i.platformChoice || i.platform });
  // 사진은 고른 순서 그대로 넘긴다(파일명 정렬 금지 · 사용자가 정한 순서가 기준).
  const photos = media.filter((m) => m.kind === 'photo').map((m) => m.name);
  const out = photoRenderOrder({
    contentId: i.contentId,
    brand: i.brand,
    images: photos,
    title: i.title,
    hook: i.hook,
    hookSub: i.hookSub,
    captions: captionsOf(i.captions),
    narration: i.narration,
    narrate: i.narrate,
    tone: i.tone,
    bgm: i.bgm,
    bgmVolumeDb: i.bgmVolumeDb,
    karaoke: opts.karaoke_word ? 'word' : 'off',
    platform: opts.safe_zone,
    series: i.series,
    design: i.design
  });
  if (seq.inputs.length) out.inputs = seq.inputs;
  if (seq.images.length) out.images = seq.images;
  if (seq.ok) {
    out.sequence = seq.sequence;
    /* sequence 가 사진 노출을 항목마다 정하므로 장당 길이는 싣지 않는다(두 값이 갈리지 않게). */
    delete out.photo_seconds;
  } else if (!photos.length && i.photoSeconds) {
    out.photo_seconds = r2(i.photoSeconds);
  }
  out.media = mediaPayload(media);
  /* 고른 것이 없으면 caption_options 도 만들지 않는다 · 예전 카드·오더는 글자까지 같다. */
  if (media.length || i.sizeId || i.karaokeWord !== undefined) {
    out.caption_options = {
      font: opts.font || 'Pretendard',
      size_px: num(opts.size_px) || captionSizeById(CAPTION_SIZE_DEFAULT).px,
      karaoke_word: opts.karaoke_word === true,
      safe_zone: opts.safe_zone || 'all'
    };
  }
  if (!media.length) delete out.media;
  return out;
}

/** 오더를 보내기 전에 사람이 볼 경고 · 막는 것(차단)과 알리는 것(주의)을 나눈다. */
export function mediaNotes(summary, seq) {
  const out = [];
  const s = summary || mediaSummary([]);
  (s.blocking || []).forEach((i) => out.push({ level: 'err', text: i.text }));
  (s.issues || []).filter((i) => i.level === 'warn').forEach((i) => out.push({ level: 'warn', text: i.text }));
  if (seq && !seq.ok && seq.reason === 'unknown_duration') {
    out.push({ level: 'warn', text: '길이를 모르는 영상이 있어 영상 먼저 → 사진 순서로 나갑니다. 화면의 섞인 순서대로 굽히려면 원본 파일을 한 번 골라 주세요.' });
  }
  if (seq && seq.ok) {
    out.push({ level: 'info', text: '고른 순서 그대로 굽습니다 · 컷 ' + seq.sequence.length + '개 · 합계 ' + tc(seq.totalSec) + '.' });
  }
  return out;
}

/** 미리보기 상자 · 1080×1920 위에 세이프존·자막 자리를 겹쳐 보인다(플랫폼 칩에 따라 바뀐다). */
export function previewBox(platformId) {
  const prof = safeProfile(platformId) || safeProfile('all');
  const cap = safeCaption(prof);
  return {
    w: 1080, h: 1920,
    x0: prof.x0, x1: prof.x1, y0: prof.y0, y1: prof.y1,
    captionY: cap.bottomY, captionCpl: cap.cpl, captionSize: cap.size, label: prof.label
  };
}
