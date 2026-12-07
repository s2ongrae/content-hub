/**
 * js/seasonView.js — 빠른 카드(#/capture) 위의 「다가오는 날」 카드 (2026-12-07)
 *
 * 왜 만드나
 *   · 소재는 늘 '이번 주말에 뭐 하지'에서 막힌다. 공휴일·24절기·기념일은 미리 알 수 있고,
 *     이름만 보고도 소재가 떠오르는 날이 많다(동지=팥죽, 성탄절=카페·야경).
 *   · 서버(gas/Season.gs)가 앞 30일을 모아 주고, 이 파일은 그것을 카드로 그린다.
 *
 * 지키는 것
 *   · 새로 만드는 일은 하지 않는다 — [이 소재로 새 콘텐츠]는 빠른 카드의 '노릴 검색어' 칸만 채운다.
 *     가게 이름·본문은 사람이 적는다(자동 생성 금지).
 *   · 자료가 없으면 가짜 날짜를 만들지 않는다. 열쇠가 없으면 그 사실만 한 줄로 알린다.
 *   · 렌더링은 textContent/createElement 만(ctx.h). 화면 용어는 docs/UI_TERMS_v1.md 를 따른다.
 *   · 하단 탭을 늘리지 않는다 — 기존 취재(빠른 카드) 화면 안에 카드 하나로 붙는다.
 */

import { api } from './api.js';

const SEED_PATH = 'seeds/season_topics_v1.json';
const CACHE_MS = 30 * 60 * 1000;   // 화면을 오가도 30분은 다시 안 부른다(서버도 6시간 캐시)
const MAX_ROWS = 3;                // 360px 에서 카드가 길어지지 않게
const MAX_IDEAS = 2;

let seedMemo = null;
let dataMemo = null;

/* ────────────────────────── 순수 계산(노드에서 시험) ────────────────────────── */

/** D-5 · 내일 · 오늘 */
export function ddayText(dday) {
  const n = Number(dday);
  if (!Number.isFinite(n)) return '';
  if (n === 0) return '오늘';
  if (n === 1) return '내일';
  return n > 0 ? 'D-' + n : 'D+' + Math.abs(n);
}

/** '2026-12-25' · '20261225' → '12/25' (서버는 API 원본 8자리를 그대로 준다) */
export function shortDate(day) {
  const s = String(day || '').replace(/[^0-9]/g, '');
  if (s.length !== 8) return String(day || '');
  return s.slice(4, 6) + '/' + s.slice(6, 8);
}

/** 하루의 이름들 중에 소재 규칙(match)에 걸리는 첫 규칙을 찾는다. brand 를 주면 그 트랙 전용 규칙까지 거른다. */
export function matchTopic(day, topics, brand) {
  const names = (day && Array.isArray(day.names) && day.names.length)
    ? day.names
    : [String((day && day.name) || '')];
  const list = Array.isArray(topics) ? topics : [];
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    const brands = Array.isArray(t && t.brands) ? t.brands : null;
    if (brand && brands && brands.indexOf(brand) < 0) continue;
    const pats = Array.isArray(t && t.match) ? t.match : [];
    for (let j = 0; j < names.length; j++) {
      const nm = String(names[j] || '');
      if (!nm) continue;
      for (let k = 0; k < pats.length; k++) {
        const pat = String(pats[k] || '');
        if (pat && nm.indexOf(pat) >= 0) return t;
      }
    }
  }
  return null;
}

/**
 * 앞에서부터 소재가 붙는 날을 고른다(최대 limit 개).
 * 같은 소재가 여러 날에 걸리면 가까운 날 하나만 쓴다.
 * @return {Array<{day:Object, topic:Object}>}
 */
export function pickIdeas(days, topics, brand, limit) {
  const max = Math.max(0, Number(limit) || MAX_IDEAS);
  const out = [];
  const used = {};
  (Array.isArray(days) ? days : []).forEach((day) => {
    if (out.length >= max) return;
    const topic = matchTopic(day, topics, brand);
    if (!topic || !topic.id) return;
    if (used[topic.id]) return;
    used[topic.id] = true;
    out.push({ day: day, topic: topic });
  });
  return out;
}

/** 카드에 보일 날 — 가까운 날부터 (공휴일을 먼저 올리지는 않는다. 디데이가 먼저다) */
export function pickDays(days, limit) {
  const max = Math.max(0, Number(limit) || MAX_ROWS);
  return (Array.isArray(days) ? days : [])
    .filter((d) => d && d.date && d.name)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(0, max);
}

/** '오늘 일몰 17:20 · 박명 끝 17:50' — 없으면 빈 값 */
export function sunLine(sun) {
  const d = sun && Array.isArray(sun.days) ? sun.days[0] : null;
  if (!d || !d.sunset) return '';
  const where = sun.location || '대전';
  return where + ' 오늘 일몰 ' + d.sunset + (d.civil_dusk ? ' · 박명 끝 ' + d.civil_dusk : '');
}

/* ────────────────────────── 자료 읽기 ────────────────────────── */

async function loadSeed() {
  if (seedMemo) return seedMemo;
  try {
    const res = await fetch(SEED_PATH, { cache: 'no-cache' });
    if (!res.ok) { seedMemo = []; return seedMemo; }
    const json = await res.json();
    seedMemo = Array.isArray(json && json.topics) ? json.topics : [];
  } catch (e) {
    seedMemo = [];
  }
  return seedMemo;
}

function modeOf(err) {
  const code = err && err.code;
  if (code === 'ERR_NO_CONFIG') return 'unconfigured';
  if (code === 'ERR_NO_DATA_GO_KEY') return 'nokey';
  if (code === 'ERR_SEASON_BUDGET') return 'budget';
  if (code === 'ERR_OFFLINE' || code === 'ERR_NETWORK') return 'offline';
  return 'error';
}

async function loadSeason(force) {
  const now = Date.now();
  if (!force && dataMemo && now - dataMemo.at < CACHE_MS) return dataMemo;

  let days = null;
  let mode = 'ok';
  let detail = '';
  try {
    const res = await api.seasonDays();
    days = (res && res.data) || null;
  } catch (err) {
    mode = modeOf(err);
    detail = String((err && err.message) || '');
  }

  let sun = null;
  if (days) {
    try {
      const res2 = await api.seasonSun();
      sun = (res2 && res2.data) || null;
    } catch (e) { sun = null; }   // 일몰은 덤 — 없어도 카드는 뜬다
  }

  dataMemo = { at: now, status: mode === 'ok' ? 'ok' : 'error', data: days, sun: sun, mode: mode, detail: detail };
  return dataMemo;
}

/* ────────────────────────── 카드 ────────────────────────── */

/**
 * @param {HTMLElement} host 카드를 붙일 자리
 * @param {Object} ctx      app.js 의 ctx(h·state·toast …)
 * @param {Object} opts     { onUse(topic, day), brand }
 */
export function mountSeasonCard(host, ctx, opts) {
  const o = opts || {};
  const brand = o.brand || (ctx.state && ctx.state.brand) || '';
  const panel = ctx.h('section', { class: 'panel season-card', 'aria-live': 'polite' });
  host.appendChild(panel);

  paint(panel, ctx, brand, o, { status: 'loading' });
  Promise.all([loadSeed(), loadSeason(false)]).then(([, state]) => {
    if (!panel.isConnected) return;
    paint(panel, ctx, brand, o, state);
  }).catch(() => {
    if (!panel.isConnected) return;
    paint(panel, ctx, brand, o, { status: 'error', mode: 'error', detail: '' });
  });
  return panel;
}

function paint(panel, ctx, brand, opts, state) {
  const h = ctx.h;
  while (panel.firstChild) panel.removeChild(panel.firstChild);

  const head = h('h3', null, '다가오는 날',
    state.status === 'ok' ? h('span', { class: 'tag', text: '앞 30일' }) : null);
  panel.appendChild(head);

  if (state.status === 'loading') {
    panel.appendChild(h('p', { class: 'hint', text: '공휴일·절기를 불러오는 중…' }));
    return;
  }

  if (state.status !== 'ok' || !state.data) {
    panel.appendChild(h('p', { class: 'hint', text: guideText(state) }));
    if (state.status === 'error' || state.mode === 'offline') {
      panel.appendChild(h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', {
          class: 'btn xs', type: 'button', text: '다시 시도',
          onclick: () => {
            paint(panel, ctx, brand, opts, { status: 'loading' });
            loadSeason(true).then((s) => { if (panel.isConnected) paint(panel, ctx, brand, opts, s); });
          }
        })));
    }
    return;
  }

  const days = pickDays(state.data.days, MAX_ROWS);
  if (!days.length) {
    panel.appendChild(h('p', { class: 'hint', text: '앞 30일 안에 이름 붙은 날이 없습니다.' }));
  } else {
    const list = h('ul', { class: 'season-list' });
    days.forEach((d) => {
      list.appendChild(h('li', { class: 'season-row' },
        h('span', { class: 'season-date', text: shortDate(d.date) + '(' + d.weekday + ')' }),
        h('span', { class: 'season-name', text: d.name }),
        d.is_holiday ? h('span', { class: 'season-tag', text: '휴일' }) : null,
        h('span', { class: 'season-dday', text: ddayText(d.dday) })));
    });
    panel.appendChild(list);

    const total = Number(state.data.count) || days.length;
    if (total > days.length) {
      panel.appendChild(h('p', { class: 'hint', text: '이 밖에 ' + (total - days.length) + '일이 더 있습니다.' }));
    }
  }

  /* 소재 제안 — 이름이 규칙에 걸리는 날만, 최대 2개 */
  const topics = seedMemo || [];
  const ideas = pickIdeas(state.data.days, topics, brand, MAX_IDEAS);
  ideas.forEach((it) => {
    const t = it.topic;
    panel.appendChild(h('div', { class: 'season-idea' },
      h('p', { class: 'season-idea-line' },
        h('b', { text: (t.label || it.day.name) + ' · ' }),
        h('span', { text: String(t.idea || '').trim() })),
      h('button', {
        class: 'btn xs', type: 'button', text: '이 소재로 새 콘텐츠',
        title: '노릴 검색어 칸에 이 소재의 검색어만 넣습니다 — 나머지는 직접 적습니다',
        onclick: () => {
          if (typeof opts.onUse === 'function') opts.onUse(t, it.day);
        }
      })));
  });

  if (topics.length === 0) {
    panel.appendChild(h('p', { class: 'hint', text: '소재 규칙 파일을 읽지 못해 제안은 생략했습니다.' }));
  }

  const sun = sunLine(state.sun);
  if (sun) {
    panel.appendChild(h('p', { class: 'season-sun', text: sun }));
  }

  panel.appendChild(h('p', { class: 'hint',
    text: '공휴일·24절기·기념일은 한국천문연구원 자료입니다. 대체공휴일은 관보에 오른 뒤에 반영됩니다.' }));
}

function guideText(state) {
  const mode = state.mode || (state.status === 'error' ? 'error' : '');
  if (mode === 'unconfigured') return '서버를 연결하면(⚙︎) 앞 30일 공휴일·절기가 여기에 채워집니다.';
  if (mode === 'nokey') return '아직 공휴일·절기 열쇠가 없습니다. Apps Script 스크립트 속성에 DATA_GO_KR_SERVICE_KEY 를 넣으면 채워집니다.';
  if (mode === 'budget') return '오늘 조회 한도를 다 써서 잠시 쉬는 중입니다. 내일 다시 채워집니다.';
  if (mode === 'offline') return '오프라인이에요. 인터넷이 붙으면 다시 불러옵니다.';
  return '다가오는 날을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
}
