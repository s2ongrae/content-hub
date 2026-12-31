/**
 * js/createStudio.js — '제작·생성 스튜디오' (#/create, #/create/blog|video|feed) — 2026-11-21 O1
 *
 * 확정 설계(2026-11-20, docs 없음 → downloads/콘텐츠허브_제작생성스튜디오_개편설계) §3~§9.
 *   · ＋ 만들기 하나가 스튜디오가 된다. 포맷 3개(블로그 글 · 영상 · 인스타 피드)를 해시 라우트로 가른다.
 *   · 재료는 4칸 한 벌(사진 · 장소 · 내용 · 컨셉) — 포맷을 바꿔도 유지된다(브랜드별 localStorage + 카드 payload).
 *   · 만드는 일은 두 갈래: 브라우저(토큰 0 · 즉시) / 집 노트북(content_draft · content_render 오더 1회).
 *   · 기존 화면은 지우지 않는다 — create-view.js 는 '#/create/legacy'(채널 조립기)로 남기고,
 *     영상의 6단계(produceView.js)는 영상 포맷 안에 그대로 **마운트**한다.
 *
 * 이름이 studioView.js 가 아닌 이유: js/studioView.js 는 연재 탭의 '숏폼 공방'(훅 채점·EDL·댓글 분류)이 이미
 *   쓰고 있다. 덮어쓰면 그 화면이 사라지므로 새 모듈을 createStudio.js 로 둔다(설계의 '가칭' 자리).
 *
 * 렌더링은 createElement/textContent 만(h()). 폰 360px 에서 가로 스크롤이 없어야 한다(css/studio.css).
 */

import { produceSection } from './produceView.js?v=20261229a';
import { uploadPhoto, deleteUpload, isPhotoFile, PHOTO_MAX_COUNT, bytesToBase64, uploadVideo, listUploads } from './uploadVideo.js?v=20261223a';
import {
  FORMATS, TRACK_B_NOTE, formatsFor, formatLabel, CONCEPT_KINDS, TONES, VIDEO_LENGTHS,
  normalizeMaterials, materialSummary, hasMaterial, autoOrderPhotos, photoRole,
  photoPlanFor, photoPlanLine, photoRenderSeconds, buildBlogKit, signKit, buildFeedCards, feedCaption, hashtagsOf, buildDraftRequest,
  composeBlogWithDraft, fillStyleWithDraft, materialsFromStudio, materialsFromCard, materialStamp, isAutoCardName,
  readStudio, mergeFormat, mergeMaterialsIntoStudio, hintParts,
  DRAFT_MODES, normalizeDraftMode,
  errorText, orderLine, FEED_CARDS,
  photoRenderOrder, photoRenderNotes, pickBgmName, toneLabel,
  MV_DENSITIES, MV_MOODS, MV_LYRIC_MODES, MV_LENGTHS, MV_AUDIO_MAX_BYTES, MV_CHUNK_BYTES, mvLyricLines, mvOrderPayload, mvAudioFileName,
  MV_MAX_CLIPS, MV_VIDEO_EXT_RE, mvClipNames, mvMediaPlan
} from './studioLogic.js?v=20261229a';
import { drawCard, canvasToPng, downloadBlob, cardFileName, FILTER_PRESETS, CARD_THEME, warmCardFonts } from './studioCanvas.js?v=20261130d';
import { saveCardsInOrder, exportHintText, exportProgressText, exportResultText, exportGapMs, isIosLike, CARD_EXPORT_GAP_MS } from './cardExport.js?v=20261127a';
import { photopeaPlan, photopeaHintText } from './photopeaLink.js?v=20261130d';
import {
  WATERMARK_POSITIONS, KARAOKE_CHOICES, normalizeKaraoke, photoWatermarkFor, normalizePhotoWatermark,
  SERIES_PRESETS, SERIES_DEFAULT_EP, SERIES_MAX_EP, normalizeSeries, seriesLabel
} from './designModel.js?v=20261130d';
import { PLATFORM_CHOICES, profile as safeProfile, caption as safeCaption } from './safezone.js?v=20261129b';
import { applyBlogRhythm, rhythmStats, lintRhythm, RHYTHM, PRESETS as TONE_PRESETS } from './blogTone.js?v=20261127c';
import { DISCLOSURE_TEXT, withDisclosureNote, stripProfitLinks } from './blogCompliance.js?v=20261124b';
import { lintAiTone } from './blogAiTone.js?v=20261127c';
import { peekSeoSeed, clearSeoSeed } from './blogSeo.js?v=20261123c';
import { paintAiClip } from './aiClip.js?v=20261214a';
import { copyText } from './clipboard.js?v=20261126a';
import { errorPanel } from './uiState.js?v=20261126a';
/* 카드에 올린 영상 선택 · 혼합 순서 · 자막 크기 (2026-11-30, P2) */
import { videoMediaPanel } from './videoMediaPanel.js?v=20261229a';
import { videoMediaOrder, mediaSummary, mediaNotes } from './videoMediaPlan.js?v=20261229a';
import { fetchPhotoUrl, inThrees } from './cardPhotos.js?v=20261229a';
import { readKnowhow, rankKnowhow, pickKnowhow, refreshKnowhow } from './knowhow.js?v=20261229a';

const LS_MAT = 'contenthub.studio.v1.';
const LS_CARD = 'contenthub.studio.card.';
const LS_SAVED = 'contenthub.studio.saved.';   // 카드에 마지막으로 담은 재료의 지문 — 지금 재료와 다르면 아직 안 담은 것이 있다
const LS_DRAFT_MODE = 'contenthub.studio.draftmode.';   // 블로그 AI 초안 방식(preserve·rewrite) — 브랜드별로 기억한다
const LS_RECENT = 'contenthub.studio.recent.v1';
const POLL_MS = 15000;

const mem = {
  brand: '',
  materials: null,
  cardId: '',
  photos: {},          // id → { file, previewUrl, prepared }
  uploads: null,       // 이 카드에 올라가 있는 파일 목록 — 다시 연 카드의 사진을 읽을 때 한 번만 받는다
  onPreview: null,     // 사진 그림을 새로 읽으면 재료 칸에 알린다 (사진, 주소)
  busy: {},            // 맡긴 일 — '카드 번호 + 일'로 찾는다. 카드를 바꿔도 잊지 않는다
  poll: {},
  kit: null,
  draft: null,
  kitFrom: null,       // kit 를 만든 재료 — 공개 표시만 바꿔 다시 조립할 때 쓴다
  blogDraft: null,     // 블로그 AI 초안 — 영상 draft 와 섞이지 않게 따로 둔다
  blogCardId: '',      // kit·blogDraft 가 어느 카드의 것인지
  blogPaint: 0,        // 결과를 새로 그릴 때마다 +1 — 늦게 온 불러오기가 방금 만든 결과를 덮지 않게
  draftCardId: '',     // 이 draft 가 어느 카드의 것인지 — 카드를 바꾸면 버린다
  track: '',           // 상품 카드의 클립 트랙(product.track) — 수익화면 고정댓글 문구를 보여 준다
  feedFilter: 'none',
  // 사진·카드뉴스 워터마크(2026-11-25) — 기본은 그 카드 트랙의 계정(A @daejeon_daily · B @m2ow.mari, 2026-11-30).
  //   카드마다 그려지고, 끄거나 문구·위치를 바꿀 수 있다. 브랜드를 바꾸면 그 트랙 기본값으로 다시 앉는다.
  watermark: photoWatermarkFor(''),
  mvLinked: false
};

function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* 저장소가 막혀도 화면은 산다 */ } }

/* ────────────────────────── 재료 저장(브랜드별) ────────────────────────── */

const WORK = ['materials', 'cardId', 'photos', 'uploads', 'openMaterials', 'kit', 'kitFrom', 'blogDraft', 'blogCardId', 'draft', 'draftCardId', 'track'];
/* 브랜드 → 접어 둔 작업. 아직 안 올린 사진은 메모리에만 있어서, 브랜드를 바꿀 때 지우면 다시 골라야 한다(2026-12-29) */
const parked = {};

function loadMaterials(brand) {
  if (mem.materials && mem.brand === brand) return mem.materials;
  if (mem.materials) {
    parked[mem.brand] = {};
    WORK.forEach((k) => { parked[mem.brand][k] = mem[k]; });
    mem.photos = {};   // 접어 둔 사진을 아래 swapWork 가 지우지 않게
  }
  const prevBrand = mem.brand;
  mem.brand = brand;
  // 워터마크 문구는 그 트랙 계정이 기본이다 — 브랜드가 바뀌면 새 트랙 기본값으로, 같은 브랜드면 옛 기본값(@s2ongrae)만 지금 계정으로 바꾼다.
  mem.watermark = (prevBrand !== brand || !mem.watermark) ? photoWatermarkFor(brand) : normalizePhotoWatermark(mem.watermark, brand);
  const back = parked[brand];
  if (back) {
    delete parked[brand];
    return Object.assign(mem, back, { blogPaint: mem.blogPaint + 1 }).materials;
  }
  let raw = null;
  try { raw = JSON.parse(lsGet(LS_MAT + brand) || 'null'); } catch (e) { raw = null; }
  swapWork(raw, lsGet(LS_CARD + brand));
  // 이전 방문에서 올리지 못한 사진은 브라우저에 Blob 이 남지 않는다 — 이름만 남기고 '올리기 필요'로 표시한다.
  mem.materials.photos.forEach((p) => { if (!p.uploaded) p.needs_upload = true; });
  return mem.materials;
}

/* ────────────────────────── 작업 한 벌 (카드 번호 + 재료) ──────────────────────────
   2026-12-29 — 둘이 따로 놀았다. 한 번 만든 카드 번호는 지울 길이 없어 다음 글도 그 카드에 덮였고,
   [최근 작업]은 번호만 바꿔서 앞 글의 재료가 그 카드에 저장됐다. 그래서 둘은 swapWork 로만 함께 바꾼다. */

/** 하던 작업을 통째로 갈아 끼운다 — 앞 작업의 사진·대본·결과가 다음 작업에 남지 않는다. */
function swapWork(materials, cardId) {
  Object.keys(mem.photos).forEach((id) => {
    const url = mem.photos[id] && mem.photos[id].previewUrl;
    if (url) { try { URL.revokeObjectURL(url); } catch (e) { /* 무시 */ } }
  });
  Object.assign(mem, {
    materials: normalizeMaterials(materials), cardId: String(cardId || ''), photos: {}, uploads: null, openMaterials: null,
    kit: null, kitFrom: null, blogDraft: null, blogCardId: '', blogPaint: mem.blogPaint + 1,
    draft: null, draftCardId: '', track: ''
  });
}

/** 지금 작업을 붙잡아 둔다. 돌려준 함수는 그사이 다른 카드나 브랜드로 옮겼으면 멈춘다 — 앞 작업의 것이 뒤 작업에 섞이지 않게(2026-12-29). */
function holdWork() {
  const m = mem.materials;
  return () => {
    if (mem.materials === m) return;
    const e = new Error('그사이 다른 작업으로 옮겨서 멈췄어요. 하던 작업을 다시 열고 눌러 주세요'); e.code = 'ERR_VALIDATION_FAILED'; throw e;
  };
}

function setWork(materials, cardId, saved) {
  swapWork(materials, cardId);
  lsSet(LS_CARD + mem.brand, mem.cardId);
  lsSet(LS_SAVED + mem.brand, saved ? materialStamp(mem.materials) : '');
  saveMaterials();
}

function hasWork() {
  const m = mem.materials;
  return hasMaterial(m) || !!(m.video.mv.lyrics.trim() || m.video.mv.audio.name || m.video.media.length);
}

/** 카드에 아직 안 담은 것이 있는가 */
function unsaved() {
  return hasWork() && (pendingPhotos().length > 0 || materialStamp(mem.materials) !== lsGet(LS_SAVED + mem.brand));
}

/** 지금 재료를 비워도 되는가 — 안 담은 것이 있으면 먼저 묻는다. */
function canLeave(ctx, what) {
  if (mem.saveJob) { ctx.toast('카드에 담는 중이에요. 끝나면 다시 눌러 주세요', 'err'); return false; }
  return !unsaved() || window.confirm('아직 카드에 안 담은 재료가 있어요.\n' + what + ' 지워져요. 계속할까요?');
}

/** 한 번 쓴 주소 값(?card= · ?new=1)은 뺀다 — 남아 있으면 화면을 다시 그릴 때마다 또 실행된다. */
function dropParams() {
  const clean = String(location.hash || '').split('?')[0];
  if (typeof history !== 'undefined' && history.replaceState) history.replaceState(null, '', clean);
  else location.hash = clean;
}

function startNew(ctx) {
  if (!canLeave(ctx, '새로 시작하면')) return;
  setWork(null, '', false);
  dropParams();
  ctx.renderRoute();
}

/** 다른 화면(상품 링크)이 재료를 넘길 때. 지금 쓰던 것을 남기겠다고 하면 false. */
export function handOffMaterials(ctx, brand, materials, cardId) {
  loadMaterials(brand);
  if (!canLeave(ctx, '상품을 넘기면')) return false;
  setWork(materials, cardId, false);
  return true;
}

/** 카드 한 장을 연다 — 그 카드의 재료를 읽은 뒤에 화면을 그린다. */
function renderOpening(main, ctx, id) {
  const { h } = ctx;
  if (mem.opening && mem.opening.id === id && mem.opening.error) {
    main.appendChild(errorPanel(h, mem.opening.error, {
      title: '카드를 열지 못했어요',
      onRetry: () => { mem.opening = null; ctx.renderRoute(); },
      extra: h('button', { class: 'btn sm', type: 'button', text: '쓰던 것으로 돌아가기', onclick: () => { mem.opening = null; dropParams(); ctx.renderRoute(); } })
    }));
    return;
  }
  main.appendChild(h('div', { class: 'panel' }, h('p', { class: 'st-hint', text: '카드에 담은 재료를 불러오는 중이에요' })));
  if (mem.opening && mem.opening.id === id) return;
  const job = { id: id, error: null };
  mem.opening = job;
  ctx.api.getContentDetail(id).then((res) => {
    if (mem.opening !== job) return;
    mem.opening = null;
    if (parseCardParam() !== id) return;   // 그사이 다른 화면으로 갔다
    const d = (res && res.data) || {};
    const brand = String(d.brand || (d.meta || {}).brand || '');
    if (ctx.BRANDS[brand] && brand !== ctx.state.brand) {
      ctx.toast(ctx.BRANDS[brand].name + ' 카드라 브랜드를 바꿔서 열어요');
      ctx.applyBrand(brand);   // 주소에 ?card= 가 남아 있어, 바뀐 브랜드에서 이 카드를 다시 연다
      return;
    }
    dropParams();
    setWork(materialsFromCard(d), id, true);
    ctx.renderRoute();
  }).catch((err) => {
    if (mem.opening !== job) return;
    job.error = err;
    if (parseCardParam() === id) ctx.renderRoute(); else mem.opening = null;
  });
}

let paintWork = () => {};

/** 무엇을 이어서 하는 중인지 한 줄 + [새로 시작]. 아무것도 없으면 숨는다. */
function workBar(ctx) {
  const { h } = ctx;
  const text = h('p', { class: 'st-work-t' });
  const bar = h('div', { class: 'st-work' }, text,
    h('button', { class: 'ghost-btn sm', type: 'button', title: '재료를 비우고 새 카드로 시작합니다. 카드에 담은 것은 그대로 남아요', text: '새로 시작', onclick: () => startNew(ctx) }));
  paintWork = () => {
    bar.hidden = !(mem.cardId || hasWork());
    text.textContent = (mem.materials.place.name.trim() || '이름 없는 작업') + (unsaved() ? ' · 아직 카드에 안 담았어요' : ' · 카드에 담았어요');
  };
  paintWork();
  return bar;
}

function saveMaterials() {
  const m = mem.materials;
  if (!m) return;
  // 사진은 메타만 저장한다(Blob 은 localStorage 에 못 넣는다)
  const light = Object.assign({}, m, { photos: m.photos.map((p) => Object.assign({}, p, { needs_upload: !p.uploaded })) });
  lsSet(LS_MAT + mem.brand, JSON.stringify(light));
  paintWork();
}

function recentList() {
  try { return JSON.parse(lsGet(LS_RECENT) || '[]') || []; } catch (e) { return []; }
}
function pushRecent(item) {
  const list = recentList().filter((x) => x && x.content_id !== item.content_id);
  list.unshift(Object.assign({ at: new Date().toISOString(), brand: mem.brand, name: mem.materials.place.name.trim() }, item));
  lsSet(LS_RECENT, JSON.stringify(list.slice(0, 12)));
}

/** 이 브랜드의 최근 작업. 이름·브랜드를 안 남긴 옛 기록은 보드 목록에서 찾는다(목록은 지금 브랜드 것뿐이다). */
function recentOf(ctx) {
  const rows = ctx.state.contents || [];
  return recentList().filter((x) => x && x.content_id).map((x) => {
    const row = rows.filter((r) => String(r.content_id) === String(x.content_id))[0];
    return Object.assign({}, x, { brand: x.brand || (row ? ctx.state.brand : ''), name: x.name || (row && row.place_name) || '' });
  }).filter((x) => x.brand === ctx.state.brand);
}

function pendingPhotos() {
  return (mem.materials.photos || []).filter((p) => !p.uploaded && mem.photos[p.id] && mem.photos[p.id].file);
}

/* ────────────────────────── 화면 입구 ────────────────────────── */

export function renderCreateStudio(main, ctx, opts) {
  const o = opts || {};
  const brand = ctx.state.brand;
  const want = String(o.format || '');
  const allowed = formatsFor(brand);
  const format = allowed.indexOf(want) >= 0 ? want : '';

  const wantCard = parseCardParam();

  // 트랙 B 인데 블로그·피드 화면을 요청했다 → 영상으로 즉시 이동 + 토스트. 카드 주소면 그 카드의 브랜드부터 본다(2026-12-29)
  const offTrack = () => { ctx.toast(TRACK_B_NOTE, ''); location.hash = '#/create/video'; return null; };
  if (want && !format && !wantCard) return offTrack();

  loadMaterials(brand);
  if (/[?&]new=1(?:&|$)/.test(String(location.hash || ''))) {
    dropParams();
    if (canLeave(ctx, '새로 시작하면')) setWork(null, '', false);
  }
  if (wantCard) {
    const waiting = mem.opening && mem.opening.id === wantCard;
    // 같은 카드에 안 담은 재료가 있으면 그대로 이어서 하고, 다른 카드면 먼저 묻는다.
    if (waiting || (wantCard === mem.cardId ? !unsaved() : canLeave(ctx, '다른 카드를 열면'))) {
      renderOpening(main, ctx, wantCard);
      return null;
    }
    dropParams();
    if (want && !format) return offTrack();
  }
  // 딥링크: #/create/video?mv=1 이면 뮤직비디오 모드로 바로 연다(점검·북마크용). 한 번만 적용한다.
  if (format === 'video' && !mem.mvLinked && /(?:^|[?#&])mv=1(?:&|$)/.test(String(location.hash || ''))) {
    mem.materials.video.mv.on = true;
    mem.mvLinked = true;
  }
  if (!format) return renderChooser(main, ctx);
  return renderFormat(main, ctx, format);
}

/* ────────────────────────── 첫 화면(포맷 선택) ────────────────────────── */

function renderChooser(main, ctx) {
  const { h } = ctx;
  const brand = ctx.state.brand;
  const allowed = formatsFor(brand);

  main.appendChild(ctx.pageHead('＋ 제작 스튜디오',
    '무엇을 만들지 먼저 고르면 재료 넣는 칸이 그 포맷에 맞게 바뀝니다 · 재료는 한 번만 넣으면 됩니다',
    h('button', { class: 'btn sm', type: 'button', title: '가게·아이디어만 적어 초안 카드를 바로 만듭니다', onclick: () => { location.hash = '#/capture'; }, text: '⚡ 빠른 카드' })));

  main.appendChild(workBar(ctx));
  const wrap = h('div', { class: 'st-formats' });
  FORMATS.filter((f) => allowed.indexOf(f.id) >= 0).forEach((f, i) => {
    wrap.appendChild(h('button', {
      class: 'st-format', type: 'button', 'data-format': f.id,
      onclick: () => { location.hash = '#/create/' + f.id; }
    },
    h('span', { class: 'st-format-no', text: String(i + 1) }),
    h('span', { class: 'st-format-emoji', text: f.emoji }),
    h('span', { class: 'st-format-main' },
      h('strong', { text: f.label }),
      h('span', { class: 'st-dim', text: f.sub })),
    h('span', { class: 'st-format-go', text: '›' })));
  });
  main.appendChild(wrap);

  if (brand === 'ppiyak_kimmary') {
    main.appendChild(h('p', { class: 'st-hint', text: '삐약 김메리(반려동물)는 영상만 씁니다 — 블로그·피드는 대전 청년에서 만드세요.' }));
  }

  const rec = recentOf(ctx);
  const box = h('div', { class: 'panel' },
    h('h3', null, '최근 작업'),
    h('p', { class: 'st-hint', text: rec.length ? '누르면 그 카드의 재료를 불러와 이어서 합니다.' : '아직 없습니다. 위에서 하나를 고르면 시작합니다.' }));
  rec.slice(0, 3).forEach((r) => {
    box.appendChild(h('button', {
      class: 'st-recent', type: 'button',
      onclick: () => { location.hash = '#/create/' + (r.format || 'video') + '?card=' + encodeURIComponent(r.content_id); }
    },
    h('strong', { text: r.name || r.content_id }),
    h('span', { class: 'st-dim', text: (formatLabel(r.format) || '영상') + ' · ' + String(r.at || '').slice(0, 10) })));
  });
  main.appendChild(box);

  main.appendChild(h('div', { class: 'row', style: 'margin-top:10px' },
    h('button', { class: 'btn sm', type: 'button', text: '채널 조립기 (예전 화면) 열기', onclick: () => { location.hash = '#/create/legacy'; } })));
  return null;
}

/* ────────────────────────── 포맷 화면 ────────────────────────── */

function renderFormat(main, ctx, format) {
  const { h, api, toast } = ctx;
  const brand = ctx.state.brand;
  const m = mem.materials;

  const head = h('div', { class: 'st-head' },
    h('button', { class: 'ghost-btn sm', type: 'button', text: '← 포맷', onclick: () => { location.hash = '#/create'; } }),
    h('div', { class: 'st-head-t' }, h('h1', { text: formatLabel(format) + ' 만들기' }),
      h('p', { class: 'st-dim', text: '재료만 넣으면 브라우저에서 바로, AI 는 필요할 때만' })));
  main.appendChild(head);
  main.appendChild(workBar(ctx));

  /* ⓪ SEO 추천 제목에서 넘어온 경우 — 제목은 이미 정해졌고, 채울 것만 알려 준다 */
  if (format === 'blog') {
    const seed = peekSeoSeed();
    if (seed) main.appendChild(seoSeedPanel(ctx, seed, () => saveMaterials()));
  }

  /* ① 재료(접이식) — 비어 있으면 펼쳐서 시작한다 */
  if (mem.openMaterials == null) mem.openMaterials = !hasMaterial(m);
  const summary = h('span', { class: 'st-summary', text: materialSummary(m) });
  const body = h('div', { class: 'st-mat-body' });
  const toggle = h('button', { class: 'st-mat-toggle', type: 'button', 'aria-expanded': String(!!mem.openMaterials) },
    h('span', { text: mem.openMaterials ? '▾ 재료' : '▸ 재료' }), summary);
  const openState = { open: !!mem.openMaterials };
  const panel = h('div', { class: 'st-mat' }, toggle, body);
  toggle.addEventListener('click', () => {
    openState.open = !openState.open;
    mem.openMaterials = openState.open;
    body.hidden = !openState.open;
    toggle.setAttribute('aria-expanded', String(openState.open));
    toggle.firstChild.textContent = openState.open ? '▾ 재료' : '▸ 재료';
  });
  body.hidden = !openState.open;
  main.appendChild(panel);

  /* ② 만들기 · 결과 */
  const out = h('div', { class: 'st-out' });
  const actions = h('div', { class: 'panel st-actions' }, h('h3', null, '만들기'));
  mem.orders = h('div', { class: 'st-orders' });   // 맡긴 일의 진행 줄 — 결과 칸(out)은 결과가 올 때마다 비우므로 따로 둔다
  main.appendChild(actions);
  main.appendChild(mem.orders);
  main.appendChild(out);

  const ui = { out: out, actions: actions, onMaterials: null, refreshSummary: () => { summary.textContent = materialSummary(m); } };
  paintMaterials(body, ctx, format, () => { ui.refreshSummary(); saveMaterials(); if (ui.onMaterials) ui.onMaterials(); });

  if (format === 'blog') paintBlog(actions, out, ctx, ui);
  else if (format === 'feed') paintFeed(actions, out, ctx, ui);
  else paintVideo(actions, out, ctx, ui);

  /* 카드 줄 — 공통 */
  actions.appendChild(cardRow(ctx, format, ui));
  return null;
}

/* ────────────────────────── SEO 추천 제목에서 넘어옴 ────────────────────────── */

/** 오늘의 추천 제목에서 넘어왔을 때 그 제목 — 없으면 빈 값(3안을 새로 만든다). */
function seoTitleOf() {
  const seed = peekSeoSeed();
  return seed ? seed.title : '';
}

/** 제목을 그대로 쓰고, 메모 칸에 축별 뼈대를 넣어 준다(내가 쓴 메모는 건드리지 않는다). */
function seoSeedPanel(ctx, seed, onFill) {
  const { h, toast } = ctx;
  const m = mem.materials;
  const hasMemo = !!String(m.content.memo || '').trim();

  const fill = h('button', {
    class: 'btn xs', type: 'button',
    text: hasMemo ? '뼈대 덧붙이기' : '메모 뼈대 넣기',
    title: '지금 메모에 5줄 질문을 넣습니다 — 답만 적으면 2줄 호흡 초안이 나와요',
    onclick: () => {
      const sk = String(seed.skeleton || '').trim();
      if (!sk) { toast('이 축에는 뼈대가 없습니다', 'err'); return; }
      m.content.memo = hasMemo ? (String(m.content.memo).replace(/\s+$/, '') + '\n\n' + sk) : sk;
      if (m.concept && seed.axis === 'food') m.concept.kind = 'review';
      if (m.concept && seed.axis === 'life') m.concept.kind = 'info';
      if (m.concept && seed.axis === 'store') m.concept.kind = 'info';
      onFill();
      toast('메모에 뼈대를 넣었습니다 — 내 말로 고쳐 쓰면 됩니다', 'ok');
      ctx.renderRoute();
    }
  });

  const close = h('button', {
    class: 'btn xs ghost', type: 'button', text: '추천 접기',
    onclick: () => { clearSeoSeed(); ctx.renderRoute(); }
  });

  return h('div', { class: 'panel st-seed' },
    h('h3', null, '오늘의 추천 제목에서 시작', h('span', { class: 'tag', text: seed.axis_label || '추천' })),
    h('p', { class: 'st-seed-title', text: seed.title }),
    h('p', { class: 'st-hint',
      text: '이 제목이 [바로 만들기]의 1안이 됩니다'
        + (seed.keyword ? ' · 검색어 ' + seed.keyword : '')
        + (seed.day ? ' · ' + seed.day.slice(5).replace('-', '/') + ' 추천' : '') }),
    h('p', { class: 'st-hint', text: '본문은 내가 쓴 메모만 씁니다. 제목만으로 본문을 지어내지 않습니다 — 사진·메모를 넣어야 초안이 나와요.' }),
    h('div', { class: 'row', style: 'margin-top:8px;gap:6px;flex-wrap:wrap' }, fill, close));
}

function parseCardParam() {
  const hash = String(location.hash || '');
  const m = hash.match(/[?&]card=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

/* ── 다시 연 카드의 사진 (2026-12-29) — 카드에는 이름만 있다. 보여 주거나 카드에 그릴 때 드라이브에서 한 번 읽어 온다 ── */

const previewUrlOf = (p) => (mem.photos[p.id] || {}).previewUrl || '';
const isDark = (p) => !!p.uploaded && !previewUrlOf(p);   // 올라가 있는데 이 브라우저에는 그림이 없다

/** 사진 한 장의 미리보기 주소. 못 읽으면 ''. 두 곳에서 동시에 찾아도 한 번만 받는다. */
function previewOf(ctx, p) {
  const slot = mem.photos[p.id] || (mem.photos[p.id] = {});
  if (!isDark(p) || !mem.cardId) return Promise.resolve(slot.previewUrl || '');
  const id = mem.cardId;
  const read = async () => {
    try {
      if (!mem.uploads) mem.uploads = listUploads(ctx.api, id);
      const up = (await mem.uploads).find((x) => x.name === p.name && x.complete !== false);
      const url = up ? await fetchPhotoUrl(ctx.api, id, up) : '';
      if (url && mem.photos[p.id] !== slot) { URL.revokeObjectURL(url); return ''; }   // 그사이 사진을 빼거나 다른 카드로 바꿨다
      slot.previewUrl = url;
      if (url && mem.onPreview) mem.onPreview(p, url);
      return url;
    } catch (e) {
      if (mem.photos[p.id] === slot) mem.uploads = null;   // 다음에 누르면 목록부터 다시 받는다
      return '';
    } finally { slot.job = null; }
  };
  if (!slot.job) slot.job = read();
  return slot.job;
}

/** 사진 여러 장을 세 장씩 나란히 읽는다. onEach(사진, 주소, 몇 장째). 읽은 장수를 돌려준다. */
async function readPreviews(ctx, list, onEach) {
  const bank = mem.photos; let n = 0;
  const urls = await inThrees(list, async (p) => {
    if (mem.photos !== bank) return '';
    const url = await previewOf(ctx, p);
    n += 1;
    onEach(p, url, n);
    return url;
  });
  return urls.filter(Boolean).length;
}

/* ────────────────────────── 재료 4칸 ────────────────────────── */

function paintMaterials(host, ctx, format, onChange) {
  const know = knowhowPicker(ctx, format, onChange);
  const onDirty = () => { onChange(); know.paint(); };   // 메모·톤이 바뀌면 고를 노하우와 AI 에게 갈 말도 바뀐다
  const { h, toast } = ctx;
  const m = mem.materials;

  const sec = (n, title, hint) => h('div', { class: 'st-sec' },
    h('div', { class: 'st-sec-h' }, h('span', { class: 'st-sec-no', text: n }), h('strong', { text: title }),
      hint ? h('span', { class: 'st-dim', text: hint }) : null));

  /* ① 사진 */
  const photoGrid = h('div', { class: 'st-photos' });
  const photoNote = h('p', { class: 'st-hint', text: '' });
  /* 사진 한 줄 메모(2026-11-25) — 사진마다 적으면 ▲ 캡션·(괄호 애드리브)가 추정 대신 이 사실로 만들어진다. */
  const memoBox = h('div', { class: 'st-ph-memos' });
  const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, style: 'display:none' });
  const addBtn = h('button', { class: 'btn sm', type: 'button', text: '＋ 사진 올리기' });
  const showBtn = h('button', { class: 'ghost-btn sm', type: 'button' });
  const tiles = {};   // 사진 id → 칸. 그림이 늦게 와도 그 칸만 바꾼다(메모를 적는 중일 수 있다)
  mem.onPreview = (p, url) => {
    const t = tiles[p.id];
    if (t) t.replaceChildren(h('img', { class: 'st-ph-img', src: url, alt: p.name }), ...Array.from(t.children).slice(1));
    if (!showBtn.disabled) paintShowBtn();
  };
  const paintShowBtn = () => {
    const n = m.photos.filter(isDark).length;
    showBtn.hidden = !n;
    showBtn.textContent = '올린 사진 ' + n + '장 보기';
  };
  showBtn.addEventListener('click', async () => {
    const dark = m.photos.filter(isDark);
    showBtn.disabled = true;
    showBtn.textContent = '불러오는 중…';
    const got = await readPreviews(ctx, dark, (p, url, n) => { showBtn.textContent = '불러오는 중 ' + n + '/' + dark.length; });
    showBtn.disabled = false;
    paintShowBtn();
    if (got) onDirty();   // 피드 카드도 새로 온 사진으로 다시 그린다
    if (got < dark.length) toast('사진 ' + (dark.length - got) + '장을 못 불러왔어요. 잠시 뒤 다시 눌러 주세요', 'err');
  });
  addBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';
    addFiles(files);
  });

  function addFiles(files) {
    const room = PHOTO_MAX_COUNT - m.photos.length;
    if (room <= 0) { toast('사진은 한 카드에 ' + PHOTO_MAX_COUNT + '장까지입니다', 'err'); return; }
    const take = files.slice(0, room);
    if (files.length > room) toast('사진 ' + PHOTO_MAX_COUNT + '장까지만 담았습니다', 'err');
    take.forEach((file) => {
      if (!isPhotoFile(file.name) && !/^image\//.test(String(file.type || ''))) { toast('사진(jpg·png·webp)만 올릴 수 있습니다: ' + file.name.slice(0, 30), 'err'); return; }
      const id = 'ph' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const previewUrl = (typeof URL !== 'undefined' && URL.createObjectURL) ? URL.createObjectURL(file) : '';
      mem.photos[id] = { file: file, previewUrl: previewUrl, prepared: null };
      m.photos.push({ id: id, name: file.name, role: photoRole(file.name), caption: '', memo: '', order: m.photos.length + 1, uploaded: false, bytes: file.size });
    });
    paintGrid();
    onDirty();
  }

  function paintGrid() {
    const ordered = autoOrderPhotos(m.photos);
    m.photos = ordered.map((p) => Object.assign({}, p, { id: p.id || '' }));
    photoGrid.replaceChildren();
    if (!ordered.length) {
      photoGrid.appendChild(h('p', { class: 'st-hint', text: '아직 사진이 없습니다. 여러 장 한 번에 고르면 외관→메뉴판→음식→분위기→마무리 순으로 자동으로 줄 세웁니다.' }));
    }
    ordered.forEach((p, i) => {
      const bank = mem.photos[p.id];
      const thumb = h('div', { class: 'st-ph' },
        bank && bank.previewUrl
          ? h('img', { class: 'st-ph-img', src: bank.previewUrl, alt: p.name })
          : h('div', { class: 'st-ph-img st-ph-none', text: p.uploaded ? '☁' : '?' }),
        h('span', { class: 'st-ph-no', text: String(i + 1) }),
        h('span', { class: 'st-ph-role', text: p.role || photoRole(p.name) }),
        h('div', { class: 'st-ph-ops' },
          h('button', { class: 'st-op', type: 'button', title: '앞으로', text: '‹', onclick: () => movePhoto(i, -1) }),
          h('button', { class: 'st-op', type: 'button', title: '뒤로', text: '›', onclick: () => movePhoto(i, 1) }),
          h('button', { class: 'st-op danger', type: 'button', title: '빼기', text: '×', onclick: () => removePhoto(p) })));
      tiles[p.id] = thumb;
      photoGrid.appendChild(thumb);
    });
    paintShowBtn();
    const plan = photoPlanFor(format, { photos: m.photos, lengthSec: m.video.length_sec });
    const bits = [];
    if (format === 'video') bits.push(photoPlanLine(plan).replace(/\.$/, ''));
    else bits.push('사진 ' + m.photos.length + '장');
    if (format === 'blog') bits.push('블로그는 18~22장이 좋습니다');
    if (format === 'feed') bits.push('카드 ' + FEED_CARDS + '장');
    bits.push('순서는 자동 — 직접 만진 순서는 ‹ › 로 조정');
    photoNote.textContent = bits.join(' · ');
    paintMemoList(ordered);
  }

  /* 사진별 한 줄 메모 — 빈 칸으로 두면 예전처럼 역할 기반 캡션이 된다(하위 호환). */
  function paintMemoList(ordered) {
    if (!ordered.length) { memoBox.replaceChildren(); return; }
    const rows = [h('p', { class: 'st-hint',
      text: '사진 한 줄 메모(선택) — 적은 사진은 그 사실로 ▲ 캡션·(괄호 애드리브)를 만듭니다. 비우면 역할(외관·음식…)로 만듭니다.' })];
    ordered.forEach((p, i) => {
      const input = h('input', {
        class: 'input st-memo-input', type: 'text', maxlength: '60',
        placeholder: '예) 사장님이 직접 구워주심 / 반찬 8가지',
        value: p.memo || '', autocomplete: 'off', 'aria-label': '사진 ' + (i + 1) + ' 메모'
      });
      input.addEventListener('input', () => {
        const row = m.photos[i];           // paintGrid 가 방금 넣은 그 사진(순서 같다)
        if (row) row.memo = input.value.slice(0, 60);
        else p.memo = input.value.slice(0, 60);
        onDirty();
      });
      rows.push(h('label', { class: 'st-memo-row' },
        h('span', { class: 'st-memo-no', text: String(i + 1) }),
        h('span', { class: 'st-memo-name', text: (p.role || photoRole(p.name)) + ' · ' + p.name }),
        input));
    });
    memoBox.replaceChildren(...rows);
  }

  function movePhoto(i, d) {
    const list = m.photos.slice();
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const a = list[i]; list[i] = list[j]; list[j] = a;
    list.forEach((p, n) => { p.order = n + 1; p.manual = true; });
    m.photos = list;
    paintGrid(); onDirty();
  }
  function removePhoto(p) {
    m.photos = m.photos.filter((x) => x.id !== p.id);
    const bank = mem.photos[p.id];
    if (bank && bank.previewUrl) { try { URL.revokeObjectURL(bank.previewUrl); } catch (e) { /* 무시 */ } }
    delete mem.photos[p.id];
    if (p.uploaded && mem.cardId) {
      // 드라이브에서도 지운다(사진은 비공개 폴더라 여기 남기면 렌더 목록에 계속 잡힌다)
      deleteUpload(ctx.api, mem.cardId, p.name).catch(() => {});
    }
    paintGrid(); onDirty();
  }

  host.appendChild(sec('①', '사진', '여러 장 한 번에 · 올리기 전 2048px·JPEG 로 줄여 올립니다'));
  host.appendChild(h('div', { class: 'row' }, addBtn, showBtn, fileInput));
  host.appendChild(photoGrid);
  host.appendChild(photoNote);
  host.appendChild(memoBox);
  paintGrid();

  /* ② 장소 */
  const place = m.place;
  const pField = (key, label, ph, type) => {
    const el = h('input', { class: 'input', type: type || 'text', placeholder: ph || '', value: place[key] || '', autocomplete: 'off' });
    el.addEventListener('input', () => { place[key] = el.value; onDirty(); });
    return h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), el);
  };
  host.appendChild(sec('②', '장소', '링크는 저장만 합니다 — 크롤링으로 값을 채우지 않습니다'));
  host.appendChild(pField('name', '가게 이름 · 주제 *', '예: 미미삼겹 유성점'));
  host.appendChild(h('div', { class: 'st-two' },
    pField('naver_url', '네이버 지도 링크', 'https://map.naver.com/…', 'url'),
    pField('kakao_url', '카카오맵 링크', 'https://map.kakao.com/…', 'url')));

  /* ③ 내용 */
  const c = m.content;
  const memo = h('textarea', { class: 'textarea', rows: '8', placeholder: '다녀온 이야기를 그대로 붙여넣으세요. 두 줄씩 끊은 호흡도 그대로 살립니다(이 문단은 AI 가 고치지 않습니다).' });
  memo.value = c.memo || '';
  memo.addEventListener('input', () => { c.memo = memo.value; onDirty(); });
  const cField = (key, label, ph) => {
    const el = h('input', { class: 'input', placeholder: ph || '', value: c[key] || '', autocomplete: 'off' });
    el.addEventListener('input', () => { c[key] = el.value; onDirty(); });
    return h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), el);
  };
  host.appendChild(sec('③', '내용', '모르는 값은 비워 두세요 — [채우기]로 남깁니다'));
  host.appendChild(h('label', { class: 'field' },
    h('span', { class: 'field-label', text: '방문 메모(원문) — 한 글자도 바꾸지 않습니다' }), memo));
  host.appendChild(h('div', { class: 'st-two' }, cField('region_dong', '동네', '봉명동'), cField('category', '종류', '한식 · 고기')));
  host.appendChild(h('div', { class: 'st-two' }, cField('hours', '영업시간', '16:00~23:30'), cField('closed_days', '휴무', '매주 일요일')));
  host.appendChild(h('div', { class: 'st-two' }, cField('price_menu', '대표메뉴·가격', '삼겹 16,000원'), cField('wait_time', '대기', '평일 18:40 기준 15분')));
  host.appendChild(h('div', { class: 'st-two' }, cField('parking', '주차', '공영 1시간 1,200원'), cField('tel', '전화', '0507-…')));
  host.appendChild(cField('address', '주소', '대전 유성구 …'));

  /* ④ 컨셉 */
  host.appendChild(sec('④', '컨셉', format === 'feed' ? '표지 한 줄은 첫 장과 캡션에, 유형은 해시태그에 들어갑니다' : '톤 · 한 줄 지시 · 노하우가 AI 에게 갑니다'));
  const kindRow = h('div', { class: 'st-chips' });
  CONCEPT_KINDS.forEach((k) => {
    const b = h('button', { class: 'st-chip' + (m.concept.kind === k.id ? ' on' : ''), type: 'button', text: k.label });
    b.addEventListener('click', () => {
      m.concept.kind = k.id; onDirty();
      kindRow.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    });
    kindRow.appendChild(b);
  });
  const toneRow = h('div', { class: 'st-chips' });
  TONES.forEach((t) => {
    const b = h('button', { class: 'st-chip' + (m.concept.tone === t.id ? ' on' : ''), type: 'button', text: t.label });
    b.addEventListener('click', () => {
      m.concept.tone = t.id; onDirty();
      toneRow.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    });
    toneRow.appendChild(b);
  });
  const kField = (key, label, ph) => {
    const el = h('input', { class: 'input', placeholder: ph, value: m.concept[key] || '', autocomplete: 'off' });
    el.addEventListener('input', () => { m.concept[key] = el.value; onDirty(); });
    return h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), el);
  };
  host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '유형' }), kindRow));
  if (format === 'feed') {   // 피드 카드는 AI 없이 재료로만 그린다 — AI 에게 가는 칸을 보이면 카드에 찍힐 말로 읽힌다
    host.appendChild(kField('cover', '표지 한 줄', '예: 고기 먹을 때 먼저 가는 집'));
  } else {
    host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '톤' }), toneRow));
    if (format === 'video') host.appendChild(h('p', { class: 'st-hint', text: '목소리도 따라 바뀝니다. 담백은 조금 빠르게, 호들갑은 빠르고 높게, 충청도 아저씨는 느리고 낮게 읽어요.' }));
    host.appendChild(kField('hint', '한 줄 지시', '예: 웃긴데 정보는 정확하게'));
    host.appendChild(know.box);
  }

  if (format === 'video') {
    const lenRow = h('div', { class: 'st-chips' });
    VIDEO_LENGTHS.forEach((sec2) => {
      const b = h('button', { class: 'st-chip' + (m.video.length_sec === sec2 ? ' on' : ''), type: 'button', text: sec2 + '초' });
      b.addEventListener('click', () => {
        m.video.length_sec = sec2; onDirty();
        lenRow.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        paintGrid();
      });
      lenRow.appendChild(b);
    });
    host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '길이' }), lenRow));
  }
}

/* ── ④ 의 노하우 (2026-12-29) — 적어 둔 비결을 아무도 읽지 않던 것을 AI 지시에 잇는다 ── */

const KNOW_SHOW = 8;   // 칩으로 늘어놓는 개수. 켜 둔 것은 이보다 뒤에 있어도 보인다

const knowhowText = (m) => [m.place.name, m.content.region_dong, m.content.category, m.content.price_menu, m.content.memo].join(' ');

/** 이번 원고에 같이 보낼 노하우. 피드는 이 화면에서 AI 를 부르지 않는다(카드뉴스 AI 초안은 서버가 직접 읽는다). */
function knowhowOf(m, format) {
  return format === 'feed' ? [] : pickKnowhow(readKnowhow(mem.brand), { use: format, text: knowhowText(m), ids: m.knowhow[format] });
}

/** 노하우 칩 + AI 에게 갈 말. 처음엔 자동으로 골라 두고, 누르면 그때부터 고른 대로 간다. */
function knowhowPicker(ctx, format, onChange) {
  if (format === 'feed') return { box: null, paint() {} };
  const { h } = ctx;
  const m = mem.materials;
  const brand = mem.brand;
  const chips = h('div', { class: 'st-chips' });
  const note = h('p', { class: 'st-hint' });
  const sent = h('p', { class: 'st-hint' });
  const box = h('div', { class: 'st-know' },
    h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '노하우' }), chips), note,
    h('details', { class: 'st-fold' }, h('summary', { text: 'AI 에게 가는 말 보기' }), sent));
  let drawn = null;
  const toggle = (id) => {
    const on = knowhowOf(m, format).map((k) => k.id);
    m.knowhow[format] = on.indexOf(id) >= 0 ? on.filter((x) => x !== id) : on.concat(id);
    onChange(); paint();
  };
  const paint = () => {
    if (mem.materials !== m) return;   // 그 사이 다른 글을 열었다
    const all = rankKnowhow(readKnowhow(brand), format, knowhowText(m));
    const on = knowhowOf(m, format);
    const isOn = (k) => on.some((x) => x.id === k.id);
    const shown = all.filter((k, i) => i < KNOW_SHOW || isOn(k));
    const key = shown.map((k) => k.id + k.title).join('\n');
    if (key !== drawn) {
      drawn = key;
      chips.replaceChildren(...shown.map((k) => h('button', { class: 'st-chip', type: 'button', text: k.title, onclick: () => toggle(k.id) })),
        h('button', { class: 'ghost-btn sm', type: 'button', text: '노하우 적기', onclick: () => { location.hash = '#/knowhow'; } }));
    }
    shown.forEach((k, i) => {
      chips.childNodes[i].className = 'st-chip' + (isOn(k) ? ' on' : '');
      chips.childNodes[i].setAttribute('aria-pressed', String(isOn(k)));
    });
    const parts = hintParts(m.concept.hint, m.concept.tone, on);
    const left = on.filter((k) => parts.used.indexOf(k) < 0);
    note.textContent = left.length ? '자리가 모자라 빠지는 것: ' + left.map((k) => '“' + k.title + '”').join(', ') + '. 한 줄 지시를 줄이거나 다른 것을 끄면 들어갑니다.' : '';
    note.hidden = !left.length;
    sent.textContent = parts.text;
  };
  paint();
  refreshKnowhow(ctx.api, brand).then(paint);
  return { box: box, paint: paint };
}

/** 이유가 문장으로 온 것(빈 칸, 카드 내용을 못 읽음)은 그 문장만 보여 준다 — 앞에 '연결 오류'가 붙으면 엉뚱한 데를 보게 된다. */
function failText(err) {
  if (err && err.message && ['ERR_VALIDATION_FAILED', 'ERR_PAYLOAD_READ'].indexOf(err.code) >= 0) return err.message;
  return errorText(err && err.code) + (err && err.message ? ' — ' + err.message : '');
}

/* ────────────────────────── 카드 연결 줄 ────────────────────────── */

function cardRow(ctx, format, ui) {
  const { h, toast, api } = ctx;
  const line = h('p', { class: 'st-hint', text: '' });
  const btn = h('button', { class: 'btn primary', type: 'button', text: '💾 보드에 카드로 저장' });
  const open = h('button', { class: 'ghost-btn sm', type: 'button', text: '카드 상세 열기' });
  open.addEventListener('click', () => { if (mem.cardId) ctx.openDetail(mem.cardId, 'produce'); else toast('먼저 카드로 저장하세요', 'err'); });

  const refresh = () => {
    line.textContent = mem.cardId
      ? '이 작업은 카드 ' + mem.cardId + ' 에 담깁니다 — 사진은 이 카드의 드라이브 폴더에 올라갑니다.'
      : '카드를 만들면 사진·재료가 서버에 남고, 노트북 오더(대본·렌더)를 보낼 수 있습니다.';
    open.disabled = !mem.cardId;
  };
  refresh();
  ui.refreshCard = refresh;

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = '저장 중…';
    try {
      const id = await ensureCard(ctx, format, ui);
      toast('카드 ' + id + ' 에 담았습니다', 'ok');
      refresh();
    } catch (err) {
      toast(failText(err), 'err');
    } finally { btn.disabled = false; btn.textContent = label; }
  });

  return h('div', { class: 'st-cardline' },
    h('div', { class: 'row' }, btn, open),
    line);
}

/** 저장은 한 번에 하나씩 — 버튼 두 개를 잇달아 눌러도 카드가 두 장 생기지 않는다. */
function ensureCard(ctx, format, ui, opts) {
  const still = holdWork();
  const job = (mem.saveJob || Promise.resolve()).catch(() => {}).then(() => { still(); return putCard(ctx, format, ui, opts, still); });
  mem.saveJob = job;
  const done = () => { if (mem.saveJob === job) mem.saveJob = null; paintWork(); };
  job.then(done, done);
  return job;
}

/**
 * 카드 확보 → 사진 올리기 → 재료를 payload.studio 에 저장.
 *  · 카드가 없으면 create_content 로 하나 만든다(시트 칸은 늘리지 않는다 — 재료는 payload 로만).
 *  · 저장은 언제나 studio.formats.<format> 안으로. 다른 포맷·구 루트 키는 건드리지 않는다.
 */
async function putCard(ctx, format, ui, opts, still) {
  const { api } = ctx;
  const o = opts || {};
  const m = mem.materials;
  const brand = mem.brand;
  /* 영상 파일만 들고 시작하는 길(2026-11-30, 카드에 올린 영상 선택)은 allowEmpty 로 통과한다 —
     올린 영상이 곷 콘텐츠다. 카드 이름은 아래처럼 날짜로 채운다. */
  if (!o.allowEmpty && !(m.video && Array.isArray(m.video.media) && m.video.media.length)
    && !m.place.name.trim() && !m.content.memo.trim() && !m.photos.length && !(m.video && m.video.mv && m.video.mv.on)) {
    const e = new Error('가게 이름이나 메모, 사진 중 하나는 있어야 합니다'); e.code = 'ERR_VALIDATION_FAILED'; throw e;
  }
  if (!mem.cardId) {
    const res = await api.createContent({
      brand: brand,
      place_name: m.place.name.trim() || ('제작 스튜디오 ' + new Date().toISOString().slice(0, 10)),
      region_dong: m.content.region_dong.trim(),
      category: m.content.category.trim(),
      cluster_id: '제작 스튜디오',
      target_keywords: '',
      naver_place_url: m.place.naver_url.trim(),
      media_drive_url: '',
      receipt_verified: false,
      allow_partial_shortform: false
    });
    const id = (res && res.data && res.data.content_id) || '';
    if (!id) { const e = new Error('카드 번호를 받지 못했습니다'); e.code = 'ERR_BAD_RESPONSE'; throw e; }
    lsSet(LS_CARD + brand, id);
    const home = mem.materials === m ? mem : parked[brand];   // 담는 사이 브랜드를 바꿨으면 접어 둔 그 작업의 번호다
    if (home) home.cardId = id;
    still();
    if (ui && ui.refreshCard) ui.refreshCard();
  }
  await uploadPendingPhotos(ctx, still);
  await saveMaterialsToStudio(ctx, format);
  still();
  pushRecent({ content_id: mem.cardId, format: format });
  saveMaterials();
  return mem.cardId;
}

/** 아직 안 올라간 사진을 이 카드 폴더로 올린다(장당 1조각 · 실패하면 그 사진만 남긴다). */
async function uploadPendingPhotos(ctx, still) {
  const { toast, api } = ctx;
  const m = mem.materials;
  const id = mem.cardId;
  for (const p of pendingPhotos()) {
    still();
    const bank = mem.photos[p.id];
    if (!bank || !bank.file) continue;
    try {
      const r = await uploadPhoto({
        api: api, contentId: id, file: bank.file, index: p.order ? p.order - 1 : 0,
        prepared: bank.prepared
      });
      /* 올리는 사이 순서나 길이를 바꾸면 재료 칸이 사진 줄을 새로 만든다 — 지금 줄에 있는 그 사진에 적는다(2026-12-29) */
      const row = m.photos.find((x) => x.id === p.id);
      if (!row) { deleteUpload(api, id, r.name).catch(() => {}); continue; }   // 올리는 사이 뺀 사진
      Object.assign(row, { uploaded: true, name: r.name, bytes: r.bytes, width: r.width, height: r.height, needs_upload: false });
      delete bank.file;   // 올린 파일은 메모리에서 놓는다(미리보기 URL 만 유지)
    } catch (err) {
      toast('사진 ' + p.name.slice(0, 20) + ' 을(를) 올리지 못했습니다: ' + errorText(err && err.code), 'err');
    }
  }
  still();
  saveMaterials();
}

/** 재료 + 포맷 상태를 카드 payload 에 쓴다. 버전 충돌은 최신본을 다시 읽어 병합한다. */
async function saveMaterialsToStudio(ctx, format, extra) {
  const { api } = ctx;
  const id = mem.cardId;
  const m = mem.materials;
  const notes = knowhowOf(m, format);   // 카드를 읽는 사이 브랜드를 바꾸면 다른 브랜드의 노하우가 섞인다 — 먼저 골라 둔다
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await api.getContentDetail(id);
    const d = (res && res.data) || {};
    const base = (d.payload && d.payload.studio) || {};
    let next = mergeMaterialsIntoStudio(base, m, notes);
    next = mergeFormat(next, format, Object.assign({
      length_sec: m.video.length_sec,
      mv: m.video.mv,
      concept: m.concept,
      updated_at: new Date().toISOString()
    }, extra || {}));
    const stamp = materialStamp(m);
    const body = { content_id: id, expected_version: d.version, patch: { studio: next } };
    // 이름 없이 먼저 만든 카드는 이름을 적었을 때 보드 이름도 채운다(사람이 붙인 이름은 바꾸지 않는다).
    if (m.place.name.trim() && isAutoCardName((d.meta || {}).place_name)) body.place_name = m.place.name.trim();
    try {
      const out = await api.updateContent(body);
      if (mem.cardId === id) { lsSet(LS_SAVED + mem.brand, stamp); paintWork(); }
      return out;
    } catch (err) {
      if (!err || err.code !== 'ERR_VERSION_CONFLICT' || attempt === 2) throw err;
      ctx.toast(errorText('ERR_VERSION_CONFLICT'), '');
    }
  }
  return null;
}

/* ────────────────────────── 오더 보내기·지켜보기 ────────────────────────── */

const ORDER_NAME = { 'draft-blog': '블로그 초안', 'draft-video': '대본', 'render-video': '영상', 'render-mv': '뮤직비디오' };

/** 지금 카드에 맡겨 둔 일. 없으면 undefined */
const jobOf = (key) => mem.busy[mem.cardId + ' ' + key];

/** content_draft · content_render 오더 1회. 같은 일은 끝날 때까지 다시 보내지 않는다. onDone(카드 번호)은 잘 끝났을 때만 부른다. */
async function sendOrder(ctx, key, payload, btn, onDone) {
  const { api, toast } = ctx;
  const slot = payload.content_id + ' ' + key;
  if (mem.busy[slot]) { toast('이미 보낸 오더가 끝나기를 기다리는 중입니다', 'err'); return; }
  const job = { card: payload.content_id, slot: slot, orderId: '', resume: null };
  mem.busy[slot] = job;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '오더 보내는 중…';
  try {
    const res = await api.post('hub_order', payload, null, { timeoutMs: 45000 });
    job.orderId = ((res && res.data) || {}).order_id || '';
    if (!job.orderId) throw new Error('오더 번호를 받지 못했습니다');
    toast('오더 접수 ' + job.orderId, 'ok');
    btn.textContent = label;
    if (btn.isConnected) watchOrder(ctx, key, btn, onDone); else if (job.resume) job.resume();
  } catch (err) {
    btn.disabled = false;
    btn.textContent = label;
    if (mem.busy[slot] === job) delete mem.busy[slot];
    const code = (err && err.code) || '';
    const msg = code === 'ERR_QUEUE_TYPE_UNKNOWN'
      ? '⚠️ 노트북 큐가 아직 이 오더 타입을 모릅니다 — 큐 재배포 뒤 다시 보내 주세요'
      : errorText(code) + (err && err.message ? ' — ' + String(err.message).slice(0, 120) : '');
    toast(msg, 'err');
  }
}

/**
 * 맡긴 일이 있으면 진행 줄을 붙이고 끝날 때까지 지켜본다. 없으면 아무것도 하지 않는다.
 * 화면을 떠나면 묻기를 멈추지만 일은 잊지 않는다 — 돌아와 버튼을 다시 그릴 때 부르면 이어서 본다(2026-12-29).
 */
function watchOrder(ctx, key, btn, onDone) {
  const job = jobOf(key);
  if (!job || !btn.isConnected) return;
  if (!job.orderId) { job.resume = () => watchOrder(ctx, key, btn, onDone); return; }   // 보내는 사이 나갔다 왔다 — 번호가 오면 이 화면에서 잇는다
  /* 같은 일의 앞 줄은 치운다(실패했던 줄, 다시 그리기 전의 줄) — 줄이 사라지면 그 줄을 지켜보던 것도 멈춘다 */
  Array.from(mem.orders.children).forEach((x) => { if (x.getAttribute('data-key') === key) x.remove(); });
  const label = btn.textContent;
  btn.textContent = '오더 접수 — 결과 기다리는 중';
  const line = ctx.h('p', { class: 'st-order', 'data-key': key, title: job.orderId, text: ORDER_NAME[key] + ' · ' + orderLine('PENDING').text });
  mem.orders.appendChild(line);
  pollOrder(ctx, ORDER_NAME[key], job.orderId, line, (ok) => {
    if (mem.busy[job.slot] === job) delete mem.busy[job.slot];
    btn.disabled = false;
    btn.textContent = label;
    if (ok) onDone(job.card);
  });
}

/** hub_order_status 15초 폴링 — 끝나거나 줄이 화면에서 사라지면 멈추고, 탭이 숨으면 쉰다. onFinish(잘 끝났나) */
function pollOrder(ctx, name, orderId, line, onFinish) {
  const { api, toast } = ctx;
  let fails = 0;
  const tick = async () => {
    if (!line.isConnected) return;
    if (typeof document !== 'undefined' && document.hidden) { setTimeout(tick, POLL_MS); return; }
    try {
      const d = await api.hubOrderStatus(orderId);
      if (!line.isConnected) return;   // 묻는 사이 화면을 떠났다 — 돌아오면 다시 본다
      fails = 0;
      const view = orderLine(d.status, d.result ? String(d.result).split('\n')[0].slice(0, 80) : '');
      line.textContent = name + ' · ' + view.text;
      line.className = 'st-order ' + (view.kind || '');
      if (view.done) {
        const good = view.kind === 'ok';
        if (good) { line.remove(); toast('오더가 끝났습니다 — 결과를 불러옵니다', 'ok'); }
        else toast(view.text, view.kind === 'err' ? 'err' : '');
        onFinish(good);
        return;
      }
    } catch (err) {
      fails++;
      if (fails >= 3) {
        line.textContent = name + ' · 상태를 가져오지 못했습니다 — [관리] 탭에서 연결을 확인하세요';
        line.className = 'st-order err';
        onFinish(false);
        return;
      }
    }
    setTimeout(tick, POLL_MS);
  };
  setTimeout(tick, 2500);
}

/* ────────────────────────── 블로그 ────────────────────────── */

function paintBlog(actions, out, ctx, ui) {
  const { h, toast, api } = ctx;
  const m = mem.materials;

  /* ── 공개 표시 · 네이버 기능 (2026-11-24 자동화) ──
     사람이 글마다 규칙을 외우지 않게 두 가지 사실만 고르면
     ① 대가성 문구를 본문 맨 앞에 자동 배치 ② 내돈내산 × 제휴링크 충돌 자동 해소
     ③ 글감·블로그씨·미션위젯 단계를 붙여넣기 순서에 자동 삽입 한다. */
  const comp = m.compliance;   // 카드에 같이 담는다 — 다시 열 때 풀리면 고지 없는 글이 복사된다(2026-12-29)
  const paidBox = h('input', { type: 'checkbox' });
  paidBox.checked = comp.paid;
  const ownBox = h('input', { type: 'checkbox' });
  ownBox.checked = comp.ownMoney;
  const seEl = h('input', { type: 'text', value: comp.blogseTopic, placeholder: '예: 이번 주 절약 습관 (없으면 비움)', autocomplete: 'off' });
  const noticeLine = h('p', { class: 'st-hint' });

  let compNo = 0;
  function syncCompliance() {
    Object.assign(comp, { paid: paidBox.checked, ownMoney: ownBox.checked, blogseTopic: seEl.value.trim() });
    saveMaterials();
    paintNotice();
    const no = ++compNo;   // 이미 띄운 글도 다시 조립한다. 연달아 누르면 마지막 것만 그린다
    if (mem.kit) showKit(out, ctx, ui, mem.kitFrom || m, mem.blogDraft, () => no !== compNo).catch(() => {});
  }
  function paintNotice() {
    noticeLine.textContent = comp.paid
      ? '본문 맨 앞에 표시 문구가 자동으로 들어갑니다: ' + DISCLOSURE_TEXT
      : '대가를 받지 않은 직접 결제·방문 글이면 [내돈내산 인증] 단계가 자동으로 붙습니다(글감·블로그씨·미션위젯 포함).';
  }
  [paidBox, ownBox, seEl].forEach((el) => el.addEventListener('change', syncCompliance));
  paintNotice();

  actions.appendChild(h('div', { class: 'panel', style: 'margin-bottom:10px' },
    h('h3', null, '공개 표시 · 네이버 기능'),
    h('div', { class: 'st-checks' },
      h('label', { class: 'st-check' }, paidBox, h('span', { text: ' 업체에서 제공받은 글이다(체험단·협찬)' })),
      h('label', { class: 'st-check' }, ownBox, h('span', { text: ' 내 돈 주고 산 물건·직접 예약한 방문이다(내돈내산 인증)' }))),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: '블로그씨 오늘의 주제 (선택)' }), seEl),
    noticeLine));

  /* ── AI 초안 방식 (2026-11-28, docs/REWRITE_MODE_v1.md) ──
     preserve = 지금까지 그대로(원문 잠금). rewrite = 원문은 재료, 사실만 잠그고 새로 쓴다. */
  if (DRAFT_MODES.indexOf(mem.draftMode) < 0) {
    mem.draftMode = normalizeDraftMode(lsGet(LS_DRAFT_MODE + mem.brand) || '', 'blog');
  }
  const free = h('button', { class: 'btn primary', type: 'button', text: '⚡ 바로 만들기 (무료 · 즉시)' });
  const ai = h('button', { class: 'btn', type: 'button', text: '🤖 AI 초안 생성 (노트북 1회)' });
  const modeHint = h('p', { class: 'st-hint' });
  const chipPreserve = h('button', { class: 'st-chip', type: 'button', text: '내 문단 그대로',
    title: '내가 쓴 문단은 한 글자도 바꾸지 않고 제목·사이 문장·캡션·마무리만 AI가 씁니다' });
  const chipRewrite = h('button', { class: 'st-chip', type: 'button', text: '✍️ 사실만 남기고 새로 쓰기',
    title: '원문은 재료로만 쓰고 문장·호흡·말맛을 새로 씁니다 — 숫자·가격·장소는 사실 대조로 잠급니다' });
  function setDraftMode(id) {
    mem.draftMode = normalizeDraftMode(id, 'blog');
    lsSet(LS_DRAFT_MODE + mem.brand, mem.draftMode);
    paintDraftMode();
  }
  function paintDraftMode() {
    const rw = mem.draftMode === 'rewrite';
    chipPreserve.className = 'st-chip' + (rw ? '' : ' on');
    chipRewrite.className = 'st-chip' + (rw ? ' on' : '');
    ai.textContent = rw ? '✍️ AI 재작성 (노트북 1회)' : '🤖 AI 초안 생성 (노트북 1회)';
    modeHint.textContent = rw
      ? '새로 쓰기: 원문은 재료입니다. 문장·호흡·말맛을 새로 쓰고, 숫자·가격·장소·영업시간은 사실 대조로 봅니다(원문에 없는 숫자가 생기면 폐기).'
      : '원문 보존: 내가 쓴 문단은 그대로 남고, 제목 3안·문단 사이 연결·빈 캡션·마무리만 AI가 씁니다.';
  }
  chipPreserve.addEventListener('click', () => setDraftMode('preserve'));
  chipRewrite.addEventListener('click', () => setDraftMode('rewrite'));
  paintDraftMode();

  actions.appendChild(h('div', { class: 'panel', style: 'margin-bottom:10px' },
    h('div', { class: 'st-field-row st-mode-row' },
      h('span', { class: 'field-label', text: 'AI 초안 방식' }),
      h('div', { class: 'st-chips' }, chipPreserve, chipRewrite)),
    modeHint));
  actions.appendChild(h('div', { class: 'row' }, free, ai));
  actions.appendChild(h('p', { class: 'st-hint', text: '바로 만들기는 내 메모와 사진만 배치합니다(토큰 0). AI 초안은 노트북을 한 번 부릅니다 — 위에서 방식을 고르세요.' }));

  free.addEventListener('click', async () => {
    free.disabled = true;
    try {
      const kit = await showKit(out, ctx, ui, m, null);
      if (!kit) return;
      if (mem.cardId) {
        await saveMaterialsToStudio(ctx, 'blog', { kit: { titles: kit.titles, captions: kit.captions, photo_plan: kit.photo_plan, outro: kit.outro } })
          .catch(() => {});
      }
      toast('붙여넣기 키트를 만들었습니다', 'ok');
    } catch (err) {
      toast('만들지 못했습니다 — ' + ((err && err.message) || err), 'err');
    } finally { free.disabled = false; }
  });

  const onDraft = async (id) => {
    try {
      const draft = await loadBlogDraft(ctx, ui, out, id);
      if (!draft) { toast('카드에 초안이 아직 없습니다 — 잠시 뒤 [저장된 초안 불러오기]를 눌러 주세요', 'err'); return; }
      toast(draft.mode === 'rewrite' ? 'AI 재작성본을 카드에서 가져왔습니다' : 'AI 초안을 카드에서 가져왔습니다', 'ok');
    } catch (err) {
      toast('결과를 가져오지 못했습니다 — ' + ((err && err.message) || err), 'err');
    }
  };
  ai.addEventListener('click', async () => {
    ai.disabled = true;
    try {
      const id = await ensureCard(ctx, 'blog', ui);
      const req = await buildDraftRequest({ contentId: id, brand: ctx.state.brand, format: 'blog', materials: m, mode: mem.draftMode, notes: knowhowOf(m, 'blog') });
      await sendOrder(ctx, 'draft-blog', req, ai, onDraft);
    } catch (err) {
      toast(failText(err), 'err');
    } finally { ai.disabled = false; }
  });
  watchOrder(ctx, 'draft-blog', ai, onDraft);

  /* 저장된 초안 불러오기(2026-12-28) — 화면을 나갔다 와도 카드에 있는 AI 초안을 다시 보여 준다. */
  const reload = h('button', { class: 'ghost-btn sm', type: 'button', text: '🔄 저장된 초안 불러오기' });
  reload.addEventListener('click', async () => {
    if (!mem.cardId) { toast('아직 카드가 없습니다 — 먼저 초안을 만들어 주세요', 'err'); return; }
    if (jobOf('draft-blog')) { toast('초안을 만드는 중입니다 — 끝나면 여기에 바로 나옵니다', ''); return; }
    reload.disabled = true;
    try {
      const draft = await loadBlogDraft(ctx, ui, out, mem.cardId);
      toast(draft ? '저장된 초안을 불러왔습니다' : '이 카드에는 저장된 AI 초안이 없습니다', draft ? 'ok' : 'err');
    } catch (err) {
      toast('초안을 불러오지 못했습니다 — ' + ((err && err.message) || err), 'err');
    } finally { reload.disabled = false; }
  });
  actions.appendChild(h('div', { class: 'row' }, reload));

  if (mem.blogCardId && mem.blogCardId !== mem.cardId) { mem.kit = null; mem.blogDraft = null; mem.blogCardId = ''; }
  if (mem.kit) paintKit(out, ctx, mem.kit, ui, mem.blogDraft);
  else {
    out.replaceChildren(h('div', { class: 'panel' },
      h('h3', null, '결과'),
      h('p', { class: 'st-hint', text: '위에서 [바로 만들기]를 누르면 제목 3안 · 사진 위치 · 붙여넣기 키트가 여기에 나옵니다.' })));
  }
  // 떠나 있는 동안 끝난 초안도 보이게 들어올 때마다 카드를 한 번 읽는다. 실패해도 화면은 막지 않는다(버튼으로 다시 부를 수 있다).
  if (mem.cardId) loadBlogDraft(ctx, ui, out, mem.cardId, true).catch(() => {});
}

/**
 * 카드에 저장된 블로그 AI 초안을 읽어 결과 칸에 그린다. 없으면 null(화면은 그대로 둔다).
 *  · 재료는 카드에 저장된 것을 쓴다 — 초안이 그 재료로 쓰였으니 원문 대조가 맞는다.
 *  · quiet = 화면에 들어올 때 뒤에서 읽는 길. 그사이 다른 결과를 그렸거나 같은 초안이면 건드리지 않는다.
 */
async function loadBlogDraft(ctx, ui, out, id, quiet) {
  const at = mem.blogPaint;
  const res = await ctx.api.getContentDetail(id);
  const st = readStudio((res && res.data && res.data.payload) || {});
  const draft = (st.formats.blog && (st.formats.blog.draft || st.formats.blog.ai)) || null;
  if (!draft) return null;
  if (mem.cardId !== id) return draft;   // 읽는 사이 다른 카드로 바꿨다
  const late = () => !!quiet && (!!jobOf('draft-blog') || mem.blogPaint !== at);
  if (late() || (quiet && JSON.stringify(mem.blogDraft) === JSON.stringify(draft))) return draft;
  const saved = materialsFromStudio(st.studio);
  await showKit(out, ctx, ui, saved.content.memo.trim() ? saved : mem.materials, draft, late);
  return draft;
}

/**
 * 붙여넣기 키트를 조립해 결과 칸에 그린다. 공개 표시(협찬·내돈내산)는 언제나 지금 화면의 값으로 넣는다.
 * 그사이 다른 작업이나 화면으로 옮겼거나 stale() 이면 그리지 않고 null.
 */
async function showKit(out, ctx, ui, from, draft, stale) {
  const now = mem.materials;
  const kit = await signKit(buildBlogKit({ materials: from, links: now.links || [], title: seoTitleOf(), compliance: now.compliance, blogseTopic: now.compliance.blogseTopic }));
  if (mem.materials !== now || !out.isConnected || (stale && stale())) return null;
  Object.assign(mem, { kit: kit, kitFrom: from, blogDraft: draft || null, blogCardId: mem.cardId, blogPaint: mem.blogPaint + 1 });
  paintKit(out, ctx, kit, ui, draft);
  return kit;
}

/** 복사·저장되는 본문에 공개 표시 규칙을 적용한다 — 평문 키트 말고 따로 조립하는 본문(내 스타일·2줄 호흡)용. */
function withKitCompliance(text, comp) {
  const c = comp || {};
  const body = c.pulled_links && c.pulled_links.length ? stripProfitLinks(text).body : text;
  return c.paid ? withDisclosureNote(body).body : body;
}

function paintKit(out, ctx, kit, ui, draft) {
  const { h } = ctx;
  const composed = draft ? composeBlogWithDraft(kit, draft) : null;
  const rewrite = !!(composed && composed.mode === 'rewrite');

  /* ── 🖋️ 내 스타일 본문 (2026-11-25, #50347) — 레이 님 발행글 문법으로 0토큰 조립한 본문을 맨 위에 ──
     인용구 섹션·▲ 캡션·📌 정보카드·⭐ 총평·펀치라인 순서. 비는 자리는 ⟦⟧ 로 보이게 둔다.
     (2026-12-28) AI 초안이 있으면 빈 자리를 그 값으로 채운다. 새로 쓰기는 새 글이 결과물이라 이 판을 맨 아래에 접어 둔다. */
  const style = composed && !rewrite ? fillStyleWithDraft(kit.style, draft, composed.verified) : kit.style;
  const foot = [];     // 새로 쓰기일 때 맨 아래에 접어 두는 판
  const panels = [];   // 🖋️ 내 스타일 본문 등 — 마지막에 box 와 함께 한 번에 그린다
  if (style && style.text) {
    const styleText = withKitCompliance(style.text, kit.compliance);
    const kindLabel = style.kind === 'place' ? '맛집·장소' : style.kind === 'story' ? '자기서사·정산' : '정보·리뷰';
    const sBox = h('div', { class: 'panel' },
      h('h3', null, '🖋️ 내 스타일 본문 ', h('span', { class: 'tag', text: kindLabel })),
      h('p', { class: 'st-hint', text: '레이 님 발행글 문법(인용구 섹션 → ▲ 캡션 → 📌 정보카드 → ⭐ 총평 → 펀치라인 → 해시태그)으로 조립했습니다. 내가 쓴 문단은 그대로 옮겼습니다.' + (style.filled ? ' 빈 자리는 AI 초안의 첫인사·판정 한 줄·총평·마무리로 채웠습니다 — 별점은 직접 확인하세요.' : '') }),
      h('p', { class: 'st-hint' + (style.lint.warns.length ? ' err' : ''), text: '목소리 점수 ' + style.lint.score + ' · ' + style.lint.summary }),
      style.quality ? h('p', { class: 'st-hint' + (style.quality.warns.length ? ' err' : ''), text: '품질 점수 ' + style.quality.score + ' · ' + style.quality.summary + ' (' + style.quality.chars + '자, 공백 제외)' }) : null,
      h('pre', { class: 'st-pre' }, styleText),
      h('div', { class: 'row' },
        copyTextBtn(h, styleText, ctx.toast, '내 스타일 본문 복사'),
        downloadBtn(h, '내스타일본문.md', styleText, ctx.toast)),
      h('p', { class: 'st-hint', text: '⟦⟧ 는 채울 자리입니다 — 직접 채우거나 [🤖 AI 초안]으로 판정 한 줄·캡션·펀치라인만 받으세요.' }));
    sBox.appendChild(h('div', { class: 'gate' }, style.lint.items
      .filter((it) => it.id !== 'slots')
      .map((it) => h('div', { class: 'gate-row' },
        h('span', { text: it.label + ' — ' + (it.value || '') }),
        h('span', { class: 'gv ' + (it.state === 'pass' ? 'ok' : it.state === 'near' ? 'na' : 'no'), text: it.state === 'pass' ? '✓' : it.state === 'near' ? '△' : '✗' })))));
    if (style.quality) {
      sBox.appendChild(h('h3', { text: '품질 7지침 (스레드 @k.sh0000_ · 제미니 확정)' }));
      sBox.appendChild(h('p', { class: 'st-hint', text: '경험·AI투·장단점·정보 중복·메뉴 묘사·종결 반복·분량. 이 점수는 발행을 막지 않습니다 — 고칠 것만 보세요.' }));
      sBox.appendChild(h('div', { class: 'gate' }, style.quality.items.map((it) => h('div', { class: 'gate-row' },
        h('span', { text: it.label + ' — ' + (it.value || '') }),
        h('span', { class: 'gv ' + (it.state === 'pass' ? 'ok' : it.state === 'near' ? 'na' : 'no'), text: it.state === 'pass' ? '✓' : it.state === 'near' ? '△' : '✗' })))));
    }
    if (rewrite) {
      foot.push(h('details', { class: 'st-fold' },
        h('summary', { text: '🖋️ AI 없이 내 메모로만 조립한 본문 보기 (접기/펼치기)' }), sBox));
    } else panels.push(sBox);
  }

  const box = h('div', { class: 'panel' },
    h('h3', null, rewrite ? '✍️ AI가 새로 쓴 글' : '제목 후보 3안'));
  /* rewrite 승인 요약 (2026-11-28) — 사실 대조·경고를 한 줄로. ok=false 면 폐기 대상이라 빨갛게. */
  if (rewrite) {
    box.appendChild(h('p', { class: 'st-hint' + (composed.fact_ok ? '' : ' err'),
      text: '✍️ 새로 쓴 본문 ' + composed.body.length + '문단 · ' + composed.body_chars + '자 · ' + composed.fact_line }));
    if (composed.warnings.length) {
      box.appendChild(h('p', { class: 'st-hint', text: '경고 — ' + composed.warnings.slice(0, 4).join(' · ') }));
    }
  }
  (composed ? composed.titles : kit.titles).forEach((t, i) => {
    box.appendChild(h('div', { class: 'st-title-row' },
      h('strong', { text: t }),
      copyTextBtn(h, t, ctx.toast, '제목')));
  });
  if (draft && composed && !composed.verified.ok) {
    box.appendChild(h('p', { class: 'st-hint err', text: composed.verified.note }));
  }

  const text = composed ? composed.text : kit.text;
  const pre = h('pre', { class: 'st-pre' }, text);
  box.appendChild(h('h3', { text: '붙여넣기 키트' }));
  box.appendChild(h('p', { class: 'st-hint', text: rewrite
    ? '재작성 ' + composed.body.length + '문단 · 사진 ' + kit.photo_plan.length + '장 · 원문은 재료로만 썼습니다(본문에 깔지 않음)'
    : '원문 ' + kit.blocks.length + '문단 · 사진 ' + kit.photo_plan.length + '장 · 해시 ' + (kit.user_body_sha256 || '').slice(0, 8) }));
  box.appendChild(pre);
  box.appendChild(h('div', { class: 'row' },
    copyTextBtn(h, text, ctx.toast, '키트 복사'),
    downloadBtn(h, '블로그키트.md', text, ctx.toast)));

  /* ── rewrite 승인 화면: 원문 / 재작성 나란히 + 원문은 '재료' 접기 영역 (2026-11-28) ── */
  if (rewrite) {
    box.appendChild(h('h3', { text: '원문 / 재작성 나란히' }));
    box.appendChild(h('p', { class: 'st-hint', text: '왼쪽은 재료로 쓴 내 원문, 오른쪽은 새로 쓴 본문입니다. 숫자·가격·장소 같은 사실은 위 대조를 통과했습니다.' }));
    const col = (label, paras) => {
      const c = h('div', { class: 'st-compare-col' }, h('h4', { text: label }));
      c.appendChild(paras.length
        ? h('pre', { class: 'st-pre' }, paras.join('\n\n'))
        : h('p', { class: 'st-hint', text: '—' }));
      return c;
    };
    box.appendChild(h('div', { class: 'st-compare' },
      col('원문 (재료)', composed.origin_paras),
      col('재작성', composed.body.map((p) => p.text))));
    box.appendChild(h('details', { class: 'st-fold' },
      h('summary', { text: '📎 재료로 쓴 원문 ' + composed.origin_paras.length + '문단 (접기/펼치기)' }),
      h('pre', { class: 'st-pre' }, composed.origin_paras.join('\n\n'))));
  }

  /* ── 공개 표시 · 네이버 기능 자동 결과 (2026-11-24) ── */
  const comp = kit.compliance || {};
  const compBox = h('div', null);
  box.appendChild(h('h3', { text: '공개 표시 · 네이버 기능' }));
  if (comp.paid) {
    compBox.appendChild(h('p', { class: 'st-hint', text: '✅ 대가성 문구를 본문 맨 앞에 넣었습니다 — ' + DISCLOSURE_TEXT }));
  }
  if (comp.pulled_links && comp.pulled_links.length) {
    compBox.appendChild(h('p', { class: 'st-hint err',
      text: '⛔ 내돈내산 인증 글이라 제휴 링크 ' + comp.pulled_links.length + '개를 본문에서 자동으로 뺐습니다(운영정책·표시광고법) — 아래 링크 카드 자리로 옮겼습니다.' }));
    comp.pulled_links.forEach((u) => compBox.appendChild(h('p', { class: 'st-hint', text: '· ' + u })));
  } else if (comp.conflict) {
    compBox.appendChild(h('p', { class: 'st-hint err', text: '⛔ 내돈내산 인증 + 제휴 링크가 한 글에 있습니다 — 내돈내산을 끄거나 링크를 빼 주세요.' }));
  }
  const steps = Array.isArray(kit.native) ? kit.native : [];
  if (steps.length) {
    const list = h('div', { class: 'gate' });
    steps.forEach((n) => list.appendChild(h('div', { class: 'gate-row' },
      h('span', { text: n.label }), h('span', { class: 'gv na', text: '자동 단계' }))));
    compBox.appendChild(list);
    compBox.appendChild(h('p', { class: 'st-hint', text: '붙이는 순서에 위 단계가 들어 있습니다 — 기능 설명은 docs/BLOG_NATIVE_FEATURES_v1.md' }));
  }
  box.appendChild(compBox);

  /* ── 톤 · 2줄 호흡 (제미니 확정안 A, 2026-11-21) ── */
  const bodyText = rewrite
    ? composed.body.map((p) => p.text).join('\n\n')   // rewrite 는 새로 쓴 본문으로 톤·AI 티를 잰다
    : (kit.blocks || []).map((b) => b.text).join('\n\n');
  const rh = kit.rhythm || { stats: rhythmStats(bodyText), issues: lintRhythm(bodyText) };
  const rhBox = h('div', null);
  box.appendChild(h('h3', { text: '톤 · 2줄 호흡' }));
  box.appendChild(h('p', { class: 'st-hint', text: '문단 하나 = 모바일 2줄(' + RHYTHM.blockMin + '~' + RHYTHM.blockTargetHi + '자, 상한 ' + RHYTHM.blockMax + '자) · 1줄 문단 ' + Math.round(RHYTHM.oneLineRatio * 100) + '% 이내' }));
  box.appendChild(h('p', {
    class: 'st-hint' + (rh.issues.length ? ' err' : ''),
    text: rh.issues.length
      ? '⚠ ' + rh.issues.map((x) => x.text).join(' · ')
      : '✓ 문단 ' + rh.stats.blocks + '개 · 평균 ' + rh.stats.avg + '자 · 1줄 ' + Math.round(rh.stats.oneLineRatio * 100) + '% · 3줄 초과 0개'
  }));
  const presetRow = h('div', { class: 'st-chips' });
  TONE_PRESETS.forEach((p) => {
    const b = h('button', { class: 'st-chip', type: 'button', text: p.label, title: p.rule });
    b.addEventListener('click', () => {
      presetRow.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      ctx.toast(p.label + ' — ' + p.rule, '');
    });
    presetRow.appendChild(b);
  });
  box.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '톤' }), presetRow));
  const fix = h('button', { class: 'btn', type: 'button', text: '🎯 2줄 호흡으로 정리 (무료)' });
  fix.addEventListener('click', () => {
    const r = applyBlogRhythm(bodyText);
    const rhText = withKitCompliance(r.text, kit.compliance);
    rhBox.replaceChildren(
      h('p', { class: 'st-hint', text: '정리 후 — 문단 ' + r.stats.blocks + '개 · 평균 ' + r.stats.avg + '자 · 1줄 ' + Math.round(r.stats.oneLineRatio * 100) + '% · 3줄 초과 ' + r.stats.overMax + '개' }),
      h('pre', { class: 'st-pre' }, rhText),
      h('div', { class: 'row' }, copyTextBtn(h, rhText, ctx.toast, '본문 복사'), downloadBtn(h, '본문_2줄호흡.md', rhText, ctx.toast)),
      h('p', { class: 'st-hint', text: '⚠ 이 정리는 내가 쓴 문단까지 줄을 다시 나눕니다. 원문 해시는 위 키트 값 그대로이고, 마음에 안 들면 복사하지 않으면 됩니다.' })
    );
    ctx.toast('2줄 호흡으로 정리했습니다 — 복사해서 네이버에 붙이세요', 'ok');
  });
  box.appendChild(h('div', { class: 'row' }, fix));
  box.appendChild(rhBox);

  /* ── AI 티 8패턴 · 첫 400자 D.I.A.+ (2026-11-21, #44584) — 점검 탭과 같은 엔진 ── */
  const mat = mem.materials || {};
  const kws = [
    (mat.place && mat.place.name) || '',
    (mat.content && mat.content.region_dong) || '',
    (mat.content && mat.content.category) || ''
  ].filter(Boolean).join(',');
  const ai = lintAiTone({
    title: (kit.titles || [])[0] || '', body: bodyText, keywords: kws,
    tonePreset: (kit.rhythm && kit.rhythm.preset) || ''
  });
  box.appendChild(h('h3', { text: 'AI 티 8패턴 · D.I.A.+' }));
  if (ai.hold) box.appendChild(h('p', { class: 'st-hint err', text: '⛔ 발행 보류 — ' + ai.holdReasons.join(' · ') }));
  box.appendChild(h('p', { class: 'st-hint' + (ai.count ? ' err' : ''),
    text: ai.count
      ? '⚠ AI 티 ' + ai.count + '개 — ' + ai.patterns.filter((p) => p.state === 'warn' || p.state === 'fail').map((p) => p.label + '(' + p.value + ')').join(' · ')
      : '✓ AI 티 0개 — 문장 ' + ai.stats.sentences + '개 · SD ' + ai.stats.sentenceSd + ' · 1인칭 ' + ai.stats.firstPerson }));
  box.appendChild(h('p', { class: 'st-hint' + (ai.dia.state === 'pass' ? '' : ' err'),
    text: 'D.I.A.+ ' + ai.dia.hits + '/' + ai.dia.total + ' — '
      + ai.dia.elements.map((e) => (e.state === 'pass' ? '✓' : e.state === 'near' ? '△' : '✗') + e.label).join('  ') }));
  if (ai.keywords.items.length) {
    box.appendChild(h('p', { class: 'st-hint' + (ai.keywords.state === 'fail' ? ' err' : ''),
      text: '검색어 — ' + ai.keywords.items.map((k) => k.keyword + ' ' + k.count + '회').join(' · ') }));
  }

  box.appendChild(h('h3', { text: '네이버에 붙이는 순서' }));
  box.appendChild(h('ol', { class: 'st-steps' }, kit.paste_steps.map((s) => h('li', { text: s }))));
  /* (2026-11-25 결함 수정) 예전에는 여기서 out.replaceChildren(box) 만 해서 위의 🖋️ 내 스타일 본문 판이 지워졌다. */
  out.replaceChildren(...panels.concat([box], foot));
}

function copyTextBtn(h, text, toast, label) {
  return h('button', { class: 'ghost-btn sm', type: 'button', text: '⧉ ' + (label || '복사'), onclick: () => copyText(typeof text === 'function' ? text() : text, toast, label) });
}

function downloadBtn(h, filename, text, toast) {
  return h('button', {
    class: 'ghost-btn sm', type: 'button', text: '⬇ 내려받기',
    onclick: () => {
      try {
        const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
        if (downloadBlob(blob, filename)) toast('내려받았습니다 — ' + filename, 'ok');
        else toast('내려받기에 실패했습니다', 'err');
      } catch (e) { toast('내려받기에 실패했습니다', 'err'); }
    }
  });
}

/* ────────────────────────── 영상 ────────────────────────── */

function paintVideo(actions, out, ctx, ui) {
  const { h } = ctx;
  const host = h('div', { class: 'st-video' });
  actions.appendChild(host);
  const paint = () => {
    host.replaceChildren();
    paintVideoBody(host, out, ctx, ui);
  };
  ui.repaintVideo = paint;
  paint();
  /* ?card= 로 들어왔으면 카드에 저장된 대본·트랙을 먼저 보여 준다 — 상품 수집 카드의 고정댓글 문구가 여기 있다(v3). */
  loadCardDraft(ctx, ui);
}

/** 들어올 때마다 카드의 영상 대본·상품 트랙을 읽는다 — 떠나 있는 동안 끝난 대본도 보이게. 없거나 그대로면 두고, 새것이면 결과 칸에 그린다. */
async function loadCardDraft(ctx, ui) {
  const { api } = ctx;
  const id = mem.cardId;
  if (!id || !api) return;
  try {
    const res = await api.getContentDetail(id);
    if (mem.cardId !== id) return;   // 읽는 사이 다른 카드로 바꿨다
    const payload = (res && res.data && res.data.payload) || {};
    const st = readStudio(payload);
    const draft = (st.video && st.video.draft) || null;
    const product = (st.studio && st.studio.product) || null;
    if (product && product.track) mem.track = String(product.track);
    if (jobOf('draft-video')) return;   // 맡긴 대본이 있으면 끝났을 때 그린다
    if (!draft || !Array.isArray(draft.captions) || !draft.captions.length) return;
    if (mem.draftCardId === id && JSON.stringify(mem.draft) === JSON.stringify(draft)) return;
    mem.draft = draft;
    mem.draftCardId = id;
    if (ui && ui.repaintVideo) ui.repaintVideo();
  } catch (e) { /* 카드 읽기 실패는 화면을 막지 않는다 — [대본 만들기]로 다시 뽑을 수 있다 */ }
}

/** 영상 화면 본문 — [일반 영상 | 🎵 뮤직비디오] 토글 하나로 갈아 끼운다(새 라우트 없음). */
function paintVideoBody(host, out, ctx, ui) {
  const { h } = ctx;
  const m = mem.materials;
  const mv = m.video.mv;
  const setMv = (on) => {
    if (m.video.mv.on === on) return;
    m.video.mv.on = on;
    saveMaterials();
    if (ui && ui.repaintVideo) ui.repaintVideo();
  };
  const chip = (label, on, fn) => {
    const b = h('button', { class: 'st-chip' + (on ? ' on' : ''), type: 'button', text: label });
    b.addEventListener('click', fn);
    return b;
  };
  host.appendChild(h('div', { class: 'st-field-row st-mode-row' },
    h('span', { class: 'field-label', text: '모드' }),
    h('div', { class: 'st-chips' },
      chip('일반 영상', !mv.on, () => setMv(false)),
      chip('🎵 뮤직비디오', mv.on, () => setMv(true)))));

  if (mv.on) { paintMvPanel(host, out, ctx, ui); return; }
  paintNormalVideo(host, out, ctx, ui);
}

/* ── 일반 영상 — 지금까지의 화면 그대로 ── */

function paintNormalVideo(host, out, ctx, ui) {
  const { h, toast, api } = ctx;
  const m = mem.materials;
  const planOf = (photos) => photoPlanFor('video', { photos: photos, lengthSec: m.video.length_sec });

  const scriptBtn = h('button', { class: 'btn', type: 'button', text: '🤖 대본·자막·내레이션 만들기' });
  const renderBtn = h('button', { class: 'btn primary', type: 'button', text: '🎬 사진으로 완제품 렌더 (노트북)' });
  const stepsBtn = h('button', { class: 'btn sm', type: 'button', text: '영상 편집 단계 열기' });

  host.appendChild(h('div', { class: 'row' }, scriptBtn, renderBtn));
  const planHint = h('p', { class: 'st-hint' });
  ui.onMaterials = () => { planHint.textContent = photoPlanLine(planOf(m.photos)) + ' 자막과 음악이 들어가고, 목소리를 켜면 문장 길이에 맞춰 조금 늘어납니다.'; };
  ui.onMaterials();
  host.appendChild(planHint);
  host.appendChild(h('p', { class: 'st-hint', text: '영상이 이미 있으면 아래 [카드에 올린 영상 선택]에서 카드의 영상·사진을 골라 순서대로 굽거나, [영상 편집 단계]에서 컷·자막·마무리를 하세요. 그 화면은 그대로 살아 있습니다.' }));

  /* ── 음악·내레이션 (2026-11-28) ──
     BGM 은 보관함 첫 곡을 -18dB 로 자동으로 싣고, 내레이션(TTS)은 켜는 것이 기본이다(2026-12-29, v3 "한국어 TTS 필수"). */
  const vo = m.video;   // 빈 값은 studioLogic normalizeMaterials 가 채운다
  let bgmLibrary = null;                                           // null = 아직 읽지 않음

  const audioHost = h('div', { class: 'st-audio' });
  host.appendChild(audioHost);
  function bgmLabel() {
    if (vo.bgm === 'none') return '음악 없음(직접 끔)';
    if (vo.bgm) return vo.bgm;
    const auto = pickBgmName('', bgmLibrary || []);
    if (auto) return '자동 — ' + auto;
    return (bgmLibrary === null) ? '자동 — 보관함을 읽는 중…' : '자동 — 보관함이 비어 있음';
  }
  function paintAudio() {
    const chips = h('div', { class: 'st-chips' });
    const ttsOn = h('button', { class: 'st-chip' + (vo.narrate ? ' on' : ''), type: 'button', text: vo.narrate ? '✓ 내레이션(TTS) 켜짐' : '내레이션(TTS) 꺼짐' });
    ttsOn.addEventListener('click', () => { vo.narrate = !vo.narrate; saveMaterials(); paintAudio(); });
    const bgmAuto = h('button', { class: 'st-chip' + (!vo.bgm ? ' on' : ''), type: 'button', text: '음악 자동' });
    bgmAuto.addEventListener('click', () => { vo.bgm = ''; saveMaterials(); paintAudio(); });
    const bgmOff = h('button', { class: 'st-chip' + (vo.bgm === 'none' ? ' on' : ''), type: 'button', text: '음악 없음' });
    bgmOff.addEventListener('click', () => { vo.bgm = 'none'; saveMaterials(); paintAudio(); });
    chips.appendChild(ttsOn);
    chips.appendChild(bgmAuto);
    chips.appendChild(bgmOff);
    const note = h('p', { class: 'st-hint', text: 'BGM: ' + bgmLabel() + ' · 볼륨 ' + vo.bgm_volume_db + 'dB' + (vo.bgm === 'none' ? ' — 음악을 끄면 현장음·자막만 남습니다' : '') });
    audioHost.replaceChildren(
      h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '소리' }), chips),
      note,
      h('p', { class: 'st-hint', text: vo.narrate
        ? '내레이션: 켜짐 — 대본 문장을 TTS 로 읽습니다(톤: ' + toneLabel(m.concept.tone) + ').'
        : '내레이션: 꺼짐 — 자막과 음악만 남습니다. 지금 기준은 한국어 목소리가 꼭 들어가야 합니다.' }));
  }
  paintAudio();
  (async () => {
    try { bgmLibrary = await loadBgmLibrary(api); } catch (e) { bgmLibrary = []; }
    paintAudio();
  })();

  /* ── 올릴 곳 · 자막 연출 (2026-11-29) ──
     허브 후속 PR — 노트북 lib/safezone.js(플랫폼 세이프존) · lib/karaoke.js(어절 카라오케)와 같은 키를 오더에 심는다.
     칩을 건드리지 않으면 기본(전부 · 단어)입니다 — 오더에 키를 만들지 않아 예전 카드와 출력이 같습니다. */
  const styleHost = h('div', { class: 'st-style' });
  host.appendChild(styleHost);
  function paintStyle() {
    const chip = (label, on, fn) => {
      const b = h('button', { class: 'st-chip' + (on ? ' on' : ''), type: 'button', text: label });
      b.addEventListener('click', fn);
      return b;
    };
    const karaokeId = normalizeKaraoke(vo.karaoke);
    const karaoke = KARAOKE_CHOICES.filter((c) => c.id === karaokeId)[0] || KARAOKE_CHOICES[0];
    const ids = PLATFORM_CHOICES.map((c) => c.id);
    const rawChoice = String(vo.platform_choice || vo.platform || '').trim().toLowerCase();
    const choiceId = ids.indexOf(rawChoice) >= 0 ? rawChoice : 'all';
    const choice = PLATFORM_CHOICES.filter((c) => c.id === choiceId)[0] || PLATFORM_CHOICES[0];
    const szp = safeProfile(choice.platform);
    const sz = szp ? safeCaption(szp) : null;
    // 시리즈(2026-11-30) — '대전 청년 추천 꿀템' 편 번호. 고르면 풀블리드 · 얇은 흰 자막 · 배지 제거 + 넘버링이 함께 간다.
    const series = vo.series && typeof vo.series === 'object' ? normalizeSeries(vo.series) : null;
    const seriesChips = h('div', { class: 'st-chips' },
      chip('없음', !series, () => { delete vo.series; saveMaterials(); paintStyle(); }),
      ...SERIES_PRESETS.map((preset) => chip(preset.label, !!(series && series.id === preset.id), () => {
        vo.series = { id: preset.id, ep: series ? series.ep : SERIES_DEFAULT_EP, soft: true };
        saveMaterials(); paintStyle();
      })));
    const epIn = series ? h('input', {
      class: 'pr-in', type: 'number', min: '1', max: String(SERIES_MAX_EP), step: '1', value: String(series.ep), 'aria-label': '시리즈 편 번호'
    }) : null;
    if (epIn) {
      epIn.addEventListener('input', () => {
        if (epIn.value === '' || !vo.series) return;
        vo.series = Object.assign({}, vo.series, { ep: Number(epIn.value) });
        saveMaterials();
      });
      epIn.addEventListener('change', () => paintStyle());
    }
    styleHost.replaceChildren(
      h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '시리즈' }),
        seriesChips, epIn || h('span', { class: 'st-hint', text: '꿀템 시리즈면 편 번호를 넣으세요' })),
      h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '자막 연출' }),
        h('div', { class: 'st-chips' }, ...KARAOKE_CHOICES.map((c) => chip(c.label, karaoke.id === c.id, () => { vo.karaoke = c.id; saveMaterials(); paintStyle(); })))),
      h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '올릴 곳' }),
        h('div', { class: 'st-chips' }, ...PLATFORM_CHOICES.map((c) => chip(c.label, choiceId === c.id, () => { vo.platform_choice = c.id; vo.platform = c.platform; saveMaterials(); paintStyle(); })))),
      h('p', { class: 'st-hint', text: karaoke.note + ' · ' + choice.note
        + (sz ? ' — 자막 한 줄 ' + sz.cpl + '자 · 밑단 y' + sz.bottomY : '')
        + (series ? ' · 시리즈 ' + seriesLabel(series) + ': 사진은 여백 없이 꽉 채우고, 자막은 얇은 흰 글씨·박스 없이, 배지는 담백하게 굽습니다.' : '') }));
  }
  paintStyle();

  /* ── 카드에 올린 영상 선택 (2026-11-30, P2) ──
     사진만으로 굽던 화면에 **영상·사진을 한 줄로 골라** 순서·트림·사진 노출을 정하는 단계를 둔다.
     아무것도 고르지 않으면 지금까지대로 사진 전체로 굽는다(기존 카드·결과 100% 동일).
     계산은 js/videoMediaPlan.js, 화면은 js/videoMediaPanel.js — 여기서는 순서·한도만 잇는다. */
  const mediaHost = h('div', { class: 'st-media' });
  host.appendChild(mediaHost);
  const renderHint = h('p', { class: 'st-hint', text: '' });
  host.appendChild(renderHint);
  const vm = videoMediaPanel(mediaHost, ctx, {
    materials: m,
    api,
    save: saveMaterials,
    ensureCard: () => ensureCard(ctx, 'video', ui, { allowEmpty: true }),
    cardId: () => mem.cardId || '',
    uploadVideo: uploadVideo,
    draft: mem.draft || null,
    onOrderChange: () => { try { paintRenderHint(); } catch (e) { /* hint 를 만들기 전이면 다음 그리기에서 */ } }
  });
  function paintRenderHint() {
    const list = vm.list();
    if (!list.length) { renderHint.textContent = ''; return; }
    const s = mediaSummary(list);
    renderHint.textContent = '지금 고른 순서로 굽습니다 · ' + mediaNotes(s, vm.sequence()).map((n) => n.text).join(' ');
  }
  paintRenderHint();


  const stepsHost = h('div', { class: 'st-steps-host' });
  stepsHost.hidden = true;
  stepsBtn.addEventListener('click', async () => {
    stepsHost.hidden = !stepsHost.hidden;
    if (!stepsHost.hidden && !stepsHost.firstChild) {
      if (!mem.cardId) { toast('먼저 카드로 저장하면 영상 편집 단계가 열립니다', 'err'); return; }
      await mountProduce(stepsHost, ctx);
    }
  });
  host.appendChild(stepsBtn);
  host.appendChild(stepsHost);

  /* AI 클립(무료) — 구글 Flow·허깅페이스 프롬프트 빌더. 새 파일 js/aiClip.js 만 쓰고 style.css 는 건드리지 않는다. */
  paintAiClip(host, ctx);

  /* 대본·자막·내레이션(content_draft format:'video') */
  const onScript = async (id) => {
    try {
      let draft = null; let fail = null;
      for (let i = 0; i < 3; i++) {   // 담는 순간 다른 저장과 겹치면 다시 읽어 담는다
        const res = await api.getContentDetail(id);
        const payload = (res && res.data && res.data.payload) || {};
        const video = readStudio(payload).formats.video || {};
        draft = video.draft || null;
        if (!draft) { if (mem.cardId === id) toast('카드에 대본이 아직 없습니다', 'err'); return; }
        // ④ 완제품 오더가 자막을 굽도록 production 에 넣는다(USER 대본은 그대로)
        const production = Object.assign({}, payload.production || {}, {
          captions: draft.captions || [], narration: draft.narration || [], script: draft.script || null,
          // 대본 AI 가 뽑은 질문형 훅·무음 보조 글자(2026-11-21) — 제작 스텝퍼가 이어받는다.
          hook: draft.hook || null, hook_sub: draft.hook_sub || null,
          from: 'studio-draft', updated_at: new Date().toISOString()
        });
        // 제작 스텝퍼의 훅 칸이 비어 있으면 대본이 뽑은 훅으로 채운다(내가 쓴 값이 있으면 그게 이긴다 — 덮지 않는다).
        const preset = {};
        if (draft.hook && !String(video.hook || '').trim()) preset.hook = draft.hook;
        if (draft.hook_sub && !String(video.hook_sub || '').trim()) preset.hook_sub = draft.hook_sub;
        const patch = { production: production };
        if (Object.keys(preset).length) patch.studio = { formats: { video: preset } };
        fail = await api.updateContent({ content_id: id, expected_version: res.data.version, patch: patch, patch_mode: 'deep' }).then(() => null, (e) => e);
        if (!fail || fail.code !== 'ERR_VERSION_CONFLICT') break;
      }
      /* 담는 곳은 언제나 대본을 맡긴 그 카드다. 화면에 그리는 것은 아직 그 카드를 보고 있을 때만(2026-12-29) */
      if (mem.cardId !== id || !out.isConnected) return;
      mem.draft = draft;
      mem.draftCardId = id;
      paintScriptBox(out, ctx, draft, m);
      if (fail) toast('대본은 나왔는데 카드에 옮겨 담지 못했어요 — ' + failText(fail), 'err');
      else toast('대본·자막을 카드에 담았습니다', 'ok');
    } catch (err) {
      toast('결과를 가져오지 못했습니다 — ' + ((err && err.message) || err), 'err');
    }
  };
  scriptBtn.addEventListener('click', async () => {
    scriptBtn.disabled = true;
    try {
      const id = await ensureCard(ctx, 'video', ui);
      const req = await buildDraftRequest({ contentId: id, brand: ctx.state.brand, format: 'video', materials: m, notes: knowhowOf(m, 'video') });
      await sendOrder(ctx, 'draft-video', req, scriptBtn, onScript);
    } catch (err) {
      toast(failText(err), 'err');
    } finally { scriptBtn.disabled = false; }
  });
  watchOrder(ctx, 'draft-video', scriptBtn, onScript);

  /* 사진만으로 완제품(content_render images[]) */
  renderBtn.addEventListener('click', async () => {
    /* 카드에 올린 영상 선택(2026-11-30) — 목록을 골랐으면 그 순서·트림으로 굽고, 비었으면 예전처럼 사진 전체로 굽는다. */
    const picked = vm.list();
    if (picked.length) {
      const blocking = vm.blocking();
      if (blocking.length) { toast(blocking[0].text, 'err'); return; }
    } else if (!planOf(m.photos).enough) { toast(photoPlanLine(planOf(m.photos)), 'err'); return; }
    renderBtn.disabled = true;
    const still = holdWork();
    try {
      const id = await ensureCard(ctx, 'video', ui);
      // 카드에 이미 저장된 글자 디자인(시리즈 포함)이 있으면 그 값을 오더에 지킨다.
      let cardPayload = {};
      try { const res = await api.getContentDetail(id); cardPayload = (res && res.data && res.data.payload) || {}; } catch (e) { cardPayload = {}; }
      still();
      const plan = planOf(m.photos.filter((p) => p.uploaded));   // 고른 길이에 맞는 장수만, 역할마다 한 장씩 먼저
      const draft = mem.draftCardId === id ? mem.draft : null;
      const titleText = [String(m.content.region_dong || '').trim(), String(m.place.name || '').trim()].filter(Boolean).join(' ').trim();
      const wantNarrate = vo && vo.narrate === true;
      const wantBgm = (vo && vo.bgm === 'none') ? '' : pickBgmName(vo && vo.bgm, bgmLibrary || []);
      const capOpt = vm.captionOptions();
      // 2026-11-28 — 사진 렌더 오더를 한 곳(studioLogic.photoRenderOrder)에서 만든다.
      // 2026-11-30 — 고른 목록이 있으면 videoMediaOrder 가 같은 값에 순서·트림·자막 옵션을 더해 만든다.
      const common = {
        contentId: id,
        brand: ctx.state.brand,
        title: titleText,
        hook: draft && draft.hook,
        hookSub: draft && draft.hook_sub,
        captions: (draft && Array.isArray(draft.captions)) ? draft.captions : [],
        narration: (draft && Array.isArray(draft.narration)) ? draft.narration : [],
        narrate: wantNarrate,
        tone: m.concept.tone,
        bgm: wantBgm,
        bgmVolumeDb: vo && vo.bgm_volume_db,
        // 시리즈(2026-11-30) — 편 번호 프리셋을 오더에 싣는다. 카드에 이미 design 이 있으면 그 값을 지킨다.
        series: vo && vo.series,
        design: (readStudio(cardPayload || {}).formats.video || {}).design || null
      };
      const payload = picked.length
        ? videoMediaOrder({ ...common, media: picked, karaokeWord: capOpt.karaokeWord, sizeId: capOpt.sizeId, platformChoice: vo.platform_choice || vo.platform })
        : photoRenderOrder({ ...common,
          images: plan.photos.map((p) => p.name),
          lengthSec: m.video.length_sec,
          // 올릴 곳 · 자막 연출(2026-11-29) — 기본(all · word)이면 오더에 키를 만들지 않는다.
          karaoke: vo && vo.karaoke,
          platform: vo && vo.platform
        });
      if (!picked.length && !plan.enough) throw new Error('올라간 사진으로는 모자랍니다. ' + photoPlanLine(plan));
      // 시리즈로 만든 카드는 글자 디자인도 카드에 남긴다 — 이어서 [영상 편집 단계]에서 고칠 수 있게.
      if (payload.design) await saveMaterialsToStudio(ctx, 'video', { design: payload.design }).catch(() => {});
      const pickedSum = mediaSummary(picked);
      const notes = photoRenderNotes(payload, {
        bgm: vo && vo.bgm === 'none' ? 'none' : wantBgm, bgmLibrary: bgmLibrary || [], narrate: wantNarrate,
        seconds: !picked.length ? photoRenderSeconds(payload) : (pickedSum.unknownVideos ? 0 : pickedSum.totalSec)
      });
      const warnings = notes.filter((n) => n.level === 'warn');
      /* 굽는 데 몇 분이 걸린다 — 보낸 뒤가 아니라 보내기 전에 묻는다(2026-12-29) */
      if (warnings.length && !window.confirm(warnings.map((n) => '· ' + n.text).join('\n') + '\n\n이대로 만들까요?')) return;
      await sendOrder(ctx, 'render-video', payload, renderBtn, (card) => showRenderReport(out, ctx, card));
    } catch (err) {
      toast(failText(err), 'err');
    } finally { renderBtn.disabled = false; }
  });
  watchOrder(ctx, 'render-video', renderBtn, (card) => showRenderReport(out, ctx, card));

  if (mem.draft) paintScriptBox(out, ctx, mem.draft, m);
  else {
    out.replaceChildren(h('div', { class: 'panel' },
      h('h3', null, '결과'),
      h('p', { class: 'st-hint', text: '대본을 먼저 만들거나, 사진만으로 바로 렌더할 수 있습니다. 결과는 여기에 남습니다.' })));
  }
}

/* ────────────────────────── 🎵 뮤직비디오 모드 (Phase 1) ──────────────────────────
 *  사진 + 음원(내 파일·보관 BGM) + 가사 + 비트 컷 + 카라오케. 유료 API 없음.
 *  음원은 허브 _bgm 보관함에 올려 두고 이름만 오더에 싣는다(bgm_put → 노트북 bgm_fetch).
 *  노래가 목소리라서 내레이션(TTS)과 자막 레이어는 끈다 — 가사 레이어만 쓴다.
 */

const MV_AUDIO_ACCEPT = '.mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/wav';

/** 보관함의 음원 목록 — 내가 올린 파일과 무료 BGM 이 함께 온다. */
async function loadBgmLibrary(api) {
  const d = await api.post('bgm_list', {});
  return Array.isArray(d && d.data && d.data.items) ? d.data.items : [];
}

function paintMvPanel(host, out, ctx, ui) {
  const { h, toast, api } = ctx;
  const m = mem.materials;
  const mv = m.video.mv;
  const photos = (m.photos || []).filter((p) => p.uploaded).map((p) => p.name);
  const save = () => { saveMaterials(); ui.refreshSummary && ui.refreshSummary(); };

  host.appendChild(h('p', { class: 'st-hint', text: '노래가 목소리라서 내레이션(목소리)은 끄고, 자막 대신 가사를 카라오케처럼 띄웁니다. 사진과 영상 컷을 번갈아 비트에 맞춰 굽고, 사진이 컷보다 적으면 돌려 씁니다(같은 사진이 3컷 안에 다시 나오지 않게).' }));
  const mediaLine = h('p', { class: 'st-hint', text: '' });
  host.appendChild(mediaLine);

  /* ① 영상 컷(선택, 2026-11-27 P0) — 사진 전용이 아니다. 카드에 올라간 mp4·mov·m4v 를 고른다. */
  host.appendChild(h('h3', { text: '① 영상 컷 (선택)' }));
  const clipRows = h('div', { class: 'st-chips' });
  const clipNote = h('p', { class: 'st-hint', text: '' });
  const clipList = () => mvClipNames(mv.clips);
  const setClips = (list) => {
    mv.clips = mvClipNames(list);
    save();
    paintClips();
    paintMediaLine();
    if (ui && ui.repaintVideo) ui.repaintVideo();
  };
  function paintMediaLine() {
    const plan = mvMediaPlan({ images: photos, clips: clipList() });
    const bits = ['사진 ' + photos.length + '장', '영상 컷 ' + plan.videos + '개'];
    mediaLine.textContent = bits.join(' · ') + (plan.ok ? ' — 이대로 렌더할 수 있습니다' : ' — 사진 3장 이상 또는 영상 컷 1개 이상이 필요합니다');
  }
  async function paintClips() {
    const picked = clipList();
    clipRows.replaceChildren();
    const chip = (name, on, onClick) => {
      const b = h('button', { class: 'st-chip' + (on ? ' on' : ''), type: 'button', text: (on ? '✓ ' : '+ ') + name });
      b.addEventListener('click', onClick);
      return b;
    };
    picked.forEach((n) => clipRows.appendChild(chip(n, true, () => setClips(picked.filter((x) => x !== n)))));
    let items = [];
    if (mem.cardId) {
      try { items = (await listUploads(ctx.api, mem.cardId)).filter((it) => it && it.kind === 'video' && it.complete !== false); } catch (e) { items = []; }
    }
    items.filter((it) => picked.indexOf(it.name) < 0).forEach((it) => {
      clipRows.appendChild(chip(it.name, false, () => {
        if (picked.length >= MV_MAX_CLIPS) { toast('영상 컷은 ' + MV_MAX_CLIPS + '개까지입니다', 'err'); return; }
        setClips(picked.concat([it.name]));
      }));
    });
    if (!picked.length && !items.length) {
      clipRows.appendChild(h('span', { class: 'st-hint', text: '카드에 올린 영상이 없습니다 — [🎬 영상 올리기]로 mp4·mov·m4v 를 올리면 사진과 함께 컷으로 들어갑니다(최대 ' + MV_MAX_CLIPS + '개).' }));
    }
  }
  const clipInput = h('input', { type: 'file', accept: 'video/mp4,video/quicktime,video/x-m4v,.mp4,.mov,.m4v', multiple: true, style: 'display:none' });
  const clipAdd = h('button', { class: 'btn sm', type: 'button', text: '🎬 영상 올리기 (mp4·mov·m4v)' });
  clipAdd.addEventListener('click', () => clipInput.click());
  clipInput.addEventListener('change', async () => {
    const files = Array.from(clipInput.files || []);
    clipInput.value = '';
    if (!files.length) return;
    clipAdd.disabled = true;
    try {
      const id = await ensureCard(ctx, 'video', ui);
      for (const file of files) {
        if (!MV_VIDEO_EXT_RE.test(String((file && file.name) || ''))) {
          toast('mp4·mov·m4v 만 올릴 수 있습니다: ' + String((file && file.name) || '').slice(0, 30), 'err');
          continue;
        }
        if (clipList().length >= MV_MAX_CLIPS) { toast('영상 컷은 ' + MV_MAX_CLIPS + '개까지입니다', 'err'); break; }
        try {
          const r = await uploadVideo({
            api: ctx.api, contentId: id, file: file,
            onProgress: (p) => { clipNote.textContent = '올리는 중… ' + p.index + '/' + p.parts; }
          });
          setClips(clipList().concat([r.name]));
          clipNote.textContent = '';
        } catch (err) {
          clipNote.textContent = '';
          toast('영상 ' + String((file && file.name) || '').slice(0, 20) + ' 을(를) 올리지 못했습니다 — ' + errorText(err && err.code), 'err');
        }
      }
    } catch (err) {
      toast(failText(err), 'err');
    } finally { clipAdd.disabled = false; }
  });
  host.appendChild(h('div', { class: 'row' }, clipAdd, clipInput));
  host.appendChild(clipRows);
  host.appendChild(clipNote);
  host.appendChild(h('p', { class: 'st-hint', text: '영상 컷은 자기 길이만큼 그대로 들어가고, 모자라는 자리는 사진이 비트에 맞춰 채웁니다. 컷을 8개 넘게 쓰려면 나누어 렌더하세요.' }));
  paintClips();
  paintMediaLine();

  /* ② 음원 */
  host.appendChild(h('h3', { text: '② 음원' }));
  const audioLine = h('p', { class: 'st-hint', text: mv.audio.name ? '고른 곡: ' + (mv.audio.title || mv.audio.name) : '아직 고르지 않았습니다' });
  const srcRow = h('div', { class: 'st-chips' });
  const setSource = (src) => {
    mv.audio.source = src;
    save();
    if (ui && ui.repaintVideo) ui.repaintVideo();
  };
  [[ 'file', '내 파일'], ['library', '보관함에서 고르기']].forEach(([id, label]) => {
    const b = h('button', { class: 'st-chip' + (mv.audio.source === id ? ' on' : ''), type: 'button', text: label });
    b.addEventListener('click', () => setSource(id));
    srcRow.appendChild(b);
  });
  host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '가져오기' }), srcRow));

  const progress = h('p', { class: 'st-hint', text: '' });
  if (mv.audio.source === 'file') {
    const input = h('input', { type: 'file', accept: MV_AUDIO_ACCEPT, style: 'display:none' });
    const pick = h('button', { class: 'btn sm', type: 'button', text: '🎵 내 음원 올리기 (mp3·m4a·wav)' });
    pick.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      const name = mvAudioFileName(file.name);
      if (!name) { toast('mp3·m4a·wav 만 올릴 수 있습니다', 'err'); return; }
      if (Number(file.size) > MV_AUDIO_MAX_BYTES) { toast('30MB 가 넘습니다 — mp3·m4a 로 바꿔 주세요', 'err'); return; }
      pick.disabled = true;
      try {
        const parts = Math.max(1, Math.ceil(file.size / MV_CHUNK_BYTES));
        for (let i = 0; i < parts; i++) {
          const blob = file.slice(i * MV_CHUNK_BYTES, Math.min(file.size, (i + 1) * MV_CHUNK_BYTES));
          const data = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
          const r = await api.post('bgm_put', {
            name: name, index: i, parts: parts, total_size: file.size, data: data,
            title: file.name.replace(/\.[^.]+$/, '').slice(0, 80)
          }, null, { timeoutMs: 120000 });
          progress.textContent = '올리는 중… ' + (i + 1) + '/' + parts;
          if (i === parts - 1 && r && r.data && r.data.done === false) {
            throw new Error('조각이 덜 올라갔습니다(' + r.data.received + '/' + parts + ')');
          }
        }
        mv.audio = { name: name, title: file.name.replace(/\.[^.]+$/, '').slice(0, 80), source: 'file' };
        save();
        toast('음원을 허브 보관함에 올렸습니다', 'ok');
        if (ui && ui.repaintVideo) ui.repaintVideo();
      } catch (err) {
        progress.textContent = '';
        toast('음원 올리기 실패 — ' + errorText(err && err.code) + (err && err.message ? ' ' + String(err.message).slice(0, 80) : ''), 'err');
      } finally { pick.disabled = false; }
    });
    host.appendChild(h('div', { class: 'row' }, pick, input));
    host.appendChild(h('p', { class: 'st-hint', text: '내가 만든 노래(허깅페이스 ACE-Step·Suno 등)나 녹음 파일을 그대로 올리면 됩니다. mp3·m4a 25MB, wav 30MB 까지.' }));
  } else {
    const listHost = h('div', { class: 'st-chips' });
    const loadBtn = h('button', { class: 'btn sm', type: 'button', text: '📂 보관함 목록 불러오기' });
    loadBtn.addEventListener('click', async () => {
      loadBtn.disabled = true;
      try {
        const items = await loadBgmLibrary(api);
        listHost.replaceChildren();
        if (!items.length) {
          listHost.appendChild(h('span', { class: 'st-hint', text: '보관함이 비어 있습니다 — 내 음원을 올리거나, [영상 편집 단계] ⑥에서 무료 BGM을 골라 보관하세요.' }));
        }
        items.slice(0, 20).forEach((it) => {
          const label = (it.title || it.name) + (it.source === 'user' ? ' · 내 파일' : (it.credit_required ? ' · 출처 표기' : ''));
          const b = h('button', { class: 'st-chip' + (mv.audio.name === it.name ? ' on' : ''), type: 'button', text: label });
          b.addEventListener('click', () => {
            mv.audio = { name: it.name, title: it.title || it.name, source: 'library' };
            save();
            toast('곡을 골랐습니다: ' + (it.title || it.name), 'ok');
            if (ui && ui.repaintVideo) ui.repaintVideo();
          });
          listHost.appendChild(b);
        });
      } catch (err) {
        toast('목록을 불러오지 못했습니다 — ' + errorText(err && err.code), 'err');
      } finally { loadBtn.disabled = false; }
    });
    host.appendChild(h('div', { class: 'row' }, loadBtn));
    host.appendChild(listHost);
    host.appendChild(h('p', { class: 'st-hint', text: '무료 BGM(CC0·퍼블릭 도메인·CC BY)도 여기에서 고릅니다. CC BY 곡은 영상 설명란에 출처 문구를 넣어야 하며, 그 문구는 마무리 보고에 함께 나옵니다.' }));
  }
  host.appendChild(audioLine);

  /* ③ 가사 */
  host.appendChild(h('h3', { text: '③ 가사' }));
  const lyricChips = h('div', { class: 'st-chips' });
  MV_LYRIC_MODES.forEach((lm) => {
    const b = h('button', { class: 'st-chip' + (mv.lyric_mode === lm.id ? ' on' : ''), type: 'button', text: lm.label });
    b.addEventListener('click', () => {
      mv.lyric_mode = lm.id;
      save();
      if (ui && ui.repaintVideo) ui.repaintVideo();
    });
    lyricChips.appendChild(b);
  });
  host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '종류' }), lyricChips));
  if (mv.lyric_mode !== 'none') {
    const ta = h('textarea', { class: 'textarea', rows: '8', placeholder: '한 줄에 한 마디씩 적으세요.\n예)\n대전 밤거리 불빛 아래\n우리 둘만의 노래를 불러' });
    ta.value = mv.lyrics || '';
    const count = h('p', { class: 'st-hint', text: '' });
    const upd = () => { count.textContent = '가사 ' + mvLyricLines(ta.value).length + '줄 — 줄 하나가 한 마디 안팎에 붙습니다(곡 길이에 맞춰 나눕니다).'; };
    ta.addEventListener('input', () => { mv.lyrics = ta.value; upd(); save(); });
    upd();
    host.appendChild(ta);
    host.appendChild(count);
    host.appendChild(h('p', { class: 'st-hint', text: 'AI 가사 자동 작성은 다음 단계에서 붙습니다. 지금은 AI 채팅에서 받은 가사를 그대로 붙여넣으면 됩니다. 한 줄 14자 안팎이 화면에서 읽기 좋습니다.' }));
  } else {
    host.appendChild(h('p', { class: 'st-hint', text: '연주곡으로 갑니다 — 가사·카라오케 없이 컷과 다운비트 이펙트만 들어갑니다.' }));
  }

  /* ④ 분위기 */
  host.appendChild(h('h3', { text: '④ 분위기' }));
  const moodRow = h('div', { class: 'st-chips' });
  MV_MOODS.forEach((mo) => {
    const b = h('button', { class: 'st-chip' + (mv.mood === mo.id ? ' on' : ''), type: 'button', text: mo.label });
    b.addEventListener('click', () => {
      mv.mood = mo.id; save();
      moodRow.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    });
    moodRow.appendChild(b);
  });
  host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '곡 분위기' }), moodRow));
  host.appendChild(h('p', { class: 'st-hint', text: '지금은 고른 분위기를 기록·보고에만 씁니다(컷 밀도 추천에 참고). 곡 생성은 Phase 3.' }));

  /* ⑤ 길이 · 컷 밀도 */
  host.appendChild(h('h3', { text: '⑤ 길이 · 컷 밀도' }));
  const lenRow = h('div', { class: 'st-chips' });
  MV_LENGTHS.forEach((sec) => {
    const b = h('button', { class: 'st-chip' + (mv.length_sec === sec ? ' on' : ''), type: 'button', text: sec === 0 ? '곡 끝까지' : sec + '초' });
    b.addEventListener('click', () => {
      mv.length_sec = sec; save();
      lenRow.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    });
    lenRow.appendChild(b);
  });
  host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '길이' }), lenRow));
  const denRow = h('div', { class: 'st-chips' });
  MV_DENSITIES.forEach((d) => {
    const b = h('button', { class: 'st-chip' + (mv.density === d.id ? ' on' : ''), type: 'button', text: d.label });
    b.addEventListener('click', () => {
      mv.density = d.id; save();
      denRow.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    });
    denRow.appendChild(b);
  });
  host.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '컷 밀도' }), denRow));

  /* 이펙트 */
  const eff = h('input', { type: 'checkbox' });
  eff.checked = mv.effects === 'pulse';
  eff.addEventListener('change', () => { mv.effects = eff.checked ? 'pulse' : 'none'; save(); });
  host.appendChild(h('label', { class: 'st-field-row' },
    h('span', { class: 'field-label', text: '이펙트' }),
    h('span', { class: 'st-chips' }, h('label', { class: 'st-chip' + (mv.effects === 'pulse' ? ' on' : ''), style: 'display:inline-flex;gap:6px;align-items:center' }, eff, h('span', { text: '다운비트 번쩍임' })))));
  host.appendChild(h('p', { class: 'st-hint', text: '번쩍임은 1마디 첫 박에만 넣습니다(매 박자·강한 플래시·글리치 없음). 끄면 컷만 남습니다.' }));

  /* 보컬 무료 경로 안내 */
  const guide = h('details', { class: 'panel' },
    h('summary', { text: '🎤 노래(보컬)는 어디서 무료로 만들까 — 안내' }),
    h('div', { class: 'st-hint' },
      h('p', { text: '① 허깅페이스 ACE-Step Space — 설치 없이 웹에서 한국어 노래를 만들 수 있습니다(무료, 대기열 있음). 뽑은 파일을 위 [내 음원 올리기]로 올리면 끝.' }),
      h('p', { text: '② 내 PC에서 ACE-Step 실행 — MIT 라이선스라 상업 이용 가능. NVIDIA VRAM 8GB 이상이면 3분 곡이 1분 안팎, CPU만이면 곡당 수 분~수십 분이라 권하지 않습니다.' }),
      h('p', { text: '③ 이미 만든 곡(Suno 등)이 있으면 mp3 로 내려받아 그대로 올리면 됩니다 — 이 화면은 곡을 만들지 않고 굽기만 합니다.' }),
      h('p', { text: '④ 노래에서 보컬만 떼고 싶으면 TuneSplit·Free.ai 같은 무료 보컬 분리 웹툴을 쓰고, 결과 mp3 를 올리세요.' }),
      h('p', { text: '출처 표기: AI 로 만든 곡은 유튜브에서 “변경된 콘텐츠” 표시가 필요할 수 있습니다. 보관함의 CC BY 곡은 설명란에 출처 문구를 넣어야 합니다.' })));
  host.appendChild(guide);

  /* 렌더 */
  const renderBtn = h('button', { class: 'btn primary', type: 'button', text: '🎵 뮤직비디오 렌더 (노트북)' });
  host.appendChild(h('div', { class: 'row' }, renderBtn));
  host.appendChild(h('p', { class: 'st-hint', text: '1080×1920 30fps · 하드컷(프레임 격자 스냅) · 가사 카라오케 · 음량 −14 LUFS. 노래는 이미 곡 길이 그대로 쓰고, 고른 길이까지만 자릅니다.' }));
  renderBtn.addEventListener('click', async () => {
    if (!mv.audio.name) { toast('음원을 먼저 고르세요', 'err'); return; }
    const plan = mvMediaPlan({ images: photos, clips: clipList() });
    if (!plan.ok) { toast('사진 ' + plan.missing + '장이 더 필요합니다 — 또는 영상 컷을 1개 이상 골라 주세요', 'err'); return; }
    renderBtn.disabled = true;
    try {
      const id = await ensureCard(ctx, 'video', ui);
      const payload = mvOrderPayload({ contentId: id, brand: ctx.state.brand, images: photos, mv: mv });
      await sendOrder(ctx, 'render-mv', payload, renderBtn, (card) => showRenderReport(out, ctx, card));
    } catch (err) {
      toast(failText(err), 'err');
    } finally { renderBtn.disabled = false; }
  });
  watchOrder(ctx, 'render-mv', renderBtn, (card) => showRenderReport(out, ctx, card));

  out.replaceChildren(h('div', { class: 'panel' },
    h('h3', null, '결과'),
    h('p', { class: 'st-hint', text: '렌더를 보내면 BPM·컷 수·박자 오차가 여기에 남습니다. 결과 영상은 카드 ④·⑥의 [만든 파일]에서 내려받습니다.' })));
}

async function mountProduce(host, ctx) {
  const { h, api, toast } = ctx;
  try {
    const res = await api.getContentDetail(mem.cardId);
    const d = (res && res.data) || {};
    host.appendChild(produceSection({
      h: h,
      detail: d,
      meta: d.meta || { content_id: mem.cardId, brand: ctx.state.brand },
      brand: ctx.state.brand,
      toast: toast,
      onNavigate: (hash) => { location.hash = hash; }
    }));
  } catch (err) {
    host.appendChild(h('p', { class: 'st-hint err', text: '영상 단계를 열지 못했습니다 — ' + ((err && err.message) || err) }));
  }
}

function paintScriptBox(out, ctx, draft, materials) {
  const { h } = ctx;
  const box = h('div', { class: 'panel' }, h('h3', null, '대본 · 자막 큐'));
  const script = draft.script || draft.titles || [];
  if (Array.isArray(script) && script.length) {
    box.appendChild(h('pre', { class: 'st-pre' }, typeof script === 'string' ? script : script.join('\n')));
  }
  const cues = Array.isArray(draft.captions) ? draft.captions : [];
  if (cues.length) {
    box.appendChild(h('p', { class: 'st-hint', text: '자막 ' + cues.length + '큐 · 내레이션 ' + (Array.isArray(draft.narration) ? draft.narration.length : 0) + '큐 — 이 값으로 렌더하면 자막·목소리가 함께 들어갑니다.' }));
    const list = h('div', { class: 'st-cues' });
    cues.slice(0, 60).forEach((c) => {
      const start = Array.isArray(c) ? c[0] : c.start;
      const end = Array.isArray(c) ? c[1] : c.end;
      const text = Array.isArray(c) ? c[2] : c.text;
      list.appendChild(h('div', { class: 'st-cue' },
        h('span', { class: 'st-cue-t', text: Number(start).toFixed(1) + '–' + Number(end).toFixed(1) + 's' }),
        h('span', { text: String(text || '') })));
    });
    box.appendChild(list);
    if (cues.length > 60) box.appendChild(h('p', { class: 'st-hint', text: '… ' + (cues.length - 60) + '큐 더 있습니다(카드에 저장됨)' }));
  }
  box.appendChild(h('p', { class: 'st-hint', text: '목소리 톤: ' + toneLabel(materials.concept && materials.concept.tone) }));
  if (mem.track) {
    box.appendChild(h('p', { class: 'st-hint', text: '트랙: ' + (mem.track === 'commerce' ? 'B · 쇼핑커넥트 수익화' : 'A · 챌린지') + (mem.track === 'commerce' ? ' — 쇼핑커넥트 태그 필수 · #오늘클립챌린지 금지' : ' — #오늘클립챌린지 · 쇼핑커넥트 태그 금지') }));
  }
  /* 클립 수익화 트랙의 대가성 문구는 첫 고정댓글이 공식 위치다(v3) — 카드 draft 에 있으면 그대로 복사하게 둔다. */
  const pin = String(draft.pinned_comment || '');
  if (pin) {
    const pinBox = h('div', { class: 'st-pin' },
      h('h4', null, '첫 고정댓글 — 그대로 복사'),
      h('pre', { class: 'st-pre' }, pin),
      copyTextBtn(h, pin, ctx.toast, '고정댓글 문구 복사'),
      h('p', { class: 'st-hint', text: '본문 첫 부분 [광고]는 상품 태그를 붙이면 자동 표시됩니다. 안 보이면 직접 넣으세요.' }));
    box.appendChild(pinBox);
  }
  out.replaceChildren(box);
}

/** 노트북이 남긴 렌더 보고를 읽어 결과 칸에 그린다. */
async function showRenderReport(out, ctx, id) {
  let rep = null;
  try {
    const asset = await ctx.api.post('asset_get', { content_id: id, kind: 'report_clean' });
    if (asset && asset.data && asset.data.text) rep = JSON.parse(asset.data.text);
  } catch (e) { /* 보고를 못 읽으면 카드에서 보라고 안내한다 */ }
  paintRenderBox(out, ctx, rep, id);
}

function paintRenderBox(out, ctx, rep, contentId) {
  const { h } = ctx;
  const box = h('div', { class: 'panel' }, h('h3', null, '렌더 결과'));
  if (!rep) {
    box.appendChild(h('p', { class: 'st-hint', text: '렌더는 끝났지만 결과 보고를 아직 못 읽었습니다. 카드 ' + contentId + ' 의 제작 탭에서 결과를 확인하세요.' }));
  } else {
    box.appendChild(h('p', { class: 'st-hint', text: (rep.out || '') + ' · ' + (rep.width || '?') + '×' + (rep.height || '?') + ' · ' + (rep.duration ? Math.round(rep.duration) + '초' : '') + (rep.lufs !== null && rep.lufs !== undefined ? ' · ' + rep.lufs + ' LUFS' : '') }));
    // 뮤직비디오 보고 — 박자에 붙었는지를 기계가 확인한 값을 그대로 보여 준다
    if (rep.mv || rep.detected_bpm) {
      const mvBits = [];
      if (rep.detected_bpm) mvBits.push('BPM ' + rep.detected_bpm);
      if (rep.cut_count) mvBits.push('컷 ' + rep.cut_count);
      if (rep.max_snap_drift_ms !== undefined && rep.max_snap_drift_ms !== null) mvBits.push('박자 오차 최대 ' + rep.max_snap_drift_ms + 'ms');
      if (rep.beat_fallback) mvBits.push('비트 감지를 못 해 2초 균등 컷으로 대체');
      if (rep.lyrics_source) mvBits.push('가사 ' + (rep.lyrics_source === 'none' ? '없음(연주곡)' : rep.lyric_lines + '줄'));
      if (mvBits.length) box.appendChild(h('p', { class: 'st-hint', text: '🎵 ' + mvBits.join(' · ') }));
      if (rep.effects_used) box.appendChild(h('p', { class: 'st-hint', text: '이펙트: ' + rep.effects_used + (rep.scene_check ? ' · 장면 전환 검사 ' + rep.scene_check : '') }));
    }
    if (rep.note) box.appendChild(h('p', { class: 'st-hint', text: rep.note }));
    const checks = Array.isArray(rep.checks) ? rep.checks : [];
    if (checks.length) {
      box.appendChild(h('div', { class: 'st-checks' }, checks.map((c) => h('span', {
        class: 'st-check ' + String(c.status || '').toLowerCase(),
        text: (c.status === 'PASS' ? '✓ ' : c.status === 'WARN' ? '! ' : '✗ ') + (c.id || '') + ' ' + (c.value || '')
      }))));
    }
  }
  out.replaceChildren(box);
}

/* ────────────────────────── 인스타 피드 ────────────────────────── */

function paintFeed(actions, out, ctx, ui) {
  const { h, toast } = ctx;
  const m = mem.materials;
  /* 재료는 이 화면에서도 바뀐다. 화면을 열 때 한 번만 만들어 두면 [채우기]가 찍힌 카드가 저장된다(2026-12-29) */
  const cardsNow = () => buildFeedCards({ materials: m });
  const captionNow = () => feedCaption(m) + '\n\n' + hashtagsOf(m).join(' ');

  actions.appendChild(h('p', { class: 'st-hint', text: '사진 → 1080×1350 카드 6장. 보정은 캔버스 필터로만(원본 파일은 그대로). PNG 로 내려받아 인스타에 직접 올립니다.' }));
  const saveAllBtn = h('button', { class: 'btn primary', type: 'button', text: '⬇ 카드 6장 PNG 저장', onclick: () => saveCards() });
  actions.appendChild(h('div', { class: 'row' },
    saveAllBtn,
    copyTextBtn(h, captionNow, toast, '캡션·해시태그 복사'),
    h('button', {
      class: 'ghost-btn sm', type: 'button', text: 'AI로 카드 글 쓰기',
      onclick: () => { if (mem.cardId) ctx.openDetail(mem.cardId, 'ig_feed'); else toast('먼저 카드로 저장하세요', 'err'); }
    })));
  // 5~8장을 순서대로 저장한다 — 아이폰·사파리가 여러 장을 막을 수 있어 폴백(카드마다 저장)을 함께 알린다.
  actions.appendChild(h('p', { class: 'st-hint', id: 'st-card-save-hint', text: exportHintText(FEED_CARDS, { ios: isIosLike(uaText()) }) }));

  const filters = h('div', { class: 'st-chips' });
  FILTER_PRESETS.forEach((f) => {
    const b = h('button', { class: 'st-chip' + (mem.feedFilter === f.id ? ' on' : ''), type: 'button', text: f.label });
    b.addEventListener('click', () => {
      mem.feedFilter = f.id;
      filters.querySelectorAll('.st-chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      paintCards();
    });
    filters.appendChild(b);
  });
  actions.appendChild(h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '보정' }), filters));

  /* 워터마크(2026-11-25) — 기본은 이 카드 트랙의 계정(A @daejeon_daily · B @m2ow.mari). 사진·카드뉴스에도 영상과 같은 계정 표시를 넣는다. */
  const wmOn = h('input', { type: 'checkbox' });
  wmOn.checked = mem.watermark.enabled !== false;
  wmOn.addEventListener('change', () => { mem.watermark.enabled = wmOn.checked; paintCards(); });
  const wmText = h('input', { class: 'input st-wm-text', type: 'text', maxlength: '24', value: mem.watermark.text || '', placeholder: photoWatermarkFor(ctx.state.brand).text, 'aria-label': '워터마크 문구' });
  wmText.addEventListener('input', () => { mem.watermark.text = wmText.value; paintCards(); });
  const wmPos = h('select', { class: 'input st-wm-pos', 'aria-label': '워터마크 위치', onchange: () => { mem.watermark.position = wmPos.value; paintCards(); } },
    ...WATERMARK_POSITIONS.map((p) => h('option', { value: p.id, selected: mem.watermark.position === p.id ? '' : null, text: p.label })));
  const wmRow = h('div', { class: 'st-field-row' },
    h('span', { class: 'field-label', text: '워터마크' }),
    h('label', { class: 'st-wm-on' }, wmOn, h('span', { text: '넣기' })),
    wmText, wmPos);
  actions.appendChild(wmRow);
  actions.appendChild(h('p', { class: 'st-hint', text: '카드에도 영상과 같은 계정 표시(' + photoWatermarkFor(ctx.state.brand).text + ')가 들어갑니다 — 옅은 흰 글씨로 오른쪽 아래에. 끄거나 문구·위치를 바꿀 수 있어요.' }));

  const grid = h('div', { class: 'st-cards' });
  const photoLine = h('p', { class: 'st-hint', role: 'status', hidden: true });
  out.replaceChildren(h('div', { class: 'panel' }, h('h3', null, '카드 미리보기'), photoLine, grid));

  const photoFor = (card) => (m.photos || []).find((p) => p.name === card.photo) || null;
  const cardDrawOpts = (ci, total) => ({
    theme: CARD_THEME[ctx.state.brand] || CARD_THEME.daejeon_youth,
    filter: mem.feedFilter, brandName: ctx.BRANDS[ctx.state.brand].name,
    watermark: mem.watermark, brand: ctx.state.brand, index: ci, total: total
  });

  let paintNo = 0;
  async function paintCards() {
    const no = ++paintNo;
    const cards = cardsNow();
    const made = [];
    await warmCardFonts();          // 폰트가 오기 전에 그리면 폴백 글꼴로 굽는다(2026-11-28)
    for (let ci = 0; ci < cards.length; ci += 1) {
      const card = cards[ci];
      const photo = photoFor(card);
      const img = photo ? await loadImageSafe(previewUrlOf(photo)) : null;
      if (no !== paintNo) return;   // 그 사이 재료나 보정이 또 바뀌었다 — 새로 그리는 쪽에 맡긴다
      made.push(h('div', { class: 'st-card' },
        drawCard(card, img, cardDrawOpts(ci, cards.length)) || h('div', { class: 'st-card-fallback', text: '카드를 그리지 못했습니다' }),
        h('span', { class: 'st-card-cap', text: '0' + card.no + ' ' + card.kicker + ' — ' + card.headline }),
        h('div', { class: 'row' },
          h('button', { class: 'ghost-btn sm st-card-save', type: 'button', text: '저장', onclick: () => saveOneCard(ci) }),
          photopeaCardLink(card, ctx))));
    }
    if (no !== paintNo) return;
    grid.replaceChildren(...made);
    readCardPhotos(cards);
  }

  /* 다시 연 카드의 사진 — 글자만 먼저 그려 두고, 카드에 쓰는 사진만 읽어 와 다시 그린다 */
  const lost = new Set();   // 못 읽은 사진 — 다시 그릴 때마다 또 부르지 않는다
  let reading = false;
  async function readCardPhotos(cards) {
    const need = cards.map(photoFor).filter((p, i, all) => p && isDark(p) && !lost.has(p.id) && all.indexOf(p) === i);
    if (reading || !need.length || mem.materials !== m) return;
    reading = true;
    photoLine.hidden = false;
    photoLine.textContent = '카드에 넣을 사진을 불러오고 있어요…';
    await readPreviews(ctx, need, (p, url, n) => {
      if (!url) lost.add(p.id);
      photoLine.textContent = '카드에 넣을 사진을 불러오고 있어요 ' + n + '/' + need.length;
    });
    reading = false;
    photoLine.hidden = !lost.size;
    photoLine.replaceChildren(...(lost.size ? ['사진 ' + lost.size + '장을 못 불러와서 글자만 있는 카드가 있어요. ',
      h('button', { class: 'ghost-btn sm', type: 'button', text: '다시 불러오기', onclick: () => { lost.clear(); paintCards(); } })] : []));
    paintCards();
  }
  paintCards();
  let paintTimer = 0;
  ui.onMaterials = () => { clearTimeout(paintTimer); paintTimer = setTimeout(paintCards, 250); };   // 글자마다 6장을 그리지 않게

  /** 저장할 그림 한 장. 아직 안 읽은 사진은 기다렸다가 넣고, 끝내 못 읽으면 noPhoto 로 알린다. */
  async function bakeCard(cards, ci) {
    const photo = photoFor(cards[ci]);
    const img = photo ? await loadImageSafe(await previewOf(ctx, photo)) : null;
    const canvas = drawCard(cards[ci], img, cardDrawOpts(ci, cards.length));
    return { blob: canvas ? await canvasToPng(canvas) : null, noPhoto: !!photo && !img };
  }

  /** 카드 한 장만 저장 — 여러 장 저장이 막힐 때 쓰는 폴백. */
  async function saveOneCard(ci) {
    const cards = cardsNow();
    const { blob, noPhoto } = await bakeCard(cards, ci);
    const name = cardFileName(m.place.name, cards[ci].no);
    if (blob && downloadBlob(blob, name)) toast(name + ' 저장을 시작했습니다' + (noPhoto ? '. 사진은 못 불러와서 빠졌어요' : ''), noPhoto ? 'err' : 'ok');
    else toast('카드를 내려받지 못했습니다 — 브라우저를 확인하세요', 'err');
  }

  /* 카드 6장 저장 — 장 사이 간격을 두고 순서대로(js/cardExport.js). 한 장이 막혀도 나머지를 계속한다. */
  let savingCards = false;
  async function saveCards() {
    if (savingCards) return;
    savingCards = true;
    const cards = cardsNow();
    const label = saveAllBtn ? saveAllBtn.textContent : '';
    if (saveAllBtn) { saveAllBtn.disabled = true; saveAllBtn.textContent = exportProgressText(1, cards.length); }
    let res = null; let bare = 0;
    try {
      res = await saveCardsInOrder({
        cards: cards.map((card) => Object.assign({}, card, { name: cardFileName(m.place.name, card.no) })),
        render: async (card, ci) => {
          const { blob, noPhoto } = await bakeCard(cards, ci);
          if (noPhoto) bare += 1;
          return blob;
        },
        save: (blob, name) => downloadBlob(blob, name),
        gapMs: exportGapMs(CARD_EXPORT_GAP_MS),
        onProgress: (p) => { if (saveAllBtn) saveAllBtn.textContent = exportProgressText(p.index, p.total); },
        isCancelled: () => !!(saveAllBtn && saveAllBtn.isConnected === false)
      });
    } finally {
      savingCards = false;
      if (saveAllBtn) { saveAllBtn.disabled = false; saveAllBtn.textContent = label || '⬇ 카드 6장 PNG 저장'; }
    }
    toast(exportResultText(res) + (bare ? '. 사진을 못 불러와서 빠진 카드 ' + bare + '장' : ''), res && res.saved > 0 && !bare ? 'ok' : 'err');
  }
}

/** 이 브라우저의 사용자 에이전트 — 아이폰·사파리면 카드 저장 안내를 더 분명히 한다. */
function uaText() {
  try { return (typeof navigator !== 'undefined' && navigator && navigator.userAgent) || ''; } catch (e) { return ''; }
}

/** 사진 한 장을 카드에 그릴 수 있는 이미지로. 실패하면 null(글자만 그린다). */
function loadImageSafe(url) {
  if (typeof Image === 'undefined' || !url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * 카드 한 장 포토피아 링크 (2026-11-29) — 초안 글자를 레이어로 넣은 새 문서를 새 탭에서 연다.
 *  · `a` 로 여는 이유: 사용자가 누른 이동이라 팝업 차단에 걸리지 않고, 폰 사파리에서도 그대로 열린다.
 *  · 링크가 길어 글자를 잘랐으면 누를 때 한 번 알린다(조용히 잘리지 않게).
 */
function photopeaCardLink(card, ctx) {
  const { h, toast } = ctx;
  const brand = (ctx.state && ctx.state.brand) || 'daejeon_youth';
  const plan = photopeaPlan([card], { preset: '4:5', brand: brand });
  const a = h('a', {
    class: 'ghost-btn sm st-card-save', href: plan.url, target: '_blank', rel: 'noopener noreferrer',
    title: photopeaHintText(), text: '포토피아'
  });
  if (plan.note) a.addEventListener('click', () => toast(plan.note, 'ok'));
  return a;
}
