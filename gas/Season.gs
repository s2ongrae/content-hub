/**
 * gas/Season.gs — 시즌 캘린더(공휴일·24절기·기념일) + 대전 일몰·박명 (2026-12-07)
 *
 * 왜 새 파일인가
 *   · Insight.gs 는 네이버 데이터랩(검색 추이)만 다룬다. 여기는 한국천문연구원이 공공데이터포털로
 *     공개한 두 API 만 쓴다 — 특일 정보(15012690) · 출몰시각 정보(15012688).
 *   · 둘 다 무료·자동승인이고 개인정보가 없다. 다만 남의 서비스이므로 우리가 스스로 낮은 천장을 박는다.
 *
 * 키 — 저장소·시트·로그·응답에 절대 넣지 않는다
 *   · 스크립트 속성 DATA_GO_KR_SERVICE_KEY 하나만 읽는다.
 *   · 없으면 가짜 날짜를 만들지 않고 ERR_NO_DATA_GO_KEY 안내만 돌려준다(화면은 그 문구만 보여 준다).
 *   · 공공데이터포털 키는 '인코딩 키'와 '디코딩 키' 두 가지로 보인다. 이미 %XX 가 들어 있으면
 *     그대로 쓰고, 아니면 한 번만 encodeURIComponent 한다(두 번 인코딩하면 401 이 난다).
 *
 * 액션
 *   · season_days : 오늘부터 30일 안의 공휴일·24절기·기념일 (Season_Days 시트 + CacheService 캐시)
 *   · season_sun  : 대전 기준 앞 7일 일출·일몰·시민박명(아침/저녁) — 촬영 시간을 정할 때 쓴다
 *
 * 천장 (Insight.gs 와 같은 방식 — 락 안에서 '확인 → 차감')
 *   · 특일 · 출몰시각 각각 일 200회 · 월 2,000회. 천장에 닿으면 UrlFetchApp 을 부르지 않고
 *     ERR_SEASON_BUDGET 만 돌려준다(호출 0회).
 *   · 특일 한 달치 = 3회(공휴일·24절기·기념일). 한 번 받은 달은 Season_Days 시트에 두고 7일간 다시 안 부른다.
 *   · 응답은 6시간 CacheService 에 둔다 — 같은 화면을 여러 번 열어도 호출이 늘지 않는다.
 *
 * 알려진 함정 (실제 응답에서 확인)
 *   · numOfRows 를 크게 주면 결과가 비는 경우가 있어 50 으로 고정한다.
 *   · solMonth 는 2자리(1월 → '01')여야 한다.
 *   · items.item 은 결과가 0건이면 '' , 1건이면 객체, 여러 건이면 배열로 온다 → 셋 다 받는다.
 *   · 같은 날짜에 공휴일 이름이 둘 이상(예: 설날 + 설날 연휴)이면 한 줄로 합친다.
 *   · 출몰시각은 지역별 조회에서 '1745'(4자리), 위치별 조회에서 '174512'(6자리)로 온다 → 둘 다 받는다.
 */

const SEASON_API_BASE_ = 'https://apis.data.go.kr/B090041/openapi/service';
const SEASON_SPECIAL_OPS_ = [
  { op: 'getRestDeInfo', kind: '00' },        // 공휴일
  { op: 'get24DivisionsInfo', kind: '03' },   // 24절기
  { op: 'getAnniversaryInfo', kind: '02' }    // 기념일
];
const SEASON_SUN_OP_ = 'getAreaRiseSetInfo';
const SEASON_KEY_PROP_ = 'DATA_GO_KR_SERVICE_KEY';
const SEASON_SUN_LOCATION_ = '대전';

/** 스스로 박는 천장 — 공공데이터포털은 넉넉하지만 우리 화면은 하루 몇 번이면 충분하다 */
const SEASON_CAPS_ = {
  days: { day: 200, month: 2000 },
  sun: { day: 200, month: 2000 }
};

const SEASON_CACHE_TTL_SEC_ = 21600;     // 6시간
const SEASON_PAGE_ROWS_ = 50;            // numOfRows 고정
const SEASON_SHEET_ = 'Season_Days';
const SEASON_SHEET_HEAD_ = ['ym', 'locdate', 'date_name', 'is_holiday', 'date_kind', 'fetched_at'];
const SEASON_SHEET_TTL_DAYS_ = 7;        // 한 달치를 이 기간 동안 다시 안 부른다
const SEASON_MAX_DAYS_ = 31;             // 화면이 보낼 수 있는 최대 창
const SEASON_MAX_SUN_DAYS_ = 10;

const SEASON_KIND_LABEL_ = { '00': '공휴일', '01': '국경일', '02': '기념일', '03': '24절기', '04': '잡절' };
const SEASON_WEEKDAYS_ = ['일', '월', '화', '수', '목', '금', '토'];

/* ------------------------------------------------------------------ *
 * ① 날짜 도우미 — 전부 KST 기준 'YYYY-MM-DD' 문자열로 다룬다
 * ------------------------------------------------------------------ */

function seasonPad2_(n) { return (Number(n) < 10 ? '0' : '') + Number(n); }

function seasonToday_() { return kstDay_(new Date()); }

/** 'YYYY-MM-DD' + n일 (KST 는 서머타임이 없어 UTC 자정 계산으로 충분하다) */
function seasonAddDays_(day, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return '';
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + Number(n) * 86400000;
  const d = new Date(t);
  return d.getUTCFullYear() + '-' + seasonPad2_(d.getUTCMonth() + 1) + '-' + seasonPad2_(d.getUTCDate());
}

function seasonWeekday_(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return '';
  return SEASON_WEEKDAYS_[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()] || '';
}

/** 두 날짜의 차이(일). b 가 미래면 음수. */
function seasonDaysBetween_(a, b) {
  const pa = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(a || ''));
  const pb = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(b || ''));
  if (!pa || !pb) return 0;
  const ta = Date.UTC(Number(pa[1]), Number(pa[2]) - 1, Number(pa[3]));
  const tb = Date.UTC(Number(pb[1]), Number(pb[2]) - 1, Number(pb[3]));
  return Math.round((tb - ta) / 86400000);
}

/** 'YYYY-MM-DD' → 'YYYYMMDD' (API 는 8자리) */
function seasonYmd_(day) { return String(day || '').replace(/-/g, '').slice(0, 8); }

/* ------------------------------------------------------------------ *
 * ② 카운터 — Insight.gs 와 같은 락 기반 확인·차감
 * ------------------------------------------------------------------ */

function seasonCounterKeys_(kind, d) {
  const day = kstDay_(d || new Date());
  return {
    day: 'SEASON_' + String(kind).toUpperCase() + '_D_' + day,
    month: 'SEASON_' + String(kind).toUpperCase() + '_M_' + day.slice(0, 7),
    dayNo: day,
    monthNo: day.slice(0, 7)
  };
}

function seasonReadCounter_(props, keys) {
  return {
    day: Number(props.getProperty(keys.day) || 0) || 0,
    month: Number(props.getProperty(keys.month) || 0) || 0
  };
}

/** @return {{ok:boolean, reason?:string, used:Object, caps:Object, dayKey:string}} */
function seasonSpend_(kind, units) {
  const cap = SEASON_CAPS_[kind];
  if (!cap) throw createAppError_('ERR_INTERNAL', '알 수 없는 종류: ' + kind);
  const n = Math.max(1, Number(units) || 1);
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    locked = lock.tryLock(3000);
    if (!locked) throw createAppError_('ERR_BUSY', '다른 요청이 사용량을 계산하는 중입니다. 잠시 뒤 다시 시도해 주세요.');
    const props = PropertiesService.getScriptProperties();
    const keys = seasonCounterKeys_(kind);
    const used = seasonReadCounter_(props, keys);
    if (used.day + n > cap.day) return { ok: false, reason: 'DAY_CAP', used: used, caps: cap, dayKey: keys.dayNo };
    if (used.month + n > cap.month) return { ok: false, reason: 'MONTH_CAP', used: used, caps: cap, dayKey: keys.dayNo };
    props.setProperty(keys.day, String(used.day + n));
    props.setProperty(keys.month, String(used.month + n));
    return { ok: true, used: used, caps: cap, dayKey: keys.dayNo, monthKey: keys.monthNo };
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (e) { /* 무시 */ } }
  }
}

/** 통신이 실패한 호출은 한도에 안 잡히게 돌려준다 */
function seasonRefund_(kind, units) {
  const n = Math.max(1, Number(units) || 1);
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    locked = lock.tryLock(3000);
    if (!locked) return false;
    const props = PropertiesService.getScriptProperties();
    const keys = seasonCounterKeys_(kind);
    const used = seasonReadCounter_(props, keys);
    props.setProperty(keys.day, String(Math.max(0, used.day - n)));
    props.setProperty(keys.month, String(Math.max(0, used.month - n)));
    return true;
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (e) { /* 무시 */ } }
  }
}

function seasonBudgetOf_(kind) {
  const props = PropertiesService.getScriptProperties();
  const keys = seasonCounterKeys_(kind);
  const used = seasonReadCounter_(props, keys);
  const cap = SEASON_CAPS_[kind];
  return {
    kind: kind, day: keys.dayNo, month: keys.monthNo,
    used_day: used.day, cap_day: cap.day, left_day: Math.max(0, cap.day - used.day),
    used_month: used.month, cap_month: cap.month, left_month: Math.max(0, cap.month - used.month)
  };
}

/* ------------------------------------------------------------------ *
 * ③ 키 · 캐시 · 호출
 * ------------------------------------------------------------------ */

function seasonKey_() {
  const key = String(PropertiesService.getScriptProperties().getProperty(SEASON_KEY_PROP_) || '').trim();
  if (!key) {
    throw createAppError_('ERR_NO_DATA_GO_KEY',
      '공공데이터포털 열쇠가 없습니다. Apps Script [프로젝트 설정 → 스크립트 속성]에 '
      + 'DATA_GO_KR_SERVICE_KEY 를 넣어 주세요(한국천문연구원 특일·출몰시각, 무료).');
  }
  return key;
}

/** 이미 인코딩된 키(%XX 포함)는 그대로, 아니면 한 번만 인코딩한다. */
function seasonKeyForUrl_(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  if (/%[0-9A-Fa-f]{2}/.test(k)) return k;
  return encodeURIComponent(k);
}

function seasonCacheKey_(kind, parts) {
  const raw = kind + '|' + JSON.stringify(parts || {});
  return ('SEASON_V1_' + sha256Hex_(raw)).slice(0, 120);
}

function seasonCacheGet_(key) {
  try {
    const hit = CacheService.getScriptCache().get(key);
    if (!hit) return null;
    const obj = JSON.parse(hit);
    return (obj && typeof obj === 'object') ? obj : null;
  } catch (e) { return null; }
}

function seasonCachePut_(key, obj) {
  try {
    CacheService.getScriptCache().put(key, JSON.stringify(obj), SEASON_CACHE_TTL_SEC_);
  } catch (e) { /* 캐시 실패는 치명적이지 않다 */ }
}

/** op + 파라미터 → 요청 주소. 키는 여기서만 붙고, 오류 문구·로그에는 절대 넘기지 않는다. */
function seasonUrl_(op, params, key) {
  const q = ['ServiceKey=' + seasonKeyForUrl_(key), 'numOfRows=' + SEASON_PAGE_ROWS_, 'pageNo=1', '_type=json'];
  Object.keys(params || {}).forEach(function (k) {
    const v = params[k];
    if (v === '' || v == null) return;
    q.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
  });
  return SEASON_API_BASE_ + '/' + op + '?' + q.join('&');
}

/**
 * GET 1회. 응답이 JSON 이 아니거나 키·경로가 틀리면 그 사실만 골라 오류로 바꾼다.
 * @return {Object} response 본문 전체
 */
function seasonGet_(op, params, key) {
  const url = seasonUrl_(op, params, key);
  let res;
  try {
    res = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
  } catch (err) {
    throw createAppError_('ERR_SEASON_UNREACHABLE',
      '한국천문연구원 자료에 닿지 못했습니다: ' + String((err && err.message) || err).slice(0, 120));
  }
  const code = res.getResponseCode();
  const text = res.getContentText();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  if (!json || typeof json !== 'object') {
    throw createAppError_('ERR_SEASON_BAD_RESPONSE',
      '한국천문연구원 응답을 해석하지 못했습니다(HTTP ' + code + '). 잠시 뒤 다시 시도해 주세요.');
  }

  // 키·경로가 틀리면 이 꼴로 온다(HTTP 403/400)
  const svc = json.OpenAPI_ServiceResponse;
  if (svc) {
    const head = svc.cmmMsgHeader || {};
    const reason = String(head.returnReasonCode || '');
    if (reason === '30' || reason === '20') {
      throw createAppError_('ERR_NO_DATA_GO_KEY',
        '공공데이터포털 키가 이 서비스에 등록되어 있지 않습니다. 활용신청한 키인지 확인해 주세요.');
    }
    if (reason === '22') {
      throw createAppError_('ERR_QUOTA_EXCEEDED', '공공데이터포털이 일일 호출 한도 초과로 막았습니다. 내일 다시 열립니다.');
    }
    throw createAppError_('ERR_SEASON_BAD_RESPONSE',
      '한국천문연구원이 요청을 거절했습니다: ' + cleanText_(head.errMsg, 60));
  }

  const head = (json.response && json.response.header) || {};
  const resultCode = String(head.resultCode == null ? '' : head.resultCode);
  if (resultCode !== '00') {
    if (resultCode === '30') {
      throw createAppError_('ERR_NO_DATA_GO_KEY', '공공데이터포털 키가 이 서비스에 등록되어 있지 않습니다.');
    }
    if (resultCode === '22') {
      throw createAppError_('ERR_QUOTA_EXCEEDED', '공공데이터포털이 일일 호출 한도 초과로 막았습니다.');
    }
    throw createAppError_('ERR_SEASON_BAD_RESPONSE',
      '한국천문연구원 응답이 정상(00)이 아닙니다: ' + cleanText_(head.resultMsg, 60));
  }
  return json;
}

/**
 * items.item 정규화 — 0건(''/없음) · 1건(객체) · 여러 건(배열)을 모두 받는다.
 * @return {Array<Object>}
 */
function seasonItems_(json) {
  const body = (json && json.response && json.response.body) || null;
  if (!body) return [];
  const items = body.items;
  if (!items) return [];
  let item = Array.isArray(items) ? items : items.item;
  if (item == null || item === '') return [];
  if (!Array.isArray(item)) item = [item];
  return item.filter(function (it) { return it && typeof it === 'object'; });
}

/** 응답 항목에서 이름이 비슷한 필드 하나를 고른다(4자리·6자리 시각 차이 대응). */
function seasonPick_(obj, names) {
  if (!obj || typeof obj !== 'object') return '';
  for (let i = 0; i < names.length; i++) {
    const v = obj[names[i]];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  const lower = {};
  Object.keys(obj).forEach(function (k) { lower[k.toLowerCase()] = obj[k]; });
  for (let i = 0; i < names.length; i++) {
    const v = lower[String(names[i]).toLowerCase()];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

/** '1745' · '174512' → '17:45' · '17:45:12'. 못 읽으면 '' */
function seasonClock_(raw) {
  const digits = String(raw == null ? '' : raw).replace(/[^0-9]/g, '');
  if (digits.length < 3 || digits.length > 6) return '';
  const s = digits.length <= 4 ? ('0000' + digits).slice(-4) : ('000000' + digits).slice(-6);
  const hh = s.slice(0, 2), mm = s.slice(2, 4), ss = s.length === 6 ? s.slice(4, 6) : '';
  if (Number(hh) > 23 || Number(mm) > 59) return '';
  return hh + ':' + mm + (ss ? ':' + ss : '');
}

/** 'HH:MM(:SS)' → 자정부터의 분. 못 읽으면 null */
function seasonMinutes_(clock) {
  const m = /^(\d{2}):(\d{2})/.exec(String(clock || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/* ------------------------------------------------------------------ *
 * ④ Season_Days 시트 캐시 — 한 달치를 7일 두고 다시 안 부른다
 * ------------------------------------------------------------------ */

function seasonSheet_(ss) {
  let sheet = ss.getSheetByName(SEASON_SHEET_);
  if (!sheet) {
    sheet = ss.insertSheet(SEASON_SHEET_);
    sheet.getRange(1, 1, 1, SEASON_SHEET_HEAD_.length).setValues([SEASON_SHEET_HEAD_]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** 시트를 못 쓰는 환경(시험·권한 문제)에서는 빈 배열 — 캐시가 없을 뿐 기능은 돈다. */
function seasonSheetRows_(ss) {
  if (!ss || typeof ss.getSheetByName !== 'function') return [];
  try {
    const rows = readSheetAsObjects_(ss, SEASON_SHEET_);
    return Array.isArray(rows) ? rows : [];
  } catch (e) { return []; }
}

function seasonSheetIsFresh_(rows, ym, today) {
  const mine = (rows || []).filter(function (r) { return String(r.ym || '') === ym; });
  if (!mine.length) return false;
  const newest = mine.map(function (r) { return String(r.fetched_at || '').slice(0, 10); }).sort().pop() || '';
  if (!newest) return false;
  return seasonDaysBetween_(newest, today) <= SEASON_SHEET_TTL_DAYS_;
}

/** 그 달 행을 통째로 바꾼다(작은 표 — 한 달 60줄 안팎). 실패해도 요청은 계속된다. */
function seasonSheetPut_(ss, ym, rows) {
  if (!ss || typeof ss.getSheetByName !== 'function') return false;
  try {
    return withWriteLock_(function () {
      const sheet = seasonSheet_(ss);
      const keep = seasonSheetRows_(ss).filter(function (r) { return String(r.ym || '') !== ym; });
      const next = keep.concat(rows || []);
      const values = [SEASON_SHEET_HEAD_].concat(next.map(function (r) {
        return SEASON_SHEET_HEAD_.map(function (h) { return r[h] == null ? '' : r[h]; });
      }));
      sheet.clearContents();
      sheet.getRange(1, 1, values.length, SEASON_SHEET_HEAD_.length).setValues(values);
      return true;
    }) !== false;
  } catch (e) { return false; }
}

/* ------------------------------------------------------------------ *
 * ⑤ 특일 — 한 달치 받기 / 합치기
 * ------------------------------------------------------------------ */

/** 한 달치를 세 오퍼레이션으로 받아 행으로 만든다. 부른 횟수를 함께 돌려준다. */
function seasonDaysFetchMonth_(ym, key) {
  const solYear = ym.slice(0, 4);
  const solMonth = seasonPad2_(ym.slice(4, 6));     // 1자리 방어 — API 는 '01' 을 기대한다
  const out = [];
  let calls = 0;
  let blocked = false;
  const at = formatKstIso_(new Date());

  for (let i = 0; i < SEASON_SPECIAL_OPS_.length; i++) {
    const spec = SEASON_SPECIAL_OPS_[i];
    const spend = seasonSpend_('days', 1);
    if (!spend.ok) { blocked = true; break; }
    calls++;
    let json;
    try {
      json = seasonGet_(spec.op, { solYear: solYear, solMonth: solMonth }, key);
    } catch (err) {
      seasonRefund_('days', 1);
      calls--;
      throw err;
    }
    seasonItems_(json).forEach(function (it) {
      const locdate = String(it.locdate || '').trim();
      const name = cleanText_(it.dateName, 40);
      if (!/^\d{8}$/.test(locdate) || !name) return;
      const holiday = seasonPick_(it, ['isHoliday', 'ishHoliday']).toUpperCase();
      out.push({
        ym: locdate.slice(0, 6),
        locdate: locdate,
        date_name: name,
        is_holiday: holiday === 'Y' ? 'Y' : 'N',
        date_kind: String(it.dateKind || '').slice(0, 2) || spec.kind,
        fetched_at: at
      });
    });
  }
  return { rows: out, calls: calls, blocked: blocked };
}

/**
 * 같은 날짜의 이름을 한 줄로 합친다(설날 + 설날 연휴처럼 seq 로 갈라져 오는 경우).
 * 날짜 오름차순, 창(from~to, YYYYMMDD) 밖은 버린다.
 */
function seasonMergeDays_(rows, fromYmd, toYmd, today) {
  const byDate = {};
  (rows || []).forEach(function (r) {
    const d = String(r.locdate || '');
    if (!/^\d{8}$/.test(d)) return;
    if (d < fromYmd || d > toYmd) return;
    const key = d;
    if (!byDate[key]) byDate[key] = { locdate: d, names: [], is_holiday: false, kinds: [] };
    const row = byDate[key];
    const name = cleanText_(r.date_name, 40);
    if (name && row.names.indexOf(name) < 0) row.names.push(name);
    if (String(r.is_holiday || '').toUpperCase() === 'Y') row.is_holiday = true;
    const kind = SEASON_KIND_LABEL_[String(r.date_kind || '')] || '';
    if (kind && row.kinds.indexOf(kind) < 0) row.kinds.push(kind);
  });

  return Object.keys(byDate).sort().map(function (d) {
    const row = byDate[d];
    const day = d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8);
    return {
      date: d,
      date_label: day,
      weekday: seasonWeekday_(day),
      dday: seasonDaysBetween_(today, day),
      name: row.names.join(' · '),
      names: row.names,
      is_holiday: row.is_holiday,
      kinds: row.kinds
    };
  }).filter(function (r) { return !!r.name; });
}

/* ------------------------------------------------------------------ *
 * ⑥ 액션 — 앞 30일 특일
 * ------------------------------------------------------------------ */

function handleSeasonDays_(ss, payload, ctx) {
  const today = seasonToday_();
  const span = Math.min(SEASON_MAX_DAYS_, Math.max(1, Number(payload && payload.days) || 30));
  const to = seasonAddDays_(today, span - 1);
  const cacheKey = seasonCacheKey_('days', { today: today, span: span });

  const hit = seasonCacheGet_(cacheKey);
  if (hit) {
    hit.cached = true;
    hit.budget = seasonBudgetOf_('days');
    return hit;
  }

  const key = seasonKey_();
  const months = [];
  [today, to].forEach(function (d) {
    const ym = seasonYmd_(d).slice(0, 6);
    if (months.indexOf(ym) < 0) months.push(ym);
  });

  const sheetRows = seasonSheetRows_(ss);
  let rows = [];
  let calls = 0;
  let fromSheet = 0;
  let partial = false;

  for (let i = 0; i < months.length; i++) {
    const ym = months[i];
    if (seasonSheetIsFresh_(sheetRows, ym, today)) {
      fromSheet++;
      rows = rows.concat(sheetRows.filter(function (r) { return String(r.ym || '') === ym; }));
      continue;
    }
    const got = seasonDaysFetchMonth_(ym, key);
    calls += got.calls;
    if (got.blocked) { partial = true; break; }
    seasonSheetPut_(ss, ym, got.rows);
    rows = rows.concat(got.rows);
  }

  const days = seasonMergeDays_(rows, seasonYmd_(today), seasonYmd_(to), today);
  if (!days.length && partial) {
    throw createAppError_('ERR_SEASON_BUDGET',
      '오늘 특일 조회 상한(' + SEASON_CAPS_.days.day + '회)을 다 썼습니다. 내일 다시 채워집니다.');
  }

  const out = {
    from: today,
    to: to,
    span: span,
    days: days,
    count: days.length,
    source: '한국천문연구원 특일 정보(공공데이터포털 15012690)',
    cached: false,
    partial: partial,
    months_from_sheet: fromSheet,
    months_fetched: months.length - fromSheet,
    api_calls: calls,
    budget: seasonBudgetOf_('days'),
    note: '공휴일·24절기·기념일을 앞 30일 안에서 모았습니다. 대체공휴일은 관보에 공포된 뒤에 반영되고, '
      + '기념일은 해마다 달라질 수 있습니다. 날짜는 전국 공통입니다.'
  };

  seasonCachePut_(cacheKey, out);
  return out;
}

/* ------------------------------------------------------------------ *
 * ⑦ 액션 — 대전 일출·일몰·박명
 * ------------------------------------------------------------------ */

function handleSeasonSun_(ss, payload, ctx) {
  const today = seasonToday_();
  const span = Math.min(SEASON_MAX_SUN_DAYS_, Math.max(1, Number(payload && payload.days) || 7));
  const location = cleanText_(payload && payload.location, 10) || SEASON_SUN_LOCATION_;
  const cacheKey = seasonCacheKey_('sun', { today: today, span: span, location: location });

  const hit = seasonCacheGet_(cacheKey);
  if (hit) {
    hit.cached = true;
    hit.budget = seasonBudgetOf_('sun');
    return hit;
  }

  const key = seasonKey_();
  const days = [];
  let calls = 0;
  let blocked = false;

  for (let i = 0; i < span; i++) {
    const day = seasonAddDays_(today, i);
    const spend = seasonSpend_('sun', 1);
    if (!spend.ok) { blocked = true; break; }
    calls++;
    let json;
    try {
      json = seasonGet_(SEASON_SUN_OP_, { locdate: seasonYmd_(day), location: location }, key);
    } catch (err) {
      seasonRefund_('sun', 1);
      calls--;
      throw err;
    }
    const item = seasonItems_(json)[0];
    if (!item) continue;
    const sunrise = seasonClock_(seasonPick_(item, ['sunrise']));
    const sunset = seasonClock_(seasonPick_(item, ['sunset']));
    const dawn = seasonClock_(seasonPick_(item, ['civilm', 'civilM', 'civil_dawn']));
    const dusk = seasonClock_(seasonPick_(item, ['civile', 'civilE', 'civil_dusk']));
    const up = seasonMinutes_(sunrise), down = seasonMinutes_(sunset);
    days.push({
      date: day,
      date_label: day,
      weekday: seasonWeekday_(day),
      dday: i,
      sunrise: sunrise,
      sunset: sunset,
      civil_dawn: dawn,
      civil_dusk: dusk,
      daylight_min: (up != null && down != null && down > up) ? (down - up) : null
    });
  }

  if (!days.length) {
    if (blocked) {
      throw createAppError_('ERR_SEASON_BUDGET',
        '오늘 출몰시각 조회 상한(' + SEASON_CAPS_.sun.day + '회)을 다 썼습니다. 내일 다시 채워집니다.');
    }
    throw createAppError_('ERR_SEASON_NO_DATA',
      '출몰시각 자료를 받지 못했습니다(지역 이름 "' + location + '" 확인). 잠시 뒤 다시 시도해 주세요.');
  }

  const out = {
    from: today,
    to: seasonAddDays_(today, days.length - 1),
    location: location,
    days: days,
    count: days.length,
    source: '한국천문연구원 출몰시각 정보(공공데이터포털 15012688)',
    cached: false,
    api_calls: calls,
    budget: seasonBudgetOf_('sun'),
    note: location + ' 기준입니다. 일몰 뒤 ' + (days[0].civil_dusk ? '시민박명이 끝나는 ' + days[0].civil_dusk + '까지' : '시민박명까지')
      + '가 하늘이 남아 있는 시간이라, 야외 촬영은 그 전에 시작하는 편이 좋습니다.'
  };

  seasonCachePut_(cacheKey, out);
  return out;
}

/* ------------------------------------------------------------------ *
 * ⑧ 편집기에서 1회 실행하는 연결 점검 — 키 값은 절대 돌려주지 않는다
 *
 * Apps Script 편집기에서 seasonSelfTest 를 고르고 [실행] → 실행 기록을 본다.
 * ------------------------------------------------------------------ */

function seasonSelfTest() {
  const out = { at: formatKstIso_(new Date()), key_set: false, days: null, sun: null };
  const props = PropertiesService.getScriptProperties();
  out.key_set = !!String(props.getProperty(SEASON_KEY_PROP_) || '').trim();
  if (!out.key_set) { Logger.log(JSON.stringify(out, null, 2)); return out; }

  const key = seasonKey_();
  const today = seasonToday_();
  const ym = seasonYmd_(today).slice(0, 6);
  try {
    const got = seasonGet_(SEASON_SPECIAL_OPS_[0].op, { solYear: ym.slice(0, 4), solMonth: seasonPad2_(ym.slice(4, 6)) }, key);
    out.days = { items: seasonItems_(got).length, total: ((got.response || {}).body || {}).totalCount };
  } catch (e) { out.days = { error: String((e && e.message) || e).slice(0, 160) }; }

  try {
    const got = seasonGet_(SEASON_SUN_OP_, { locdate: seasonYmd_(today), location: SEASON_SUN_LOCATION_ }, key);
    const it = seasonItems_(got)[0] || {};
    out.sun = { items: seasonItems_(got).length, sunset: seasonClock_(seasonPick_(it, ['sunset'])) };
  } catch (e) { out.sun = { error: String((e && e.message) || e).slice(0, 160) }; }

  Logger.log(JSON.stringify(out, null, 2));
  return out;
}
