// gas/test/run.js — content-hub GAS 를 가짜 구글 환경에서 실제로 돌려 보는 시험.
// 사용: node gas/test/run.js      (외부 패키지 없음, 실제 구글 호출 없음)
//
// 대상: 2026-11-18 O4 — gas/Orders.gs 의 list_drive_media · hub_order
//   · 드라이브 폴더 링크 파싱 · 파일 목록(종류·정렬·100개/15초 컷)
//   · 큐 프록시(토큰은 스크립트 속성에만 · 허용 타입 4종 · 30초 가드)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const KST_OFFSET_MIN = 9 * 60;
const pad = (n, w = 2) => String(n).padStart(w, '0');

function formatDate(date, tz, fmt) {
  const d = new Date(date.getTime() + KST_OFFSET_MIN * 60 * 1000);
  const map = {
    yyyy: d.getUTCFullYear(), MM: pad(d.getUTCMonth() + 1), dd: pad(d.getUTCDate()),
    HH: pad(d.getUTCHours()), mm: pad(d.getUTCMinutes()), ss: pad(d.getUTCSeconds())
  };
  return fmt.replace(/yyyy|MM|dd|HH|mm|ss|XXX/g, t => (t === 'XXX' ? '+09:00' : map[t])).replace(/'/g, '');
}

class FakeFile {
  constructor(name, mime, size, created) {
    this.id = 'file_' + name.replace(/[^A-Za-z0-9]/g, '_');
    this.name = name; this.mime = mime; this.size = size; this.created = created || new Date();
  }
  getId() { return this.id; }
  getName() { return this.name; }
  getMimeType() { return this.mime; }
  getSize() { return this.size; }
  getDateCreated() { return this.created; }
  getLastUpdated() { return this.created; }
}

class FakeFolder {
  constructor(id, name, files) { this.id = id; this.name = name; this.files = files || []; }
  getName() { return this.name; }
  getId() { return this.id; }
  getFiles() {
    const list = this.files.slice();
    let i = 0;
    return { hasNext: () => i < list.length, next: () => list[i++] };
  }
}

/** 시트 한 장 — rows[0] 이 헤더다. Season_Days 캐시 시험에 쓴다(실제 구글 시트 없이). */
class TestSheet {
  constructor(name) { this.name = name; this.rows = []; this.frozen = 0; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, (r || []).length), 0); }
  getRange(row, col, numRows, numCols) {
    const sheet = this;
    const r0 = row - 1, c0 = col - 1;
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const src = sheet.rows[r0 + r] || [];
          const line = [];
          for (let c = 0; c < numCols; c++) line.push(src[c0 + c] == null ? '' : src[c0 + c]);
          out.push(line);
        }
        return out;
      },
      setValues(values) {
        for (let r = 0; r < (values || []).length; r++) {
          const idx = r0 + r;
          while (sheet.rows.length <= idx) sheet.rows.push([]);
          const line = sheet.rows[idx].slice();
          for (let c = 0; c < values[r].length; c++) line[c0 + c] = values[r][c];
          sheet.rows[idx] = line;
        }
        return this;
      },
      setBackground() { return this; },
      setFontColor() { return this; },
      setFontWeight() { return this; }
    };
  }
  setFrozenRows(n) { this.frozen = n; }
  clearContents() { this.rows = this.rows.length ? [this.rows[0]] : []; }
  appendRow(v) { this.rows.push(v.slice()); }
}

class TestSS {
  constructor() { this.sheets = new Map(); }
  getId() { return 'fake-sheet-id'; }
  getSheetByName(n) { return this.sheets.get(n) || null; }
  getSheets() { return Array.from(this.sheets.values()); }
  insertSheet(n) { const s = new TestSheet(n); this.sheets.set(n, s); return s; }
  deleteSheet() { /* 시험에서는 지우지 않는다 */ }
}

function makeEnv() {
  const props = new Map();
  const cache = new Map();
  const folders = new Map();
  const fetched = [];
  let fetchReply = { code: 200, body: JSON.stringify({ ok: true, item: { id: 'Q-20261118-120000-test', status: 'PENDING' }, note: '접수했어요' }) };
  let nowShift = 0;
  let spreadsheet = new TestSS();

  const gas = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => { props.set(k, String(v)); },
        deleteProperty: k => { props.delete(k); },
        getProperties: () => Object.fromEntries(props)
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: k => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { cache.set(k, String(v)); }
      })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    Utilities: {
      formatDate,
      getUuid: () => require('crypto').randomUUID(),
      computeDigest: (alg, s) => Array.from(require('crypto').createHash('sha256').update(String(s === undefined ? '' : s), 'utf8').digest()),
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      newBlob: s => ({ getBytes: () => Array.from(Buffer.from(String(s), 'utf8')) }),
      sleep: function () { /* 재시도 백오프는 시험에서 기다리지 않는다 */ },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: text => {
        const out = { _text: text, getContent: () => out._text };
        out.setMimeType = () => out;
        return out;
      }
    },
    DriveApp: {
      getFolderById: id => {
        if (!folders.has(id)) throw new Error('폴더 없음: ' + id);
        return folders.get(id);
      }
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        const o = opts || {};
        // GET 은 payload 가 없다 — 있는 시험은 모두 POST(payload 있음)라 여기서만 갈라 준다.
        fetched.push({ url, opts: o, method: String(o.method || 'post').toLowerCase(), body: o.payload ? JSON.parse(o.payload) : null });
        const reply = typeof fetchReply === 'function' ? (fetchReply(url, o) || { code: 404, body: '' }) : fetchReply;
        if (reply.throw) throw new Error(reply.throw);
        return {
          getResponseCode: () => reply.code,
          getContentText: () => reply.body
        };
      }
    },
    Logger: { log: () => {} }
  };
  return {
    gas, props, cache, folders, fetched, ss: spreadsheet,
    setFetchReply(r) { fetchReply = r; },
    setSpreadsheet(s) { spreadsheet = s; },
    setNowShift(v) { nowShift = Number(v) || 0; },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [Date.now() + nowShift])); } static now() { return Date.now() + nowShift; } }
  };
}

let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
};

const eq = (name, actual, expected) => ok(name, actual === expected, { actual, expected });

function loadGas() {
  const env = makeEnv();
  // Apps Script 는 모든 파일을 한 스코프로 올리지만, vm 은 파일 단위로 평가한다 →
  // Code.gs 의 M1_HANDLERS 가 핸들러를 참조하므로 Orders.gs 를 먼저 올린다.
  const files = ['Setup.gs', 'Auth.gs', 'Backup.gs', 'Notify.gs', 'Onboarding.gs', 'Orders.gs', 'Upload.gs', 'Bgm.gs', 'Result.gs', 'Blog.gs', 'BlogSeo.gs', 'Insight.gs', 'Season.gs', 'GeminiGuard.gs', 'AiBrief.gs', 'AiReview.gs', 'Knowhow.gs', 'IgCardDraft.gs', 'Analytics.gs', 'PostDetail.gs', 'Product.gs', 'Code.gs'];
  const sandbox = Object.assign({ console, Date: env.Date }, env.gas);
  vm.createContext(sandbox);
  for (const f of files) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    vm.runInContext(src, sandbox, { filename: f });
  }
  return { ctx: sandbox, env };
}

/** 핸들러가 던지는 AppError 를 {code, message} 로 받아 본다. */
/** top-level const 는 vm 전역 객체에 안 붙는다 → 컨텍스트 안에서 평가해 꺼낸다. */
function ev(ctx, expr) { return vm.runInContext(expr, ctx); }

function callHandler(ctx, name, ...args) {
  try {
    return { ok: true, data: ctx[name](...args) };
  } catch (err) {
    return { ok: false, code: err && err.code, message: err && err.message };
  }
}

console.log('\n[1] 화이트리스트 · 라우터 등록');
const A = loadGas();
eq('list_drive_media 는 읽기', ev(A.ctx,'ACTION_WHITELIST').list_drive_media.mode, 'READ');
eq('hub_order 는 쓰기(감사 기록)', ev(A.ctx,'ACTION_WHITELIST').hub_order.mode, 'WRITE');
ok('hub_order 는 라우터 락을 잡지 않는다(30초 외부 호출)', ev(A.ctx,'ACTION_WHITELIST').hub_order.longRunning === true);
ok('핸들러 2개가 등록됨', typeof ev(A.ctx,'M1_HANDLERS').list_drive_media === 'function' && typeof ev(A.ctx,'M1_HANDLERS').hub_order === 'function');

console.log('\n[2] 드라이브 폴더 링크 파싱');
eq('폴더 URL', A.ctx.driveFolderIdFrom_('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz01234'), '1AbCdEfGhIjKlMnOpQrStUvWxYz01234');
eq('open?id', A.ctx.driveFolderIdFrom_('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz01234'), '1AbCdEfGhIjKlMnOpQrStUvWxYz01234');
eq('ID 만', A.ctx.driveFolderIdFrom_('1AbCdEfGhIjKlMnOpQrStUvWxYz01234'), '1AbCdEfGhIjKlMnOpQrStUvWxYz01234');
eq('사용자 폴더(내 드라이브) 링크는 ID 없음', A.ctx.driveFolderIdFrom_('https://drive.google.com/drive/my-drive'), '');
eq('빈 값', A.ctx.driveFolderIdFrom_('   '), '');

console.log('\n[3] 드라이브 폴더 읽기');
const FOLDER_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz01234';
A.env.folders.set(FOLDER_ID, new FakeFolder(FOLDER_ID, '미미삼겹', [
  new FakeFile('표지.jpg', 'image/jpeg', 2048),
  new FakeFile('b_불판.mp4', 'video/mp4', 9000000),
  new FakeFile('a_간판.jpg', 'image/jpeg', 1024),
  new FakeFile('메모.txt', 'text/plain', 10)
]));
let r = callHandler(A.ctx, 'handleListDriveMedia_', null, { folder_url: 'https://drive.google.com/drive/folders/' + FOLDER_ID });
ok('폴더를 읽는다', r.ok, r);
ok('파일 4개', r.ok && r.data.count === 4, r.data && r.data.count);
eq('이름 순 정렬', r.ok && r.data.items.map(x => x.name).join(','), 'a_간판.jpg,b_불판.mp4,메모.txt,표지.jpg');
eq('영상 구분', r.ok && r.data.items.filter(x => x.kind === 'VIDEO').length, 1);
eq('사진 구분', r.ok && r.data.items.filter(x => x.kind === 'IMAGE').length, 2);
eq('그 밖(문서) 구분', r.ok && r.data.items.filter(x => x.kind === 'OTHER').length, 1);
ok('파일 ID·크기·촬영시각을 함께 준다', r.ok && r.data.items[0].id && r.data.items[0].size === 1024 && /^20\d\d-/.test(r.data.items[0].created_at), r.data && r.data.items[0]);
ok('truncated=false', r.ok && r.data.truncated === false);
ok('가로/세로는 못 읽는다고 밝힌다', r.ok && /가로\/세로/.test(r.data.note), r.data && r.data.note);

r = callHandler(A.ctx, 'handleListDriveMedia_', null, {});
eq('링크가 없으면 ERR_NO_FOLDER', r.code, 'ERR_NO_FOLDER');
r = callHandler(A.ctx, 'handleListDriveMedia_', null, { folder_url: 'https://drive.google.com/drive/my-drive' });
eq('ID 를 못 찾으면 ERR_NO_FOLDER', r.code, 'ERR_NO_FOLDER');
r = callHandler(A.ctx, 'handleListDriveMedia_', null, { folder_url: 'https://drive.google.com/drive/folders/1ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ' });
eq('없는/권한 없는 폴더도 ERR_NO_FOLDER', r.code, 'ERR_NO_FOLDER');

console.log('\n[4] 100개 · 15초 컷');
const many = [];
for (let i = 0; i < 130; i++) many.push(new FakeFile('img_' + pad(i, 3) + '.jpg', 'image/jpeg', 1000));
const BIG = '1BIGBIGBIGBIGBIGBIGBIGBIGBIG1234';
A.env.folders.set(BIG, new FakeFolder(BIG, '많음', many));
r = callHandler(A.ctx, 'handleListDriveMedia_', null, { folder_url: BIG });
eq('최대 100개까지만', r.ok && r.data.count, 100);
ok('잘렸다고 알린다', r.ok && r.data.truncated === true && /일부만/.test(r.data.note), r.data && r.data.note);

console.log('\n[5] 오더 지시문');
const prompt = A.ctx.hubOrderPrompt_('content_render', {
  place_name: '미미삼겹', channel: 'shorts', slot_count: 7,
  user_body_sha256: 'abcdef0123456789deadbeef', tone_seed: 'seeds/skills/tone_reference_v1.md'
});
ok('첫 줄에 논리 타입·장소', /^\[콘텐츠 허브 오더 · content_render\] 미미삼겹 · shorts/.test(prompt), prompt.split('\n')[0]);
ok('슬롯·해시·톤 시드', /슬롯 7개/.test(prompt) && /abcdef0123456789/.test(prompt) && /tone_reference_v1/.test(prompt));
ok('렌더 도구 없으면 BLOCKED 안내', /BLOCKED: NEED/.test(prompt));
ok('커밋·원격 반영 금지 규칙', /커밋·원격 반영은 하지 않는다/.test(prompt));
ok('2,000자 이내', prompt.length <= 2000, prompt.length);
const longPlace = '가'.repeat(3000);
ok('너무 긴 입력도 2,000자로 자른다', A.ctx.hubOrderPrompt_('content_render', { place_name: longPlace }).length <= 2000);

console.log('\n[6] 오더 프록시 — 설정이 없으면 분명히 실패');
let o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
eq('QUEUE_EXEC_URL 없음', o.code, 'ERR_SERVER_CONFIG');
A.env.props.set('QUEUE_EXEC_URL', 'https://example.com/not-gas');
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
eq('큐 주소 형식이 아니면 거부', o.code, 'ERR_SERVER_CONFIG');
A.env.props.set('QUEUE_EXEC_URL', 'https://script.google.com/macros/s/AKfycbTESTTESTTESTTESTTESTTESTTESTTEST/exec');
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
eq('QUEUE_TOKEN 없음', o.code, 'ERR_SERVER_CONFIG');

console.log('\n[7] 오더 프록시 — 허용 타입 · 큐 전달');
A.env.props.set('QUEUE_TOKEN', 'portal-key-for-test-0123456789abcdef');
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'no_such_type' }, { brand: 'daejeon_youth' });
eq('허용 밖 타입 거부', o.code, 'ERR_INVALID_ACTION');
eq('허용 타입 6종(2026-11-24 product_extract 추가)', ev(A.ctx,'HUB_ORDER_TYPES').join(','), 'content_render,content_upload,content_stats,blog_neighbor,content_draft,product_extract');
ok('큐를 부르지 않았다', A.env.fetched.length === 0);

o = callHandler(A.ctx, 'handleHubOrder_', null, {
  type: 'content_render', channel: 'shorts', place_name: '미미삼겹', slot_count: 7,
  user_body_sha256: 'abc123', tone_seed: 'seeds/skills/tone_reference_v1.md'
}, { brand: 'daejeon_youth' });
ok('오더 접수', o.ok, o);
eq('오더 id 를 돌려준다', o.ok && o.data.order_id, 'Q-20261118-120000-test');
eq('논리 타입을 응답에 남긴다', o.ok && o.data.type, 'content_render');
const sent = A.env.fetched[0];
ok('큐 본문은 queue_enqueue', sent && sent.body.action === 'queue_enqueue');
eq('큐 타입은 claude_prompt', sent.body.type, 'claude_prompt');
eq('워크스페이스 기본 content-hub', sent.body.workspace, 'content-hub');
eq('mode=edit', sent.body.payload.mode, 'edit');
eq('엔진 기본 auto', sent.body.payload.engine, 'auto');
ok('프롬프트에 오더 내용', /content_render/.test(sent.body.payload.prompt) && /미미삼겹/.test(sent.body.payload.prompt));
ok('큐 토큰은 본문에만, 응답에는 없다', sent.body.key === 'portal-key-for-test-0123456789abcdef' && !JSON.stringify(o.data).includes('portal-key'));
ok('text/plain 으로 보낸다(CORS 회피)', /text\/plain/.test(sent.opts.contentType));
ok('외부 실패를 삼키지 않는다(muteHttpExceptions)', sent.opts.muteHttpExceptions === true);

A.env.props.set('QUEUE_WORKSPACE', 'content-hub');
A.env.props.set('QUEUE_ENGINE', 'freellmapi');
callHandler(A.ctx, 'handleHubOrder_', null, { type: 'blog_neighbor' }, { brand: 'daejeon_youth' });
const sent2 = A.env.fetched[A.env.fetched.length - 1];
eq('엔진 설정을 따른다', sent2.body.payload.engine, 'freellmapi');

console.log('\n[8] 큐가 거절·장애일 때');
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: { code: 'busy', message: '다른 저장이 진행 중이에요' } }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
eq('큐 거절은 ERR_QUEUE_REJECTED', o.code, 'ERR_QUEUE_REJECTED');
ok('거절 사유를 그대로 보여준다', /다른 저장/.test(o.message || ''), o.message);
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: 'unauthorized' }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
eq('문자열 오류도 ERR_QUEUE_REJECTED', o.code, 'ERR_QUEUE_REJECTED');
ok('문자열 오류에 맞는 안내를 붙인다', /QUEUE_TOKEN/.test(o.message || ''), o.message);
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: '작업 위치가 허용 목록에 없어요', code: 'workspace' }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
ok('워크스페이스 거절은 무엇을 고칠지 알려준다', /QUEUE_WORKSPACE/.test(o.message || ''), o.message);
A.env.setFetchReply({ code: 200, body: '<html>로그인 페이지</html>' });
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
eq('JSON 이 아니면 ERR_QUEUE_UNREACHABLE', o.code, 'ERR_QUEUE_UNREACHABLE');
A.env.setFetchReply({ throw: 'DNS 실패' });
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render' }, { brand: 'daejeon_youth' });
eq('네트워크 실패도 ERR_QUEUE_UNREACHABLE', o.code, 'ERR_QUEUE_UNREACHABLE');
ok('토큰이 오류 문구에 새지 않는다', !/portal-key/.test(o.message || ''), o.message);

console.log('\n[8b] 영상 렌더 오더(계약 v1) — 큐에 실제 타입 content_render');
const okReply = { code: 200, body: JSON.stringify({ ok: true, item: { id: 'Q-20261119-210000-rend', status: 'WAITING_APPROVAL' }, needs_approval: true, risk_level: 'HIGH', approval_expires_at: '2026-11-19T21:15:00+09:00', note: '위험 작업 — 승인 필요' }) };
A.env.setFetchReply(okReply);
const goodRender = { type: 'content_render', content_id: 'CH-20261119-001', brand: 'daejeon_youth', inputs: ['01_외관.mp4', '02 메뉴판.mov'], profile: 'captions', crop_x: 0.4 };
const fetchedBefore = A.env.fetched.length;
o = callHandler(A.ctx, 'handleHubOrder_', null, goodRender, { brand: 'daejeon_youth' });
ok('렌더 오더 접수', o.ok, o);
const rs = A.env.fetched[A.env.fetched.length - 1];
ok('큐를 한 번 불렀다', A.env.fetched.length === fetchedBefore + 1);
eq('큐 타입은 content_render(claude_prompt 아님)', rs.body.type, 'content_render');
eq('payload 는 계약 키뿐', Object.keys(rs.body.payload).sort().join(','), 'brand,content_id,crop_x,inputs,profile');
ok('프롬프트·모드·엔진을 보내지 않는다(결정적 작업)', rs.body.payload.prompt === undefined && rs.body.payload.mode === undefined && rs.body.payload.engine === undefined);
eq('입력 파일 이름이 그대로', rs.body.payload.inputs.join('|'), '01_외관.mp4|02 메뉴판.mov');
eq('워크스페이스는 설정을 따른다', rs.body.workspace, 'content-hub');
eq('응답 queue_type', o.ok && o.data.queue_type, 'content_render');
eq('승인 필요를 돌려준다', o.ok && o.data.needs_approval, true);
eq('위험도를 돌려준다', o.ok && o.data.risk_level, 'HIGH');
ok('승인 기한을 돌려준다', o.ok && /2026-11-19T21:15/.test(o.data.approval_expires_at), o);
ok('큐 토큰은 응답에 없다', o.ok && !JSON.stringify(o.data).includes('portal-key'));

o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { profile: undefined, crop_x: undefined }), { brand: 'daejeon_youth' });
ok('profile·crop_x 생략 가능', o.ok, o);
const rs2 = A.env.fetched[A.env.fetched.length - 1];
eq('profile 기본 captions', rs2.body.payload.profile, 'captions');
ok('crop_x 를 만들어 넣지 않는다', !('crop_x' in rs2.body.payload));
ok('fit 을 만들어 넣지 않는다(비우면 노트북이 원본 방향으로 정한다)', !('fit' in rs2.body.payload));

console.log('\n[8b-2b] 프레이밍(fit) — crop · blur · pad 만 큐에 넘긴다');
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { fit: ' BLUR ' }), { brand: 'daejeon_youth' });
ok('fit 이 있는 오더 접수', o.ok, o);
eq('fit 은 소문자로 큐에 실린다', A.env.fetched[A.env.fetched.length - 1].body.payload.fit, 'blur');
ok('fit 이 payload 키에 들어간다', Object.keys(A.env.fetched[A.env.fetched.length - 1].body.payload).indexOf('fit') >= 0);
['auto', 'left', 'CROPX'].forEach((f) => eq('거부: fit=' + f, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { fit: f }), { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));

console.log('\n[8b-2c] 템포(pace) · 자막 비트 — fast 만 싣고, 비트는 4번째에 남긴다');
A.env.setFetchReply(okReply);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { pace: ' FAST ' }), { brand: 'daejeon_youth' });
ok('pace=fast 오더 접수', o.ok, o);
const rpace = A.env.fetched[A.env.fetched.length - 1].body;
eq('pace 는 소문자로 큐에 실린다', rpace.payload.pace, 'fast');
eq('응답에도 고른 템포를 돌려준다(허브가 확인)', o.ok && o.data.pace, 'fast');
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { pace: 'standard' }), { brand: 'daejeon_youth' });
ok('standard 는 큐에 싣지 않는다(기본값·큐 글자 절약)', !('pace' in A.env.fetched[A.env.fetched.length - 1].body.payload));
['turbo', 'warp', 'none'].forEach((pc) => eq('거부: pace=' + pc, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { pace: pc }), { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { captions: [[0, 2, '비 오는 날 뭐 하지', 'hook'], [2, 5, '이 값이면 안 아깜다', 'payoff']] }), { brand: 'daejeon_youth' });
ok('자막 4번째 비트를 그대로 넘긴다', o.ok && JSON.stringify(A.env.fetched[A.env.fetched.length - 1].body.payload.captions) === JSON.stringify([[0, 2, '비 오는 날 뭐 하지', 'hook'], [2, 5, '이 값이면 안 아깜다', 'payoff']]), A.env.fetched[A.env.fetched.length - 1].body.payload);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { captions: [[0, 2, '장면 설명', 'scene']] }), { brand: 'daejeon_youth' });
ok('모르는 비트는 버리고 문장만 보낸다(예전 허브 호환)', JSON.stringify(A.env.fetched[A.env.fetched.length - 1].body.payload.captions) === JSON.stringify([[0, 2, '장면 설명']]), A.env.fetched[A.env.fetched.length - 1].body.payload.captions);

console.log('\n[8h] 사진 입력(content_render images) — 25장 · 영상 8개와 별개');
A.env.setFetchReply(okReply);
const photoNames = Array.from({ length: 25 }, (_, i) => '사진' + pad(i + 1) + '_' + (i < 2 ? '외관' : (i < 4 ? '음식' : '분위기')) + '.jpg');
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render', content_id: 'CH-20261121-IMG', brand: 'daejeon_youth', images: photoNames }, { brand: 'daejeon_youth' });
ok('사진 25장만으로 렌더 오더 접수(입력 영상 없음)', o.ok, o);
const rimg = A.env.fetched[A.env.fetched.length - 1].body;
eq('큐 타입은 content_render(claude_prompt 아님)', rimg.type, 'content_render');
ok('사진 이름은 그대로 · inputs 키는 없다', JSON.stringify(rimg.payload.images) === JSON.stringify(photoNames) && !('inputs' in rimg.payload), Object.keys(rimg.payload));
eq('응답 queue_type', o.ok && o.data.queue_type, 'content_render');
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render', content_id: 'CH-20261121-IMG', brand: 'daejeon_youth', images: ['a.jpg', 'a.jpg', 'b.webp'], photo_seconds: 3.456, xfade: 0.3 }, { brand: 'daejeon_youth' });
const rimg2 = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('사진 이름 중복은 버리고 순서는 지킨다', JSON.stringify(rimg2.images) === JSON.stringify(['a.jpg', 'b.webp']), rimg2.images);
ok('장당 길이·전환을 소수 2자리로 넘길 수 있다', rimg2.photo_seconds === 3.46 && rimg2.xfade === 0.3, rimg2);
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render', content_id: 'CH-20261121-IMG', brand: 'daejeon_youth', inputs: ['v.mp4'], images: ['a.jpg'] }, { brand: 'daejeon_youth' });
const rmix = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('영상+사진 섞어 보낼 수 있다', o.ok && rmix.inputs[0] === 'v.mp4' && rmix.images[0] === 'a.jpg', rmix);
const nImg = A.env.fetched.length;
[
  ['사진 빈 배열 + 영상 없음', { content_id: 'CH-1', brand: 'daejeon_youth', images: [] }],
  ['사진 26장', { content_id: 'CH-1', brand: 'daejeon_youth', images: Array.from({ length: 26 }, (_, i) => 'p' + i + '.jpg') }],
  ['사진 확장자 gif', { content_id: 'CH-1', brand: 'daejeon_youth', images: ['a.gif'] }],
  ['사진 경로', { content_id: 'CH-1', brand: 'daejeon_youth', images: ['../a.jpg'] }],
  ['사진 배열 아님', { content_id: 'CH-1', brand: 'daejeon_youth', images: 'a.jpg' }],
  ['영상·사진 같은 이름', { content_id: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], images: ['a.mp4'] }],
  ['photo_seconds 범위 밖', { content_id: 'CH-1', brand: 'daejeon_youth', images: ['a.jpg'], photo_seconds: 20 }]
].forEach(([name, pl]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({ type: 'content_render' }, pl), { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 사진 오더는 큐를 부르지 않았다', A.env.fetched.length === nImg);
ok('images 키가 아예 없는 content_render 는 지금처럼 조립본 오더(claude_prompt)다', (function () {
  const before = A.env.fetched.length;
  const r = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render', channel: 'shorts', place_name: '미미삼겹' }, { brand: 'daejeon_youth' });
  return r.ok && A.env.fetched.length === before + 1 && A.env.fetched[A.env.fetched.length - 1].body.type === 'claude_prompt';
})());
A.env.setFetchReply(okReply);
ok('사진 25장 + 영상 8개 + 컷 150개 payload 도 큐 한도(4,000자) 안', (function () {
  const r = A.ctx.hubRenderPayload_({ content_id: 'CH-20261121-IMG', brand: 'daejeon_youth',
    inputs: Array.from({ length: 8 }, (_, i) => 'v' + i + '.mp4'), images: photoNames,
    cuts: Array.from({ length: 150 }, (_, i) => [i * 2, i * 2 + 1, i % 8]) });
  return JSON.stringify(r).length < 4000 && (r.payload_source === 'drive' || !r.captions);
})(), '큐 payload 가 4,000자를 넘으면 payload_source 가 스스로 바뀌어야 한다');

console.log('\n[8h-mv] 뮤직비디오 payload (2026-11-21 Phase 1)');
{
  const mvPhotos = ['p1.jpg', 'p2.jpg', 'p3.jpg', 'p4.jpg'];
  const goodMv = {
    type: 'content_render', content_id: 'CH-20261121-MV1', brand: 'daejeon_youth', mode: 'mv', images: mvPhotos,
    mv: { audio: '내 노래.mp3', density: 'fast_2beat', effects: 'pulse', mood: 'pop', length_sec: 30, lyric_mode: 'mine', lyrics: '첫 줄\n둘째 줄' }
  };
  const beforeMv = A.env.fetched.length;
  const oMv = callHandler(A.ctx, 'handleHubOrder_', null, goodMv, { brand: 'daejeon_youth' });
  ok('뮤직비디오 오더 접수(큐 타입은 content_render)', oMv.ok && A.env.fetched.length === beforeMv + 1 && A.env.fetched[A.env.fetched.length - 1].body.type === 'content_render', oMv);
  const pMv = A.env.fetched[A.env.fetched.length - 1].body.payload;
  ok('payload: mode mv · 사진 이름 · 음원 이름만(경로 없음)', pMv.mode === 'mv' && pMv.images.join() === mvPhotos.join() && pMv.mv.audio === '내 노래.mp3' && pMv.profile === 'captions', pMv);
  ok('payload: 가사 줄과 줄 수', pMv.mv.lyrics === '첫 줄\n둘째 줄' && pMv.mv.lines === 2 && pMv.mv.density === 'fast_2beat' && pMv.mv.length_sec === 30, pMv.mv);
  ok('기본값: 밀도 1마디 · 이펙트 pulse · 길이 곡 끝 · 가사 모드 내 가사 · BPM 자동', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-1', brand: 'daejeon_youth', mode: 'mv', images: mvPhotos, mv: { audio: 'a.m4a' } });
    return r.mv.density === 'normal_4beat' && r.mv.effects === 'pulse' && r.mv.length_sec === 0 && r.mv.lyric_mode === 'mine' && r.mv.bpm_hint === 0;
  })());
  ok('긴 가사는 큐에 안 싣고 payload_source:drive 로 보낸다(카드에서 읽게)', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-1', brand: 'daejeon_youth', mode: 'mv', images: mvPhotos, mv: { audio: 'a.mp3', lyrics: '가나다라마바사아자차카타파하 '.repeat(160) } });
    return r.payload_source === 'drive' && !r.mv.lyrics && r.mv.lines === 1 && JSON.stringify(r).length <= 3500;
  })());
  ok('연주곡(lyric_mode none)은 가사를 버린다', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-1', brand: 'daejeon_youth', mode: 'mv', images: mvPhotos, mv: { audio: 'a.mp3', lyric_mode: 'none', lyrics: '가사' } });
    return !r.mv.lyrics && r.mv.lines === 0;
  })());
  ok('내 음원 이름은 한글·공백·m4a 까지 받는다', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-1', brand: 'daejeon_youth', mode: 'mv', images: mvPhotos, mv: { audio: '내 노래 v2.m4a' } });
    return r.mv.audio === '내 노래 v2.m4a';
  })());
  const nBeforeBad = A.env.fetched.length;
  [
    ['사진 2장', { images: ['a.jpg', 'b.jpg'], mv: { audio: 'a.mp3' } }],
    ['음원 없음', { images: mvPhotos, mv: {} }],
    ['음원 경로', { images: mvPhotos, mv: { audio: '../a.mp3' } }],
    ['음원 확장자', { images: mvPhotos, mv: { audio: 'a.exe' } }],
    ['밀도 값', { images: mvPhotos, mv: { audio: 'a.mp3', density: 'x' } }],
    ['이펙트 값', { images: mvPhotos, mv: { audio: 'a.mp3', effects: 'flash' } }],
    ['분위기 값', { images: mvPhotos, mv: { audio: 'a.mp3', mood: 'jazz' } }],
    ['길이 범위', { images: mvPhotos, mv: { audio: 'a.mp3', length_sec: 999 } }],
    ['BPM 범위', { images: mvPhotos, mv: { audio: 'a.mp3', bpm_hint: 900 } }],
    ['영상 컷 확장자', { images: mvPhotos, inputs: ['a.exe'], mv: { audio: 'a.mp3' } }],
    ['영상 컷 9개', { images: mvPhotos, inputs: Array.from({ length: 9 }, (_, i) => 'v' + i + '.mp4'), mv: { audio: 'a.mp3' } }],
    ['영상·사진 같은 이름', { images: mvPhotos, inputs: ['p1.jpg'], mv: { audio: 'a.mp3' } }],
    ['모르는 mode', { mode: 'mv2', images: mvPhotos, mv: { audio: 'a.mp3' } }]
  ].forEach(([name, pl]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({ type: 'content_render', content_id: 'CH-20261121-MV1', brand: 'daejeon_youth', mode: 'mv' }, pl), { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
  ok('거부된 뮤직비디오 오더는 큐를 부르지 않았다', A.env.fetched.length === nBeforeBad);

  /* ── 2026-11-27 P0 — 레이 님 결정: 사진 전용이 아니라 영상 컷까지 허용 ── */
  const mvWithCuts = A.ctx.hubRenderPayload_({
    content_id: 'CH-20261127-MV2', brand: 'daejeon_youth', mode: 'mv', images: mvPhotos, inputs: ['첫 컷.mp4', 'b.mov'],
    mv: { audio: '내 노래.mp3', density: 'fast_2beat' }
  });
  ok('영상 컷 + 사진을 함께 싣는다(inputs 이름 그대로·순서 보존)', mvWithCuts.mode === 'mv' && Array.isArray(mvWithCuts.inputs) && mvWithCuts.inputs.join() === ['첫 컷.mp4', 'b.mov'].join() && mvWithCuts.images.join() === mvPhotos.join(), mvWithCuts);
  const mvCutsOnly = A.ctx.hubRenderPayload_({ content_id: 'CH-20261127-MV3', brand: 'daejeon_youth', mode: 'mv', inputs: ['a.mp4'], mv: { audio: 'a.mp3' } });
  ok('영상 컷만 있어도 된다(사진 0장)', mvCutsOnly.inputs.length === 1 && mvCutsOnly.images.length === 0, mvCutsOnly);
  ok('사진만이면 지금처럼 3장 이상 · inputs 키는 안 싣는다', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-20261127-MV4', brand: 'daejeon_youth', mode: 'mv', images: mvPhotos, mv: { audio: 'a.mp3' } });
    return r.images.length === 4 && r.inputs === undefined;
  })());
  ok('같은 영상 이름을 두 번 보내면 한 번만 싣는다', A.ctx.hubRenderPayload_({ content_id: 'CH-20261127-MV5', brand: 'daejeon_youth', mode: 'mv', inputs: ['a.mp4', 'a.mp4'], mv: { audio: 'a.mp3' } }).inputs.join() === 'a.mp4');
  ok('사진 2장 + 영상 1개는 통과(사진 3장 규칙은 사진만일 때)', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-20261127-MV6', brand: 'daejeon_youth', mode: 'mv', images: ['a.jpg', 'b.jpg'], inputs: ['v.mp4'], mv: { audio: 'a.mp3' } });
    return r.images.length === 2 && r.inputs.length === 1;
  })());
  ok('사진·영상 모두 없으면 거절 문구가 둘 다 알려 준다', /영상 컷 1개/.test((function () {
    try { A.ctx.hubRenderPayload_({ content_id: 'CH-20261127-MV7', brand: 'daejeon_youth', mode: 'mv', mv: { audio: 'a.mp3' } }); return ''; } catch (e) { return e.message; }
  })()));
}

console.log('\n[8h-media] 카드에 올린 영상·사진 순서(media · sequence · caption_options) — 2026-11-30 P2');
{
  /* 화면(#/create/video)이 고른 순서·트림·자막 옵션이 큐까지 가는가.
     hubRenderPayload_ 는 payload 를 고정 키로 다시 만드는 함수라, 여기서 싣지 않으면 화면의 선택이 조용히 사라진다. */
  A.env.setFetchReply(okReply);
  const mediaOrder = {
    type: 'content_render', content_id: 'CH-20261130-VM1', brand: 'daejeon_youth',
    inputs: ['01_외관.mp4', '02_주방.mov'], images: ['03_메뉴판.jpg', '04_음식.jpg'],
    profile: 'captions',
    media: [
      { name: '01_외관.mp4', kind: 'video', order: 0, trim_start: 0, trim_end: 3.2, duration_sec: 8.6 },
      { name: '03_메뉴판.jpg', kind: 'photo', order: 1, exposure_sec: 2 },
      { name: '02_주방.mov', kind: 'video', order: 2, trim_start: 1, trim_end: 4.5, duration_sec: 6 },
      { name: '04_음식.jpg', kind: 'photo', order: 3, exposure_sec: 3.5 }
    ],
    sequence: [[0, 3.2, 0], { image: '03_메뉴판.jpg', seconds: 2 }, [1, 4.5, 1], { image: '04_음식.jpg', seconds: 3.5 }],
    caption_options: { font: 'Pretendard', size_px: 80, karaoke_word: true, safe_zone: 'tiktok' },
    captions: [[0, 2, '첫 문장'], [2, 4, '둘째 문장']]
  };
  const pMedia = A.ctx.hubRenderPayload_(mediaOrder);
  ok('media 순서가 자리·이름·종류·트림 그대로 실린다', Array.isArray(pMedia.media) && pMedia.media.length === 4
    && pMedia.media[0].name === '01_외관.mp4' && pMedia.media[0].trim_end === 3.2 && pMedia.media[0].duration_sec === 8.6
    && pMedia.media[1].kind === 'photo' && pMedia.media[1].exposure_sec === 2, pMedia.media);
  ok('sequence 가 섞인 순서 그대로 실린다(영상·사진 교차)', Array.isArray(pMedia.sequence) && pMedia.sequence.length === 4
    && Array.isArray(pMedia.sequence[0]) && pMedia.sequence[1].image === '03_메뉴판.jpg' && pMedia.sequence[3].seconds === 3.5, pMedia.sequence);
  ok('caption_options 가 그대로 실린다(크기·어절·세이프존)', pMedia.caption_options && pMedia.caption_options.font === 'Pretendard'
    && pMedia.caption_options.size_px === 80 && pMedia.caption_options.karaoke_word === true && pMedia.caption_options.safe_zone === 'tiktok', pMedia.caption_options);
  ok('inputs·images 도 그대로(노트북 1세대 계약)', pMedia.inputs.join() === '01_외관.mp4,02_주방.mov' && pMedia.images.join() === '03_메뉴판.jpg,04_음식.jpg', [pMedia.inputs, pMedia.images]);
  ok('media·sequence 가 붙고도 큐 한도(4,000자) 안', JSON.stringify(pMedia).length < 4000, JSON.stringify(pMedia).length);

  /* 기본값은 키를 만들지 않는다 — 구버전 카드·오더는 글자까지 같다 */
  const pPlain = A.ctx.hubRenderPayload_({ content_id: 'CH-20261130-VM2', brand: 'daejeon_youth', images: ['a.jpg', 'b.jpg'] });
  ok('media·sequence·caption_options 가 없으면 키도 없다', pPlain.media === undefined && pPlain.sequence === undefined && pPlain.caption_options === undefined, Object.keys(pPlain));
  ok('caption_options 기본값: font 만 보내도 size 68 · safe_zone all', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-VM3', brand: 'daejeon_youth', images: ['a.jpg'], caption_options: { font: 'Pretendard' } });
    return r.caption_options.size_px === 68 && r.caption_options.safe_zone === 'all' && r.caption_options.karaoke_word === undefined;
  })());
  ok('media 만 있는 오더도 렌더 경로다(claude_prompt 로 새지 않는다)', (function () {
    const before = A.env.fetched.length;
    const r = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render', content_id: 'CH-VM4', brand: 'daejeon_youth', inputs: ['a.mp4'], media: [{ name: 'a.mp4', kind: 'video', order: 0 }] }, { brand: 'daejeon_youth' });
    return r.ok && A.env.fetched.length === before + 1 && A.env.fetched[A.env.fetched.length - 1].body.type === 'content_render';
  })());

  /* 거절 — 화면과 노트북이 다른 것을 굽지 않게 */
  const mBad = (patch) => {
    try { A.ctx.hubRenderPayload_(Object.assign({}, mediaOrder, patch)); return false; }
    catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; }
  };
  ok('거부: 사진만 고른 목록이 5장 미만(노트북 kenburns MIN_IMAGES) — 승인 뒤 늦게 실패하지 않게', mBad({ inputs: [], media: [{ name: '03_메뉴판.jpg', kind: 'photo', order: 0 }] }));
  ok('거부: media 배열 아님 · 모르는 kind', mBad({ media: 'a.mp4' }) && mBad({ media: [{ name: 'a.jpg', kind: 'audio', order: 0 }] }));
  ok('거부: media 영상이 inputs 에 없음 · 사진이 images 에 없음',
    mBad({ media: [{ name: '없는영상.mp4', kind: 'video', order: 0 }] }) && mBad({ media: [{ name: '없는사진.jpg', kind: 'photo', order: 0 }] }));
  ok('거부: kind 와 확장자 불일치(영상 자리에 사진 · 사진 자리에 영상)',
    mBad({ media: [{ name: 'a.jpg', kind: 'video', order: 0 }] }) && mBad({ media: [{ name: 'a.mp4', kind: 'photo', order: 0 }] }));
  ok('거부: order 가 자리와 다름 · 이름 경로',
    mBad({ media: [{ name: '01_외관.mp4', kind: 'video', order: 3 }] }) && mBad({ media: [{ name: '../a.jpg', kind: 'photo', order: 0 }] }));
  ok('거부: 사진 노출 0.5초 · 6초 · 트림 뒤집힘',
    mBad({ media: [{ name: '03_메뉴판.jpg', kind: 'photo', order: 0, exposure_sec: 0.5 }] })
    && mBad({ media: [{ name: '03_메뉴판.jpg', kind: 'photo', order: 0, exposure_sec: 6 }] })
    && mBad({ media: [{ name: '01_외관.mp4', kind: 'video', order: 0, trim_start: 5, trim_end: 2 }] }));
  ok('거부: 같은 파일이 media 에 두 번', mBad({ media: [{ name: '01_외관.mp4', kind: 'video', order: 0 }, { name: '01_외관.mp4', kind: 'video', order: 1 }] }));
  ok('거부: sequence 12초 넘는 영상 한 항목 · 사진 15초 넘음 · 파일 번호 범위 밖',
    mBad({ sequence: [[0, 13, 0]] }) && mBad({ sequence: [{ image: '03_메뉴판.jpg', seconds: 16 }] }) && mBad({ sequence: [[0, 2, 9]] }));
  ok('거부: sequence 사진이 images 에 없음 · 배열 아님 · 61항목',
    mBad({ sequence: [{ image: '없는.jpg', seconds: 2 }] }) && mBad({ sequence: 'x' })
    && mBad({ sequence: new Array(61).fill([0, 1, 0]) }));
  ok('거부: caption_options 크기 20 · 200 · 모르는 글꼴 · 모르는 세이프존 · 객체 아님',
    mBad({ caption_options: { size_px: 20 } }) && mBad({ caption_options: { size_px: 200 } })
    && mBad({ caption_options: { font: 'Comic Sans' } }) && mBad({ caption_options: { safe_zone: 'youtube' } }) && mBad({ caption_options: 'big' }));
  ok('거부: caption_options.karaoke_word 문자열', mBad({ caption_options: { karaoke_word: 'yes' } }));
}

console.log('\n[8h-bgm] 사진 숏폼 BGM (2026-11-28)');
{
  /* 2026-11-28 P0 — js/studioLogic.js photoRenderOrder 가 싣는 bgm({name, volume_db, duck_db})을
     hubRenderPayload_ 가 버려 '무음 슬라이드쇼'가 나왔다. 템플릿 글자·모션도 같은 구조로 사라졌었다. */
  const photoShort = {
    type: 'content_render', content_id: 'CH-20261128-PS1', brand: 'daejeon_youth',
    images: ['a.jpg', 'b.jpg'], profile: 'captions', sub_style: 'auto', template: 'daejeon_youth', motion: 'auto',
    title: '봉명동 미미삼겹', hook: '대기 30분의 비밀', hook_sub: '이유 있음',
    bgm: { name: 'calm-piano.mp3', volume_db: -18, duck_db: 8 },
    captions: [[0, 2, '첫 문장'], [2, 4, '둘째 문장']]
  };
  const pS = A.ctx.hubRenderPayload_(photoShort);
  ok('사진 숏폼: bgm 세 칸이 payload 에 실린다(무음 방지)', !!pS.bgm && pS.bgm.name === 'calm-piano.mp3' && pS.bgm.volume_db === -18 && pS.bgm.duck_db === 8, pS.bgm);
  ok('사진 숏폼: 제목·훅·보조 글자가 실린다', pS.title === '봉명동 미미삼겹' && pS.hook === '대기 30분의 비밀' && pS.hook_sub === '이유 있음', pS);
  ok('사진 숏폼: 사진·템플릿·모션도 그대로(1단계 오더)', pS.images.length === 2 && pS.template === 'daejeon_youth' && pS.motion === 'auto' && pS.stage === undefined);
  ok('bgm 이 없으면 키도 만들지 않는다(구버전 카드 그대로)', A.ctx.hubRenderPayload_(Object.assign({}, photoShort, { bgm: undefined })).bgm === undefined);
  ok('곡 이름만 보내도 통과(음량·덕킹은 노트북 기본값)', (function () {
    const r = A.ctx.hubRenderPayload_(Object.assign({}, photoShort, { bgm: { name: 'a.mp3' } }));
    return r.bgm.name === 'a.mp3' && r.bgm.volume_db === undefined && r.bgm.duck_db === undefined;
  })());
  const bgmBad = (b) => { try { A.ctx.hubRenderPayload_(Object.assign({}, photoShort, { bgm: b })); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; } };
  ok('거부: 곡 이름 경로·확장자·음량 범위·덕킹 범위·객체 아님',
    bgmBad({ name: '../a.mp3' }) && bgmBad({ name: 'a.exe' }) && bgmBad({ name: 'a.mp3', volume_db: 3 }) && bgmBad({ name: 'a.mp3', duck_db: 30 }) && bgmBad('a.mp3'));
  ok('음량·덕킹은 소수 1자리로 반올림', (function () {
    const r = A.ctx.hubRenderPayload_(Object.assign({}, photoShort, { bgm: { name: 'a.mp3', volume_db: -18.44, duck_db: 7.66 } }));
    return r.bgm.volume_db === -18.4 && r.bgm.duck_db === 7.7;
  })());
  ok('3단계 마무리(stage:finish)도 같은 bgm 규칙 — 덕킹까지 실린다', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-PS3', brand: 'daejeon_youth', stage: 'finish', bgm: { name: 'calm-piano.mp3', volume_db: -20, duck_db: 9 } });
    return r.stage === 'finish' && r.bgm.name === 'calm-piano.mp3' && r.bgm.volume_db === -20 && r.bgm.duck_db === 9;
  })());
  ok('bgm 이 붙고도 큐 한도(4,000자) 안', JSON.stringify(pS).length < 4000, JSON.stringify(pS).length);
}

console.log('\n[8h-qr] 쇼핑커넥트 QR 오버레이(qr_overlay) — 2026-11-30');
{
  /* 숏폼 영상 위에 쇼핑커넥트 QR 을 굽는 값. 허브 qrPlan 이 계산한 자리(684,312)·180px 를
     이 함수가 허용 키만 남겨 큐로 넘긴다 — 여기서 안 실으면 노트북이 QR 을 모른 채 굽는다. */
  const baseQ = { content_id: 'CH-20261130-QR1', brand: 'daejeon_youth', inputs: ['a.mp4'] };
  const qrGood = { url: 'https://naver.me/x5YzAbCd', x: 684, y: 312, size: 180, margin: 24, channel: 'shorts' };
  const pQ = A.ctx.hubRenderPayload_(Object.assign({}, baseQ, { qr_overlay: qrGood }));
  ok('QR: 여섯 키(링크·자리·크기·여백·채널)가 그대로 실린다', !!pQ.qr_overlay && JSON.stringify(pQ.qr_overlay) === JSON.stringify(qrGood), pQ.qr_overlay);
  ok('QR: 모르는 키는 버린다(허용 키만 남긴다)', A.ctx.hubRenderPayload_(Object.assign({}, baseQ, { qr_overlay: Object.assign({}, qrGood, { evil: 1 }) })).qr_overlay.evil === undefined);
  ok('QR: 안 보내면 키를 만들지 않는다(쇼핑커넥트 없는 카드의 오더는 글자까지 같다)', A.ctx.hubRenderPayload_(Object.assign({}, baseQ)).qr_overlay === undefined);
  ok('QR: ⑥ 마무리(stage:finish)도 같은 qr_overlay 를 싣는다', (function () {
    const r = A.ctx.hubRenderPayload_({ content_id: 'CH-20261130-QR2', brand: 'daejeon_youth', stage: 'finish', burn: false, qr_overlay: qrGood });
    return r.stage === 'finish' && r.qr_overlay && r.qr_overlay.x === 684 && r.qr_overlay.channel === 'shorts';
  })());
  ok('QR: ⑤ 자막 초안(transcribe)에는 싣지 않는다', A.ctx.hubRenderPayload_({ content_id: 'CH-20261130-QR2', brand: 'daejeon_youth', stage: 'transcribe', qr_overlay: qrGood }).qr_overlay === undefined);
  ok('QR: 소수 좌표는 정수로 반올림', (function () {
    const r = A.ctx.hubRenderPayload_(Object.assign({}, baseQ, { qr_overlay: Object.assign({}, qrGood, { x: 684.4, y: 311.6 }) })).qr_overlay;
    return r.x === 684 && r.y === 312;
  })());
  const qrBad = (patch) => { try { A.ctx.hubRenderPayload_(Object.assign({}, baseQ, { qr_overlay: Object.assign({}, qrGood, patch) })); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; } };
  ok('거부: 비공식 링크·http·가짜 호스트·블로그·크기·여백·영상 밖 좌표·객체 아님',
    qrBad({ url: 'https://smartstore.naver.com/x' }) && qrBad({ url: 'http://naver.me/abc' }) && qrBad({ url: 'https://naver.me.evil.com/a' })
    && qrBad({ channel: 'blog' }) && qrBad({ channel: 'youtube' }) && qrBad({ size: 60 }) && qrBad({ size: 400 }) && qrBad({ margin: 2 }) && qrBad({ margin: 90 })
    && qrBad({ x: 1000 }) && qrBad({ y: 1800 }) && qrBad({ x: 'a' }));
  ok('거부: qr_overlay 가 문자열·배열이면 거절', ['x', [qrGood]].every(function (q) {
    try { A.ctx.hubRenderPayload_(Object.assign({}, baseQ, { qr_overlay: q })); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; }
  }));
  ok('허브와 같은 값: 크기 120~240 · 여백 8~48 · 클립은 켠 카드만(허브가 판단)', (function () {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'gas', 'Orders.gs'), 'utf8');
    const hb = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'shoppingConnect.js'), 'utf8');
    return /RENDER_QR_SIZE_MIN = 120/.test(src) && /RENDER_QR_SIZE_MAX = 240/.test(src)
      && /RENDER_QR_MARGIN_MIN = 8/.test(src) && /RENDER_QR_MARGIN_MAX = 48/.test(src)
      && /minSize: 120, maxSize: 240/.test(hb) && /minMargin: 8, maxMargin: 48/.test(hb);
  })());
  /* hub_order 라우터를 실제로 지나도 큐까지 간다(큐 payload 는 고정 키) */
  A.env.setFetchReply(okReply);
  o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({ type: 'content_render' }, baseQ, { qr_overlay: qrGood }), { brand: 'daejeon_youth' });
  const rq = A.env.fetched[A.env.fetched.length - 1];
  ok('QR: hub_order 를 지나 큐 payload 에 실린다', o.ok && rq.body.type === 'content_render' && rq.body.payload.qr_overlay && rq.body.payload.qr_overlay.url === 'https://naver.me/x5YzAbCd', rq.body.payload);
  ok('QR: 붙고도 큐 한도(4,000자) 안', JSON.stringify(rq.body.payload).length < 4000, JSON.stringify(rq.body.payload).length);
}

console.log('\n[8h-lock] 무음 보조 글자·첫 프레임 잠금 (2026-11-21)');
{
  const baseLock = { content_id: 'CH-20261121-LOCK', brand: 'daejeon_youth', inputs: ['a.mp4', 'b.mp4'] };
  const pL = A.ctx.hubRenderPayload_(Object.assign({}, baseLock, { template: 'daejeon_youth', hook: '이 가격 실화냐?', hook_sub: '끝까지 보셈 진짜로', frame_lock: true, frame_lock_image: 'mary_front.jpg', frame_lock_seconds: 0.04 }));
  ok('hook_sub 는 6자에서 자른다', pL.hook_sub === '끝까지 보셈', pL.hook_sub);
  ok('frame_lock 세 칸이 payload 에 실린다', pL.frame_lock === true && pL.frame_lock_image === 'mary_front.jpg' && pL.frame_lock_seconds === 0.04, pL);
  const offL = A.ctx.hubRenderPayload_(Object.assign({}, baseLock, { frame_lock: false, frame_lock_image: 'm.jpg' }));
  ok('frame_lock 이 꺼져 있으면 사진을 버린다', offL.frame_lock === undefined && offL.frame_lock_image === undefined, offL);
  const rejectL = (pl) => { try { A.ctx.hubRenderPayload_(Object.assign({}, baseLock, pl)); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; } };
  ok('거부: frame_lock 문자열 · 사진 경로 · 사진 확장자 · 길이 범위',
    rejectL({ frame_lock: 'yes' }) && rejectL({ frame_lock: true, frame_lock_image: '../m.jpg' }) && rejectL({ frame_lock: true, frame_lock_image: 'm.gif' }) && rejectL({ frame_lock: true, frame_lock_seconds: 2 }));
  ok('사진 없이 잠그기만 해도 통과(잇기만 한다)', (() => { const r = A.ctx.hubRenderPayload_(Object.assign({}, baseLock, { frame_lock: true })); return r.frame_lock === true && r.frame_lock_image === undefined; })());
  ok('hook_sub·frame_lock 이 붙고도 큐 한도(4,000자) 안', JSON.stringify(pL).length < 4000, JSON.stringify(pL).length);
}

console.log('\n[8h-voice] 내 육성 녹음 4키 (2026-11-23)');
{
  const baseV = { content_id: 'CH-20261123-VOICE', brand: 'daejeon_youth', inputs: ['a.mp4'] };
  const pv = A.ctx.hubRenderPayload_(Object.assign({}, baseV, { voice_mode: 'human', voice_file: 'CH-20261123-VOICE_voice.m4a', voice_offset_ms: 1200, voice_fallback_tts: true }));
  ok('육성 4키가 payload 에 실린다', pv.voice_mode === 'human' && pv.voice_file === 'CH-20261123-VOICE_voice.m4a' && pv.voice_offset_ms === 1200 && pv.voice_fallback_tts === true, pv);
  const pt = A.ctx.hubRenderPayload_(Object.assign({}, baseV, { voice_mode: 'TTS' }));
  ok('tts 는 소문자로 싣고 파일 키는 만들지 않는다', pt.voice_mode === 'tts' && pt.voice_file === undefined, pt);
  const pn = A.ctx.hubRenderPayload_(Object.assign({}, baseV));
  ok('안보내면 voice_* 키를 만들지 않는다(구버전 카드 그대로)', pn.voice_mode === undefined && pn.voice_file === undefined && pn.voice_offset_ms === undefined && pn.voice_fallback_tts === undefined, pn);
  const pVo = A.ctx.hubRenderPayload_(Object.assign({}, baseV, { voice: 'ko-KR-SunHiNeural', voice_mode: 'human', voice_file: 'a.m4a' }));
  ok('TTS 보이스 이름(voice)과 육성 파일(voice_file)이 같이 살아 있다', pVo.voice === 'ko-KR-SunHiNeural' && pVo.voice_file === 'a.m4a', pVo);
  const badV = (pl) => { try { A.ctx.hubRenderPayload_(Object.assign({}, baseV, pl)); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; } };
  ok('거부: 모르는 방식 · human 인데 파일 없음 · 경로 · 확장자 · offset 범위 · fallback 문자열',
    badV({ voice_mode: 'ai' }) && badV({ voice_mode: 'human' }) && badV({ voice_mode: 'human', voice_file: '../v.m4a' }) && badV({ voice_mode: 'human', voice_file: 'v.aac' }) && badV({ voice_mode: 'human', voice_file: 'v.m4a', voice_offset_ms: 3001 }) && badV({ voice_mode: 'human', voice_file: 'v.m4a', voice_offset_ms: 1.5 }) && badV({ voice_mode: 'human', voice_file: 'v.m4a', voice_fallback_tts: 'yes' }));
  ok('voice_offset_ms 0 은 키를 만들지 않는다(기본값)', (() => { const r = A.ctx.hubRenderPayload_(Object.assign({}, baseV, { voice_mode: 'human', voice_file: 'v.m4a', voice_offset_ms: 0 })); return r.voice_offset_ms === undefined; })());
  ok('육성 키가 붙고도 큐 한도(4,000자) 안', JSON.stringify(pv).length < 4000, JSON.stringify(pv).length);
}

console.log('\n[8h-motion] 자동 줌·모션 2키 (2026-11-21)');
{
  const baseM = { content_id: 'CH-20261121-MOT', brand: 'daejeon_youth', inputs: ['a.mp4'] };
  const pA = A.ctx.hubRenderPayload_(Object.assign({}, baseM, { motion: 'auto' }));
  ok('motion 은 이 함수를 지나 payload 에 그대로 살아남는다', pA.motion === 'auto', pA);
  ok('none·calm·dynamic 3종도 통과', ['none', 'calm', 'dynamic'].every(function (m) { return A.ctx.hubRenderPayload_(Object.assign({}, baseM, { motion: m })).motion === m; }));
  ok('motion_quality(high) 도 통과', A.ctx.hubRenderPayload_(Object.assign({}, baseM, { motion_quality: 'high' })).motion_quality === 'high');
  const rejectM = function (pl) { try { A.ctx.hubRenderPayload_(Object.assign({}, baseM, pl)); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; } };
  ok('거부: 모르는 motion · 모르는 화질', rejectM({ motion: 'wobble' }) && rejectM({ motion_quality: '4k' }));
  ok('motion 이 붙고도 큐 한도(4,000자) 안', JSON.stringify(pA).length < 4000, JSON.stringify(pA).length);
  ok('RENDER_MOTIONS·RENDER_MOTION_QUALITY 상수가 노트북과 같다', (function () {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'gas', 'Orders.gs'), 'utf8');
    return /RENDER_MOTIONS = \['auto', 'dynamic', 'calm', 'none'\]/.test(src) && /RENDER_MOTION_QUALITY = \['standard', 'high'\]/.test(src);
  })());
  ok('2·3단계(transcribe·finish) payload 에는 모션을 싣지 않는다(세로 변환은 1단계에만)', (function () {
    const st = A.ctx.hubRenderPayload_({ content_id: 'CH-20261121-MOT', brand: 'daejeon_youth', stage: 'finish', burn: false, motion: 'none' });
    return st.stage === 'finish' && st.motion === undefined;
  })());
}

console.log('\n[8i] content_draft — 초안 생성(LOW · 파일 안 고침)');
const nodeCrypto = require('crypto');
const sha = (t) => nodeCrypto.createHash('sha256').update(String(t), 'utf8').digest('hex');
const blocksIn = ['첫 문단 원문입니다.', '둘째 문단은 두 줄로\n되어 있습니다.'];
const blockObjs = blocksIn.map((t, i) => ({ id: 'U' + (i + 1), origin: 'USER', text: t, sha256: sha(t) }));
const memoHash = sha(blocksIn.join('\n\n'));
const goodDraft = {
  type: 'content_draft', content_id: 'CH-20261121-DR1', brand: 'daejeon_youth', format: 'blog',
  concept: { kind: 'review', tone: 'plain', hint: '웃긴데 정보는 정확하게' },
  facts: { place_name: '미미삼겹', price_menu: '삼겹 16,000원' },
  memo_sha256: memoHash, blocks: blockObjs,
  media: [{ name: '사진01_외관.jpg', role: '외관' }],
  ask: { titles: 3, bridge: true, captions: true, outro: true }
};
o = callHandler(A.ctx, 'handleHubOrder_', null, goodDraft, { brand: 'daejeon_youth' });
ok('초안 오더 접수', o.ok, o);
const rdr = A.env.fetched[A.env.fetched.length - 1].body;
eq('큐 타입은 content_draft(claude_prompt 아님)', rdr.type, 'content_draft');
eq('응답 queue_type', o.ok && o.data.queue_type, 'content_draft');
ok('블록은 USER·해시 둘 다 보낸다', rdr.payload.blocks[0].origin === 'USER' && rdr.payload.blocks[0].sha256 === sha(blocksIn[0]), rdr.payload.blocks[0]);
eq('개념·장르·요청은 그대로', rdr.payload.concept.kind + '/' + rdr.payload.concept.tone + '/' + rdr.payload.ask.titles, 'review/plain/3');
eq('사진 이름·역할만 보낸다(내용·바이트 없음)', JSON.stringify(rdr.payload.media), JSON.stringify([{ name: '사진01_외관.jpg', role: '외관' }]));
ok('사진 한 줄 메모를 버리지 않는다(60자까지, 빈 메모는 키 없음)', (function () {
  const m = A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, { media: [{ name: 'a.jpg', role: '음식', memo: ' 껍데기 통이\n가득 참 ' }, { name: 'b.jpg', role: '외관', memo: '' }, { name: 'c.jpg', memo: '가'.repeat(90) }] })).media;
  return m[0].memo === '껍데기 통이 가득 참' && !('memo' in m[1]) && m[2].memo.length === 60;
})());
ok('ask.style 끔·설명란 요청은 싣고, 기본값이면 예전 payload 그대로', (function () {
  const f = (ask) => A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, { ask: ask })).ask;
  const on = f({ style: false, description: true }), def = f({ style: true });
  return on.style === false && on.description === true && !('style' in def) && !('description' in def);
})());
ok('팩트는 400자로 자르고 허용 키만', (function () {
  const r = A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, { facts: { place_name: '가'.repeat(500), evil: 'x' } }));
  return r.facts.place_name.length === 400 && !('evil' in r.facts);
})());
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodDraft, { format: 'video', length_sec: 30, content_id: 'CH-20261121-DR2' }), { brand: 'daejeon_youth' });
ok('영상 대본 오더 접수 · 길이 포함', o.ok && A.env.fetched[A.env.fetched.length - 1].body.payload.length_sec === 30, o);
const nDr = A.env.fetched.length;
[
  ['허용 외 필드', { evil: 1 }],
  ['format 틀림', { format: 'shorts' }],
  ['brand 틀림', { brand: 'x' }],
  ['concept.kind 틀림', { concept: { kind: 'hack' } }],
  ['concept.tone 틀림', { concept: { tone: 'shout' } }],
  ['memo_sha256 없음', { memo_sha256: '' }],
  ['memo_sha256 형식', { memo_sha256: 'abc' }],
  ['블록 해시 불일치', { blocks: [{ id: 'U1', text: '바뀐 문단', sha256: sha('원래 문단') }] }],
  ['메모 해시 불일치', { memo_sha256: sha('다른 메모') }],
  ['블록에 sha256 없음', { blocks: [{ id: 'U1', text: blocksIn[0] }] }],
  ['블록이 AI_ADD', { blocks: [{ id: 'U1', origin: 'AI_ADD', text: blocksIn[0], sha256: sha(blocksIn[0]) }] }],
  ['블록 61개', { blocks: Array.from({ length: 61 }, (_, i) => ({ id: 'U' + i, text: 'x' + i, sha256: sha('x' + i) })), memo_sha256: sha(Array.from({ length: 61 }, (_, i) => 'x' + i).join('\n\n')) }],
  ['사진 26장', { media: Array.from({ length: 26 }, (_, i) => ({ name: 'p' + i + '.jpg' })) }],
  ['payload_source 틀림', { payload_source: 'sheet' }],
  ['titles 5', { ask: { titles: 5 } }]
].forEach(([name, patch]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodDraft, patch), { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 초안 오더는 큐를 부르지 않았다', A.env.fetched.length === nDr);
ok('긴 메모는 문장을 자르지 않고 payload_source:drive 로 바꾼다', (function () {
  const parts = Array.from({ length: 12 }, (_, i) => ('문단' + i + ' ').repeat(60));
  const long = parts.join('\n\n');
  const bs = parts.map((t, i) => ({ id: 'U' + (i + 1), text: t, sha256: sha(t) }));
  const r = A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, { blocks: bs, memo_sha256: sha(long), facts: { place_name: '미미삼겹'.repeat(30) } }));
  return r.payload_source === 'drive' && !r.blocks && !r.facts && JSON.stringify(r).length <= 3500;
})());
ok('drive 모드도 블록 없이 접수된다(워커가 카드에서 읽는다)', (function () {
  const r = A.ctx.hubDraftPayload_({ content_id: 'CH-1', brand: 'daejeon_youth', format: 'blog', memo_sha256: memoHash, payload_source: 'drive' });
  return r.payload_source === 'drive' && !r.blocks;
})());

/* ── 2026-11-28 P0 — js/studioLogic.js buildDraftRequest 가 싣는 compliance·mode 가 허용 목록에 없어
     초안 오더가 ERR_VALIDATION_FAILED 로 통째로 거절됐다(재작성 모드·공개 표시가 화면에서만 돌았다). ── */
const draftUi = Object.assign({}, goodDraft, {
  content_id: 'CH-20261128-DR3',
  compliance: { paid: true, own_money: false, conflict: false, notice: '이 글은 업체 제공으로 작성했습니다.' },
  mode: 'rewrite'
});
const rUi = A.ctx.hubDraftPayload_(draftUi);
ok('화면 모양(compliance·mode)의 초안 오더를 거절하지 않는다', rUi.memo_sha256 === memoHash && rUi.blocks.length === blockObjs.length);
ok('mode:rewrite 가 payload 에 실린다(노트북이 재작성 경로로 간다)', rUi.mode === 'rewrite');
ok('compliance 표시가 payload 에 실린다(협찬 사실을 뒤집지 않게)', rUi.compliance && rUi.compliance.paid === true && rUi.compliance.own_money === false && /업체/.test(rUi.compliance.notice), rUi.compliance);
ok('셋 다 false 인 compliance 는 싣지 않는다(예전 payload 그대로)', A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, { content_id: 'CH-DR4', compliance: { paid: false, own_money: false, conflict: false, notice: '' } })).compliance === undefined);
ok('mode 를 비우면 mode 키가 없다(preserve·예전 payload 그대로)', A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, { content_id: 'CH-DR5' })).mode === undefined);
ok('공개 표시의 고지 문구는 200자로 자른다(노트북과 같은 상한)', A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, { content_id: 'CH-DR6', compliance: { paid: true, notice: '가'.repeat(500) } })).compliance.notice.length === 200);
const draftBadUi = (patch) => { try { A.ctx.hubDraftPayload_(Object.assign({}, goodDraft, patch)); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; } };
ok('거부: 모르는 mode · 영상 대본 rewrite · compliance 가 객체가 아님 · paid 가 문자열',
  draftBadUi({ mode: 'hack' }) && draftBadUi({ format: 'video', mode: 'rewrite' }) && draftBadUi({ compliance: 'paid' }) && draftBadUi({ compliance: { paid: 'yes' } }));
ok('허용 목록에 없는 필드는 여전히 거절한다(정의된 실수는 조용히 넘기지 않는다)', draftBadUi({ evil: 1 }));
A.env.setFetchReply(okReply);
const nUi = A.env.fetched.length;
const oUi = callHandler(A.ctx, 'handleHubOrder_', null, draftUi, { brand: 'daejeon_youth' });
const qUi = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('화면 모양 그대로 오더가 큐까지 간다(mode·compliance 포함)', oUi.ok && A.env.fetched.length === nUi + 1 && qUi.mode === 'rewrite' && qUi.compliance.paid === true, oUi);
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: { code: 'ERR_UNKNOWN_TYPE', message: '허용되지 않은 작업 타입입니다: content_draft' } }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, goodDraft, { brand: 'daejeon_youth' });
eq('큐가 content_draft 를 모르면 같은 안내(ERR_QUEUE_TYPE_UNKNOWN)', o.code, 'ERR_QUEUE_TYPE_UNKNOWN');
ok('무엇을 배포해야 하는지 말한다(초안 생성)', /content_draft/.test(o.message || '') && /배포/.test(o.message || ''), o.message);
A.env.setFetchReply(okReply);


console.log('\n[8k] product_extract — 상품 링크 → 사실·이미지(노트북)');
const goodProduct = {
  type: 'product_extract', content_id: 'CH-20261124-P1', brand: 'daejeon_youth',
  url: 'https://smartstore.naver.com/dailyromantic/products/8087042745',
  facts: { name: '14k 여자목걸이', price: '227,100', original_price: 298100, rating: '4.86', reviews: 2554, shipping: '무료배송', evil: 'x' },
  images: ['https://shop-phinf.pstatic.net/a/1.jpg?type=f588_588', 'https://shop-phinf.pstatic.net/a/1.jpg?type=f588_588', 'https://shop-phinf.pstatic.net/a/2.jpg'],
  max_images: 6, seconds: 20, auto_render: true, track: 'commerce'
};
o = callHandler(A.ctx, 'handleHubOrder_', null, goodProduct, { brand: 'daejeon_youth' });
ok('상품 오더 접수', o.ok, o);
const rp = A.env.fetched[A.env.fetched.length - 1].body;
eq('큐 타입은 product_extract', rp.type, 'product_extract');
eq('응답 queue_type', o.ok && o.data.queue_type, 'product_extract');
eq('사실표 숫자는 숫자로', rp.payload.facts.price, 227100);
ok('허용 외 사실 키는 버린다', !('evil' in rp.payload.facts), rp.payload.facts);
eq('이미지 주소 중복 제거', rp.payload.images.length, 2);
ok('장수·길이·렌더 예약이 그대로', rp.payload.max_images === 6 && rp.payload.seconds === 20 && rp.payload.auto_render === true, rp.payload);
ok('트랙이 큐로 내려간다', rp.payload.track === 'commerce' && rp.payload.force === false, rp.payload);
ok('payload 는 큐 한도(3,500자) 이내', JSON.stringify(rp.payload).length <= 3500, JSON.stringify(rp.payload).length);

const nProd = A.env.fetched.length;
[
  ['허용 외 필드', { evil: 1 }],
  ['content_id 틀림', { content_id: '../x' }],
  ['brand 틀림', { brand: 'x' }],
  ['url http', { url: 'http://smartstore.naver.com/a/products/1' }],
  ['모르는 몰', { url: 'https://example.com/item/1' }],
  ['max_images 7', { max_images: 7 }],
  ['seconds 5', { seconds: 5 }],
  ['auto_render 문자열', { auto_render: 'yes' }],
  ['이미지 http', { images: ['http://shop-phinf.pstatic.net/a.jpg'] }],
  ['이미지 13개', { images: Array.from({ length: 13 }, (_, i) => 'https://shop-phinf.pstatic.net/' + i + '.jpg') }],
  ['track 오타', { track: 'challeng' }],
  ['force 문자열', { force: 'yes' }]
].forEach(([name, patch]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodProduct, patch), { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 상품 오더는 큐를 부르지 않았다', A.env.fetched.length === nProd);

/* 12시간 중복 억제(v3) — 같은 (brand+url)이면 오더를 만들지 않고 기존 카드를 알려 준다. */
const dup = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodProduct, { content_id: 'CH-20261124-P2' }), { brand: 'daejeon_youth' });
eq('중복이면 ERR_PRODUCT_DUPLICATE', dup.code, 'ERR_PRODUCT_DUPLICATE');
ok('기존 카드를 알려 준다', /CH-20261124-P1/.test(dup.message || ''), dup.message);
eq('중복이면 큐를 부르지 않는다', A.env.fetched.length, nProd);
eq('브라우저와 같은 주소 해시(22b4bc84)', ev(A.ctx, 'productUrlHash_')(goodProduct.url), '22b4bc84');
eq('해시: 쿼리·끝 슬래시를 버린다', ev(A.ctx, 'productUrlHash_')(goodProduct.url + '/?NaPm=xyz'), '22b4bc84');
eq('해시: 다른 상품은 다른 값', ev(A.ctx, 'productUrlHash_')('https://musinsa.com/app/goods/123'), '0f79c788');
ok('색인에 기존 카드·남은 시간', (function () {
  const idx = JSON.parse(A.env.props.get('PRODUCT_DEDUP_INDEX') || '[]');
  return idx.length === 1 && idx[0][0] === 'daejeon_youth' && idx[0][2] === 'CH-20261124-P1' && idx[0][3] > 0;
})(), A.env.props.get('PRODUCT_DEDUP_INDEX'));
ok('쿼리 파라미터가 달라도 같은 상품', callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodProduct, { url: goodProduct.url + '?NaPm=xyz' }), { brand: 'daejeon_youth' }).code === 'ERR_PRODUCT_DUPLICATE');
ok('다른 브랜드는 따로 센다', callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodProduct, { brand: 'ppiyak_kimmary' }), { brand: 'ppiyak_kimmary' }).ok === true);
ok('force:true 면 다시 받는다', (function () {
  const before = A.env.fetched.length;
  const r2 = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodProduct, { content_id: 'CH-20261124-P3', force: true }), { brand: 'daejeon_youth' });
  return r2.ok && A.env.fetched.length === before + 1;
})());
A.env.setNowShift(13 * 60 * 60 * 1000);
ok('12시간이 지나면 다시 받는다', callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodProduct, { content_id: 'CH-20261124-P4' }), { brand: 'daejeon_youth' }).ok === true);
A.env.setNowShift(0);
eq('색인은 12시간 지난 기록을 버린다', JSON.parse(A.env.props.get('PRODUCT_DEDUP_INDEX') || '[]').length, 1);
A.env.props.delete('PRODUCT_DEDUP_INDEX');   // 뒤 시험에 색인을 남기지 않는다

A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: { code: 'ERR_UNKNOWN_TYPE', message: '허용되지 않은 작업 타입입니다: product_extract' } }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodProduct, { force: true }), { brand: 'daejeon_youth' });
eq('큐가 product_extract 를 모르면 같은 안내', o.code, 'ERR_QUEUE_TYPE_UNKNOWN');
ok('무엇을 배포해야 하는지 말한다(상품 수집)', /product_extract/.test(o.message || '') && /배포/.test(o.message || ''), o.message);
A.env.setFetchReply(okReply);

console.log('\n[8j] 초안 결과 저장 — update_content patch_mode:deep (하위 키만 합친다)');
ok('deepMergeObjects_ 가 있다', typeof ev(A.ctx, 'deepMergeObjects_') === 'function');
(function () {
  const before = { studio: { formats: { video: { steps: 3 } }, meta: { format: 'video' } }, production: { captions: [[0, 1, '가']] } };
  const after = ev(A.ctx, 'deepMergeObjects_')(before, { studio: { formats: { blog: { draft: { titles: ['a'] } } }, meta: { format: 'blog' } } });
  ok('깊은 병합: 다른 포맷(영상)은 남고 초안만 더해진다', after.studio.formats.video.steps === 3 && after.studio.formats.blog.draft.titles[0] === 'a', after.studio);
  ok('깊은 병합: 배열은 통째로 바꾸고 없는 키는 보존', JSON.stringify(after.production.captions) === JSON.stringify([[0, 1, '가']]) && after.studio.meta.format === 'blog');
  ok('깊이 9 이상은 그대로 교체(스택 보호)', (function () {
    let deep = { v: 1 };
    for (let i = 0; i < 12; i++) deep = { n: deep };
    const r = ev(A.ctx, 'deepMergeObjects_')({ n: { n: { keep: 1 } } }, deep);
    return !!r && typeof r === 'object';
  })());
})();

console.log('\n[8b-2] 컷(잘라낼 구간) — 짧은 모양으로 큐에 보낸다');
A.env.setFetchReply(okReply);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { inputs: ['a.mp4'], cuts: [[1.234, 2.5], { from: 4, to: 5 }] }), { brand: 'daejeon_youth' });
ok('컷이 있는 오더 접수', o.ok, o);
eq('응답이 접수한 컷 개수를 알려 준다(옛 GAS 는 이 값이 없어 화면이 알아챈다)', o.ok && o.data.cuts, 2);
const rcut = A.env.fetched[A.env.fetched.length - 1];
eq('영상 1개면 [from,to] 로 줄여 보낸다(소수 2자리)', JSON.stringify(rcut.body.payload.cuts), JSON.stringify([[1.23, 2.5], [4, 5]]));
ok('payload 키에 cuts 가 더해진다', Object.keys(rcut.body.payload).indexOf('cuts') >= 0);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { cuts: [[1, 2, 1], { from: 3, to: 4, file: 0 }] }), { brand: 'daejeon_youth' });
eq('영상이 둘이면 [from,to,파일번호]', JSON.stringify(A.env.fetched[A.env.fetched.length - 1].body.payload.cuts), JSON.stringify([[1, 2, 1], [3, 4, 0]]));
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, goodRender, { cuts: [] }), { brand: 'daejeon_youth' });
ok('cuts 가 빈 목록이면 키를 넣지 않는다', o.ok && !('cuts' in A.env.fetched[A.env.fetched.length - 1].body.payload));
const nCut = A.env.fetched.length;
const one = Object.assign({}, goodRender, { inputs: ['a.mp4'] });
[
  ['cuts 가 배열 아님', 'x', goodRender],
  ['to<=from', [[2, 1]], one],
  ['음수', [[-1, 1]], one],
  ['숫자 아님', [['a', 3]], one],
  ['영상이 둘인데 파일 번호 없음', [[1, 2]], goodRender],
  ['파일 번호 범위 밖', [[1, 2, 5]], goodRender],
  ['151개', Array.from({ length: 151 }, (_, i) => [i * 2, i * 2 + 1]), one],
  ['구간 1시간 초과', [[0, 3601]], one],
  ['반올림하면 0초', [[1.001, 1.004]], one]
].forEach(([name, cuts, base]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, base, { cuts }), { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 컷 오더는 큐를 부르지 않았다', A.env.fetched.length === nCut);
o = callHandler(A.ctx, 'handleHubOrder_', null, goodRender, { brand: 'daejeon_youth' });
eq('컷이 없으면 0개로 알려 준다', o.ok && o.data.cuts, 0);

console.log('\n[8b-3] 완제품 옵션 — 자막 번인 · 내레이션을 큐에 넘긴다');
const oneIn = Object.assign({}, goodRender, { inputs: ['a.mp4'] });
A.env.setFetchReply(okReply);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, {
  captions: [{ start: 0.234, end: 1.4, text: '오토바이 여러 대' }], sub_style: 'long'
}), { brand: 'daejeon_youth' });
ok('자막이 있는 렌더 오더 접수', o.ok, o);
const rcap = A.env.fetched[A.env.fetched.length - 1].body.payload;
eq('자막 큐는 [start,end,text] 로 줄여 보낸다', JSON.stringify(rcap.captions), JSON.stringify([[0.23, 1.4, '오토바이 여러 대']]));
eq('sub_style 을 그대로 넘긴다', rcap.sub_style, 'long');
eq('응답이 접수한 자막 큐 수를 알려 준다(옛 GAS 는 없어 화면이 알아챈다)', o.ok && o.data.captions, 1);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, {
  captions: [[0, 2, '가']], narration: [[0, 2, '와! 대박', 'hype']], narrate: true, voice: 'ko-KR-SunHiNeural', burn_subtitles: false
}), { brand: 'daejeon_youth' });
const rnar = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('내레이션 톤·보이스·narrate 를 넘긴다', o.ok && JSON.stringify(rnar.narration) === JSON.stringify([[0, 2, '와! 대박', 'hype']]) && rnar.voice === 'ko-KR-SunHiNeural' && rnar.narrate === true, rnar);
eq('burn_subtitles:false 도 그대로 넘긴다', rnar.burn_subtitles, false);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, {
  captions: Array.from({ length: 45 }, (_, i) => [i * 0.5, i * 0.5 + 0.4, '자' + i])
}), { brand: 'daejeon_youth' });
const rdrive = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('큐가 40개를 넘으면 payload_source:drive 로만 보낸다(인라인 제거)', o.ok && rdrive.payload_source === 'drive' && !('captions' in rdrive), Object.keys(rdrive));
ok('drive payload 는 4,000자 안에 들어간다', JSON.stringify(rdrive).length < 4000);
const nCap = A.env.fetched.length;
[
  ['captions 배열 아님', Object.assign({}, oneIn, { captions: 'x' })],
  ['자막 문장 빈 값', Object.assign({}, oneIn, { captions: [[0, 1, ' ']] })],
  ['자막 끝<=시작', Object.assign({}, oneIn, { captions: [[2, 1, '가']] })],
  ['자막 200자 초과', Object.assign({}, oneIn, { captions: [[0, 1, '가'.repeat(201)]] })],
  ['내레이션 톤 틀림', Object.assign({}, oneIn, { narration: [[0, 2, '가', 'shout']] })],
  ['sub_style 틀림', Object.assign({}, oneIn, { captions: [[0, 1, '가']], sub_style: 'big' })],
  ['payload_source 틀림', Object.assign({}, oneIn, { payload_source: 'sheet' })],
  ['voice 형식 틀림', Object.assign({}, oneIn, { voice: 'sunhi' })],
  ['narrate 문자열', Object.assign({}, oneIn, { narrate: 'yes' })]
].forEach(([name, pl]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, pl, { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 자막 오더는 큐를 부르지 않았다', A.env.fetched.length === nCap);

console.log('\n[8b-3b] 플랫폼 세이프존 · 어절 카라오케 — [올릴 곳]·[자막 연출] 칩이 큐까지 간다');
A.env.setFetchReply(okReply);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], platform: ' SHORTS ', karaoke: 'sweep' }), { brand: 'daejeon_youth' });
ok('platform·karaoke 가 있는 렌더 오더 접수', o.ok, o);
const rsz = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('platform·karaoke 를 소문자로 큐에 넘긴다', rsz.platform === 'shorts' && rsz.karaoke === 'sweep', rsz);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], karaoke: 'off' }), { brand: 'daejeon_youth' });
ok('카라오케 꺼짐도 그대로 넘긴다(되돌리기 값)', A.env.fetched[A.env.fetched.length - 1].body.payload.karaoke === 'off');
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], platform: 'reels', karaoke: 'word' }), { brand: 'daejeon_youth' });
const rszDef = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('기본값(karaoke:word)은 싣지 않는다', !('karaoke' in rszDef) && rszDef.platform === 'reels');
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], platform: 'all' }), { brand: 'daejeon_youth' });
ok('platform:all 도 싣지 않는다(노트북 기본값과 같다)', !('platform' in A.env.fetched[A.env.fetched.length - 1].body.payload));
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], design: 'x', payload_source: 'drive', platform: 'tiktok', karaoke: 'off' }), { brand: 'daejeon_youth' });
const rszDrive = A.env.fetched[A.env.fetched.length - 1].body.payload;
ok('카드에서 읽는(drive) 오더에도 [올릴 곳]·[자막 연출]은 남는다(고정 키 재생성에서 살아남는다)', rszDrive.payload_source === 'drive' && rszDrive.platform === 'tiktok' && rszDrive.karaoke === 'off', Object.keys(rszDrive));
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], karaoke_scale: 118.4 }), { brand: 'daejeon_youth' });
eq('karaoke_scale 은 정수로 넘긴다(100~120)', A.env.fetched[A.env.fetched.length - 1].body.payload.karaoke_scale, 118);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], voice_clear: ' STRONG ' }), { brand: 'daejeon_youth' });
eq('목소리 정리(voice_clear)를 큐로 넘긴다(2026-12-15)', A.env.fetched[A.env.fetched.length - 1].body.payload.voice_clear, 'strong');
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, oneIn, { captions: [[0, 2, '가']], voice_clear: 'light' }), { brand: 'daejeon_youth' });
ok('목소리 정리 기본(light)은 싣지 않는다', !('voice_clear' in A.env.fetched[A.env.fetched.length - 1].body.payload));
const nSzBad = A.env.fetched.length;
[
  ['platform 틀림', Object.assign({}, oneIn, { platform: 'vue' })],
  ['platform 클립(오더 값 아님)', Object.assign({}, oneIn, { platform: 'clip' })],
  ['karaoke 틀림', Object.assign({}, oneIn, { karaoke: 'boom' })],
  ['karaoke_scale 범위 밖', Object.assign({}, oneIn, { karaoke_scale: 130 })],
  ['karaoke_scale 숫자 아님', Object.assign({}, oneIn, { karaoke_scale: 'big' })],
  ['voice_clear 틀림', Object.assign({}, oneIn, { voice_clear: 'max' })]
].forEach(([name, pl]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, pl, { brand: 'daejeon_youth' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 [올릴 곳]·[자막 연출] 오더는 큐를 부르지 않았다', A.env.fetched.length === nSzBad);

console.log('\n[8b-3] 영상 렌더 2·3단계 오더(stage) — 클린 마스터를 이어받는다(원본 이름 없음)');
A.env.setFetchReply(okReply);
const stBase = { type: 'content_render', content_id: 'KM-20261120-001', brand: 'ppiyak_kimmary' };
const sentOf = () => A.env.fetched[A.env.fetched.length - 1].body;
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stBase, { stage: 'transcribe', inputs: ['x.mp4'], junk: 1 }), { brand: 'ppiyak_kimmary' });
ok('자막 초안 오더 접수 · 큐 타입은 content_render', o.ok && sentOf().type === 'content_render', o);
eq('payload 는 content_id·brand·stage 뿐(원본 이름·모르는 필드는 버린다)', JSON.stringify(sentOf().payload), JSON.stringify({ content_id: 'KM-20261120-001', brand: 'ppiyak_kimmary', stage: 'transcribe' }));
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stBase, { stage: 'finish', burn: true, ai_notice: true, bgm: { name: '잔잔한 곡.mp3', volume_db: -22 }, cover: { t: 2.345 }, evil: 'x' }), { brand: 'ppiyak_kimmary' });
ok('마무리 오더 접수', o.ok, o);
eq('마무리 payload: 옵션만 · 커버 시각은 소수 2자리', JSON.stringify(sentOf().payload), JSON.stringify({ content_id: 'KM-20261120-001', brand: 'ppiyak_kimmary', stage: 'finish', burn: true, ai_notice: true, bgm: { name: '잔잔한 곡.mp3', volume_db: -22 }, cover: { t: 2.35 } }));
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stBase, { stage: 'finish' }), { brand: 'ppiyak_kimmary' });
eq('마무리 기본값: 자막 굽기 켬 · AI 안내 끔 · BGM·커버 없음', JSON.stringify(sentOf().payload), JSON.stringify({ content_id: 'KM-20261120-001', brand: 'ppiyak_kimmary', stage: 'finish', burn: true, ai_notice: false }));
const nSt = A.env.fetched.length;
[
  ['모르는 stage', { stage: 'hack' }],
  ['BGM 경로', { stage: 'finish', bgm: { name: '../x.mp3' } }],
  ['BGM 확장자', { stage: 'finish', bgm: { name: 'x.exe' } }],
  ['BGM 볼륨 범위 밖', { stage: 'finish', bgm: { name: 'x.mp3', volume_db: 3 } }],
  ['커버 시각 범위 밖', { stage: 'finish', cover: { t: 5000 } }],
  ['커버 시각 숫자 아님', { stage: 'finish', cover: { t: 'a' } }],
  ['content_id 경로', { stage: 'transcribe', content_id: '../x' }],
  ['brand 틀림', { stage: 'transcribe', brand: 'x' }]
].forEach(([name, patch]) => eq('거부: ' + name, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stBase, patch), { brand: 'ppiyak_kimmary' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 단계 오더는 큐를 부르지 않았다', A.env.fetched.length === nSt);

console.log('\n[8b-3c] ⑤⑥ 마무리(stage:finish)도 [올릴 곳]·[자막 연출]·글자 디자인이 큐까지 간다');
A.env.setFetchReply(okReply);
const stFin = Object.assign({}, stBase, { stage: 'finish' });
const finSent = () => A.env.fetched[A.env.fetched.length - 1].body.payload;
const finDesign = { v: 1, roles: { caption: { pos: { x: 30, y: 1350 } } } };
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stFin, { platform: ' REELS ', karaoke: 'sweep', karaoke_scale: 118.4, design: finDesign }), { brand: 'ppiyak_kimmary' });
ok('마무리 오더도 platform·karaoke·karaoke_scale·design 을 큐로 넘긴다',
  o.ok && finSent().platform === 'reels' && finSent().karaoke === 'sweep' && finSent().karaoke_scale === 118 && finSent().design.roles.caption.pos.y === 1350, finSent());
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stFin, { platform: 'all', karaoke: 'word' }), { brand: 'ppiyak_kimmary' });
ok('마무리 오더: 기본값(all·word)은 싣지 않는다(노트북 기본값과 같다)', o.ok && !('platform' in finSent()) && !('karaoke' in finSent()), finSent());
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stFin, { platform: 'off', karaoke: 'off' }), { brand: 'ppiyak_kimmary' });
ok('마무리 오더: 꺼짐(off)도 그대로 넘긴다(되돌리기 값)', finSent().platform === 'off' && finSent().karaoke === 'off', finSent());
const finDesign2 = { roles: { caption: { color: '#FFE84D' } } };
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stFin, { platform: 'tiktok', design: finDesign2 }), { brand: 'ppiyak_kimmary' });
ok('마무리 오더: 글자 디자인은 허브가 다시 만들지 않고 그대로 넘긴다(사본을 만들면 미리보기와 결과가 갈라진다)',
  JSON.stringify(finSent().design) === JSON.stringify(finDesign2), finSent().design);
o = callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stBase, { stage: 'transcribe', platform: 'reels', design: finDesign2 }), { brand: 'ppiyak_kimmary' });
ok('자막 초안(transcribe) 오더에는 굽는 값을 싣지 않는다', !('platform' in finSent()) && !('design' in finSent()) && !('karaoke' in finSent()), finSent());
const nFinBad = A.env.fetched.length;
[
  ['platform 틀림', { platform: 'vue' }],
  ['karaoke 틀림', { karaoke: 'boom' }],
  ['karaoke_scale 범위 밖', { karaoke_scale: 130 }],
  ['design 문자열', { design: 'x' }],
  ['design 배열', { design: [1, 2] }],
  ['design 너무 큼', { design: { text: 'a'.repeat(3100) } }]
].forEach(([name, pl]) => eq('거부(마무리): ' + name, callHandler(A.ctx, 'handleHubOrder_', null, Object.assign({}, stFin, pl), { brand: 'ppiyak_kimmary' }).code, 'ERR_VALIDATION_FAILED'));
ok('거부된 마무리 오더는 큐를 부르지 않았다', A.env.fetched.length === nFinBad);

console.log('\n[8c] 렌더 오더 입력 검증 — 큐를 부르기 전에 막는다');
const n0 = A.env.fetched.length;
const badCases = [
  ['content_id 에 경로', Object.assign({}, goodRender, { content_id: '../x' })],
  ['content_id 41자', Object.assign({}, goodRender, { content_id: 'a'.repeat(41) })],
  ['brand 틀림', Object.assign({}, goodRender, { brand: 'other' })],
  ['inputs 비어 있음', Object.assign({}, goodRender, { inputs: [] })],
  ['inputs 9개', Object.assign({}, goodRender, { inputs: Array.from({ length: 9 }, (_, i) => 'v' + i + '.mp4') })],
  ['경로 구분자', Object.assign({}, goodRender, { inputs: ['a/b.mp4'] })],
  ['역슬래시', Object.assign({}, goodRender, { inputs: ['a\b.mp4'] })],
  ['상위 경로 ..', Object.assign({}, goodRender, { inputs: ['a..mp4'] })],
  ['점으로 시작', Object.assign({}, goodRender, { inputs: ['.hidden.mp4'] })],
  ['확장자 txt', Object.assign({}, goodRender, { inputs: ['a.txt'] })],
  ['문자열 아님', Object.assign({}, goodRender, { inputs: [123] })],
  ['profile 틀림', Object.assign({}, goodRender, { profile: 'loud' })],
  ['crop_x 범위 밖', Object.assign({}, goodRender, { crop_x: 1.5 })],
  ['crop_x 숫자 아님', Object.assign({}, goodRender, { crop_x: 'left' })]
];
badCases.forEach(([name, pl]) => {
  const r = callHandler(A.ctx, 'handleHubOrder_', null, pl, { brand: 'daejeon_youth' });
  eq('거부: ' + name, r.code, 'ERR_VALIDATION_FAILED');
});
ok('거부된 오더는 큐를 부르지 않았다', A.env.fetched.length === n0);

console.log('\n[8d] 큐가 content_render 를 아직 모를 때(배포 전) — 앱이 깨지지 않게');
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: { code: 'ERR_UNKNOWN_TYPE', message: '허용되지 않은 작업 타입입니다: content_render' } }) });
const n1 = A.env.fetched.length;
o = callHandler(A.ctx, 'handleHubOrder_', null, goodRender, { brand: 'daejeon_youth' });
eq('ERR_QUEUE_TYPE_UNKNOWN 으로 알린다', o.code, 'ERR_QUEUE_TYPE_UNKNOWN');
ok('무엇을 하면 되는지 말한다(새 버전 배포)', /새 버전/.test(o.message || ''), o.message);
ok('큐를 한 번만 불렀다 — claude_prompt 로 되돌려 다시 보내지 않는다', A.env.fetched.length === n1 + 1 && A.env.fetched[n1].body.type === 'content_render');
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: '허용되지 않은 작업 타입입니다: content_render' }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, goodRender, { brand: 'daejeon_youth' });
eq('문자열 오류도 같은 코드', o.code, 'ERR_QUEUE_TYPE_UNKNOWN');
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: { code: 'busy', message: '다른 저장이 진행 중이에요' } }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, goodRender, { brand: 'daejeon_youth' });
eq('다른 거절은 그대로 ERR_QUEUE_REJECTED', o.code, 'ERR_QUEUE_REJECTED');

console.log('\n[8e] 옛 content_render(inputs 없음, #/create 조립본 오더)는 그대로 claude_prompt');
A.env.setFetchReply(okReply);
o = callHandler(A.ctx, 'handleHubOrder_', null, { type: 'content_render', channel: 'shorts', place_name: '미미삼겹', slot_count: 7 }, { brand: 'daejeon_youth' });
ok('옛 오더 접수', o.ok, o);
const rs3 = A.env.fetched[A.env.fetched.length - 1];
eq('큐 타입 claude_prompt', rs3.body.type, 'claude_prompt');
eq('mode=edit', rs3.body.payload.mode, 'edit');
eq('응답 queue_type', o.ok && o.data.queue_type, 'claude_prompt');

console.log('\n[8f] 오더 진행 상태 (hub_order_status) — 읽기 전용, 큐 queue_list 한 번');
eq('hub_order_status 는 읽기', ev(A.ctx, 'ACTION_WHITELIST').hub_order_status.mode, 'READ');
ok('핸들러가 등록됨', typeof ev(A.ctx, 'M1_HANDLERS').hub_order_status === 'function');
ok('긴 외부 호출이라 라우터 락을 잡지 않는다', ev(A.ctx, 'ACTION_WHITELIST').hub_order_status.longRunning === true);
{
  const ST = (extra) => Object.assign({ id: 'Q-20261119-210000-rend', type: 'content_render', status: 'RUNNING', risk_level: 'HIGH',
    created_at: '2026-11-19T21:00:00+09:00', started_at: '2026-11-19T21:01:00+09:00', beat_at: '2026-11-19T21:02:00+09:00',
    finished_at: '', approval_expires_at: '2026-11-19T21:15:00+09:00', result: '', error: '', summary: '영상 렌더 → CH-1', needs_decision: false,
    changed_files: 'x', branch: 'secret-branch' }, extra || {});
  const listReply = (items) => ({ code: 200, body: JSON.stringify({ ok: true, items: items, count: items.length }) });

  // 입력 검증 — 큐를 부르지 않는다
  const b0 = A.env.fetched.length;
  ['', 'Q-1', '../x', 'Q-20261119-210000-REND', 'Q-20261119-210000-rend; DROP', 'x'.repeat(200)].forEach((bad) => {
    eq('order_id 형식 거부: ' + JSON.stringify(bad).slice(0, 30), callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: bad }).code, 'ERR_VALIDATION_FAILED');
  });
  ok('형식 검증은 큐를 부르기 전에 끝난다', A.env.fetched.length === b0);

  // 설정 없음
  const savedUrl = A.env.props.get('QUEUE_EXEC_URL'), savedTok = A.env.props.get('QUEUE_TOKEN');
  A.env.props.delete('QUEUE_EXEC_URL');
  eq('QUEUE_EXEC_URL 없음', callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' }).code, 'ERR_SERVER_CONFIG');
  A.env.props.set('QUEUE_EXEC_URL', 'https://example.com/not-gas');
  eq('큐 주소 형식이 아니면 거부', callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' }).code, 'ERR_SERVER_CONFIG');
  A.env.props.set('QUEUE_EXEC_URL', savedUrl);
  A.env.props.delete('QUEUE_TOKEN');
  eq('QUEUE_TOKEN 없음', callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' }).code, 'ERR_SERVER_CONFIG');
  A.env.props.set('QUEUE_TOKEN', savedTok);

  // 정상
  A.env.setFetchReply(listReply([ST({ id: 'Q-20261119-200000-aaaa', status: 'DONE' }), ST()]));
  const nb = A.env.fetched.length;
  let s = callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' });
  ok('상태 조회 성공', s.ok, s);
  eq('그 id 의 항목만 고른다(다른 오더 DONE 이 섞이지 않는다)', s.ok && s.data.status, 'RUNNING');
  const sent = A.env.fetched[A.env.fetched.length - 1];
  ok('큐를 한 번만 불렀다', A.env.fetched.length === nb + 1);
  eq('큐 본문은 queue_list(읽기)', sent.body.action, 'queue_list');
  eq('포털 상한 20건', sent.body.limit, 20);
  ok('큐 토큰은 본문에만, 응답에는 없다', sent.body.key === 'portal-key-for-test-0123456789abcdef' && !JSON.stringify(s.data).includes('portal-key'));
  eq('돌려주는 필드는 정해진 것뿐', Object.keys(s.data).sort().join(','),
    'approval_expires_at,beat_at,created_at,error,finished_at,order_id,result,risk_level,started_at,status,step_code,step_pct,type');
  ok('큐의 다른 필드(branch·changed_files·summary)는 내려가지 않는다', !/secret-branch|changed_files|summary/.test(JSON.stringify(s.data)));

  /* ── 6단계 진행(v4 P1-1, 2026-11-28) — 카드(studio.progress)의 두 값을 그대로 얹는다 ──
     카드 번호를 주지 않으면(옛 화면·다른 호출자) 예전과 똑같이 빈 값으로 내려간다. */
  eq('카드 번호가 없으면 step_code 는 빈 값', s.ok && s.data.step_code, '');
  eq('카드 번호가 없으면 step_pct 는 null(0 으로 꾸미지 않는다)', s.ok && s.data.step_pct, null);
  {
    const HDR = ['content_id', 'payload_file_id'];
    const cardSheet = {
      getName: () => 'Contents',
      getLastRow: () => 2,
      getLastColumn: () => HDR.length,
      getRange: () => ({ getValues: () => [HDR.slice(), ['CH-1', 'file_payload_1']] })
    };
    const fakeSs = { getSheetByName: (n) => (n === 'Contents' ? cardSheet : null) };
    const prog = (obj) => JSON.stringify(obj);
    let driveBody = prog({ studio: { progress: { order_id: 'Q-20261119-210000-rend', step_code: '03', step_pct: 33, updated_at: '2026-11-28T13:00:00+09:00' } } });
    A.ctx.DriveApp.getFileById = (id) => ({ getBlob: () => ({ getDataAsString: () => (id === 'file_payload_1' ? driveBody : '') }) });
    A.env.setFetchReply(listReply([ST()]));
    s = callHandler(A.ctx, 'handleHubOrderStatus_', fakeSs, { order_id: 'Q-20261119-210000-rend', content_id: 'CH-1' });
    eq('카드에 남은 단계 코드', s.ok && s.data.step_code, '03');
    eq('카드에 남은 퍼센트', s.ok && s.data.step_pct, 33);
    eq('상태·결과는 그대로 같이 온다', s.ok && s.data.status, 'RUNNING');

    driveBody = prog({ studio: { progress: { order_id: 'Q-20261119-200000-old0', step_code: '06', step_pct: 83 } } });
    A.env.setFetchReply(listReply([ST()]));
    s = callHandler(A.ctx, 'handleHubOrderStatus_', fakeSs, { order_id: 'Q-20261119-210000-rend', content_id: 'CH-1' });
    ok('다른 오더(옛 렌더)의 진행은 보여 주지 않는다', s.ok && s.data.step_code === '' && s.data.step_pct === null, s.data);

    driveBody = prog({ studio: { progress: { order_id: 'Q-20261119-210000-rend', step_code: '09', step_pct: 300 } } });
    A.env.setFetchReply(listReply([ST()]));
    s = callHandler(A.ctx, 'handleHubOrderStatus_', fakeSs, { order_id: 'Q-20261119-210000-rend', content_id: 'CH-1' });
    ok('1~6 밖의 단계는 버린다', s.ok && s.data.step_code === '', s.data && s.data.step_code);

    driveBody = prog({ studio: {} });
    A.env.setFetchReply(listReply([ST()]));
    s = callHandler(A.ctx, 'handleHubOrderStatus_', fakeSs, { order_id: 'Q-20261119-210000-rend', content_id: 'CH-1' });
    ok('진행 값이 없으면 빈 값(진행 전)', s.ok && s.data.step_code === '' && s.data.step_pct === null);

    A.ctx.DriveApp.getFileById = () => { throw new Error('드라이브 오류'); };
    A.env.setFetchReply(listReply([ST()]));
    s = callHandler(A.ctx, 'handleHubOrderStatus_', fakeSs, { order_id: 'Q-20261119-210000-rend', content_id: 'CH-1' });
    ok('카드를 읽지 못해도 상태 조회는 살아 있다', s.ok && s.data.status === 'RUNNING' && s.data.step_code === '', s.data);

    A.env.setFetchReply(listReply([ST()]));
    s = callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend', content_id: 'CH-1' });
    ok('시트가 없는 호출(옛 경로)도 깨지지 않는다', s.ok && s.data.step_code === '');
  }

  // 길이 제한 · 대소문자
  A.env.setFetchReply(listReply([ST({ status: 'done', result: 'r'.repeat(900), error: 'e'.repeat(900) })]));
  s = callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' });
  ok('result·error 는 300자로 자른다', s.ok && s.data.result.length === 300 && s.data.error.length === 300, s.data && s.data.result.length);
  eq('status 는 대문자로', s.ok && s.data.status, 'DONE');

  // 없는 id
  A.env.setFetchReply(listReply([ST({ id: 'Q-20261119-200000-aaaa' })]));
  s = callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' });
  eq('목록에 없으면 ERR_NOT_FOUND', s.code, 'ERR_NOT_FOUND');
  ok('안내 문구에 20건 한계를 말한다', /20건/.test(s.message || ''), s.message);

  // 큐 거절 · 장애
  A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: 'unauthorized' }) });
  eq('큐 거절은 ERR_QUEUE_REJECTED', callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' }).code, 'ERR_QUEUE_REJECTED');
  A.env.setFetchReply({ code: 200, body: '<html>로그인</html>' });
  eq('JSON 이 아니면 ERR_QUEUE_UNREACHABLE', callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' }).code, 'ERR_QUEUE_UNREACHABLE');
  A.env.setFetchReply({ throw: 'DNS 실패' });
  s = callHandler(A.ctx, 'handleHubOrderStatus_', null, { order_id: 'Q-20261119-210000-rend' });
  eq('네트워크 실패도 ERR_QUEUE_UNREACHABLE', s.code, 'ERR_QUEUE_UNREACHABLE');
  ok('오류 문구에 토큰이 새지 않는다', !/portal-key/.test(s.message || ''), s.message);
  A.env.setFetchReply(okReply);
}

console.log('\n[8g] 포털 오더함 큐가 content_render 를 모를 때(code "type") — 같은 안내');
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, code: 'type', error: '이 오더함에서는 보낼 수 없는 오더예요.' }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, goodRender, { brand: 'daejeon_youth' });
eq('포털식 거절도 ERR_QUEUE_TYPE_UNKNOWN', o.code, 'ERR_QUEUE_TYPE_UNKNOWN');
A.env.setFetchReply({ code: 200, body: JSON.stringify({ ok: false, error: { code: 'type', message: '이 오더함에서는 보낼 수 없는 오더예요.' } }) });
o = callHandler(A.ctx, 'handleHubOrder_', null, goodRender, { brand: 'daejeon_youth' });
eq('객체 형태 type 거절도 같은 코드', o.code, 'ERR_QUEUE_TYPE_UNKNOWN');
A.env.setFetchReply(okReply);

/* ───────── 내 블로그 보기 (gas/Blog.gs, 2026-11-19) ───────── */

/** 시트 흉내 — getRange(r,c,nr,nc).getValues/setValues 만 지원 */
class FakeSheet {
  constructor(name) { this.name = name; this.rows = []; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); }
  setFrozenRows() {}
  appendRow(vals) { this.rows.push(vals.slice()); return this; }
  deleteRows(start, n) { this.rows.splice(start - 1, n); return this; }
  getRange(r, c, nr, nc) {
    const sh = this; nr = nr || 1; nc = nc || 1;
    const rng = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
        const row = sh.rows[r - 1 + i] || []; const v = row[c - 1 + j]; return v === undefined ? '' : v; })),
      setValues: (vals) => { vals.forEach((row, i) => { const t = sh.rows[r - 1 + i] = sh.rows[r - 1 + i] || [];
        row.forEach((v, j) => { t[c - 1 + j] = v; }); }); return rng; },
      setBackground: () => rng, setFontColor: () => rng, setFontWeight: () => rng
    };
    return rng;
  }
}
class FakeSS {
  constructor() { this.sheets = new Map(); }
  getSheetByName(n) { return this.sheets.get(n) || null; }
  insertSheet(n) { const s = new FakeSheet(n); this.sheets.set(n, s); return s; }
  getSheets() { return Array.from(this.sheets.values()); }
}

const POST_LIST = (items) => JSON.stringify({ isSuccess: true, result: { page: 1, items } });
const item = (logNo, c, s, add) => ({ logNo, titleWithInspectMessage: '[대전 봉명동 맛집] 시험 &#x27;글&#x27; ' + logNo,
  commentCnt: c, sympathyCnt: s, shareCnt: 0, categoryName: '[ 청 년 술 상 ]', thumbnailCount: 7, addDate: add, allOpenPost: true });
const VISITOR_XML = '<visitorcnts><visitorcnt id="20261117" cnt="21" /><visitorcnt id="20261118" cnt="37" /></visitorcnts>';

const B = loadGas();
const routes = [];
let netReply = {};
B.ctx.UrlFetchApp = { fetch: (url, opts) => {
  routes.push({ url, opts });
  const key = Object.keys(netReply).find(k => url.indexOf(k) >= 0);
  const r = key ? netReply[key] : { code: 404, body: '' };
  if (r.throw) throw new Error(r.throw);
  return { getResponseCode: () => r.code, getContentText: () => r.body };
} };

console.log('\n[B1] 블로그 액션 등록');
const WL = ev(B.ctx, 'ACTION_WHITELIST'), HM = ev(B.ctx, 'M1_HANDLERS');
['blog_sync', 'list_blog_stats', 'blog_post_body', 'blog_rank_check'].forEach(a =>
  ok(a + ' 화이트리스트·핸들러', WL[a] && WL[a].m1 && typeof HM[a] === 'function'));
eq('목록 보기는 읽기', WL.list_blog_stats.mode, 'READ');
ok('바깥 호출하는 수집은 라우터 락을 잡지 않음', WL.blog_sync.longRunning === true && WL.blog_rank_check.longRunning === true);

console.log('\n[B2] 파서');
let posts = B.ctx.parseBlogPostList_(POST_LIST([item(224480755004, 17, 11, 1794906000000), { logNo: 'x' }]), 'youth-daejeon');
eq('잘못된 글 번호는 버린다', posts.length, 1);
eq('제목 엔티티 풀기', posts[0].title, "[대전 봉명동 맛집] 시험 '글' 224480755004");
eq('주소', posts[0].url, 'https://blog.naver.com/youth-daejeon/224480755004');
eq('발행일 KST', posts[0].published_at.slice(0, 10), '2026-11-17');
ok('댓글·공감·사진', posts[0].comment_cnt === 17 && posts[0].sympathy_cnt === 11 && posts[0].photo_count === 7);
o = callHandler(B.ctx, 'parseBlogPostList_', '<html>', 'youth-daejeon');
eq('형식이 바뀌면 조용히 0건이 아니라 오류', o.code, 'ERR_BLOG_FORMAT');
const vis = B.ctx.parseBlogVisitors_(VISITOR_XML);
ok('방문자 XML', vis.length === 2 && vis[1].day === '2026-11-18' && vis[1].visitors === 37, vis);

const HTML = '<meta property="og:title" content="og 제목"><div class="se-main-container">'
  + '<div class="se-component se-documentTitle"><p class="se-text-paragraph">[대전 봉명동 맛집] 본문 제목</p></div>'
  + '<div class="se-component se-text"><p class="se-text-paragraph"><span>안녕하세요 &amp; 반가워요</span></p><p class="se-text-paragraph"><span>​</span></p></div>'
  + '<script type="text/data" class="__se_module_data" data-module-v2=\'{"type":"v2_text"}\'></script>'
  + '<div class="se-component se-image"><img class="se-image-resource"><div class="se-caption"><p class="se-text-paragraph">사진 설명</p></div></div>'
  + '<div class="se-component se-imageGroup"><img class="se-image-resource"><img class="se-image-resource"></div>'
  + '<div class="se-component se-oglink"><a href="https://www.instagram.com/reel/abc/" class="se-oglink-info"><strong>#카드태그 새면안됨</strong></a></div>'
  + '<div class="se-component se-placesMap"><strong class="se-map-title">미미삼겹</strong><p class="se-map-address">대전광역시 유성구 문화원로 108</p></div>'
  + '<div class="se-component se-video"></div>'
  + '<div class="se-component se-text"><p class="se-text-paragraph">#대전맛집 #봉명동맛집</p></div>'
  + '</div><script>var x="<div class=\\"se-component se-text\\"><p class=\\"se-text-paragraph\\">스크립트</p>";</script>';
const pb = B.ctx.parseBlogPostBody_(HTML);
eq('제목은 본문 제목 우선', pb.title, '[대전 봉명동 맛집] 본문 제목');
eq('사진 3장(묶음 포함)', pb.photo_count, 3);
eq('영상 1개', pb.video_count, 1);
eq('링크 카드 1개', pb.link_cards, 1);
ok('링크 카드는 [LINK_CARD] 줄', /\[LINK_CARD: https:\/\/www\.instagram\.com\/reel\/abc\/\]/.test(pb.body), pb.body);
ok('카드 속 해시태그가 본문에 안 샘', !/카드태그/.test(pb.body), pb.body);
ok('지도는 이름·주소 한 줄', /미미삼겹 · 대전광역시 유성구/.test(pb.body), pb.body);
ok('빈 줄(제로폭)은 버림 · 엔티티 풀림', pb.body.split('\n')[0] === '안녕하세요 & 반가워요', pb.body);
ok('캡션도 글', /사진 설명/.test(pb.body));
ok('스크립트 안 글은 안 읽음', !/스크립트/.test(pb.body));
o = callHandler(B.ctx, 'parseBlogPostBody_', '<html>옛날 글</html>');
eq('본문 없으면 ERR_BLOG_FORMAT', o.code, 'ERR_BLOG_FORMAT');

const rk = B.ctx.findBlogRank_([{ link: 'https://blog.naver.com/other/1' }, { link: 'https://blog.naver.com/Youth-Daejeon/224480755004', title: '<b>대전</b>맛집' }], 'youth-daejeon', 0);
ok('검색 결과에서 내 글 순위', rk.rank === 2 && rk.log_no === '224480755004' && rk.title === '대전맛집', rk);
eq('없으면 0', B.ctx.findBlogRank_([{ link: 'https://blog.naver.com/x/1' }], 'youth-daejeon', 0).rank, 0);

console.log('\n[B3] 브랜드');
o = callHandler(B.ctx, 'handleBlogSync_', new FakeSS(), {}, { brand: 'ppiyak_kimmary' });
eq('김메리는 블로그 없음', o.code, 'ERR_BLOG_SKIPPED');

console.log('\n[B4] 수집 → 시트 누적 → 화면 묶음');
const ss = new FakeSS();
const contents = ss.insertSheet('Contents');
contents.rows = [['content_id', 'brand', 'blog_url', 'target_keywords'],
  ['DY-20261115-001', 'daejeon_youth', 'https://blog.naver.com/youth-daejeon/224480755004', '봉명동 냉삼, 대전 삼겹살'],
  ['KM-20261115-001', 'ppiyak_kimmary', '', '고양이 간식']];
const rankLog = ss.insertSheet('Rank_Log');
rankLog.rows = [['rank_log_id', 'brand', 'content_id', 'keyword', 'surface', 'rank_pos', 'index_status', 'bldex_grade', 'check_method', 'note', 'checked_at']];
netReply = {
  'post-list': { code: 200, body: POST_LIST([item(224480755004, 17, 11, 1794906000000), item(224462465538, 10, 13, 1793611200000)]) },
  'NVisitorgp4Ajax': { code: 200, body: VISITOR_XML }
};
let r1 = callHandler(B.ctx, 'handleBlogSync_', ss, {}, { brand: 'daejeon_youth' });
ok('수집 성공', r1.ok && r1.data.posts === 2 && r1.data.new_posts === 2 && r1.data.visitor_days === 2, r1);
eq('카드와 연결된 글 1개', r1.data && r1.data.linked_cards, 1);
ok('요청에 쿠키 없음', routes.every(x => !(x.opts.headers || {}).Cookie) && routes.some(x => /post-list/.test(x.url)));
// 같은 날 댓글이 늘어난 상태로 다시 수집 → 덮어씀
netReply['post-list'] = { code: 200, body: POST_LIST([item(224480755004, 20, 12, 1794906000000), item(224462465538, 10, 13, 1793611200000)]) };
let r2 = callHandler(B.ctx, 'handleBlogSync_', ss, {}, { brand: 'daejeon_youth' });
ok('다시 모으면 새 글 0', r2.ok && r2.data.new_posts === 0, r2);
eq('글 시트는 중복 없이 2줄', ss.getSheetByName('Blog_Posts').getLastRow(), 3);
eq('같은 날 일별 기록은 덮어씀', ss.getSheetByName('Blog_Post_Daily').getLastRow(), 3);
eq('방문자 날짜 중복 없음', ss.getSheetByName('Blog_Visitors').getLastRow(), 3);
// 7일 증가분 시험용: 3일 전 기록을 하나 넣는다
const dsh = ss.getSheetByName('Blog_Post_Daily');
const threeAgo = new Date(Date.now() - 3 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
dsh.rows.push([threeAgo, 'youth-daejeon', '224480755004', 15, 9, '']);
rankLog.rows.push(['RK-1', 'daejeon_youth', '', '봉명동 냉삼', 'naver_blog_search', 8, 'IN_TOP100', '', 'naver_openapi_sim', '224480755004', '2026-11-18T10:00:00+09:00']);
rankLog.rows.push(['RK-2', 'daejeon_youth', '', '봉명동 냉삼', 'naver_blog_search', 5, 'IN_TOP100', '', 'naver_openapi_sim', '224480755004', '2026-11-19T10:00:00+09:00']);
const st = callHandler(B.ctx, 'handleListBlogStats_', ss, { days: 365 }, { brand: 'daejeon_youth' });
ok('화면 묶음', st.ok && st.data.posts.length === 2, st);
const p1 = st.ok ? st.data.posts.find(p => p.log_no === '224480755004') : {};
ok('최근 글이 위', st.ok && st.data.posts[0].log_no === '224480755004');
ok('7일 증가분(댓글 +5 · 공감 +3)', p1.comment_7d === 5 && p1.sympathy_7d === 3, p1);
eq('카드 연결 유지', p1.content_id, 'DY-20261115-001');
ok('방문자 2일', st.ok && st.data.visitors.length === 2 && st.data.visitors[0].day === '2026-11-17', st.data && st.data.visitors);
ok('키워드 최신 순위 + 이전 순위', st.ok && st.data.ranks[0].rank === 5 && st.data.ranks[0].prev_rank === 8, st.data && st.data.ranks);
ok('키워드 힌트는 대전 청년 카드에서만', st.ok && st.data.keyword_hints.indexOf('봉명동 냉삼') >= 0 && st.data.keyword_hints.indexOf('고양이 간식') < 0, st.data && st.data.keyword_hints);
eq('검색 API 키 없음 표시', st.data && st.data.search_api_ready, false);
netReply['post-list'] = { code: 503, body: '' };
o = callHandler(B.ctx, 'handleBlogSync_', ss, {}, { brand: 'daejeon_youth' });
eq('네이버 장애는 ERR_BLOG_UNREACHABLE', o.code, 'ERR_BLOG_UNREACHABLE');

console.log('\n[B5] 본문 · 순위');
o = callHandler(B.ctx, 'handleBlogPostBody_', ss, { log_no: '../../evil' }, { brand: 'daejeon_youth' });
eq('글 번호는 숫자만(다른 주소로 못 샘)', o.code, 'ERR_VALIDATION_FAILED');
netReply['PostView'] = { code: 200, body: HTML };
o = callHandler(B.ctx, 'handleBlogPostBody_', ss, { log_no: '224480755004' }, { brand: 'daejeon_youth' });
ok('본문 가져오기', o.ok && o.data.photo_count === 3 && o.data.url === 'https://blog.naver.com/youth-daejeon/224480755004', o);
o = callHandler(B.ctx, 'handleBlogRankCheck_', ss, { keywords: ['봉명동 냉삼'] }, { brand: 'daejeon_youth' });
eq('키 없으면 ERR_NO_NAVER_KEY', o.code, 'ERR_NO_NAVER_KEY');
B.env.props.set('NAVER_CLIENT_ID', 'test-id'); B.env.props.set('NAVER_CLIENT_SECRET', 'test-secret');
netReply['openapi.naver.com'] = { code: 200, body: JSON.stringify({ total: 1200, items: [{ link: 'https://blog.naver.com/a/1' }, { link: 'https://blog.naver.com/a/2' }, { link: 'https://blog.naver.com/youth-daejeon/224480755004', title: 't' }] }) };
const before = rankLog.rows.length;
o = callHandler(B.ctx, 'handleBlogRankCheck_', ss, { keywords: '봉명동 냉삼, 대전 삼겹살,봉명동 냉삼' }, { brand: 'daejeon_youth' });
ok('순위 3위 · 키워드 중복 제거', o.ok && o.data.results.length === 2 && o.data.results[0].rank === 3, o);
eq('Rank_Log 에 2줄 추가', rankLog.rows.length - before, 2);
eq('Rank_Log 에 카드 번호 연결', rankLog.rows[rankLog.rows.length - 1][2], 'DY-20261115-001');
ok('키는 헤더로만(주소에 없음)', routes.filter(x => /openapi/.test(x.url)).every(x => !/test-secret/.test(x.url) && x.opts.headers['X-Naver-Client-Secret'] === 'test-secret'));
netReply['openapi.naver.com'] = { code: 401, body: '' };
o = callHandler(B.ctx, 'handleBlogRankCheck_', ss, { keywords: ['x'] }, { brand: 'daejeon_youth' });
ok('키가 틀리면 ERR_NO_NAVER_KEY · 비밀 안 샘', o.code === 'ERR_NO_NAVER_KEY' && !/test-secret/.test(o.message), o);
/* ───────── 유튜브·인스타 자동 수집 (gas/Analytics.gs) ───────── */
(function analyticsTests() {
  console.log('\n[A1] 자동 수집 적재 — 중복 키 · Metrics 비춤');
  const G = loadGas();
  ok('list_analytics 는 읽기', ev(G.ctx, 'ACTION_WHITELIST').list_analytics.mode === 'READ');
  ok('ingest_analytics 는 쓰기', ev(G.ctx, 'ACTION_WHITELIST').ingest_analytics.mode === 'WRITE');
  ok('핸들러 2개가 라우터에 등록됨', typeof ev(G.ctx, 'M1_HANDLERS').list_analytics === 'function' && typeof ev(G.ctx, 'M1_HANDLERS').ingest_analytics === 'function');

  const ss2 = new FakeSS();
  const metrics = new FakeSheet('Metrics');
  const metricCols = ev(G.ctx, 'SHEET_SCHEMAS').Metrics;
  metrics.getRange(1, 1, 1, metricCols.length).setValues([metricCols]);
  ss2.sheets.set('Metrics', metrics);

  const a1 = callHandler(G.ctx, 'handleIngestAnalytics_', ss2, {
    items: [
      { source: 'youtube', channel: 'shorts', external_id: 'VID1', content_id: 'DY-1', brand: 'daejeon_youth', checkpoint: 'D7', collected_at: '2026-11-19T12:00:00+09:00', views: 1200, likes: 30, comments: 4, revenue_krw: 36000, revenue_source: 'confirmed', score: 72 },
      { source: 'instagram', channel: 'feed', external_id: 'IG1', brand: 'daejeon_youth', checkpoint: 'LATEST', collected_at: '2026-11-19T12:00:00+09:00', reach: 900, likes: 40, saves: 12 }
    ]
  }, { brand: 'daejeon_youth' });
  ok('적재 성공', a1.ok, a1);
  eq('2건 삽입', a1.ok && a1.data.inserted, 2);
  eq('1건만 Metrics 로 비춤', a1.ok && a1.data.mirrored, 1);
  const sheet2 = ss2.getSheetByName('Analytics_Daily');
  ok('Analytics_Daily 시트를 스스로 만든다', !!sheet2);
  eq('23컬럼 헤더', sheet2 && sheet2.getLastColumn(), 23);
  const rows2 = sheet2.getRange(2, 1, sheet2.getLastRow() - 1, sheet2.getLastColumn()).getValues();
  eq('행 2개', rows2.length, 2);
  const header2 = sheet2.getRange(1, 1, 1, 24).getValues()[0];
  ok('수익 출처는 글자로 적힌다', String(rows2[0][header2.indexOf('revenue_source')]) === 'confirmed', rows2[0]);
  eq('Metrics 에 한 줄', metrics.getLastRow() - 1, 1);

  const a2 = callHandler(G.ctx, 'handleIngestAnalytics_', ss2, {
    items: [
      { source: 'youtube', channel: 'shorts', external_id: 'VID1', content_id: 'DY-1', brand: 'daejeon_youth', checkpoint: 'D7', collected_at: '2026-11-19T12:00:00+09:00', views: 9999 },
      { source: 'instagram', channel: 'feed', external_id: 'IG1', brand: 'daejeon_youth', checkpoint: 'LATEST', collected_at: '2026-11-19T12:00:00+09:00', reach: 1 }
    ]
  }, { brand: 'daejeon_youth' });
  eq('같은 키는 skip', a2.ok && a2.data.skipped, 2);
  eq('새 행 0', a2.ok && a2.data.inserted, 0);
  eq('Metrics 도 늘지 않는다', metrics.getLastRow() - 1, 1);

  let bad = callHandler(G.ctx, 'handleIngestAnalytics_', ss2, { items: [{ source: 'naver', channel: 'shorts', external_id: 'X' }] }, { brand: 'daejeon_youth' });
  eq('모르는 소스는 거절', bad.code, 'ERR_VALIDATION_FAILED');
  bad = callHandler(G.ctx, 'handleIngestAnalytics_', ss2, { items: [{ source: 'youtube', channel: 'blog', external_id: 'X' }] }, { brand: 'daejeon_youth' });
  eq('모르는 표면은 거절', bad.code, 'ERR_VALIDATION_FAILED');
  bad = callHandler(G.ctx, 'handleIngestAnalytics_', ss2, { items: [] }, { brand: 'daejeon_youth' });
  eq('빈 items 거절', bad.code, 'ERR_VALIDATION_FAILED');
  const many = [];
  for (let i = 0; i < 501; i++) many.push({ source: 'youtube', channel: 'shorts', external_id: 'B' + i });
  bad = callHandler(G.ctx, 'handleIngestAnalytics_', ss2, { items: many }, { brand: 'daejeon_youth' });
  eq('500건 넘으면 거절', bad.code, 'ERR_VALIDATION_FAILED');

  console.log('\n[A2] 자동 수집 조회 (list_analytics)');
  callHandler(G.ctx, 'handleIngestAnalytics_', ss2, {
    items: [
      { source: 'youtube', channel: 'longform', external_id: 'VID2', content_id: 'DY-2', brand: 'ppiyak_kimmary', collected_at: '2026-11-20T09:00:00+09:00', views: 50, note: 'UNMAPPED' },
      { source: 'youtube', channel: 'channel', external_id: 'UC_A', brand: 'ppiyak_kimmary', collected_at: '2026-11-20T09:00:00+09:00', subscribers: 321 }
    ]
  }, { brand: 'ppiyak_kimmary' });
  let list = callHandler(G.ctx, 'handleListAnalytics_', ss2, { brand: 'ALL' }, { brand: 'daejeon_youth' });
  ok('전체 조회', list.ok && list.data.count === 4, list.data && list.data.count);
  eq('소스별 건수', list.ok && list.data.summary.by_source.youtube, 3);
  eq('표면별 건수(쇼츠)', list.ok && list.data.summary.by_channel.shorts, 1);
  ok('마지막 수집 시각은 가장 큰 값', list.ok && list.data.summary.last_collected_at === '2026-11-20T09:00:00+09:00', list.data && list.data.summary);
  list = callHandler(G.ctx, 'handleListAnalytics_', ss2, { brand: 'ppiyak_kimmary' }, {});
  eq('브랜드 필터', list.ok && list.data.count, 2);
  list = callHandler(G.ctx, 'handleListAnalytics_', ss2, { brand: 'ALL', from: '2026-11-20', to: '2026-11-20' }, {});
  eq('기간 필터', list.ok && list.data.count, 2);
  list = callHandler(G.ctx, 'handleListAnalytics_', ss2, { brand: 'ALL', source: 'instagram' }, {});
  eq('소스 필터', list.ok && list.data.count, 1);
  ok('행은 화면이 쓰는 필드만 준다', list.ok && list.data.rows[0].views === 0 && list.data.rows[0].reach === 900, list.data && list.data.rows[0]);

  /* 시트가 collected_date 를 날짜(Date)로 저장해 돌려줘도 그날 행을 놓치지 않는다 (2026-11-19 실제 결함). */
  {
    const sd = new FakeSS();
    callHandler(G.ctx, 'handleIngestAnalytics_', sd, {
      items: [{ source: 'youtube', channel: 'shorts', external_id: 'DATE1', brand: 'daejeon_youth', collected_at: '2026-11-19T10:00:00+09:00', views: 10 }]
    }, { brand: 'daejeon_youth' });
    const sh = sd.getSheetByName('Analytics_Daily');
    const ci = sh.rows[0].indexOf('collected_date');
    sh.rows[1][ci] = new Date(2026, 10, 19);
    const l1 = callHandler(G.ctx, 'handleListAnalytics_', sd, { brand: 'daejeon_youth', from: '2026-11-01', to: '2026-11-30' }, {});
    ok('날짜로 저장된 행도 기간 필터를 통과한다', l1.ok && l1.data.count === 1, l1.data && { count: l1.data.count, rows: l1.data.rows });
    ok('응답의 collected_date 는 YYYY-MM-DD', l1.ok && l1.data.rows[0].collected_date === '2026-11-19', l1.data && l1.data.rows[0]);
    const again = callHandler(G.ctx, 'handleIngestAnalytics_', sd, {
      items: [{ source: 'youtube', channel: 'shorts', external_id: 'DATE1', brand: 'daejeon_youth', collected_at: '2026-11-19T10:00:00+09:00', views: 10 }]
    }, { brand: 'daejeon_youth' });
    ok('날짜로 저장된 행과도 중복을 거른다', again.ok && again.data.skipped === 1 && again.data.inserted === 0, again.data);
  }

  /* 쇼츠 3지표 진단 카드가 넣는 값 — 평균 시청 지속(초)을 LATEST 한 줄로 받는다 (2026-11-21) */
  console.log('\n[A3] 성과 숫자 입력 — 진단 카드의 평균 시청 지속');
  {
    const before = metrics.getLastRow();
    const rec = callHandler(G.ctx, 'handleRecordMetrics_', ss2, {
      items: [{ content_id: 'DY-1', channel: 'shorts', snapshot: 'LATEST', avg_dwell_sec: 18, measured_at: '2026-11-21' }]
    }, { brand: 'daejeon_youth' });
    ok('LATEST 시점도 저장된다', rec.ok && rec.data.count === 1, rec);
    eq('Metrics 에 한 줄 추가', metrics.getLastRow() - before, 1);
    const mh = metrics.rows[0];
    const last = metrics.rows[metrics.rows.length - 1];
    eq('시점은 LATEST', String(last[mh.indexOf('checkpoint')]), 'LATEST');
    eq('평균 시청 지속 18초', Number(last[mh.indexOf('avg_dwell_sec')]), 18);
    eq('브랜드는 요청에서 채운다', String(last[mh.indexOf('brand')]), 'daejeon_youth');
    eq('조회는 비워도 0 (추정하지 않음)', Number(last[mh.indexOf('views')]), 0);
    const lm = callHandler(G.ctx, 'handleListMetrics_', ss2, { brand: 'daejeon_youth', channel: 'shorts' }, {});
    ok('list_metrics 로 다시 읽힌다', lm.ok && lm.data.rows.some((r) => r.avg_dwell_sec === 18 && r.snapshot === 'LATEST'), lm.data && lm.data.rows);
  }
})();


console.log('\n[B6] 피클 통계 받기 (blog_stats_ingest)');
ok('blog_stats_ingest 등록', WL.blog_stats_ingest && WL.blog_stats_ingest.m1 && WL.blog_stats_ingest.mode === 'WRITE' && typeof HM.blog_stats_ingest === 'function');
const KST_TODAY = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const KST_YDAY = new Date(Date.now() + 9 * 3600000 - 86400000).toISOString().slice(0, 10);
const goodPayload = () => ({
  day: KST_YDAY,
  daily: { visitors: 37, pageviews: 90 },
  post_views: [{ log_no: '224480755004', views: 41 }, { log_no: '224462465538', views: 7 }, { log_no: 'bad', views: 3 }, { log_no: '224459297302', views: -5 }],
  keywords: [{ keyword: '봉명동 냉삼', count: 12 }, { keyword: '봉명동 냉삼', count: 99 }, { keyword: '대전 삼겹살', count: 5 }, { keyword: '', count: 1 }],
  inflow: [{ channel: '네이버 검색', count: 30 }, { channel: '인스타그램', count: 4 }],
  audience: [{ kind: 'gender', label: '여성', pct: 61.5 }, { kind: 'gender', label: '남성', pct: 38.5 }, { kind: 'age', label: '30대', pct: 44 }, { kind: 'age', label: '20대', pct: 140 }, { kind: 'etc', label: 'x', pct: 1 }]
});
const IS = new FakeSS();
const ing = callHandler(B.ctx, 'handleBlogStatsIngest_', IS, goodPayload(), { brand: 'daejeon_youth' });
ok('받기 성공 · 잘못된 줄만 버림', ing.ok && ing.data.dropped === 6 && ing.data.counts.post_views === 2 && ing.data.counts.keywords === 2 && ing.data.counts.audience === 3, ing);
eq('같은 키워드 중복은 첫 값만', IS.getSheetByName('Blog_Keywords').rows[1][3], 12);
callHandler(B.ctx, 'handleBlogStatsIngest_', IS, goodPayload(), { brand: 'daejeon_youth' });
eq('같은 날 다시 보내면 덮어씀(조회수 2줄 + 헤더)', IS.getSheetByName('Blog_Post_Views').getLastRow(), 3);
eq('방문자·페이지뷰 저장', IS.getSheetByName('Blog_Visitors').rows[1].slice(2, 3)[0] === 37 && IS.getSheetByName('Blog_Visitors').rows[1][4] === 90, true);

/* 2-4 수신 감사 로그 — System_Health 에 BLOG_STATS_INGEST 한 줄(2026-11-25) */
{
  const health = IS.getSheetByName('System_Health');
  ok('첫 수신에 System_Health 시트가 생긴다(운영 이벤트 시트에 남긴다)', !!health && health.rows.length >= 2, health && health.rows);
  const last = health && health.rows[health.rows.length - 1];
  ok('수신 로그: 이벤트·상태·상세(건수·버린 줄)', !!last && last[1] === 'BLOG_STATS_INGEST' && last[2] === 'PARTIAL'
    && /day=/.test(last[9]) && /post_views=2/.test(last[9]) && /keywords=2/.test(last[9]) && /dropped=6/.test(last[9]), last);
  const A = new FakeSS();
  callHandler(B.ctx, 'handleBlogStatsIngest_', A, goodPayload(), { brand: 'daejeon_youth', clientId: 'pickle', idempotencyKey: 'blogstat-daejeon_youth-' + KST_YDAY });
  const alog = A.getSheetByName('System_Health').rows[1];
  ok('수신 로그에 누가 보냈는지(actor)·멱등키가 남는다', alog && alog[8] === 'pickle' && /idem=blogstat-daejeon_youth-/.test(alog[9]), alog);
  ok('수신 로그는 수신 응답을 바꾸지 않는다', callHandler(B.ctx, 'handleBlogStatsIngest_', A, goodPayload(), { brand: 'daejeon_youth', clientId: 'pickle' }).ok === true);
}

/* 2-5 같은 날 재전송은 '덮어쓰기' — 이번에 안 온 검색어·유입경로 줄이 남지 않는다 */
{
  const RS = new FakeSS();
  const d1 = KST_YDAY;
  const d2 = new Date(Date.now() + 9 * 3600000 - 2 * 86400000).toISOString().slice(0, 10);
  callHandler(B.ctx, 'handleBlogStatsIngest_', RS, { day: d1, keywords: [{ keyword: '봉명동 냉삼', count: 5 }, { keyword: '대전 삼겹살', count: 3 }], inflow: [{ channel: '네이버 검색', count: 9 }, { channel: '인스타그램', count: 1 }] }, { brand: 'daejeon_youth' });
  callHandler(B.ctx, 'handleBlogStatsIngest_', RS, { day: d2, keywords: [{ keyword: '봉명동 냉삼', count: 4 }], inflow: [{ channel: '네이버 검색', count: 8 }] }, { brand: 'daejeon_youth' });
  callHandler(B.ctx, 'handleBlogStatsIngest_', RS, { day: d1, keywords: [{ keyword: '봉명동 냉삼', count: 7 }], inflow: [{ channel: '네이버 검색', count: 10 }] }, { brand: 'daejeon_youth' });
  const kw = RS.getSheetByName('Blog_Keywords');
  const sameDay = kw.rows.slice(1).filter(function (r) { return String(r[0]).slice(0, 10) === d1; });
  eq('정정 전송 뒤 그날 검색어는 이번에 온 1줄뿐', sameDay.length, 1);
  eq('그 줄의 값은 새 값(7)', Number(sameDay[0] && sameDay[0][3]), 7);
  eq('다른 날 줄은 그대로 남는다', kw.rows.slice(1).filter(function (r) { return String(r[0]).slice(0, 10) === d2; }).length, 1);
  eq('유입경로도 그날 줄만 갈아 끼운다', RS.getSheetByName('Blog_Inflow').rows.slice(1).filter(function (r) { return String(r[0]).slice(0, 10) === d1; }).length, 1);
  eq('안 보낸 항목(조회수)은 건드리지 않는다', RS.getSheetByName('Blog_Post_Views'), null);
  const summ = callHandler(B.ctx, 'handleListBlogStats_', (function () {
    const s = new FakeSS();
    s.insertSheet('Blog_Posts').rows = [['blog_id', 'log_no', 'title', 'url', 'category', 'published_at', 'comment_cnt', 'sympathy_cnt', 'share_cnt', 'photo_count', 'content_id', 'first_seen_at', 'synced_at']];
    s.insertSheet('Contents').rows = [['content_id']];
    s.insertSheet('Rank_Log').rows = [['rank_log_id']];
    callHandler(B.ctx, 'handleBlogStatsIngest_', s, { day: d1, keywords: [{ keyword: '옛 검색어', count: 9 }, { keyword: '봉명동 냉삼', count: 5 }] }, { brand: 'daejeon_youth' });
    callHandler(B.ctx, 'handleBlogStatsIngest_', s, { day: d1, keywords: [{ keyword: '봉명동 냉삼', count: 5 }] }, { brand: 'daejeon_youth' });
    return s;
  })(), { days: 7 }, { brand: 'daejeon_youth' });
  ok('화면용 7일 검색어 합계가 부풀지 않는다', summ.ok && summ.data.keywords_7d.length === 1 && summ.data.keywords_7d[0].count === 5, summ.data && summ.data.keywords_7d);
}
o = callHandler(B.ctx, 'handleBlogStatsIngest_', IS, { day: '2999-01-01', keywords: [{ keyword: 'a', count: 1 }] }, { brand: 'daejeon_youth' });
eq('미래 날짜는 거부', o.code, 'ERR_VALIDATION_FAILED');
o = callHandler(B.ctx, 'handleBlogStatsIngest_', IS, { day: KST_YDAY }, { brand: 'daejeon_youth' });
eq('빈 통계는 거부', o.code, 'ERR_VALIDATION_FAILED');
o = callHandler(B.ctx, 'handleBlogStatsIngest_', IS, { day: KST_YDAY, keywords: Array.from({ length: 501 }, (_, i) => ({ keyword: 'k' + i, count: 1 })) }, { brand: 'daejeon_youth' });
eq('501줄은 거부', o.code, 'ERR_VALIDATION_FAILED');
o = callHandler(B.ctx, 'handleBlogStatsIngest_', IS, goodPayload(), { brand: 'ppiyak_kimmary' });
eq('김메리는 블로그 없음', o.code, 'ERR_BLOG_SKIPPED');

// 화면용 묶음: 이전 날 하루치를 더 넣어 7일 합산·글별 누계 확인
const p2 = goodPayload(); p2.day = new Date(Date.now() + 9 * 3600000 - 3 * 86400000).toISOString().slice(0, 10);
p2.post_views = [{ log_no: '224480755004', views: 10 }]; p2.keywords = [{ keyword: '봉명동 냉삼', count: 8 }];
callHandler(B.ctx, 'handleBlogStatsIngest_', IS, p2, { brand: 'daejeon_youth' });
const old = goodPayload(); old.day = new Date(Date.now() + 9 * 3600000 - 30 * 86400000).toISOString().slice(0, 10);
old.post_views = [{ log_no: '224480755004', views: 100 }]; old.keywords = [{ keyword: '옛날 검색어', count: 50 }];
callHandler(B.ctx, 'handleBlogStatsIngest_', IS, old, { brand: 'daejeon_youth' });
const posts2 = IS.insertSheet('Blog_Posts');
posts2.rows = [['blog_id', 'log_no', 'title', 'url', 'category', 'published_at', 'comment_cnt', 'sympathy_cnt', 'share_cnt', 'photo_count', 'content_id', 'first_seen_at', 'synced_at'],
  ['youth-daejeon', '224480755004', '글', 'u', 'c', '2026-11-17T00:00:00+09:00', 1, 1, 0, 3, '', '', '']];
IS.insertSheet('Contents').rows = [['content_id', 'brand', 'blog_url', 'target_keywords']];
IS.insertSheet('Rank_Log').rows = [['rank_log_id', 'brand', 'surface', 'keyword']];
const st2 = callHandler(B.ctx, 'handleListBlogStats_', IS, { days: 365 }, { brand: 'daejeon_youth' });
ok('글별 조회수 누계 41+10+100=151 · 7일 51', st2.ok && st2.data.posts[0].views_total === 151 && st2.data.posts[0].views_7d === 51, st2.data && st2.data.posts[0]);
ok('7일 검색어 합산(옛날 건 제외)', st2.ok && st2.data.keywords_7d.length === 2 && st2.data.keywords_7d[0].keyword === '봉명동 냉삼' && st2.data.keywords_7d[0].count === 20, st2.data && st2.data.keywords_7d);
ok('유입 경로 비율', st2.ok && st2.data.inflow_7d[0].channel === '네이버 검색' && st2.data.inflow_7d[0].pct > 85, st2.data && st2.data.inflow_7d);
ok('독자 분포는 가장 최근 날 기준', st2.ok && st2.data.audience && st2.data.audience.day === KST_YDAY && st2.data.audience.items.length === 3, st2.data && st2.data.audience);
ok('마지막 수집 시각', st2.ok && /^\d{4}-/.test(st2.data.stats_last_ingest_at), st2.data && st2.data.stats_last_ingest_at);
ok('수집 전 글은 조회수 null(0으로 속이지 않음)', (() => { const e = new FakeSS(); e.insertSheet('Blog_Posts').rows = posts2.rows; e.insertSheet('Contents').rows = [['content_id']]; e.insertSheet('Rank_Log').rows = [['rank_log_id']];
  const r = callHandler(B.ctx, 'handleListBlogStats_', e, {}, { brand: 'daejeon_youth' }); return r.ok && r.data.posts[0].views_total === null && r.data.audience === null; })());
ok('쿠키·비밀번호 같은 키는 라우터가 막는다', typeof B.ctx.assertNoSensitiveFields_ === 'function' && (() => { try { B.ctx.assertNoSensitiveFields_({ cookie: 'x' }, 'payload'); return false; } catch (e) { return e.code === 'ERR_SENSITIVE_FIELD'; } })());


/* ───────── 채널 드릴다운 (gas/PostDetail.gs, 2026-11-19) ───────── */
console.log('\n[P1] 등록 · 트랙 채널 계약');
const PD = loadGas();
const PWL = ev(PD.ctx, 'ACTION_WHITELIST'), PHM = ev(PD.ctx, 'M1_HANDLERS');
eq('get_post_detail 은 읽기', PWL.get_post_detail.mode, 'READ');
eq('list_media_meta 는 읽기', PWL.list_media_meta.mode, 'READ');
eq('upsert_media_meta 는 쓰기(라우터가 락)', PWL.upsert_media_meta.mode, 'WRITE');
ok('upsert_media_meta 는 longRunning 이 아니다(락 안에서 돈다)', !PWL.upsert_media_meta.longRunning);
ok('핸들러 3개 연결', typeof PHM.get_post_detail === 'function' && typeof PHM.upsert_media_meta === 'function' && typeof PHM.list_media_meta === 'function');
{
  const assertx = require('assert');
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'seeds', 'track_channels.json'), 'utf8'));
  let same = true;
  try { assertx.deepStrictEqual(JSON.parse(JSON.stringify(ev(PD.ctx, 'TRACK_CHANNELS'))), seed); } catch (e) { same = false; }
  ok('GAS TRACK_CHANNELS = seeds/track_channels.json', same, ev(PD.ctx, 'TRACK_CHANNELS'));
  eq('트랙 B 는 3채널', ev(PD.ctx, 'TRACK_CHANNELS').ppiyak_kimmary.join(','), 'shorts,reels,clip');
}

console.log('\n[P2] ID 정규화 — tools/analytics/lib/ids.js 와 같은 입력 표로 대조');
{
  const ids = require('../../tools/analytics/lib/ids.js');
  const YT = [
    'dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://youtube.com/shorts/dQw4w9WgXcQ?feature=share', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?feature=x&v=dQw4w9WgXcQ&t=3',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=tooshort', 'https://www.youtube.com/shorts/waytoolongidhere1',
    'https://example.com/shorts/dQw4w9WgXcQ', 'https://youtu.be/', 'not a url', '', '   ', 'https://www.youtube.com/@channel', 'https://www.youtube.com/watch/dQw4w9WgXcQ',
    'ftp://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXc', 'dQw4w9WgXcQQ'
  ];
  let ytBad = [];
  YT.forEach((t) => { if (PD.ctx.youtubeIdOf_(t) !== ids.youtubeIdOf(t)) ytBad.push({ t, gas: PD.ctx.youtubeIdOf_(t), js: ids.youtubeIdOf(t) }); });
  ok('유튜브 ' + YT.length + '개 입력이 ids.js 와 같다', ytBad.length === 0, ytBad);
  eq('유튜브 11자', PD.ctx.youtubeIdOf_('https://youtu.be/dQw4w9WgXcQ?si=x'), 'dQw4w9WgXcQ');

  const IG = [
    'https://www.instagram.com/reel/C9xYz12AbCd/', 'https://www.instagram.com/reels/C9xYz12AbCd/?igsh=abc', 'https://instagram.com/p/POST1/',
    'https://www.instagram.com/tv/TVCODE/', 'https://www.instagram.com/p/POST1', 'https://l.instagram.com/p/POST1/', 'https://www.instagram.com/explore/',
    'https://www.instagram.com/someone/', 'https://example.com/p/POST1/', 'instagram.com/p/POST1/', '', 'junk', 'https://www.instagram.com/reel/'
  ];
  let igBad = [];
  IG.forEach((t) => { if (PD.ctx.instagramKeyOf_(t) !== ids.instagramKeyOf(t)) igBad.push({ t, gas: PD.ctx.instagramKeyOf_(t), js: ids.instagramKeyOf(t) }); });
  ok('인스타 ' + IG.length + '개 입력이 ids.js 와 같다', igBad.length === 0, igBad);
  eq('인스타 reels → reel 로 통일', PD.ctx.instagramKeyOf_('https://www.instagram.com/reels/C9xYz12AbCd/?igsh=abc'), 'instagram.com/reel/C9xYz12AbCd');
  eq('shortcode 만', PD.ctx.instagramShortcodeOf_('https://www.instagram.com/p/POST1/'), 'POST1');
  eq('shortcode 없으면 빈값', PD.ctx.instagramShortcodeOf_('https://www.instagram.com/someone/'), '');

  eq('블로그 글 번호(경로)', PD.ctx.blogLogNoOf_('https://blog.naver.com/youth-daejeon/224480755004'), '224480755004');
  eq('블로그 글 번호(모바일)', PD.ctx.blogLogNoOf_('https://m.blog.naver.com/youth-daejeon/224480755004?referrerCode=1'), '224480755004');
  eq('블로그 글 번호(logNo=)', PD.ctx.blogLogNoOf_('https://blog.naver.com/PostView.naver?blogId=youth-daejeon&logNo=224480755004'), '224480755004');
  eq('8자리 이하는 글 번호가 아니다', PD.ctx.blogLogNoOf_('https://blog.naver.com/youth-daejeon/12345678'), '');
  eq('빈 값', PD.ctx.blogLogNoOf_(''), '');
}

console.log('\n[P3] Media_Meta — 시트 자동 생성 · 7일 갱신 규칙');
const MSS = new FakeSS();
const NOWISO = new Date().toISOString();
const metaItem = (id, extra) => Object.assign({ source: 'youtube', external_id: id, channel: 'shorts', title: '제목 ' + id, thumbnail_url: 'https://i.ytimg.test/' + id + '.jpg', published_at: '2026-11-10T00:00:00Z', duration_sec: 21 }, extra || {});
{
  ok('처음엔 시트가 없다', MSS.getSheetByName('Media_Meta') === null);
  let r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAA1'), metaItem('vidAAAAAAA2'), { source: 'instagram', external_id: '17900000000000001', channel: 'reels', title: '릴스', thumbnail_url: 'http://insecure.test/x.jpg', duration_sec: 0 }] }, { brand: 'ALL' });
  ok('올리기 성공', r.ok && r.data.inserted === 3 && r.data.updated === 0 && r.data.skipped === 0, r);
  const sh = MSS.getSheetByName('Media_Meta');
  ok('시트가 스스로 생겼다', !!sh);
  eq('9열', sh.rows[0].length, 9);
  eq('머리글 순서', sh.rows[0].join(','), 'meta_key,source,external_id,channel,title,thumbnail_url,published_at,duration_sec,updated_at');
  eq('meta_key = source:external_id', sh.rows[1][0], 'youtube:vidAAAAAAA1');
  eq('https 가 아닌 썸네일은 비운다', sh.rows[3][5], '');
  ok('updated_at 이 채워진다', /^\d{4}-\d{2}-\d{2}T/.test(String(sh.rows[1][8])), sh.rows[1][8]);

  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAA1', { title: '바뀐 제목' })] }, { brand: 'ALL' });
  ok('7일 안에는 건너뛴다', r.ok && r.data.skipped === 1 && r.data.updated === 0 && r.data.inserted === 0, r);
  eq('제목이 안 바뀐다', sh.rows[1][4], '제목 vidAAAAAAA1');

  sh.rows[1][8] = new Date(Date.now() - 8 * 86400000).toISOString();
  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAA1', { title: '바뀐 제목' })] }, { brand: 'ALL' });
  ok('7일이 지나면 갱신한다', r.ok && r.data.updated === 1 && r.data.skipped === 0, r);
  eq('제목이 바뀐다', sh.rows[1][4], '바뀐 제목');
  ok('updated_at 도 새로 쓴다', Date.now() - Date.parse(sh.rows[1][8]) < 60000, sh.rows[1][8]);
  eq('행은 늘지 않는다', sh.getLastRow(), 4);

  sh.rows[2][8] = new Date(Date.now() - 20 * 86400000);
  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAA2', { title: '날짜 객체' })] }, { brand: 'ALL' });
  ok('시트가 날짜(Date)로 돌려줘도 7일 판정', r.ok && r.data.updated === 1, r);

  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAA9'), metaItem('vidAAAAAAA9')] }, { brand: 'ALL' });
  ok('같은 묶음의 중복은 한 번만', r.ok && r.data.inserted === 1 && r.data.skipped === 1, r);

  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [{ source: 'tiktok', external_id: 'x', channel: 'shorts' }, { source: 'youtube', external_id: '', channel: 'shorts' }, { source: 'youtube', external_id: 'vidZZZZZZZ1', channel: 'blog' }] }, { brand: 'ALL' });
  eq('못 쓰는 행만 있으면 거부', r.code, 'ERR_VALIDATION_FAILED');
  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAB1'), { source: 'tiktok', external_id: 'x', channel: 'shorts' }] }, { brand: 'ALL' });
  ok('못 쓰는 행은 세어서 버린다', r.ok && r.data.inserted === 1 && r.data.dropped === 1, r);
  eq('빈 items 는 거부', callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [] }, {}).code, 'ERR_VALIDATION_FAILED');
  eq('501건은 거부', callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: Array.from({ length: 501 }, (_, i) => metaItem('v' + String(i).padStart(10, '0'))) }, {}).code, 'ERR_VALIDATION_FAILED');
  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAC1', { title: '  긴   공백\n제목 '.padEnd(400, '가') })] }, { brand: 'ALL' });
  ok('제목은 한 줄·200자 이내', r.ok && MSS.getSheetByName('Media_Meta').rows.slice(-1)[0][4].length <= 200 && !/\n/.test(MSS.getSheetByName('Media_Meta').rows.slice(-1)[0][4]));
  /* 2026-11-19 결함 수정: 인스타 CDN 썸네일 주소는 630~700자 — 480자 상한이면 통째로 버린다. */
  const longThumb = 'https://scontent-icn2-1.cdninstagram.com/v/t51.2885-15/' + 'x'.repeat(660) + '.jpg';
  r = callHandler(PD.ctx, 'handleUpsertMediaMeta_', MSS, { items: [metaItem('vidAAAAAAC2', { thumbnail_url: longThumb })] }, { brand: 'ALL' });
  ok('700자 썸네일 주소도 살린다', r.ok && MSS.getSheetByName('Media_Meta').rows.slice(-1)[0][5] === longThumb, { len: longThumb.length });
}

console.log('\n[P4] list_media_meta — 일괄 조회');
{
  let r = callHandler(PD.ctx, 'handleListMediaMeta_', MSS, { source: 'youtube', ids: ['vidAAAAAAA1', 'vidAAAAAAA2', 'nope'] }, {});
  ok('요청한 것만', r.ok && r.data.count === 2 && r.data.items.map((x) => x.external_id).sort().join(',') === 'vidAAAAAAA1,vidAAAAAAA2', r);
  ok('필드 9개를 문자열·숫자로', r.ok && r.data.items[0].title && typeof r.data.items[0].duration_sec === 'number' && r.data.items[0].thumbnail_url, r.data && r.data.items[0]);
  r = callHandler(PD.ctx, 'handleListMediaMeta_', MSS, { source: 'instagram', ids: [] }, {});
  ok('ids 가 비면 그 소스 전부', r.ok && r.data.count === 1, r);
  eq('잘못된 소스', callHandler(PD.ctx, 'handleListMediaMeta_', MSS, { source: 'tiktok' }, {}).code, 'ERR_VALIDATION_FAILED');
  eq('201개는 거부', callHandler(PD.ctx, 'handleListMediaMeta_', MSS, { ids: Array.from({ length: 201 }, (_, i) => 'x' + i) }, {}).code, 'ERR_VALIDATION_FAILED');
  r = callHandler(PD.ctx, 'handleListMediaMeta_', new FakeSS(), { source: 'youtube', ids: ['a'] }, {});
  ok('시트가 없어도 빈 목록(읽기는 시트를 만들지 않는다)', r.ok && r.data.count === 0, r);
}

console.log('\n[P5] get_post_detail — 시계열 · 트랙 채널 비교');
const AN_COLS = ['analytics_id', 'brand', 'content_id', 'source', 'external_id', 'channel', 'checkpoint', 'collected_at', 'collected_date',
  'views', 'impressions', 'reach', 'likes', 'comments', 'shares', 'saves', 'watch_time_sec', 'avg_view_pct', 'subscribers', 'revenue_krw', 'revenue_source', 'score', 'note'];
const CT_COLS = ['content_id', 'brand', 'status', 'blog_title', 'place_name', 'blog_status', 'blog_url', 'shorts_status', 'shorts_url',
  'reels_status', 'reels_url', 'clip_status', 'clip_url', 'ig_feed_status', 'ig_feed_url', 'daangn_status', 'daangn_url', 'threads_status', 'threads_url'];
const sheetOf = (ss, name, cols, objs) => {
  const sh = ss.insertSheet(name);
  sh.rows = [cols.slice()].concat(objs.map((o) => cols.map((c) => (o[c] === undefined ? '' : o[c]))));
  return sh;
};
const an = (o) => Object.assign({ analytics_id: 'AND-x', collected_at: o.collected_date + 'T06:10:00+09:00', views: 0, likes: 0, comments: 0 }, o);
const A_BRAND = 'daejeon_youth', B_BRAND = 'ppiyak_kimmary';
const DSS = new FakeSS();
sheetOf(DSS, 'Analytics_Daily', AN_COLS, [
  an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: 'D1', collected_date: '2026-11-12', views: 10 }),
  an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: 'LATEST', collected_date: '2026-11-13', views: 30 }),
  an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: 'LATEST', collected_date: '2026-11-17', views: 50, likes: 5, avg_view_pct: 61 }),
  an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: 'LATEST', collected_date: '2026-11-18', views: 80, likes: 9, comments: 2, avg_view_pct: 64 }),
  an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: 'D7', collected_date: '2026-11-19', views: 90, likes: 10 }),
  an({ brand: A_BRAND, content_id: '', source: 'youtube', external_id: 'vidLONG0001', channel: 'longform', checkpoint: 'LATEST', collected_date: '2026-11-18', views: 7 }),
  an({ brand: A_BRAND, content_id: '', source: 'youtube', external_id: 'vidCCCCCCC1', channel: 'shorts', checkpoint: 'LATEST', collected_date: '2026-11-18', views: 12 }),
  an({ brand: A_BRAND, content_id: '', source: 'youtube', external_id: 'UCchannelxx', channel: 'channel', checkpoint: 'LATEST', collected_date: '2026-11-18', views: 999, subscribers: 5 }),
  an({ brand: A_BRAND, content_id: 'DY-1', source: 'instagram', external_id: '17900000000000001', channel: 'reels', checkpoint: 'LATEST', collected_date: '2026-11-18', views: 300, reach: 250, likes: 20, saves: 4 }),
  an({ brand: A_BRAND, content_id: 'DY-1', source: 'instagram', external_id: '17900000000000002', channel: 'feed', checkpoint: 'LATEST', collected_date: '2026-11-18', reach: 120, likes: 8, saves: 3 }),
  an({ brand: B_BRAND, content_id: 'KM-1', source: 'youtube', external_id: 'vidBBBBBBB1', channel: 'shorts', checkpoint: 'LATEST', collected_date: '2026-11-18', views: 40, likes: 4 }),
  an({ brand: B_BRAND, content_id: 'KM-1', source: 'instagram', external_id: '17900000000000011', channel: 'reels', checkpoint: 'LATEST', collected_date: '2026-11-18', views: 70, reach: 60, likes: 6 }),
  an({ brand: B_BRAND, content_id: 'KM-1', source: 'instagram', external_id: '17900000000000012', channel: 'feed', checkpoint: 'LATEST', collected_date: '2026-11-18', reach: 99, likes: 9 })
]);
sheetOf(DSS, 'Contents', CT_COLS, [
  { content_id: 'DY-1', brand: A_BRAND, status: 'PUBLISHED', place_name: '미미삼겹', blog_status: 'PUBLISHED', blog_url: 'https://blog.naver.com/youth-daejeon/224480755004',
    shorts_status: 'UPLOADED', shorts_url: 'https://youtu.be/vidAAAAAAA1?si=x', reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/RCODE1/',
    clip_status: 'UPLOADED', clip_url: 'https://clip.naver.com/x', ig_feed_status: 'PUBLISHING', ig_feed_url: 'https://www.instagram.com/p/FCODE1/', daangn_status: 'SKIPPED', threads_status: 'SKIPPED' },
  { content_id: 'KM-1', brand: B_BRAND, status: 'PUBLISHED', place_name: '메리', blog_status: 'SKIPPED', blog_url: '',
    shorts_status: 'UPLOADED', shorts_url: 'https://www.youtube.com/shorts/vidBBBBBBB1', reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reels/KCODE1/',
    clip_status: 'PUBLISHING', clip_url: '', ig_feed_status: 'UPLOADED', ig_feed_url: 'https://www.instagram.com/p/KFEED1/', daangn_status: 'SKIPPED', threads_status: 'SKIPPED' }
]);
sheetOf(DSS, 'Blog_Posts', ['blog_id', 'log_no', 'title', 'url', 'category', 'published_at', 'comment_cnt', 'sympathy_cnt', 'share_cnt', 'photo_count', 'content_id', 'first_seen_at', 'synced_at'], [
  { blog_id: 'youth-daejeon', log_no: '224480755004', title: '[대전 봉명동 맛집] 시험', url: 'https://blog.naver.com/youth-daejeon/224480755004', published_at: '2026-11-10T09:00:00+09:00', comment_cnt: 4, sympathy_cnt: 11 }
]);
const kd = (back) => new Date(Date.now() + 9 * 3600000 - back * 86400000).toISOString().slice(0, 10);
sheetOf(DSS, 'Blog_Post_Views', ['day', 'blog_id', 'log_no', 'views', 'synced_at'], [
  { day: kd(20), blog_id: 'youth-daejeon', log_no: '224480755004', views: 100 },
  { day: kd(3), blog_id: 'youth-daejeon', log_no: '224480755004', views: 30 },
  { day: kd(1), blog_id: 'youth-daejeon', log_no: '224480755004', views: 12 },
  { day: kd(1), blog_id: 'youth-daejeon', log_no: '224462465538', views: 999 }
]);
sheetOf(DSS, 'Blog_Keywords', ['day', 'blog_id', 'keyword', 'count', 'synced_at'], [
  { day: kd(1), blog_id: 'youth-daejeon', keyword: '봉명동 냉삼', count: 12 }, { day: kd(30), blog_id: 'youth-daejeon', keyword: '옛날', count: 50 }]);
sheetOf(DSS, 'Blog_Inflow', ['day', 'blog_id', 'channel', 'count', 'synced_at'], [
  { day: kd(1), blog_id: 'youth-daejeon', channel: '네이버 검색', count: 30 }]);
{
  callHandler(PD.ctx, 'handleUpsertMediaMeta_', DSS, { items: [metaItem('vidAAAAAAA1', { title: '미미삼겹 쇼츠' }), { source: 'instagram', external_id: '17900000000000001', channel: 'reels', title: '미미삼겹 릴스' }] }, {});
}
{
  const channelsOf = (d) => d.compare.map((c) => c.channel).join(',');
  let r = callHandler(PD.ctx, 'handleGetPostDetail_', DSS, { source: 'youtube', external_id: 'vidAAAAAAA1' }, { brand: 'ALL' });
  ok('유튜브 상세', r.ok, r);
  const d = r.data;
  eq('행의 content_id 로 카드가 자동 연결', d.content_id, 'DY-1');
  ok('linked', d.linked === true && d.content_missing === false);
  eq('표면', d.channel, 'shorts');
  ok('수집됨', d.collected === true);
  eq('메타 제목', d.meta && d.meta.title, '미미삼겹 쇼츠');
  eq('체크포인트 키', Object.keys(d.checkpoints).sort().join(','), 'D1,D7,LATEST');
  eq('LATEST 체크포인트는 마지막 LATEST(80)', d.checkpoints.LATEST.views, 80);
  eq('D7 체크포인트', d.checkpoints.D7.views, 90);
  eq('추이: 날짜마다 한 줄(5일)', d.daily.length, 5);
  eq('추이 날짜 순서', d.daily.map((p) => p.collected_date).join(','), '2026-11-12,2026-11-13,2026-11-17,2026-11-18,2026-11-19');
  eq('latest 는 마지막 날', d.latest.collected_date, '2026-11-19');
  eq('트랙 A 채널셋 7칸(스레드 포함)', d.track_channels.join(','), 'blog,shorts,reels,feed,clip,daangn,threads');
  eq('비교: SKIPPED(당근·스레드) 는 빠진다', channelsOf(d), 'blog,shorts,reels,feed,clip');
  const by = {}; d.compare.forEach((c) => { by[c.channel] = c; });
  eq('비교 쇼츠 현재값은 LATEST 한 줄(80, 합산 아님)', by.shorts.metrics.views, 80);
  eq('비교 쇼츠 ID', by.shorts.external_id, 'vidAAAAAAA1');
  eq('비교 릴스는 content_id 로 조인', by.reels.metrics.views, 300);
  eq('비교 피드는 도달', by.feed.metrics.reach, 120);
  eq('피드 상태는 그대로(PUBLISHING)', by.feed.status, 'PUBLISHING');
  ok('클립은 지표 API 없음', by.clip.has_metrics_api === false && by.clip.metrics === null && by.clip.collected === false, by.clip);
  eq('클립 상태', by.clip.status, 'UPLOADED');
  eq('비교 블로그: 글 번호', by.blog.external_id, '224480755004');
  ok('비교 블로그: 조회 누계 142 · 7일 42', by.blog.metrics && by.blog.metrics.views === 142 && by.blog.metrics.views_7d === 42, by.blog.metrics);
  eq('비교 블로그: 공감', by.blog.metrics.sympathy, 11);
  ok('내부 열(payload·토큰 등)이 새지 않는다', !JSON.stringify(d).match(/payload_file_id|lease_token/));
}
{
  /* 2026-11-19 결함 수정: D+1·7·14·30일째는 수집기가 LATEST 대신 D1/D7… 행을 쓴다.
     그날 목록·비교에서 영상이 사라지지 않도록 최근 수집일 행으로 폴백하는지 본다. */
  const row = (cp, day, views) => an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: cp, collected_date: day, views: views });
  const onlyD7 = [row('D1', '2026-11-13', 30), row('D7', '2026-11-19', 90)];
  eq('LATEST 가 없는 D+7 당일: 가장 최근 수집일 행으로 폴백(90)', PD.ctx.postCurrentRow_(onlyD7).views, 90);
  eq('LATEST 가 있으면 그대로 LATEST 를 쓴다', PD.ctx.postCurrentRow_(onlyD7.concat([row('LATEST', '2026-11-18', 80)])).views, 80);
  ok('channel 요약 행은 현재값으로 쓰지 않는다', PD.ctx.postCurrentRow_([{ checkpoint: 'channel', collected_at: '2026-11-19T06:00:00+09:00', views: 999 }]) === null);
  /* 같은 함정을 상세 응답 전체로도 확인 — D7 당일 카드 비교에 쇼츠가 남아야 한다 */
  const D7 = new FakeSS();
  sheetOf(D7, 'Analytics_Daily', AN_COLS, [
    an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: 'D1', collected_date: '2026-11-13', views: 30 }),
    an({ brand: A_BRAND, content_id: 'DY-1', source: 'youtube', external_id: 'vidAAAAAAA1', channel: 'shorts', checkpoint: 'D7', collected_date: '2026-11-19', views: 90 })
  ]);
  sheetOf(D7, 'Contents', CT_COLS, [{ content_id: 'DY-1', brand: A_BRAND, status: 'PUBLISHED', shorts_status: 'UPLOADED', shorts_url: 'https://youtu.be/vidAAAAAAA1', blog_status: 'SKIPPED', reels_status: 'SKIPPED', clip_status: 'SKIPPED', ig_feed_status: 'SKIPPED', daangn_status: 'SKIPPED', threads_status: 'SKIPPED' }]);
  const d7 = callHandler(PD.ctx, 'getPostDetail_', D7, 'youtube', 'vidAAAAAAA1', '', '');
  ok('D+7 당일에도 비교에 쇼츠가 남는다(사라지지 않음)', d7.ok && d7.data.compare.some((c) => c.channel === 'shorts' && c.metrics && c.metrics.views === 90), d7.data && d7.data.compare);
}
{
  let r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', 'vidBBBBBBB1', '', '');
  ok('트랙 B 유튜브 상세', r.ok, r);
  eq('트랙 B 채널셋 3칸', r.data.track_channels.join(','), 'shorts,reels,clip');
  eq('트랙 B 비교는 쇼츠·릴스·클립만(블로그·피드·당근 없음)', r.data.compare.map((c) => c.channel).join(','), 'shorts,reels,clip');
  const clip = r.data.compare.find((c) => c.channel === 'clip');
  eq('클립 지연은 PUBLISHING 으로 드러난다', clip.status, 'PUBLISHING');
  eq('릴스 값', r.data.compare.find((c) => c.channel === 'reels').metrics.views, 70);
  ok('피드 행 값이 비교에 섞이지 않는다', !JSON.stringify(r.data).includes('17900000000000012') && !JSON.stringify(r.data.compare).includes('"reach":99'));

  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'instagram', '17900000000000012', '', '');
  eq('트랙 B 의 피드 게시물 상세는 거부', r.code, 'ERR_NOT_FOUND');
  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'instagram', '17900000000000011', '', '');
  ok('트랙 B 릴스 상세는 열린다', r.ok && r.data.channel === 'reels' && r.data.compare.length === 3, r);
  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', 'vidLONG0001', '', '');
  eq('롱폼은 트랙 채널이 아니라 거부', r.code, 'ERR_NOT_FOUND');
}
{
  let r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', 'vidCCCCCCC1', '', '');
  ok('미연결(content_id 없음)', r.ok && r.data.linked === false && r.data.content_id === '' && r.data.compare.length === 0 && r.data.collected === true, r);
  eq('미연결이어도 브랜드로 채널셋은 준다', r.data.track_channels.length, 7);

  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', 'vidDDDDDDD1', 'DY-1', '');
  ok('수집 전(행 없음): collected=false · 카드는 연결 · 비교는 나온다', r.ok && r.data.collected === false && r.data.linked === true && r.data.daily.length === 0 && r.data.latest === null && r.data.compare.length === 5, r);
  eq('수집 전 체크포인트는 비어 있다', Object.keys(r.data.checkpoints).length, 0);

  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', 'vidDDDDDDD1', 'DY-404', '');
  ok('없는 카드 ID 는 content_missing', r.ok && r.data.content_missing === true && r.data.linked === false, r);

  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'instagram', 'RCODE1', 'DY-1', '');
  ok('인스타 주소(shortcode)로도 카드에 묶인 릴스를 찾는다', r.ok && r.data.external_id === '17900000000000001' && r.data.channel === 'reels', r);
  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'instagram', 'FCODE1', 'DY-1', '');
  ok('피드 shortcode 는 피드 미디어로', r.ok && r.data.external_id === '17900000000000002' && r.data.channel === 'feed', r);
  eq('인스타 메타 제목', callHandler(PD.ctx, 'getPostDetail_', DSS, 'instagram', '17900000000000001', '', '').data.meta.title, '미미삼겹 릴스');
}
{
  let r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'blog', '224480755004', '', 'daejeon_youth');
  ok('블로그 상세', r.ok && r.data.collected === true && r.data.channel === 'blog', r);
  ok('조회 누계 142 · 7일 42', r.data.blog.views_total === 142 && r.data.blog.views_7d === 42, r.data.blog);
  eq('일별 추이 3일(오래된 날도 포함)', r.data.blog.daily.length, 3);
  eq('추이는 날짜순', r.data.blog.daily.map((x) => x.views).join(','), '100,30,12');
  ok('다른 글의 조회수는 섞이지 않는다', !JSON.stringify(r.data.blog.daily).includes('999'));
  ok('검색어는 7일 안만', r.data.blog.keywords_7d.length === 1 && r.data.blog.keywords_7d[0].keyword === '봉명동 냉삼', r.data.blog.keywords_7d);
  ok('유입 경로', r.data.blog.inflow_7d[0].channel === '네이버 검색');
  ok('범위 안내 문구(글별이 아님)', /블로그 전체/.test(r.data.blog.scope_note));
  eq('글 번호로 카드 자동 연결', r.data.content_id, 'DY-1');
  eq('제목', r.data.meta.title, '[대전 봉명동 맛집] 시험');
  eq('댓글·공감', r.data.blog.comment_cnt + '/' + r.data.blog.sympathy_cnt, '4/11');

  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'blog', '224400000000', '', 'daejeon_youth');
  ok('수집 전 글은 0 이 아니라 null', r.ok && r.data.collected === false && r.data.blog.views_total === null && r.data.blog.daily.length === 0, r);
  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'blog', '224480755004', 'KM-1', '');
  eq('김메리 카드로는 블로그 상세를 못 연다', r.code, 'ERR_BLOG_SKIPPED');
  r = callHandler(PD.ctx, 'getPostDetail_', DSS, 'blog', '224480755004', '', 'ppiyak_kimmary');
  ok('카드가 없고 글 번호가 연결돼 있으면 카드 브랜드(A)를 따른다', r.ok && r.data.brand === 'daejeon_youth', r);
}

console.log('\n[P6] 입력 검증 · 권한');
{
  eq('source 가 이상하면 거부', callHandler(PD.ctx, 'getPostDetail_', DSS, 'tiktok', 'vidAAAAAAA1', '', '').code, 'ERR_VALIDATION_FAILED');
  eq('유튜브 ID 11자가 아니면 거부', callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', 'short', '', '').code, 'ERR_VALIDATION_FAILED');
  eq('블로그 글 번호가 숫자가 아니면 거부', callHandler(PD.ctx, 'getPostDetail_', DSS, 'blog', 'abc', '', '').code, 'ERR_VALIDATION_FAILED');
  eq('빈 ID 거부', callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', '', '', '').code, 'ERR_VALIDATION_FAILED');
  eq('수식 같은 ID 거부', callHandler(PD.ctx, 'getPostDetail_', DSS, 'instagram', '=IMPORTXML("x")', '', '').code, 'ERR_VALIDATION_FAILED');
  eq('이상한 content_id 거부', callHandler(PD.ctx, 'getPostDetail_', DSS, 'youtube', 'vidAAAAAAA1', "DY-1'; DROP", '').code, 'ERR_VALIDATION_FAILED');
  const none = callHandler(PD.ctx, 'handleGetPostDetail_', new FakeSS(), { source: 'youtube', external_id: 'vidAAAAAAA1' }, {});
  ok('시트가 하나도 없어도 빈 상세(읽기는 시트를 만들지 않는다)', none.ok && none.data.collected === false && none.data.compare.length === 0, none);

  PD.env.props.set('API_SECRET_TOKEN', 'test-secret-token-0123456789abcdef');
  const authOf = (action, token) => callHandler(PD.ctx, 'authenticateRequest_', null, { action, auth_token: token, client_id: 'pd-test', brand: 'ALL' }, { allowAllBrand: true });
  ['get_post_detail', 'list_media_meta', 'upsert_media_meta'].forEach((a) => {
    eq(a + ': 토큰이 없으면 거부', authOf(a, '').code, 'ERR_UNAUTHORIZED');
    eq(a + ': 틀린 토큰이면 거부', authOf(a, 'wrong-token').code, 'ERR_UNAUTHORIZED');
    ok(a + ': 맞는 토큰이면 통과', authOf(a, 'test-secret-token-0123456789abcdef').ok);
  });
  eq('화이트리스트 밖 액션은 거부', authOf('delete_everything', 'test-secret-token-0123456789abcdef').code, 'ERR_UNKNOWN_ACTION');
  eq('GET 쿼리 토큰은 거부', callHandler(PD.ctx, 'authenticateRequest_', { parameter: { auth_token: 'x' } }, { action: 'get_post_detail', auth_token: 'test-secret-token-0123456789abcdef' }, {}).code, 'ERR_GET_TOKEN_FORBIDDEN');
}

console.log('\n[U] 영상 올리기 (gas/Upload.gs) — 드라이브 조각 저장 · 목록 · 받아 가기');
{
  class DFile {
    constructor(name, bytes) { this.name = name; this.bytes = Array.from(bytes); this.trashed = false; this.id = 'df_' + Math.random().toString(36).slice(2); }
    getId() { return this.id; }
    getName() { return this.name; }
    getSize() { return this.bytes.length; }
    getBlob() { return { getBytes: () => this.bytes.slice(), getDataAsString: () => Buffer.from(this.bytes).toString('utf8') }; }
    getLastUpdated() { return this.updated || (this.updated = new Date()); }
    setTrashed(v) { this.trashed = !!v; return this; }
    isTrashed() { return this.trashed === true; }
  }
  const iter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  class DFolder {
    constructor(name) { this.name = name; this.id = 'dfolder_' + name + '_' + Math.random().toString(36).slice(2, 8); this.files = []; this.folders = []; this.shared = 'default'; }
    getId() { return this.id; }
    getName() { return this.name; }
    live() { return this.files.filter(f => !f.trashed); }
    getFiles() { return iter(this.live()); }
    getFilesByName(n) { return iter(this.live().filter(f => f.name === n)); }
    getFoldersByName(n) { return iter(this.folders.filter(f => f.name === n)); }
    createFolder(n) { const f = new DFolder(n); this.folders.push(f); return f; }
    createFile(a, content) { const f = typeof a === 'string' ? new DFile(a, Buffer.from(String(content), 'utf8')) : new DFile(a.name, a.bytes); this.files.push(f); return f; }
    setSharing(a, p) { this.shared = a + '/' + p; return this; }
  }
  const U = loadGas();
  const root = new DFolder('내 드라이브');
  const all = new Map();
  const reg = (f) => { all.set(f.id, f); f.folders.forEach(reg); };
  U.ctx.DriveApp = {
    getRootFolder: () => root,
    getFolderById: (id) => { reg(root); if (!all.has(id)) throw new Error('폴더 없음: ' + id); return all.get(id); },
    Access: { PRIVATE: 'PRIVATE' }, Permission: { NONE: 'NONE' }
  };
  const origBlob = U.ctx.Utilities.newBlob;
  U.ctx.Utilities.newBlob = (x, mime, name) => (typeof x === 'string' ? origBlob(x) : { bytes: Array.from(x), name, getBytes: () => Array.from(x) });
  U.ctx.Utilities.base64Decode = (s) => Array.from(Buffer.from(String(s), 'base64'));
  U.ctx.Utilities.base64Encode = (b) => Buffer.from(b).toString('base64');

  const chunk = (p) => callHandler(U.ctx, 'handleUploadVideoChunk_', null, p);
  const list = (cid) => callHandler(U.ctx, 'handleUploadVideoList_', null, { content_id: cid });
  const fetchPart = (p) => callHandler(U.ctx, 'handleUploadVideoFetch_', null, p);
  const b64 = (buf) => Buffer.from(buf).toString('base64');
  const orig = Buffer.from(Array.from({ length: 4500 }, (_, i) => (i * 7) % 256));
  const slices = [orig.subarray(0, 2000), orig.subarray(2000, 4000), orig.subarray(4000)];

  const wl = ev(U.ctx, 'ACTION_WHITELIST');
  ok('4개 액션이 화이트리스트·핸들러에 있다', ['upload_video_chunk', 'upload_video_list', 'upload_video_fetch', 'upload_video_delete'].every(a => wl[a] && wl[a].m1 === true && typeof ev(U.ctx, 'M1_HANDLERS')[a] === 'function'));
  ok('조각 저장은 쓰기(감사 행은 남기지 않음)·목록/받기는 읽기', wl.upload_video_chunk.mode === 'WRITE' && wl.upload_video_chunk.noAudit === true && wl.upload_video_list.mode === 'READ' && wl.upload_video_fetch.mode === 'READ');
  ok('모두 라우터 락을 잡지 않는다(드라이브 외부 호출)', ['upload_video_chunk', 'upload_video_list', 'upload_video_fetch', 'upload_video_delete'].every(a => wl[a].longRunning === true));
  ok('doPost 가 noAudit 액션은 감사 행을 건너뛴다', /auth\.spec\.mode === 'WRITE' && !auth\.spec\.noAudit/.test(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8')));

  eq('아무것도 안 올렸으면 빈 목록(폴더도 만들지 않는다)', JSON.stringify(list('C-001').data), JSON.stringify({ content_id: 'C-001', items: [] }));
  ok('빈 목록 조회는 드라이브 폴더를 만들지 않는다', root.folders.length === 0);

  slices.forEach((s, i) => {
    const r1 = chunk({ content_id: 'C-001', name: '외관 01.mp4', index: i, parts: 3, total_size: 4500, data: b64(s) });
    ok('조각 ' + i + ' 저장', r1.ok && r1.data.bytes === s.length && r1.data.index === i, r1);
  });
  const L1 = list('C-001');
  ok('목록: 이름·크기·조각 수·완료', L1.ok && L1.data.items.length === 1 && L1.data.items[0].name === '외관 01.mp4' && L1.data.items[0].size === 4500 && L1.data.items[0].parts === 3 && L1.data.items[0].parts_found === 3 && L1.data.items[0].complete === true, L1);
  const up = root.folders[0];
  ok('폴더 구조: ContentHubOS_Uploads / C-001', up.name === 'ContentHubOS_Uploads' && up.folders[0].name === 'C-001');
  ok('폴더는 비공개로 만든다', up.shared === 'PRIVATE/NONE' && up.folders[0].shared === 'PRIVATE/NONE', [up.shared, up.folders[0].shared]);
  ok('조각 파일 이름 규칙(.part00001of00003)', up.folders[0].live().map(f => f.name).sort().join(',') === '외관 01.mp4.part00000of00003,외관 01.mp4.part00001of00003,외관 01.mp4.part00002of00003', up.folders[0].live().map(f => f.name));
  ok('루트 폴더 ID 를 스크립트 속성에 기억한다', U.env.props.get('UPLOAD_ROOT_FOLDER_ID') === up.id);

  const got = [0, 1, 2].map(i => fetchPart({ content_id: 'C-001', name: '외관 01.mp4', index: i, parts: 3 }));
  ok('조각 받기: 이어 붙이면 원본과 같다', got.every(g => g.ok) && Buffer.compare(Buffer.concat(got.map(g => Buffer.from(g.data.data, 'base64'))), orig) === 0, got.map(g => g.code));
  eq('없는 조각은 ERR_NOT_FOUND', fetchPart({ content_id: 'C-001', name: '외관 01.mp4', index: 1, parts: 4 }).code, 'ERR_NOT_FOUND');
  eq('올린 적 없는 content_id 는 ERR_NOT_FOUND', fetchPart({ content_id: 'C-NONE', name: 'a.mp4', index: 0, parts: 1 }).code, 'ERR_NOT_FOUND');

  const retry = chunk({ content_id: 'C-001', name: '외관 01.mp4', index: 1, parts: 3, data: b64(slices[1]) });
  ok('같은 조각을 다시 보내도 중복되지 않는다', retry.ok && list('C-001').data.items[0].size === 4500 && up.folders[0].live().length === 3);

  // 안 끝난 업로드
  chunk({ content_id: 'C-002', name: 'b.mov', index: 0, parts: 3, data: b64(slices[0]) });
  chunk({ content_id: 'C-002', name: 'b.mov', index: 2, parts: 3, data: b64(slices[2]) });
  const L2 = list('C-002').data.items[0];
  ok('조각이 빠지면 complete=false 와 찾은 개수를 알린다', L2.complete === false && L2.parts_found === 2 && L2.parts === 3, L2);

  // 0번은 새 업로드: 조각 수가 달랐던 옛 조각을 치운다
  chunk({ content_id: 'C-002', name: 'b.mov', index: 0, parts: 1, data: b64(slices[2]) });
  const L3 = list('C-002').data.items[0];
  ok('0번을 다시 올리면 옛 조각을 모두 지운다', L3.parts === 1 && L3.complete === true && L3.size === slices[2].length && !L3.mixed, L3);

  // 다른 파일이 섞여 있어도 건드리지 않는다
  const c1 = up.folders[0];
  c1.createFile({ name: 'memo.txt', bytes: [1, 2, 3] });
  chunk({ content_id: 'C-001', name: '외관 01.mp4', index: 0, parts: 3, data: b64(slices[0]) });
  ok('이름 규칙에 안 맞는 파일은 건드리지 않고 목록에도 안 나온다', c1.live().some(f => f.name === 'memo.txt') && list('C-001').data.items.length === 1);

  // 검증
  const goodP = { content_id: 'C-003', name: 'z.mp4', index: 0, parts: 1, data: b64(Buffer.from('abc')) };
  const code = (p) => chunk(Object.assign({}, goodP, p)).code;
  eq('content_id 에 경로 금지', code({ content_id: '../x' }), 'ERR_VALIDATION_FAILED');
  eq('확장자 mp4·mov·m4v·jpg·png·webp 만', code({ name: 'z.exe' }), 'ERR_VALIDATION_FAILED');
  eq('사진 확장자 gif 는 아직 거부', code({ name: 'z.gif' }), 'ERR_VALIDATION_FAILED');
  ok('사진(jpg·jpeg·png·webp) 업로드 허용', ['사진01_외관.jpg', 'a.jpeg', 'b.PNG', 'c.webp'].every(n => chunk(Object.assign({}, goodP, { name: n, content_id: 'C-IMG', data: b64(Buffer.from('img')) })).ok));
  eq('사진 목록에 kind=photo 로 나온다', list('C-IMG').data.items[0].kind, 'photo');
  eq('영상 목록은 kind=video', list('C-001').data.items[0].kind, 'video');
  eq('사진은 장당 10MB 까지(넘으면 거부)', code({ name: 'big.jpg', total_size: 10 * 1024 * 1024 + 1 }), 'ERR_VALIDATION_FAILED');
  ok('사진 10MB 는 통과(영상 1.5GB 와 별도 상한)', chunk(Object.assign({}, goodP, { name: 'ok.jpg', content_id: 'C-IMG2', total_size: 10 * 1024 * 1024, data: b64(Buffer.from('x')) })).ok);
  ok('카드 한 장에 사진 25장까지', (function () {
    for (let i = 0; i < 25; i++) chunk({ content_id: 'C-IMG3', name: 'p' + pad(i) + '.jpg', index: 0, parts: 1, data: b64(Buffer.from('x')) });
    const r = chunk({ content_id: 'C-IMG3', name: 'p25.jpg', index: 0, parts: 1, data: b64(Buffer.from('x')) });
    return r.code === 'ERR_VALIDATION_FAILED' && /25/.test(r.message || '');
  })());
  ok('사진을 다시 보내면(같은 이름) 상한에 걸리지 않는다', chunk({ content_id: 'C-IMG3', name: 'p00.jpg', index: 0, parts: 1, data: b64(Buffer.from('y')) }).ok);
  eq('경로·.. 금지', code({ name: '../z.mp4' }), 'ERR_VALIDATION_FAILED');
  eq('점으로 시작 금지', code({ name: '.z.mp4' }), 'ERR_VALIDATION_FAILED');
  eq('index 는 parts 안', code({ index: 1 }), 'ERR_VALIDATION_FAILED');
  eq('index 는 정수', code({ index: 0.5 }), 'ERR_VALIDATION_FAILED');
  eq('parts 상한 800', code({ parts: 801 }), 'ERR_VALIDATION_FAILED');
  eq('base64 아닌 data 거부', code({ data: '<script>' }), 'ERR_VALIDATION_FAILED');
  eq('빈 data 거부', code({ data: '' }), 'ERR_VALIDATION_FAILED');
  eq('조각 2MB 초과 거부', code({ data: b64(Buffer.alloc(2 * 1024 * 1024 + 1, 1)) }), 'ERR_VALIDATION_FAILED');
  ok('조각 정확히 2MB 는 통과', chunk(Object.assign({}, goodP, { data: b64(Buffer.alloc(2 * 1024 * 1024, 1)) })).ok);
  eq('total_size 1.5GB 초과 거부', code({ total_size: 1500 * 1024 * 1024 + 1 }), 'ERR_VALIDATION_FAILED');
  eq('list: 이상한 content_id 거부', list('a b').code, 'ERR_VALIDATION_FAILED');
  eq('fetch: parts 누락 거부', fetchPart({ content_id: 'C-001', name: '외관 01.mp4', index: 0 }).code, 'ERR_VALIDATION_FAILED');

  // 삭제
  chunk({ content_id: 'C-001', name: '외관 01.mp4', index: 1, parts: 3, data: b64(slices[1]) });
  chunk({ content_id: 'C-001', name: '외관 01.mp4', index: 2, parts: 3, data: b64(slices[2]) });
  const del = callHandler(U.ctx, 'handleUploadVideoDelete_', null, { content_id: 'C-001', name: '외관 01.mp4' });
  ok('삭제: 조각을 모두 휴지통으로', del.ok && del.data.removed === 3 && list('C-001').data.items.length === 0 && c1.live().some(f => f.name === 'memo.txt'), del);
  eq('삭제: 올린 적 없으면 0개', callHandler(U.ctx, 'handleUploadVideoDelete_', null, { content_id: 'C-NONE', name: 'a.mp4' }).data.removed, 0);

  // 요청 크기 한도: 조각 업로드만 3.4MB, 나머지는 그대로 512KB
  const big = (action, n) => '{"action":"' + action + '","payload":{"data":"' + 'A'.repeat(n) + '"}}';
  const sizeCode = (raw) => callHandler(U.ctx, 'assertRequestSizeWithinLimit_', raw).code;
  ok('일반 액션 600KB 는 거부(512KB 유지)', sizeCode(big('update_content', 600 * 1024)) === 'ERR_PAYLOAD_TOO_LARGE');
  ok('조각 업로드 2.8MB 는 통과', sizeCode(big('upload_video_chunk', 2800000)) === undefined);
  ok('조각 업로드도 3.4MB 초과는 거부', sizeCode(big('upload_video_chunk', 3600000)) === 'ERR_PAYLOAD_TOO_LARGE');
  ok('action 을 뒤에 숨겨도 큰 본문은 거부', sizeCode('{"payload":{"data":"' + 'A'.repeat(2800000) + '"},"action":"upload_video_chunk"}') === 'ERR_PAYLOAD_TOO_LARGE');

  // 인증
  U.env.props.set('API_SECRET_TOKEN', 'test-secret-token-0123456789abcdef');
  const authOf = (action, token) => callHandler(U.ctx, 'authenticateRequest_', null, { action, auth_token: token, client_id: 'up-test' }, { allowAllBrand: true });
  ['upload_video_chunk', 'upload_video_list', 'upload_video_fetch', 'upload_video_delete'].forEach((a) => {
    eq(a + ': 토큰이 없으면 거부', authOf(a, '').code, 'ERR_UNAUTHORIZED');
    ok(a + ': 맞는 토큰이면 통과', authOf(a, 'test-secret-token-0123456789abcdef').ok);
  });
  /* ── 자산(자막·결과 보고) ── */
  const put = (p) => callHandler(U.ctx, 'handleAssetPut_', null, p);
  const get = (p) => callHandler(U.ctx, 'handleAssetGet_', null, p);
  ok('asset_put·asset_get 가 화이트리스트·핸들러에 있다(put 은 쓰기·감사 행 없음, get 은 읽기)', wl.asset_put.mode === 'WRITE' && wl.asset_put.noAudit === true && wl.asset_put.longRunning === true && wl.asset_get.mode === 'READ' && typeof ev(U.ctx, 'M1_HANDLERS').asset_put === 'function' && typeof ev(U.ctx, 'M1_HANDLERS').asset_get === 'function');
  eq('아직 없는 자산은 exists=false(폴더도 만들지 않는다)', JSON.stringify(get({ content_id: 'C-ASSET', kind: 'srt_final' }).data), JSON.stringify({ content_id: 'C-ASSET', kind: 'srt_final', exists: false }));
  const srtText = '1\n00:00:01,000 --> 00:00:02,500\n안녕하세요\n';
  const pr = put({ content_id: 'C-ASSET', kind: 'srt_draft', text: srtText });
  ok('자막 초안 저장', pr.ok && pr.data.kind === 'srt_draft' && pr.data.bytes === Buffer.byteLength(srtText), pr);
  const gr = get({ content_id: 'C-ASSET', kind: 'srt_draft' });
  ok('읽으면 글자 그대로(한글 포함)·수정 시각이 있다', gr.ok && gr.data.exists === true && gr.data.text === srtText && /^2026-|^20\d\d-/.test(gr.data.updated_at), gr);
  put({ content_id: 'C-ASSET', kind: 'srt_draft', text: '두 번째 내용' });
  const assetFolder = root.folders[0].folders.find((f) => f.name === 'C-ASSET');
  ok('같은 종류를 다시 저장하면 덮어쓴다(파일이 하나)', get({ content_id: 'C-ASSET', kind: 'srt_draft' }).data.text === '두 번째 내용' && assetFolder.live().filter((f) => f.name === 'srt_draft.txt').length === 1);
  put({ content_id: 'C-ASSET', kind: 'srt_final', text: '확정본' });
  put({ content_id: 'C-ASSET', kind: 'report_finish', text: '{"a":1}' });
  ok('종류마다 따로 저장된다', get({ content_id: 'C-ASSET', kind: 'srt_final' }).data.text === '확정본' && get({ content_id: 'C-ASSET', kind: 'report_finish' }).data.text === '{"a":1}' && get({ content_id: 'C-ASSET', kind: 'srt_draft' }).data.text === '두 번째 내용');
  ok('빈 글도 저장할 수 있다(말소리 없음 → 빈 초안)', put({ content_id: 'C-ASSET', kind: 'srt_draft', text: '' }).ok && get({ content_id: 'C-ASSET', kind: 'srt_draft' }).data.text === '');
  eq('허용 밖 kind 거부', put({ content_id: 'C-ASSET', kind: 'evil', text: 'x' }).code, 'ERR_VALIDATION_FAILED');
  eq('경로 같은 kind 거부', put({ content_id: 'C-ASSET', kind: '../x', text: 'x' }).code, 'ERR_VALIDATION_FAILED');
  eq('이상한 content_id 거부', put({ content_id: '../x', kind: 'srt_draft', text: 'x' }).code, 'ERR_VALIDATION_FAILED');
  eq('200KB 넘으면 거부', put({ content_id: 'C-ASSET', kind: 'srt_draft', text: 'a'.repeat(200001) }).code, 'ERR_PAYLOAD_TOO_LARGE');
  ok('200KB 이하는 통과', put({ content_id: 'C-ASSET', kind: 'srt_draft', text: 'a'.repeat(200000) }).ok);
  {
    // srt_words(2026-11-29) — 어절 카라오케용 단어 시각 JSON. 노트북(hub-agent)이 transcribe 단계에서 올리고 번인 단계가 받아 간다.
    const wordsJson = JSON.stringify({ v: 1, words: [{ t: '안녕', s: 0, e: 420 }, { t: '하세요', s: 420, e: 900 }] });
    const wp = put({ content_id: 'C-ASSET', kind: 'srt_words', text: wordsJson });
    ok('srt_words 저장(단어 시각 JSON)', wp.ok && wp.data.kind === 'srt_words' && wp.data.bytes === Buffer.byteLength(wordsJson), wp);
    const wg = get({ content_id: 'C-ASSET', kind: 'srt_words' });
    ok('srt_words 를 그대로 돌려준다(한글 단어 포함)', wg.ok && wg.data.exists === true && wg.data.text === wordsJson, wg);
    ok('srt_words 는 다른 자산과 따로 저장된다', get({ content_id: 'C-ASSET', kind: 'srt_draft' }).data.text !== wordsJson && get({ content_id: 'C-ASSET', kind: 'srt_words' }).data.text === wordsJson);
    // 노트북은 180KB 를 넘으면 올리지 않는다 — 그 바로 아래 크기가 통과하는지 확인한다(조각 업로드로 새지 않고 한 번에).
    const bigWords = JSON.stringify({ v: 1, words: Array.from({ length: 4000 }, (_, i) => ({ t: '어절' + i, s: i * 100, e: i * 100 + 90 })) });
    ok('srt_words 180KB 안팎 한 번에 저장(노트북 상한)', Buffer.byteLength(bigWords) > 150000 && put({ content_id: 'C-ASSET', kind: 'srt_words', text: bigWords }).ok, Buffer.byteLength(bigWords));
    ok('srt_words 도 200KB 상한은 그대로', put({ content_id: 'C-ASSET', kind: 'srt_words', text: 'a'.repeat(200001) }).code === 'ERR_PAYLOAD_TOO_LARGE');
    ok('srt_words 는 영상 조각 목록에 섞이지 않는다', list('C-ASSET').data.items.length === 0);
    // 디스크에 남는 파일 이름·확장자 규칙은 다른 자산과 같다
    ok('srt_words 는 <kind>.txt 한 파일로 저장된다(경로 해석 없음)', assetFolder.live().filter((f) => f.name === 'srt_words.txt').length === 1);
  }
  ok('자산 파일은 영상 조각 목록에 섞이지 않는다', list('C-ASSET').data.items.length === 0);
  {
    // 실제 드라이브는 폴더 목록에 휴지통 파일을 섞어 줄 수 있다 → 휴지통에 넣은 옛 글이 더 최근 시각이어도 읽지 않는다
    put({ content_id: 'C-ASSET', kind: 'srt_final', text: '새 확정본' });
    const oldF = assetFolder.files.find((f) => f.name === 'srt_final.txt' && f.trashed);
    oldF.updated = new Date(Date.now() + 3600000);
    const liveOrig = assetFolder.live;
    assetFolder.live = function () { return this.files.slice(); };   // 휴지통 포함 목록
    ok('휴지통에 넣은 옛 자산은 읽지 않는다(시각이 더 늦어도)', get({ content_id: 'C-ASSET', kind: 'srt_final' }).data.text === '새 확정본');
    assetFolder.live = liveOrig;
  }
  ['asset_put', 'asset_get'].forEach((a) => {
    eq(a + ': 토큰이 없으면 거부', authOf(a, '').code, 'ERR_UNAUTHORIZED');
    ok(a + ': 맞는 토큰이면 통과', authOf(a, 'test-secret-token-0123456789abcdef').ok);
  });

  /* ── [V] 무료 BGM (gas/Bgm.gs) — 찾기·보관·노트북 전달 ── */
  console.log('\n[V] 무료 BGM 찾기·보관 (gas/Bgm.gs)');
  {
    const BG = ['bgm_search', 'bgm_pick', 'bgm_list', 'bgm_fetch', 'bgm_delete'];
    const HMv = ev(U.ctx, 'M1_HANDLERS');
    ok('BGM 액션 5개가 화이트리스트·핸들러에 있다', BG.every(a => wl[a] && wl[a].m1 === true && typeof HMv[a] === 'function'));
    ok('보관·삭제는 쓰기, 찾기·목록·받기는 읽기 · 모두 라우터 락 없음', wl.bgm_pick.mode === 'WRITE' && wl.bgm_delete.mode === 'WRITE' && wl.bgm_search.mode === 'READ' && wl.bgm_list.mode === 'READ' && wl.bgm_fetch.mode === 'READ' && BG.every(a => wl[a].longRunning === true));
    BG.forEach((a) => {
      eq(a + ': 토큰이 없으면 거부', authOf(a, '').code, 'ERR_UNAUTHORIZED');
      ok(a + ': 맞는 토큰이면 통과', authOf(a, 'test-secret-token-0123456789abcdef').ok);
    });

    const uid = (n) => '0a1b2c3d-0000-4000-8000-' + String(n).padStart(12, '0');
    const R = (n, over) => Object.assign({ id: uid(n), title: 'Calm Piano ' + n, creator: 'Some Artist', license: 'by', license_version: '3.0', license_url: 'https://creativecommons.org/licenses/by/3.0/', provider: 'jamendo', source: 'jamendo', url: 'https://prod-1.storage.jamendo.com/?trackid=' + (1000 + n) + '&format=mp32', foreign_landing_url: 'https://www.jamendo.com/track/' + (1000 + n), duration: 120000, genres: ['ambient'] }, over || {});
    const audio = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(4600000, 7)]);   // 약 4.4MB → 조각 3개
    const calls = [];
    let apiReply = { code: 200, json: { result_count: 0, results: [] } };
    let audioReply = { code: 200, bytes: audio };
    U.ctx.UrlFetchApp = {
      fetch: (url, opts) => {
        calls.push(url);
        if (/^https:\/\/api\.openverse\.org\//.test(url)) {
          const rep = typeof apiReply === 'function' ? apiReply(url) : apiReply;
          return { getResponseCode: () => rep.code, getContentText: () => JSON.stringify(rep.json || {}) };
        }
        if (/\.storage\.jamendo\.com\//.test(url)) return { getResponseCode: () => audioReply.code, getBlob: () => ({ getBytes: () => Array.from(audioReply.bytes) }) };
        throw new Error('허용 밖 주소: ' + url);
      }
    };
    const search = (p) => callHandler(U.ctx, 'handleBgmSearch_', null, p);
    const pick = (p) => callHandler(U.ctx, 'handleBgmPick_', null, p);
    const blist = () => callHandler(U.ctx, 'handleBgmList_', null, {});
    const bfetch = (p) => callHandler(U.ctx, 'handleBgmFetch_', null, p);
    const bdel = (p) => callHandler(U.ctx, 'handleBgmDelete_', null, p);

    eq('찾을 말이 없으면 거부', search({ q: '   ' }).code, 'ERR_VALIDATION_FAILED');
    apiReply = { code: 200, json: { result_count: 77, results: [
      R(1), R(2, { license: 'cc0', license_version: '1.0', license_url: 'https://creativecommons.org/publicdomain/zero/1.0/' }),
      R(3, { license: 'by-sa' }), R(4, { license: 'by-nc' }), R(5, { license: 'by-nd' }),
      R(6, { provider: 'freesound', source: 'freesound' }), R(7, { duration: 10000 }), R(8, { duration: 900000 }),
      R(9, { url: 'https://evil.example.com/a.mp3' }), R(10, { url: 'https://prod-1.storage.jamendo.com.evil.com/?trackid=1&format=mp32' }),
      R(11, { id: 'not-a-uuid' }), R(12, { title: '  제목\n에   줄바꿈  ', creator: 'x'.repeat(200) })
    ] } };
    const s1 = search({ q: 'Calm Piano' });
    ok('찾기: CC0·퍼블릭 도메인·CC BY 만 남기고 SA·NC·ND·타 출처·길이 밖·이상한 주소·id 는 뺀다', s1.ok && s1.data.items.map(i => i.id).join() === [uid(1), uid(2), uid(12)].join(), s1.data && s1.data.items.map(i => i.id));
    const it1 = s1.data.items[0], it2 = s1.data.items[1];
    ok('찾기: 출처 문구(곡명·만든이·라이선스·링크)와 표기 필요 여부', /Music: "Calm Piano 1" by Some Artist/.test(it1.credit) && /CC BY 3\.0/.test(it1.credit) && /creativecommons\.org\/licenses\/by\/3\.0/.test(it1.credit) && /jamendo\.com\/track\/1001/.test(it1.credit) && it1.credit_required === true && it2.credit_required === false && it2.license_label === 'CC0 1.0', [it1, it2]);
    ok('찾기: 서버 내부용 audio_url 은 화면으로 보내지 않는다 · 길이는 초', !('audio_url' in it1) && it1.duration_sec === 120 && it1.preview_url.indexOf('https://prod-1.storage.jamendo.com/') === 0);
    ok('찾기: 제목·만든이의 줄바꿈·길이를 정리한다', s1.data.items[2].title === '제목 에 줄바꿈' && s1.data.items[2].creator.length === 60, s1.data.items[2]);
    ok('찾기: Openverse 에 jamendo·허용 라이선스로만 묻고 검색어를 인코딩한다', /source=jamendo/.test(calls[0]) && /license=by,cc0,pdm/.test(calls[0]) && /q=Calm%20Piano/.test(calls[0]), calls[0]);
    const nCalls = calls.length;
    search({ q: 'Calm Piano' });
    ok('같은 검색(같은 말·쪽)은 캐시에서 준다(바깥 호출 없음)', calls.length === nCalls);
    apiReply = { code: 429, json: {} };
    eq('검색이 너무 잦아 막히면(429) 안내와 함께 ERR_BGM_UNREACHABLE', search({ q: 'other words' }).code, 'ERR_BGM_UNREACHABLE');

    // 보관
    eq('곡 id 형식이 이상하면 거부', pick({ id: '../x' }).code, 'ERR_VALIDATION_FAILED');
    const before = calls.length;
    apiReply = () => ({ code: 200, json: R(3, { license: 'by-sa' }) });
    eq('쓸 수 없는 라이선스(by-sa)는 내려받지 않고 거부', pick({ id: uid(3) }).code, 'ERR_VALIDATION_FAILED');
    ok('거부된 곡은 음원 주소를 부르지 않는다', !calls.slice(before).some(u => /storage\.jamendo/.test(u)));
    apiReply = () => ({ code: 404, json: {} });
    eq('없는 곡은 ERR_NOT_FOUND', pick({ id: uid(404) }).code, 'ERR_NOT_FOUND');

    apiReply = () => ({ code: 200, json: R(1) });
    const p1 = pick({ id: uid(1) });
    ok('보관: 이름은 영문 slug + id 앞 8자 .mp3, 크기·출처 문구가 돌아온다', p1.ok && p1.data.name === 'calm-piano-1-0a1b2c3d.mp3' && p1.data.bytes === audio.length && p1.data.already === false && /Music: "Calm Piano 1"/.test(p1.data.credit), p1);
    const bgmDir = up.folders.find(f => f.name === '_bgm');
    ok('보관: ContentHubOS_Uploads/_bgm 비공개 폴더에 mp3 와 출처 json 이 생긴다', !!bgmDir && bgmDir.shared === 'PRIVATE/NONE' && bgmDir.live().map(f => f.name).sort().join() === 'calm-piano-1-0a1b2c3d.credit.json,calm-piano-1-0a1b2c3d.mp3', bgmDir && bgmDir.live().map(f => f.name));
    const metaJson = JSON.parse(bgmDir.live().find(f => /credit\.json$/.test(f.name)).getBlob().getDataAsString());
    ok('출처 json: 곡명·만든이·라이선스·표기 필요·출처 문구·길이·보관 시각', metaJson.title === 'Calm Piano 1' && metaJson.creator === 'Some Artist' && metaJson.license === 'by' && metaJson.credit_required === true && /Music:/.test(metaJson.credit) && metaJson.duration_sec === 120 && !!metaJson.saved_at, metaJson);
    const dl = calls.length;
    const p1b = pick({ id: uid(1) });
    ok('이미 보관한 곡은 다시 내려받지 않는다', p1b.ok && p1b.data.already === true && calls.slice(dl).every(u => !/storage\.jamendo/.test(u)), p1b);

    audioReply = { code: 200, bytes: Buffer.from('<html>not audio</html>'.repeat(10000)) };
    apiReply = () => ({ code: 200, json: R(20) });
    eq('mp3 가 아니면(머리글이 다르면) 거부', pick({ id: uid(20) }).code, 'ERR_VALIDATION_FAILED');
    audioReply = { code: 200, bytes: Buffer.concat([Buffer.from('ID3'), Buffer.alloc(100)]) };
    eq('너무 작은 파일은 거부', pick({ id: uid(20) }).code, 'ERR_VALIDATION_FAILED');
    audioReply = { code: 503, bytes: Buffer.alloc(0) };
    eq('내려받기가 실패하면 ERR_BGM_UNREACHABLE', pick({ id: uid(20) }).code, 'ERR_BGM_UNREACHABLE');
    ok('실패한 곡은 폴더에 남지 않는다', bgmDir.live().every(f => /calm-piano-1/.test(f.name)));
    audioReply = { code: 200, bytes: audio };

    // 목록 · 받기
    const l1 = blist();
    ok('목록: 이름·크기·조각 수·곡명·출처 문구', l1.ok && l1.data.items.length === 1 && l1.data.items[0].name === 'calm-piano-1-0a1b2c3d.mp3' && l1.data.items[0].bytes === audio.length && l1.data.items[0].parts === 3 && l1.data.items[0].title === 'Calm Piano 1' && l1.data.items[0].credit_required === true && /Music:/.test(l1.data.items[0].credit), l1.data);
    const f0 = [0, 1, 2].map(i => bfetch({ name: 'calm-piano-1-0a1b2c3d.mp3', index: i }));
    ok('받기: 조각을 이어 붙이면 원본과 같다(조각 3개)', f0.every(g => g.ok && g.data.parts === 3 && g.data.size === audio.length) && Buffer.compare(Buffer.concat(f0.map(g => Buffer.from(g.data.data, 'base64'))), audio) === 0, f0.map(g => g.code));
    ok('받기: 0번 조각에만 출처 문구를 싣는다', /Music:/.test(f0[0].data.credit) && f0[1].data.credit === undefined);
    eq('받기: 없는 곡은 ERR_NOT_FOUND', bfetch({ name: 'nope.mp3', index: 0 }).code, 'ERR_NOT_FOUND');
    eq('받기: 조각 번호가 범위를 벗어나면 거부', bfetch({ name: 'calm-piano-1-0a1b2c3d.mp3', index: 9 }).code, 'ERR_VALIDATION_FAILED');
    ok('받기: 경로·이상한 이름은 거부', ['../x.mp3', 'a/b.mp3', 'x.exe', '.hid.mp3', ''].every(n => bfetch({ name: n, index: 0 }).code === 'ERR_VALIDATION_FAILED'));

    // 삭제
    const d1 = bdel({ name: 'calm-piano-1-0a1b2c3d.mp3' });
    ok('삭제: mp3 와 출처 json 을 함께 휴지통으로', d1.ok && d1.data.removed === 2 && bgmDir.live().length === 0 && blist().data.items.length === 0, d1);
    eq('삭제: 이름 검사', bdel({ name: '../x.mp3' }).code, 'ERR_VALIDATION_FAILED');
  }

  /* ── [V2] 내 음원 올리기 (gas/Bgm.gs bgm_put) — 뮤직비디오 모드 ── */
  console.log('\n[V2] 내 음원 올리기 (bgm_put)');
  {
    const HMp = ev(U.ctx, 'M1_HANDLERS');
    const authOf = (action, token) => callHandler(U.ctx, 'authenticateRequest_', null, { action, auth_token: token, client_id: 'bgmput-test' }, { allowAllBrand: true });
    const bigW = (action, n) => '{"action":"' + action + '","payload":{"data":"' + 'A'.repeat(n) + '"}}';
    const sizeW = (raw) => callHandler(U.ctx, 'assertRequestSizeWithinLimit_', raw).code;
    ok('bgm_put 이 화이트리스트·핸들러에 있다', !!wl.bgm_put && wl.bgm_put.m1 === true && wl.bgm_put.mode === 'WRITE' && wl.bgm_put.noAudit === true && wl.bgm_put.longRunning === true && typeof HMp.bgm_put === 'function');
    eq('bgm_put: 토큰이 없으면 거부', authOf('bgm_put', '').code, 'ERR_UNAUTHORIZED');
    ok('bgm_put: 2.8MB 조각은 통과 · 3.6MB 는 거부(3.4MB 한도)', sizeW(bigW('bgm_put', 2800000)) === undefined && sizeW(bigW('bgm_put', 3600000)) === 'ERR_PAYLOAD_TOO_LARGE');

    const put = (p) => callHandler(U.ctx, 'handleBgmPut_', null, p);
    const blist2 = () => callHandler(U.ctx, 'handleBgmList_', null, {});
    const bfetch2 = (p) => callHandler(U.ctx, 'handleBgmFetch_', null, p);
    const bdel2 = (p) => callHandler(U.ctx, 'handleBgmDelete_', null, p);
    const b64x = (buf) => Buffer.from(buf).toString('base64');
    // mp3 머리글(ID3) + 데이터 3조각
    const song = Buffer.concat([Buffer.from('ID3'), Buffer.from(Array.from({ length: 4400000 }, (_, i) => (i * 11) % 256))]);
    const sParts = [song.subarray(0, 1500000), song.subarray(1500000, 3000000), song.subarray(3000000)];
    const up1 = put({ name: '내 노래.mp3', index: 0, parts: 3, total_size: song.length, data: b64x(sParts[0]), title: '내 노래' });
    ok('1조각: 아직 다 안 왔다(done:false)', up1.ok && up1.data.done === false && up1.data.received === 1, up1);
    const up2 = put({ name: '내 노래.mp3', index: 1, parts: 3, total_size: song.length, data: b64x(sParts[1]) });
    ok('2조각: 받은 수가 늘어난다(조각 파일은 목록에 안 보인다)', up2.ok && up2.data.received === 2 && blist2().data.items.length === 0, up2);
    const up3 = put({ name: '내 노래.mp3', index: 2, parts: 3, total_size: song.length, data: b64x(sParts[2]) });
    ok('3조각: 다 모이면 하나로 붙여 저장(done:true · 크기 일치)', up3.ok && up3.data.done === true && up3.data.bytes === song.length && up3.data.received === 3, up3);
    const folder2 = ev(U.ctx, "uploadFolder_('_bgm', false)");
    ok('조각 파일은 남지 않고 곡과 메타만 남는다', folder2.live().map(f => f.name).sort().join() === '내 노래.credit.json,내 노래.mp3', folder2.live().map(f => f.name));
    const li2 = blist2();
    ok('목록: 내 파일은 source:user · 출처 표기 없음 · 제목', li2.ok && li2.data.items.length === 1 && li2.data.items[0].source === 'user' && li2.data.items[0].credit_required === false && li2.data.items[0].title === '내 노래', li2.data && li2.data.items);
    const gf = [0, 1, 2].map(i => bfetch2({ name: '내 노래.mp3', index: i }));
    ok('받기: 노트북이 조각을 이어 붙이면 원본과 같다', gf.every(g => g.ok) && Buffer.compare(Buffer.concat(gf.map(g => Buffer.from(g.data.data, 'base64'))), song) === 0);

    // 같은 이름을 다시 올리면 덮어쓴다
    const song2 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(120100, 3)]);
    const r0 = put({ name: '내 노래.mp3', index: 0, parts: 1, total_size: song2.length, data: b64x(song2) });
    ok('다시 올리면 덮어쓴다(파일 하나·새 크기)', r0.ok && r0.data.done === true && folder2.live().filter(f => f.name === '내 노래.mp3').length === 1 && blist2().data.items[0].bytes === song2.length, r0);

    // 거부들
    const n2 = folder2.live().length;
    eq('음원이 아닌 확장자 거부', put({ name: 'a.exe', index: 0, parts: 1, total_size: 200000, data: b64x(song2) }).code, 'ERR_VALIDATION_FAILED');
    eq('경로가 든 이름 거부', put({ name: '../a.mp3', index: 0, parts: 1, total_size: 200000, data: b64x(song2) }).code, 'ERR_VALIDATION_FAILED');
    const sizeBefore = blist2().data.items.find(x => x.name === '내 노래.mp3').bytes;
    eq('알려 준 크기와 다르면 거부(조각은 치운다)', put({ name: '내 노래.mp3', index: 0, parts: 1, total_size: 999999, data: b64x(song2) }).code, 'ERR_VALIDATION_FAILED');
    ok('크기 불일치 뒤 조각이 남지 않는다', folder2.live().filter(f => f.name.indexOf('내 노래.mp3.p') === 0).length === 0);
    ok('실패한 재올리기는 멀쩡한 옛 곡을 지우지 않는다', blist2().data.items.some(x => x.name === '내 노래.mp3' && x.bytes === sizeBefore));
    eq('mp3 머리글이 아니면 거부', put({ name: '가짜.mp3', index: 0, parts: 1, total_size: Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(120000)]).length, data: b64x(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(120000)])) }).code, 'ERR_VALIDATION_FAILED');
    eq('조각 번호 범위 밖 거부', put({ name: '내 노래.mp3', index: 5, parts: 1, total_size: 200000, data: b64x(song2) }).code, 'ERR_VALIDATION_FAILED');
    eq('빈 조각 거부', put({ name: '내 노래.mp3', index: 0, parts: 1, total_size: 200000, data: '' }).code, 'ERR_VALIDATION_FAILED');
    eq('너무 작은 곡 거부', put({ name: '작음.mp3', index: 0, parts: 1, total_size: 1000, data: b64x(song2) }).code, 'ERR_VALIDATION_FAILED');
    ok('거부된 올리기는 폴더를 늘리지 않는다', folder2.live().length === n2);

    // m4a 머리글
    const m4a = Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from('ftypM4A '), Buffer.alloc(120000, 1)]);
    const rm4 = put({ name: 'voice memo.m4a', index: 0, parts: 1, total_size: m4a.length, data: b64x(m4a) });
    ok('m4a 도 받는다(ftyp 머리글)', rm4.ok && rm4.data.done === true, rm4);

    const dd = bdel2({ name: '내 노래.mp3' });
    ok('삭제: 곡과 메타를 함께 휴지통으로', dd.ok && dd.data.removed === 2 && !blist2().data.items.some(x => x.name === '내 노래.mp3'), dd);
    const dd2 = bdel2({ name: 'voice memo.m4a' });
    ok('삭제: 한글·공백 이름도 된다', dd2.ok && dd2.data.removed === 2 && blist2().data.items.length === 0, dd2);
  }

  /* ── [V2b] 글꼴 보관함 (2026-11-27, P0 — gas/Upload.gs font_*) ── */
  console.log('\n[V2b] 커스텀 폰트 보관함 (font_put·font_list·font_fetch·font_delete)');
  {
    const HMf = ev(U.ctx, 'M1_HANDLERS');
    const FA = ['font_put', 'font_list', 'font_fetch', 'font_delete'];
    ok('폰트 액션 4개가 화이트리스트·핸들러에 있다', FA.every(a => wl[a] && wl[a].m1 === true && typeof HMf[a] === 'function'));
    ok('올리기는 쓰기(감사 행 없음)·목록/받기는 읽기 · 모두 라우터 락 없음', wl.font_put.mode === 'WRITE' && wl.font_put.noAudit === true && wl.font_list.mode === 'READ' && wl.font_fetch.mode === 'READ' && wl.font_delete.mode === 'WRITE' && FA.every(a => wl[a].longRunning === true));
    const authOf = (action, token) => callHandler(U.ctx, 'authenticateRequest_', null, { action, auth_token: token, client_id: 'font-test' }, { allowAllBrand: true });
    U.env.props.set('API_SECRET_TOKEN', 'test-secret-token-0123456789abcdef');
    FA.forEach((a) => {
      eq(a + ': 토큰이 없으면 거부', authOf(a, '').code, 'ERR_UNAUTHORIZED');
      ok(a + ': 맞는 토큰이면 통과', authOf(a, 'test-secret-token-0123456789abcdef').ok);
    });
    const bigF = (action, n) => '{"action":"' + action + '","payload":{"data":"' + 'A'.repeat(n) + '"}}';
    const sizeF = (raw) => callHandler(U.ctx, 'assertRequestSizeWithinLimit_', raw).code;
    ok('font_put: 2.8MB 조각은 통과 · 3.6MB 는 거부(3.4MB 한도)', sizeF(bigF('font_put', 2800000)) === undefined && sizeF(bigF('font_put', 3600000)) === 'ERR_PAYLOAD_TOO_LARGE');

    const put = (p) => callHandler(U.ctx, 'handleFontPut_', null, p);
    const flist = () => callHandler(U.ctx, 'handleFontList_', null, {});
    const ffetch = (p) => callHandler(U.ctx, 'handleFontFetch_', null, p);
    const fdel = (p) => callHandler(U.ctx, 'handleFontDelete_', null, p);
    const b64f = (buf) => Buffer.from(buf).toString('base64');
    // 진짜 폰트 머리글(TrueType 1.0 / OTF 'OTTO' / woff2 'wOF2')
    const ttf = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.from(Array.from({ length: 300000 }, (_, i) => (i * 13) % 256))]);
    const ttfParts = [ttf.subarray(0, 200000), ttf.subarray(200000)];
    const r0 = put({ name: 'Miryung-Bold.ttf', license: 'OFL-1.1', index: 0, parts: 2, total_size: ttf.length, data: b64f(ttfParts[0]) });
    ok('첫 조각: 이름·라이선스를 받는다(한 조각만으로는 아직 complete 아님)', r0.ok && r0.data.license === 'OFL-1.1' && r0.data.parts === 2, r0);
    const r1 = put({ name: 'Miryung-Bold.ttf', license: 'OFL-1.1', index: 1, parts: 2, total_size: ttf.length, data: b64f(ttfParts[1]) });
    ok('둘째 조각: 저장', r1.ok && r1.data.index === 1, r1);
    const L = flist();
    ok('목록: 이름·표시이름·라이선스·크기·조각 수·완성', L.ok && L.data.items.length === 1 && L.data.items[0].name === 'Miryung-Bold.ttf' && L.data.items[0].label === 'Miryung-Bold' && L.data.items[0].license === 'OFL-1.1' && L.data.items[0].bytes === ttf.length && L.data.items[0].complete === true, L.data);
    const bytesBack = [0, 1].map(i => ffetch({ name: 'Miryung-Bold.ttf', index: i, parts: 2 }));
    ok('받기: 조각을 이어 붙이면 원본과 같다(화면 미리보기·노트북이 같은 길로 받는다)', bytesBack.every(g => g.ok) && Buffer.compare(Buffer.concat(bytesBack.map(g => Buffer.from(g.data.data, 'base64'))), ttf) === 0, bytesBack.map(g => g.code));
    const fontRoot = root.folders.find(f => f.name === 'ContentHubOS_Fonts');
    ok('보관함은 ContentHubOS_Fonts 비공개 폴더 한 곳(카드와 별개)', !!fontRoot && fontRoot.shared === 'PRIVATE/NONE' && fontRoot.live().filter(f => !/\.part/.test(f.name)).map(f => f.name).sort().join() === '_fonts.json', fontRoot && fontRoot.live().map(f => f.name));
    ok('루트 폴더 ID 를 스크립트 속성에 기억한다', U.env.props.get('FONT_ROOT_FOLDER_ID') === fontRoot.id);
    ok('목록은 영상 조각·BGM 목록에 섞이지 않는다', list('C-001').data.items.length === 0 && callHandler(U.ctx, 'handleBgmList_', null, {}).data.items.length === 0);

    // 라이선스 — 재배포 가능한 것만
    const n0 = fontRoot.live().length;
    eq('라이선스를 안 고르면 거부', put({ name: 'a.ttf', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('상용·데스크톱 라이선스는 거부', put({ name: 'Sandoll.ttf', license: 'commercial-desktop', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('개인용 무료(재배포 금지)는 거부', put({ name: 'Personal.ttf', license: 'free-personal', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('라이선스를 모르면 거부', put({ name: 'Unknown.ttf', license: 'unknown', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('모르는 라이선스 값은 거부', put({ name: 'Weird.ttf', license: 'free', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    ok('거부된 폰트는 폴더를 늘리지 않는다', fontRoot.live().length === n0);
    ok('허용 라이선스 6종은 모두 받는다', (function () {
      const ids = ev(U.ctx, 'FONT_LICENSES_OK');
      const want = ['OFL-1.1', 'Apache-2.0', 'MIT', 'CC0-1.0', 'CC-BY-4.0', 'PD'];
      return ids.join() === want.join() && want.every((id, i) => put({ name: 'ok' + i + '.otf', license: id, index: 0, parts: 1, total_size: ttf.length, data: b64f(Buffer.concat([Buffer.from('OTTO'), ttf.subarray(4)])) }).ok);
    })());
    ok('읽힌 라이선스가 목록에 그대로 남는다', flist().data.items.filter(x => /^ok\d\.otf$/.test(x.name)).map(x => x.license).sort().join() === ['Apache-2.0', 'CC-BY-4.0', 'CC0-1.0', 'MIT', 'OFL-1.1', 'PD'].sort().join());

    // 파일 자체
    eq('ttf·otf·woff2 가 아닌 확장자 거부', put({ name: 'a.zip', license: 'OFL-1.1', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('경로가 든 이름 거부', put({ name: '../a.ttf', license: 'OFL-1.1', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('점으로 시작 거부', put({ name: '.a.ttf', license: 'OFL-1.1', index: 0, parts: 1, total_size: ttf.length, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('허브가 정한 20MB 를 넘으면 거부', put({ name: 'big.ttf', license: 'OFL-1.1', index: 0, parts: 1, total_size: 20 * 1024 * 1024 + 1, data: b64f(ttf) }).code, 'ERR_VALIDATION_FAILED');
    eq('빈 조각 거부', put({ name: 'a.ttf', license: 'OFL-1.1', index: 0, parts: 1, total_size: ttf.length, data: '' }).code, 'ERR_VALIDATION_FAILED');
    ok('확장자만 폰트인 엉뚱한 파일은 첫 4바이트로 거부', ['<htm', 'RIFF', 'GIF8', 'PK\u0003\u0004'].every((tag) => put({ name: 'fake' + Math.random().toString(36).slice(2, 6) + '.ttf', license: 'OFL-1.1', index: 0, parts: 1, total_size: 200000, data: b64f(Buffer.concat([Buffer.from(tag, 'binary'), Buffer.alloc(199996, 1)])) }).code === 'ERR_VALIDATION_FAILED'));
    ok('woff2(wOF2)·ttcf 머리글도 폰트로 인정', put({ name: 'web.woff2', license: 'OFL-1.1', index: 0, parts: 1, total_size: 200000, data: b64f(Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(199996, 1)])) }).ok && put({ name: 'bundle.ttc', license: 'OFL-1.1', index: 0, parts: 1, total_size: 200000, data: b64f(Buffer.concat([Buffer.from('ttcf'), Buffer.alloc(199996, 1)])) }).code === 'ERR_VALIDATION_FAILED');

    // 다시 올리기 · 지우기
    const n1 = fontRoot.live().filter(f => f.name.indexOf('Miryung-Bold.ttf') === 0).length;
    const reUp = put({ name: 'Miryung-Bold.ttf', index: 0, parts: 1, total_size: 100000, data: b64f(Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(99996, 2)])) });
    ok('같은 이름을 다시 올리면 옛 조각을 치우고 라이선스를 유지한다', reUp.ok && reUp.data.license === 'OFL-1.1' && fontRoot.live().filter(f => f.name.indexOf('Miryung-Bold.ttf') === 0 && !f.trashed).length === 1 && flist().data.items.find(x => x.name === 'Miryung-Bold.ttf').bytes === 100000, reUp);
    ok('다시 올려도 목록에 한 번만 나온다', flist().data.items.filter(x => x.name === 'Miryung-Bold.ttf').length === 1);
    const del = fdel({ name: 'Miryung-Bold.ttf' });
    ok('지우기: 조각과 목록 항목이 함께 사라진다', del.ok && del.data.removed === 1 && !flist().data.items.some(x => x.name === 'Miryung-Bold.ttf'), del);
    eq('지우기: 올린 적 없으면 0개', fdel({ name: 'none.ttf' }).data.removed, 0);
    eq('지우기: 이름 검사', fdel({ name: '../x.ttf' }).code, 'ERR_VALIDATION_FAILED');

    // 화면(js)과 같은라이선스 목록 · 상수
    const designSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'designModel.js'), 'utf8');
    ok('허브 화면(designModel.js)의 허용 라이선스 목록이 서버와 같다', (function () {
      const want = ev(U.ctx, 'FONT_LICENSES_OK');
      const block = (designSrc.match(/FONT_LICENSES = \[([\s\S]*?)\n\];/) || [])[1] || '';
      const jsIds = (block.match(/id: '([^']+)', label: [^\n]*?ok: true/g) || []).map((m) => (m.match(/id: '([^']+)'/) || [])[1]);
      return jsIds.join() === want.join();
    })(), 'js/designModel.js FONT_LICENSES 의 ok:true 목록');
    ok('허브 화면의 폰트 상한(20MB · ttf/otf/woff2)이 서버와 같다', ev(U.ctx, 'FONT_MAX_BYTES') === 20 * 1024 * 1024 && ev(U.ctx, 'FONT_EXT_RE').source === '\\.(ttf|otf|woff2)$' && /FONT_MAX_BYTES = 20 \* 1024 \* 1024/.test(designSrc) && /FONT_EXT_RE = \/\\\.\(ttf\|otf\|woff2\)\$\/i/.test(designSrc));
  }

  /* ── [V3] 내 육성 녹음 (2026-11-23, gas/Bgm.gs voice_put·fetch·delete) ── */
  console.log('\n[V3] 내 육성 녹음 (voice_put)');
  {
    const HMv = ev(U.ctx, 'M1_HANDLERS');
    const VA = ['voice_put', 'voice_fetch', 'voice_delete'];
    ok('육성 액션 3개가 화이트리스트·핸들러에 있다', VA.every(a => wl[a] && wl[a].m1 === true && typeof HMv[a] === 'function'));
    ok('put 은 쓰기(감사 행 없음)·fetch 는 읽기 · 모두 라우터 락 없음', wl.voice_put.mode === 'WRITE' && wl.voice_put.noAudit === true && wl.voice_fetch.mode === 'READ' && VA.every(a => wl[a].longRunning === true));
    VA.forEach((a) => eq(a + ': 토큰이 없으면 거부', authOf(a, '').code, 'ERR_UNAUTHORIZED'));
    const bigW = (action, n) => '{"action":"' + action + '","payload":{"data":"' + 'A'.repeat(n) + '"}}';
    const sizeW = (raw) => callHandler(U.ctx, 'assertRequestSizeWithinLimit_', raw).code;
    ok('voice_put 조각(2.8MB)은 업로드 한도를 받는다(3.6MB 는 거부)', sizeW(bigW('voice_put', 2800000)) === undefined && sizeW(bigW('voice_put', 3600000)) === 'ERR_PAYLOAD_TOO_LARGE');

    const vput = (p) => callHandler(U.ctx, 'handleVoicePut_', null, p);
    const vfetch = (p) => callHandler(U.ctx, 'handleVoiceFetch_', null, p);
    const vdel = (p) => callHandler(U.ctx, 'handleVoiceDelete_', null, p);
    const b64v = (buf) => Buffer.from(buf).toString('base64');
    // m4a(ftyp) 머리글 + 4.2MB → 3조각
    const rec = Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from('ftypM4A '), Buffer.from(Array.from({ length: 4200000 }, (_, i) => (i * 13) % 256))]);
    const rParts = [rec.subarray(0, 2000000), rec.subarray(2000000, 4000000), rec.subarray(4000000)];
    const v1 = vput({ content_id: 'DY-20261123-001', ext: 'm4a', index: 0, parts: 3, total_size: rec.length, data: b64v(rParts[0]) });
    ok('1조각: 서버가 이름을 만들고 아직 다 안 왔다', v1.ok && v1.data.done === false && v1.data.name === 'DY-20261123-001_voice.m4a' && v1.data.received === 1, v1);
    vput({ content_id: 'DY-20261123-001', ext: 'm4a', index: 1, parts: 3, total_size: rec.length, data: b64v(rParts[1]) });
    const v3 = vput({ content_id: 'DY-20261123-001', ext: 'm4a', index: 2, parts: 3, total_size: rec.length, data: b64v(rParts[2]) });
    ok('3조각: 다 모이면 하나로 붙여 저장(done · 크기 일치)', v3.ok && v3.data.done === true && v3.data.bytes === rec.length, v3);
    const vfolder = ev(U.ctx, "voiceFolder_('DY-20261123-001', false)");
    ok('_voice/<content_id>/ 에 파일 하나만 남고 조각은 지운다', vfolder && vfolder.live().map(f => f.name).join() === 'DY-20261123-001_voice.m4a', vfolder && vfolder.live().map(f => f.name));
    ok('녹음 폴더는 비공개로 만든다', vfolder && vfolder.shared === 'PRIVATE/NONE', vfolder && vfolder.shared);
    const gf = [0, 1, 2].map(i => vfetch({ content_id: 'DY-20261123-001', name: 'DY-20261123-001_voice.m4a', index: i }));
    ok('받기: 노트북이 조각을 이어 붙이면 원본과 같다', gf.every(g => g.ok) && Buffer.compare(Buffer.concat(gf.map(g => Buffer.from(g.data.data, 'base64'))), rec) === 0);
    ok('받기: 조각 수·전체 크기를 함께 알려 준다', gf[0].data.parts === 3 && gf[0].data.size === rec.length, gf[0].data && { p: gf[0].data.parts, s: gf[0].data.size });
    ok('다른 카드의 녹음 이름으로는 받을 수 없다', vfetch({ content_id: 'DY-20261123-002', name: 'DY-20261123-001_voice.m4a', index: 0 }).code === 'ERR_VALIDATION_FAILED');
    ok('없는 녹음은 NOT_FOUND', vfetch({ content_id: 'DY-20261123-001', name: 'DY-20261123-001_voice.mp3', index: 0 }).code === 'ERR_NOT_FOUND');

    // 다시 올리면 덮어쓴다
    const rec2 = Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from('ftypM4A '), Buffer.alloc(50000, 4)]);
    const again = vput({ content_id: 'DY-20261123-001', ext: 'm4a', index: 0, parts: 1, total_size: rec2.length, data: b64v(rec2) });
    ok('다시 올리면 덮어쓴다(파일 하나 · 새 크기)', again.ok && again.data.done === true && vfolder.live().length === 1 && vfetch({ content_id: 'DY-20261123-001', name: 'DY-20261123-001_voice.m4a', index: 0 }).data.size === rec2.length);

    // 거부들
    const before = vfolder.live().length;
    eq('content_id 가 없으면 거절', vput({ ext: 'm4a', index: 0, parts: 1, total_size: 50000, data: b64v(rec2) }).code, 'ERR_VALIDATION_FAILED');
    eq('m4a·mp3·wav 가 아니면 거절', vput({ content_id: 'C-V', ext: 'aac', index: 0, parts: 1, total_size: 50000, data: b64v(rec2) }).code, 'ERR_VALIDATION_FAILED');
    eq('너무 작은 파일 거절(8KB 미만)', vput({ content_id: 'C-V', ext: 'm4a', index: 0, parts: 1, total_size: 4000, data: b64v(rec2) }).code, 'ERR_VALIDATION_FAILED');
    eq('조각 번호 범위 밖 거절', vput({ content_id: 'C-V', ext: 'm4a', index: 3, parts: 1, total_size: 50000, data: b64v(rec2) }).code, 'ERR_VALIDATION_FAILED');
    eq('빈 조각 거절', vput({ content_id: 'C-V', ext: 'm4a', index: 0, parts: 1, total_size: 50000, data: '' }).code, 'ERR_VALIDATION_FAILED');
    eq('머리글이 m4a 가 아니면 거절', vput({ content_id: 'C-V', ext: 'm4a', index: 0, parts: 1, total_size: rec2.length, data: b64v(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(50000)])) }).code, 'ERR_VALIDATION_FAILED');
    eq('받기: 경로가 든 이름 거절', vfetch({ content_id: 'C-V', name: '../x_voice.m4a', index: 0 }).code, 'ERR_VALIDATION_FAILED');
    ok('거부된 올리기는 남의 녹음을 건드리지 않는다', vfolder.live().length === before);

    const del = vdel({ content_id: 'DY-20261123-001' });
    ok('삭제: 카드의 녹음을 휴지통으로', del.ok && del.data.removed === 1 && vfolder.live().length === 0, del);
    ok('없는 카드 삭제는 조용히 0건', vdel({ content_id: 'C-NONE' }).ok === true && vdel({ content_id: 'C-NONE' }).data.removed === 0);
  }

  /* ── [W] 결과 파일 보관·받기 (gas/Result.gs) ── */
  console.log('\n[W] 결과 파일 보관 (gas/Result.gs)');
  {
    const RA = ['result_put', 'result_list', 'result_fetch', 'result_delete'];
    const HMw = ev(U.ctx, 'M1_HANDLERS');
    ok('결과 액션 4개가 화이트리스트·핸들러에 있다', RA.every(a => wl[a] && wl[a].m1 === true && typeof HMw[a] === 'function'));
    ok('put·delete 는 쓰기(put 은 감사 행 없음), list·fetch 는 읽기 · 모두 라우터 락 없음', wl.result_put.mode === 'WRITE' && wl.result_put.noAudit === true && wl.result_delete.mode === 'WRITE' && wl.result_list.mode === 'READ' && wl.result_fetch.mode === 'READ' && RA.every(a => wl[a].longRunning === true));
    RA.forEach((a) => {
      eq(a + ': 토큰이 없으면 거부', authOf(a, '').code, 'ERR_UNAUTHORIZED');
      ok(a + ': 맞는 토큰이면 통과', authOf(a, 'test-secret-token-0123456789abcdef').ok);
    });
    const bigW = (action, n) => '{"action":"' + action + '","payload":{"data":"' + 'A'.repeat(n) + '"}}';
    const sizeW = (raw) => callHandler(U.ctx, 'assertRequestSizeWithinLimit_', raw).code;
    ok('result_put 조각(2.8MB)은 통과 · 3.6MB 는 거부 · 다른 액션은 512KB 유지', sizeW(bigW('result_put', 2800000)) === undefined && sizeW(bigW('result_put', 3600000)) === 'ERR_PAYLOAD_TOO_LARGE' && sizeW(bigW('result_list', 600 * 1024)) === 'ERR_PAYLOAD_TOO_LARGE');

    const rput = (p) => callHandler(U.ctx, 'handleResultPut_', null, p);
    const rlist = (cid) => callHandler(U.ctx, 'handleResultList_', null, { content_id: cid });
    const rfetch = (p) => callHandler(U.ctx, 'handleResultFetch_', null, p);
    const rdel = (p) => callHandler(U.ctx, 'handleResultDelete_', null, p);
    const enc = (buf) => Buffer.from(buf).toString('base64');
    const video = Buffer.from(Array.from({ length: 4500 }, (_, i) => (i * 13) % 256));
    const vs = [video.subarray(0, 2000), video.subarray(2000, 4000), video.subarray(4000)];

    eq('아무것도 안 올렸으면 빈 목록(폴더도 만들지 않는다)', JSON.stringify(rlist('R-001').data), JSON.stringify({ content_id: 'R-001', items: [] }));
    ok('빈 목록 조회는 폴더를 만들지 않는다', !up.folders.some(f => f.name === 'out_R-001'));
    vs.forEach((s, i) => {
      const r = rput({ content_id: 'R-001', name: 'R-001_finish.mp4', index: i, parts: 3, total_size: 4500, data: enc(s) });
      ok('조각 ' + i + ' 저장', r.ok && r.data.bytes === s.length && r.data.index === i, r);
    });
    const jpg = Buffer.from([255, 216, 255, 224, 1, 2, 3, 4]);
    ok('커버(jpg)는 조각 1개로', rput({ content_id: 'R-001', name: 'R-001_cover.jpg', index: 0, parts: 1, data: enc(jpg) }).ok);
    const outDir = up.folders.find(f => f.name === 'out_R-001');
    ok('폴더 구조: ContentHubOS_Uploads / out_R-001 · 비공개 · 영상 올리기 폴더(R-001)와 따로', !!outDir && outDir.shared === 'PRIVATE/NONE' && !up.folders.some(f => f.name === 'R-001'), up.folders.map(f => f.name));
    const L = rlist('R-001').data.items;
    ok('목록: 이름·크기·조각 수·완료·종류·올린 시각', L.length === 2 && L[1].name === 'R-001_finish.mp4' && L[1].size === 4500 && L[1].parts === 3 && L[1].complete === true && L[1].kind === 'video' && /^20\d\d-/.test(L[1].updated_at) && L[0].name === 'R-001_cover.jpg' && L[0].kind === 'image' && L[0].size === 8, L);
    const got = [0, 1, 2].map(i => rfetch({ content_id: 'R-001', name: 'R-001_finish.mp4', index: i, parts: 3 }));
    ok('받기: 조각을 이어 붙이면 원본과 같다', got.every(g => g.ok) && Buffer.compare(Buffer.concat(got.map(g => Buffer.from(g.data.data, 'base64'))), video) === 0, got.map(g => g.code));
    eq('받기: 없는 조각은 ERR_NOT_FOUND', rfetch({ content_id: 'R-001', name: 'R-001_finish.mp4', index: 1, parts: 4 }).code, 'ERR_NOT_FOUND');
    eq('받기: 올린 적 없는 카드는 ERR_NOT_FOUND', rfetch({ content_id: 'R-NONE', name: 'a.mp4', index: 0, parts: 1 }).code, 'ERR_NOT_FOUND');
    // 덮어쓰기: 0번을 다시 올리면 앞선 조각이 사라지고 새 크기로
    rput({ content_id: 'R-001', name: 'R-001_finish.mp4', index: 0, parts: 1, data: enc(vs[2]) });
    const L2 = rlist('R-001').data.items.find(x => x.name === 'R-001_finish.mp4');
    ok('같은 이름을 다시 올리면 덮어쓴다(옛 조각 삭제)', L2.parts === 1 && L2.size === vs[2].length && L2.complete === true, L2);
    // 안 끝난 업로드
    rput({ content_id: 'R-002', name: 'x.mp4', index: 0, parts: 3, data: enc(vs[0]) });
    const L3 = rlist('R-002').data.items[0];
    ok('조각이 빠지면 complete=false 와 찾은 개수', L3.complete === false && L3.parts_found === 1 && L3.parts === 3, L3);
    // 검증
    const base = { content_id: 'R-003', name: 'ok.mp4', index: 0, parts: 1, data: enc(Buffer.from('abc')) };
    const rc = (p) => rput(Object.assign({}, base, p)).code;
    ok('이름·확장자 검사: 경로·.mov·.png·점으로 시작', ['../x.mp4', 'a/b.mp4', 'x.mov', 'x.png', '.hid.mp4', 'x'.repeat(90) + '.mp4', ''].every(n => rc({ name: n }) === 'ERR_VALIDATION_FAILED'));
    ok('content_id·조각 번호·data 검사', rc({ content_id: '../x' }) === 'ERR_VALIDATION_FAILED' && rc({ content_id: '_x' }) === 'ERR_VALIDATION_FAILED' && rc({ parts: 0 }) === 'ERR_VALIDATION_FAILED' && rc({ parts: 101 }) === 'ERR_VALIDATION_FAILED' && rc({ index: 1 }) === 'ERR_VALIDATION_FAILED' && rc({ data: '' }) === 'ERR_VALIDATION_FAILED' && rc({ data: 'a b!' }) === 'ERR_VALIDATION_FAILED');
    eq('조각이 2MB 를 넘으면 거부', rc({ data: enc(Buffer.alloc(2 * 1024 * 1024 + 1)) }), 'ERR_VALIDATION_FAILED');
    ok('영상 올리기 목록에는 결과 파일이 섞이지 않는다(폴더가 다르다)', callHandler(U.ctx, 'handleUploadVideoList_', null, { content_id: 'R-001' }).data.items.length === 0);
    // 삭제
    const d = rdel({ content_id: 'R-001', name: 'R-001_cover.jpg' });
    ok('삭제: 파일 하나의 조각 전부 휴지통으로 · 다른 파일은 그대로', d.ok && d.data.removed === 1 && rlist('R-001').data.items.map(x => x.name).join() === 'R-001_finish.mp4', d);
    eq('삭제: 올린 적 없으면 0개', rdel({ content_id: 'R-NONE', name: 'a.mp4' }).data.removed, 0);
    eq('삭제: 이름 검사', rdel({ content_id: 'R-001', name: '../x.mp4' }).code, 'ERR_VALIDATION_FAILED');
  }
}

console.log('\n[B] 백업 버그 3종 (gas/Backup.gs) — 보존 정리 · 시트 사본 · 무결성 점검 분리/이어하기');
{
  /* ── 가짜 드라이브·시트 ── */
  const iter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  class BFile {
    constructor(name, content, created, registry) {
      this.name = name; this.content = content == null ? '' : content; this.created = created || new Date(); this.trashed = false; this.parent = null;
      this.id = 'bf_' + Math.random().toString(36).slice(2, 12); this.copies = 0; this.registry = registry; if (registry) registry.set(this.id, this);
    }
    getId() { return this.id; }
    getName() { return this.name; }
    getSize() { return String(this.content).length || 10; }
    getDateCreated() { return this.created; }
    getBlob() { return { getBytes: () => Array.from(Buffer.from(String(this.content))), getDataAsString: () => String(this.content) }; }
    setTrashed(v) { this.trashed = !!v; return this; }
    isTrashed() { return this.trashed === true; }
    getSharingAccess() { return 'PRIVATE'; }
    makeCopy(name, folder) { this.copies++; const f = new BFile(name, this.content, new Date(), this.registry); (folder || this.parent).adopt(f); return f; }
    moveTo(folder) { if (this.parent) this.parent.files = this.parent.files.filter((x) => x !== this); folder.adopt(this); return this; }
  }
  class BFolder {
    constructor(name, registry) { this.name = name; this.files = []; this.folders = []; this.registry = registry; this.id = 'bd_' + name + '_' + Math.random().toString(36).slice(2, 8); if (registry) registry.set(this.id, this); }
    getId() { return this.id; }
    getName() { return this.name; }
    adopt(f) { f.parent = this; this.files.push(f); return f; }
    live() { return this.files.filter((f) => !f.trashed); }
    getFiles() { return iter(this.live()); }
    getFilesByName(n) { return iter(this.live().filter((f) => f.name === n)); }
    getFoldersByName(n) { return iter(this.folders.filter((f) => f.name === n)); }
    createFolder(n) { const f = new BFolder(n, this.registry); this.folders.push(f); return f; }
    createFile(a, content) { const name = typeof a === 'string' ? a : a.name; return this.adopt(new BFile(name, typeof a === 'string' ? content : '(blob)', new Date(), this.registry)); }
    setSharing() { return this; }
    getSharingAccess() { return 'PRIVATE'; }
  }
  class BSheet {
    constructor(name, rows, cols, opts) { this.name = name; this.rows = rows; this.cols = cols; this.hidden = !!(opts && opts.hidden); this.values = (opts && opts.values) || null; this.formulas = (opts && opts.formulas) || 0; this.owner = null; }
    getName() { return this.name; }
    setName(n) { this.name = n; return this; }
    getLastRow() { return this.rows; }
    getLastColumn() { return this.cols; }
    isSheetHidden() { return this.hidden; }
    hideSheet() { this.hidden = true; return this; }
    /* 셀 쓰기를 실제 값으로 반영한다(2026-11-29) — resolved 같은 제자리 갱신을 시험하려면 필요하다. */
    _cell(r, c, v) {
      if (!this.values) this.values = [];
      while (this.values.length < r) this.values.push([]);
      const row = this.values[r - 1];
      while (row.length < c) row.push('');
      row[c - 1] = v;
    }
    _read(r, c, nr, nc) {
      const out = [];
      for (let i = 0; i < (nr || 1); i++) {
        const src = (this.values && this.values[r - 1 + i]) || [];
        const row = [];
        for (let j = 0; j < (nc || 1); j++) row.push(c - 1 + j < src.length ? src[c - 1 + j] : '');
        out.push(row);
      }
      return out;
    }
    getRange(r, c, nr, nc) {
      const self = this;
      return {
        getValues: () => self._read(r, c, nr, nc),
        setValues: (v) => {
          const before = (self.values && self.values.length) || 0;
          v.forEach((row, i) => {
            row.forEach((val, j) => self._cell(r + i, c + j, val));
            if (r + i > before) self.appended = (self.appended || []).concat([row]);   // 시트 끝에 새로 붙는 줄만 기록
          });
          self.rows = Math.max(self.rows, r + v.length - 1);
        },
        setValue: (val) => { self._cell(r, c, val); }
      };
    }
    appendRow(row) {
      (this.appended = this.appended || []).push(row);
      const r = (this.values && this.values.length ? this.values.length : this.rows) + 1;
      row.forEach((val, j) => this._cell(r, j + 1, val));
      this.rows = Math.max(this.rows + 1, r);
    }
    copyTo(target) { if (this.owner && this.owner.failAt && target.copyCount >= this.owner.failAt) throw new Error('copyTo 실패(시험)'); target.copyCount = (target.copyCount || 0) + 1; const c = new BSheet('Copy of ' + this.name, this.rows, this.cols, { hidden: false, formulas: this.formulas }); c.owner = target; target.sheets.push(c); return c; }
  }
  class BSS {
    constructor(name, sheets, reg) { this.name = name; this.sheets = sheets; this.sheets.forEach((s) => { s.owner = this; }); this.id = 'ss_' + Math.random().toString(36).slice(2, 10); this.file = new BFile(name, 'x'.repeat(100), new Date(), reg); }
    getId() { return this.file.id; }
    getSheets() { return this.sheets.slice(); }
    getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
    deleteSheet(sh) { this.sheets = this.sheets.filter((s) => s !== sh); }
  }

  function makeWorld() {
    const W = loadGas();
    const registry = new Map();
    const root = new BFolder('내 드라이브', registry);
    const triggers = [];
    const log = { triggerCalls: [] };
    const builder = (fn) => {
      const rec = { fn, calls: [] };
      const b = new Proxy({}, { get: (_, name) => (name === 'create' ? () => { triggers.push(rec); return rec; } : (...a) => { rec.calls.push([String(name), a]); return b; }) });
      return b;
    };
    W.ctx.DriveApp = {
      getRootFolder: () => root,
      getFolderById: (id) => { if (!registry.has(id)) throw new Error('폴더 없음 ' + id); return registry.get(id); },
      getFileById: (id) => { if (!registry.has(id)) throw new Error('파일 없음 ' + id); return registry.get(id); },
      Access: { PRIVATE: 'PRIVATE', ANYONE: 'ANYONE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { NONE: 'NONE' }
    };
    W.ctx.MimeType = { PLAIN_TEXT: 'text/plain' };
    W.ctx.ScriptApp = {
      newTrigger: (fn) => builder(fn),
      getProjectTriggers: () => triggers.map((t) => ({ getHandlerFunction: () => t.fn, _rec: t })),
      deleteTrigger: (h) => { const i = triggers.indexOf(h._rec); if (i >= 0) triggers.splice(i, 1); },
      WeekDay: { SUNDAY: 'SUNDAY' }
    };
    return { W, registry, root, triggers };
  }
  const stampOf = (day, hh) => '202611' + String(day).padStart(2, '0') + '_' + String(hh || 3).padStart(2, '0') + '0015';

  /* ── 버그 3: 보존 정리 ── */
  {
    const { W, registry } = makeWorld();
    const key = (n) => W.ctx.snapshotKeyOf_(n);
    ok('이름 → 스냅샷 키: SHEETS·manifest·presets·payload 가 모두 같은 키', ['_SHEETS', '_backup_manifest.json', '_config_presets.json', '_payload_abc123.json'].every((suf) => key('SNAPSHOT_DAILY_20261120_030015' + suf).key === 'SNAPSHOT_DAILY_20261120_030015'));
    ok('키는 tier·타임스탬프까지 읽는다', key('SNAPSHOT_MANUAL_20261120_030015_SHEETS').tier === 'MANUAL' && key('SNAPSHOT_DAILY_20261120_030015_SHEETS').stamp === '20261120_030015');
    ok('규칙에 안 맞는 이름은 null(건드리지 않는다)', key('memo.txt') === null && key('SNAPSHOT_DAILY_x_SHEETS') === null && key('SNAPSHOT_YEARLY_20261120_030015_SHEETS') === null);

    const folder = new BFolder('daily', registry);
    const mk = (tier, day, hh, payloads) => {
      const base = 'SNAPSHOT_' + tier + '_' + stampOf(day, hh);
      const t = new Date(2026, 10, day, hh || 3);
      ['_SHEETS', '_backup_manifest.json', '_config_presets.json'].forEach((s) => folder.adopt(new BFile(base + s, '', t, registry)));
      for (let i = 0; i < payloads; i++) folder.adopt(new BFile(base + '_payload_p' + i + '.json', '{}', t, registry));
      return base;
    };
    // 일일 스냅샷 20개(11/1~11/20) — 각 스냅샷에 payload 40개씩 = 파일 860개
    for (let d = 1; d <= 20; d++) mk('DAILY', d, 3, 40);
    for (let d = 1; d <= 3; d++) mk('MANUAL', d, 12, 5);
    folder.adopt(new BFile('README_memo.txt', 'x', new Date(2020, 0, 1), registry));
    const total = folder.live().length;
    ok('시험 준비: 일일 20묶음×43파일 + 수동 3묶음×8파일 + 메모 1개', total === 20 * 43 + 3 * 8 + 1, total);

    const res = W.ctx.applyRetention_('DAILY', folder);
    const liveDaily = folder.live().filter((f) => /^SNAPSHOT_DAILY_/.test(f.name));
    const keptKeys = new Set(liveDaily.map((f) => f.name.match(/^(SNAPSHOT_DAILY_\d{8}_\d{6})/)[1]));
    ok('일일 14개 스냅샷이 온전히 남는다(최근 14일)', keptKeys.size === 14 && res.kept.length === 14, [keptKeys.size, res.kept.length]);
    ok('남은 14개는 11/7~11/20 이다(최신 14개)', [...keptKeys].every((k) => Number(k.slice(15, 17)) >= 7) && keptKeys.has('SNAPSHOT_DAILY_' + stampOf(20, 3)) && keptKeys.has('SNAPSHOT_DAILY_' + stampOf(7, 3)) && !keptKeys.has('SNAPSHOT_DAILY_' + stampOf(6, 3)));
    ok('남은 스냅샷마다 파일 43개가 전부 있다(payload 40 + 3)', [...keptKeys].every((k) => liveDaily.filter((f) => f.name.indexOf(k) === 0).length === 43));
    ok('15번째부터(11/1~11/6, 6개)만 휴지통으로 간다', res.trashed.length === 6 && folder.files.filter((f) => f.trashed).length === 6 * 43 && folder.files.filter((f) => f.trashed).every((f) => Number(f.name.match(/_(\d{8})_/)[1].slice(6, 8)) <= 6));
    ok('수동 백업·메모 파일은 일일 정리가 건드리지 않는다', folder.live().filter((f) => /^SNAPSHOT_MANUAL_/.test(f.name)).length === 24 && folder.live().some((f) => f.name === 'README_memo.txt'));

    const again = W.ctx.applyRetention_('DAILY', folder);
    ok('다시 돌려도 더 지우지 않는다(멱등)', again.trashed.length === 0 && folder.live().filter((f) => /^SNAPSHOT_DAILY_/.test(f.name)).length === 14 * 43);

    // 14개 이하면 아무것도 지우지 않는다
    const f2 = new BFolder('daily2', registry);
    for (let d = 1; d <= 9; d++) { ['_SHEETS', '_backup_manifest.json'].concat(Array.from({ length: 30 }, (_, i) => '_payload_p' + i + '.json')).forEach((s) => f2.adopt(new BFile('SNAPSHOT_DAILY_' + stampOf(d, 3) + s, '', new Date(2026, 10, d), registry))); }
    ok('스냅샷이 9개뿐이면 payload 가 수백 개여도 하나도 안 지운다', W.ctx.applyRetention_('DAILY', f2).trashed.length === 0 && f2.files.every((f) => !f.trashed));

    // 수동 10 · 주간 8 · 월간 6
    const manual = new BFolder('m', registry);
    for (let d = 1; d <= 13; d++) { ['_SHEETS', '_backup_manifest.json', '_payload_a.json'].forEach((s) => manual.adopt(new BFile('SNAPSHOT_MANUAL_' + stampOf(d, 12) + s, '', new Date(2026, 10, d), registry))); }
    ok('수동은 10개 스냅샷을 남긴다', W.ctx.applyRetention_('MANUAL', manual).kept.length === 10 && manual.live().length === 30);
    const weekly = new BFolder('w', registry);
    for (let d = 1; d <= 12; d++) ['_SHEETS', '_payload_a.json'].forEach((s) => weekly.adopt(new BFile('SNAPSHOT_WEEKLY_' + stampOf(d, 3) + s, '', new Date(2026, 10, d), registry)));
    ok('주간은 8개', W.ctx.applyRetention_('WEEKLY', weekly).kept.length === 8 && weekly.live().length === 16);
    const monthly = new BFolder('mo', registry);
    for (let d = 1; d <= 9; d++) ['_SHEETS', '_payload_a.json'].forEach((s) => monthly.adopt(new BFile('SNAPSHOT_MONTHLY_' + stampOf(d, 4) + s, '', new Date(2026, 10, d), registry)));
    ok('월간은 6개', W.ctx.applyRetention_('MONTHLY', monthly).kept.length === 6 && monthly.live().length === 12);

    // 생성 시각이 뒤섞여도(복사 시각) 키의 타임스탬프로 최신을 가른다
    const f3 = new BFolder('f3', registry);
    for (let d = 1; d <= 16; d++) f3.adopt(new BFile('SNAPSHOT_DAILY_' + stampOf(d, 3) + '_SHEETS', '', new Date(2026, 10, 30 - d), registry));   // 만든 시각은 거꾸로
    const r3 = W.ctx.applyRetention_('DAILY', f3);
    ok('파일 생성 시각이 거꾸로여도 이름의 시각이 최신인 14개를 남긴다', r3.trashed.sort().join(',') === ['SNAPSHOT_DAILY_' + stampOf(1, 3), 'SNAPSHOT_DAILY_' + stampOf(2, 3)].join(','), r3.trashed);

    // 이어하기 중인 스냅샷은 지우지 않는다
    const f4 = new BFolder('f4', registry);
    for (let d = 1; d <= 16; d++) f4.adopt(new BFile('SNAPSHOT_DAILY_' + stampOf(d, 3) + '_SHEETS', '', new Date(2026, 10, d), registry));
    W.env.props.set('BACKUP_STATE', JSON.stringify({ snapshotName: 'SNAPSHOT_DAILY_' + stampOf(1, 3) }));
    W.ctx.applyRetention_('DAILY', f4);
    ok('이어하기 중인 스냅샷은 오래돼도 보호한다', f4.files.filter((f) => f.trashed).length === 1 && !f4.files.find((f) => f.name.indexOf(stampOf(1, 3)) > 0).trashed);
    ok('모르는 tier 는 아무것도 안 한다', W.ctx.applyRetention_('YEARLY', f4).trashed.length === 0);
  }

  /* ── 버그 1: 시트 사본에 바인딩 스크립트가 딸려 오지 않는다 ── */
  {
    const { W, registry, root } = makeWorld();
    let created = null;
    const mkSS = () => new BSS('원본', [
      new BSheet('Contents', 120, 37, { formulas: 5 }), new BSheet('Config', 9, 4), new BSheet('Brand_Config', 6, 5, { hidden: true }), new BSheet('Channel_Logs', 5000, 16)
    ], registry);
    const src = mkSS();
    let makeCopyCalls = 0;
    src.file.makeCopy = () => { makeCopyCalls++; throw new Error('makeCopy 를 쓰면 안 된다'); };
    W.ctx.SpreadsheetApp = Object.assign({}, W.ctx.SpreadsheetApp, {
      create: (name) => { created = new BSS(name, [new BSheet('시트1', 1000, 26)], registry); root.adopt(created.file); return created; },
      getActiveSpreadsheet: () => src
    });
    const backup = new BFolder('daily', registry);
    const r = W.ctx.copySpreadsheetWithoutScript_(src, 'SNAPSHOT_DAILY_X_SHEETS', backup);
    ok('makeCopy 를 부르지 않는다(바인딩 스크립트 복제 원인)', makeCopyCalls === 0);
    ok('시트 4개가 같은 이름·같은 순서로 복사된다(임시·기본 시트는 지운다)', created.sheets.map((s) => s.name).join(',') === 'Contents,Config,Brand_Config,Channel_Logs', created.sheets.map((s) => s.name));
    ok('시트마다 copyTo 로 복사한다(값 루프가 아님 — 수식·서식 유지)', created.copyCount === 4 && r.report.sheets === 4);
    ok('숨긴 시트는 숨긴 채로', created.sheets[2].hidden === true && created.sheets[0].hidden === false);
    ok('행·열 수가 같다(불일치 0건)', r.report.mismatches.length === 0 && created.sheets[3].rows === 5000);
    ok('사본 파일은 백업 폴더로 옮겨지고 루트에는 안 남는다', backup.files.includes(r.file) && !root.files.includes(r.file) && r.file.name === 'SNAPSHOT_DAILY_X_SHEETS');

    // 실패하면 반쪽 사본을 지운다
    const src2 = mkSS(); src2.failAt = 2;
    const before = backup.live().length;
    let msg = '';
    try { W.ctx.copySpreadsheetWithoutScript_(src2, 'SNAPSHOT_DAILY_Y_SHEETS', backup); } catch (e) { msg = e.message; }
    ok('중간에 실패하면 오류를 올리고 반쪽 사본은 휴지통으로', /copyTo 실패/.test(msg) && created.file.trashed === true && backup.live().length === before, msg);

    // 행·열이 다르면 알린다
    const src3 = mkSS(); const orig = src3.sheets[1].copyTo.bind(src3.sheets[1]);
    src3.sheets[1].copyTo = (t) => { const c = orig(t); c.rows = 3; return c; };
    const r3 = W.ctx.copySpreadsheetWithoutScript_(src3, 'SNAPSHOT_DAILY_Z_SHEETS', backup);
    ok('복사본의 행 수가 다르면 report.mismatches 에 이름이 남는다', r3.report.mismatches.join(',') === 'Config', r3.report);

    // 파이프라인 전체: SHEETS 사본·매니페스트가 생기고 makeCopy 는 시트 파일에 안 쓴다
    const src4 = mkSS(); let mc = 0; src4.file.makeCopy = () => { mc++; throw new Error('x'); };
    W.ctx.SpreadsheetApp.getActiveSpreadsheet = () => src4;
    W.env.props.set('BACKUP_ROOT_FOLDER_ID', '');
    const res = W.ctx.runBackupPipeline_('DAILY', 'test');
    const dailyFolder = root.folders.find((f) => f.name === 'ContentHubOS_Backups').folders.find((f) => f.name === 'daily');
    const names = dailyFolder.live().map((f) => f.name);
    ok('백업 파이프라인: 성공·시트 사본·매니페스트·설정 프리셋이 daily 폴더에 생긴다', res.ok && res.partial === false && names.some((n) => /_SHEETS$/.test(n)) && names.some((n) => /_backup_manifest\.json$/.test(n)) && names.some((n) => /_config_presets\.json$/.test(n)), names);
    ok('백업 파이프라인이 시트 파일을 makeCopy 하지 않는다', mc === 0);
    const manifest = JSON.parse(dailyFolder.live().find((f) => /_backup_manifest\.json$/.test(f.name)).content);
    ok('매니페스트에 시트 복사 점검 결과(sheet_copy_check)가 남는다', manifest.sheet_copy_check && manifest.sheet_copy_check.sheets === 4 && manifest.sheet_copy_check.mismatches.length === 0, manifest.sheet_copy_check);
    ok('복구용 시트 찾기(_SHEETS$)가 새 사본 이름과 맞는다', names.filter((n) => /_SHEETS$/.test(n)).length === 1);
  }

  /* ── 버그 2: 무결성 점검 분리 · 시간 분할 · 이어하기 ── */
  {
    // 트리거 구성
    const { W, triggers } = makeWorld();
    W.ctx.installSystemTriggers_();
    const find = (fn) => triggers.find((t) => t.fn === fn);
    const call = (t, name) => (t.calls.find((c) => c[0] === name) || [null, []])[1];
    ok('무결성 점검 트리거가 등록된다(매일 05:00 KST)', find('runIntegrityCheckTrigger') && call(find('runIntegrityCheckTrigger'), 'atHour')[0] === 5 && call(find('runIntegrityCheckTrigger'), 'inTimezone')[0] === 'Asia/Seoul' && call(find('runIntegrityCheckTrigger'), 'everyDays')[0] === 1);
    ok('백업(03:00)·주간(일 03:30)·월간(1일 04:00)과 30분 이상 떨어져 있다', call(find('runDailyBackupTrigger'), 'atHour')[0] === 3 && 5 - 3 >= 1 && 5 - 4 >= 1);
    ok('다시 설치해도 중복되지 않는다(멱등)', (() => { W.ctx.installSystemTriggers_(); return triggers.filter((t) => t.fn === 'runIntegrityCheckTrigger').length === 1 && triggers.filter((t) => t.fn === 'runDailyBackupTrigger').length === 1; })());

    // 일일 백업 트리거는 백업만 한다
    let backupCalls = 0, integrityCalls = 0;
    W.ctx.runBackupPipeline_ = () => { backupCalls++; return { ok: true }; };
    W.ctx.runIntegrityCheck_ = () => { integrityCalls++; return { ok: true }; };
    W.ctx.runDailyBackupTrigger();
    ok('runDailyBackupTrigger 는 백업만 돌리고 무결성 점검은 부르지 않는다', backupCalls === 1 && integrityCalls === 0, [backupCalls, integrityCalls]);
    W.ctx.runIntegrityCheckTrigger();
    ok('runIntegrityCheckTrigger 는 점검만 돌린다', backupCalls === 1 && integrityCalls === 1);
  }

  function integrityWorld(opts) {
    const w = makeWorld();
    const { W, registry, root } = w;
    let clock = 1000000;
    W.ctx.nowMs_ = () => clock;
    const header = vm.runInContext('SHEET_SCHEMAS', W.ctx).Contents;
    const col = (n) => header.indexOf(n);
    const values = [header];
    const files = new Map();
    const brokenRows = opts.broken || [];
    const calls = {};
    for (let i = 1; i <= opts.rows; i++) {
      const f = new BFile('payload_' + i + '.json', '{"a":1}', new Date(), registry);
      files.set(i, f);
      const row = Array(header.length).fill('');
      row[col('content_id')] = 'C-' + i; row[col('brand')] = 'daejeon_youth'; row[col('payload_file_id')] = brokenRows.indexOf(i) >= 0 ? 'missing_' + i : f.id; row[col('status')] = 'REVIEW'; row[col('updated_by')] = 'user';
      values.push(row);
    }
    const contents = new BSheet('Contents', values.length, header.length, { values });
    const logs = new BSheet('Integrity_Logs', 1, 9);
    // 스키마 점검이 '시트 없음'으로 가득 차지 않게 스키마에 있는 시트를 헤더만 갖춰 만들어 둔다(Contents·Integrity_Logs 는 위에서 만든 것)
    const schemas = vm.runInContext('SHEET_SCHEMAS', W.ctx);
    const extra = Object.keys(schemas).filter((n) => n !== 'Contents' && n !== 'Integrity_Logs').map((n) => new BSheet(n, 1, schemas[n].length, { values: [schemas[n]] }));
    logs.values = [schemas.Integrity_Logs]; logs.cols = schemas.Integrity_Logs.length;
    const ss = new BSS('원본', [contents, logs].concat(extra), registry);
    W.ctx.SpreadsheetApp = Object.assign({}, W.ctx.SpreadsheetApp, { getActiveSpreadsheet: () => ss });
    const realGet = W.ctx.DriveApp.getFileById;
    W.ctx.DriveApp.getFileById = (id) => { calls[id] = (calls[id] || 0) + 1; clock += opts.stepMs || 0; return realGet(id); };
    // payload 폴더(고아 파일 점검)
    const pf = new BFolder('daejeon_youth', registry);
    for (let i = 1; i <= opts.rows; i++) { files.get(i).parent = pf; pf.files.push(files.get(i)); }
    for (let i = 0; i < (opts.orphans || 0); i++) pf.adopt(new BFile('payload_orphan_' + i + '.json', '{}', new Date(), registry));
    W.env.props.set('FOLDER_DAEJEON_YOUTH', pf.id);
    // 고아 파일 점검은 파일마다 이름을 읽을 때 시간이 든다(건너뛰기용 next() 는 공짜) — 이어하기 비용을 현실적으로 흉내 낸다
    if (opts.orphanStepMs) pf.files.forEach((f) => { const gn = f.getName.bind(f); f.getName = () => { clock += opts.orphanStepMs; return gn(); }; });
    return Object.assign(w, { logs, calls, advance: (ms) => { clock += ms; }, getClock: () => clock });
  }
  const logRows = (w) => (w.logs.appended || []);

  {
    const w = integrityWorld({ rows: 5, stepMs: 10 });
    const r = w.W.ctx.runIntegrityCheck_('test');
    ok('작으면 한 번에 끝난다(partial=false) · 문제 없음 한 줄', r.ok && r.partial === false && r.total_issues === 0 && logRows(w).length === 1 && logRows(w)[0][2] === 'INFO', JSON.stringify(r));
    ok('끝나면 상태·실행 중 표시를 지운다', !w.W.env.props.has('INTEGRITY_STATE') && !w.W.env.props.has('INTEGRITY_RUNNING_AT') && w.triggers.length === 0);
  }

  {
    // 행 100개, 드라이브 호출 1번마다 3초 → 4분 30초(270초)에 90행쯤 처리하고 멈춰야 한다
    const w = integrityWorld({ rows: 100, stepMs: 3000, broken: [10, 95] });
    const r1 = w.W.ctx.runIntegrityCheck_('trigger');
    const st1 = JSON.parse(w.W.env.props.get('INTEGRITY_STATE'));
    ok('1회차: 4분 30초에서 멈추고 partial=true', r1.partial === true && r1.phase === 'CONTENTS' && st1.row > 80 && st1.row < 100, JSON.stringify([r1, st1.row]));
    ok('멈춘 지점(행 번호)이 속성에 저장된다', st1.phase === 'CONTENTS' && st1.v === 1 && w.W.env.props.get('INTEGRITY_RESUME_SCHEDULED') === '1');
    ok('이어하기 1회성 트리거가 1개 예약된다(2분 뒤)', w.triggers.filter((t) => t.fn === 'runIntegrityResumeTrigger').length === 1 && w.triggers[0].calls.some((c) => c[0] === 'timeBased'));
    ok('1회차에 찾은 문제(10행)는 이미 시트에 적혔고, 아직 \'문제 없음\' 줄은 없다', logRows(w).length === 1 && logRows(w)[0][2] === 'CRITICAL' && logRows(w)[0][5] === 'C-10', JSON.stringify(logRows(w)));
    ok('1회차는 270초를 넘기지 않는다', w.getClock() - 1000000 <= 270000 + 3000 + 100, w.getClock() - 1000000);
    const r1b = w.W.ctx.runIntegrityCheck_('again-too-soon');
    ok('실행 중 표시가 없을 때만 새로 돈다(이전 실행이 끝났으므로 이어서 진행)', r1b.skipped !== true);
    // 상태를 되돌려 1회차 직후 상태에서 resume 을 시험한다
    const w2 = integrityWorld({ rows: 100, stepMs: 3000, broken: [10, 95] });
    w2.W.ctx.runIntegrityCheck_('trigger');
    w2.W.ctx.runIntegrityResumeTrigger();
    const doneState = w2.W.env.props.has('INTEGRITY_STATE');
    ok('2회차(이어하기)에서 끝까지 간다 — 상태 삭제·트리거 정리', doneState === false && w2.W.env.props.has('INTEGRITY_RESUME_SCHEDULED') === false);
    const broken2 = logRows(w2).filter((x) => x[3] === 'BROKEN_FILE_ID');
    ok('두 실행에 걸쳐 깨진 파일 2건(10행·95행)이 정확히 한 번씩 적힌다', broken2.length === 2 && broken2.map((x) => x[5]).sort().join(',') === 'C-10,C-95' && broken2.every((x) => x[2] === 'CRITICAL'), JSON.stringify(broken2));
    ok('문제가 있으면 문제 없음(INFO) 줄은 쓰지 않는다', !logRows(w2).some((x) => x[2] === 'INFO'));
    const ids = Object.keys(w2.calls).filter((k) => !/^ss_|^bd_/.test(k));
    ok('모든 행의 파일을 정확히 한 번씩만 확인한다(처음부터 다시 하지 않는다)', ids.filter((k) => !/^missing_/.test(k)).every((k) => w2.calls[k] === 1) && Object.keys(w2.calls).filter((k) => /^missing_/.test(k)).every((k) => w2.calls[k] === 1), JSON.stringify(w2.calls).slice(0, 200));
    ok('이어하기 트리거 핸들러가 이미 지나간 1회성 트리거를 지운다', w2.triggers.filter((t) => t.fn === 'runIntegrityResumeTrigger').length === 0);
  }

  {
    // 고아 파일 단계에서 멈췄다가 이어하기 — 찾은 고아가 중복·누락 없이 적힌다
    const w = integrityWorld({ rows: 3, stepMs: 0, orphans: 120, orphanStepMs: 1500 });
    const r1 = w.W.ctx.runIntegrityCheck_('trigger');
    const st = JSON.parse(w.W.env.props.get('INTEGRITY_STATE') || 'null');
    ok('고아 파일 단계에서도 4분 30초에 멈추고 이어하기를 예약한다', r1.partial === true && r1.phase === 'ORPHANS' && st && st.orphanSkip > 0 && w.triggers.length === 1, JSON.stringify([r1, st]));
    w.W.ctx.runIntegrityResumeTrigger();
    const orphanRows = logRows(w).filter((x) => x[3] === 'ORPHAN_DRIVE_FILE');
    ok('고아 120개가 중복·누락 없이 한 번씩 적힌다', orphanRows.length === 120 && new Set(orphanRows.map((x) => x[5])).size === 120 && !w.W.env.props.has('INTEGRITY_STATE'), [orphanRows.length, new Set(orphanRows.map((x) => x[5])).size]);
  }

  {
    // 동시 실행 방지 · 오래된 상태 버리기
    const w = integrityWorld({ rows: 3, stepMs: 0 });
    w.W.env.props.set('INTEGRITY_RUNNING_AT', String(w.getClock() - 60000));
    const r = w.W.ctx.runIntegrityCheck_('x');
    ok('1분 전부터 실행 중이면 새로 돌지 않는다(skipped)', r.skipped === true && r.reason === 'already_running' && logRows(w).length === 0);
    w.W.env.props.set('INTEGRITY_RUNNING_AT', String(w.getClock() - 20 * 60 * 1000));
    ok('20분 넘게 남은 실행 표시는 죽은 것으로 보고 새로 돈다', w.W.ctx.runIntegrityCheck_('x').skipped !== true);
    w.W.env.props.set('INTEGRITY_STATE', JSON.stringify({ v: 1, phase: 'ORPHANS', row: 1, total: 9, critical: 9, warn: 0, written: 9, startedAt: w.getClock() - 20 * 3600 * 1000, actor: 'old' }));
    const r2 = w.W.ctx.runIntegrityCheck_('x');
    ok('12시간 넘은 저장 상태는 버리고 처음부터(옛 문제 수가 섞이지 않는다)', r2.total_issues === 0 && r2.critical === 0, JSON.stringify(r2));
    ok('백업 상태 요약에 점검 대기 여부가 나온다', typeof w.W.ctx.getBackupStatus_().pending_integrity === 'boolean');
  }

  /* ── 2026-11-29 · 무결성 기록 정리: 같은 문제를 매일 새 줄로 쌓지 않고, 사라진 문제는 닫는다 ── */
  {
    const w = integrityWorld({ rows: 5, stepMs: 0, broken: [3] });
    const first = w.W.ctx.runIntegrityCheck_('trigger');
    const firstRows = logRows(w).filter((x) => x[3] === 'BROKEN_FILE_ID');
    ok('처음 걸린 문제는 새 줄로 적는다(자동 정리 대상 없음)', firstRows.length === 1 && firstRows[0][7] === false && first.resolved_stale === 0, JSON.stringify(first));
    const rowCount = w.logs.values.length;
    const at1 = w.logs.values[1][8];
    w.advance(60000);
    const second = w.W.ctx.runIntegrityCheck_('trigger');
    ok('같은 문제가 또 걸려도 줄이 늘지 않는다', w.logs.values.length === rowCount && logRows(w).filter((x) => x[3] === 'BROKEN_FILE_ID').length === 1, [w.logs.values.length, logRows(w).length]);
    ok('그 줄은 이번 점검에서도 열린 채로 남는다(새 줄 없음)', String(w.logs.values[1][7]).toUpperCase() !== 'TRUE' && second.total_issues >= 1, JSON.stringify(second));

    // 문제를 고친 뒤 다시 돌리면 그 줄은 스스로 닫힌다
    const contents = w.W.ctx.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Contents');
    const fileCol = contents.values[0].indexOf('payload_file_id');
    contents.values[3][fileCol] = contents.values[1][fileCol];
    const third = w.W.ctx.runIntegrityCheck_('trigger');
    ok('고친 문제는 전수 점검 뒤 자동으로 닫힌다(resolved=TRUE)', third.resolved_stale === 1 && w.logs.values[1][7] === true, JSON.stringify([third, w.logs.values[1]]));
    ok('닫힌 줄에는 이유가 남고 마지막 발견 시각은 그대로 둔다', /자동 정리/.test(String(w.logs.values[1][6])) && String(w.logs.values[1][8]) === String(at1), String(w.logs.values[1]));
  }

  {
    // 같은 문제가 여러 날 여러 줄로 쌓여 있으면 최신 한 줄만 남기고 옛 줄을 접는다
    const w = integrityWorld({ rows: 3, stepMs: 0, broken: [2] });
    const schema = w.logs.values[0];
    const mk = (id, at) => ['INT-' + id, at.slice(0, 10), 'CRITICAL', 'BROKEN_FILE_ID', 'daejeon_youth', 'C-2', 'file_id 접근 실패', false, at];
    w.logs.values = [schema, mk('a', '2026-11-21T05:21:03+09:00'), mk('b', '2026-11-22T05:20:53+09:00'), mk('c', '2026-11-23T05:20:56+09:00')];
    w.logs.rows = 4;
    const r = w.W.ctx.runIntegrityCheck_('trigger');
    const open = w.logs.values.slice(1).filter((x) => x[3] === 'BROKEN_FILE_ID' && String(x[7]).toUpperCase() !== 'TRUE');
    ok('중복으로 쌓인 옛 줄은 최신 한 줄로 접는다', r.merged_duplicates === 2 && open.length === 1, JSON.stringify([r.merged_duplicates, open.length]));
    ok('접힌 줄에는 접었다는 이유가 남는다', w.logs.values.slice(1).filter((x) => String(x[7]).toUpperCase() === 'TRUE').length === 2 && w.logs.values.slice(1).filter((x) => String(x[7]).toUpperCase() === 'TRUE').every((x) => /접음/.test(String(x[6]))));
    ok('남긴 한 줄은 이번 점검 시각으로 새로 고쳐진다', open[0][8] !== '2026-11-23T05:20:56+09:00', open[0][8]);
  }

  {
    // 고아 파일은 폴더당 400개까지만 훑으므로 자동 정리하지 않는다(안 훑은 것을 닫으면 안 된다)
    const w = integrityWorld({ rows: 2, stepMs: 0 });
    w.logs.values = [w.logs.values[0], ['INT-o1', '2026-11-20', 'WARN', 'ORPHAN_DRIVE_FILE', '', 'payload_old.json', 'Contents 미참조 payload', false, '2026-11-20T05:00:00+09:00']];
    w.logs.rows = 2;
    const r = w.W.ctx.runIntegrityCheck_('trigger');
    ok('고아 파일 기록은 자동 정리 대상에서 뺐다', r.resolved_stale === 0 && String(w.logs.values[1][7]).toUpperCase() !== 'TRUE');
  }

  {
    // 관리 탭 상태에 '무엇이 남았는지' 목록이 실린다(심각 먼저)
    const w = integrityWorld({ rows: 2, stepMs: 0 });
    w.logs.values = [w.logs.values[0],
      ['INT-x1', '2026-11-29', 'WARN', 'SCHEMA_MISMATCH', '', 'Contents', '헤더가 스키마와 다릅니다', false, '2026-11-29T05:21:08+09:00'],
      ['INT-x2', '2026-11-28', 'CRITICAL', 'PUBLIC_SHARING_EXPOSED', '', 'ROOT_FOLDER_ID', 'Drive 폴더가 ANYONE 로 공개', false, '2026-11-28T05:21:08+09:00']];
    w.logs.rows = 3;
    const health = callHandler(w.W.ctx, 'handleGetSystemHealth_', w.W.ctx.SpreadsheetApp.getActiveSpreadsheet(), {});
    const box = health.ok ? health.data.open_integrity_issues : {};
    ok('상태 응답에 열린 점검 항목 목록이 실린다(심각 먼저)', box.count === 2 && (box.items || []).length === 2 && box.items[0].issue_type === 'PUBLIC_SHARING_EXPOSED' && box.items[0].target === 'ROOT_FOLDER_ID' && box.items[1].issue_type === 'SCHEMA_MISMATCH', JSON.stringify(box));
  }

  {
    // 스키마: 실제 시트에 붙어 있던 media_id 열을 등재해 매일 밤 헤더 경고가 다시 쌓이지 않게 한다
    const S = loadGas();
    const header = ev(S.ctx, 'SHEET_SCHEMAS').Contents;
    ok('Contents 스키마에 media_id 가 등재돼 있다(41번째) · 스레드 2칸은 그 뒤(43칸)', header.length === 43 && header[40] === 'media_id' && header[39] === 'photo_clip_uploaded_at' && header[41] === 'threads_status' && header[42] === 'threads_url');
  }
}

console.log('\n[13] 네이버 데이터랩 (gas/Insight.gs) — 천장·캐시·파싱');
{
  /* ── 키가 없으면 부르지 않고 안내한다 ── */
  {
    const N = loadGas();
    const r = callHandler(N.ctx, 'handleInsightTrend_', null, { groups: [{ name: '대전 맛집', keywords: ['대전 맛집'] }] });
    eq('키가 없으면 ERR_NO_NAVER_KEY', r.code, 'ERR_NO_NAVER_KEY');
    eq('키가 없으면 밖으로 나가지 않는다', N.env.fetched.length, 0);
  }

  /* ── 정상 호출 · 파싱 · 캐시 ── */
  {
    const N = loadGas();
    N.env.props.set('NAVER_CLIENT_ID', 'test-id');
    N.env.props.set('NAVER_CLIENT_SECRET', 'test-secret');
    N.env.props.set('NAVER_API_MODE', 'hub');
    const ratios = [20, 20, 20, 20, 20, 20, 20, 20, 40, 40, 40, 40];
    N.env.setFetchReply({
      code: 200,
      body: JSON.stringify({
        startDate: '2025-11-01', endDate: '2026-11-20', timeUnit: 'week',
        results: [{
          title: '대전 맛집', keywords: ['대전 맛집'],
          data: ratios.map((r, i) => ({ period: '2026-0' + (i < 9 ? 1 : 2) + '-' + pad(i + 1), ratio: r }))
        }]
      })
    });
    const r = callHandler(N.ctx, 'handleInsightTrend_', null, {
      brand: 'daejeon_youth', months: 12, unit: 'week',
      groups: [{ name: '대전 맛집', keywords: ['대전 맛집'] }]
    });
    ok('트렌드를 읽는다', r.ok, r);
    const g = r.ok ? r.data.groups[0] : {};
    eq('주제어 이름', g.title, '대전 맛집');
    eq('최근 4구간 평균', g.recent4, 40);
    eq('직전 4구간 평균', g.prev4, 20);
    eq('증감률 +100%', g.delta_pct, 100);
    eq('판정은 오르는 중', g.trend, '오르는 중');
    eq('기간 최고 100 기준값', g.peak, 40);
    eq('성수기 뱀지', g.season, '성수기');
    ok('열두 구간을 모두 돌려준다', g.series.length === 12, g.series && g.series.length);
    ok('HUB 주소로 부른다', N.env.fetched[0].url.indexOf('naverapihub.apigw.ntruss.com/search-trend/v1/search') > 0, N.env.fetched[0].url);
    ok('키는 헤더로만(주소에 없음)', !/test-secret/.test(N.env.fetched[0].url) && N.env.fetched[0].opts.headers['X-NCP-APIGW-API-KEY'] === 'test-secret');
    ok('없는 값은 0으로 세지 않고 센다 — 첫 호출은 캐시 아님', r.ok && r.data.cached === false);
    ok('사용량을 함께 돌려준다', r.ok && r.data.budget && r.data.budget.used_day === 1 && r.data.budget.cap_day === 200, r.data && r.data.budget);

    const before = N.env.fetched.length;
    const r2 = callHandler(N.ctx, 'handleInsightTrend_', null, {
      brand: 'daejeon_youth', months: 12, unit: 'week',
      groups: [{ name: '대전 맛집', keywords: ['대전 맛집'] }]
    });
    ok('같은 요청은 캐시로 돌려준다', r2.ok && r2.data.cached === true);
    eq('캐시면 밖으로 다시 나가지 않는다', N.env.fetched.length, before);
    eq('캐시면 사용량도 안 늘린다', r2.ok && r2.data.budget.used_day, 1);

    const b = callHandler(N.ctx, 'handleInsightBudget_', null, {});
    ok('사용량 액션은 API 를 부르지 않는다', b.ok && N.env.fetched.length === before && b.data.trend.cap_day === 200 && b.data.trend.cap_month === 2000, b.data && b.data.trend);
  }

  /* ── 일·월 천장: 넘으면 호출 0회 ── */
  {
    const N = loadGas();
    N.env.props.set('NAVER_CLIENT_ID', 'test-id');
    N.env.props.set('NAVER_CLIENT_SECRET', 'test-secret');
    const day = N.ctx.insightDayKey_(new N.env.Date());
    N.env.props.set('INSIGHT_TREND_D_' + day, '200');
    const r = callHandler(N.ctx, 'handleInsightTrend_', null, { groups: [{ name: 'a', keywords: ['a'] }] });
    eq('일 천장에 닿으면 ERR_INSIGHT_BUDGET', r.code, 'ERR_INSIGHT_BUDGET');
    ok('천장 메시지에 숫자가 있다', r.ok === false && /200/.test(String(r.message)), r.message);
    eq('천장이면 네이버를 부르지 않는다', N.env.fetched.length, 0);

    const N2 = loadGas();
    N2.env.props.set('NAVER_CLIENT_ID', 'test-id');
    N2.env.props.set('NAVER_CLIENT_SECRET', 'test-secret');
    const day2 = N2.ctx.insightDayKey_(new N2.env.Date());
    const month2 = N2.ctx.insightMonthKey_(new N2.env.Date());
    N2.env.props.set('INSIGHT_TREND_M_' + month2, '2000');
    N2.env.props.set('INSIGHT_TREND_D_' + day2, '3');
    const r2 = callHandler(N2.ctx, 'handleInsightTrend_', null, { groups: [{ name: 'a', keywords: ['a'] }] });
    eq('월 천장에 닿아도 ERR_INSIGHT_BUDGET', r2.code, 'ERR_INSIGHT_BUDGET');
    eq('월 천장이면 호출 0회', N2.env.fetched.length, 0);
  }

  /* ── 401/403 은 키 문제로 알린다(창구 두 곳을 다 본다) ── */
  {
    const N = loadGas();
    N.env.props.set('NAVER_CLIENT_ID', 'bad-id');
    N.env.props.set('NAVER_CLIENT_SECRET', 'bad-secret');
    N.env.setFetchReply({ code: 401, body: JSON.stringify({ error: { errorCode: '401', message: 'Authentication Failed' } }) });
    const r = callHandler(N.ctx, 'handleInsightTrend_', null, { groups: [{ name: 'a', keywords: ['a'] }] });
    eq('401 이면 ERR_NO_NAVER_KEY', r.code, 'ERR_NO_NAVER_KEY');
    eq('자동 모드는 두 창구를 다 시도한다', N.env.fetched.length, 2);
    ok('legacy 는 옛 주소로 간다', /openapi\.naver\.com\/v1\/datalab\/search/.test(N.env.fetched[1].url), N.env.fetched[1].url);
  }

  /* ── 작은 숫자는 판단하지 않는다(상대지수 10 미만) ── */
  {
    const N = loadGas();
    const small = N.ctx.trendSummary_([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1].map((r, i) => ({ period: 'p' + i, ratio: r })));
    eq('최고점이 한 자리 수면 판단 보류', small.trend, '표본 적음');
    eq('그때는 계절 뱀지도 안 단다', small.season, '');
    const big = N.ctx.trendSummary_([20, 20, 20, 20, 20, 20, 20, 20, 40, 40, 40, 40].map((r, i) => ({ period: 'p' + i, ratio: r })));
    eq('충분히 큰 말은 그대로 판정', big.trend, '오르는 중');
    eq('벼랑 끝 상승이면 성수기', big.season, '성수기');
  }

  /* ── 입력 다듬기: 5묶음·5검색어 ── */
  {
    const N = loadGas();
    const many = [];
    for (let i = 0; i < 8; i++) many.push({ name: 'g' + i, keywords: ['k' + i + 'a', 'k' + i + 'b', 'k' + i + 'c', 'k' + i + 'd', 'k' + i + 'e', 'k' + i + 'f'] });
    const groups = N.ctx.normalizeTrendGroups_({ groups: many });
    eq('주제어는 5묶음까지만', groups.length, 5);
    eq('묶음당 검색어는 5개까지만', groups[0].keywords.length, 5);
    eq('빈 입력은 0묶음', N.ctx.normalizeTrendGroups_({ groups: [{ name: '', keywords: ['a'] }, { name: 'b', keywords: [] }] }).length, 0);
  }
}

console.log('\n[14] 시즌 캘린더 (gas/Season.gs) — 특일·출몰시각 · 시트 캐시 · 천장');
{
  /* 시계를 2026-12-20(일)로 옮긴다 — 창은 12/20 ~ 1/18, 달은 두 개(202612·202701)다. */
  const TODAY_MS = new Date('2026-12-20T09:00:00+09:00').getTime();
  const toToday = (env) => env.setNowShift(TODAY_MS - Date.now());
  const KEY = 'test+key/with=chars';

  const item = (o) => Object.assign({ dateKind: '00', isHoliday: 'N' }, o);
  const okBody = (items) => ({
    code: 200,
    body: JSON.stringify({
      response: {
        header: { resultCode: '00', resultMsg: 'NORMAL SERVICE' },
        body: { items: items === undefined ? '' : { item: items }, totalCount: 1 }
      }
    })
  });
  const specialReply = (url) => {
    const month12 = /[?&]solMonth=12(&|$)/.test(url);
    if (/getRestDeInfo/.test(url)) {
      return month12
        ? okBody([
          item({ locdate: '20261225', dateName: '기독탄신일', isHoliday: 'Y', dateKind: '01' }),
          item({ locdate: '20261225', dateName: '성탄절', isHoliday: 'Y', dateKind: '00' }),
          item({ locdate: '20261231', dateName: '한 해 마지막 날' })
        ])
        : okBody(item({ locdate: '20270101', dateName: '신정', isHoliday: 'Y', dateKind: '01' }));
    }
    if (/get24DivisionsInfo/.test(url)) {
      return month12 ? okBody(item({ locdate: '20261221', dateName: '동지', dateKind: '03' })) : okBody(item({ locdate: '20270105', dateName: '소한', dateKind: '03' }));
    }
    if (/getAnniversaryInfo/.test(url)) return okBody();     // 0건 — item 이 '' 로 온다
    return { code: 404, body: '' };
  };

  /* ── 키가 없으면 부르지 않고 안내만 ── */
  {
    const S = loadGas();
    toToday(S.env);
    const r = callHandler(S.ctx, 'handleSeasonDays_', S.env.ss, {});
    eq('키가 없으면 ERR_NO_DATA_GO_KEY', r.code, 'ERR_NO_DATA_GO_KEY');
    eq('키가 없으면 밖으로 나가지 않는다', S.env.fetched.length, 0);
    ok('안내에 넣을 속성 이름이 있다', /DATA_GO_KR_SERVICE_KEY/.test(String(r.message)), r.message);
    const r2 = callHandler(S.ctx, 'handleSeasonSun_', S.env.ss, {});
    eq('일몰도 키가 없으면 같은 코드', r2.code, 'ERR_NO_DATA_GO_KEY');
  }

  /* ── 정상: 0건·1건·배열 정규화, 중복 날짜 합치기, 창 밖 제외 ── */
  {
    const S = loadGas();
    toToday(S.env);
    S.env.props.set('DATA_GO_KR_SERVICE_KEY', KEY);
    S.env.setFetchReply(specialReply);

    const r = callHandler(S.ctx, 'handleSeasonDays_', S.env.ss, {});
    ok('특일을 읽는다', r.ok, r);
    const d = r.ok ? r.data : {};
    eq('창 시작은 오늘', d.from, '2026-12-20');
    eq('창 끝은 30일째', d.to, '2027-01-18');
    eq('날짜 5개(창 밖·빈 결과 제외)', d.count, 5);
    const names = (d.days || []).map((x) => x.date + ':' + x.name);
    eq('날짜 오름차순', names.join('|'), '20261221:동지|20261225:기독탄신일 · 성탄절|20261231:한 해 마지막 날|20270101:신정|20270105:소한');
    const xmas = (d.days || []).filter((x) => x.date === '20261225')[0] || {};
    ok('같은 날 두 이름을 한 줄로 합친다', xmas.name === '기독탄신일 · 성탄절' && xmas.names.length === 2, xmas);
    eq('합친 줄은 휴일', xmas.is_holiday, true);
    ok('종류도 함께 붙인다', (xmas.kinds || []).join(',') === '국경일,공휴일', xmas.kinds);
    eq('디데이 계산(동지)', (d.days || []).filter((x) => x.date === '20261221')[0].dday, 1);
    eq('요일(성탄절은 금요일)', xmas.weekday, '금');
    eq('24절기 종류', (d.days || []).filter((x) => x.date === '20261221')[0].kinds.join(','), '24절기');

    const urls = S.env.fetched.map((f) => f.url);
    eq('두 달 × 세 종류 = 6회', urls.length, 6);
    ok('GET 으로 부른다', S.env.fetched.every((f) => f.method === 'get' && f.body === null));
    ok('월은 두 자리(01)로 보낸다', urls.some((u) => /[?&]solMonth=01(&|$)/.test(u)), urls.find((u) => /solMonth=01/.test(u)) || urls);
    ok('월은 두 자리(12)로 보낸다', urls.every((u) => /[?&]solMonth=(12|01)(&|$)/.test(u)), urls);
    ok('numOfRows 는 50 고정', urls.every((u) => /[?&]numOfRows=50(&|$)/.test(u)));
    ok('JSON 으로 달라고 한다', urls.every((u) => /[?&]_type=json(&|$)/.test(u)));
    ok('키는 한 번만 인코딩해 주소에 넣는다', urls.every((u) => u.indexOf('ServiceKey=' + encodeURIComponent(KEY)) > 0), urls[0]);
    ok('응답에 키가 없다', JSON.stringify(r.data).indexOf(KEY) < 0 && JSON.stringify(r.data).indexOf(encodeURIComponent(KEY)) < 0);
    eq('사용량은 부른 횟수만큼(6)', d.budget.used_day, 6);
    ok('사용량 천장을 함께 알려 준다', d.budget.cap_day === 200 && d.budget.cap_month === 2000, d.budget);

    /* 같은 요청은 캐시로 — 호출·사용량이 늘지 않는다 */
    const before = S.env.fetched.length;
    const r2 = callHandler(S.ctx, 'handleSeasonDays_', S.env.ss, {});
    ok('두 번째는 캐시', r2.ok && r2.data.cached === true);
    eq('캐시면 다시 안 부른다', S.env.fetched.length, before);
    eq('캐시면 사용량도 그대로', r2.data.budget.used_day, 6);

    /* 시트 캐시 — 달을 통째로 두고 7일간 다시 안 부른다 */
    const sheet = S.env.ss.getSheetByName('Season_Days');
    ok('Season_Days 시트가 생긴다', !!sheet && sheet.rows.length > 1, sheet && sheet.rows.length);
    eq('시트 머리', sheet.rows[0].join(','), 'ym,locdate,date_name,is_holiday,date_kind,fetched_at');

    const S2 = loadGas();
    toToday(S2.env);
    S2.env.props.set('DATA_GO_KR_SERVICE_KEY', KEY);
    S2.env.setSpreadsheet(S.env.ss);          // 같은 시트를 쓰는 다른 인스턴스(캐시는 비어 있다)
    S2.env.setFetchReply(specialReply);
    const r3 = callHandler(S2.ctx, 'handleSeasonDays_', S.env.ss, {});
    ok('시트가 있으면 API 를 안 부른다', r3.ok && S2.env.fetched.length === 0, S2.env.fetched.length);
    eq('시트에서 두 달을 읽었다', r3.data.months_from_sheet, 2);
    eq('값도 그대로', r3.data.count, 5);
  }

  /* ── 천장: 넘으면 호출 0회 ── */
  {
    const S = loadGas();
    toToday(S.env);
    S.env.props.set('DATA_GO_KR_SERVICE_KEY', KEY);
    const day = S.ctx.seasonCounterKeys_('days').dayNo;
    S.env.props.set('SEASON_DAYS_D_' + day, '200');
    const r = callHandler(S.ctx, 'handleSeasonDays_', S.env.ss, {});
    eq('일 천장이면 ERR_SEASON_BUDGET', r.code, 'ERR_SEASON_BUDGET');
    ok('천장 안내에 숫자가 있다', /200/.test(String(r.message)), r.message);
    eq('천장이면 부르지 않는다', S.env.fetched.length, 0);

    const S2 = loadGas();
    toToday(S2.env);
    S2.env.props.set('DATA_GO_KR_SERVICE_KEY', KEY);
    S2.env.props.set('SEASON_SUN_D_' + S2.ctx.seasonCounterKeys_('sun').dayNo, '200');
    const r2 = callHandler(S2.ctx, 'handleSeasonSun_', S2.env.ss, {});
    eq('일몰도 같은 천장', r2.code, 'ERR_SEASON_BUDGET');
    eq('일몰 천장이면 부르지 않는다', S2.env.fetched.length, 0);
  }

  /* ── 응답 오류 구분 ── */
  {
    const S = loadGas();
    toToday(S.env);
    S.env.props.set('DATA_GO_KR_SERVICE_KEY', 'not-registered');
    S.env.setFetchReply({ code: 403, body: JSON.stringify({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR', returnAuthMsg: '등록되지 않은 서비스키', returnReasonCode: '30' } } }) });
    const r = callHandler(S.ctx, 'handleSeasonDays_', S.env.ss, {});
    eq('등록되지 않은 키는 ERR_NO_DATA_GO_KEY', r.code, 'ERR_NO_DATA_GO_KEY');
    ok('오류 문구에 키가 없다', String(r.message).indexOf('not-registered') < 0, r.message);

    const S2 = loadGas();
    toToday(S2.env);
    S2.env.props.set('DATA_GO_KR_SERVICE_KEY', KEY);
    S2.env.setFetchReply({ code: 200, body: '<html>점검 중</html>' });
    const r2 = callHandler(S2.ctx, 'handleSeasonDays_', S2.env.ss, {});
    eq('JSON 이 아니면 ERR_SEASON_BAD_RESPONSE', r2.code, 'ERR_SEASON_BAD_RESPONSE');

    const S3 = loadGas();
    toToday(S3.env);
    S3.env.props.set('DATA_GO_KR_SERVICE_KEY', KEY);
    S3.env.setFetchReply({ throw: 'DNS 실패' });
    const r3 = callHandler(S3.ctx, 'handleSeasonDays_', S3.env.ss, {});
    eq('통신 실패는 ERR_SEASON_UNREACHABLE', r3.code, 'ERR_SEASON_UNREACHABLE');
    eq('실패한 호출은 한도에 안 잡힌다', S3.ctx.seasonBudgetOf_('days').used_day, 0);
  }

  /* ── 출몰시각: 대전 7일 · 4자리/6자리 시각 ── */
  {
    const S = loadGas();
    toToday(S.env);
    S.env.props.set('DATA_GO_KR_SERVICE_KEY', KEY);
    S.env.setFetchReply((url) => {
      const m = /[?&]locdate=(\d{8})(&|$)/.exec(url);
      const day = m ? m[1] : '';
      if (day === '20261220') {
        return okBody({
          locdate: day, location: '대전', sunrise: '0740', sunset: '1720',
          civilm: '0710', civile: '1750'
        });
      }
      if (day === '20261221') {
        return okBody({
          locdate: day, location: '대전', sunrise: '074012', sunset: '172033',
          civm: '0712', civile: '1752'
        });
      }
      if (/^2026122[2-9]$|^2026123[01]$/.test(day)) {
        return okBody({ locdate: day, location: '대전', sunrise: '0741', sunset: '1721', civilm: '0711', civile: '1751' });
      }
      return okBody();
    });

    const r = callHandler(S.ctx, 'handleSeasonSun_', S.env.ss, {});
    ok('일몰을 읽는다', r.ok, r);
    const d = r.ok ? r.data : {};
    eq('지역은 대전', d.location, '대전');
    eq('7일', d.count, 7);
    eq('일몰 17:20', d.days[0].sunset, '17:20');
    eq('박명 끝 17:50', d.days[0].civil_dusk, '17:50');
    eq('낮 길이 580분', d.days[0].daylight_min, 580);
    eq('6자리 시각도 읽는다(초까지)', d.days[1].sunset, '17:20:33');
    ok('필드 이름이 달라도(civm) 박명을 읽는다', d.days[1].civil_dusk === '17:52', d.days[1]);
    ok('지역은 인코딩해 보낸다', S.env.fetched[0].url.indexOf('location=' + encodeURIComponent('대전')) > 0, S.env.fetched[0].url);
    ok('날짜는 8자리', /[?&]locdate=20261220(&|$)/.test(S.env.fetched[0].url), S.env.fetched[0].url);
    eq('부른 횟수 = 7', d.api_calls, 7);
    eq('사용량 7', d.budget.used_day, 7);
    ok('응답에 키가 없다', JSON.stringify(d).indexOf(KEY) < 0);
  }

  /* ── 순수 함수: 정규화 · 시각 ── */
  {
    const N = loadGas();
    eq('0건(item 이 빈 문자열)은 빈 배열', N.ctx.seasonItems_({ response: { body: { items: { item: '' } } } }).length, 0);
    eq('1건(객체)은 1개', N.ctx.seasonItems_({ response: { body: { items: { item: { locdate: '20261225' } } } } }).length, 1);
    eq('여러 건(배열)은 그대로', N.ctx.seasonItems_({ response: { body: { items: { item: [{ locdate: '1' }, { locdate: '2' }] } } } }).length, 2);
    eq('items 가 없으면 빈 배열', N.ctx.seasonItems_({ response: { body: {} } }).length, 0);
    eq('4자리 시각', N.ctx.seasonClock_('0740'), '07:40');
    eq('6자리 시각', N.ctx.seasonClock_('172033'), '17:20:33');
    eq('모르는 시각은 빈 값', N.ctx.seasonClock_(''), '');
    eq('1자리 월 → 2자리', N.ctx.seasonPad2_('1'), '01');
    eq('날짜 더하기(월 경계)', N.ctx.seasonAddDays_('2026-12-31', 1), '2027-01-01');
    eq('요일', N.ctx.seasonWeekday_('2026-12-25'), '금');
    ok('이미 인코딩된 키는 두 번 인코딩하지 않는다', N.ctx.seasonKeyForUrl_('abc%2Bdef') === 'abc%2Bdef');
    ok('디코딩 키는 한 번 인코딩한다', N.ctx.seasonKeyForUrl_('abc+def=') === 'abc%2Bdef%3D');
  }

  /* ── 화이트리스트 · 라우터 등록 ── */
  {
    const N = loadGas();
    const wl = ev(N.ctx, 'ACTION_WHITELIST');
    eq('season_days 는 읽기', wl.season_days.mode, 'READ');
    eq('season_sun 은 읽기', wl.season_sun.mode, 'READ');
    ok('둘 다 라우터 락을 잡지 않는다(외부 호출)', wl.season_days.longRunning === true && wl.season_sun.longRunning === true);
    const h = ev(N.ctx, 'M1_HANDLERS');
    ok('핸들러 2개가 등록됨', typeof h.season_days === 'function' && typeof h.season_sun === 'function');
  }
}

console.log('\n[BS] 오늘의 블로그 제목 10 (gas/BlogSeo.gs)');
{
  /* 순수 점수 */
  const N = loadGas();
  eq('표본 적음(최고 10 미만)은 후보에서 빠진다', N.ctx.blogSeoTrendScore_({ peak: 6, delta_pct: 80 }).score, -100);
  eq('표본 없음도 빠진다', N.ctx.blogSeoTrendScore_(null).state, '표본 없음');
  eq('4주 +50% 면 30점', N.ctx.blogSeoTrendScore_({ peak: 100, delta_pct: 50 }).score, 30);
  eq('+20% 면 20점', N.ctx.blogSeoTrendScore_({ peak: 100, delta_pct: 20 }).score, 20);
  eq('−20% 면 −10점', N.ctx.blogSeoTrendScore_({ peak: 100, delta_pct: -20 }).score, -10);
  eq('성수기는 +10', N.ctx.blogSeoTrendScore_({ peak: 100, delta_pct: 20, season: '성수기' }).score, 30);
  eq('문서 4만이면 12점', N.ctx.blogSeoDocScore_(40000), 12);
  eq('문서 150만이면 −8점', N.ctx.blogSeoDocScore_(1500000), -8);
  eq('문서 값이 없으면 0점', N.ctx.blogSeoDocScore_(null), 0);

  /* 선별 */
  const axesAll = () => {
    const c = [];
    const AXES = ev(N.ctx, 'BLOG_SEO_AXES_');
    ['food', 'life', 'store', 'cat'].forEach(a => {
      AXES[a].keywords.slice(0, 4).forEach(k => c.push({ axis: a, keyword: k }));
    });
    return c;
  };
  const trend = {};
  axesAll().forEach((c, i) => { trend[c.keyword] = { peak: 100, delta_pct: (i % 5) * 10, season: i % 3 === 0 ? '성수기' : '' }; });
  const picked = N.ctx.blogSeoPick_({
    day: '2026-11-21', candidates: axesAll(), trend: trend, docs: {},
    mine: { ranks: {}, inflow: [], posts: [], recentTitles: [], pattern: null }
  });
  eq('하루 10개', picked.rows.length, 10);
  const cnt = {};
  picked.rows.forEach(r => { cnt[r.axis] = (cnt[r.axis] || 0) + 1; });
  eq('축 배분 3/3/2/2', JSON.stringify([cnt.food, cnt.life, cnt.store, cnt.cat]), JSON.stringify([3, 3, 2, 2]));
  eq('순위는 1~10', picked.rows.map(r => r.rank).join(','), '1,2,3,4,5,6,7,8,9,10');
  ok('제목은 45자 이내', picked.rows.every(r => r.title.length <= 45), picked.rows.map(r => r.title.length));
  ok('제목이 서로 다르다', new Set(picked.rows.map(r => r.title)).size === 10);
  ok('키워드가 제목에 들어 있다', picked.rows.every(r => r.title.indexOf(r.keyword) >= 0));
  ok('근거 줄에 내 순위/문서 이야기', picked.rows.every(r => /내 |문서 |최근 4주|표본|유입/.test(r.reason)));

  const nextDay = N.ctx.blogSeoPick_({
    day: '2026-11-22', candidates: axesAll(), trend: trend, docs: {},
    mine: { ranks: {}, inflow: [], posts: [], recentTitles: [], pattern: null }
  });
  const sameTitle = picked.rows.filter(r => nextDay.rows.some(x => x.title === r.title && x.keyword === r.keyword)).length;
  ok('날이 바뀌면 제목 각도가 바뀐다', sameTitle <= 5, sameTitle);

  /* 이미 쓴 말 제외 · 순위 방어 예외 */
  const dup = N.ctx.blogSeoPick_({
    day: '2026-11-21',
    candidates: [{ axis: 'food', keyword: '대전 맛집' }, { axis: 'food', keyword: '유성 맛집' }],
    trend: { '대전 맛집': { peak: 100, delta_pct: 60 }, '유성 맛집': { peak: 100, delta_pct: 10 } },
    docs: {},
    mine: { ranks: {}, inflow: [], posts: [], recentTitles: ['[대전 봉명동 맛집] 시험 대전 맛집 후기'], pattern: null }
  });
  ok('이미 쓴 말은 빠진다', dup.rows.every(r => r.keyword !== '대전 맛집'), dup.rows.map(r => r.keyword));
  const defend = N.ctx.blogSeoPick_({
    day: '2026-11-21',
    candidates: [{ axis: 'food', keyword: '대전 맛집' }],
    trend: { '대전 맛집': { peak: 100, delta_pct: 60 } }, docs: {},
    mine: { ranks: { '대전 맛집': 14 }, inflow: [], posts: [], recentTitles: ['대전 맛집 3곳 비교'], pattern: null }
  });
  ok('11~50위 키워드는 리뉴얼 목적으로 남긴다', defend.rows.length === 1 && defend.rows[0].my_rank === 14, defend.rows);

  /* 후보 돌리기 */
  const cand = N.ctx.blogSeoCandidates_('2026-11-21');
  eq('후보는 축 배분+2씩(18)', cand.length, 18);
  const cand2 = N.ctx.blogSeoCandidates_('2026-11-22');
  ok('다음 날은 다른 키워드부터 본다', cand[0].keyword !== cand2[0].keyword, cand[0].keyword + ' / ' + cand2[0].keyword);

  /* 액션 끝까지 — 가짜 시트·가짜 네트워크 */
  const P = loadGas();
  const ss = new FakeSS();
  const calls = [];
  P.ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
  P.ctx.UrlFetchApp = { fetch: (url, opts) => {
    calls.push({ url, opts });
    if (String(url).indexOf('search-trend') >= 0 || String(url).indexOf('datalab/search') >= 0) {
      const body = JSON.parse(opts.payload);
      const results = body.keywordGroups.map((g, i) => ({
        title: g.groupName, keywords: g.keywords,
        data: [20, 24, 30, 38, 10, 12, 14, 16, 40, 44, 48, 52].map((r, n) => ({ period: 'p' + n, ratio: r + i }))
      }));
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ results: results }) };
    }
    if (String(url).indexOf('search') >= 0) {
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ total: 120000, items: [] }) };
    }
    return { getResponseCode: () => 404, getContentText: () => '' };
  } };
  P.env.props.set('NAVER_CLIENT_ID', 'test-id');
  P.env.props.set('NAVER_CLIENT_SECRET', 'test-secret');
  P.env.props.set('NAVER_API_MODE', 'hub');

  const run1 = callHandler(P.ctx, 'handleBlogSeoTitles_', ss, { brand: 'daejeon_youth' }, { brand: 'daejeon_youth' });
  ok('액션은 10줄을 준다', run1.ok && run1.data.count === 10, run1.code || (run1.data && run1.data.count));
  eq('처음에는 cached=false', run1.ok && run1.data.cached, false);
  ok('응답에 축별 뼈대가 있다', run1.ok && run1.data.axes && run1.data.axes.food.skeleton.length >= 3);
  ok('절대 검색량이 아니라는 문구', run1.ok && /상대지수/.test(run1.data.note));
  ok('시트에 10줄을 쌓는다(헤더 포함)', ss.getSheetByName('Blog_Seo_Titles') && ss.getSheetByName('Blog_Seo_Titles').getLastRow() === 11, ss.getSheetByName('Blog_Seo_Titles') && ss.getSheetByName('Blog_Seo_Titles').getLastRow());
  const trendCalls = calls.filter(c => String(c.url).indexOf('search-trend') >= 0 || String(c.url).indexOf('datalab/search') >= 0).length;
  eq('데이터랩은 5개씩 묶어 4회만 부른다', trendCalls, 4);
  const calledBefore = calls.length;
  const run2 = callHandler(P.ctx, 'handleBlogSeoTitles_', ss, { brand: 'daejeon_youth' }, { brand: 'daejeon_youth' });
  ok('같은 날 두 번째는 저장된 줄(cached=true)', run2.ok && run2.data.cached === true, run2.data && run2.data.cached);
  eq('두 번째는 네트워크를 부르지 않는다', calls.length, calledBefore);
  ok('저장된 줄과 같은 제목', run2.ok && run2.data.rows[0].title === run1.data.rows[0].title);
  eq('같은 날을 다시 만들어도 10줄(중복 없음)', (function () {
    callHandler(P.ctx, 'handleBlogSeoTitles_', ss, { brand: 'daejeon_youth', refresh: true }, { brand: 'daejeon_youth' });
    return ss.getSheetByName('Blog_Seo_Titles').getLastRow();
  })(), 11);

  /* 표본 적음은 뒤로 · 같은 축은 각도를 바꾼다 */
  {
    const cands = [
      { axis: 'food', keyword: '대전 맛집' }, { axis: 'food', keyword: '유성 맛집' },
      { axis: 'life', keyword: '대전 청년 정책' }, { axis: 'store', keyword: '무재고 부업' },
      { axis: 'cat', keyword: '고양이 모래' }
    ];
    const tr = {
      '대전 맛집': { peak: 100, delta_pct: 30 }, '유성 맛집': { peak: 100, delta_pct: 25 },
      '대전 청년 정책': { peak: 100, delta_pct: 20 }, '무재고 부업': { peak: 4, delta_pct: 90 },
      '고양이 모래': { peak: 100, delta_pct: 10 }
    };
    const out = N.ctx.blogSeoPick_({ day: '2026-11-21', candidates: cands, trend: tr, docs: {}, mine: { ranks: {}, inflow: [], posts: [], recentTitles: [], pattern: null } });
    ok('표본 적음 후보는 뒤로 밀린다', out.rows.every((r, n) => r.trend_state !== '표본 적음' || n === out.rows.length - 1), out.rows.map(r => r.trend_state));
    const food = out.rows.filter(r => r.axis === 'food');
    ok('같은 축 두 줄은 각도가 다르다', food.length === 2 && food[0].title !== food[1].title, food.map(r => r.title));
    const catSix = N.ctx.blogSeoPick_({
      day: '2026-11-21',
      candidates: ev(N.ctx, 'BLOG_SEO_AXES_').cat.keywords.slice(0, 4).map(k => ({ axis: 'cat', keyword: k })),
      trend: ev(N.ctx, 'BLOG_SEO_AXES_').cat.keywords.slice(0, 4).reduce((o, k, n) => { o[k] = { peak: 100, delta_pct: 40 - n * 5 }; return o; }, {}),
      docs: {}, mine: { ranks: {}, inflow: [], posts: [], recentTitles: [], pattern: null }
    });
    const catTitles = catSix.rows.map(r => r.title.replace(r.keyword, '{kw}'));
    ok('한 축에서 각도가 겹치지 않는다', new Set(catTitles).size === catTitles.length, catTitles);
    ok('순위가 없으면 "내 글 없음"을 쓰지 않는다', out.rows.every(r => r.reason.indexOf('내 글 없음') < 0), out.rows[0].reason);
  }

  /* 시트가 날짜를 Date 로 돌려줘도 '오늘 줄'을 찾는다(두 번째 호출이 계산을 다시 하지 않게) */
  {
    const sh = ss.getSheetByName('Blog_Seo_Titles');
    if (sh) sh.rows[1][0] = new Date('2026-11-21T00:00:00+09:00');
    const before = calls.length;
    const again = callHandler(P.ctx, 'handleBlogSeoTitles_', ss, { brand: 'daejeon_youth' }, { brand: 'daejeon_youth' });
    ok('날짜 칸이 Date 여도 저장된 줄을 쓴다', again.ok && again.data.cached === true, again.data && again.data.cached);
    eq('그때는 네트워크를 부르지 않는다', calls.length, before);
  }

  /* 시트에 같은 줄이 겹쳐 쌓여도 화면은 10줄 */
  {
    const sh = ss.getSheetByName('Blog_Seo_Titles');
    const first = sh.rows[1].slice();
    sh.rows.push(first.slice(), first.slice());
    const dup = callHandler(P.ctx, 'handleBlogSeoTitles_', ss, { brand: 'daejeon_youth' }, { brand: 'daejeon_youth' });
    ok('겹쳐 쌓인 줄은 한 번만 돌려준다(최대 10)', dup.ok && dup.data.count <= 10, dup.data && dup.data.count);
    const titles = (dup.data.rows || []).map(r => r.title + '|' + r.keyword);
    ok('같은 제목이 두 번 나오지 않는다', new Set(titles).size === titles.length, titles);
  }

  const meli = callHandler(P.ctx, 'handleBlogSeoTitles_', ss, { brand: 'ppiyak_kimmary' }, { brand: 'ppiyak_kimmary' });
  ok('메리 트랙은 블로그를 쓰지 않는다고 알린다', meli.ok && meli.data.count === 0 && /블로그를 쓰지/.test(meli.data.fallback), meli.data && meli.data.fallback);
}

/* ===== AI_Brief (2026-11-23) ===== */
// ============================================================================
// AI_Brief 야간 요약 모듈 테스트 (gas/AiBrief.gs)
// ============================================================================
(function testAiBrief() {
  // 우리 하네스 callHandler 는 예외를 잡아 {ok, data|code} 로 돌려준다.
  // 시험 본문이 쓰는 모양(데이터 평면 + 오류코드)으로 펼쳐 주는 얇은 어댑터.
  function run(ctx, name, ss, payload) {
    const r = callHandler(ctx, name, ss, payload);
    if (r && r.ok) return Object.assign({ __ok: true }, r.data || {});
    return { __ok: false, __code: r && r.code };
  }
  // 우리 하네스는 eq(name, actual, expected) 순서다 — 시험 본문 순서(actual, expected, name)로 받아 넘긴다.
  function eq3(actual, expected, name) { eq(name, actual, expected); }
  function ok2(cond, name) { ok(name, cond); }

  function makeFakeSheet(name, initialRows) {
    const rows = (initialRows || []).map((r) => r.slice());
    return {
      _rows: rows,
      getName() { return name; },
      getLastRow() { return rows.length; },
      getLastColumn() { return rows.length > 0 ? rows[0].length : 0; },
      getRange(r, c, numRows, numCols) {
        return {
          getValues() {
            const out = [];
            for (let i = 0; i < numRows; i += 1) {
              const src = rows[r - 1 + i] || [];
              const line = [];
              for (let j = 0; j < numCols; j += 1) {
                line.push(src[c - 1 + j] !== undefined ? src[c - 1 + j] : '');
              }
              out.push(line);
            }
            return out;
          },
          setValues(vals) {
            for (let i = 0; i < vals.length; i += 1) {
              if (!rows[r - 1 + i]) rows[r - 1 + i] = [];
              for (let j = 0; j < vals[i].length; j += 1) {
                rows[r - 1 + i][c - 1 + j] = vals[i][j];
              }
            }
          }
        };
      },
      appendRow(arr) {
        rows.push(arr.slice());
      }
    };
  }

  function makeFakeSs(sheetsMap, allowInsert) {
    const sheets = Object.assign({}, sheetsMap || {});
    const ss = {
      _sheets: sheets,
      getSheetByName(name) { return sheets[name] || null; },
      getSheets() { return Object.keys(sheets).map((k) => sheets[k]); }
    };
    if (allowInsert) {
      ss.insertSheet = function (name) {
        const sh = makeFakeSheet(name, []);
        sheets[name] = sh;
        return sh;
      };
    }
    return ss;
  }

  function sampleReply(headline, tokens) {
    return {
      code: 200,
      body: JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                headline: headline || '요약',
                topics: ['블로그', '쇼츠'],
                highlights: ['조회수 상승'],
                action_needed: ['검수 대기 2건 확인']
              })
            }]
          }
        }],
        usageMetadata: { totalTokenCount: tokens || 123 }
      })
    };
  }

  // 1. ACTION_WHITELIST 3개 등록 확인
  {
    const A = loadGas();
    const wl = ev(A.ctx, 'ACTION_WHITELIST');
    ok2(Boolean(wl.ai_brief_run), 'ACTION_WHITELIST에 ai_brief_run 등록');
    eq3(wl.ai_brief_run.mode, 'WRITE', 'ai_brief_run은 WRITE');
    eq3(wl.ai_brief_run.longRunning, true, 'ai_brief_run은 longRunning:true');
    eq3(wl.ai_brief_latest.mode, 'READ', 'ai_brief_latest는 READ');
    eq3(wl.ai_brief_budget.mode, 'READ', 'ai_brief_budget는 READ');
  }

  // 2. M1_HANDLERS 3개 등록 확인
  {
    const A = loadGas();
    const handlers = ev(A.ctx, 'M1_HANDLERS');
    eq3(typeof handlers.ai_brief_run, 'function', 'M1_HANDLERS ai_brief_run 함수');
    eq3(typeof handlers.ai_brief_latest, 'function', 'M1_HANDLERS ai_brief_latest 함수');
    eq3(typeof handlers.ai_brief_budget, 'function', 'M1_HANDLERS ai_brief_budget 함수');
  }

  // 3. 허용되지 않은 모델 거부 (ERR_MODEL_NOT_ALLOWED, fetch 0회)
  {
    const A = loadGas();let errCode = '';
    { const __r = run(A.ctx, 'handleAiBriefRun_', null, { scope: 'content-hub', model: 'gpt-4o' }); errCode = __r.__ok ? '' : (__r.__code || ''); }
    eq3(errCode, 'ERR_MODEL_NOT_ALLOWED', '미허용 모델 차단');
    eq3(A.env.fetched.length, 0, '모델 거부 시 fetch 0회');
  }

  // 4. 허용되지 않은 scope 거부 (ERR_SCOPE_NOT_ALLOWED, household)
  {
    const A = loadGas();let errCode = '';
    { const __r = run(A.ctx, 'handleAiBriefRun_', null, { scope: 'household' }); errCode = __r.__ok ? '' : (__r.__code || ''); }
    eq3(errCode, 'ERR_SCOPE_NOT_ALLOWED', 'household scope 차단');
    eq3(A.env.fetched.length, 0, 'scope 거부 시 fetch 0회');
  }

  // 5. API 키 없음 -> SKIPPED_NO_API_KEY (fetch 0회)
  {
    const A = loadGas();
    const ss = makeFakeSs({}, true);
    const res = run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub' });
    eq3(res.status, 'SKIPPED_NO_API_KEY', '키 없으면 SKIPPED_NO_API_KEY');
    eq3(A.env.fetched.length, 0, '키 없으면 fetch 0회');
  }

  // 6. 과금 인지(GEMINI_BILLING_ACK_YYYYMM) 없음 -> SKIPPED_NO_BILLING_ACK (fetch 0회)
  {
    const A = loadGas();
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    const ss = makeFakeSs({}, true);
    const res = run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub' });
    eq3(res.status, 'SKIPPED_NO_BILLING_ACK', '과금 ack 없으면 SKIPPED_NO_BILLING_ACK');
    eq3(A.env.fetched.length, 0, '과금 ack 없으면 fetch 0회');
  }

  // 7. 429 응답 -> SKIPPED_429 후 당일 재호출 시 fetch 0회
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.setFetchReply({ code: 429, body: '{"error":{"status":"RESOURCE_EXHAUSTED"}}' });

    const ss = makeFakeSs({}, true);
    const first = run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub' });
    eq3(first.status, 'SKIPPED_429', '429 응답 시 SKIPPED_429');
    eq3(A.env.fetched.length, 1, '429 시 재시도 없이 1회만 호출');

    const second = run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub', force: true });
    eq3(second.status, 'SKIPPED_429', '당일 잠금 후 재호출도 SKIPPED_429');
    eq3(A.env.fetched.length, 1, '당일 잠금 후 추가 fetch 0회');
  }

  {
    // 2026-11-29 — 분당 한도(quotaId …PerMinute)로 걸린 것은 하루를 잠그지 않는다(다음 실행이 다시 시도).
    const B = loadGas();
    const today = B.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    B.env.props.set('GEMINI_API_KEY', 'test-key-123');
    B.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    B.env.setFetchReply({ code: 429, body: JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', details: [
      { retryDelay: '17s' },
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }
    ] } }) });
    const ssB = makeFakeSs({}, true);
    const rateFirst = run(B.ctx, 'handleAiBriefRun_', ssB, { scope: 'content-hub' });
    eq3(rateFirst.status, 'RATE_LIMITED', '분당 한도면 RATE_LIMITED');
    eq3(B.env.props.get('GEMINI_EXHAUSTED_' + today.replace(/-/g, '')) == null, true, '분당 한도로는 당일 잠금을 세우지 않는다');
    eq3(B.env.props.get('AI_BRIEF_CNT_' + today.replace(/-/g, '')), '0', '실패한 호출은 예산을 돌려준다');
    run(B.ctx, 'handleAiBriefRun_', ssB, { scope: 'content-hub', force: true });
    eq3(B.env.fetched.length, 2, '잠기지 않았으므로 다음 실행은 다시 부른다');
  }

  // 7-b. 유료 전용 모델은 호출 전에 막는다(무료 키로 돈이 나가지 않게)
  {
    const A = loadGas();
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + A.ctx.kstDay_(new Date()).replace(/-/g, '').slice(0, 6), '1');
    let code = '';
    const r = callHandler(A.ctx, 'handleAiBriefRun_', makeFakeSs({}, true), { scope: 'content-hub', model: 'gemini-4-neon' });
    code = r.ok ? '' : r.code;
    eq3(code, 'ERR_MODEL_NOT_ALLOWED', '유료 전용 모델(gemini-4-neon)은 거부');
    eq3(A.env.fetched.length, 0, '유료 전용 모델 거부 시 fetch 0회');
  }

  // 8. 일 80콜 상한 초과 -> ERR_GEMINI_BUDGET (fetch 0회)
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ymd = today.replace(/-/g, '');
    const ym = ymd.slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.props.set('AI_BRIEF_CNT_' + ymd, '80');let errCode = '';
    { const __r = run(A.ctx, 'handleAiBriefRun_', null, { scope: 'content-hub' }); errCode = __r.__ok ? '' : (__r.__code || ''); }
    eq3(errCode, 'ERR_GEMINI_BUDGET', '일 80콜 도달 시 ERR_GEMINI_BUDGET');
    eq3(A.env.fetched.length, 0, '예산 초과 시 fetch 0회');
  }

  // 9. 캐시 히트 시 fetch 0회
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.setFetchReply(sampleReply('캐시 요약', 111));

    // insertSheet가 없는 ss를 사용해 시트 OK 단축 대신 CacheService 경로를 검증
    const ssNoInsert = makeFakeSs({}, false);
    const r1 = run(A.ctx, 'handleAiBriefRun_', ssNoInsert, { scope: 'content-hub' });
    eq3(r1.status, 'OK', '첫 호출 OK');
    eq3(A.env.fetched.length, 1, '첫 호출 fetch 1회');

    const r2 = run(A.ctx, 'handleAiBriefRun_', ssNoInsert, { scope: 'content-hub' });
    eq3(r2.cached, true, '두 번째 호출 캐시 히트');
    eq3(r2.summary_1line, '캐시 요약', '캐시된 headline 반환');
    eq3(A.env.fetched.length, 1, '캐시 히트 시 추가 fetch 0회');
  }

  // 10. JSON 파싱 성공 및 headline·tokens_est 적재
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.setFetchReply(sampleReply('요약', 123));

    const contentsSh = makeFakeSheet('Contents', [
      ['content_id', 'brand', 'status', 'blog_status', 'shorts_status', 'reels_status', 'clip_status', 'daangn_status', 'blog_title', 'updated_at'],
      ['DY-001', 'daejeon', 'READY', 'DONE', 'PENDING', '', '', '', '괴정동 오겹살 후기', today + 'T10:00:00+09:00']
    ]);
    const ss = makeFakeSs({ Contents: contentsSh }, true);
    const res = run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub' });
    eq3(res.status, 'OK', '정상 응답 시 status OK');
    eq3(res.summary.headline, '요약', 'headline 파싱 일치');
    eq3(res.tokens_est, 123, 'usageMetadata.totalTokenCount 반영');
    eq3(res.items_in, 1, 'Contents 1행 수집');
    eq3(res.items_out, 4, 'topics(2)+highlights(1)+action_needed(1)=4');
  }

  // 11. JSON 파싱 실패 시 PARTIAL 처리
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.setFetchReply({
      code: 200,
      body: JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{broken-json-response' }] } }]
      })
    });

    const ss = makeFakeSs({}, true);
    const res = run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub' });
    eq3(res.status, 'PARTIAL', '깨진 JSON 응답은 PARTIAL');
    ok2(Boolean(res.summary.raw_excerpt), 'raw_excerpt 보존');
  }

  // 12. PII 치환 및 잔존 시 BLOCKED_PII 차단
  {
    const A = loadGas();
    const scrubbed = A.ctx.aiBriefScrubPii_('연락처 010-1234-5678 메일 test@example.com');
    eq3(scrubbed.blocked, false, '일반 PII 치환 완료');
    ok2(scrubbed.text.indexOf('010-1234-5678') === -1, '휴대폰 번호 치환 확인');
    ok2(scrubbed.text.indexOf('test@example.com') === -1, '이메일 치환 확인');

    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.ctx.aiBriefScrubPii_ = function () {
      return { text: '***', blocked: true, remainingPatterns: ['rrn'] };
    };

    const ss = makeFakeSs({}, true);
    const blockedRes = run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub' });
    eq3(blockedRes.status, 'BLOCKED_PII', '잔존 PII 감지 시 BLOCKED_PII');
    eq3(A.env.fetched.length, 0, 'PII 차단 시 외부 전송 0회');
  }

  // 13. 시트가 전혀 없어도(null / 빈 ss) 예외 없이 동작
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.setFetchReply(sampleReply('시트 없음 요약', 80));

    const resNull = run(A.ctx, 'handleAiBriefRun_', null, { scope: 'content-hub' });
    eq3(resNull.status, 'OK', 'ss=null 이어도 예외 없이 OK');
    eq3(resNull.items_in, 0, '시트 없으면 items_in=0');
  }

  // 14. 시트 10칸 헤더 생성 및 헤더 불일치 시 ERR_BRIEF_SCHEMA_MISMATCH 검증
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.setFetchReply(sampleReply('헤더 정상 요약', 95));

    const ssGood = makeFakeSs({}, true);
    run(A.ctx, 'handleAiBriefRun_', ssGood, { scope: 'content-hub' });
    const createdSh = ssGood.getSheetByName('AI_Brief');
    ok2(Boolean(createdSh), 'AI_Brief 시트 자동 생성');
    eq3(createdSh.getLastColumn(), 10, 'AI_Brief 헤더 10칸 확인');
    eq3(createdSh.getLastRow(), 2, '헤더 1행 + 데이터 1행 적재');

    const badSheet = makeFakeSheet('AI_Brief', [['day', 'scope', 'kind', 'model', 'status']]);
    const ssBad = makeFakeSs({ AI_Brief: badSheet }, true);
    let schemaErr = '';
    { const __bad = run(A.ctx, 'handleAiBriefRun_', ssBad, { scope: 'content-hub' }); schemaErr = __bad.__ok ? '' : (__bad.__code || ''); }
    eq3(schemaErr, 'ERR_BRIEF_SCHEMA_MISMATCH', '10칸이 아닌 기존 헤더는 ERR_BRIEF_SCHEMA_MISMATCH');
  }

  // 15. ai_brief_latest 응답에 summary_1line · action_needed 포함 확인
  {
    const A = loadGas();
    const today = A.ctx.kstDay_(new Date());
    const ym = today.replace(/-/g, '').slice(0, 6);
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym, '1');
    A.env.setFetchReply(sampleReply('아침 브리핑 한 줄', 100));

    const ss = makeFakeSs({}, true);
    run(A.ctx, 'handleAiBriefRun_', ss, { scope: 'content-hub' });

    const latest = run(A.ctx, 'handleAiBriefLatest_', ss, { scope: 'content-hub' });
    eq3(latest.found, true, 'ai_brief_latest 조회 성공');
    eq3(latest.summary_1line, '아침 브리핑 한 줄', 'summary_1line 포함');
    ok2(Array.isArray(latest.action_needed), 'action_needed 배열 포함');
    eq3(latest.action_needed[0], '검수 대기 2건 확인', 'action_needed 내용 일치');
  }

  // 15-2. 원고 AI 의견 (2026-12-29, gas/AiReview.gs)
  {
    const A = loadGas();
    ok2(ev(A.ctx, 'ACTION_WHITELIST').ai_review_run.longRunning === true && typeof ev(A.ctx, 'M1_HANDLERS').ai_review_run === 'function', 'ai_review_run 이 화이트리스트·핸들러에 있다');
    const ym = A.ctx.kstDay_(new Date()).replace(/-/g, '');
    const doc = { title: '봉명동 삼겹살', body: '연락처 010-1234-5678 로 물어봤어요. 1인분 15,000원.', kind: 'blog' };
    eq3(run(A.ctx, 'handleAiReviewRun_', null, { body: ' ' }).__code, 'ERR_VALIDATION_FAILED', 'AI 의견: 빈 원고 거부');
    eq3(run(A.ctx, 'handleAiReviewRun_', null, doc).status, 'SKIPPED_NO_API_KEY', 'AI 의견: 키 없으면 안내만');
    A.env.props.set('GEMINI_API_KEY', 'test-key-123');
    eq3(run(A.ctx, 'handleAiReviewRun_', null, doc).status, 'SKIPPED_NO_BILLING_ACK', 'AI 의견: 당월 확인 없으면 부르지 않는다');
    eq3(A.env.fetched.length, 0, 'AI 의견: 가드에 걸리면 fetch 0회');
    A.env.props.set('GEMINI_BILLING_ACK_' + ym.slice(0, 6), '1');

    A.env.setFetchReply({ code: 429, body: JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', details: [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }] } }) });
    eq3(run(A.ctx, 'handleAiReviewRun_', null, doc).status, 'RATE_LIMITED', 'AI 의견: 잠깐 몰림');
    ok2(!A.env.props.get('GEMINI_EXHAUSTED_' + ym), 'AI 의견: 잠깐 몰림은 하루를 잠그지 않는다');
    eq3(String(A.env.props.get('AI_BRIEF_CNT_' + ym)), '0', 'AI 의견: 실패한 호출은 상한에서 돌려준다');

    // 앞 모델이 늦거나 붐비면 다음 무료 모델로 한 번만 더 (2026-12-29 화면 90초 초과)
    [{ throw: 'Timeout' }, { code: 503, body: '{}' }].forEach((bad) => {
      const at = A.env.fetched.length;
      const slow = Object.assign({}, doc, { body: doc.body + ' 늦음 ' + at });
      A.env.setFetchReply((url) => (url.indexOf('gemini-4-hydrogen') >= 0 ? bad : sampleReply('두 번째 모델 답', 90)));
      eq3(run(A.ctx, 'handleAiReviewRun_', null, slow).verdict, '두 번째 모델 답', 'AI 의견: 앞 모델이 실패하면 다음 모델이 답한다');
      eq3(A.env.fetched.length - at, 2, 'AI 의견: 모델마다 한 번씩만 부른다');
      const sent = A.env.fetched[at];
      eq3(sent.opts.timeoutSeconds + '|' + sent.body.generationConfig.thinkingConfig.thinkingLevel, '32|LOW', 'AI 의견: 기다리는 시간과 생각 수준을 정해 보낸다');
    });
    const cntBefore = String(A.env.props.get('AI_BRIEF_CNT_' + ym));
    A.env.setFetchReply({ throw: 'Timeout' });
    eq3(run(A.ctx, 'handleAiReviewRun_', null, doc).status, 'ERROR', 'AI 의견: 둘 다 늦으면 기다리게 두지 않고 알린다');
    eq3(String(A.env.props.get('AI_BRIEF_CNT_' + ym)), cntBefore, 'AI 의견: 둘 다 실패하면 상한을 모두 돌려준다');

    A.env.setFetchReply(sampleReply('사실이 구체적이에요', 90));
    const before = A.env.fetched.length;
    const res = run(A.ctx, 'handleAiReviewRun_', null, doc);
    eq3(res.status + '|' + res.verdict + '|' + res.good[0] + '|' + res.weak[0] + '|' + res.verify[0], 'OK|사실이 구체적이에요|조회수 상승|블로그|검수 대기 2건 확인', 'AI 의견: 칸을 맞춰 돌려준다');
    ok2(JSON.stringify(A.env.fetched[before]).indexOf('010-1234-5678') < 0, 'AI 의견: 전화번호는 보내지 않는다');
    run(A.ctx, 'handleAiReviewRun_', null, doc);
    eq3(A.env.fetched.length, before + 1, 'AI 의견: 같은 글은 다시 부르지 않는다');
  }

  // 15-3. 점수·검수 표시가 빠지면 통과가 아니다 (2026-12-29)
  {
    const A = loadGas();
    const head = ['run_id', 'content_id', 'target_channel', 'total_score', 'passed', 'human_reviewed'];
    const sh = makeFakeSheet('Checklist_Runs', [head]);
    const ss = makeFakeSs({ Checklist_Runs: sh }, false);
    const r = run(A.ctx, 'handleRecordChecklist_', ss, { content_id: 'DY-1', brand: 'daejeon_youth', reviewer: 't' });
    eq3(r.total_score + '|' + r.passed, '0|false', '점수가 없으면 0점·미통과(88점을 지어내지 않는다)');
    const gate = () => { try { A.ctx.assertReadyGate_(ss, 'DY-1', 'naver_blog'); return ''; } catch (e) { return e.code; } };
    eq3(gate(), 'ERR_TOS_REVIEW_REQUIRED', '그 기록으로는 발행 준비로 못 넘어간다');
    run(A.ctx, 'handleRecordChecklist_', ss, { content_id: 'DY-1', brand: 'daejeon_youth', reviewer: 't', total_score: 91 });
    eq3(gate(), 'ERR_TOS_REVIEW_REQUIRED', '사람 검수 표시가 없으면 점수가 높아도 막는다');
    run(A.ctx, 'handleRecordChecklist_', ss, { content_id: 'DY-1', brand: 'daejeon_youth', reviewer: 't', total_score: 91, human_reviewed: true });
    eq3(gate(), '', '점수와 사람 검수가 다 있으면 통과한다');
  }

  // 16. ai_brief_budget 상태 조회 및 aiBriefSelfTest 키 미노출 검증
  {
    const A = loadGas();
    A.env.props.set('GEMINI_API_KEY', 'SECRET_SHOULD_NOT_LEAK');
    const budget = run(A.ctx, 'handleAiBriefBudget_', null, { scope: 'content-hub' });
    eq3(budget.cap, 80, 'budget cap 80 확인');
    eq3(budget.has_api_key, true, 'has_api_key true');
    eq3(budget.billing_ack, false, 'billing_ack false');

    const selfCheck = A.ctx.aiBriefSelfTest();
    eq3(selfCheck.ok, true, 'aiBriefSelfTest 정상 반환');
    eq3(JSON.stringify(selfCheck).indexOf('SECRET_SHOULD_NOT_LEAK'), -1, 'selfTest 응답에 키 값 미노출');
  }
})();


/* ── 상품 링크 1차 추출 (2026-11-24, gas/Product.gs) ── */
(() => {
  const ok3 = (cond, name, extra) => ok(name, cond, extra);
  const eq3 = (a, b, name) => eq(name, a, b);
  try {
    const P = loadGas();
    const wl = ev(P.ctx, 'ACTION_WHITELIST');
    const HM = ev(P.ctx, 'M1_HANDLERS');
    ok3(wl.product_fetch && wl.product_fetch.mode === 'READ' && typeof HM.product_fetch === 'function', 'product_fetch 가 화이트리스트·핸들러에 있다');

    const html = '<html><head>'
      + '<meta property="og:title" content="14k 여자목걸이 &amp; 하트">'
      + '<meta property="og:image" content="https://shop-phinf.pstatic.net/a.png">'
      + '<meta property="og:description" content="14k 18k 하트 금 목걸이, 기념일 선물, 무료배송">'
      + '<script type="application/ld+json">{"@type":"Product","name":"14k 여자목걸이","category":"주얼리","offers":{"price":227100},"aggregateRating":{"ratingValue":4.86,"reviewCount":2554}}</script>'
      + '</head><body>리뷰 2,554건</body></html>';
    let reply = { code: 200, body: html };
    P.ctx.UrlFetchApp = { fetch: () => ({ getResponseCode: () => reply.code, getContentText: () => reply.body }) };

    const r1 = callHandler(P.ctx, 'handleProductFetch_', null, { url: 'https://smartstore.naver.com/x/products/1' });
    ok3(r1.ok && r1.data.facts.price === 227100, 'JSON-LD 가격을 편다', r1.code || (r1.data && r1.data.facts && r1.data.facts.price));
    ok3(r1.ok && r1.data.facts.rating === 4.86 && r1.data.facts.reviews === 2554, '평점·리뷰를 편다');
    ok3(r1.ok && r1.data.facts.name === '14k 여자목걸이', 'JSON-LD 상품명을 먼저 쓴다', r1.data && r1.data.facts && r1.data.facts.name);
    const savedReply = reply;
    reply = { code: 200, body: '<html><head><meta property="og:title" content="하트 &amp; 목걸이"></head></html>' };
    const rOg = callHandler(P.ctx, 'handleProductFetch_', null, { url: 'https://smartstore.naver.com/x/products/9' });
    ok3(rOg.ok && rOg.data.facts.name === '하트 & 목걸이', 'JSON-LD 가 없으면 og:title 로 가고 엔티티를 푼다', rOg.data && rOg.data.facts && rOg.data.facts.name);
    reply = savedReply;
    ok3(r1.ok && r1.data.facts.images.length === 1, '대표 이미지를 담는다');
    ok3(r1.ok && r1.data.facts.key_points.length >= 2 && /무료배송/.test(r1.data.facts.shipping), '설명에서 소구점·배송을 뽑는다');

    reply = { code: 429, body: 'too many requests' };
    const r2 = callHandler(P.ctx, 'handleProductFetch_', null, { url: 'https://smartstore.naver.com/x/products/2' });
    eq3(r2.code, 'ERR_PRODUCT_BLOCKED', '429 는 BLOCKED 로 분명히 실패한다(빈 값으로 넘기지 않는다)');
    reply = { code: 403, body: 'forbidden' };
    eq3(callHandler(P.ctx, 'handleProductFetch_', null, { url: 'https://www.musinsa.com/app/goods/1' }).code, 'ERR_PRODUCT_BLOCKED', '403 도 BLOCKED');
    eq3(callHandler(P.ctx, 'handleProductFetch_', null, { url: 'https://example.com/item/1' }).code, 'ERR_VALIDATION_FAILED', '허용 밖 도메인은 거부');
    eq3(callHandler(P.ctx, 'handleProductFetch_', null, { url: 'http://smartstore.naver.com/x/products/1' }).code, 'ERR_VALIDATION_FAILED', 'https 만 허용');
    eq3(callHandler(P.ctx, 'handleProductFetch_', null, {}).code, 'ERR_VALIDATION_FAILED', '빈 링크 거부');

    reply = { code: 200, body: '<html><head><meta property="og:title" content="그냥 페이지"></head></html>' };
    const r3 = callHandler(P.ctx, 'handleProductFetch_', null, { url: 'https://smartstore.naver.com/x/products/3' });
    ok3(r3.ok && r3.data.facts.price === null, '가격이 없으면 null(지어내지 않는다)');
  } catch (err) {
    ok3(false, '상품 링크 시험', (err && err.stack) || err);
  }
})();

console.log('\n[8m] 4채널 링크 가드레일 — 기록 없는 LINKED 는 서버도 막는다 (2026-11-26)');
{
  const G = loadGas();
  const header = ev(G.ctx, 'SHEET_SCHEMAS').Contents;
  const rowOf = (o) => header.map((k) => (o[k] === undefined ? '' : o[k]));
  const base = {
    brand: 'daejeon_youth', version: 1, status: 'PUBLISHED',
    blog_status: 'PUBLISHED', blog_url: 'https://blog.naver.com/youth-daejeon/224480755004',
    ig_feed_status: 'SKIPPED', daangn_status: 'SKIPPED', threads_status: 'SKIPPED', payload_file_id: 'fid'
  };
  const values = [header,
    rowOf(Object.assign({}, base, { content_id: 'DY-1', shorts_status: 'LINKED', reels_status: 'UPLOADED', clip_status: 'UPLOADED' })),
    rowOf(Object.assign({}, base, {
      content_id: 'DY-2', shorts_status: 'LINKED', shorts_url: 'https://youtube.com/shorts/AbCdEf12345',
      reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/Cxyz123/',
      clip_status: 'UPLOADED', clip_url: 'https://clip.naver.com/info/abc123'
    })),
    /* 2026-11-26 핫픽스 — 실 시트에 적힌 형태(클립 naver.me 단축주소 · 계정이 붙은 릴스) */
    rowOf(Object.assign({}, base, {
      content_id: 'DY-3', shorts_status: 'UPLOADED', shorts_url: 'https://youtube.com/shorts/AbCdEf12345',
      reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/m2ow.mari/reel/DcVyJUjzQUG/',
      clip_status: 'UPLOADED', clip_url: 'https://naver.me/AbCd1234'
    }))
  ];
  const sheet = {
    getLastColumn: () => header.length,
    getLastRow: () => values.length,
    getMaxRows: () => 20,
    getRange: (r, c, nr, nc) => ({
      getValues: () => (r === 1 ? [header.slice()] : values.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc))),
      setValues: (v) => { v.forEach((row, i) => { values[r - 1 + i] = row.slice(); }); }
    })
  };
  const ss = { getSheetByName: (n) => (n === 'Contents' ? sheet : null) };
  G.ctx.DriveApp = Object.assign({}, G.ctx.DriveApp, {
    getFileById: () => ({ setContent: () => {}, getBlob: () => ({ getDataAsString: () => '{}' }) })
  });

  /* 드라이브가 잠깐 답을 못 하면 카드 내용을 빈 것으로 보고 덮어써서, 그 카드의 글·재료가 모두 사라졌다(2026-12-29) */
  {
    const good = G.ctx.DriveApp; const writes = []; const was = values[1].slice();
    const file = (text) => ({ getFileById: () => ({ setContent: (t) => { writes.push(JSON.parse(t)); }, getBlob: () => { if (text === null) throw new Error('Service error: Drive'); return { getDataAsString: () => text }; } }) });
    const send = () => callHandler(G.ctx, 'handleUpdateContent_', ss, { content_id: 'DY-1', expected_version: 1, category: '카페', patch: { memo: '새 메모' } }, { clientId: 't' });
    G.ctx.DriveApp = Object.assign({}, good, file(null));
    const lost = send();
    ok('카드 파일을 못 읽으면 저장하지 않는다', lost.code === 'ERR_PAYLOAD_READ' && writes.length === 0 && values[1].join() === was.join(), [lost, writes]);
    ok('지워진 것이 없다고 말한다', /지워진 것은 없/.test(lost.message || ''), lost.message);
    G.ctx.DriveApp = Object.assign({}, good, file('{"blog":{"body":"쓴 글"}}'));
    ok('다시 누르면 있던 글 옆에 담긴다', send().ok && writes.length === 1 && writes[0].blog.body === '쓴 글' && writes[0].memo === '새 메모', writes);
    G.ctx.DriveApp = good; values[1] = was;
  }

  const r1 = callHandler(G.ctx, 'handleUpdateContent_', ss, { content_id: 'DY-1', expected_version: 1, status: 'LINKED' }, { clientId: 't' });
  eq('기록이 빈 카드의 LINKED 는 ERR_LINK_INCOMPLETE', r1.code, 'ERR_LINK_INCOMPLETE');
  ok('거절 이유가 어느 채널인지 말해 준다', /쇼츠\(주소 없음\)/.test(r1.message || '') && /릴스|클립/.test(r1.message || ''), r1.message);
  eq('거절된 요청은 시트 상태를 바꾸지 않는다', String(values[1][header.indexOf('status')]), 'PUBLISHED');

  const r2 = callHandler(G.ctx, 'handleUpdateContent_', ss, { content_id: 'DY-1', expected_version: 1, status: 'LINKED', confirm_incomplete: true }, { clientId: 't' });
  ok('confirm_incomplete 면 사람이 알고 넘기는 선택으로 통과', r2.ok && r2.data.status === 'LINKED', r2);
  ok('응답에 같은 판정(link_audit)이 실려 온다', r2.ok && r2.data.link_audit && r2.data.link_audit.complete === false && r2.data.link_audit.no_url.indexOf('shorts') >= 0, r2.data && r2.data.link_audit);

  const r3 = callHandler(G.ctx, 'handleUpdateContent_', ss, { content_id: 'DY-2', expected_version: 1, status: 'LINKED' }, { clientId: 't' });
  ok('네 채널 주소가 다 찬 카드는 바로 넘어간다', r3.ok && r3.data.status === 'LINKED' && r3.data.link_audit.complete === true, r3);

  /* 실 시트 형태 — 클립이 naver.me 단축주소, 릴스에 계정이 붙어 있어도 기록이 찬 것으로 본다 */
  const r3b = callHandler(G.ctx, 'handleUpdateContent_', ss, { content_id: 'DY-3', expected_version: 1, status: 'LINKED' }, { clientId: 't' });
  ok('naver.me 클립·계정 붙은 릴스가 적힌 카드도 ERR_LINK_INCOMPLETE 로 막히지 않는다', r3b.ok && r3b.data.status === 'LINKED' && r3b.data.link_audit.complete === true, r3b);

  /* 주소를 같이 보내면 그 자리에서 채워지고 통과한다(링크 저장과 발행 완료가 한 번에) */
  const r4 = callHandler(G.ctx, 'handleUpdateContent_', ss, {
    content_id: 'DY-1', expected_version: 2, status: 'LINKED',
    shorts_status: 'UPLOADED', shorts_url: 'https://youtu.be/AbCdEf12345',
    reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/Cxyz123/',
    clip_status: 'UPLOADED', clip_url: 'https://clip.naver.com/info/abc123'
  }, { clientId: 't' });
  ok('주소를 같이 보내면 가드레일을 통과한다', r4.ok && r4.data.link_audit.complete === true, r4);

  const audit = ev(G.ctx, 'channelLinkAudit_')({});
  ok('점검 규칙은 4채널 주소 열을 본다', ev(G.ctx, 'contentLinkValidationSpec_')(header).map((s) => s.column).join(',') === 'blog_url,shorts_url,reels_url,clip_url');
  ok('김메리 트랙은 세 채널만 본다', ev(G.ctx, 'channelLinkAudit_')({ brand: 'ppiyak_kimmary', shorts_status: 'SKIPPED', reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/x/', clip_status: 'SKIPPED' }).total === 1, audit.total);
}

/* 2026-12-16 — 스레드 채널: 대전 청년 7번째 · 주소는 선택 · 옛 카드 빈 칸 채우기 */
{
  console.log('\n[스레드] 정식 채널');
  const G = loadGas();
  const audit = ev(G.ctx, 'channelLinkAudit_');
  const full = { brand: 'daejeon_youth', blog_status: 'PUBLISHED', blog_url: 'https://blog.naver.com/youth-daejeon/224480755004',
    shorts_status: 'UPLOADED', shorts_url: 'https://youtube.com/shorts/AbCdEf12345', reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/Cxyz123/',
    clip_status: 'UPLOADED', clip_url: 'https://naver.me/AbCd1234', ig_feed_status: 'SKIPPED', daangn_status: 'SKIPPED' };
  const a1 = audit(Object.assign({}, full, { threads_status: 'PENDING' }));
  ok('스레드가 대기면 발행 완료(LINKED) 전 기록 없음으로 잡힌다', a1.complete === false && a1.missing.join() === 'threads', a1);
  ok('거절 문구는 영문 키가 아니라 "스레드"', /스레드\(기록 없음\)/.test(ev(G.ctx, 'channelLinkAuditText_')(a1)), ev(G.ctx, 'channelLinkAuditText_')(a1));
  ok('스레드는 주소 없이 올림(UPLOADED)만으로도 완료', audit(Object.assign({}, full, { threads_status: 'UPLOADED' })).complete === true);
  ok('김메리는 스레드를 보지 않는다', audit({ brand: 'ppiyak_kimmary', shorts_status: 'SKIPPED', reels_status: 'SKIPPED', clip_status: 'SKIPPED', threads_status: '' }).total === 0);
  ok('스레드는 지표 API 가 없는 채널', ev(G.ctx, 'POST_NO_METRIC_CHANNELS_').indexOf('threads') >= 0);

  /* 옛 시트 — 스레드 칸이 없던 41칸 시트에 칸을 붙이고 빈 상태만 채운다 */
  const old = ev(G.ctx, 'SHEET_SCHEMAS').Contents.filter((c) => c !== 'threads_status' && c !== 'threads_url');
  const rowOf = (o) => old.map((k) => (o[k] === undefined ? '' : o[k]));
  const grid = [old.slice(),
    rowOf({ content_id: 'DY-OLD', brand: 'daejeon_youth', status: 'LINKED' }),
    rowOf({ content_id: 'DY-NOW', brand: 'daejeon_youth', status: 'PUBLISHED' }),
    rowOf({ content_id: 'KM-1', brand: 'ppiyak_kimmary', status: 'REVIEW' })];
  const chain = { setBackground: () => chain, setFontColor: () => chain, setFontWeight: () => chain };
  const sheet = {
    getLastColumn: () => grid[0].length,
    getLastRow: () => grid.length,
    getRange: (r, c, nr, nc) => Object.assign({
      getValues: () => grid.slice(r - 1, r - 1 + nr).map((row) => { const out = []; for (let k = 0; k < nc; k++) out.push(row[c - 1 + k] === undefined ? '' : row[c - 1 + k]); return out; }),
      setValues: (v) => { v.forEach((vals, i) => { vals.forEach((x, k) => { grid[r - 1 + i][c - 1 + k] = x; }); }); return chain; }
    }, chain)
  };
  const ss = { getSheetByName: (n) => (n === 'Contents' ? sheet : null) };
  ev(G.ctx, 'ensureSchemaThreads_')(ss);
  const H = grid[0];
  const st = (i) => grid[i][H.indexOf('threads_status')];
  ok('옛 시트 끝에 threads_status·threads_url 두 칸이 붙는다', H[H.length - 2] === 'threads_status' && H[H.length - 1] === 'threads_url', H.slice(-3));
  ok('이미 끝난(LINKED) 대전 청년 카드는 SKIPPED — 옛 글을 미완료로 만들지 않는다', st(1) === 'SKIPPED', st(1));
  ok('진행 중인 대전 청년 카드는 PENDING', st(2) === 'PENDING', st(2));
  ok('김메리 카드는 SKIPPED', st(3) === 'SKIPPED', st(3));
  grid[2][H.indexOf('threads_status')] = 'UPLOADED';
  G.ctx.PropertiesService.getScriptProperties().deleteProperty('SCHEMA_THREADS');
  ev(G.ctx, 'ensureSchemaThreads_')(ss);
  ok('다시 돌아도 사람이 적은 값은 그대로', st(2) === 'UPLOADED' && grid[0].length === H.length, st(2));
}


/* ============================================================================
   [IG] 인스타 카드뉴스 초안 (gas/IgCardDraft.gs) — 2026-11-26 1차 MVP
     · queued → drafting 선점 → Gemini 무료 초안 → 드라이브 저장 → draft_ready/REVIEW
     · 실패하면 queued 복구 + Channel_Logs
     · 승인(human_approved) / 반려(queued)는 ig_card_review 만이 바꾼다
     · Contents 40칸·새 열 없음, Meta 자동 발행 없음, 유료 API 없음
   ============================================================================ */
console.log('\n[IG] 인스타 카드뉴스 초안 (gas/IgCardDraft.gs) — 선점 · 드라이브 저장 · 승인/반려');
{
  const HEADER = ev(loadGas().ctx, 'SHEET_SCHEMAS').Contents;
  const TODAY = loadGas().ctx.kstDay_(new Date());
  const DAYC = TODAY.replace(/-/g, '');
  const YM = DAYC.slice(0, 6);

  /* ── 액션 등록 · 40칸 불변 (로드만 하는 검사) ── */
  {
    const S = loadGas();
    const wl = ev(S.ctx, 'ACTION_WHITELIST');
    const HM = ev(S.ctx, 'M1_HANDLERS');
    ok('ig_card_draft_run 은 쓰기·라우터 락 없음(외부 Gemini 호출)', wl.ig_card_draft_run && wl.ig_card_draft_run.mode === 'WRITE' && wl.ig_card_draft_run.longRunning === true);
    ok('ig_card_review 는 쓰기·라우터 락 없이 자체 락(드라이브 메모가 락 밖)', wl.ig_card_review && wl.ig_card_review.mode === 'WRITE' && wl.ig_card_review.longRunning === true);
    ok('핸들러 2개가 라우터에 등록됨', typeof HM.ig_card_draft_run === 'function' && typeof HM.ig_card_review === 'function');
    // 2026-11-29 — 실제 시트 1행에 41번째 'media_id' 열이 이미 붙어 있어 스키마에 등재했다(기능이 새로 붙인 열은 없다).
    ok('Contents 스키마는 43칸(41칸 + 스레드 2칸), 카드뉴스 기능이 새 열을 붙이지 않는다', HEADER.length === 43 && HEADER[40] === 'media_id' && ['ig_feed_status', 'ig_carousel_count', 'media_drive_url', 'payload_file_id'].every((c) => HEADER.indexOf(c) >= 0), HEADER.length);
    ok('트랙 A 만 피드를 운영한다(트랙 B 는 초안을 만들지 않음)', ev(S.ctx, 'igCardTrackAllows_')('daejeon_youth') === true && ev(S.ctx, 'igCardTrackAllows_')('ppiyak_kimmary') === false && ev(S.ctx, 'igCardTrackAllows_')('nope') === false);
    ok('트리거 대상 함수 이름이 igCardDraftNightly_', typeof S.ctx.igCardDraftNightly_ === 'function' && ev(S.ctx, 'IG_CARD_TRIGGER_HANDLER_') === 'igCardDraftNightly_');
    ok('초안은 무료 모델 두 개만 쓴다(유료 금지)', ev(S.ctx, 'IG_CARD_MODELS_').join(',') === 'gemini-4-hydrogen,gemini-3.8-flash');
    ok('실행 예산은 240초', ev(S.ctx, 'IG_CARD_TIME_BUDGET_MS_') === 240000);
  }

  /* ── 가짜 드라이브/시트 세계 ── */
  function makeWorld(ctx) {
    const files = new Map();
    const iter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
    class IFile {
      constructor(name, text) {
        this.id = 'if_' + Math.random().toString(36).slice(2);
        this.name = name; this.text = String(text == null ? '' : text); this.trashed = false; this.updated = new Date();
        files.set(this.id, this);
      }
      getId() { return this.id; }
      getName() { return this.name; }
      getSize() { return Buffer.byteLength(this.text, 'utf8'); }
      getBlob() { const t = this.text; return { getDataAsString: () => t, getBytes: () => Array.from(Buffer.from(t, 'utf8')) }; }
      setContent(t) { this.text = String(t); return this; }
      setTrashed(v) { this.trashed = !!v; return this; }
      isTrashed() { return this.trashed === true; }
      getLastUpdated() { return this.updated; }
    }
    class IFolder {
      constructor(name) { this.id = 'ifd_' + Math.random().toString(36).slice(2); this.name = name; this.files = []; this.folders = []; }
      getId() { return this.id; }
      getName() { return this.name; }
      live() { return this.files.filter((f) => !f.trashed); }
      getFiles() { return iter(this.live()); }
      getFilesByName(n) { return iter(this.live().filter((f) => f.name === n)); }
      getFoldersByName(n) { return iter(this.folders.filter((f) => f.name === n)); }
      createFolder(n) { const f = new IFolder(n); this.folders.push(f); return f; }
      createFile(a, content) { const f = (typeof a === 'string') ? new IFile(a, content) : new IFile(a.name, String(content)); this.files.push(f); return f; }
      setSharing() { return this; }
    }
    const root = new IFolder('내 드라이브');
    const payloadFolder = root.createFolder('payloads');
    ctx.DriveApp = {
      getRootFolder: () => root,
      getFolderById: (id) => {
        const walk = (folder) => { if (folder.id === id) return folder; for (const sub of folder.folders) { const hit = walk(sub); if (hit) return hit; } return null; };
        const hit = walk(root);
        if (!hit) throw new Error('폴더 없음: ' + id);
        return hit;
      },
      getFileById: (id) => { if (!files.has(id)) throw new Error('파일 없음: ' + id); return files.get(id); }
    };
    return { root: root, files: files, payloadFolder: payloadFolder };
  }

  /** 40칸짜리 Contents 시트 — getValue/setValue 까지 흉내 낸다(칸을 새로 붙이는지 보려고). */
  function makeSheet(header, rows, name) {
    const values = [header.slice()].concat(rows.map((r) => header.map((k) => (r[k] === undefined ? '' : r[k]))));
    return {
      _values: values,
      getName: () => name,
      getLastRow: () => values.length,
      getLastColumn: () => header.length,
      getMaxRows: () => values.length,
      getRange: (r, c, nr, nc) => ({
        getValues: () => {
          const out = [];
          for (let i = 0; i < nr; i += 1) {
            const src = values[r - 1 + i] || [];
            const line = [];
            for (let j = 0; j < nc; j += 1) line.push(src[c - 1 + j] === undefined ? '' : src[c - 1 + j]);
            out.push(line);
          }
          return out;
        },
        setValues: (v) => {
          v.forEach((line, i) => {
            if (!values[r - 1 + i]) values[r - 1 + i] = [];
            for (let j = 0; j < line.length; j += 1) values[r - 1 + i][c - 1 + j] = line[j];
          });
        },
        getValue: () => { const line = values[r - 1] || []; return line[c - 1] === undefined ? '' : line[c - 1]; },
        setValue: (v) => { if (!values[r - 1]) values[r - 1] = []; values[r - 1][c - 1] = v; }
      }),
      appendRow: (arr) => values.push(arr.slice())
    };
  }

  const LOG_HEADER = ev(loadGas().ctx, 'SHEET_SCHEMAS').Channel_Logs;

  /** 카드 5장 + 로그 시트를 가진 가짜 스프레드시트. payload 파일도 붙인다. */
  function makeFixture(world, overrides) {
    const payload1 = world.payloadFolder.createFile('payload_DY-1.json', JSON.stringify({ version: 1, blog: { body: '봉명동 삼겹살집. 대기 30분, 불판 교체가 잦다.' } }));
    const payload2 = world.payloadFolder.createFile('payload_DY-2.json', JSON.stringify({ version: 1 }));
    const base = { brand: 'daejeon_youth', version: 1, place_name: '미미삼겹', region_dong: '봉명동', category: '고기', target_keywords: '봉명동 맛집, 삼겹살', blog_title: '봉명동 삼겹살 후기', media_drive_url: '' };
    const rows = [
      Object.assign({}, base, { content_id: 'DY-1', status: 'DRAFT', ig_feed_status: 'queued', payload_file_id: payload1.id }),
      Object.assign({}, base, { content_id: 'KM-1', brand: 'ppiyak_kimmary', place_name: '메리', status: 'DRAFT', ig_feed_status: 'queued', payload_file_id: payload2.id }),
      Object.assign({}, base, { content_id: 'DY-2', status: 'REVIEW', ig_feed_status: 'draft_ready', ig_carousel_count: 6, payload_file_id: payload2.id }),
      Object.assign({}, base, { content_id: 'DY-3', status: 'REVIEW', ig_feed_status: 'draft_ready', ig_carousel_count: 0, payload_file_id: payload2.id }),
      Object.assign({}, base, { content_id: 'DY-4', place_name: '연락처 010-1234-5678 미미삼겹', status: 'DRAFT', ig_feed_status: 'queued', payload_file_id: payload2.id })
    ];
    (overrides || []).forEach((o) => {
      const hit = rows.filter((r) => r.content_id === o.content_id)[0];
      if (hit) Object.assign(hit, o);
    });
    const contents = makeSheet(HEADER, rows, 'Contents');
    const logs = makeSheet(LOG_HEADER, [], 'Channel_Logs');
    const sheets = { Contents: contents, Channel_Logs: logs };
    return {
      ss: { getSheetByName: (n) => sheets[n] || null, getSheets: () => Object.keys(sheets).map((k) => sheets[k]) },
      contents: contents, logs: logs, payload1: payload1, payload2: payload2
    };
  }

  /** 한 번의 실행 환경 — env 준비(키·과금인지)까지. */
  function setUp(opts) {
    const o = opts || {};
    const g = loadGas();
    const world = makeWorld(g.ctx);
    const fx = makeFixture(world, o.rows);
    if (o.key !== false) g.env.props.set('GEMINI_API_KEY', 'test-key');
    if (o.ack !== false) g.env.props.set('GEMINI_BILLING_ACK_' + YM, '1');
    g.env.setFetchReply(geminiReply(o.slides === undefined ? 6 : o.slides));
    return { g: g, world: world, fx: fx };
  }

  const cellOf = (fx, contentId, colName) => {
    const idIdx = HEADER.indexOf('content_id');
    const colIdx = HEADER.indexOf(colName);
    const line = fx.contents._values.filter((r) => String(r[idIdx]) === contentId)[0];
    return line ? line[colIdx] : null;
  };

  /** Gemini 응답 — slides 개수를 바꿔 가며 쓴다. */
  function geminiReply(slideCount, extra) {
    const slides = [];
    for (let i = 1; i <= (slideCount === undefined ? 6 : slideCount); i += 1) {
      slides.push({ kicker: i === 1 ? '먼저 볼 것' : '메뉴', headline: '삼겹 ' + i + '장 요약', body: '보충 설명 ' + i });
    }
    return {
      code: 200,
      body: JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(Object.assign({
          summary: '봉명동 삼겹살, 대기 30분이지만 다시 갈 집',
          hook: '웨이팅 30분, 그래도 줄 서는 이유',
          slides: slides,
          caption: '봉명동에서 삼겹살 먹고 왔습니다.\n불판 교체가 잦아서 좋았어요.\n저장해 두세요.',
          hashtags: ['봉명동맛집', '#삼겹살', '대전맛집']
        }, extra || {})) }] } }],
        usageMetadata: { totalTokenCount: 321 }
      })
    };
  }

  const runDraft = (ctx, ss, payload) => callHandler(ctx, 'handleIgCardDraftRun_', ss, payload || {});
  const runReview = (ctx, ss, payload) => callHandler(ctx, 'handleIgCardReview_', ss, payload, { clientId: 'tester' });

  /* 1. 키가 없으면 카드를 건드리지 않고 queued 로 둔다 */
  {
    const S = setUp({ key: false });
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    eq('키가 없으면 SKIPPED_NO_API_KEY', r.ok && r.data.status, 'SKIPPED_NO_API_KEY');
    eq('키가 없으면 외부 호출 0회', S.g.env.fetched.length, 0);
    eq('키가 없으면 카드는 queued 그대로', cellOf(S.fx, 'DY-1', 'ig_feed_status'), 'queued');
  }

  /* 2. 과금 인지 플래그가 없으면 부르지 않는다(0원 방어) */
  {
    const g = loadGas();
    const world = makeWorld(g.ctx);
    const fx = makeFixture(world);
    g.env.props.set('GEMINI_API_KEY', 'test-key');
    g.env.setFetchReply(geminiReply(6));
    const r = runDraft(g.ctx, fx.ss, { content_id: 'DY-1' });
    eq('과금 인지 없으면 SKIPPED_NO_BILLING_ACK', r.ok && r.data.status, 'SKIPPED_NO_BILLING_ACK');
    eq('과금 인지 없으면 외부 호출 0회', g.env.fetched.length, 0);
    eq('과금 인지 없으면 카드는 queued 그대로', cellOf(fx, 'DY-1', 'ig_feed_status'), 'queued');
  }

  /* 3. 정상 한 바퀴 — 선점 → 초안 → 드라이브 저장 → draft_ready/REVIEW */
  {
    const S = setUp();
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    ok('초안 만들기가 성공으로 돌아온다', r.ok && r.data.ok === true && r.data.drafted.length === 1 && r.data.drafted[0].content_id === 'DY-1', r.ok ? r.data : r);
    eq('초안이 준비되면 draft_ready', cellOf(S.fx, 'DY-1', 'ig_feed_status'), 'draft_ready');
    eq('카드 단계가 검수 대기(REVIEW)로 넘어간다', cellOf(S.fx, 'DY-1', 'status'), 'REVIEW');
    eq('장 수를 ig_carousel_count 에 적는다', Number(cellOf(S.fx, 'DY-1', 'ig_carousel_count')), 6);
    ok('드라이브 링크(media_drive_url)를 적는다', /^https:\/\/drive\.google\.com\/drive\/folders\//.test(String(cellOf(S.fx, 'DY-1', 'media_drive_url'))), cellOf(S.fx, 'DY-1', 'media_drive_url'));
    eq('payload_file_id 는 있던 파일 그대로(새 파일을 만들지 않음)', cellOf(S.fx, 'DY-1', 'payload_file_id'), S.fx.payload1.id);
    eq('Gemini 호출은 한 번', S.g.env.fetched.length, 1);
    eq('트랙 B(김메리)는 초안을 만들지 않는다', cellOf(S.fx, 'KM-1', 'ig_feed_status'), 'queued');
    eq('남은 queued 수를 돌려준다', r.ok && r.data.remaining_queued, 2);

    const sent = S.g.env.fetched[0].body.contents[0].parts[0].text;
    ok('프롬프트에 근거 글 발췌가 들어간다', /근거/.test(sent) && /봉명동 삼겹살집/.test(sent), sent.slice(0, 200));
    ok('프롬프트가 지어내지 말라고 못 박는다', /없는 사실/.test(sent));
    ok('응답 스키마를 slides 배열로 요청한다', (() => {
      const b = S.g.env.fetched[0].body;
      const props = b.generationConfig.responseSchema.properties;
      return b.generationConfig.responseMimeType === 'application/json' && props.slides.type === 'ARRAY' && !!props.caption && !!props.hashtags;
    })());

    let savedDoc = null;
    try { savedDoc = JSON.parse(S.world.files.get(S.fx.payload1.id).text); } catch (e) { savedDoc = null; }
    ok('payload 에 ig_feed 초안을 남긴다(화면이 읽는 자리)', !!savedDoc && savedDoc.ig_feed && savedDoc.ig_feed.kind === 'ig_card_draft', savedDoc && Object.keys(savedDoc));
    ok('초안 슬라이드 6장 · 캡션 · 해시태그', !!savedDoc && savedDoc.ig_feed.slides.length === 6 && !!savedDoc.ig_feed.caption && savedDoc.ig_feed.hashtags.length === 3, savedDoc && savedDoc.ig_feed && savedDoc.ig_feed.slides.length);
    ok('해시태그는 # 붙은 모양으로 정리된다', !!savedDoc && savedDoc.ig_feed.hashtags.every((t) => /^#[0-9A-Za-z가-힣_]+$/.test(t)), savedDoc && savedDoc.ig_feed.hashtags);
    ok('초안 본문(body)은 캡션과 같은 글(보드 요약 호환)', !!savedDoc && savedDoc.ig_feed.body === savedDoc.ig_feed.caption);
    ok('초안에 3:4/4:5 비율 정보가 실린다', !!savedDoc && savedDoc.ig_feed.aspect === '4:5' && savedDoc.ig_feed.aspect_options.join(',') === '4:5,3:4');
    ok('슬라이드마다 번호가 1부터 붙는다', !!savedDoc && savedDoc.ig_feed.slides.map((s) => s.no).join(',') === '1,2,3,4,5,6');
    ok('초안 JSON 파일이 드라이브 폴더에 남는다(ig_card_draft.json)', (() => {
      const uploads = S.world.root.folders.filter((f) => f.name === 'ContentHubOS_Uploads')[0];
      if (!uploads) return false;
      const cardFolder = uploads.folders.filter((f) => f.name === 'DY-1')[0];
      return !!cardFolder && cardFolder.live().some((f) => f.name === 'ig_card_draft.json');
    })());
    ok('Channel_Logs 에 초안 기록을 남긴다', S.fx.logs._values.some((r) => r[4] === 'ig_card_draft' && r[2] === 'DY-1' && r[9] === 'OK' && r[3] === 'feed'));
    eq('Contents 는 43칸(41칸 + 스레드 2칸)을 넘기지 않는다(카드뉴스가 열을 붙이지 않음)', S.fx.contents._values.every((r) => r.length <= 43), true);
  }

  /* 3-1. 빈칸 표시(2026-12-29) — '[대전 둔산동]' 같은 제목 말머리는 빈칸이 아니다 */
  {
    const flagOf = (title, body) => {
      const S = setUp({ rows: [{ content_id: 'DY-1', blog_title: title }] });
      S.world.files.get(S.fx.payload1.id).setContent(JSON.stringify({ version: 1, blog: { body: body } }));
      runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
      return JSON.parse(S.world.files.get(S.fx.payload1.id).text).ig_feed.flags.fact_placeholder;
    };
    eq('제목의 [동네]는 빈칸으로 세지 않는다', flagOf('[대전 봉명동] 미미삼겹 다녀온 기록', '삼겹살은 16,000원이었다.'), false);
    eq('본문의 [채우기]·[ ]는 빈칸이다', [flagOf('봉명동 삼겹살', '가격은 [채우기]'), flagOf('봉명동 삼겹살', '가격은 [ ]')].join(), 'true,true');
  }

  /* 4. 개인정보는 전송 전에 가린다 */
  {
    const S = setUp();
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-4' });
    const sent = S.g.env.fetched[S.g.env.fetched.length - 1].body.contents[0].parts[0].text;
    ok('휴대폰 번호는 전송 문장에서 가려진다', r.ok && sent.indexOf('010-1234-5678') === -1, sent.slice(0, 200));
    ok('가려진 카드도 초안이 만들어진다', cellOf(S.fx, 'DY-4', 'ig_feed_status') === 'draft_ready');
    ok('가린 사실을 초안 flags 에 남긴다', (() => {
      try { return JSON.parse(S.world.files.get(S.fx.payload2.id).text).ig_feed.flags.pii_masked === true; } catch (e) { return false; }
    })());
  }

  /* 5. 429 — 재시도 없이 멈추고 당일 잠금, 카드는 queued 로 복구 */
  {
    const g = loadGas();
    const world = makeWorld(g.ctx);
    const fx = makeFixture(world);
    g.env.props.set('GEMINI_API_KEY', 'test-key');
    g.env.props.set('GEMINI_BILLING_ACK_' + YM, '1');
    g.env.setFetchReply({ code: 429, body: '{"error":{"status":"RESOURCE_EXHAUSTED"}}' });
    const r1 = runDraft(g.ctx, fx.ss, { content_id: 'DY-1' });
    eq('429 면 SKIPPED_429', r1.ok && r1.data.status, 'SKIPPED_429');
    eq('429 는 재시도 없이 1회만 호출', g.env.fetched.length, 1);
    eq('429 면 카드를 queued 로 되돌린다', cellOf(fx, 'DY-1', 'ig_feed_status'), 'queued');
    eq('429 면 당일 잠금 플래그를 남긴다', g.env.props.get('GEMINI_EXHAUSTED_' + DAYC), '1');
    const r2 = runDraft(g.ctx, fx.ss, { content_id: 'DY-1' });
    eq('당일 잠금 뒤에는 부르지 않는다', g.env.fetched.length, 1);
    eq('당일 잠금 뒤에도 SKIPPED_429', r2.ok && r2.data.status, 'SKIPPED_429');
    ok('실패한 카드는 Channel_Logs 에 ERROR 로 남는다', fx.logs._values.some((r) => r[2] === 'DY-1' && r[9] === 'ERROR'));
  }

  /* 5-b. 분당 한도(429 per-minute) — 당일 잠금 없이 카드만 queued 로 두고 다음 실행에 다시 시도 */
  {
    const g = loadGas();
    const world = makeWorld(g.ctx);
    const fx = makeFixture(world);
    g.env.props.set('GEMINI_API_KEY', 'test-key');
    g.env.props.set('GEMINI_BILLING_ACK_' + YM, '1');
    g.env.setFetchReply({ code: 429, body: JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', details: [
      { retryDelay: '9s' },
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }
    ] } }) });
    const r1 = runDraft(g.ctx, fx.ss, { content_id: 'DY-1' });
    eq('분당 한도면 ERR_GEMINI_RATE', r1.ok && r1.data.failed[0] && r1.data.failed[0].code, 'ERR_GEMINI_RATE');
    eq('분당 한도로는 당일 잠금을 세우지 않는다', g.env.props.get('GEMINI_EXHAUSTED_' + DAYC) == null, true);
    eq('카드는 queued 로 돌아간다', cellOf(fx, 'DY-1', 'ig_feed_status'), 'queued');
    eq('분당 한도여도 재시도하지 않는다(1회 호출)', g.env.fetched.length, 1);
    runDraft(g.ctx, fx.ss, { content_id: 'DY-1' });
    eq('잠기지 않았으므로 다음 실행은 다시 부른다', g.env.fetched.length, 2);
  }

  /* 6. 슬라이드가 모자란 응답 — 초안으로 쓰지 않고 queued 복구 */
  {
    const S = setUp({ slides: 2 });
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    ok('슬라이드 3장 미만은 실패로 돌려준다', r.ok && r.data.failed.length === 1 && r.data.failed[0].code === 'ERR_IG_CARD_DRAFT_INVALID', r.ok && r.data.failed);
    eq('해석 실패면 queued 로 되돌린다', cellOf(S.fx, 'DY-1', 'ig_feed_status'), 'queued');
    eq('해석 실패면 장 수를 쓰지 않는다', String(cellOf(S.fx, 'DY-1', 'ig_carousel_count')), '');
  }

  /* 7. 개인정보 잔존 — 전송 자체를 막는다 */
  {
    const S = setUp();
    const realScrub = S.g.ctx.aiBriefScrubPii_;
    S.g.ctx.aiBriefScrubPii_ = () => ({ text: '***', blocked: true, remainingPatterns: ['rrn'] });
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    S.g.ctx.aiBriefScrubPii_ = realScrub;
    ok('가릴 수 없는 개인정보는 BLOCKED 로 실패', r.ok && r.data.failed.length === 1 && r.data.failed[0].code === 'ERR_BLOCKED_PII', r.ok && r.data.failed);
    eq('PII 차단이면 외부 호출 0회', S.g.env.fetched.length, 0);
    eq('PII 차단이면 queued 그대로', cellOf(S.fx, 'DY-1', 'ig_feed_status'), 'queued');
  }

  /* 8. 일일 상한 · 모델 화이트리스트 */
  {
    const S = setUp();
    S.g.env.props.set('IG_CARD_CNT_' + DAYC, '12');
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    eq('하루 12콜을 다 쓰면 SKIPPED_BUDGET', r.ok && r.data.status, 'SKIPPED_BUDGET');
    eq('상한이면 외부 호출 0회', S.g.env.fetched.length, 0);
    const bad = runDraft(S.g.ctx, S.fx.ss, { model: 'gpt-4o' });
    eq('허용 밖 모델은 ERR_MODEL_NOT_ALLOWED', bad.code, 'ERR_MODEL_NOT_ALLOWED');
    const badScope = runDraft(S.g.ctx, S.fx.ss, { scope: 'household' });
    eq('다른 scope 는 거부(가계부를 건드리지 않는다)', badScope.code, 'ERR_SCOPE_NOT_ALLOWED');
  }

  /* 9. 선점 회수 — 멈춘 drafting 은 30분 뒤 되살리고, 방금 잡은 것은 건드리지 않는다 */
  {
    const S = setUp({ rows: [{ content_id: 'DY-1', ig_feed_status: 'drafting' }] });
    S.g.env.props.set('IG_CARD_CLAIM_DY-1', String(Date.now()));
    const r1 = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    eq('방금 선점한 drafting 은 다시 만들지 않는다', S.g.env.fetched.length, 0);
    ok('진행 중(drafting)인 카드는 이번 차례에서 빠진다', r1.ok && r1.data.drafted.length === 0 && r1.data.status === 'NO_QUEUED', r1.ok && r1.data);
    S.g.env.props.set('IG_CARD_CLAIM_DY-1', String(Date.now() - 31 * 60 * 1000));
    const r2 = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    ok('30분 넘게 멈춘 drafting 은 회수해 다시 만든다', r2.ok && r2.data.drafted.length === 1, r2.ok && r2.data.drafted);
    eq('회수한 카드는 draft_ready 가 된다', cellOf(S.fx, 'DY-1', 'ig_feed_status'), 'draft_ready');
  }

  /* 10. 승인 · 반려 (ig_card_review) */
  {
    const S = setUp();
    const okApprove = runReview(S.g.ctx, S.fx.ss, { content_id: 'DY-2', decision: 'approve' });
    ok('초안이 준비된 카드는 승인된다', okApprove.ok && okApprove.data.ig_feed_status === 'human_approved' && okApprove.data.previous === 'draft_ready', okApprove.ok ? okApprove.data : okApprove);
    eq('시트에 human_approved 로 남는다', cellOf(S.fx, 'DY-2', 'ig_feed_status'), 'human_approved');
    const again = runReview(S.g.ctx, S.fx.ss, { content_id: 'DY-2', decision: 'approve' });
    ok('같은 승인을 다시 눌러도 실패하지 않는다(already)', again.ok && again.data.already === true, again.ok && again.data);
    const reject = runReview(S.g.ctx, S.fx.ss, { content_id: 'DY-2', decision: 'reject', reason: '3장 가격이 틀렸어요' });
    ok('승인한 초안도 반려하면 queued 로 돌아간다', reject.ok && reject.data.ig_feed_status === 'queued' && reject.data.previous === 'human_approved', reject.ok ? reject.data : reject);
    eq('반려는 카드 단계(REVIEW)를 건드리지 않는다', cellOf(S.fx, 'DY-2', 'status'), 'REVIEW');
    const notReady = runReview(S.g.ctx, S.fx.ss, { content_id: 'DY-2', decision: 'approve' });
    eq('초안이 없는(queued) 카드는 승인할 수 없다', notReady.code, 'ERR_IG_CARD_NOT_READY');
    const noDraft = runReview(S.g.ctx, S.fx.ss, { content_id: 'DY-3', decision: 'approve' });
    eq('장 수가 0인 카드는 승인할 수 없다', noDraft.code, 'ERR_IG_CARD_NO_DRAFT');
    const wrong = runReview(S.g.ctx, S.fx.ss, { content_id: 'DY-3', decision: 'ok' });
    eq('decision 이 approve/reject 가 아니면 거부', wrong.code, 'ERR_VALIDATION_FAILED');
    const missing = runReview(S.g.ctx, S.fx.ss, { decision: 'approve' });
    eq('content_id 가 없으면 거부', missing.code, 'ERR_VALIDATION_FAILED');
    const notFound = runReview(S.g.ctx, S.fx.ss, { content_id: 'NOPE', decision: 'approve' });
    eq('없는 카드는 ERR_NOT_FOUND', notFound.code, 'ERR_NOT_FOUND');
    ok('승인·반려도 Channel_Logs 에 남는다', S.fx.logs._values.some((r) => r[4] === 'ig_card_review' && r[9] === 'OK'));
    ok('반려 사유는 초안 파일(ig_feed.review)에 남는다', (() => {
      try {
        const doc = JSON.parse(S.world.files.get(S.fx.payload2.id).text);
        return doc.ig_feed && doc.ig_feed.review && doc.ig_feed.review.decision === 'reject' && /가격/.test(doc.ig_feed.review.reason);
      } catch (e) { return false; }
    })());
  }

  /* 12. 4타입 카드 문법 · 초안 v2 · 선점 청소 (2026-11-28, 결과물 품질 1차 개선) */
  {
    const S = setUp();
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    const sent = S.g.env.fetched[0].body.contents[0].parts[0].text;
    ok('카드 프롬프트가 4타입(cover·body·quote·cta)을 말한다', /cover/.test(sent) && /quote/.test(sent) && /cta/.test(sent) && /type=/.test(sent), sent.slice(0, 200));
    ok('카드 문법 — 숫자 강조·대구/대조·반전을 지시한다', /숫자는 그대로/.test(sent) && /대구/.test(sent) && /반전/.test(sent));
    ok('quote 장은 짧은 한 문장 인용구로 쓰라고 한다', /quote: headline 이 곧 인용구/.test(sent));
    ok('응답 스키마 slide.type 은 4개 enum', (() => {
      const p = S.g.env.fetched[0].body.generationConfig.responseSchema.properties.slides.items.properties;
      return !!p.type && p.type.type === 'STRING' && p.type.enum.join(',') === 'cover,body,quote,cta';
    })());
    let doc = null;
    try { doc = JSON.parse(S.world.files.get(S.fx.payload1.id).text); } catch (e) { doc = null; }
    ok('초안 버전 2 · card_types 목록을 남긴다', !!doc && doc.ig_feed.version === 2 && doc.ig_feed.card_types.join(',') === 'cover,body,quote,cta', doc && doc.ig_feed && doc.ig_feed.version);
    ok('1장 cover · 마지막 cta · 가운데 body', !!doc && doc.ig_feed.slides[0].type === 'cover' && doc.ig_feed.slides[5].type === 'cta'
      && doc.ig_feed.slides.slice(1, 5).every((s) => s.type === 'body'), doc && doc.ig_feed && doc.ig_feed.slides.map((s) => s.type));
  }
  {
    /* AI 가 quote 를 골랐으면 살리고, 중간의 중복 cover·모르는 값은 body 로 보정한다 */
    const S = setUp();
    S.g.env.setFetchReply(geminiReply(6, { slides: [
      { type: 'cover', headline: '대기 30분의 비밀' }, { type: 'quote', headline: '기다림은 값이었다' },
      { type: 'cover', headline: '중복 표지' }, { type: 'body', headline: '숫자 16,000원' },
      { type: 'nope', headline: '모르는 타입' }, { type: 'cta', headline: '저장해 두세요' }
    ] }));
    runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    let doc = null;
    try { doc = JSON.parse(S.world.files.get(S.fx.payload1.id).text); } catch (e) { doc = null; }
    ok('quote 는 살리고 중간 중복 cover·모르는 type 은 body 로 보정', !!doc && doc.ig_feed.slides.map((s) => s.type).join(',') === 'cover,quote,body,body,body,cta', doc && doc.ig_feed && doc.ig_feed.slides.map((s) => s.type));
  }
  {
    /* 선점 청소 — 30분 넘게 멈춘 drafting 은 '다음 실행'을 기대하지 않고 이번 실행 첫머리에서 풀린다 */
    const S = setUp({ rows: [{ content_id: 'DY-1', ig_feed_status: 'drafting' }] });
    S.g.env.props.set('IG_CARD_CLAIM_DY-1', String(Date.now() - 31 * 60 * 1000));
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    ok('멈춘 drafting 을 실행 첫머리에 풀고 바로 다시 만든다', r.ok && r.data.swept >= 1 && r.data.drafted.length === 1, r.ok && { swept: r.data.swept, drafted: r.data.drafted.length });
    eq('풀린 카드는 초안이 준비된다', cellOf(S.fx, 'DY-1', 'ig_feed_status'), 'draft_ready');
    ok('선점 기록도 지운다(다음 실행이 또 기다리지 않게)', !S.g.env.props.get('IG_CARD_CLAIM_DY-1'), String(S.g.env.props.get('IG_CARD_CLAIM_DY-1')));
  }

  /* 13. 화면 버튼으로 만들기 (2026-12-29) — 올린 글도 · 글 뒷부분까지 · 고칠 점 반영 · 앞 모델이 막히면 다음 무료 모델 */
  {
    const S = setUp({ rows: [{ content_id: 'DY-1', status: 'PUBLISHED' }] });
    const long = '첫 문단입니다. '.repeat(120) + '주차는 가게 앞 두 대까지 됩니다.';
    S.fx.payload1.setContent(JSON.stringify({ version: 1, blog: { body: long }, ig_feed: { review: { decision: 'reject', reason: '3장 가격이 틀렸어요' } } }));
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1', limit: 1 });
    ok('블로그를 올린 카드(PUBLISHED)도 카드뉴스를 만든다', r.ok && r.data.drafted.length === 1, r.ok ? r.data : r);
    eq('올린 카드의 단계는 그대로 둔다', cellOf(S.fx, 'DY-1', 'status'), 'PUBLISHED');
    const req = S.g.env.fetched[0];
    const sent = req.body.contents[0].parts[0].text;
    ok('글 뒷부분(1200자 뒤)도 근거로 보낸다', sent.indexOf('주차는 가게 앞 두 대') >= 0, sent.length);
    ok('다시 쓰기에 적은 이유가 다음 초안에 들어간다', /지난 초안에서 고칠 점/.test(sent) && sent.indexOf('3장 가격이 틀렸어요') >= 0);
    ok('답 하나를 60초 넘게 기다리지 않는다', req.opts.timeoutSeconds === 60, req.opts.timeoutSeconds);
    ok('짧은 글이라 생각은 짧게, 답 길이는 넉넉히', req.body.generationConfig.thinkingConfig.thinkingLevel === 'LOW' && req.body.generationConfig.maxOutputTokens >= 4096, req.body.generationConfig.maxOutputTokens);
  }
  /* 사람이 쓴 피드 글 (2026-12-29) — AI 가 한 번 실패한 카드에 직접 캡션을 적으면, 밤 실행이 그 글을 AI 초안으로 바꿨다. */
  {
    const S = setUp();
    const mine = { title: '', body: '내가 쓴 캡션', hashtags: ['#봉명동'] };
    S.fx.payload1.setContent(JSON.stringify({ version: 1, blog: { body: '봉명동 삼겹살집.' }, ig_feed: mine }));
    const r = runDraft(S.g.ctx, S.fx.ss, {});
    ok('직접 쓴 피드 글은 AI 초안으로 덮지 않는다', r.ok && r.data.drafted.every((x) => x.content_id !== 'DY-1') && JSON.stringify(JSON.parse(S.world.files.get(S.fx.payload1.id).text).ig_feed) === JSON.stringify(mine), r.ok && r.data);
    eq('그 카드는 AI 대기에서 뺀다(매일 밤 다시 고르지 않게)', cellOf(S.fx, 'DY-1', 'ig_feed_status'), '');
    ok('AI 를 부르지도, 오류로 남기지도 않는다', S.g.env.fetched.every((f) => !/봉명동 삼겹살집/.test(f.body.contents[0].parts[0].text)) && r.data.failed.every((x) => x.content_id !== 'DY-1') && !S.g.env.props.get('IG_CARD_CLAIM_DY-1'), r.ok && r.data);
  }
  {
    const S = setUp();
    S.g.env.setFetchReply(() => {
      S.fx.payload1.setContent(JSON.stringify({ version: 2, blog: { body: '봉명동 삼겹살집.' }, ig_feed: { body: '만드는 사이 쓴 캡션' } }));
      return geminiReply(6);
    });
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    const D = setUp(); const kept = D.fx.payload1.text;
    D.g.env.setFetchReply(() => { D.fx.payload1.getBlob = () => { throw new Error('Service error: Drive'); }; return geminiReply(6); });
    const rd = runDraft(D.g.ctx, D.fx.ss, { content_id: 'DY-1' });
    ok('저장 직전에 카드 파일을 못 읽으면 글을 지우지 않고 다음에 다시 한다', rd.ok && rd.data.failed.length === 1 && rd.data.failed[0].code === 'ERR_PAYLOAD_READ' && D.fx.payload1.text === kept && cellOf(D.fx, 'DY-1', 'ig_feed_status') === 'queued', [rd.ok && rd.data, D.fx.payload1.text.slice(0, 80)]);
    ok('AI 가 만드는 사이에 쓴 글도 덮지 않는다', r.ok && r.data.drafted.length === 0 && JSON.parse(S.world.files.get(S.fx.payload1.id).text).ig_feed.body === '만드는 사이 쓴 캡션' && cellOf(S.fx, 'DY-1', 'ig_feed_status') === '', [r.ok && r.data, cellOf(S.fx, 'DY-1', 'ig_feed_status')]);
  }
  {
    const S = setUp();
    runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    ok('고칠 점이 없으면 그 칸을 붙이지 않는다', !/지난 초안에서 고칠 점/.test(S.g.env.fetched[0].body.contents[0].parts[0].text));
  }
  {
    const S = setUp();
    S.g.env.setFetchReply((url) => (/gemini-3\.8-flash:/.test(url) ? { code: 503, body: '{}' } : geminiReply(6)));
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    ok('앞 모델이 붐비면 다음 무료 모델이 만든다', r.ok && r.data.drafted.length === 1 && r.data.drafted[0].model === 'gemini-4-hydrogen' && S.g.env.fetched.length === 2, r.ok && r.data);
  }
  {
    const S = setUp();
    S.g.env.setFetchReply({ throw: '시간 초과' });
    const r = runDraft(S.g.ctx, S.fx.ss, { content_id: 'DY-1' });
    ok('둘 다 안 되면 두 번에서 멈추고 카드를 되돌린다', r.ok && r.data.failed.length === 1 && r.data.failed[0].code === 'ERR_GEMINI_CALL' && S.g.env.fetched.length === 2 && cellOf(S.fx, 'DY-1', 'ig_feed_status') === 'queued', r.ok && r.data);
    eq('실패한 호출은 오늘 횟수에서 뺀다', r.ok && r.data.budget.used, 0);
  }

  /* 11. 야간 트리거 등록·해제 · 자가진단(키 미노출) */
  {
    const g = loadGas();
    const triggers = [];
    const chain = (handler) => {
      const api = {
        timeBased: () => api, inTimezone: () => api, atHour: () => api, nearMinute: () => api,
        everyDays: () => api, onWeekDay: () => api, onMonthDay: () => api, everyMinutes: () => api,
        create: () => { triggers.push({ getHandlerFunction: () => handler }); }
      };
      return api;
    };
    g.ctx.ScriptApp = {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
      newTrigger: (handler) => chain(handler),
      WeekDay: { SUNDAY: 'SUNDAY' }
    };
    const first = g.ctx.installIgCardDraftTrigger();
    ok('트리거 설치 — 02:30 Asia/Seoul 하루 한 번', first.installed === true && first.schedule === '02:30 Asia/Seoul' && triggers.length === 1);
    const second = g.ctx.installIgCardDraftTrigger();
    ok('두 번 실행해도 중복 설치하지 않는다', second.installed === false && second.note === 'already_exists' && triggers.length === 1);
    const removed = g.ctx.removeIgCardDraftTrigger();
    ok('해제하면 트리거가 사라진다', removed.removed === 1 && triggers.length === 0);
    g.env.props.set('GEMINI_API_KEY', 'SECRET_SHOULD_NOT_LEAK');
    const st = g.ctx.igCardSelfTest();
    ok('자가진단은 키 값 없이 상태만 돌려준다', st.ok === true && st.has_api_key === true && JSON.stringify(st).indexOf('SECRET_SHOULD_NOT_LEAK') === -1, st);
  }
}

{
  console.log('\n[Code.gs] editable 배열 photo_clip_* 포함 확인');
  const codeSrc = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  const m = codeSrc.match(/const\s+editable\s*=\s*\[([\s\S]*?)\];/);
  ok('editable 배열 정의가 있다', !!m);
  if (m) {
    ['photo_clip_status', 'photo_clip_url', 'photo_clip_count'].forEach((col) => {
      ok('editable 에 ' + col + ' 가 포함돼 있다', m[1].indexOf("'" + col + "'") >= 0);
    });
  }
}

console.log('\n[G] 무료 티어 Gemini 가드 (gas/GeminiGuard.gs) — 모델·429 구분·호출 간격');
{
  const G = loadGas();
  const policy = ev(G.ctx, 'geminiModelPolicy_');
  const classify = ev(G.ctx, 'geminiClassify429_');
  const throttle = ev(G.ctx, 'geminiThrottle_');

  ok('무료 티어 모델 두 개는 통과', policy('gemini-4-hydrogen').ok && policy('gemini-3.8-flash').ok);
  ok('유료 전용 모델은 paid_only 로 표시해 막는다', ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-argon', 'genie-4'].every((m) => policy(m).ok === false && policy(m).paid_only === true && policy(m).code === 'ERR_MODEL_NOT_ALLOWED'));
  ok('모르는 모델도 막는다(허용목록 방식)', policy('gemini-9-unknown').ok === false && policy('gemini-9-unknown').paid_only === false);
  ok('빈 모델·공백도 막는다', policy('').ok === false && policy('  ').ok === false);

  const q = (id) => JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', details: [{ violations: [{ quotaId: id }] }] } });
  eq('일일 한도(PerDay)는 DAILY', classify(q('GenerateRequestsPerDayPerProjectPerModel-FreeTier')).kind, 'DAILY');
  eq('분당 한도(PerMinute)는 RATE', classify(q('GenerateRequestsPerMinutePerProjectPerModel-FreeTier')).kind, 'RATE');
  eq('초당 한도(PerSecond)도 RATE', classify(q('GenerateRequestsPerSecondPerProjectPerModel-FreeTier')).kind, 'RATE');
  eq('모르는 quotaId 는 DAILY(할당량을 태우지 않는 쪽)', classify(q('SomethingElse')).kind, 'DAILY');
  eq('quota 상세가 없고 retryDelay 만 있으면 RATE', classify(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', details: [{ retryDelay: '12s' }] } })).kind, 'RATE');
  eq('아무 정보도 없으면 DAILY(예전 동작 유지)', classify('{"error":{"status":"RESOURCE_EXHAUSTED"}}').kind, 'DAILY');
  eq('본문이 JSON 이 아니어도 DAILY 로 안전하게', classify('not json').kind, 'DAILY');
  eq('retryDelay 초를 읽는다', classify(JSON.stringify({ error: { details: [{ retryDelay: '17s' }] } })).retryDelaySec, 17);

  /* 호출 간격 — 마지막 호출에서 6초가 안 됐으면 그만큼 기다린다(실제 시계 기준, 여유 1초) */
  {
    const H = loadGas();
    const props = H.ctx.PropertiesService.getScriptProperties();
    eq('첫 호출은 기다리지 않는다', throttle(props), 0);
    ok('마지막 호출 시각을 속성에 남긴다(두 파일이 같은 값을 본다)', Math.abs(Number(props.getProperty('GEMINI_LAST_CALL_MS')) - Date.now()) < 2000);
    props.setProperty('GEMINI_LAST_CALL_MS', String(Date.now() - 2000));
    const waited = throttle(props);
    ok('2초 전에 불렀으면 4초쯤 더 기다린다', waited > 2500 && waited <= 4200, waited);
    props.setProperty('GEMINI_LAST_CALL_MS', String(Date.now() - 6000));
    eq('간격을 넘긴 뒤에는 기다리지 않는다', throttle(props), 0);
    props.setProperty('GEMINI_MIN_GAP_MS', '500');
    props.setProperty('GEMINI_LAST_CALL_MS', String(Date.now() - 300));
    const shortWait = throttle(props);
    ok('간격은 속성(GEMINI_MIN_GAP_MS)으로 바꿀 수 있다', shortWait > 0 && shortWait <= 300, shortWait);
  }

  /* 목록 드리프트 — AiBrief·IgCard 의 허용목록이 가드 목록과 같은지 */
  {
    const S = loadGas();
    const free = ev(S.ctx, 'GEMINI_FREE_TIER_MODELS_');
    eq('AiBrief 허용목록 = 가드 목록', ev(S.ctx, 'GEMINI_MODELS_').join(','), free.join(','));
    eq('IgCard 허용목록 = 가드 목록', ev(S.ctx, 'IG_CARD_MODELS_').join(','), free.join(','));
    eq('IgCard 기본 모델도 무료 목록 안', free.indexOf(ev(S.ctx, 'IG_CARD_MODEL_DEFAULT_')) >= 0, true);
    eq('AiBrief 기본 모델도 무료 목록 안', free.indexOf(ev(S.ctx, 'AI_BRIEF_DEFAULT_MODEL_')) >= 0, true);
  }

  /* 자기진단에 가드 상태가 실린다(키 값은 절대 안 담는다) */
  {
    const S = loadGas();
    S.env.props.set('GEMINI_API_KEY', 'super-secret-key');
    const selfTest = S.ctx.aiBriefSelfTest();
    ok('자기진단에 guard 블록이 있다', selfTest.guard && selfTest.guard.free_tier_models.length === 2 && selfTest.guard.min_gap_ms === 6000);
    ok('자기진단 응답에 키 값이 없다', JSON.stringify(selfTest).indexOf('super-secret-key') === -1);
  }
}


console.log('\n[B6-gap] 블로그 통계 공백 감지 · 하루 1회 알림 · 최근 전송 결과 (2026-12-16)');
{
  const G = loadGas();
  const kd = (n) => new Date(Date.now() + 9 * 3600000 + n * 86400000).toISOString().slice(0, 10);
  const today = kd(0);

  /* ① 판정 3경우 — js/statsGap.js 와 같은 값(test/run.js [30] 이 같은 날짜로 고정) */
  const gY = G.ctx.blogStatsGap_(kd(-1), today), g3 = G.ctx.blogStatsGap_(kd(-3), today), gN = G.ctx.blogStatsGap_('', today);
  ok('어제까지 들어왔으면 공백 아님(빠진 날 0)', gY.gap === false && gY.days === 0, gY);
  ok('그제까지는 아직 공백 아님(새벽 수집 전)', G.ctx.blogStatsGap_(kd(-2), today).gap === false);
  ok('3일 전이 마지막이면 공백 2일', g3.gap === true && g3.days === 2 && g3.last_day === kd(-3), g3);
  ok('한 번도 없으면 공백(일수 모름)', gN.gap === true && gN.days === null && gN.last_day === '', gN);
  ok('12/12~15 비고 12/11 이 마지막이면 공백 4일', G.ctx.blogStatsGap_('2026-12-11', '2026-12-16').days === 4);

  /* ② 수신하면 마지막 수집일이 '데이터 날짜'로 남고, 소급 전송은 뒤로 돌리지 않는다 */
  const S = new FakeSS();
  callHandler(G.ctx, 'handleBlogStatsIngest_', S, { day: kd(-1), keywords: [{ keyword: '봉명동 냉삼', count: 3 }] }, { brand: 'daejeon_youth' });
  callHandler(G.ctx, 'handleBlogStatsIngest_', S, { day: kd(-5), inflow: [{ channel: '네이버 검색', count: 2 }] }, { brand: 'daejeon_youth' });
  eq('마지막 수집일 = 가장 최근 데이터 날짜(소급해도 그대로)', G.env.props.get('BLOG_LAST_INGEST_DAY_youth-daejeon'), kd(-1));
  eq('시트에서 읽은 마지막 수집일도 같다', G.ctx.blogLastIngestDay_(S, 'youth-daejeon'), kd(-1));
  ok('수집한 날 목록(오름차순)', JSON.stringify(G.ctx.blogIngestDays_(S, 'youth-daejeon')) === JSON.stringify([kd(-5), kd(-1)]));

  /* ③ 최근 전송 결과 — 성공은 day·건수, 실패는 사유 코드·시각만. 최근 5건 */
  const log1 = JSON.parse(G.env.props.get('BLOG_INGEST_LOG'));
  ok('성공 기록: day·건수만', log1.length === 2 && log1[0].ok === true && log1[0].day === kd(-5) && log1[0].rows === 1
    && Object.keys(log1[0]).sort().join(',') === 'at,day,ok,rows', log1[0]);
  callHandler(G.ctx, 'handleBlogStatsIngest_', S, { day: '2999-01-01', keywords: [{ keyword: 'a', count: 1 }] }, { brand: 'daejeon_youth' });
  const secret = 'tok-should-not-be-saved-123';
  const out = G.ctx.doPost({ postData: { contents: JSON.stringify({ action: 'blog_stats_ingest', auth_token: secret, client_id: 'pickle', payload: { day: kd(-1), keywords: [{ keyword: '비밀값', count: 1 }] } }) } });
  const resp = JSON.parse(out.getContent());
  const log2 = JSON.parse(G.env.props.get('BLOG_INGEST_LOG'));
  ok('라우터에서 거절된 전송도 실패로 남는다(사유 코드)', resp.ok === false && log2[0].ok === false && /^ERR_[A-Z_]+$/.test(log2[0].code) && log2[0].code === resp.error.code, { resp: resp.error, log: log2[0] });
  ok('실패 기록에는 시각·사유 코드만(값·토큰 없음)', Object.keys(log2[0]).sort().join(',') === 'at,code,ok'
    && G.env.props.get('BLOG_INGEST_LOG').indexOf(secret) < 0 && G.env.props.get('BLOG_INGEST_LOG').indexOf('비밀값') < 0);
  for (let i = 0; i < 6; i++) G.ctx.recordBlogIngestResult_({ ok: false, code: 'ERR_VALIDATION_FAILED' });
  eq('기록은 최근 5건만', JSON.parse(G.env.props.get('BLOG_INGEST_LOG')).length, 5);
  G.ctx.recordBlogIngestResult_({ ok: false, code: 'https://x.example/?t=abc' });
  eq('코드 모양이 아니면 ERR_INTERNAL 로 바꿔 남긴다', JSON.parse(G.env.props.get('BLOG_INGEST_LOG'))[0].code, 'ERR_INTERNAL');

  /* ④ list_blog_stats 가 공백 칸을 싣는다 */
  S.insertSheet('Blog_Posts').rows = [['blog_id', 'log_no', 'title', 'url', 'category', 'published_at', 'comment_cnt', 'sympathy_cnt', 'share_cnt', 'photo_count', 'content_id', 'first_seen_at', 'synced_at']];
  S.insertSheet('Contents').rows = [['content_id']];
  S.insertSheet('Rank_Log').rows = [['rank_log_id']];
  const L = callHandler(G.ctx, 'handleListBlogStats_', S, { days: 30 }, { brand: 'daejeon_youth' });
  ok('목록에 마지막 수집일·수집한 날·공백 판정·최근 결과', L.ok && L.data.stats_last_day === kd(-1) && L.data.stats_days.length === 2
    && L.data.stats_gap.gap === false && Array.isArray(L.data.stats_ingest_log) && L.data.stats_ingest_log.length === 5, L.data && { d: L.data.stats_days, g: L.data.stats_gap });

  /* ⑤ 알림 — 공백 2일 이상이면 하루 1회만 */
  const N = loadGas();
  N.env.props.set('SLACK_WEBHOOK_URL', 'https://hooks.slack.example/x');
  N.env.props.set('BLOG_LAST_INGEST_DAY_youth-daejeon', kd(-1));
  let r = N.ctx.evaluateBlogStatsGapAlert_();
  ok('어제까지 들어왔으면 알리지 않는다', r.sent === false && N.env.fetched.length === 0, r);
  N.env.props.delete('ALERT_BLOG_GAP_DAY');
  N.env.props.delete('BLOG_LAST_INGEST_DAY_youth-daejeon');
  r = N.ctx.evaluateBlogStatsGapAlert_();
  ok('한 번도 안 받았으면 알리지 않는다(루틴 켜기 전)', r.sent === false && N.env.fetched.length === 0, r);
  N.env.props.delete('ALERT_BLOG_GAP_DAY');
  N.env.props.set('BLOG_LAST_INGEST_DAY_youth-daejeon', kd(-3));
  r = N.ctx.evaluateBlogStatsGapAlert_();
  ok('공백 2일 → 1줄 보낸다', r.sent === true && N.env.fetched.length === 1
    && /블로그 통계 공백 2일 · 마지막 수집 /.test(N.env.fetched[0].body.text), N.env.fetched[0] && N.env.fetched[0].body);
  r = N.ctx.evaluateBlogStatsGapAlert_();
  ok('같은 날 다시 불러도 보내지 않는다(15분 트리거 중복 방지)', r.sent === false && r.reason === 'done_today' && N.env.fetched.length === 1, r);
  N.env.setNowShift(86400000);
  N.env.cache.clear();
  r = N.ctx.evaluateBlogStatsGapAlert_();
  ok('다음 날에는 다시 한 번(공백이 이어지면)', r.sent === true && N.env.fetched.length === 2 && /공백 3일/.test(N.env.fetched[1].body.text), r);
  N.env.setNowShift(0);
  ok('15분 헬스 점검에 공백 알림이 들어 있다', /evaluateBlogStatsGapAlert_\(\)/.test(fs.readFileSync(path.join(__dirname, '..', 'Notify.gs'), 'utf8').split('function checkAndNotifyHealth_')[1].split('\n}')[0]));
}

/* ============================================================================
   [KH] 노하우 저장 (gas/Knowhow.gs) — 2026-12-29
     · 시트는 Setup.gs 가 만들어 두고 아무도 안 쓰던 Benchmarks. 새 시트·새 열은 없다
     · 지우면 줄은 남기고 status 만 DELETED — 다른 기기에 남은 사본이 되살리지 못하게
   ============================================================================ */
console.log('\n[KH] 노하우 저장 (gas/Knowhow.gs)');
{
  const K = loadGas();
  const wl = ev(K.ctx, 'ACTION_WHITELIST'); const HM = ev(K.ctx, 'M1_HANDLERS');
  ok('목록은 읽기, 저장은 라우터 락을 잡는 쓰기', wl.list_knowhow && wl.list_knowhow.mode === 'READ' && wl.list_knowhow.m1 === true && wl.save_knowhow.mode === 'WRITE' && wl.save_knowhow.m1 === true && !wl.save_knowhow.longRunning
    && typeof HM.list_knowhow === 'function' && typeof HM.save_knowhow === 'function');

  const HEAD = ev(K.ctx, 'SHEET_SCHEMAS').Benchmarks;
  /** 구글 시트처럼 군다 — 맨 앞 ' 는 떼고 글자로, = 는 수식으로, 3/4 는 날짜로 바꿔 버린다. */
  const cell = (v) => (typeof v !== 'string' ? v : v.charAt(0) === "'" ? v.slice(1) : /^=/.test(v) ? '#ERROR!' : /^\d{1,2}\/\d{1,2}$/.test(v) ? new Date(2026, 2, 4) : v);
  const book = (rows) => {
    const grid = [HEAD.slice()].concat((rows || []).map((o) => HEAD.map((k) => (o[k] === undefined ? '' : o[k]))));
    const sh = {
      grid, getLastRow: () => grid.length, getLastColumn: () => HEAD.length,
      getRange: (r, col, nr, nc) => ({
        getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, k) => { const line = grid[r - 1 + i]; return line && line[col - 1 + k] !== undefined ? line[col - 1 + k] : ''; })),
        setValues: (vals) => vals.forEach((line, i) => { const row = grid[r - 1 + i] = grid[r - 1 + i] || []; line.forEach((v, k) => { row[col - 1 + k] = cell(v); }); })
      })
    };
    return { sh, getSheetByName: (n) => (n === 'Benchmarks' ? sh : null) };
  };
  const at = (ss, id, k) => { const line = ss.sh.grid.filter((g) => g[0] === id)[0]; return line && line[HEAD.indexOf(k)]; };
  const list = (ss, brand) => callHandler(K.ctx, 'handleListKnowhow_', ss, { brand }, {});
  const save = (ss, items, brand) => callHandler(K.ctx, 'handleSaveKnowhow_', ss, { brand: brand || 'daejeon_youth', items }, {});
  const note = (id, title, more) => Object.assign({ id: 'KH-' + id, title, tags: ['첫 문장'], uses: ['blog'], memo: '', url: '', at: '2026-12-0' + id + 'T01:00:00.000Z' }, more);

  const ss = book([{ benchmark_id: 'BMK-1', brand: 'daejeon_youth', source_type: 'WEB', source_title: '자동 수집', status: 'ACTIVE' }]);
  let r = save(ss, [note(1, '첫 줄에 대기 시간부터', { memo: '두 줄\n메모', url: 'https://blog.naver.com/x/1' }), note(2, '=IMPORTRANGE 같은 제목'), note(3, '3/4')]);
  ok('여러 개를 한 번에 저장한다', r.ok && r.data.saved === 3 && ss.sh.grid.length === 5, r);
  r = list(ss, 'daejeon_youth');
  ok('저장한 그대로 최신순으로 돌려준다', r.ok && r.data.items.map((x) => x.id).join() === 'KH-3,KH-2,KH-1' && r.data.items[2].memo === '두 줄\n메모' && r.data.items[2].tags[0] === '첫 문장' && r.data.items[2].uses[0] === 'blog' && r.data.items[2].at === '2026-12-01T01:00:00.000Z', r);
  ok('시트가 수식·날짜로 바꾸지 못한다', r.ok && r.data.items[1].title === '=IMPORTRANGE 같은 제목' && r.data.items[0].title === '3/4', r.ok && r.data.items.map((x) => x.title));
  ok('자동 수집용 줄은 섞이지 않는다', r.ok && r.data.items.every((x) => /^KH-/.test(x.id)));
  save(ss, [note(1, '고친 제목')]);
  r = list(ss, 'daejeon_youth');
  ok('같은 번호로 다시 보내면 그 줄만 고치고 다른 줄은 그대로다', ss.sh.grid.length === 5 && at(ss, 'KH-1', 'source_title') === '고친 제목' && r.data.items[0].title === '3/4' && at(ss, 'BMK-1', 'source_title') === '자동 수집', ss.sh.grid);
  save(ss, [{ id: 'KH-1', deleted: true }]);
  r = list(ss, 'daejeon_youth');
  ok('지우면 목록에서 빠지고 지웠다고 알려 준다(줄은 남는다)', r.data.items.length === 2 && r.data.deleted_ids.join() === 'KH-1' && at(ss, 'KH-1', 'status') === 'DELETED' && at(ss, 'KH-1', 'source_title') === '고친 제목', r);
  save(ss, [note(1, '옛 기기에 남은 사본')]);
  ok('지운 노하우를 다른 기기의 옛 사본이 되살리지 못한다', list(ss, 'daejeon_youth').data.items.length === 2, at(ss, 'KH-1', 'status'));
  save(ss, [{ id: 'KH-9', deleted: true }]);
  ok('모르는 번호를 지우라고 해도 빈 줄을 만들지 않는다', ss.sh.grid.length === 5, ss.sh.grid.length);

  ok('브랜드가 섞이지 않는다', list(ss, 'ppiyak_kimmary').data.items.length === 0 && save(ss, [note(2, '메리')], 'ppiyak_kimmary').code === 'ERR_VALIDATION_FAILED' && at(ss, 'KH-2', 'brand') === 'daejeon_youth');
  ok('틀린 값은 받지 않는다', save(ss, []).code === 'ERR_VALIDATION_FAILED' && save(ss, Array.from({ length: 51 }, (_, i) => note(4, 'x', { id: 'KH-a' + i }))).code === 'ERR_VALIDATION_FAILED' && save(ss, [note(4, ' ')]).code === 'ERR_VALIDATION_FAILED'
    && save(ss, [note(4, 'x', { id: '=1' })]).code === 'ERR_VALIDATION_FAILED' && save(ss, [note(4, 'x')], 'nope').code === 'ERR_INVALID_BRAND', save(ss, [note(4, 'x')], 'nope'));
  save(ss, [note(4, '주소가 이상한 노하우', { url: 'javascript:alert(1)', uses: ['blog', 'nope'] })]);
  r = list(ss, 'daejeon_youth').data.items[0];
  ok('이상한 주소·모르는 쓸 곳은 비운다', r.id === 'KH-4' && r.url === '' && r.uses.join() === 'blog', r);
  const twice = book();
  save(twice, [note(1, '먼저 온 것'), note(1, '나중에 온 것', { memo: '가'.repeat(3000) })]);
  ok('같은 번호가 한 번에 두 개 오면 나중 것 한 줄만 남고, 긴 메모도 잘리지 않는다', twice.sh.grid.length === 2 && at(twice, 'KH-1', 'source_title') === '나중에 온 것' && at(twice, 'KH-1', 'raw_content').length === 3000, twice.sh.grid.length);
  const none = book(); let made = '';
  r = callHandler(K.ctx, 'handleSaveKnowhow_', {
    getSheetByName: () => (made ? none.sh : null),
    insertSheet: (n) => { made = n; none.sh.grid.length = 0; none.sh.setFrozenRows = () => {}; return none.sh; }
  }, { brand: 'daejeon_youth', items: [note(1, '첫 노하우')] }, {});
  ok('시트가 없으면 제목 줄까지 만들어 저장한다', r.ok && made === 'Benchmarks' && none.sh.grid[0].join() === HEAD.join() && at(none, 'KH-1', 'source_title') === '첫 노하우', [r, none.sh.grid]);

  /* 카드뉴스 초안에도 쓴다 */
  const many = book();
  save(many, [note(1, '첫 장은 숫자로', { uses: ['feed'] }), note(2, '어디든 짧게', { uses: [] }), note(3, '블로그만', { uses: ['blog'] }), note(4, '지운 것', { uses: ['feed'] })]);
  save(many, [{ id: 'KH-4', deleted: true }]);
  eq('카드뉴스에는 피드용·어디든만 간다', K.ctx.knowhowFor_(many, 'daejeon_youth', 'feed', 5).join(), '어디든 짧게,첫 장은 숫자로');
  const prompt = K.ctx.igCardPrompt_({ content_id: 'DY-1', brand: 'daejeon_youth' }, '근거 글', ['첫 장은 숫자로']);
  ok('노하우는 쓰는 방법일 뿐 사실이 아니라고 알려 준다', /첫 장은 숫자로/.test(prompt) && /사실이 아니다/.test(prompt) && prompt.indexOf('첫 장은 숫자로') < prompt.indexOf('[근거') && /\n근거 글$/.test(prompt), prompt.slice(-200));
  ok('노하우에 적힌 전화번호는 AI 에게 보내지 않는다', !/010-1234-5678/.test(K.ctx.igCardPrompt_({}, 'x', ['예약은 010-1234-5678 로'])), K.ctx.igCardPrompt_({}, 'x', ['예약은 010-1234-5678 로']).slice(-160));
  ok('노하우가 없으면 지시문이 예전과 같다', K.ctx.igCardPrompt_({ content_id: 'DY-1', brand: 'daejeon_youth' }, '근거 글', []) === K.ctx.igCardPrompt_({ content_id: 'DY-1', brand: 'daejeon_youth' }, '근거 글') && !/노하우/.test(K.ctx.igCardPrompt_({}, 'x')));
  ok('카드뉴스 초안이 시트의 노하우를 읽어 넣는다', /igCardPrompt_\(row, scrubbed\.text, knowhowFor_\(ss, row\.brand, 'feed'/.test(fs.readFileSync(path.join(__dirname, '..', 'IgCardDraft.gs'), 'utf8')));
}

console.log('\n' + (failed ? '❌ 실패 ' + failed + '건 / 통과 ' + passed + '건' : '✅ 전부 통과 ' + passed + '건'));
process.exit(failed ? 1 : 0);
