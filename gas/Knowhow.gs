/**
 * gas/Knowhow.gs — 노하우 저장 (2026-12-29)
 * ============================================================================
 * [왜] 노하우 화면은 "다음 원고에 씁니다"라고 말하면서 적은 것을 그 브라우저에만 두었고, 원고를 만들 때
 *      아무도 읽지 않았다. 폰에서 적은 것이 PC 에 보이고, AI 초안까지 가게 한다.
 *
 * [어디에] Setup.gs 가 만들어 두고 비어 있던 Benchmarks 시트를 그대로 쓴다(새 시트·새 열 없음).
 *      source_type 이 MANUAL_NOTE 인 줄만 다룬다. 나머지 줄은 자동 수집(ingest_benchmark, M3) 몫이다.
 *      benchmark_id=KH-… · source_title=비결 한 줄 · raw_content=메모 · extracted_rules_json={tags, uses}
 *
 * [지우기] 줄은 남기고 status 만 DELETED 로 바꾼다. 줄을 없애면 다른 기기에 남은 사본이 다시 올라와 살아난다.
 * ============================================================================
 */

const KNOWHOW_SHEET_ = 'Benchmarks';
const KNOWHOW_SOURCE_ = 'MANUAL_NOTE';
const KNOWHOW_SAVE_MAX_ = 50;      // 한 번에 받는 개수(화면이 나눠 보낸다)
const KNOWHOW_LIST_MAX_ = 200;
const KNOWHOW_TITLE_MAX_ = 40;     // 화면(js/knowhow.js TITLE_MAX)과 같은 값 — 이 한 줄이 AI 에게 간다
const KNOWHOW_MEMO_MAX_ = 5000;    // 화면(js/knowhow.js MEMO_MAX)과 같은 값 — 나만 보는 메모
const KNOWHOW_USES_ = ['blog', 'video', 'feed'];   // 비어 있으면 어디든

/** 노하우 목록 (READ). payload = { brand } → { items: 최신순, deleted_ids } */
function handleListKnowhow_(ss, payload, ctx) {
  const brand = knowhowBrand_(payload, ctx);
  const rows = knowhowRows_(ss, brand);
  return {
    brand: brand,
    items: rows.filter(function (r) { return r.status !== 'DELETED'; }).map(knowhowItem_).sort(function (a, b) {
      return a.at < b.at ? 1 : a.at > b.at ? -1 : 0;
    }).slice(0, KNOWHOW_LIST_MAX_),
    deleted_ids: rows.filter(function (r) { return r.status === 'DELETED'; }).map(function (r) { return String(r.benchmark_id); })
  };
}

/**
 * 노하우 저장·고치기·지우기 (WRITE, 라우터가 쓰기 락을 잡는다)
 * payload = { brand, items: [{ id:'KH-…', title, memo, url, tags[], uses[], at } | { id, deleted:true }] }
 */
function handleSaveKnowhow_(ss, payload, ctx) {
  const brand = knowhowBrand_(payload, ctx);
  const src = Array.isArray(payload.items) ? payload.items : [];
  if (!src.length || src.length > KNOWHOW_SAVE_MAX_) {
    throw createAppError_('ERR_VALIDATION_FAILED', '노하우는 한 번에 1~' + KNOWHOW_SAVE_MAX_ + '개까지 저장합니다.', { count: src.length });
  }
  const byId = {};
  src.map(knowhowClean_).forEach(function (n) { byId[n.id] = n; });   // 하나라도 틀리면 아무것도 쓰지 않는다. 같은 번호는 나중 것
  const notes = Object.keys(byId).map(function (id) { return byId[id]; });

  const sheet = knowhowSheet_(ss);
  const lastCol = sheet.getLastColumn();
  const lastRow = sheet.getLastRow();
  const grid = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = grid[0].map(String);
  const idCol = headers.indexOf('benchmark_id');
  const brandCol = headers.indexOf('brand');
  const statusCol = headers.indexOf('status');
  const rowOf = {};
  for (let r = 1; r < grid.length; r++) rowOf[String(grid[r][idCol])] = r;

  notes.forEach(function (n) {
    const r = rowOf[n.id];
    if (r !== undefined && String(grid[r][brandCol]) !== brand) {
      throw createAppError_('ERR_VALIDATION_FAILED', '다른 브랜드의 노하우는 고칠 수 없습니다.', { id: n.id });
    }
  });

  let saved = 0, deleted = 0;
  const added = [];
  notes.forEach(function (n) {
    const r = rowOf[n.id];
    const known = r !== undefined;
    if (n.deleted) {
      if (!known) return;
      sheet.getRange(r + 1, statusCol + 1, 1, 1).setValues([['DELETED']]);
      deleted++;
      return;
    }
    if (known && String(grid[r][statusCol]) === 'DELETED') return;   // 다른 기기의 옛 사본이 되살리지 못하게
    const cells = {
      benchmark_id: n.id, brand: brand, source_type: KNOWHOW_SOURCE_, source_url: n.url, source_title: n.title,
      raw_content: n.memo, extracted_rules_json: JSON.stringify({ tags: n.tags, uses: n.uses }),
      status: 'ACTIVE', collected_by: 'hub', collected_at: n.at
    };
    const line = headers.map(function (h, c) {
      if (!Object.prototype.hasOwnProperty.call(cells, h)) return known ? grid[r][c] : '';
      return knowhowCell_(cells[h]);
    });
    // 바뀐 줄만 쓴다. 시트 전체를 되쓰면 다른 줄의 글자(3/4 같은)가 날짜로 바뀐다.
    if (known) sheet.getRange(r + 1, 1, 1, lastCol).setValues([line]);
    else added.push(line);
    saved++;
  });
  if (added.length) sheet.getRange(lastRow + 1, 1, added.length, lastCol).setValues(added);
  return { brand: brand, saved: saved, deleted: deleted };
}

/** 초안에 넣을 비결 한 줄들 — 쓸 곳이 맞거나 정하지 않은 것, 최신순. 시트가 없으면 빈 목록(초안을 막지 않는다). */
function knowhowFor_(ss, brand, use, limit) {
  return knowhowRows_(ss, String(brand || '')).filter(function (r) { return r.status !== 'DELETED'; }).map(knowhowItem_)
    .filter(function (k) { return k.title && (!k.uses.length || k.uses.indexOf(use) >= 0); })
    .sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; })
    .slice(0, limit).map(function (k) { return k.title; });
}

/** 초기 세팅이 만들어 둔 시트. 없으면 같은 제목 줄로 만든다(Blog.gs blogSheet_ 와 같은 방식). */
function knowhowSheet_(ss) {
  let sheet = ss.getSheetByName(KNOWHOW_SHEET_);
  if (sheet) return sheet;
  const headers = SHEET_SCHEMAS[KNOWHOW_SHEET_];
  sheet = ss.insertSheet(KNOWHOW_SHEET_);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.setFrozenRows(1);
  return sheet;
}

function knowhowBrand_(payload, ctx) {
  const brand = String((payload && payload.brand) || (ctx && ctx.brand) || '');
  if (VALID_BRANDS_.indexOf(brand) < 0) throw createAppError_('ERR_INVALID_BRAND', '브랜드를 골라 주세요.', { allowed: VALID_BRANDS_ });
  return brand;
}

function knowhowRows_(ss, brand) {
  return readSheetAsObjects_(ss, KNOWHOW_SHEET_).filter(function (r) {
    return String(r.brand) === brand && String(r.source_type) === KNOWHOW_SOURCE_;
  });
}

/** 시트 한 줄 → 화면이 쓰는 모양 */
function knowhowItem_(r) {
  let extra = {};
  try { extra = JSON.parse(String(r.extracted_rules_json || '{}')) || {}; } catch (e) { extra = {}; }
  return {
    id: String(r.benchmark_id), title: String(r.source_title || ''), memo: String(r.raw_content || ''), url: String(r.source_url || ''),
    tags: knowhowTags_(extra.tags), uses: knowhowUses_(extra.uses),
    at: r.collected_at instanceof Date ? r.collected_at.toISOString() : String(r.collected_at || '')
  };
}

/** 받은 값 하나를 검사하고 다듬는다. 틀리면 던진다. */
function knowhowClean_(raw) {
  const x = raw && typeof raw === 'object' ? raw : {};
  const id = String(x.id || '');
  if (!/^KH-[A-Za-z0-9-]{1,40}$/.test(id)) throw createAppError_('ERR_VALIDATION_FAILED', '노하우 번호가 올바르지 않습니다.');
  if (x.deleted === true) return { id: id, deleted: true };
  const title = cleanText_(x.title, KNOWHOW_TITLE_MAX_);
  if (!title) throw createAppError_('ERR_VALIDATION_FAILED', '비결 한 줄을 적어 주세요.', { id: id });
  const url = String(x.url || '').trim().slice(0, 500);
  const at = new Date(String(x.at || ''));
  return {
    id: id, title: title, url: /^https?:\/\/\S+$/i.test(url) ? url : '',
    memo: String(x.memo == null ? '' : x.memo).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, KNOWHOW_MEMO_MAX_),
    tags: knowhowTags_(x.tags), uses: knowhowUses_(x.uses),
    at: (isNaN(at.getTime()) ? new Date() : at).toISOString()
  };
}

function knowhowTags_(v) {
  return (Array.isArray(v) ? v : []).map(function (t) { return cleanText_(t, 20); }).filter(Boolean).slice(0, 10);
}

function knowhowUses_(v) {
  return KNOWHOW_USES_.filter(function (u) { return Array.isArray(v) && v.indexOf(u) >= 0; });
}

/** 글자는 앞에 ' 를 붙여 넣는다 — 시트가 '='로 시작하면 수식으로, '3/4'는 날짜로 바꾼다(' 는 저장되지 않는다). */
function knowhowCell_(v) {
  return v === '' ? '' : "'" + v;
}
