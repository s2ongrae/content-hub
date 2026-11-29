/**
 * js/safezone.js — 플랫폼 세이프존 (2026-11-29) — 허브 쪽 사본
 *
 * 노트북 hub-agent/notebook-agent/lib/safezone.js 와 **같은 값·같은 규칙**의 사본이다
 * (docs/SHORTS_SUBTITLE_SAFEZONE_v1.md · hub-agent docs/KARAOKE_SAFEZONE_VOICE_v1.md §3).
 *  · 노트북이 이 표대로 자막·뱃지·훅·제목·아웃트로를 1080×1920 안전 상자에 앉혀 굽는다.
 *  · 허브는 같은 표로 ① 칩의 뜻을 정하고 ② 미리보기 캔버스 좌표를 그린다 → **미리보기 = 결과**.
 *
 * 표(1080×1920, 위에서부터 픽셀):
 *   프로필 | 안전 상자 x0–x1 / y0–y1 | 자막 cpl | 자막 폰트 | marginV(밑단) | 자막 중심 x
 *   all    |  65–888 / 288–1248     |   12     |    68     | 696 (y=1224) | 476
 *   reels  |  65–1015 / 269–1248    |   13     |    68     | 696          | 540
 *   shorts |  48–888 / 288–1248     |   12     |    68     | 696          | 468
 *   tiktok | 120–780 / 240–1260     |   10     |    62     | 684 (y=1236) | 450
 *   (틱톡만 10자·62px: y840 아래 오른쪽 300px 버튼 열 때문에 쓸 수 있는 폭이 660px 뿐이다.)
 *
 * 왜 가장 엄격한 교집합(all)이 기본인가: 채널이 4개라 한 파일을 여러 곳에 올린다 —
 *   한 곳이라도 UI 에 걸리면 그 채널에서는 결과물이 손실된다(레이 님이 고른 기본값: 세이프존 all).
 *
 * 이 파일은 순수 계산만 둔다(DOM·파일·네트워크 없음) — 시험(test/run.js [15c])이 그대로 부른다.
 * 값이 바뀌면 노트북 lib/safezone.js · js/designModel.js captionLayout 도 같이 바꿔야 한다.
 */

export const W = 1080;
export const H = 1920;
export const CAPTION_PAD_BOTTOM = 24;   // 안전 상자 아래 끝에서 자막 밑단을 24px 띄운다(외곽선·그림자 자리)

export const PROFILES = {
  // badgeY: 뱃지 박스 윗변 y · hookMinSize: 좁은 상자에서 훅 글자를 줄일 수 있는 하한
  all:    { id: 'all',    label: '전부(3사 교집합)', x0: 65,  x1: 888,  y0: 288, y1: 1248, cpl: 12, size: 68, posX: 476, badgeY: 308, hookMinSize: 60 },
  reels:  { id: 'reels',  label: '릴스',             x0: 65,  x1: 1015, y0: 269, y1: 1248, cpl: 13, size: 68, posX: 540, badgeY: 292, hookMinSize: 60 },
  shorts: { id: 'shorts', label: '쇼츠',             x0: 48,  x1: 888,  y0: 288, y1: 1248, cpl: 12, size: 68, posX: 468, badgeY: 308, hookMinSize: 60 },
  tiktok: { id: 'tiktok', label: '틱톡',             x0: 120, x1: 780,  y0: 240, y1: 1260, cpl: 10, size: 62, posX: 450, badgeY: 244, hookMinSize: 48 }
};
export const PROFILE_IDS = ['all', 'reels', 'shorts', 'tiktok'];
export const MODES = PROFILE_IDS.concat(['off']);   // payload platform 값 — 'off' 는 예전 좌표(되돌리기)

/**
 * 화면의 [올릴 곳] 칩 — 값(id)과 오더에 실리는 platform 이 다를 수 있다.
 *  · 클립(네이버)은 공식 세이프존 수치가 없어 **가장 엄격한 교집합(all)** 으로 굽고, 화면에 '확인 필요'를 붙인다.
 *  · 'off' 는 칩으로 노출하지 않는다(예전 좌표가 필요할 때만 오더에 직접 싣는 되돌리기 값).
 */
export const PLATFORM_CHOICES = [
  { id: 'all', label: '전부', platform: 'all', note: '릴스·쇼츠·틱톡 3사 교집합 — 어디에 올려도 안 잘린다' },
  { id: 'reels', label: '릴스', platform: 'reels', note: '릴스는 오른쪽 버튼 열이 좁아 자막은 13자까지' },
  { id: 'shorts', label: '쇼츠', platform: 'shorts', note: '쇼츠는 아래 설명·계정명 자리를 비운다' },
  { id: 'tiktok', label: '틱톡', platform: 'tiktok', note: '틱톡은 오른쪽 버튼 열이 넓어 10자·62px' },
  { id: 'clip', label: '클립', platform: 'all', note: '네이버 클립은 공식 세이프존 수치가 없어 전부(3사 교집합)로 굽는다 — 확인 필요' }
];

/** 칩 id → 오더에 실을 platform. 모르는 칩은 기본(전부)과 같다. */
export function choicePlatform(choiceId) {
  const k = String(choiceId == null ? '' : choiceId).trim().toLowerCase();
  const hit = PLATFORM_CHOICES.filter((c) => c.id === k)[0];
  if (hit) return hit.platform;
  return MODES.indexOf(k) >= 0 ? k : 'all';
}

/** payload 의 platform 값 → 프로필 하나(정규화). 'off'·모르는 값 → null */
export function profile(id) {
  const k = String(id == null ? '' : id).trim().toLowerCase();
  if (!k || k === 'off' || k === 'none') return null;
  return PROFILES[k] || PROFILES.all;   // 모르는 값은 기본(가장 엄격한 교집합)
}

/** modeOf — 오더 값 그대로(보고용). 모르는 값은 'all', 빈 값은 기본 'all'. */
export function modeOf(id) {
  const k = String(id == null ? '' : id).trim().toLowerCase();
  if (!k) return 'all';
  if (MODES.indexOf(k) >= 0) return k;
  return 'all';
}

/** captions.buildAss 옵션으로 그대로 넘기는 값 — marginV 는 '아래 여백'(1920 - 밑단 + 24). */
export function caption(prof) {
  const p = prof || PROFILES.all;
  const marginV = H - p.y1 + CAPTION_PAD_BOTTOM;
  return { profile: p.id, cpl: p.cpl, size: p.size, posX: p.posX, marginV: marginV, bottomY: H - marginV, top: p.y0, x0: p.x0, x1: p.x1 };
}

/** 상자 하나를 안전 영역 안으로 옮긴다(폭이 넘치면 줄인다). 반환 {x0,x1,y0,y1,moved,w,h} */
export function clampBox(box, prof) {
  const p = prof || PROFILES.all;
  const b = box || {};
  let x0 = Number(b.x0);
  let x1 = Number(b.x1);
  let y0 = Number(b.y0);
  let y1 = Number(b.y1);
  if (![x0, x1, y0, y1].every(Number.isFinite)) return null;
  if (x1 < x0) { const t = x0; x0 = x1; x1 = t; }
  if (y1 < y0) { const t = y0; y0 = y1; y1 = t; }
  const maxW = p.x1 - p.x0;
  const maxH = p.y1 - p.y0;
  if (x1 - x0 > maxW) x1 = x0 + maxW;
  if (y1 - y0 > maxH) y1 = y0 + maxH;
  // 폭·높이를 유지한 채 안으로 민다(넘친 쪽으로만).
  if (x0 < p.x0) { const d = p.x0 - x0; x0 += d; x1 += d; }
  if (x1 > p.x1) { const d = x1 - p.x1; x0 -= d; x1 -= d; }
  if (y0 < p.y0) { const d = p.y0 - y0; y0 += d; y1 += d; }
  if (y1 > p.y1) { const d = y1 - p.y1; y0 -= d; y1 -= d; }
  const moved = Math.abs(x0 - Number(b.x0)) > 0.5 || Math.abs(y0 - Number(b.y0)) > 0.5;
  return { x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y0), y1: Math.round(y1), w: Math.round(x1 - x0), h: Math.round(y1 - y0), moved: moved };
}

/**
 * 요소 목록이 안전 상자를 벗어난 곳을 알린다.
 * elements: [{ name, x0, x1, y0, y1 }]  (픽셀)
 * 반환: [{ name, edge: 'left'|'right'|'top'|'bottom', px }] — px 는 넘친 양(양수)
 */
export function check(elements, prof) {
  const p = prof || PROFILES.all;
  const out = [];
  (Array.isArray(elements) ? elements : []).forEach((el) => {
    if (!el) return;
    const x0 = Number(el.x0), x1 = Number(el.x1), y0 = Number(el.y0), y1 = Number(el.y1);
    if (![x0, x1, y0, y1].every(Number.isFinite)) return;
    const name = String(el.name || '?');
    if (x0 < p.x0 - 0.5) out.push({ name: name, edge: 'left', px: Math.round(p.x0 - x0) });
    if (x1 > p.x1 + 0.5) out.push({ name: name, edge: 'right', px: Math.round(x1 - p.x1) });
    if (y0 < p.y0 - 0.5) out.push({ name: name, edge: 'top', px: Math.round(p.y0 - y0) });
    if (y1 > p.y1 + 0.5) out.push({ name: name, edge: 'bottom', px: Math.round(y1 - p.y1) });
  });
  return out;
}

/** 줄 하나가 상자 폭 안에 들어가는가 — 글자 크기를 정할 때 쓴다(design.measureLineWidth 와 같은 자). */
export function fits(text, size, prof) {
  const p = prof || PROFILES.all;
  return String(text == null ? '' : text).length * Number(size || 0) <= p.x1 - p.x0;
}
