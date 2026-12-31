/**
 * js/draftView.js — 카드 상세 '작성본' 탭 (2026-11-19)
 *
 * 왜 있나: 초안 카드에서 "무슨 내용인지" 알 수 없다는 지적(11/19) 뒤에 만든 화면.
 *  - 초안·작성 중·확인 대기·수정 중 카드는 상세가 이 탭으로 바로 열린다.
 *  - 있는 채널의 본문·대본을 글로 읽고, [본문 복사]로 폰에서 바로 붙여 쓴다.
 *  - 본문이 아예 없으면 그 사실을 크게 보여 주고, 붙여넣어 넣을 수 있게 한다.
 *
 * 데이터는 Drive payload 의 채널 키(blog·shorts·reels·ig_feed·clip·daangn)를 그대로 쓴다.
 * 서버·시트 스키마 변경 없음 — update_content 의 patch(최상위 키 교체)로만 저장한다.
 *
 * 피드 칸의 [AI로 카드 만들기] (2026-12-29) — 서버(gas/IgCardDraft.gs)에 초안 기능이 있는데 누를 곳이 없었다.
 *  - 블로그 글에 적힌 사실로만 카드 글과 캡션을 만든다. 블로그 글은 건드리지 않는다.
 *  - 이미 적어 둔 피드 글이 있거나 이미 올린 피드면 버튼을 내지 않는다(덮어쓰지 않게).
 *  - 카드 그림·승인·저장은 승인 탭 한 곳에서 한다(#/approve?id=카드번호).
 */

import { api } from './api.js';
import { applyBlogRhythm } from './blogTone.js?v=20261127c';
import { normalizeDesc, lintDesc } from './channelDesc.js?v=20261127c';
import { copyText } from './clipboard.js?v=20261126a';
import { friendlyError } from './uiState.js?v=20261126a';
import { aiSkipText } from './aiStatus.js?v=20261229a';

/** 복사 문구 — 화면마다 새로 쓰던 것을 한 곳(js/clipboard.js)으로 모았다. */
const COPY_LINE = { okText: '복사했어요 — 네이버·인스타에 붙여넣으면 됩니다', failText: '복사가 막혔어요 — 길게 눌러 직접 복사해 주세요' };


/** 채널별 복사 문안 — 줄바꿈 규칙을 적용한다(사실·문장은 그대로, 배치만). */
function copyTextFor(key, title, body) {
  const t = String(title || '').trim();
  const b = String(body || '').trim();
  if (!b) return t;
  if (key === 'blog') {
    const r = applyBlogRhythm(b);
    return t ? t + '\n\n' + r.text : r.text;
  }
  if (key === 'clip' || key === 'shorts' || key === 'reels' || key === 'ig_feed') {
    /* 이미 5블록으로 저장된 문안은 normalizeDesc 가 그대로 둔다(정보 줄만 정리). */
    const desc = b.indexOf('#') >= 0 || b.indexOf('\n\n') >= 0 ? normalizeDesc(b, key) : b;
    return t ? t + '\n\n' + desc : desc;
  }
  return t ? t + '\n\n' + b : b;
}

/* 채널 순서는 길게 쓰는 글 → 짧은 영상 순. 라벨은 화면 말(쉬운 한국어). */
const CHANNELS = [
  { key: 'blog', label: '블로그', st: 'blog_status' },
  { key: 'shorts', label: '쇼츠', st: 'shorts_status' },
  { key: 'reels', label: '릴스', st: 'reels_status' },
  { key: 'ig_feed', label: '피드', st: 'ig_feed_status' },
  { key: 'clip', label: '클립', st: 'clip_status' },
  { key: 'daangn', label: '당근', st: 'daangn_status' },
  { key: 'threads', label: '스레드', st: 'threads_status' }
];

/** 제작 화면에서 만들 수 있는 채널 → 그 화면 이름. 당근·스레드는 만드는 화면이 없다. */
const STUDIO_FORMAT = { blog: 'blog', ig_feed: 'feed', shorts: 'video', reels: 'video', clip: 'video' };

const DRAFTISH = ['DRAFT', 'DRAFTING', 'GENERATING', 'REVIEW', 'EDITING'];

const STAGE_LABEL = {
  DRAFT: '초안', DRAFTING: '작성 중', GENERATING: '작성 중', REVIEW: '검수 대기',
  EDITING: '수정 중', READY: '발행 준비', NEEDS_HUMAN: '직접 확인', PARTIAL_FAIL: '일부 실패'
};

/** AI 카드뉴스를 만들 수 있는 카드 단계 — gas/IgCardDraft.gs IG_CARD_ELIGIBLE_STATUS_ 와 같은 목록 */
export const FEED_AI_STATUS = ['DRAFT', 'DRAFTING', 'GENERATING', 'REVIEW', 'READY', 'EDITING', 'PUBLISHED'];
/** 이미 올린 피드 — 다시 만들면 '올림' 기록이 지워진다 */
const FEED_POSTED = ['UPLOADED', 'DONE', 'PUBLISHED', 'LINKED'];
/** 초안이 나와 있는 상태 — 승인 탭에서 그림으로 볼 수 있다 */
const FEED_DRAFTED = ['draft_ready', 'human_approved'];
const SLIDE_NAME = { cover: '표지', quote: '한 문장', cta: '마무리' };

/** 화면에 쓸 본문 후보 — 채널마다 부르는 이름이 다르다(body·script·caption·text) */
const BODY_KEYS = ['body', 'script', 'caption', 'text', 'description'];

function docOf(payload, key) {
  const d = payload && payload[key];
  return (d && typeof d === 'object') ? d : null;
}

function bodyOf(doc) {
  if (!doc) return '';
  for (const k of BODY_KEYS) {
    if (typeof doc[k] === 'string' && doc[k].trim()) return doc[k];
  }
  return '';
}

function chars(s) {
  return Array.from(String(s || '').replace(/\s+/g, ' ').trim()).length;
}

/** 카드뉴스 초안의 카드들. 사람이 적은 피드 글이면 빈 배열. */
function slidesOf(doc) {
  return doc && doc.kind === 'ig_card_draft' && Array.isArray(doc.slides) ? doc.slides : [];
}

/** 카드뉴스의 근거가 되는 블로그 글 — 카드의 작성본, 없으면 제작 화면의 초안(서버 igCardPayloadBody_ 와 같은 순서). */
function feedSourceText(payload) {
  const st = payload && payload.studio && payload.studio.formats && payload.studio.formats.blog;
  return bodyOf(docOf(payload, 'blog')) || bodyOf(docOf(st, 'draft'));
}

/** 근거 글에 빈칸이 남았으면 한 줄, 없으면 ''. 서버 표시(flags.fact_placeholder)는 '[대전 둔산동]' 같은 제목 말머리에도 붙어 있어 쓰지 않는다(2026-12-29). */
export function feedBlankNote(payload) {
  return /\[\s*(채우기)?\s*\]/.test(feedSourceText(payload)) ? '블로그 글에 빈칸이 남아 있어요. 가격·시간을 확인하고 쓰세요.' : '';
}

/**
 * 피드 칸에서 AI 버튼을 어떻게 낼지 정한다.
 * @returns {{can:boolean, why:string}} can=false 이고 why 가 있으면 버튼 대신 그 말을 보여 준다.
 */
export function feedAiState(payload, meta) {
  const p = payload || {};
  const m = meta || {};
  const feed = docOf(p, 'ig_feed');
  const now = String(m.ig_feed_status || '');
  const none = { can: false, why: '' };
  if (FEED_POSTED.indexOf(now) >= 0) return none;
  if (feed && !slidesOf(feed).length && (bodyOf(feed) || String(feed.title || '').trim())) return none;
  if (now === 'drafting') return { can: false, why: 'AI가 카드뉴스를 만들고 있어요. 1~2분 뒤에 창을 다시 열어 주세요.' };
  if (FEED_AI_STATUS.indexOf(String(m.status || '')) < 0) return none;
  if (!feedSourceText(p)) {
    return { can: false, why: '블로그 글을 먼저 넣으면 AI로 카드뉴스 초안을 만들 수 있어요.' };
  }
  return { can: true, why: '' };
}

/** 서버가 초안을 못 만든 이유 → 화면 말. 만들었으면 ''. */
export function feedDraftProblem(result, status) {
  const d = result || {};
  if (Array.isArray(d.drafted) && d.drafted.length) return '';
  const failed = Array.isArray(d.failed) && d.failed[0];
  if (failed) return aiSkipText(failed.code);
  if (d.kept_own) return '직접 쓴 피드 글이 있어서 그대로 뒀어요.';
  if (d.status === 'NO_QUEUED') {
    return status === 'PUBLISHED' || status === 'DRAFTING'
      ? '서버를 새로 올린 뒤부터 이 단계의 카드로도 만들 수 있어요.'
      : '지금은 이 카드로 만들 수 없어요. 창을 닫고 다시 열어 주세요.';
  }
  return aiSkipText(d.status);
}

/** 카드 글을 한 줄에 한 장씩 고칠 수 있게 — '제목 | 설명' */
export function slidesToText(slides) {
  return (slides || []).map((s) => String(s.headline || '') + (s.body ? ' | ' + s.body : '')).join('\n');
}

/** 고친 글 → 카드. 장수가 그대로면 카드 종류·구역 이름을 살리고, 달라지면 자리에 맞게 다시 정하게 비운다. */
export function textToSlides(text, before) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const old = before || [];
  const same = lines.length === old.length;
  return lines.map((line, i) => {
    /* 제목에 | 가 든 카드는 그 제목까지가 한 덩어리다. 첫 | 에서 자르면 안 고친 카드도 바뀐다(2026-12-29) */
    const head = old.map((s) => String(s.headline || '')).find((t) => t.indexOf('|') >= 0 && (line === t || line.indexOf(t + ' |') === 0));
    const cut = head ? head.length + 1 : line.indexOf('|');
    return {
      no: i + 1,
      type: same ? old[i].type || '' : '',
      kicker: same ? old[i].kicker || '' : '',
      headline: (cut < 0 ? line : line.slice(0, cut)).trim(),
      body: cut < 0 ? '' : line.slice(cut + 1).trim()
    };
  }).filter((s) => s.headline);
}

/** 본문이 있는 첫 채널의 글. 없으면 ''. (카드 요약은 제목과 겹치지 않게 본문만 쓴다) */
export function draftTextOf(payload) {
  for (const c of CHANNELS) {
    const body = bodyOf(docOf(payload, c.key));
    if (body.trim()) return body;
  }
  return '';
}

/** 제목만 있고 본문은 없는가 — 보드에서 '제목만 있음'과 '아무것도 없음'을 구분한다. */
export function draftTitleOnly(payload) {
  if (draftTextOf(payload).trim()) return false;
  return CHANNELS.some((c) => {
    const doc = docOf(payload, c.key);
    return !!(doc && String(doc.title || '').trim());
  });
}

/** 보드 카드에 넣을 미리보기 — 두 줄 정도로 자른다. */
export function draftPreview(payload, max = 90) {
  const text = draftTextOf(payload).replace(/\s+/g, ' ').trim();
  const reject = String((payload && payload.reject_reason) || '').trim();
  if (!text) return { text: '', empty: true, chars: 0, titleOnly: draftTitleOnly(payload), reject };
  const arr = Array.from(text);
  return {
    text: arr.length > max ? arr.slice(0, max).join('') + '…' : text,
    empty: false,
    chars: chars(text),
    titleOnly: false,
    reject
  };
}

/** ids 를 size 개씩 나눠 전부 처리한다. 하나가 실패해도 멈추지 않고, 묶음이 끝날 때마다 onBatch 를 부른다. */
export async function inBatches(ids, size, work, onBatch) {
  for (let i = 0; i < ids.length; i += size) {
    await Promise.allSettled(ids.slice(i, i + size).map((id) => work(id)));
    if (onBatch) onBatch();
  }
}

/** 카드에 보여 줄 짧은 값 — 객체가 글자로 바뀌어 저장된 깨진 값은 감춘다. */
export function metaLabel(v) {
  const s = String(v == null ? '' : v).trim();
  return s.indexOf('[object Object]') >= 0 ? '' : s;
}

/* ─────────────────────────── 본체 ─────────────────────────── */

export function draftSection(ctx) {
  const { h, detail, meta, toast, onChanged, allowed, onNavigate } = ctx;
  const payload = Object.assign({}, detail.payload || {});
  const contentId = detail.content_id || meta.content_id;
  const chans = CHANNELS.filter((c) => !allowed || allowed.indexOf(c.key) >= 0);
  const skipped = (c) => meta[c.st] === 'SKIPPED';

  /* 기본 채널: 부른 화면이 정한 채널 → 내용이 있는 첫 채널 → 열려 있는 첫 채널 */
  const withBody = chans.filter((c) => {
    const doc = docOf(payload, c.key);
    return doc && (bodyOf(doc) || String(doc.title || '').trim());
  });
  let cur = (chans.find((c) => c.key === ctx.channel) || withBody[0] || chans.find((c) => !skipped(c)) || chans[0] || CHANNELS[0]).key;

  const wrap = h('section', { class: 'draft' });
  const lastReject = String(payload.reject_reason || '').trim();
  const rejectLine = h('p', { class: 'rv-last', text: '고칠 점: ' + lastReject, hidden: !lastReject });
  wrap.appendChild(rejectLine);
  const chips = h('div', { class: 'draft-chips', role: 'tablist', 'aria-label': '채널별 작성본' });
  const view = h('div', { class: 'draft-body' });
  const acts = h('div', { class: 'draft-acts' });
  const editor = h('div', { class: 'draft-editor', hidden: true });
  wrap.appendChild(chips);
  wrap.appendChild(view);
  wrap.appendChild(acts);
  wrap.appendChild(editor);

  const save = async (patch, extra) => {
    const body = Object.assign({
      content_id: contentId,
      expected_version: detail.version,
      patch
    }, extra || {});
    const res = await api.updateContent(body);
    const d = res.data || {};
    if (d.version) detail.version = d.version;
    if (d.status && meta) meta.status = d.status;
    if (extra && extra.status && meta) meta.status = extra.status;
    toast('저장했어요', 'ok');
    if (onChanged) onChanged();
    return res;
  };

  const moveTo = async (status, patch) => {
    try {
      await save(patch || {}, { status });
      const doc = docOf(payload, cur);
      if (doc && patch && patch[cur]) payload[cur] = patch[cur];
      /* 2026-12-29: 없는 함수 paint() 를 불러, 옮기기에 성공해도 '옮기지 못했어요'가 떴다 */
      paintChips();
      paintView();
      paintActs();
      return true;
    } catch (err) {
      toast(err && err.code === 'ERR_VERSION_CONFLICT'
        ? '다른 곳에서 먼저 바뀌었어요 — 창을 닫고 다시 열어 주세요'
        : '옮기지 못했어요: ' + ((err && err.message) || (err && err.code) || err), 'err');
      return false;
    }
  };

  /* ── 채널 칩 ── */
  const paintChips = () => {
    chips.replaceChildren();
    chans.forEach((c) => {
      const doc = docOf(payload, c.key);
      const has = !!(doc && (bodyOf(doc) || String(doc.title || '').trim()));
      chips.appendChild(h('button', {
        class: 'draft-chip' + (c.key === cur ? ' on' : '') + (has ? ' has' : ''),
        type: 'button', role: 'tab', 'aria-selected': c.key === cur ? 'true' : 'false',
        title: has ? c.label + ' 작성본 있음' : c.label + ' 작성본 아직 없음',
        /* 2026-12-29: 아래 버튼줄도 같이 바꾼다 — 안 바꿔서 다른 채널을 골라도 [본문 복사]가 처음 채널 글을 복사했다 */
        onclick: () => { cur = c.key; paintChips(); paintView(); paintActs(); }
      }, h('span', { class: 'dc-dot', 'aria-hidden': 'true' }), h('span', { text: c.label })));
    });
  };

  /* ── 본문 보기 ── */
  const paintView = () => {
    view.replaceChildren();
    const c = chans.find((x) => x.key === cur) || CHANNELS[0];
    const doc = docOf(payload, c.key);
    const body = bodyOf(doc);
    const title = String((doc && doc.title) || '').trim();

    if (!doc || (!body && !title)) {
      view.appendChild(emptyState(c));
    } else {
      view.appendChild(h('div', { class: 'db-head' },
        h('span', { class: 'db-chan', text: c.label }),
        h('span', { text: body ? Array.from(body.trim()).length.toLocaleString() + '자' : '본문 비어 있음' }),
        doc.updated_at || doc.generated_at ? h('span', { text: '저장 ' + rel(doc.updated_at || doc.generated_at) }) : null));
      if (title) view.appendChild(h('div', { class: 'db-title', text: title }));
      const slides = c.key === 'ig_feed' ? slidesOf(doc) : [];
      if (slides.length) {
        view.appendChild(h('ol', { class: 'db-slides' }, slides.map((s, i) => h('li', null,
          h('span', { class: 'dbs-no', text: (i + 1) + '장' + (SLIDE_NAME[s.type] ? ' ' + SLIDE_NAME[s.type] : '') }),
          h('b', { text: s.headline }), s.body ? h('span', { text: s.body }) : null))));
        view.appendChild(h('div', { class: 'dbs-cap', text: '캡션' }));
      }
      if (body) {
        view.appendChild(h('div', { class: 'db-text' },
          body.split(/\n{2,}/).map((para) => h('p', { text: para }))));
      } else {
        view.appendChild(h('p', { class: 'db-note', text: '제목만 있고 본문은 비어 있어요. [고치기]로 붙여넣어 주세요.' }));
      }
      if (Array.isArray(doc.hashtags) && doc.hashtags.length) {
        view.appendChild(h('div', { class: 'db-tags', text: doc.hashtags.join(' ') }));
      }
      if (doc.note) view.appendChild(h('p', { class: 'db-note', text: '메모: ' + doc.note }));
      const blank = slides.length ? feedBlankNote(payload) : '';
      if (blank) view.appendChild(h('p', { class: 'db-note', text: blank }));
      if (c.key === 'ig_feed') view.appendChild(feedLine());
    }
  };

  /* ── 피드 카드뉴스 AI 초안 ── */
  let feedBusy = false;
  let feedNote = '';

  /** 만드는 중·막힌 이유 한 줄 */
  function feedLine() {
    return h('p', {
      class: 'db-note', 'aria-live': 'polite', hidden: !feedBusy && !feedNote,
      text: feedBusy ? '블로그 글을 읽고 카드로 나누고 있어요. 1분쯤 걸려요.' : feedNote
    });
  }

  const repaintFeed = () => { if (cur === 'ig_feed') { paintChips(); paintView(); } paintActs(); };

  /** @param {boolean} redo 이미 있는 초안을 버리고 다시 만든다 — 고칠 점을 먼저 묻는다 */
  async function makeFeedDraft(redo) {
    if (feedBusy) return;
    const now = String(meta.ig_feed_status || '');
    let reason = '';
    if (redo && FEED_DRAFTED.indexOf(now) >= 0) {
      const asked = window.prompt('지금 초안은 새 초안으로 바뀝니다. 어떤 점을 고칠까요? (한 줄)');
      if (asked == null) return;
      reason = String(asked).trim() || '다시 쓰기';
    }
    feedBusy = true;
    feedNote = '';
    repaintFeed();
    try {
      if (reason) {
        await api.igCardReject(contentId, reason);
      } else if (now !== 'queued') {
        const res = await api.updateContent({ content_id: contentId, expected_version: detail.version, ig_feed_status: 'queued' });
        if (res.data && res.data.version) detail.version = res.data.version;
      }
      meta.ig_feed_status = 'queued';
      const run = await api.igCardDraftRun({ content_id: contentId, limit: 1 });
      feedNote = feedDraftProblem(run.data, meta.status);
      if (!feedNote) {
        const fresh = (await api.getContentDetail(contentId)).data || {};
        payload.ig_feed = (fresh.payload || {}).ig_feed;
        if (fresh.version) detail.version = fresh.version;
        Object.assign(meta, fresh.meta || {});
        toast('카드 ' + slidesOf(payload.ig_feed).length + '장 초안이 나왔어요', 'ok');
      }
      if (onChanged) onChanged();
    } catch (err) {
      feedNote = friendlyError(err);
    }
    if (feedNote && reason) await keepOldDraft();
    feedBusy = false;
    repaintFeed();
  }

  /** 다시 만들기가 실패하면 앞 초안을 승인 대기로 되돌린다 — 초안은 보이는데 승인할 길이 없었다(2026-12-29). */
  async function keepOldDraft() {
    try {
      const fresh = (await api.getContentDetail(contentId)).data || {};
      if (((fresh.meta || {}).ig_feed_status) !== 'queued') return;   // 응답만 늦고 서버는 아직 만드는 중일 수 있다
      const res = await api.updateContent({ content_id: contentId, expected_version: fresh.version, ig_feed_status: 'draft_ready' });
      detail.version = (res.data && res.data.version) || fresh.version;
      meta.ig_feed_status = 'draft_ready';
      feedNote += ' 앞 초안은 그대로 승인할 수 있어요.';
      if (onChanged) onChanged();
    } catch (err) { /* 되돌리지 못하면 실패한 이유만 보여 준다. [다시 만들기]는 그대로 눌린다 */ }
  }

  /** 본문이 없을 때 — 왜 없는지(임시저장 메모)까지 보여 주고 넣는 길을 준다 */
  function emptyState(c) {
    const cap = (payload.capture && typeof payload.capture === 'object') ? payload.capture : {};
    const note = String(cap.draft_note || '').trim();
    const src = String(cap.draft_source || '').trim();
    const box = h('div', { class: 'db-empty' },
      h('div', { class: 'dbe-icon', 'aria-hidden': 'true', text: '📝' }),
      h('div', { class: 'dbe-title', text: c.label + ' 작성본이 아직 없어요' }),
      h('p', { class: 'dbe-hint', text: '허브에는 이 카드의 제목·메모만 들어 있습니다. 본문·대본을 붙여넣으면 여기 저장되고, 보드 카드에도 첫 줄이 보입니다.' }));
    if (src || note) {
      box.appendChild(h('p', { class: 'dbe-meta', text: [src, note].filter(Boolean).join(' · ') }));
    }
    const ai = c.key === 'ig_feed' ? feedAiState(payload, meta) : { can: false, why: '' };
    const paste = h('button', {
      class: 'btn sm' + (ai.can ? '' : ' primary'), type: 'button', text: '＋ ' + c.label + ' 본문 붙여넣기',
      onclick: () => openEditor(c.key)
    });
    const studio = STUDIO_FORMAT[c.key];
    const make = studio && onNavigate ? h('button', {
      class: 'btn sm', type: 'button', text: '제작에서 만들기', title: '사진·이야기를 넣고 초안을 만드는 화면으로 갑니다',
      onclick: () => onNavigate('#/create/' + studio + '?card=' + encodeURIComponent(contentId))
    }) : null;
    if (ai.can) {
      box.appendChild(h('p', { class: 'dbe-hint', text: 'AI는 블로그 글에 적힌 내용으로만 카드 글과 캡션을 만들어요. 인스타에는 직접 올립니다.' }));
      box.appendChild(feedLine());
      box.appendChild(h('div', { class: 'da-row' },
        h('button', { class: 'btn sm primary', type: 'button', disabled: feedBusy, text: feedBusy ? '만드는 중…' : 'AI로 카드 만들기', onclick: () => makeFeedDraft(false) }),
        make, paste));
      return box;
    }
    if (ai.why) box.appendChild(h('p', { class: 'dbe-hint', text: ai.why }));
    box.appendChild(h('div', { class: 'da-row' }, make, paste));
    return box;
  }

  /* ── 편집기 ── */
  function openEditor(key) {
    const c = chans.find((x) => x.key === key) || CHANNELS[0];
    const doc = docOf(payload, c.key) || {};
    editor.replaceChildren();
    const titleIn = h('input', { type: 'text', value: doc.title || (key === 'blog' ? (meta.blog_title || '') : ''), placeholder: '제목 (없어도 됩니다)', autocomplete: 'off' });
    const bodyIn = h('textarea', { rows: '14', placeholder: c.label + ' 본문 또는 대본·캡션을 붙여넣으세요' });
    bodyIn.value = bodyOf(doc);
    const slides = key === 'ig_feed' ? slidesOf(doc) : [];
    const slideIn = h('textarea', { rows: '8' });
    slideIn.value = slidesToText(slides);
    const tagIn = h('input', { type: 'text', value: (doc.hashtags || []).join(' '), placeholder: '해시태그 (선택)', autocomplete: 'off' });
    const urlIn = h('input', { type: 'url', value: doc.draft_url || '', placeholder: '임시저장 주소 (선택)', autocomplete: 'off' });
    const err = h('p', { class: 'hint', text: '' });
    const btn = h('button', { class: 'btn sm primary', type: 'button', text: '저장' });

    btn.addEventListener('click', async () => {
      const text = String(bodyIn.value || '').trim();
      const tags = String(tagIn.value || '').split(/[,\s]+/).map((t) => t.trim()).filter(Boolean)
        .map((t) => (t[0] === '#' ? t : '#' + t));
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = '저장 중…';
      err.textContent = '';
      let next = {
        title: String(titleIn.value || '').trim(),
        body: String(bodyIn.value || ''),
        hashtags: tags,
        updated_at: new Date().toISOString()
      };
      if (String(urlIn.value || '').trim()) next.draft_url = String(urlIn.value).trim();
      let extra = null;
      if (slides.length) {
        /* 카드뉴스 초안은 카드 글이 같이 있다 — 캡션만 고쳐도 카드가 사라지지 않게 합쳐서 저장한다 */
        const cards = textToSlides(slideIn.value, slides);
        if (cards.length < 3 || cards.length > 8) {
          err.textContent = (cards.length < 3 ? '카드는 3장부터' : '카드는 8장까지') + ' 저장할 수 있어요. 지금 ' + cards.length + '장이에요.';
          btn.disabled = false;
          btn.textContent = label;
          return;
        }
        next = Object.assign({}, doc, next, { slides: cards, carousel_count: cards.length, caption: next.body });
        extra = { ig_carousel_count: cards.length };
        // 돌려보낸 초안을 손으로 고쳤으면 다시 승인을 기다리게 한다
        if (String(meta.ig_feed_status || '') === 'queued') extra.ig_feed_status = 'draft_ready';
      } else if (key === 'ig_feed' && String(meta.ig_feed_status || '') === 'queued' && (text || next.title)) {
        extra = { ig_feed_status: '' };   // 직접 썼으면 AI 대기에서 뺀다. 남겨 두면 밤 실행이 AI 초안으로 덮어쓴다(2026-12-29)
      }
      try {
        await save({ [key]: next }, extra);
        payload[key] = next;
        Object.assign(meta, extra);
        if (key === 'blog' && next.title && !String(meta.blog_title || '').trim()) {
          /* 시트 제목이 비어 있던 카드는 제목도 같이 채운다(보드에서 '(제목 없음)'으로 안 보이게) */
          try {
            await api.updateContent({ content_id: contentId, expected_version: detail.version, blog_title: next.title });
            meta.blog_title = next.title;
          } catch (e) { /* 제목은 보조 — 실패해도 본문 저장은 살아 있다 */ }
        }
        editor.hidden = true;
        paintChips();
        paintView();
        paintActs();
        toast('작성본을 저장했어요', 'ok');
      } catch (e2) {
        err.textContent = (e2 && e2.code === 'ERR_VERSION_CONFLICT')
          ? '다른 곳에서 먼저 바뀌었어요 — 창을 닫고 다시 열어 주세요'
          : '저장하지 못했어요: ' + ((e2 && e2.message) || (e2 && e2.code) || e2);
        btn.disabled = false;
        btn.textContent = label;
      }
    });

    editor.appendChild(h('div', { class: 'de-head' },
      h('strong', { text: c.label + ' 작성본 넣기·고치기' }),
      h('button', { class: 'ghost-btn', type: 'button', text: '닫기', onclick: () => { editor.hidden = true; } })));
    editor.appendChild(h('label', { class: 'field' }, h('span', { class: 'field-label', text: '제목' }), titleIn));
    if (slides.length) {
      editor.appendChild(h('label', { class: 'field' }, h('span', { class: 'field-label', text: '카드 글 — 한 줄이 한 장, 제목 | 설명' }), slideIn));
    }
    editor.appendChild(h('label', { class: 'field' }, h('span', { class: 'field-label', text: slides.length ? '캡션' : '본문·대본' }), bodyIn));
    editor.appendChild(h('label', { class: 'field' }, h('span', { class: 'field-label', text: '해시태그' }), tagIn));
    editor.appendChild(h('label', { class: 'field' }, h('span', { class: 'field-label', text: '임시저장 주소' }), urlIn));
    editor.appendChild(err);
    editor.appendChild(h('div', { class: 'row' }, btn));
    editor.hidden = false;
    bodyIn.focus();
  }

  /* ── 아래 버튼줄: 복사·임시저장·고치기 + 단계 옮기기 ── */
  const paintActs = () => {
    acts.replaceChildren();
    const c = chans.find((x) => x.key === cur) || CHANNELS[0];
    const doc = docOf(payload, c.key);
    const body = bodyOf(doc);
    const title = String((doc && doc.title) || '').trim();
    const status = String(meta.status || '');

    const row = h('div', { class: 'da-row' });
    if (body || title) {
      /* 복사할 때 줄바꿈을 레이 님 기준으로 접는다(2026-11-22).
         블로그 = 2~5줄 덩어리 · 빈 줄은 덩어리 사이에만 / 클립·쇼츠·릴스 = 제목·요약·정보·행동·해시태그 5블록 */
      row.appendChild(h('button', {
        class: 'btn sm primary', type: 'button', text: '본문 복사',
        onclick: () => copyText(copyTextFor(c.key, title, body), toast, COPY_LINE)
      }));
      const descIssues = (c.key !== 'blog' && c.key !== 'daangn') ? lintDesc(copyTextFor(c.key, title, body), c.key) : [];
      if (descIssues.length) {
        row.appendChild(h('span', {
          class: 'hint',
          title: descIssues.map((i) => i.text).join('\n'),
          text: '줄바꿈 점검 ' + descIssues.length + '건'
        }));
      }
      if (doc && doc.draft_url) {
        row.appendChild(h('a', { class: 'btn sm', href: doc.draft_url, target: '_blank', rel: 'noopener noreferrer', text: '임시저장 열기' }));
      }
      row.appendChild(h('button', { class: 'btn sm', type: 'button', text: '고치기', onclick: () => openEditor(cur) }));
    }
    if (c.key === 'ig_feed' && slidesOf(doc).length) {
      const now = String(meta.ig_feed_status || '');
      if (onNavigate && FEED_DRAFTED.indexOf(now) >= 0) {
        row.appendChild(h('button', {
          class: 'btn sm', type: 'button', text: now === 'draft_ready' ? '카드 보고 승인' : '카드 보기',
          onclick: () => onNavigate('#/approve?id=' + contentId)
        }));
      }
      if (feedAiState(payload, meta).can) {
        row.appendChild(h('button', {
          class: 'btn sm ghost', type: 'button', disabled: feedBusy, text: feedBusy ? '만드는 중…' : '다시 만들기',
          onclick: () => makeFeedDraft(true)
        }));
      }
    }
    /* 본문이 없을 때는 빈 상태 상자가 이미 [붙여넣기] 버튼을 준다 — 아래 줄에 또 두지 않는다 */
    if (row.childNodes.length) acts.appendChild(row);

    const flow = h('div', { class: 'da-row flow' });
    if (status === 'DRAFT' || status === 'DRAFTING' || status === 'GENERATING' || status === 'EDITING') {
      if (body || title) {
        flow.appendChild(h('button', {
          class: 'btn sm', type: 'button', text: '검수 대기로 보내기',
          onclick: () => moveTo('REVIEW')
        }));
      }
      if (status === 'DRAFT' && (body || title)) {
        flow.appendChild(h('button', {
          class: 'btn sm ghost', type: 'button', text: '작성 중으로 표시',
          onclick: () => moveTo('DRAFTING')
        }));
      }
    } else if (status === 'REVIEW') {
      flow.appendChild(h('button', {
        class: 'btn sm ghost', type: 'button', text: '고칠 점 적기',
        onclick: () => {
          const memo = window.prompt('고칠 점을 한 줄로 적어 주세요 (카드 메모에 남습니다)');
          if (memo == null) return;
          const t = String(memo).trim();
          if (!t) return;
          /* 블로그가 없는 카드(메리)는 예전에 적은 말이 사라졌다 — 승인 탭의 '다시 쓰기'와 같은 칸에 남긴다(2026-12-29) */
          moveTo('EDITING', { reject_reason: t, rejected_at: new Date().toISOString() }).then((ok) => {
            if (!ok) return;
            payload.reject_reason = t;
            rejectLine.textContent = '고칠 점: ' + t;
            rejectLine.hidden = false;
          });
        }
      }));
    } else if (status === 'NEEDS_HUMAN' || status === 'PARTIAL_FAIL') {
      flow.appendChild(h('button', {
        class: 'btn sm', type: 'button', text: '막힘 풀기',
        onclick: () => moveTo('REVIEW')
      }));
    }
    if (flow.childNodes.length) {
      flow.appendChild(h('span', { class: 'hint', text: '지금: ' + (STAGE_LABEL[status] || status || '-') }));
      acts.appendChild(flow);
    }
  };

  paintChips();
  paintView();
  paintActs();
  return wrap;
}

function rel(iso) {
  const t = new Date(String(iso).replace(' ', 'T')).getTime();
  if (!t || Number.isNaN(t)) return String(iso).slice(0, 10);
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return min + '분 전';
  if (min < 1440) return Math.floor(min / 60) + '시간 전';
  if (min < 2880) return '어제';
  return String(iso).slice(0, 10);
}
