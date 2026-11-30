/**
 * js/videoMediaPanel.js · 일반 영상의 「카드에 올린 영상 선택」 화면 (2026-11-30, P2)
 *
 * 무엇을 하나
 *   #/create/video › 일반 영상 카드에, 카드에 올린 **영상·사진을 한 줄 목록으로 골라**
 *   순서·구간(트림)·사진 노출 길이를 정하고, 자막 크기·어절 카라오케를 고른 뒤 그대로 렌더로 보낸다.
 *   계산은 js/videoMediaPlan.js(순수 함수)가 하고, 이 파일은 화면만 만든다.
 *
 * 지키는 것
 *   · 폰 360·390px **1열** · 가로 스크롤 0 · 누를 것은 최소 44×44px (AGENTS.md 8번).
 *   · 결과 미리보기 = 실제 결과 · 세이프존 좌표는 js/safezone.js 표를 그대로 쓴다(임의 추정 금지).
 *   · 영상 길이·썸네일은 **원본 파일을 고를 때만** 읽는다(카드에 올린 파일은 비공개 드라이브에 있어 브라우저가 못 읽는다).
 *     길이를 모르면 0 으로 두고 합계에서 빼며, 화면에 그렇다고 적는다(지어내지 않는다).
 *   · 모든 글자는 textContent(h)로만. innerHTML 금지.
 */

import {
  VM, CAPTION_SIZES, captionSizeById, normalizeMediaList, normalizeMediaItem, mediaSummary, itemSeconds,
  tc, formatBytes, checkPickFile, captionsOf, karaokeToggle, mediaToSequence, mediaNotes, previewBox,
  CAPTION_SIZE_DEFAULT
} from './videoMediaPlan.js?v=20261130b';
import { listUploads } from './uploadVideo.js?v=20261130d';
import { choicePlatform } from './safezone.js?v=20261129b';

/* 원본 파일 · 이 브라우저 메모리에만 둔다(카드에는 이름만 남는다). 새로고침하면 사라진다. */
const localFiles = new Map();

/** 이 화면에서 마지막으로 읽은 영상 정보(길이·썸네일) · 이름 기준. */
const probed = new Map();

function fmtProbe(file) {
  const key = String((file && file.name) || '');
  return probed.get(key) || null;
}

/** video 파일에서 길이와 3초 간격 썸네일을 읽는다. 실패하면 null(화면은 길이 없이 계속 간다). */
function probeVideo(file) {
  return new Promise((resolve) => {
    let url = '';
    try { url = URL.createObjectURL(file); } catch (e) { resolve(null); return; }
    const done = (val) => {
      try { URL.revokeObjectURL(url); } catch (e) { /* 무시 */ }
      resolve(val);
    };
    let v;
    try { v = document.createElement('video'); } catch (e) { done(null); return; }
    if (!v) { done(null); return; }
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    v.src = url;
    const timer = setTimeout(() => done(null), 20000);
    v.addEventListener('error', () => { clearTimeout(timer); done(null); });
    v.addEventListener('loadedmetadata', async () => {
      const duration = Math.max(0, Number(v.duration) || 0);
      const thumbs = [];
      try {
        const step = VM.THUMB_STEP_SEC;
        const count = Math.min(12, Math.max(1, Math.ceil(duration / step)));
        const cv = document.createElement('canvas');
        const scale = 96;
        cv.width = scale;
        cv.height = Math.round((scale * 16) / 9);
        const g = cv.getContext('2d');
        for (let i = 0; i < count; i++) {
          const t = Math.min(Math.max(0, i * step), Math.max(0, duration - 0.05));
          // eslint-disable-next-line no-await-in-loop
          const ok = await seek(v, t);
          if (!ok) break;
          try {
            g.drawImage(v, 0, 0, cv.width, cv.height);
            thumbs.push({ t: Math.round(t * 10) / 10, url: cv.toDataURL('image/jpeg', 0.6) });
          } catch (e) { break; }
        }
      } catch (e) { /* 썸네일 없이 길이만 쓴다 */ }
      clearTimeout(timer);
      done({ duration: Math.round(duration * 100) / 100, thumbs: thumbs });
    });
  });
}

function seek(v, t) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => { if (!settled) { settled = true; v.removeEventListener('seeked', onSeeked); resolve(ok); } };
    const onSeeked = () => finish(true);
    v.addEventListener('seeked', onSeeked);
    setTimeout(() => finish(false), 4000);
    try { v.currentTime = t; } catch (e) { finish(false); }
  });
}

/**
 * 패널 하나를 host 에 그린다.
 * opts: { materials, save(), ensureCard(), draft, uploadVideo, api, brand, onOrderChange? }
 */
export function videoMediaPanel(host, ctx, opts) {
  const { h, toast } = ctx;
  const o = opts || {};
  const m = o.materials;
  const vo = m.video;
  if (!Array.isArray(vo.media)) vo.media = [];
  const save = () => { if (typeof o.save === 'function') o.save(); };

  const media = () => normalizeMediaList(vo.media);
  const setMedia = (list) => {
    vo.media = normalizeMediaList(list);
    save();
    paintList();
  };

  /* ── 머리 ── */
  host.appendChild(h('h3', { text: '카드에 올린 영상 선택' }));
  host.appendChild(h('p', { class: 'st-hint', text:
    '카드에 올린 영상과 사진을 한 줄로 늘어놓고 순서를 정합니다. 영상은 ' + VM.MAX_VIDEOS + '개 · 트림한 합계 '
    + Math.round(VM.TOTAL_MAX_SEC / 60) + '분 · 클립 하나 ' + Math.round(VM.CLIP_MAX_SEC / 60) + '분 · 파일 하나 '
    + formatBytes(VM.FILE_MAX_BYTES) + ' 까지입니다. 아무것도 고르지 않으면 지금처럼 사진 전체로 굽습니다.' }));

  /* ── ① 올리기·불러오기 ── */
  const fileIn = h('input', { type: 'file', accept: 'video/mp4,video/quicktime,video/x-m4v,.mp4,.mov,.m4v', multiple: true, class: 'vm-file' });
  const uploadBtn = h('button', { class: 'btn sm', type: 'button', text: '🎬 영상 올리기 (mp4·mov·m4v)' });
  const loadBtn = h('button', { class: 'btn sm', type: 'button', text: '📂 카드에 올린 것 불러오기' });
  const pickHost = h('div', { class: 'vm-pick' });
  const notice = h('p', { class: 'st-hint vm-notice', text: '' });
  host.appendChild(h('div', { class: 'vm-row' }, uploadBtn, loadBtn));
  host.appendChild(fileIn);
  host.appendChild(notice);

  uploadBtn.addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', async () => {
    const files = Array.from(fileIn.files || []);
    fileIn.value = '';
    if (!files.length) return;
    let cardId = '';
    try {
      cardId = await (typeof o.ensureCard === 'function' ? o.ensureCard() : '');
    } catch (err) {
      toast('카드를 먼저 저장하지 못했어요 · ' + ((err && err.message) || ''), 'err');
      return;
    }
    if (!cardId) { toast('카드를 먼저 저장해야 영상을 올릴 수 있어요', 'err'); return; }
    uploadBtn.disabled = true;
    try {
      for (const f of files) {
        const chk = checkPickFile(f);
        if (!chk.ok) { toast(chk.text, 'err'); continue; }
        if (media().length >= 40) break;
        notice.textContent = f.name + ' · 올리는 중…';
        try {
          const r = await o.uploadVideo({ api: o.api, contentId: cardId, file: f });
          localFiles.set(r.name, f);
          const info = await probeVideo(f);
          if (info) probed.set(r.name, info);
          const item = normalizeMediaItem({ name: r.name, kind: 'video', duration_sec: info ? info.duration : 0, bytes: f.size });
          setMedia(media().concat([item]));
          notice.textContent = f.name + ' · 올렸어요' + (info ? ' (' + tc(info.duration) + ')' : '');
        } catch (err) {
          notice.textContent = '';
          toast(f.name.slice(0, 24) + ' 을(를) 올리지 못했어요 · ' + ((err && err.message) || err), 'err');
        }
      }
    } finally {
      uploadBtn.disabled = false;
      paintPick();
    }
  });

  /* ── ② 카드에 올린 것 고르기 ── */
  let pickOpen = false;
  let uploads = null;
  async function paintPick() {
    if (!pickOpen) { pickHost.replaceChildren(); pickHost.hidden = true; return; }
    pickHost.hidden = false;
    pickHost.replaceChildren(h('p', { class: 'st-hint', text: '불러오는 중…' }));
    const cardId = o.cardId ? o.cardId() : '';
    if (!cardId) {
      pickHost.replaceChildren(h('p', { class: 'st-hint', text: '먼저 카드로 저장하면 카드에 올린 영상 목록이 나옵니다.' }));
      return;
    }
    if (!uploads) {
      try { uploads = await listUploads(o.api, cardId); }
      catch (err) { uploads = []; pickHost.replaceChildren(h('p', { class: 'st-hint err', text: '목록을 가져오지 못했어요 · ' + ((err && err.message) || err) })); return; }
    }
    const picked = media().map((x) => x.name);
    const rows = [];
    const videos = (uploads || []).filter((it) => it && it.kind === 'video' && it.complete !== false && picked.indexOf(it.name) < 0);
    const photos = (m.photos || []).filter((p) => p.uploaded && picked.indexOf(p.name) < 0);
    if (!videos.length && !photos.length) {
      rows.push(h('p', { class: 'st-hint', text: picked.length ? '카드에 올린 것을 모두 골랐습니다.' : '카드에 올린 영상이 없습니다 · [🎬 영상 올리기]로 먼저 올려 주세요.' }));
    }
    videos.forEach((it) => {
      rows.push(h('div', { class: 'vm-pickrow' },
        h('span', { class: 'vm-kind', text: '🎬' }),
        h('span', { class: 'vm-pickname', text: it.name }),
        h('span', { class: 'vm-picksize', text: it.size ? formatBytes(it.size) : '' }),
        h('button', { class: 'btn sm', type: 'button', text: '+ 넣기', onclick: () => {
          const known = probed.get(it.name);
          addItem({ name: it.name, kind: 'video', duration_sec: known ? known.duration : 0, bytes: Number(it.size) || 0 });
        } })));
    });
    photos.forEach((p) => {
      rows.push(h('div', { class: 'vm-pickrow' },
        h('span', { class: 'vm-kind', text: '🖼' }),
        h('span', { class: 'vm-pickname', text: p.name }),
        h('span', { class: 'vm-picksize', text: '사진' }),
        h('button', { class: 'btn sm', type: 'button', text: '+ 넣기', onclick: () => addItem({ name: p.name, kind: 'photo' }) })));
    });
    pickHost.replaceChildren(...rows);
  }
  loadBtn.addEventListener('click', () => { pickOpen = !pickOpen; uploads = null; paintPick(); });

  function addItem(raw) {
    const it = normalizeMediaItem(raw);
    if (!it) return;
    const list = media();
    if (list.some((x) => x.name === it.name)) { toast('이미 목록에 있어요', 'err'); return; }
    if (it.kind === 'video' && list.filter((x) => x.kind === 'video').length >= VM.MAX_VIDEOS) {
      toast('영상은 ' + VM.MAX_VIDEOS + '개까지예요', 'err'); return;
    }
    /* 새 항목은 늘 마지막에 붙인다 · 파일명 순 자동 정렬 금지(사용자가 정한 순서가 기준). */
    setMedia(list.concat([it]));
    paintPick();
  }

  /* ── ③ 고른 순서 + 요약 ── */
  const listHost = h('div', { class: 'vm-list' });
  const sumHost = h('div', { class: 'vm-sum' });
  host.appendChild(listHost);
  host.appendChild(sumHost);

  function paintList() {
    const list = media();
    listHost.replaceChildren();
    if (!list.length) {
      listHost.appendChild(h('p', { class: 'st-hint', text: '아직 고른 것이 없습니다 · 위 [🎬 영상 올리기]나 [📂 카드에 올린 것 불러오기]로 넣으세요.' }));
      paintSum();
      return;
    }
    list.forEach((it, i) => listHost.appendChild(rowOf(it, i, list.length)));
    paintSum();
  }

  function rowOf(it, i, total) {
    const nameEl = h('span', { class: 'vm-name', text: it.name });
    const ops = h('div', { class: 'vm-ops' },
      h('button', { class: 'vm-op', type: 'button', 'aria-label': (i + 1) + '번째를 위로', text: '↑', disabled: i === 0, onclick: () => move(i, -1) }),
      h('button', { class: 'vm-op', type: 'button', 'aria-label': (i + 1) + '번째를 아래로', text: '↓', disabled: i === total - 1, onclick: () => move(i, 1) }),
      h('button', { class: 'vm-op danger', type: 'button', 'aria-label': (i + 1) + '번째 빼기', text: '✕', onclick: () => setMedia(media().filter((x) => x.name !== it.name)) }));
    const head = h('div', { class: 'vm-rowhead' },
      h('span', { class: 'vm-no', text: String(i + 1) }),
      h('span', { class: 'vm-kind', text: it.kind === 'video' ? '🎬' : '🖼' }),
      nameEl, ops);
    const body = h('div', { class: 'vm-body' });
    if (it.kind === 'video') body.appendChild(videoBits(it));
    else body.appendChild(photoBits(it));
    return h('div', { class: 'vm-item' + (it.kind === 'video' ? ' is-video' : ' is-photo') }, head, body);
  }

  function move(i, d) {
    const list = media();
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const copy = list.slice();
    const t = copy[i]; copy[i] = copy[j]; copy[j] = t;
    setMedia(copy);
  }

  function patchItem(name, patch) {
    const list = media().map((x) => (x.name === name ? normalizeMediaItem(Object.assign({}, x, patch)) : x));
    vo.media = list;
    save();
    paintList();
  }

  /* 영상 한 줄 · 길이·썸네일·트림 */
  function videoBits(it) {
    const box = h('div', { class: 'vm-video' });
    const info = probed.get(it.name);
    const dur = Number(it.duration_sec) || (info ? info.duration : 0);
    if (!dur) {
      const rePick = h('input', { type: 'file', accept: 'video/mp4,video/quicktime,video/x-m4v,.mp4,.mov,.m4v', class: 'vm-file' });
      const b = h('button', { class: 'btn sm', type: 'button', text: '원본 파일에서 길이·썸네일 읽기' });
      b.addEventListener('click', () => rePick.click());
      rePick.addEventListener('change', async () => {
        const f = rePick.files && rePick.files[0];
        rePick.value = '';
        if (!f) return;
        if (String(f.name) !== it.name) {
          toast('같은 이름의 파일을 골라야 해요 · ' + it.name, 'err');
          return;
        }
        b.disabled = true;
        const got = await probeVideo(f);
        b.disabled = false;
        if (!got) { toast('길이를 읽지 못했어요(코덱·용량) · 트림 없이 끝까지 씁니다', 'err'); return; }
        probed.set(f.name, got);
        patchItem(it.name, { duration_sec: got.duration, trim_start: 0, trim_end: got.duration });
      });
      box.appendChild(h('p', { class: 'st-hint', text: '길이를 아직 모릅니다 · 이대로면 끝까지 씁니다.' }));
      box.appendChild(h('div', { class: 'vm-row' }, b, rePick));
      return box;
    }
    /* 썸네일 · 3초 간격 스토리보드(가로 스크롤 없이 줄바꿈) */
    const strip = h('div', { class: 'vm-thumbs' });
    if (info && info.thumbs && info.thumbs.length) {
      info.thumbs.forEach((t) => {
        strip.appendChild(h('span', { class: 'vm-thumb', title: t.t + '초' },
          h('img', { src: t.url, alt: t.t + '초 장면' }),
          h('i', { text: tc(t.t) })));
      });
    } else {
      strip.appendChild(h('span', { class: 'st-hint', text: '썸네일은 원본 파일을 고를 때 만들어 집니다.' }));
    }
    box.appendChild(strip);
    box.appendChild(trimRow(it, dur));
    return box;
  }

  function trimRow(it, dur) {
    const startEl = h('input', { class: 'vm-range', type: 'range', min: '0', max: String(Math.max(0.5, dur)), step: '0.1', value: String(it.trim_start), 'aria-label': '시작 (초)' });
    const endEl = h('input', { class: 'vm-range', type: 'range', min: '0', max: String(Math.max(0.5, dur)), step: '0.1', value: String(it.trim_end || dur), 'aria-label': '끝 (초)' });
    const line = h('span', { class: 'vm-tc', text: tc(it.trim_start) + '–' + tc(it.trim_end || dur) + ' · 길이 ' + tc(itemSeconds(it)) });
    const apply = (which) => {
      let s = Number(startEl.value);
      let e = Number(endEl.value);
      if (e - s < VM.MIN_CLIP_SEC) { if (which === 'start') s = Math.max(0, e - VM.MIN_CLIP_SEC); else e = Math.min(dur, s + VM.MIN_CLIP_SEC); }
      patchItem(it.name, { trim_start: s, trim_end: e });
    };
    startEl.addEventListener('change', () => apply('start'));
    endEl.addEventListener('change', () => apply('end'));
    return h('div', { class: 'vm-trim' },
      h('label', { class: 'vm-trimlab' }, h('span', { text: '시작' }), startEl),
      h('label', { class: 'vm-trimlab' }, h('span', { text: '끝' }), endEl),
      line);
  }

  /* 사진 한 줄 · 노출 길이 */
  function photoBits(it) {
    const inp = h('input', { class: 'vm-num', type: 'number', min: String(VM.PHOTO_SEC_MIN), max: String(VM.PHOTO_SEC_MAX), step: '0.5', value: String(it.photo_sec), 'aria-label': '이 사진을 보여 줄 초' });
    inp.addEventListener('change', () => {
      const v = Math.min(VM.PHOTO_SEC_MAX, Math.max(VM.PHOTO_SEC_MIN, Number(inp.value) || VM.PHOTO_SEC_DEFAULT));
      inp.value = String(v);
      patchItem(it.name, { photo_sec: v });
    });
    return h('div', { class: 'vm-photo' }, h('span', { class: 'st-hint', text: '보여 줄 시간' }), inp, h('span', { class: 'st-hint', text: '초 (1~5초)' }));
  }

  /* 요약 + 막는 것 */
  function paintSum() {
    const list = media();
    const s = mediaSummary(list);
    const seq = mediaToSequence(list);
    sumHost.replaceChildren(
      h('p', { class: 'vm-total', text: '영상 ' + s.videos + '개 · 사진 ' + s.photos + '장 · 합계 ' + tc(list.reduce((n, x) => n + itemSeconds(x), 0)) + ' / 3:00 · 영상 용량 ' + formatBytes(s.bytes) + ' / ' + formatBytes(VM.SELECTION_MAX_BYTES) }),
      ...mediaNotes(s, seq).map((n) => h('p', { class: 'st-hint' + (n.level === 'err' ? ' err' : ''), text: n.text })));
    if (typeof o.onOrderChange === 'function') o.onOrderChange({ summary: s, sequence: seq });
  }

  /* ── ④ 미리보기 + 자막 ── */
  const prevHost = h('div', { class: 'vm-preview' });
  host.appendChild(h('h3', { text: '미리보기 · 자막' }));
  host.appendChild(prevHost);
  paintPreview();

  function paintPreview() {
    const platformId = choicePlatform(vo.platform_choice || vo.platform || 'all');
    const box = previewBox(platformId);
    const size = captionSizeById(vo.media_caption_size);
    const draftCaptions = captionsOf(o.draft && o.draft.captions);
    const kt = karaokeToggle(draftCaptions);
    const stage = h('div', { class: 'vm-stage', 'aria-label': '9:16 미리보기' });
    const crop = h('div', { class: 'vm-crop', text: '9:16' });
    const safe = h('div', { class: 'vm-safe', style: 'left:' + (box.x0 / box.w * 100) + '%;right:' + ((box.w - box.x1) / box.w * 100) + '%;top:' + (box.y0 / box.h * 100) + '%;bottom:' + ((box.h - box.y1) / box.h * 100) + '%' });
    const capY = (box.captionY / box.h) * 100;
    const capBox = h('div', { class: 'vm-cap', style: 'bottom:' + (100 - capY) + '%;font-size:' + Math.max(10, Math.round((size.px * 320) / 1080)) + 'px', text: '자막이 여기에' });
    stage.appendChild(crop);
    stage.appendChild(safe);
    stage.appendChild(capBox);

    const sizeChips = h('div', { class: 'st-chips' },
      ...CAPTION_SIZES.map((c) => {
        const b = h('button', { class: 'st-chip' + (c.id === vo.media_caption_size ? ' on' : ''), type: 'button', text: c.label + ' ' + c.px + 'px' });
        b.addEventListener('click', () => { vo.media_caption_size = c.id; save(); paintPreview(); });
        return b;
      }));
    const kOn = vo.media_karaoke === true;
    const kBtn = h('button', { class: 'st-chip' + (kOn && kt.enabled ? ' on' : ''), type: 'button', text: kOn && kt.enabled ? '✓ 어절 카라오케 켜짐' : '어절 카라오케 꺼짐', disabled: !kt.enabled });
    kBtn.addEventListener('click', () => {
      if (!kt.enabled) return;
      vo.media_karaoke = !(vo.media_karaoke === true);
      save();
      paintPreview();
    });

    const capRows = h('div', { class: 'vm-caps' });
    if (!draftCaptions.length) {
      capRows.appendChild(h('p', { class: 'st-hint', text: '문장이 생기면 여기에 시작–끝 시각과 함께 나옵니다.' }));
    } else {
      draftCaptions.slice(0, 40).forEach((c) => {
        capRows.appendChild(h('div', { class: 'vm-caprow' },
          h('span', { class: 'vm-captc', text: tc(c.start) + '–' + tc(c.end) }),
          h('span', { class: 'vm-captext', text: c.text })));
      });
      if (draftCaptions.length > 40) capRows.appendChild(h('p', { class: 'st-hint', text: '문장 ' + draftCaptions.length + '개 중 40개만 보여 줍니다(굽는 데는 전부 들어갑니다).' }));
    }

    prevHost.replaceChildren(
      h('div', { class: 'vm-prev-wrap' }, stage, h('p', { class: 'st-hint', text: '세이프존: ' + box.label + ' · 자막 밑단 y=' + box.captionY + 'px, 한 줄 ' + box.captionCpl + '자까지 · 실제로 굽는 자리와 같은 표(js/safezone.js)입니다.' })),
      h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '자막 크기' }), sizeChips),
      h('div', { class: 'st-field-row' }, h('span', { class: 'field-label', text: '자막 연출' }), h('div', { class: 'st-chips' }, kBtn)),
      h('p', { class: 'st-hint', text: kt.why + (kOn && kt.enabled ? ' 글자 크기는 오더 값(caption_options.size_px)으로 실립니다.' : '') }),
     /* 정직하게: 굽는 쪽(노트북)은 아직 이 크기를 읽지 않는다 — 미리보기·오더 값만 남는다. */
      h('p', { class: 'st-hint', text: '지금 굽는 쪽(노트북)은 세이프존 표의 자막 크기를 씁니다. 고른 크기는 오더에 그대로 실려 다음 판 노트북부터 결과에 나옵니다.' }),
      capRows);
  }

  paintList();
  paintPick();

  /* 바깥(렌더 버튼)이 쓰는 것 · 지금 화면의 목록·옵션·검사 결과 */
  return {
    list: media,
    summary: () => mediaSummary(media()),
    sequence: () => mediaToSequence(media()),
    blocking: () => mediaSummary(media()).blocking,
    captionOptions: () => ({
      sizeId: vo.media_caption_size || CAPTION_SIZE_DEFAULT,
      karaokeWord: vo.media_karaoke === true,
      safeZone: choicePlatform(vo.platform_choice || vo.platform || 'all')
    }),
    repaint: () => { paintList(); paintPick(); paintPreview(); }
  };
}

/** 원본 파일 캐시 · 새로고침하면 사라진다(브라우저 메모리). */
export function cachedFile(name) {
  return localFiles.get(String(name || '')) || null;
}
