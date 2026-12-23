/**
 * js/shoppingConnect.js — 🛍️ 쇼핑커넥트 링크·추적 4필드 (2026-11-29)
 *
 * 근거: 포털 `Q-20261129-131148-x25d`(키링2 조사 회신) · `Q-20261129-131711-pizf`(피투 채택 답장)
 *   · 쇼핑커넥트 링크는 **임의 생성·파라미터 조합이 안 된다**. 크리에이터 공식 UI(상품 찾기 › 링크 발급)로
 *     발급되는 고유 추적 URL(`https://naver.me/…`)만 유효하다.
 *   · 그래서 우리 쪽에서 UTM·파라미터를 붙여 캠페인을 나누지 않는다. `campaign_tag` 는 **우리 기록용**이고,
 *     클릭·전환 수치는 공식 추적 URL·크리에이터 대시보드 집계로만 본다.
 *   · 입력 규격은 4필드: `shopping_url`(필수) · `product_name` · `campaign_tag` · `channel`.
 *   · 숏폼은 ① 세이프존 CTA 자막 ② 세이프존 안 QR 오버레이 두 방식을 모두 지원하고,
 *     네이버 클립 정보태그는 업로드 전 안내로만 다룬다(업로드 대행 없음).
 *   · 블로그는 본문 링크 + 공식 고지문 자동 첨부를 **발행 전 필수 게이트**로 둔다.
 *
 * 이 파일은 순수 계산만 한다(DOM·저장·네트워크 없음). 화면(productView)과 시험이 같이 부른다.
 * Contents 시트 40칸은 건드리지 않는다 — 값은 카드(studio.product.shopping_connect)에만 남긴다.
 */

import { PRODUCT_HOSTS, AFFILIATE_NOTICE, SC_NOTICE_CLIP } from './productShorts.js?v=20261129a';
import { NOTICES } from './partners.js?v=20261208a';
import { profile as safezoneProfile, clampBox } from './safezone.js?v=20261129b';

/** 올릴 곳 — 키링2 회신의 `channel(blog·clip·shorts·reels)` 그대로. */
export const SC_CHANNELS = [
  { id: 'blog', label: '네이버 블로그', alias: ['blog', '블로그', '네이버블로그', 'naverblog'] },
  { id: 'clip', label: '네이버 클립', alias: ['clip', '클립', '네이버클립', 'naverclip'] },
  { id: 'shorts', label: '유튜브 쇼츠', alias: ['shorts', '쇼츠', '유튜브쇼츠', 'youtube', 'youtubeshorts', 'shortsyoutube'] },
  { id: 'reels', label: '인스타 릴스', alias: ['reels', '릴스', '인스타', '인스타그램', 'instagram', 'igreels'] }
];

/** 입력 4필드 — 화면이 이 표대로 그린다(라벨·필수·도움말을 한 곳에). */
export const SC_FIELDS = [
  {
    key: 'shopping_url', label: '쇼핑커넥트 링크', required: true,
    placeholder: 'https://naver.me/…',
    help: '크리에이터 [상품 찾기] › [링크 발급]으로 받은 추적 링크. 직접 만들거나 파라미터를 붙이면 집계가 안 됩니다.'
  },
  {
    key: 'product_name', label: '상품명', required: false,
    placeholder: '예) 삐약이 동결건조 간식',
    help: '비우면 위 상품명 칸 값을 씁니다. 캠페인 기록에만 쓴다.'
  },
  {
    key: 'campaign_tag', label: '캠페인 태그', required: false,
    placeholder: '예) motsantem_ep1',
    help: '영문 소문자·숫자·밑줄. 우리 기록용이라 클릭 수치와는 무관합니다.'
  },
  {
    key: 'channel', label: '올릴 곳', required: false,
    placeholder: '예) shorts',
    help: 'blog · clip · shorts · reels 중 하나. 채널마다 링크를 붙이는 자리가 다릅니다.'
  }
];

export const SC_CHANNEL_IDS = SC_CHANNELS.map((c) => c.id);

/** 공식 추적 링크 호스트 — 이 호스트만 '공식 링크'로 본다. */
export const SC_OFFICIAL_HOSTS = ['naver.me'];

/** `channel` 값 → 표준 id. 모르는 값은 ''(지어내지 않는다). */
export function normalizeScChannel(raw) {
  const key = String(raw == null ? '' : raw).trim().toLowerCase().replace(/[\s\-_]/g, '');
  if (!key) return '';
  for (let i = 0; i < SC_CHANNELS.length; i++) {
    const c = SC_CHANNELS[i];
    if (c.id === key || c.alias.indexOf(key) >= 0) return c.id;
  }
  return '';
}

/** 채널 id → 화면 말. */
export function channelLabel(id) {
  const c = SC_CHANNELS.filter((x) => x.id === id)[0];
  return c ? c.label : '';
}

/**
 * 쇼핑커넥트 링크 검사.
 *  · https 만. `naver.me` 는 공식 추적 링크(official) — 그대로 쓴다(파라미터 제거 안 함).
 *  · 쇼핑몰 상품 페이지(smartstore 등)는 '상품 주소'로는 맞지만 쇼핑커넥트 추적 링크가 아니다 → 경고.
 *  · 그 밖의 호스트는 오류.
 * @returns {{ok:boolean, url:string, host:string, official:boolean, warning:string, error:string}}
 */
export function normalizeShoppingUrl(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { ok: false, url: '', host: '', official: false, warning: '', error: '쇼핑커넥트 링크를 넣어 주세요' };
  let u;
  try { u = new URL(s); } catch (e) {
    return { ok: false, url: '', host: '', official: false, warning: '', error: '주소 형식이 아니에요 — https:// 로 시작하는 링크를 붙여넣어 주세요' };
  }
  if (u.protocol !== 'https:') return { ok: false, url: '', host: '', official: false, warning: '', error: 'https 링크만 됩니다' };
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const official = SC_OFFICIAL_HOSTS.indexOf(host) >= 0;
  if (!official && PRODUCT_HOSTS.indexOf(host) < 0) {
    return {
      ok: false, url: '', host: host, official: false, warning: '',
      error: '쇼핑커넥트 링크가 아니에요 — naver.me 추적 링크나 지원 쇼핑몰 주소만 됩니다'
    };
  }
  const url = 'https://' + host + u.pathname + (u.search || '') + (u.hash || '');
  return {
    ok: true, url: url, host: host, official: official,
    warning: official ? '' : '이건 상품 페이지 주소예요 — 쇼핑커넥트 [링크 발급]으로 받은 naver.me 추적 링크를 넣어야 클릭이 집계됩니다',
    error: ''
  };
}

/**
 * 캠페인 태그 — 영문 소문자·숫자·밑줄만. 공백은 밑줄로.
 * @returns {{tag:string, changed:boolean, error:string}}
 */
export function normalizeCampaignTag(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { tag: '', changed: false, error: '' };
  const lowered = s.toLowerCase().replace(/\s+/g, '_');
  const tag = lowered.replace(/[^a-z0-9_]/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
  if (!tag) return { tag: '', changed: true, error: '캠페인 태그는 영문 소문자·숫자·밑줄만 씁니다(예: motsantem_ep1)' };
  return { tag: tag, changed: tag !== s, error: '' };
}

/**
 * 4필드 한 번에 검사한다. 화면은 이 결과 하나로 칩·경고·게이트를 그린다.
 * @param {{shopping_url?:string, product_name?:string, campaign_tag?:string, channel?:string}} input
 * @param {{fallback_name?:string}} [opts]
 * @returns {{ok:boolean, errors:string[], warnings:string[], official:boolean,
 *            value:{shopping_url:string, product_name:string, campaign_tag:string, channel:string},
 *            link_ready:boolean}}
 */
export function shoppingConnectOf(input, opts) {
  const i = input && typeof input === 'object' ? input : {};
  const o = opts || {};
  const errors = [];
  const warnings = [];
  const link = normalizeShoppingUrl(i.shopping_url);
  if (link.error) errors.push(link.error);
  if (link.warning) warnings.push(link.warning);
  const camp = normalizeCampaignTag(i.campaign_tag);
  if (camp.error) errors.push(camp.error);
  else if (camp.changed) warnings.push('캠페인 태그를 ' + camp.tag + ' 로 맞췄어요(영문 소문자·숫자·밑줄만)');
  const channel = normalizeScChannel(i.channel);
  if (String(i.channel == null ? '' : i.channel).trim() && !channel) {
    warnings.push('올릴 곳은 blog · clip · shorts · reels 중 하나입니다 — 비워 두면 기록에만 안 남깁니다');
  }
  const name = String(i.product_name == null ? '' : i.product_name).trim().slice(0, 120)
    || String(o.fallback_name == null ? '' : o.fallback_name).trim().slice(0, 120);
  return {
    ok: errors.length === 0,
    errors: errors,
    warnings: warnings,
    official: !!link.official,
    link_ready: !link.error,
    value: { shopping_url: link.url, product_name: name, campaign_tag: camp.tag, channel: channel }
  };
}

/* ────────────────────────── 채널별 링크 자리 ──────────────────────────
 *  같은 링크라도 붙이는 자리가 다르다. 틀린 자리에 넣으면 눌리지 않거나(릴스 댓글) 규정 위반이 된다. */

/** 채널별 CTA 한 줄 — 영상 마지막 자막·본문 행동 줄에 쓴다. */
export function ctaLine(channel) {
  const id = normalizeScChannel(channel);
  if (id === 'clip') return '영상 속 상품 태그를 눌러 확인하세요';
  if (id === 'shorts') return '고정댓글의 링크에서 확인하세요';
  if (id === 'reels') return '프로필 링크에서 확인하세요';
  if (id === 'blog') return '아래 링크에서 확인할 수 있어요';
  return '상품 정보는 고정댓글·프로필 링크에서 확인하세요';
}

/** 채널별 '링크를 어디에 두는가' 한 줄(업로드 전 체크). */
export function linkPlace(channel) {
  const id = normalizeScChannel(channel);
  if (id === 'clip') return '네이버 클립: 업로드 화면에서 쇼핑커넥트 정보태그를 이 상품에 연결하세요 — 태그를 붙이면 광고·협찬 표시가 자동으로 켜집니다(끄고 싶으면 태그를 뺀 뒤 직접 끄기).';
  if (id === 'shorts') return '유튜브 쇼츠: 영상 안에서는 링크가 안 눌립니다 — 첫 고정댓글에 링크를 두고, Studio 에서 [유료 프로모션 포함]을 켜세요.';
  if (id === 'reels') return '인스타 릴스: 댓글 링크는 눌리지 않습니다 — 프로필 링크에 상품 링크를 두고 [Paid partnership] 라벨을 켜세요.';
  if (id === 'blog') return '네이버 블로그: 본문 맥락에 맞는 자리에 링크 버튼/카드를 넣고, 대가성 고지문을 본문에 함께 넣으세요(필수).';
  return '올릴 곳을 고르면 링크를 어디에 두는지 알려 드립니다.';
}

/**
 * 첫 고정댓글 문구 — 채널·트랙에 따라 다르다. 클립은 공식 문장을 **한 글자도 바꾸지 않는다**.
 * @param {{channel?:string, url?:string, track?:string}} input
 * @returns {{mode:string, text:string, note:string}}
 */
export function pinnedPlan(input) {
  const i = input && typeof input === 'object' ? input : {};
  const id = normalizeScChannel(i.channel);
  const url = String(i.url || '').trim();
  const commerce = String(i.track || 'commerce').toLowerCase() !== 'challenge';
  if (!url) return { mode: 'none', text: '', note: '쇼핑커넥트 링크를 넣으면 고정댓글 문구가 만들어집니다.' };
  if (id === 'clip') {
    return {
      mode: 'notice_only',
      text: commerce ? SC_NOTICE_CLIP : '',
      note: '클립은 정보태그가 링크 역할입니다 — 고정댓글에는 공식 문구만 그대로 넣으세요(링크를 넣지 않습니다).'
    };
  }
  if (id === 'shorts') {
    return {
      mode: 'link_notice',
      text: '상품 정보: ' + url + '\n' + AFFILIATE_NOTICE,
      note: '쇼츠는 첫 고정댓글에 링크를 둡니다. 고지문은 링크 바로 아래 줄에 함께 두세요.'
    };
  }
  if (id === 'reels') {
    return {
      mode: 'profile_link',
      text: AFFILIATE_NOTICE + '\n프로필 링크에서 상품을 확인할 수 있어요',
      note: '릴스 댓글의 링크는 눌리지 않습니다 — 링크는 프로필에 두고, 댓글에는 고지문만 남기세요.'
    };
  }
  if (id === 'blog') {
    return { mode: 'body', text: '', note: '블로그는 고정댓글이 아니라 본문에 링크와 고지문을 넣습니다(아래 발행 전 확인).' };
  }
  return {
    mode: 'generic',
    text: '상품 정보: ' + url + '\n' + AFFILIATE_NOTICE,
    note: '올릴 곳을 고르면 그 채널에 맞는 자리로 바꿔 드립니다.'
  };
}

/** 네이버·쿠팡이 아닌 제휴 링크를 블로그에 쓸 때 — "받을 수 있다"가 아니라 "받는다"고 쓴다. */
export const BLOG_AFFILIATE_NOTICE = '이 글에는 제휴 링크가 있으며, 링크로 구매가 발생하면 수수료를 제공받습니다.';
/** 고지문이 있어야 하는 앞부분 글자 수 — 공정위 심사지침(2024-12-01)의 '제목 또는 첫 부분'을 기계로 재는 우리 기준. */
export const BLOG_NOTICE_HEAD = 200;
const VAGUE_NOTICE_RE = /(수수료|대가)[^\n]{0,15}(받을 수 있|지급될 수 있|제공될 수 있)/;

/** 블로그 고지문 — 링크를 준 곳에 맞는 문장. 링크가 없으면 쇼핑커넥트 공식 문장. */
export function blogNotice(url) {
  const host = normalizeShoppingUrl(url).host;
  if (!host || /(^|\.)naver\.(com|me)$/.test(host)) return NOTICES.naver_sc.text;
  if (/(^|\.)coupang\.com$/.test(host)) return NOTICES.coupang.text;
  return BLOG_AFFILIATE_NOTICE;
}

/**
 * 블로그 발행 전 필수 게이트 — 링크가 본문에 있고, 고지문이 **첫 부분**에 있는가.
 * 2026-12-23: 고지문이 글 끝에만 있거나 "받을 수 있습니다"처럼 불확정한 문장이면 막는다(공정위 심사지침 2024-12-01).
 * @param {{url?:string, text?:string, notice?:string}} input
 * @returns {{ok:boolean, blockers:string[], notice:string}}
 */
export function blogGate(input) {
  const i = input && typeof input === 'object' ? input : {};
  const url = String(i.url || '').trim();
  const text = String(i.text || '');
  const notice = String(i.notice || blogNotice(url));
  const blockers = [];
  if (!url) blockers.push('쇼핑커넥트 링크가 없습니다 — [링크 발급]으로 받은 naver.me 링크를 넣어 주세요');
  if (!text.trim()) blockers.push('본문이 비어 있습니다 — 본문을 만든 뒤 확인하세요');
  else {
    if (url && text.indexOf(url) < 0) blockers.push('본문에 링크가 없습니다 — 링크 버튼이나 카드로 넣어 주세요');
    const at = text.replace(/^\s+/, '').indexOf(notice);
    if (at < 0) blockers.push('대가성 고지문이 본문에 없습니다 — "' + notice + '" 를 맨 위에 넣어 주세요');
    else if (at > BLOG_NOTICE_HEAD) blockers.push('대가성 고지문이 글 뒤쪽에 있습니다 — 맨 위로 옮겨 주세요');
    if (VAGUE_NOTICE_RE.test(text)) blockers.push('"수수료를 받을 수 있습니다"는 고지로 인정되지 않는 표현입니다 — "받습니다"로 끝나는 고지문만 남겨 주세요');
  }
  return { ok: blockers.length === 0, blockers: blockers, notice: notice };
}

/**
 * 블로그 본문 맨 위에 고지문을, 끝에 링크 줄을 채워 넣는다(이미 있으면 그대로 둔다).
 * @param {string} text 본문
 * @param {{url?:string, notice?:string}} [opts]
 */
export function blogBody(text, opts) {
  const o = opts || {};
  const url = String(o.url || '').trim();
  const notice = String(o.notice || blogNotice(url)).trim();
  let body = String(text == null ? '' : text).trim();
  if (body.indexOf(notice) < 0) body = notice + (body ? '\n\n' + body : '');
  if (url && body.indexOf(url) < 0) body += '\n\n- 상품 링크: ' + url;
  return body;
}

/**
 * QR 오버레이 자리 — 플랫폼 UI 에 가리지 않는 **세이프존 안**에만 둔다.
 *  · 숏폼(쇼츠·릴스)은 영상 안에서 링크가 안 눌리므로 QR 을 우측 위 세이프존에 앉힌다.
 *  · 클립은 정보태그가 링크 역할이라 QR 은 '선택'(기본 꺼짐), 블로그는 필요 없다.
 *  · 실제 픽셀을 굽는 일은 노트북 렌더 단계(hub-agent) 몫이고, 여기서는 **자리·크기·링크**를 정해 카드에 남긴다.
 * @param {{url?:string, channel?:string, platform?:string, size?:number}} input
 * @returns {{needed:boolean, optional:boolean, profile:string, box:object|null, size:number, payload:string, note:string}}
 */
export function qrPlan(input) {
  const i = input && typeof input === 'object' ? input : {};
  const id = normalizeScChannel(i.channel);
  const url = String(i.url || '').trim();
  const prof = safezoneProfile(i.platform || 'all') || safezoneProfile('all');
  const size = Math.max(120, Math.min(240, Number(i.size) || 180));
  const margin = 24;
  const needed = !!url && (id === 'shorts' || id === 'reels');
  const optional = !!url && id === 'clip';
  const box = clampBox({ x0: prof.x1 - size - margin, x1: prof.x1 - margin, y0: prof.y0 + margin, y1: prof.y0 + margin + size }, prof);
  const note = !url
    ? '링크를 넣으면 QR 자리를 잡아 둡니다.'
    : needed
      ? 'QR 은 ' + prof.label + ' 세이프존 우측 위(' + (box ? box.x0 + ',' + box.y0 : '-') + ') ' + size + 'px — 플랫폼 버튼·자막과 겹치지 않는 자리입니다.'
      : optional
        ? '클립은 정보태그가 링크 역할이라 QR 은 선택입니다 — 켜면 같은 자리에 앉힙니다.'
        : id === 'blog'
          ? '블로그는 본문 링크로 충분합니다 — QR 을 만들지 않습니다.'
          : '올릴 곳을 고르면 QR 이 필요한지 정해 드립니다(쇼츠·릴스만 필요).';
  return {
    needed: needed, optional: optional, profile: prof.id,
    box: url && (needed || optional) ? box : null, size: size, payload: url, note: note
  };
}

/* ────────────────────── QR 오버레이 오더(qr_overlay) — 노트북이 실제로 굽는 값 ──────────────────────
 * 2026-11-30: 여기까지는 QR 의 **자리**(qrPlan)만 정해 카드에 남겼다. 이제 그 자리에 픽셀을 굽는 계약을 노트북과 맞춘다.
 *   · 키: `qr_overlay: { url, x, y, size, margin, channel }` — 1080×1920 픽셀 기준 좌상단(x,y)·한 변(size).
 *   · 값은 gas/Orders.gs `hubRenderQr_` · hub-agent `lib/qr_overlay.js` 가 **같은 한도**로 다시 검사한다(3중 검사).
 *   · 굽는 곳: 노트북 렌더(④ 클린 마스터의 완제품·⑥ 마무리) — 브라우저는 픽셀을 만들지 않는다.
 *   · 블로그는 만들지 않고, 클립은 정보태그가 링크 역할이라 **켠 카드만**(qr_clip:true) 굽는다.
 *   · 담는 링크는 공식 추적 링크(naver.me)만 — 상품 페이지 주소를 담으면 QR 로 찍어도 클릭이 집계되지 않는다. */

/** QR 오버레이 키 — 허브·GAS·노트북이 같이 쓰는 이름(새 키를 만들면 세 곳을 같이 고친다). */
export const QR_OVERLAY_KEYS = ['url', 'x', 'y', 'size', 'margin', 'channel'];
/** 크기·여백 한도 — 노트북 lib/qr_overlay.js LIMITS · gas/Orders.gs RENDER_QR_* 와 같은 값. */
export const QR_LIMITS = { minSize: 120, maxSize: 240, size: 180, minMargin: 8, maxMargin: 48, margin: 24 };

/**
 * qr_overlay 한 벌을 검사한다(화면·시험·오더가 같은 규칙).
 * @param {{url?:string, x?:number, y?:number, size?:number, margin?:number, channel?:string}} raw
 * @returns {{ok:boolean, errors:string[], value:object|null}}
 */
export function normalizeQrOverlay(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  if (!r) return { ok: false, errors: ['qr_overlay 는 객체여야 합니다.'], value: null };
  const errors = [];
  const link = normalizeShoppingUrl(r.url);
  const url = link.ok ? link.url : '';
  if (!url) errors.push('QR 에 담을 링크가 올바르지 않습니다: ' + (link.error || '주소가 비었습니다'));
  else if (!link.official) errors.push('QR 에는 쇼핑커넥트 공식 추적 링크(naver.me)만 담을 수 있습니다 — 상품 페이지 주소는 클릭이 집계되지 않습니다');
  const num = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v));
  const x = num(r.x);
  const y = num(r.y);
  let size = num(r.size);
  let margin = r.margin === undefined || r.margin === null || r.margin === '' ? QR_LIMITS.margin : num(r.margin);
  if (!isFinite(size)) errors.push('QR 크기(size)가 숫자가 아닙니다.');
  else if (size < QR_LIMITS.minSize || size > QR_LIMITS.maxSize) errors.push('QR 크기는 ' + QR_LIMITS.minSize + '~' + QR_LIMITS.maxSize + 'px 입니다.');
  if (!isFinite(margin)) errors.push('QR 여백(margin)이 숫자가 아닙니다.');
  else if (margin < QR_LIMITS.minMargin || margin > QR_LIMITS.maxMargin) errors.push('QR 여백은 ' + QR_LIMITS.minMargin + '~' + QR_LIMITS.maxMargin + 'px 입니다(흰 테두리).');
  size = Math.round(size);
  margin = Math.round(margin);
  if (!isFinite(x) || !isFinite(y)) errors.push('QR 자리(x·y)가 숫자가 아닙니다.');
  else if (x < 0 || x + size > 1080 || y < 0 || y + size > 1920) errors.push('QR 자리가 영상(1080×1920) 밖으로 나갑니다.');
  const channel = normalizeScChannel(r.channel);
  if (channel === 'blog' || (String(r.channel == null ? '' : r.channel).trim() && !channel)) {
    errors.push('QR 은 쇼츠·릴스에 굽고, 클립은 켠 카드만 굽습니다(블로그는 만들지 않습니다).');
  }
  if (errors.length) return { ok: false, errors: errors, value: null };
  return {
    ok: true, errors: [],
    value: { url: url, x: Math.round(x), y: Math.round(y), size: size, margin: margin, channel: channel }
  };
}

/**
 * 카드의 쇼핑커넥트 값 → 오더에 실을 qr_overlay. 만들 것이 없으면 이유 한 줄과 함께 ok:false.
 *  · 쇼츠·릴스: 필요(needed) → 늘 굽는다. 클립: 정보태그가 링크 역할이라 `qr_clip:true` 인 카드만.
 *  · 자리는 qrPlan 과 **같은 계산**(세이프존 안·우측 위) — 미리보기 좌표 = 굽는 좌표.
 * @param {{shopping_url?:string, channel?:string, qr_clip?:boolean}} input 카드 기록 또는 입력값
 * @param {{platform?:string, size?:number, margin?:number}} [opts]
 * @returns {{ok:boolean, qr_overlay:object|null, box:object|null, note:string}}
 */
export function qrOverlayOf(input, opts) {
  const i = input && typeof input === 'object' ? input : {};
  const o = opts || {};
  const link = normalizeShoppingUrl(i.shopping_url);
  if (!link.ok) return { ok: false, qr_overlay: null, box: null, note: '쇼핑커넥트 링크가 없어 QR 을 만들지 않습니다.' };
  if (!link.official) return { ok: false, qr_overlay: null, box: null, note: 'QR 에는 공식 추적 링크(naver.me)를 담아야 클릭이 집계됩니다 — 상품 주소라 QR 을 만들지 않습니다.' };
  const channel = normalizeScChannel(i.channel);
  if (!channel) return { ok: false, qr_overlay: null, box: null, note: '올릴 곳을 고르면 QR 이 필요한지 정해집니다(쇼츠·릴스 필요, 클립 선택).' };
  if (channel === 'blog') return { ok: false, qr_overlay: null, box: null, note: '블로그는 본문 링크로 충분합니다 — QR 을 만들지 않습니다.' };
  if (channel === 'clip' && i.qr_clip !== true) return { ok: false, qr_overlay: null, box: null, note: '클립은 정보태그가 링크 역할이라 QR 은 선택입니다 — 켠 카드만 굽습니다.' };
  // 세이프존 프로필 — 올릴 곳이 곧 프로필이면 그 상자로(쇼츠·릴스), 클립은 공식 수치가 없어 all(3사 교집합).
  const wantPlatform = String(o.platform == null ? '' : o.platform).trim().toLowerCase();
  const platform = wantPlatform && ['all', 'reels', 'shorts', 'tiktok'].indexOf(wantPlatform) >= 0
    ? wantPlatform
    : (channel === 'shorts' || channel === 'reels' ? channel : 'all');
  const plan = qrPlan({ url: link.url, channel: channel, platform: platform, size: o.size });
  if (!plan.box) return { ok: false, qr_overlay: null, box: null, note: plan.note };
  const margin = Math.round(o.margin == null ? QR_LIMITS.margin : Number(o.margin)) || QR_LIMITS.margin;
  const checked = normalizeQrOverlay({
    url: link.url, x: plan.box.x0, y: plan.box.y0, size: plan.size, margin: margin, channel: channel
  });
  if (!checked.ok) return { ok: false, qr_overlay: null, box: null, note: checked.errors[0] };
  return {
    ok: true,
    qr_overlay: checked.value,
    box: plan.box,
    note: 'QR 오버레이 — ' + (plan.profile || 'all') + ' 세이프존 우측 위 (' + checked.value.x + ',' + checked.value.y + ') ' + checked.value.size + 'px · 노트북이 이 자리에 굽습니다.'
  };
}

/**
 * 카드(studio.product.shopping_connect)에 남길 값 — Contents 40칸은 그대로다.
 * @param {{ok?:boolean, value?:object, official?:boolean}} state shoppingConnectOf 결과
 * @param {Date|number} [now]
 */
export function cardRecord(state, now) {
  const s = state && typeof state === 'object' ? state : {};
  const v = s.value && typeof s.value === 'object' ? s.value : {};
  const at = now instanceof Date ? now.toISOString() : (typeof now === 'number' ? new Date(now).toISOString() : new Date().toISOString());
  return {
    shopping_url: String(v.shopping_url || ''),
    product_name: String(v.product_name || ''),
    campaign_tag: String(v.campaign_tag || ''),
    channel: String(v.channel || ''),
    official: s.official === true,
    ready: s.ok === true,
    saved_at: at
  };
}

/** 카드 기록 → 화면 한 줄(없으면 ''). */
export function cardRecordLine(record) {
  const r = record && typeof record === 'object' ? record : null;
  if (!r || !r.shopping_url) return '';
  const bits = [];
  if (r.campaign_tag) bits.push('캠페인 ' + r.campaign_tag);
  const label = channelLabel(r.channel);
  if (label) bits.push(label);
  bits.push(r.official ? '공식 추적 링크' : '상품 주소(추적 링크 아님)');
  return '쇼핑커넥트 기록 · ' + bits.join(' · ');
}
