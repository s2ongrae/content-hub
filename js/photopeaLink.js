/**
 * js/photopeaLink.js — 카드뉴스 초안을 Photopea 로 여는 링크 (2026-11-29, Photopea P1)
 *
 * 왜 만들었나 (work/gemini-cli-ai-plus-design-20261129.md §5 · 레이 님 "니가 알아서 잘 개선해놔")
 *  · 허브는 이미 카드뉴스 PNG 를 canvas 로 그리고 있다(js/studioCanvas.js · js/cardExport.js).
 *    Photopea 는 그 위에 "손으로 고치고 싶을 때"의 보완재다 — 초안 글자를 그대로 넣은 캔버스를
 *    새 문서로 열어 주면, 레이 님이 사진만 얹고 글자만 고쳐서 PSD/PNG 로 저장하면 된다.
 *  · 레이 님은 쓰던 PSD 템플릿이 없다(2026-11-29 확정). 그래서 드라이브 파일을 여는 방식이 아니라
 *    **Photopea 공식 URL API 로 새 문서를 만드는** 방식만 쓴다. 서버·GAS·유료 API 없음.
 *
 * 공식 API 사실 (https://www.photopea.com/api/ · 실측 2026-11-29)
 *  · `https://www.photopea.com/#<encodeURIComponent(JSON)>` 의 JSON 안 `script` 는 파일을 읽은 뒤 돈다.
 *    `files` 가 없어도 스크립트는 실행된다 → 우리는 `app.documents.add(w,h,72,이름)` 로 빈 캔버스를 만든다.
 *  · 스크립트는 Photoshop 스크립팅과 같은 모양이다: artLayers.add() · LayerKind.TEXT · textItem.contents/size/color/font/position.
 *  · Usage of Photopea API is completely free. 결제·키 없음.
 *  · 함정(실측): `t.font` 만 지정하면 Photopea 가 폰트를 아직 안 받아 글자가 네모(□)로 나온다.
 *    → `resources` 에 폰트 파일을 넣어 미리 받게 하고, 그 뒤 PostScript 이름을 지정해야 한글이 나온다.
 *      (Photopea 자기 서버의 한국어 폰트 2종을 쓴다 — 같은 출처라 CORS 문제도 없다.)
 *  · URL 길이 제한이 있다(브라우저·주소창). 글자가 길면 링크가 길어지므로 장수를 줄이고 문구를 줄인다.
 *    이 파일은 "몇 장까지 실었는지"와 "무엇이 잘렸는지"를 돌려주고, 화면은 그대로 말한다.
 *
 * 이 파일은 DOM 을 만지지 않는다 — 계산·문자열만 한다(노드 시험 가능).
 */

export const PHOTOPEA_URL = 'https://www.photopea.com/';

/** URL 상한 — 넘으면 뒤 카드부터 뺀다. 8000자면 주소창·붙여넣기 어디서나 안전하다. */
export const PHOTOPEA_MAX_URL = 8000;

/**
 * Photopea 가 자기 서버에서 이미 갖고 있는 한국어 폰트 (rsrc/fonts).
 *  `psn` 은 Photopea 폰트 DB 의 PostScript 이름 그대로다. 여기 없는 이름을 쓰면 네모가 나온다.
 */
export const PHOTOPEA_FONTS = [
  { id: 'regular', psn: 'NotoSansKRRegular', url: 'https://www.photopea.com/rsrc/fonts/gf/NotoSansKRThin-Thin.otf' },
  { id: 'bold', psn: 'NotoSansKRBold', url: 'https://www.photopea.com/rsrc/fonts/gf/NotoSansKRThin-Thin.otf' },
  { id: 'gothic', psn: 'NanumGothic', url: 'https://www.photopea.com/rsrc/fonts/fs/NanumGothic.otf' }
];
export const PHOTOPEA_RESOURCES = PHOTOPEA_FONTS.map((f) => f.url).filter((u, i, a) => a.indexOf(u) === i);

/**
 * 문서 규격 — 카드뉴스 2종 + 숏폼 썸네일 + 블로그 대표.
 * 좌표는 픽셀. 카드 레이아웃(사진 자리·글자 자리)도 규격마다 여기 적어 둔다.
 */
export const PHOTOPEA_PRESETS = [
  {
    id: '4:5', label: '카드뉴스 4:5', width: 1080, height: 1350, note: '인스타 피드 기본', pad: 96,
    frame: { x: 96, y: 96, w: 888, h: 560 },
    kicker: { y: 700, size: 34 },
    headline: { y: 760, size: 72, maxLines: 3 },
    body: { y: 1000, size: 36, maxLines: 5 },
    footer: { y: 1276, size: 26 }
  },
  {
    id: '3:4', label: '카드뉴스 3:4', width: 1080, height: 1440, note: '세로로 길게', pad: 96,
    frame: { x: 96, y: 96, w: 888, h: 620 },
    kicker: { y: 770, size: 34 },
    headline: { y: 830, size: 76, maxLines: 3 },
    body: { y: 1090, size: 36, maxLines: 5 },
    footer: { y: 1366, size: 26 }
  },
  {
    id: '9:16', label: '숏폼 썸네일 9:16', width: 1080, height: 1920, note: '쇼츠·릴스·클립 첫 장', pad: 96,
    frame: { x: 96, y: 96, w: 888, h: 900 },
    kicker: { y: 1050, size: 40 },
    headline: { y: 1120, size: 92, maxLines: 3 },
    body: { y: 1480, size: 40, maxLines: 4 },
    footer: { y: 1846, size: 28 }
  },
  {
    /* 가로형만 사진 칸이 오른쪽에 있다 — 그래서 글자 여백(pad)을 frame.x 와 따로 적는다. */
    id: '1.91:1', label: '블로그 대표 1.91:1', width: 1200, height: 630, note: '블로그·카페 대표 이미지', pad: 64,
    frame: { x: 624, y: 96, w: 480, h: 438 },
    kicker: { y: 120, size: 28 },
    headline: { y: 170, size: 60, maxLines: 3, width: 480 },
    body: { y: 420, size: 28, maxLines: 3, width: 480 },
    footer: { y: 566, size: 22 }
  }
];

/** 브랜드 색 — js/studioCanvas.js 의 CARD_THEME 과 같은 값(카드 미리보기와 손에 드는 색이 달라지면 안 된다). */
export const PHOTOPEA_BRANDS = {
  daejeon_youth: {
    id: 'daejeon_youth', name: '대전 청년',
    bg: '#0e1727', panel: '#131d2f', ink: '#f2f6fd', sub: '#a3b3c9', accent: '#ff7a1a'
  },
  ppiyak_kimmary: {
    id: 'ppiyak_kimmary', name: '삐약 김메리',
    bg: '#141210', panel: '#221e1a', ink: '#f4efe8', sub: '#c2b8ac', accent: '#e08a56'
  }
};

// 워터마크 문구 — 카드의 트랙 계정이다(2026-11-30, A @daejeon_daily · B @m2ow.mari).
//   이 파일은 다른 모듈을 import 하지 않는 순수 계산기라 표를 따로 두고, js/designModel.js WATERMARK_BY_BRAND 와
//   같은 값인지 시험이 대조한다(어긋나면 손에 드는 PNG 와 포토피아 문서의 계정이 달라진다).
export const PHOTOPEA_WATERMARK_BY_BRAND = { daejeon_youth: '@daejeon_daily', ppiyak_kimmary: '@m2ow.mari' };
export function photopeaWatermarkFor(brand) {
  const id = photopeaBrand(brand).id;
  return { text: PHOTOPEA_WATERMARK_BY_BRAND[id] || PHOTOPEA_WATERMARK_BY_BRAND.daejeon_youth, opacity: 45 };
}
export const PHOTOPEA_WATERMARK = { text: '@daejeon_daily', opacity: 45 };
// 옛 기본값(2026-11-25~30) — js/designModel.js LEGACY_WATERMARK_TEXTS 와 같은 값. 넘겨받아도 트랙 계정으로 바꾼다.
export const PHOTOPEA_LEGACY_WATERMARKS = ['@s2ongrae'];
function legacyWatermark(text) {
  return PHOTOPEA_LEGACY_WATERMARKS.indexOf(String(text == null ? '' : text).trim().toLowerCase()) >= 0;
}

export function photopeaPreset(idOrOpts) {
  const raw = (typeof idOrOpts === 'string')
    ? idOrOpts
    : ((idOrOpts && (idOrOpts.preset || idOrOpts.aspect)) || '');
  const id = String(raw || '').trim();
  return PHOTOPEA_PRESETS.find((p) => p.id === id) || PHOTOPEA_PRESETS[0];
}

export function photopeaBrand(idOrOpts) {
  const raw = (typeof idOrOpts === 'string') ? idOrOpts : ((idOrOpts && idOrOpts.brand) || '');
  const id = String(raw || '').trim();
  return PHOTOPEA_BRANDS[id] || PHOTOPEA_BRANDS.daejeon_youth;
}

/** '#0e1727' → {r,g,b}. 모르는 값은 검정(엉뚱한 글자를 색으로 읽지 않는다). */
export function hexToRgb(hex) {
  const s = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{3}$/.test(s) && !/^[0-9a-fA-F]{6}$/.test(s)) return { r: 0, g: 0, b: 0 };
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  const n = parseInt(full.slice(0, 6), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/**
 * 글자 폭 어림(em) — 캔버스를 못 재는 곳(링크 만들기)에서 줄을 접는 데만 쓴다.
 *  한글·한자·이모지는 1em, 라틴 글자·숫자는 0.55em, 띄어쓰기 0.28em, 나머지 부호 0.4em.
 *  정확한 조판이 아니라 "넘치지 않게 접는" 용도다 — 실제 위치는 Photopea 에서 손으로 맞춘다.
 */
export function charEm(ch) {
  const c = String(ch || '');
  if (!c) return 0;
  if (c === ' ') return 0.28;
  const code = c.codePointAt(0);
  if (code < 128) {
    if (/[A-Za-z0-9]/.test(c)) return 0.55;
    if (/[.,:;'!|]/.test(c)) return 0.3;
    return 0.5;
  }
  return 1;
}

export function textEm(s) {
  let sum = 0;
  for (const ch of Array.from(String(s || ''))) sum += charEm(ch);
  return sum;
}

/**
 * 글자를 폭에 맞춰 접는다. 띄어쓰기에서 끊고, 한 단어가 너무 길면 글자 단위로 끊는다.
 *  반환 { lines, truncated } — maxLines 를 넘으면 마지막 줄을 …로 줄이고 truncated=true.
 */
export function wrapToWidth(text, sizePx, maxWidthPx, maxLines) {
  const size = Math.max(1, Number(sizePx) || 16);
  const width = Math.max(size, Number(maxWidthPx) || size * 10);
  const limit = Math.max(1, Number(maxLines) || 1);
  const maxEm = width / size;
  const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const out = [];
  let truncated = false;

  for (const para of src.split('\n')) {
    const words = para.split(/\s+/).filter((w) => w !== '');
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (const word of words) {
      const tryLine = line ? line + ' ' + word : word;
      if (textEm(tryLine) <= maxEm) { line = tryLine; continue; }
      if (line) { out.push(line); line = ''; }
      // 한 단어가 한 줄보다 길면 글자로 끊는다.
      let rest = word;
      while (textEm(rest) > maxEm) {
        let cut = '';
        for (const ch of Array.from(rest)) {
          if (textEm(cut + ch) > maxEm) break;
          cut += ch;
        }
        if (!cut) break;
        out.push(cut);
        rest = rest.slice(cut.length);
      }
      line = rest;
    }
    if (line) out.push(line);
  }

  if (out.length > limit) {
    truncated = true;
    const kept = out.slice(0, limit);
    const last = Array.from(kept[limit - 1] || '');
    while (last.length && textEm(last.join('') + '…') > maxEm) last.pop();
    kept[limit - 1] = last.join('') + '…';
    return { lines: kept, truncated };
  }
  return { lines: out, truncated };
}

/** 카드 한 장 → Photopea 레이어 목록. 색·자리·글자 크기는 규격(preset)과 브랜드가 정한다. */
export function cardLayout(card, opts) {
  const o = opts || {};
  const preset = photopeaPreset(o.preset || o.aspect);
  const brand = photopeaBrand(o.brand);
  const c = (card && typeof card === 'object') ? card : {};
  const pad = Number(preset.pad) || preset.frame.x;
  const bodyW = (preset.body && preset.body.width) || (preset.width - pad * 2);
  const headW = (preset.headline && preset.headline.width) || (preset.width - pad * 2);
  const no = Number(c.no) || 0;
  const kicker = String(c.kicker || '').trim();
  const headline = String(c.headline || o.title || '').trim() || '제목을 넣으세요';
  const body = String(c.body || '').trim();
  const source = String(c.source || '').trim();
  const wmAsked = String(o.watermarkText == null ? '' : o.watermarkText).trim();
  const water = o.watermark === false ? '' : ((wmAsked && !legacyWatermark(wmAsked)) ? wmAsked : photopeaWatermarkFor(brand.id).text);
  const footerSize = preset.footer.size;

  const head = wrapToWidth(headline, preset.headline.size, headW, preset.headline.maxLines);
  const bodyOut = body
    ? wrapToWidth(body, preset.body.size, bodyW, preset.body.maxLines)
    : { lines: [], truncated: false };

  const layers = [
    { kind: 'rect', name: '사진 자리', x: preset.frame.x, y: preset.frame.y, w: preset.frame.w, h: preset.frame.h, color: brand.panel },
    { kind: 'rect', name: '포인트 선', x: pad, y: preset.kicker.y - 34, w: 72, h: 6, color: brand.accent }
  ];

  if (kicker) {
    layers.push({ kind: 'text', name: '윗줄', text: wrapToWidth(kicker, preset.kicker.size, headW - 88, 1).lines.join('\n'),
      x: pad + 88, y: preset.kicker.y - 26, size: preset.kicker.size, color: brand.accent, font: PHOTOPEA_FONTS[1].psn, align: 'LEFT' });
  }
  layers.push({ kind: 'text', name: '제목', text: head.lines.join('\n'),
    x: pad, y: preset.headline.y, size: preset.headline.size, color: brand.ink, font: PHOTOPEA_FONTS[1].psn, align: 'LEFT' });
  if (bodyOut.lines.length) {
    layers.push({ kind: 'text', name: '본문', text: bodyOut.lines.join('\n'),
      x: pad, y: preset.body.y, size: preset.body.size, color: brand.sub, font: PHOTOPEA_FONTS[0].psn, align: 'LEFT' });
  }
  if (source) {
    layers.push({ kind: 'text', name: '출처', text: wrapToWidth(source, footerSize, headW, 1).lines.join('\n'),
      x: pad, y: preset.footer.y, size: footerSize, color: brand.sub, font: PHOTOPEA_FONTS[0].psn, align: 'LEFT' });
  }
  layers.push({ kind: 'text', name: '브랜드', text: brand.name, x: pad + (source ? 0 : 0), y: preset.footer.y + footerSize + 10,
    size: footerSize, color: brand.accent, font: PHOTOPEA_FONTS[1].psn, align: 'LEFT' });
  if (water) {
    layers.push({ kind: 'text', name: '워터마크', text: water,
      x: preset.width - pad - Math.round(textEm(water) * footerSize) - 8, y: preset.height - pad - footerSize + 6,
      size: footerSize, color: brand.sub, font: PHOTOPEA_FONTS[0].psn, align: 'LEFT', opacity: PHOTOPEA_WATERMARK.opacity });
  }

  const label = String(o.label || c.headline || '').trim().slice(0, 24);
  const docName = [brand.name, no ? '카드 ' + no : '', preset.label, label].filter(Boolean).join(' · ');

  return {
    docName, width: preset.width, height: preset.height, preset, brand, layers,
    truncated: head.truncated || bodyOut.truncated,
    no
  };
}

/**
 * 레이아웃(배열도 받는다) → Photopea `script` 문자열.
 *  · 도우미 함수는 맨 앞에 한 번만 적는다(카드마다 되풀이하면 URL 이 금방 8,000자를 넘는다).
 *  · 색은 "r,g,b" 문자열 · 폰트는 0/1(보통/굵게) · 정렬은 0/1/2 로 짧게 넘긴다.
 *  · 레이어 하나하나를 try 로 감싸, 한 단계가 막혀도 나머지와 문서는 살아남는다.
 */
export function buildPhotopeaScript(layoutOrLayouts) {
  const layouts = (Array.isArray(layoutOrLayouts) ? layoutOrLayouts : [layoutOrLayouts])
    .filter((l) => l && typeof l === 'object');
  const rgb = (hex) => { const c = hexToRgb(hex); return c.r + ',' + c.g + ',' + c.b; };

  const out = [];
  out.push('function C(s){var a=(""+s).split(",");var c=new SolidColor();c.rgb.red=+a[0];c.rgb.green=+a[1];c.rgb.blue=+a[2];return c;}');
  out.push('function R(d,nm,x,y,w,h,c){try{var L=d.artLayers.add();L.name=nm;'
    + 'd.selection.select([[x,y],[x+w,y],[x+w,y+h],[x,y+h]]);d.selection.fill(C(c));d.selection.deselect();}catch(e){}}');
  out.push('function T(d,nm,txt,x,y,sz,c,f,al,op){try{var L=d.artLayers.add();L.name=nm;L.kind=LayerKind.TEXT;var t=L.textItem;'
    + 't.contents=txt;t.size=sz;t.color=C(c);'
    + 'try{t.font=FT[f];}catch(e){}'
    + 'try{t.position=[x,y];}catch(e){}'
    + 'try{t.justification=(al==1?Justification.CENTER:al==2?Justification.RIGHT:Justification.LEFT);}catch(e){}'
    + 'if(op!=null){try{L.opacity=op;}catch(e){}}}catch(e){}}');
  out.push('var FT=["' + PHOTOPEA_FONTS[0].psn + '","' + PHOTOPEA_FONTS[1].psn + '"];');

  for (const L of layouts) {
    const w = Math.max(1, Math.round(Number(L.width) || 1080));
    const h = Math.max(1, Math.round(Number(L.height) || 1350));
    const brand = L.brand || photopeaBrand('');
    const name = JSON.stringify(String(L.docName || 'Content Hub'));
    out.push('var d=app.documents.add(' + w + ',' + h + ',72,' + name + ');');
    out.push('try{var b=C("' + rgb(brand.bg) + '");d.selection.selectAll();d.selection.fill(b);d.selection.deselect();d.artLayers[0].name="배경";}catch(e){}');

    for (const layer of (Array.isArray(L.layers) ? L.layers : [])) {
      const nm = JSON.stringify(String(layer.name || '레이어'));
      if (layer.kind === 'rect') {
        out.push('R(d,' + nm + ',' + Math.round(Number(layer.x) || 0) + ',' + Math.round(Number(layer.y) || 0)
          + ',' + Math.max(1, Math.round(Number(layer.w) || 1)) + ',' + Math.max(1, Math.round(Number(layer.h) || 1))
          + ',"' + rgb(layer.color || brand.panel) + '");');
        continue;
      }
      const size = Math.max(4, Math.round(Number(layer.size) || 24));
      const txt = JSON.stringify(String(layer.text == null ? '' : layer.text).split('\n').join('\r'));
      const f = String(layer.font || '').indexOf(PHOTOPEA_FONTS[1].psn) >= 0 ? 1 : 0;
      const al = layer.align === 'CENTER' ? 1 : (layer.align === 'RIGHT' ? 2 : 0);
      const op = (layer.opacity == null) ? 'null' : String(Math.max(0, Math.min(100, Math.round(Number(layer.opacity)))));
      out.push('T(d,' + nm + ',' + txt + ',' + Math.round(Number(layer.x) || 0) + ',' + Math.round(Number(layer.y) || 0)
        + ',' + size + ',"' + rgb(layer.color || brand.ink) + '",' + f + ',' + al + ',' + op + ');');
    }
    out.push('try{app.activeDocument=d;}catch(e){}');
  }
  return out.join('\n');
}

/**
 * 카드 배열 → Photopea 링크. URL 이 길면 **뒤 카드부터** 빼고, 뺀 수를 말해 준다.
 *  반환 { url, count, dropped, truncated, note }
 */
export function photopeaPlan(cards, opts) {
  const o = opts || {};
  const list = (Array.isArray(cards) ? cards : [cards]).filter((c) => c && typeof c === 'object');
  const preset = photopeaPreset(o.preset || o.aspect);
  const brand = photopeaBrand(o.brand);
  const maxUrl = Number(o.maxUrl) > 0 ? Number(o.maxUrl) : PHOTOPEA_MAX_URL;
  const layouts = [];
  let truncated = false;

  for (const card of list) {
    const lay = cardLayout(card, {
      preset: preset.id, brand: brand.id, label: o.label,
      watermark: o.watermark, watermarkText: o.watermarkText
    });
    if (lay.truncated) truncated = true;
    layouts.push(lay);
  }
  if (!layouts.length) {
    layouts.push(cardLayout({ headline: '제목을 넣으세요' }, { preset: preset.id, brand: brand.id }));
  }

  const build = (n) => {
    const script = buildPhotopeaScript(layouts.slice(0, n));
    const config = { resources: PHOTOPEA_RESOURCES, script: script };
    return PHOTOPEA_URL + '#' + encodeURIComponent(JSON.stringify(config));
  };

  let keep = layouts.length;
  let url = build(keep);
  while (keep > 1 && url.length > maxUrl) {
    keep -= 1;
    url = build(keep);
  }
  const dropped = layouts.length - keep;
  const bits = [];
  if (dropped > 0) bits.push('링크가 너무 길어 카드 ' + dropped + '장은 뺐어요 — 한 장씩 열어 주세요');
  if (truncated) bits.push('긴 글자는 카드에 맞게 잘랐어요 — 포토피아에서 이어 쓰면 됩니다');
  return { url: url, count: keep, dropped: dropped, truncated: truncated, note: bits.join(' · '), preset: preset, brand: brand };
}

/** 카드 한 장 — 화면의 카드 옆 버튼이 쓰는 가장 짧은 입구. */
export function photopeaCardUrl(card, opts) {
  return photopeaPlan([card], opts);
}

/** 화면 안내 문구 — 링크가 무엇을 열고, 저장은 어떻게 하는지. */
export function photopeaHintText() {
  return '포토피아가 새 탭에서 열립니다 — 초안 글자가 레이어로 들어 있어요. 사진을 얹고 고친 뒤 파일 → 다른 이름으로 저장(PSD/PNG)으로 내려받으세요.';
}
