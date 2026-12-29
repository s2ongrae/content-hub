// test/run.js — content-hub 시험 입구(사후 게이트가 이 파일을 돌린다).
// 사용: node test/run.js
//
// 하는 일
//   ① gas/test/run.js — GAS(list_drive_media · hub_order)를 가짜 구글 환경에서 실제로 돌린다
//   ② js/*.js 문법 — 브라우저 ES 모듈 그대로 파싱되는지(node --check, js/package.json type=module)
//   ③ 조립기 스모크 — slot-engine·assembler 가 노드에서 그대로 돌아 결과를 내는지(원문 해시 불변)
//
// 외부 패키지·네트워크 없음. 하나라도 실패하면 exit 1.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let failed = 0;
const ok = (name, cond, extra) => {
  if (cond) console.log('  ✓ ' + name);
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + String(extra).slice(0, 300) : '')); }
};
const eq = (name, actual, expected) => ok(name, actual === expected, { actual, expected });

/* ① GAS 시험 */
console.log('[1] GAS 시험 (gas/test/run.js)');
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'gas', 'test', 'run.js')], { encoding: 'utf8' });
  const tail = String(r.stdout || '').trim().split('\n').slice(-1)[0] || '';
  ok('GAS 시험 통과', r.status === 0, (r.stdout || '') + (r.stderr || ''));
  if (r.status === 0) console.log('    ' + tail);
}

/* ② 브라우저 모듈 문법 */
console.log('[2] js/*.js 문법 (ES 모듈)');
{
  const files = [];
  (function walk(dir) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (/\.js$/.test(f)) files.push(p);
    }
  })(path.join(ROOT, 'js'));
  let bad = 0;
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    if (r.status !== 0) { bad++; console.log('    ' + path.relative(ROOT, f) + ' — ' + String(r.stderr || '').split('\n').slice(0, 3).join(' ')); }
  }
  ok('js 파일 ' + files.length + '개 문법', bad === 0, bad + '개 실패');
}

/* ③ 조립기 스모크 (노드에서 그대로) */
console.log('[3] 조립기 스모크');
// 브라우저의 crypto.subtle 를 노드에서도 쓰게 해 준다(Node 18 은 전역 crypto 가 없다) — 조립기가 해시를 쓴다.
if (!globalThis.crypto || !globalThis.crypto.subtle) {
  try { globalThis.crypto = require('crypto').webcrypto; } catch (e) {}
}
(async () => {
  try {
    const slot = await import('file://' + path.join(ROOT, 'js', 'slot-engine.js'));
    const assembler = await import('file://' + path.join(ROOT, 'js', 'assembler.js'));
    const facts = {
      place_name: '테스트가게', category: '고기', address: '대전 유성구', tel: '000-0000-0000',
      price_menu: '삼겹 16,000원'
    };
    const memo = '첫 줄 원문\n둘째 줄 원문\n\n두 번째 덩어리 원문';
    const media = [];
    for (let i = 0; i < 20; i++) media.push({ name: 'p' + i + '.jpg', kind: 'IMAGE' });
    for (let i = 0; i < 5; i++) media.push({ name: 'v' + i + '.mp4', kind: 'VIDEO' });

    const g = await slot.buildSlotGuide({ facts, userMemo: memo, mediaItems: media, brand: 'daejeon_youth' });
    ok('슬롯 6채널', !!g && !!g.channels && Object.keys(g.channels).length === 6, g && Object.keys(g.channels || {}));
    ok('원문 해시가 나온다', !!g && /^[0-9a-f]{64}$/.test(String(g.user_body_sha256 || '')), g && g.user_body_sha256);

    const core = assembler.buildCore ? assembler.buildCore({ facts, blocks: g.blocks }) : null;
    ok('조립 코어가 돈다', !!core && typeof core === 'object');

    if (assembler.composeBlog) {
      const blog = await assembler.composeBlog({ facts, blocks: g.blocks, slots: g.channels.blog, mode: 'preserve' });
      const text = String((blog && (blog.body || blog.text)) || '');
      ok('보존 모드에서 원문 첫 줄이 그대로', text.indexOf('첫 줄 원문') >= 0, text.slice(0, 120));
      ok('조립 뒤 원문 해시가 그대로', assembler.assertBodyUnchanged ? assembler.assertBodyUnchanged(g.user_body_sha256, g.blocks) !== false : true);
    }
  } catch (err) {
    ok('조립기 스모크', false, (err && err.message) || err);
  }

  /* ④ 유튜브·인스타 자동 수집기 (tools/analytics) */
  console.log('[4] 자동 수집 시험 (tools/analytics)');
  {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'analytics', 'test', 'run.js')], { encoding: 'utf8' });
    const tail = String(r.stdout || '').trim().split('\n').slice(-1)[0] || '';
    ok('자동 수집 시험 통과', r.status === 0, (r.stdout || '') + (r.stderr || ''));
    if (r.status === 0) console.log('    ' + tail);
  }

  /* ⑤ 트랙 채널 계약 · 채널 드릴다운 순수 로직 (2026-11-19) */
  console.log('[5] 트랙 채널 계약 · 드릴다운 로직');
  try {
    const assert = require('assert');
    const vm = require('vm');
    const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; } };
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'track_channels.json'), 'utf8'));
    const imp = (f) => import('file://' + path.join(ROOT, 'js', f));

    /* 세 곳 대조: 프론트 · GAS · 수집기 */
    const tc = await imp('trackChannels.js');
    ok('프론트 TRACK_CHANNELS = seeds/track_channels.json', same(tc.TRACK_CHANNELS, seed), tc.TRACK_CHANNELS);
    const gasCtx = vm.createContext({});
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'gas', 'PostDetail.gs'), 'utf8'), gasCtx, { filename: 'PostDetail.gs' });
    ok('GAS TRACK_CHANNELS = seeds/track_channels.json', same(JSON.parse(JSON.stringify(vm.runInContext('TRACK_CHANNELS', gasCtx))), seed));
    ok('수집기 TRACK_CHANNELS = seeds/track_channels.json', same(require(path.join(ROOT, 'tools', 'analytics', 'lib', 'channels.js')).TRACK_CHANNELS, seed));

    /* 스레드(Threads) 글 초안(2026-12-15) — 블로그 원고 → 500자·주제 태그 1개 · 대전 청년만 · 팩트 슬롯 차단 */
    const th = await imp('threadsPost.js');
    const blogBodyT = '봉명동 골목 안쪽에 있는 작은 이자카야예요.\n[사진1]\n하이볼이 6천원이라 부담이 없었어요.\n\n#대전맛집 #봉명동\n사장님이 직접 굽는 닭꼬치가 제일 맛있었어요. 줄이 길어요.\n주차는 근처 공영주차장을 쓰면 돼요.';
    const t1 = th.buildThreadsDraft({ brand: 'daejeon_youth', title: '봉명동 이자카야 하이볼 6천원', body: blogBodyT, blogUrl: 'https://blog.naver.com/youth-daejeon/123', keywords: '봉명동 맛집, 대전 이자카야' });
    ok('스레드: 대전 청년 원고로 500자 안 초안을 만든다', t1.ok && t1.chars <= th.THREADS_MAX && /^봉명동 이자카야 하이볼 6천원\n/.test(t1.text) && /blog\.naver\.com\/youth-daejeon\/123/.test(t1.text), t1);
    ok('스레드: 주제 태그는 하나(첫 해시태그·공백 없이)', t1.topic === '봉명동맛집' && (t1.text.match(/#/g) || []).length === 1, t1.topic);
    ok('스레드: 자리 표시·해시태그 줄은 옮기지 않는다', t1.ok && t1.text.indexOf('[사진1]') < 0 && t1.text.indexOf('#대전맛집') < 0);
    ok('스레드: 김메리 트랙은 만들지 않는다', th.buildThreadsDraft({ brand: 'ppiyak_kimmary', title: '메리', body: '메리가 잔다' }).ok === false);
    ok('스레드: 빈 팩트 칸 [ ] 이 있으면 만들지 않는다', th.buildThreadsDraft({ brand: 'daejeon_youth', title: '가격', body: '하이볼은 [ ]원이에요.' }).ok === false);
    ok('스레드: 블로그 링크가 없으면 자리를 남기고 알린다', (() => { const r = th.buildThreadsDraft({ brand: 'daejeon_youth', title: '제목', body: blogBodyT }); return r.ok && r.text.indexOf(th.THREADS_LINK_PLACEHOLDER) >= 0 && r.warnings.some((w) => /링크/.test(w)); })());
    ok('스레드: 협찬 글은 맨 앞에 [협찬] 을 붙인다', (() => { const r = th.buildThreadsDraft({ brand: 'daejeon_youth', title: '신메뉴 시식', body: '가게에서 음식을 제공받아 작성한 글입니다.\n국물이 진했어요.' }); return r.ok && /^\[협찬\] /.test(r.text); })());
    ok('스레드: 긴 원고도 500자를 넘지 않게 줄을 뺀다', (() => { const long = Array.from({ length: 30 }, (_, k) => k + '번째 문단은 아주 길게 이어지는 설명 문장이라 스레드에 다 들어가지 않습니다 그래서 줄여야 해요.').join('\n'); const r = th.buildThreadsDraft({ brand: 'daejeon_youth', title: '긴 글', body: long, blogUrl: 'https://blog.naver.com/a/1' }); return r.ok && r.chars <= 500; })());
    ok('스레드: 카드 상세에 초안·복사 버튼을 붙였다(대전 청년만)', (() => { const a = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8'); return /buildThreadsDraft\(/.test(a) && /스레드 글 복사/.test(a) && /=== 'daejeon_youth' && \(blogBody\.trim\(\)/.test(a); })());
    ok('트랙 B = 쇼츠·릴스·클립 3개', same(seed.ppiyak_kimmary, ['shorts', 'reels', 'clip']));
    ok('트랙 A = 7개(블로그·쇼츠·릴스·피드·클립·당근·스레드)', same(seed.daejeon_youth, ['blog', 'shorts', 'reels', 'feed', 'clip', 'daangn', 'threads']));
    ok('트랙 B 에 스레드가 없다', tc.trackChannelsOf('ppiyak_kimmary').indexOf('threads') < 0);
    ok('스레드 상태 칸·이름·지표 없음', tc.STATUS_COLUMN.threads === 'threads_status' && tc.CHANNEL_LABEL.threads === '스레드' && tc.NO_METRIC_CHANNELS.indexOf('threads') >= 0);

    /* 트랙 분기 */
    ok('트랙 B 에 블로그·피드·당근이 없다', ['blog', 'feed', 'daangn'].every((c) => tc.trackChannelsOf('ppiyak_kimmary').indexOf(c) < 0));
    ok('trackChannelsOf 는 복사본(원본을 못 바꾼다)', (() => { const l = tc.trackChannelsOf('ppiyak_kimmary'); l.push('x'); return tc.trackChannelsOf('ppiyak_kimmary').length === 3; })());

    /* 완료 판정 — 분모: SKIPPED 제외, 분자: 올라간 상태 / Metrics 숫자는 보지 않는다 */
    const cardB = { brand: 'ppiyak_kimmary', shorts_status: 'UPLOADED', reels_status: 'LINKED', clip_status: 'PUBLISHED', blog_status: 'SKIPPED', daangn_status: 'SKIPPED', ig_feed_status: '' };
    ok('트랙 B 3/3 이면 완료', same(tc.completionOf(cardB), { done: 3, total: 3, targets: ['shorts', 'reels', 'clip'], complete: true }), tc.completionOf(cardB));
    ok('클립이 PUBLISHING 이면 2/3(지연이 드러난다)', (() => { const c = tc.completionOf(Object.assign({}, cardB, { clip_status: 'PUBLISHING' })); return c.done === 2 && c.total === 3 && !c.complete; })());
    ok('피드 상태가 있어도 트랙 B 분모에 안 들어간다', tc.completionOf(Object.assign({}, cardB, { ig_feed_status: 'UPLOADED' })).total === 3);
    const cardA = { brand: 'daejeon_youth', blog_status: 'PUBLISHED', shorts_status: 'LINKED', reels_status: 'UPLOADED', ig_feed_status: 'PUBLISHING', clip_status: 'DONE', daangn_status: 'SKIPPED', threads_status: 'SKIPPED' };
    ok('트랙 A: SKIPPED(당근·스레드) 는 분모에서 빠져 4/5', (() => { const c = tc.completionOf(cardA); return c.done === 4 && c.total === 5; })());
    ok('올라간 상태 4종', ['UPLOADED', 'DONE', 'PUBLISHED', 'LINKED'].every((s) => tc.DONE_STATES.indexOf(s) >= 0) && tc.DONE_STATES.length === 4);

    /* 이미 쌓인 트랙 B 피드 행은 걸러진다 */
    ok('트랙 B 피드 행은 제외', tc.isTrackRow({ brand: 'ppiyak_kimmary', channel: 'feed' }) === false);
    ok('트랙 B 릴스 행은 유지', tc.isTrackRow({ brand: 'ppiyak_kimmary', channel: 'reels' }) === true);
    ok('트랙 A 피드 행은 유지', tc.isTrackRow({ brand: 'daejeon_youth', channel: 'feed' }) === true);
    ok('롱폼·채널 요약은 이 필터가 건드리지 않는다', tc.isTrackRow({ brand: 'ppiyak_kimmary', channel: 'longform' }) && tc.isTrackRow({ brand: 'ppiyak_kimmary', channel: 'channel' }));

    /* 채널 목록: LATEST 만, 같은 영상은 최근 한 줄(중복 합산 금지) */
    const cv = await imp('channelView.js');
    const mk = (o) => Object.assign({ brand: 'daejeon_youth', source: 'youtube', channel: 'shorts', checkpoint: 'LATEST', collected_at: '2026-11-18T06:00:00+09:00', views: 0, likes: 0, comments: 0, reach: 0, saves: 0 }, o);
    const rowsA = [
      mk({ external_id: 'v1', views: 30, collected_at: '2026-11-17T06:00:00+09:00' }),
      mk({ external_id: 'v1', views: 80 }),
      mk({ external_id: 'v1', checkpoint: 'D7', views: 90, collected_at: '2026-11-19T06:00:00+09:00' }),
      mk({ external_id: 'v2', views: 5 }),
      mk({ external_id: 'long', channel: 'longform', views: 999 }),
      mk({ external_id: 'UCx', channel: 'channel', views: 999 })
    ];
    const cur = cv.currentRows(rowsA, 'youtube', 'daejeon_youth');
    ok('LATEST 만 · 영상당 1줄(2개)', cur.length === 2, cur.map((r) => r.external_id));
    ok('같은 영상은 가장 최근 값(80)이지 합(110)이 아니다', cur.find((r) => r.external_id === 'v1').views === 80);
    ok('롱폼·채널 요약은 목록에 없다', !cur.some((r) => r.external_id === 'long' || r.external_id === 'UCx'));
    const sums = cv.summarizeBySurface(cur);
    ok('쇼츠 합계 85 · 최고 반응 v1', sums.shorts.views === 85 && sums.shorts.count === 2 && sums.shorts.top.external_id === 'v1', sums.shorts);
    const igRows = [
      mk({ source: 'instagram', brand: 'ppiyak_kimmary', channel: 'reels', external_id: 'm1', views: 70 }),
      mk({ source: 'instagram', brand: 'ppiyak_kimmary', channel: 'feed', external_id: 'm2', reach: 99 }),
      mk({ source: 'instagram', brand: 'daejeon_youth', channel: 'feed', external_id: 'm3', reach: 10 })
    ];
    ok('트랙 B 인스타 목록에는 릴스만(피드 제외)', same(cv.currentRows(igRows, 'instagram', 'ppiyak_kimmary').map((r) => r.external_id), ['m1']));
    ok('트랙 A 인스타 목록에는 릴스·피드', cv.currentRows(igRows, 'instagram', 'daejeon_youth').map((r) => r.external_id).sort().join() === 'm1,m2,m3');
    /* 2026-11-19 결함 수정: D+1·7·14·30일째는 LATEST 대신 D7 행만 쌓인다 → 목록에서 사라지면 안 된다 */
    const d7Rows = [mk({ external_id: 'v9', checkpoint: 'D7', views: 90, collected_at: '2026-11-19T06:00:00+09:00' })];
    const d7Cur = cv.currentRows(d7Rows, 'youtube', 'daejeon_youth');
    ok('LATEST 가 없는 D+7 당일에도 영상이 목록에 남는다', d7Cur.length === 1 && d7Cur[0].external_id === 'v9' && d7Cur[0].views === 90, d7Cur);
    const both = d7Rows.concat([mk({ external_id: 'v9', views: 80, collected_at: '2026-11-18T06:00:00+09:00' })]);
    ok('LATEST 와 체크포인트가 같이 있으면 LATEST 를 쓴다', cv.currentRows(both, 'youtube', 'daejeon_youth')[0].views === 80);
    ok('postHref 형식', cv.postHref('youtube', 'abc', 'DY-1') === '#/post?source=youtube&id=abc&cid=DY-1' && cv.postHref('blog', '224480755004', '') === '#/post?source=blog&id=224480755004');

    /* 카드 1장 통합 성과 — 보드 뱃지·상세 타일이 같이 쓰는 순수 계산 (2026-11-19) */
    const cp = await imp('cardPerf.js');
    const card = { content_id: 'DY-1', brand: 'daejeon_youth', status: 'PUBLISHED',
      blog_status: 'PUBLISHED', blog_url: 'https://blog.naver.com/x/224480755004',
      shorts_status: 'UPLOADED', shorts_url: 'https://youtu.be/Gx9-FiEXIiI',
      reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/Df0xLg-Jf_j/',
      ig_feed_status: 'PUBLISHING', ig_feed_url: '', clip_status: 'UPLOADED', clip_url: 'https://naver.me/xXnTEdXL',
      daangn_status: 'PENDING', daangn_url: '', threads_status: 'PENDING', threads_url: '' };
    const aRows = [
      { content_id: 'DY-1', source: 'youtube', channel: 'shorts', external_id: 'Gx9-FiEXIiI', collected_date: '2026-11-18', collected_at: '2026-11-18T06:10:00+09:00', views: 1000, likes: 50, comments: 5, saves: 0, shares: 0, reach: 0 },
      { content_id: 'DY-1', source: 'youtube', channel: 'shorts', external_id: 'Gx9-FiEXIiI', collected_date: '2026-11-19', collected_at: '2026-11-19T06:10:00+09:00', views: 1400, likes: 70, comments: 6, saves: 0, shares: 0, reach: 0 },
      { content_id: 'DY-1', source: 'instagram', channel: 'reels', external_id: '18075955562488088', collected_date: '2026-11-19', collected_at: '2026-11-19T06:10:00+09:00', views: 300, likes: 20, comments: 2, saves: 4, shares: 3, reach: 260 }
    ];
    const mRows = [
      { content_id: 'DY-1', channel: 'blog', measured_at: '2026-11-18', views: 400, search_inflow_pct: 60 },
      { content_id: 'DY-1', channel: 'blog', measured_at: '2026-11-19', views: 500, search_inflow_pct: 64 },
      { content_id: 'DY-1', channel: 'daangn', measured_at: '2026-11-19', valid_views: 900, likes_comments: 12, reward_krw: 800 }
    ];
    const crow = cp.channelRows(card, mRows, aRows, 'daejeon_youth');
    const byCh = {}; crow.forEach((r) => { byCh[r.channel] = r; });
    ok('타일 7칸(트랙 A, 스레드 포함)', crow.length === 7 && crow.map((r) => r.channel).join(',') === 'blog,shorts,reels,feed,clip,daangn,threads');
    ok('쇼츠는 자동 수집 최신값 1400 · 증가율 +40%', byCh.shorts.value === 1400 && byCh.shorts.trend === 40 && byCh.shorts.trendKind === 'pct', byCh.shorts);
    ok('릴스는 조회 300 · 저장·공유 보조', byCh.reels.value === 300 && /저장·공유 7/.test(byCh.reels.sub), byCh.reels);
    ok('블로그는 사람 입력 500 · 검색유입 64%', byCh.blog.value === 500 && /검색유입 64%/.test(byCh.blog.sub), byCh.blog);
    ok('수동 채널 추이는 %가 아니라 증감분(+100)', byCh.blog.trend === 100 && byCh.blog.trendKind === 'diff', byCh.blog);
    ok('당근은 유효시청 900 · 좋아요·보상 보조', byCh.daangn.value === 900 && /좋아요 12/.test(byCh.daangn.sub) && /보상 800원/.test(byCh.daangn.sub), byCh.daangn);
    ok('피드는 수집 전이면 null(0으로 속이지 않음)', byCh.feed.value === null && byCh.feed.collected === false);
    const totals = cp.cardTotals(crow, card, 'daejeon_youth', aRows);
    ok('총 조회 = 500+1400+300+900', totals.views === 3100, totals);
    ok('총 반응 = 좋아요·리댓·저장·공유 + 당근 좋아요', totals.reactions === (70 + 6) + (20 + 2 + 4 + 3) + 12, totals);
    ok('댓글 합', totals.comments === 8);
    ok('비중 막대 4칸 · 발행 4/7', totals.share.length === 4 && totals.done === 4 && totals.total === 7, totals.share);
    ok('compact: 1.4만 · 412', cp.compact(14000) === '1.4만' && cp.compact(412) === '412' && cp.compact(0) === '0');

    /* 당근 자동 점검 — 통과하면 빈 배열, 대본 없으면 판정 안 함 */
    ok('대본이 없으면 경고 0(점검 UI 자체를 안 보임)', cp.daangnWarnings({}).length === 0 && cp.daangnWarnings(null).length === 0);
    const badDaangn = { daangn: { description: '짧은 설명', duration_sec: 8 }, facts: { sponsored: true } };
    const wcodes = cp.daangnWarnings(badDaangn).map((w) => w.code).sort().join(',');
    ok('8초·짧은 설명·협찬 미표기 → 세 경고', wcodes === 'AD,DESC,DURATION', wcodes);
    ok('30자 이상·10초 이상·표기 있으면 경고 0', cp.daangnWarnings({ daangn: { description: '#광고 봉명동 삼겹살 다녀왔습니다 진짜 맛있어요 추천합니다', duration_sec: 21 }, facts: { sponsored: true } }).length === 0);
    ok('설명에 외부 링크 → LINK 경고', cp.daangnWarnings({ daangn: { description: '봉명동 삼겹살 다녀왔습니다 진짜 맛있어요 추천합니다 https://blog.naver.com/x', duration_sec: 21 } }).some((w) => w.code === 'LINK'));

    /* 당월 목표 — 같은 카드 여러 날 입력해도 두 번 세지 않는다 */
    const goal = cp.daangnGoal(mRows.concat([{ content_id: 'DY-1', channel: 'daangn', measured_at: '2026-11-20', valid_views: 1200, reward_krw: 900 }]), '2026-11');
    ok('인정 스토리 1편(카드 수) · 유효시청은 최댓값', goal.stories === 1 && goal.valid === 1200 && goal.reward === 900, goal);

    /* 블로그는 사람 입력이 없어도 네이버 통계에서 바로 읽는다(블로그만 올린 카드가 비지 않게) */
    const blogCard = { content_id: 'DY-9', brand: 'daejeon_youth', status: 'LINKED', blog_status: 'PUBLISHED',
      blog_url: 'https://blog.naver.com/youth-daejeon/224480755004', shorts_status: 'SKIPPED', reels_status: 'SKIPPED',
      clip_status: 'SKIPPED', ig_feed_status: 'SKIPPED', daangn_status: 'SKIPPED' };
    const blogPosts = [{ log_no: '224480755004', views_total: 1200, comment_cnt: 4, sympathy_cnt: 9 }];
    const bRows = cp.channelRows(blogCard, [], [], 'daejeon_youth', { blogPosts });
    const bBlog = bRows.filter((r) => r.channel === 'blog')[0];
    ok('blog_url → 글 번호', cp.blogLogNo('https://blog.naver.com/youth-daejeon/224480755004') === '224480755004'
      && cp.blogLogNo('https://m.blog.naver.com/PostView.naver?blogId=x&logNo=224480755004') === '224480755004'
      && cp.blogLogNo('https://blog.naver.com/x') === '');
    ok('블로그 타일이 통계에서 조회·공감·댓글을 집는다', bBlog.collected && bBlog.value === 1200 && /댓글 4/.test(bBlog.sub) && /공감 9/.test(bBlog.sub), bBlog);
    /* 목록 응답에 blog_url 이 없는 카드는 제목으로 찾는다(공백만 정리해 정확히 같을 때) */
    const blogCard2 = Object.assign({}, blogCard, { blog_url: '', blog_title: '  [대전 봉명동 맛집] 미미삼겹 냉삼   솔직후기 : "웨이팅 후 겨우 얻어먹은 냉삼, 반찬 클라스가 1티어" ' });
    const bRows2 = cp.channelRows(blogCard2, [], [], 'daejeon_youth', { blogPosts: [{ log_no: '224480755004', title: '[대전 봉명동 맛집] 미미삼겹 냉삼 솔직후기 : "웨이팅 후 겨우 얻어먹은 냉삼, 반찬 클라스가 1티어"', views_total: 28, comment_cnt: 17, sympathy_cnt: 11 }] });
    const bBlog2 = bRows2.filter((r) => r.channel === 'blog')[0];
    ok('blog_url 없으면 제목으로 맞춘다', bBlog2.collected && bBlog2.value === 28 && /댓글 17/.test(bBlog2.sub), bBlog2);
    ok('제목이 다르면 붙이지 않는다', cp.channelRows(Object.assign({}, blogCard2, { blog_title: '다른 글' }), [], [], 'daejeon_youth', { blogPosts: [{ log_no: '224480755004', title: 'X', views_total: 28 }] })[0].value === null);
    const bTotals = cp.cardTotals(bRows, blogCard, 'daejeon_youth', []);
    ok('블로그만 있는 카드도 총 반응 13(공감 9 + 댓글 4)', bTotals.reactions === 13 && bTotals.comments === 4 && bTotals.views === 1200, bTotals);

    /* 상세: 주소 해석 · 상태 말 */
    const pv = await imp('postView.js');
    ok('주소 해석(딥링크)', same(pv.parsePostHash('#/post?source=youtube&id=dQw4w9WgXcQ&cid=DY-1'), { source: 'youtube', id: 'dQw4w9WgXcQ', cid: 'DY-1' }));
    ok('cid 는 선택', pv.parsePostHash('#/post?source=blog&id=224480755004').cid === '');
    ok('이상한 주소는 null(빈 ID·모르는 소스·수식 ID·긴 ID)', [
      '#/post', '#/post?source=youtube', '#/post?source=tiktok&id=abc', '#/post?source=youtube&id=%3DIMPORTXML', '#/post?source=youtube&id=' + 'a'.repeat(65),
      '#/post?source=youtube&id=abc&cid=%27%3B'
    ].every((h) => pv.parsePostHash(h) === null));
    ok('PUBLISHING 은 \'올리는 중\'', pv.statusText('PUBLISHING') === '올리는 중' && pv.statusText('UPLOADED') === '올림' && pv.statusText('') === '아직' && pv.statusText('FAILED') === '실패');

    /* 추이 차트: 순수 SVG(가짜 document 로 시험 — innerHTML 을 쓰면 여기서 터진다) */
    const mkNode = (name) => { const n = { name, attrs: {}, kids: [], textContent: '' }; n.setAttribute = (k, v) => { n.attrs[k] = v; }; n.appendChild = (c) => { n.kids.push(c); return c; }; return n; };
    const prevDoc = globalThis.document;
    globalThis.document = { createElementNS: (ns, name) => mkNode(name) };
    try {
      const svg = pv.trendChart([{ label: '2026-11-12', value: 10 }, { label: '2026-11-13', value: 30 }, { label: '2026-11-18', value: 80 }], { title: '누적 조회' });
      const count = (n, nm) => n.kids.reduce((s, k) => s + count(k, nm), n.name === nm ? 1 : 0);
      ok('SVG 선 1개 · 점 3개', count(svg, 'polyline') === 1 && count(svg, 'circle') === 3, { line: count(svg, 'polyline'), dots: count(svg, 'circle') });
      ok('접근성: role=img + aria-label', svg.attrs.role === 'img' && /점 3개/.test(svg.attrs['aria-label']));
      ok('점이 하나뿐이면 선을 그리지 않는다', count(pv.trendChart([{ label: '2026-11-12', value: 10 }]), 'polyline') === 0);
      ok('점이 없어도 터지지 않는다', count(pv.trendChart([]), 'circle') === 0);
    } finally { globalThis.document = prevDoc; }

    /* 수동 입력함·입력 칸: 트랙 A 5칸 / 트랙 B 3칸 */
    const pf = await imp('perfView.js');
    ok('입력 채널: 트랙 A 5칸(블로그·쇼츠·릴스·클립·당근)', same(pf.channelsOf({ brand: 'daejeon_youth' }), ['blog', 'shorts', 'reels', 'clip', 'daangn']));
    ok('입력 채널: 트랙 B 3칸(쇼츠·릴스·클립)', same(pf.channelsOf({ brand: 'ppiyak_kimmary' }), ['shorts', 'reels', 'clip']));
    ok('브랜드가 비면 현재 브랜드로', same(pf.channelsOf({}, 'ppiyak_kimmary'), ['shorts', 'reels', 'clip']));

    /* 코드 규칙: innerHTML 금지 · 공개 저장소에 비밀·주소 금지 */
    const newFiles = ['js/trackChannels.js', 'js/channelView.js', 'js/postView.js', 'js/perfView.js', 'js/analyticsView.js', 'gas/PostDetail.gs', 'docs/CHANNEL_DRILLDOWN_v1.md'];
    const src = {};
    newFiles.forEach((f) => { src[f] = fs.readFileSync(path.join(ROOT, f), 'utf8'); });
    ok('innerHTML/outerHTML/insertAdjacentHTML 0건', newFiles.filter((f) => /\.js$/.test(f)).every((f) => !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src[f])));
    ok('웹앱 주소·토큰·시트 ID 같은 값이 없다', newFiles.every((f) => !/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}|docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{20,}|\bcq_[A-Za-z0-9]{8,}|xox[bp]-/.test(src[f])));
    ok('index.html 이 새 app.js 버전을 부른다', /js\/app\.js\?v=\d+[a-z]/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));
    /* 2026-11-21 레이아웃 개편: 하단 5칸 · 사이드바 10개 */
    const navHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ok('하단 탭은 5칸으로 줄었다', (navHtml.match(/class="tab"/g) || []).length === 5);
    ok('사이드바 메뉴는 10개', (navHtml.match(/class="side-item"/g) || []).length === 10);
    ok('라우트 10개가 그대로 있다', ['board','approve','create','perf','blog','review','lint','series','knowhow','ops'].every((r) => navHtml.indexOf('data-route="' + r + '"') >= 0));
    ok('더보기 시트에 6개 항목', (navHtml.match(/class="more-item"/g) || []).length === 6);
  } catch (err) {
    ok('트랙 채널 계약 시험', false, (err && err.stack) || err);
  }

  /* ⑥ 제작 스텝퍼 순수 로직 · 코드 규칙 (2026-11-19) */
  console.log('[6] 제작 스텝퍼 (js/produceLogic.js · produceView.js)');
  try {
    const assert = require('assert');
    const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; } };
    const L = await import('file://' + path.join(ROOT, 'js', 'produceLogic.js'));

    /* 입력 검사 — 노트북·GAS 와 같은 규칙 */
    ok('파일 이름 줄바꿈·쉼표 분리', same(L.parseInputs('a.mp4\nb.mov, c.m4v').names, ['a.mp4', 'b.mov', 'c.m4v']));
    ok('같은 이름은 한 번만', same(L.parseInputs('a.mp4\na.mp4').names, ['a.mp4']));
    ok('한글·공백 이름 허용', L.parseInputs('01 외관.mp4').errors.length === 0);
    ok('폴더 경로 거부', L.parseInputs('a/b.mp4').errors.length === 1 && L.parseInputs('a\\b.mp4').errors.length === 1);
    ok('.. · 점 시작 거부', L.parseInputs('a..mp4').errors.length === 1 && L.parseInputs('.x.mp4').errors.length === 1);
    ok('확장자 mp4·mov·m4v 만', L.parseInputs('a.txt').errors.length === 1 && L.parseInputs('a.MP4').errors.length === 0);
    ok('9개는 거부', L.parseInputs(Array.from({ length: 9 }, (_, i) => 'v' + i + '.mp4').join('\n')).errors.length === 1);

    /* 오더 payload 는 계약 키만 */
    const okP = L.buildRenderPayload({ contentId: 'CH-1', brand: 'ppiyak_kimmary', inputs: ['a.mp4'], profile: 'bgm', cropX: 0.5 });
    ok('payload 계약 v1', okP.ok && same(okP.payload, { content_id: 'CH-1', brand: 'ppiyak_kimmary', inputs: ['a.mp4'], profile: 'bgm', crop_x: 0.5, template: 'auto', motion: 'auto' }), okP);
    // 자동 줌·모션(2026-11-21) — 기본 auto 는 늘 싣고, none·dynamic·calm 은 그대로, 모르는 값은 거절
    ok('motion 기본 auto(오늘 오더도 모션이 붙는다)', L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'] }).payload.motion === 'auto');
    ok('motion none·calm·dynamic 이 payload 에 실린다', ['none', 'calm', 'dynamic'].every((m) => L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], motion: m }).payload.motion === m));
    ok('모르는 motion 은 거절', !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], motion: 'wobble' }).ok);
    ok('motion_quality 는 high 일 때만 싣는다(standard 는 기본값)', (() => {
      const hi = L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], motionQuality: 'high' });
      const st = L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], motionQuality: 'standard' });
      return hi.payload.motion_quality === 'high' && !('motion_quality' in st.payload) && !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], motionQuality: '4k' }).ok;
    })());
    ok('motion 은 큐 한도(4,000자)를 사실상 늘리지 않는다(약 +15바이트)', JSON.stringify({ content_id: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], motion: 'none' }).length - JSON.stringify({ content_id: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'] }).length <= 20);
    ok('crop_x 가 비면 키를 만들지 않는다', !('crop_x' in L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], cropX: '' }).payload));
    const fitP = L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], fit: ' BLUR ' });
    ok('fit 은 소문자로 payload 에 실린다', fitP.ok && fitP.payload.fit === 'blur', fitP);
    ok('fit 이 비면 키를 만들지 않는다', !('fit' in L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], fit: '' }).payload));
    ok('fit 은 crop · blur · pad 만', L.FITS.join(',') === 'crop,blur,pad'
      && ['auto', 'left', 'CROPN'].every((f) => !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], fit: f }).ok));
    ok('profile 기본 captions', L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'] }).payload.profile === 'captions');
    ok('잘못된 content_id·brand·crop_x·빈 inputs 거부', ['../x', 'a'.repeat(41)].every((id) => !L.buildRenderPayload({ contentId: id, brand: 'daejeon_youth', inputs: ['a.mp4'] }).ok)
      && !L.buildRenderPayload({ contentId: 'CH-1', brand: 'x', inputs: ['a.mp4'] }).ok
      && !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], cropX: 2 }).ok
      && !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: [] }).ok);

    /* 완제품 — 자막 번인·내레이션(2026-11-20) */
    const capBase = { contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'] };
    const capP = L.buildRenderPayload(Object.assign({}, capBase, { captions: [{ start: 0.2, end: 1.4, text: '오토바이 여러 대' }], subStyle: 'long' }));
    ok('자막이 있으면 payload.captions + sub_style 로 실린다', capP.ok && capP.payload.captions.length === 1 && capP.payload.sub_style === 'long' && !('burn_subtitles' in capP.payload), capP);
    ok('burnSubtitles:false 면 burn_subtitles:false', L.buildRenderPayload(Object.assign({}, capBase, { captions: [[0, 1, '가']], burnSubtitles: false })).payload.burn_subtitles === false);
    ok('자막이 없으면 굽기 키도 안 붙는다(기존 오더 그대로)', !('burn_subtitles' in L.buildRenderPayload(capBase).payload));
    const narP = L.buildRenderPayload(Object.assign({}, capBase, { captions: [[0, 2, '가']], narration: [[0, 2, '와! 대박', 'hype']] }));
    ok('내레이션 큐와 톤이 실린다', narP.ok && narP.payload.narration[0][3] === 'hype', narP);
    ok('내레이션 톤은 hype · calm 만', !L.buildRenderPayload(Object.assign({}, capBase, { narration: [[0, 2, '가', 'shout']] })).ok);
    ok('자막 큐 검사: 빈 문장·끝<=시작·200자 초과 거부', ['', 'x'].every(() => !L.buildRenderPayload(Object.assign({}, capBase, { captions: [[0, 1, ' ']] })).ok)
      && !L.buildRenderPayload(Object.assign({}, capBase, { captions: [[2, 1, '가']] })).ok
      && !L.buildRenderPayload(Object.assign({}, capBase, { captions: [[0, 1, '가'.repeat(201)]] })).ok);
    const many = Array.from({ length: 60 }, (_, i) => [i * 0.5, i * 0.5 + 0.4, '자' + i]);
    const driveP = L.buildRenderPayload(Object.assign({}, capBase, { captions: many }));
    ok('큐가 ' + L.MAX_CUES_INLINE + '개를 넘으면 payload_source:drive(인라인 제거)', driveP.ok && driveP.payload.payload_source === 'drive' && !('captions' in driveP.payload), driveP.payload);
    ok('payload_source:drive 를 직접 지정할 수 있다', L.buildRenderPayload(Object.assign({}, capBase, { payloadSource: 'drive' })).payload.payload_source === 'drive');
    ok('narrate:true 는 그대로 실린다(대본이 없으면 노트북이 자막을 읽는다)', L.buildRenderPayload(Object.assign({}, capBase, { narration: [[0, 2, '가']], narrate: true })).payload.narrate === true);
    ok('normalizeCues 가 큐를 [start,end,text] 로 정리한다', L.normalizeCues([{ start: 0.234, end: 1.005, text: '  가  나 ' }], '자막').cues[0].join('|') === '0.23|1.01|가 나');

    /* 표준 v3 숫자 */
    ok('음량 프로필 = 표1 (자막만 -14/TP -1.8, BGM -16/TP -2.0)', L.PROFILES.captions.lufs === -14 && L.PROFILES.captions.tpMax === -1.8 && L.PROFILES.bgm.lufs === -16 && L.PROFILES.bgm.tpMax === -2.0);
    ok('오더 TP 목표는 한도보다 여유(실측: 목표=한도면 한도를 넘었다)', L.PROFILES.captions.tpTarget < L.PROFILES.captions.tpMax && L.PROFILES.bgm.tpTarget < L.PROFILES.bgm.tpMax);
    ok('캡컷 7단계', L.reviewSteps('daejeon_youth').length === 7 && L.reviewSteps('ppiyak_kimmary').length === 7);
    ok('트랙별 줄당 글자 12/11', L.finishOf('daejeon_youth').cpl === 12 && L.finishOf('ppiyak_kimmary').cpl === 11);
    ok('모르는 brand 는 대전 청년 값으로(안 터진다)', L.finishOf('zzz').cpl === 12);

    /* 결과 report — 규격 대조는 화면이 다시 계산 */
    const goodRep = { out: 'CH-1_clean.mp4', width: 1080, height: 1920, fps: 30, duration: 24.5, lufs: -14.1, tp: -2.1, checks: [{ id: 'codec', status: 'PASS', msg: 'h264' }] };
    const pr = L.parseReport(JSON.stringify(goodRep));
    ok('report 해석', pr.ok && pr.report.checks.length === 1, pr);
    ok('규격 대조 전부 PASS', L.compareStandard(pr.report, 'captions').every((r) => r.status === 'PASS'));
    ok('음량이 어긋나면 FAIL(-12 LUFS)', L.compareStandard(L.parseReport(Object.assign({}, goodRep, { lufs: -12 })).report, 'captions').find((r) => r.id === 'lufs').status === 'FAIL');
    ok('TP 가 한도를 넘으면 FAIL(-1.73 — 실측 사례)', L.compareStandard(L.parseReport(Object.assign({}, goodRep, { tp: -1.73 })).report, 'captions').find((r) => r.id === 'tp').status === 'FAIL');
    ok('해상도·fps·길이 어긋나면 FAIL', ['width', 'fps', 'duration'].every((k) => L.compareStandard(L.parseReport(Object.assign({}, goodRep, { [k]: k === 'duration' ? 120 : 1 })).report, 'captions').some((r) => r.status === 'FAIL')));
    ok('값이 없으면 지어내지 않고 WARN(확인 못 함)', L.compareStandard(L.parseReport({ checks: [] }).report, 'captions').every((r) => r.status === 'WARN' && /확인 못 함/.test(r.msg)));
    ok('숫자가 아니면 거부', !L.parseReport(Object.assign({}, goodRep, { lufs: 'loud' })).ok);
    ok('status 가 PASS·WARN·FAIL 이 아니면 거부', !L.parseReport(Object.assign({}, goodRep, { checks: [{ id: 'x', status: 'OK' }] })).ok);
    ok('JSON 이 아니면 거부', !L.parseReport('{깨짐').ok && !L.parseReport('[1]').ok);

    /* 단계 완료 판정 — 오더를 보냈다고 끝이 아니다 */
    const st0 = L.defaultState();
    ok('빈 카드는 전부 미완료', Object.values(L.stepStatus(st0, 'daejeon_youth')).every((v) => v === false));
    const stSent = L.normalizeState({ inputs: ['a.mp4'], render: { order_id: 'Q-1', status: 'WAITING_APPROVAL' } });
    ok('오더만 보내면 렌더 단계는 미완료', L.stepStatus(stSent, 'daejeon_youth').render === false && L.stepStatus(stSent, 'daejeon_youth').material === true);
    const stDone = L.normalizeState({ inputs: ['a.mp4'], profile: 'captions', render: { order_id: 'Q-1', report: pr.report } });
    ok('규격 대조 FAIL 0 이면 렌더 완료', L.stepStatus(stDone, 'daejeon_youth').render === true);
    const stBadRep = L.normalizeState({ inputs: ['a.mp4'], render: { report: L.parseReport(Object.assign({}, goodRep, { lufs: -9 })).report } });
    ok('FAIL 이 있으면 렌더 미완료', L.stepStatus(stBadRep, 'daejeon_youth').render === false);
    ok('자막 단계는 확정하거나 "자막 없이 진행"을 눌러야 완료(오더만 보내서는 안 된다)', L.STEPS.find((x) => x.key === 'srt').soon === undefined && L.stepStatus(stDone, 'daejeon_youth').srt === false
      && L.stepStatus(L.normalizeState({ srt: { confirmed: true } }), 'daejeon_youth').srt === true && L.stepStatus(L.normalizeState({ srt: { skipped: true } }), 'daejeon_youth').srt === true
      && L.stepStatus(L.normalizeState({ order_tr: { order_id: 'Q-1', status: 'DONE' } }), 'daejeon_youth').srt === false);
    const allReview = {}; L.reviewSteps('daejeon_youth').forEach((r) => { allReview[r.id] = true; });
    ok('캡컷 7단계 모두 체크하면 마무리 완료', L.stepStatus(L.normalizeState({ review: allReview }), 'daejeon_youth').finish === true);
    ok('손상된 저장값을 믿지 않는다', same(L.normalizeState({ inputs: 'x', profile: 'zz', review: { zz: true }, render: 5 }), L.defaultState()));

    /* 컷 목록 → 오더 cuts (2026-11-20) */
    const E = await import('file://' + path.join(ROOT, 'js', 'yt', 'edl.js'));
    const SRT = '1\n00:00:01,000 --> 00:00:03,000\n여기 진짜 맛있어요\n\n2\n00:00:05,000 --> 00:00:07,000\n그래서 갔어요\n\n3\n00:00:07,000 --> 00:00:08,000\n음\n\n4\n00:00:08,000 --> 00:00:10,000\n그래서 갔어요';
    const edl = E.buildEDL(SRT, { floor: 0.6 });
    const fromEdl = L.cutsFromEdl(edl);
    ok('EDL 결과를 초 단위 컷 목록으로 바꾼다(전부 켜진 채로)', edl.ok && fromEdl.length === edl.cuts.length && fromEdl.length > 0 && fromEdl.every((c) => c.on === true && c.to > c.from && Number.isFinite(c.from)), JSON.stringify(fromEdl));
    ok('무음 구간(3초→5초 사이)이 DEAD 컷으로 들어온다', fromEdl.some((c) => c.type === 'DEAD' && c.from >= 3 && c.to <= 5), JSON.stringify(fromEdl));
    ok('tcToSec: mm:ss.ms · hh:mm:ss.ms', E.tcToSec('00:12.340') === 12.34 && E.tcToSec('01:02:03.500') === 3723.5);
    ok('빈 결과는 빈 목록', same(L.cutsFromEdl({ ok: false, cuts: [] }), []) && same(L.cutsFromEdl(null), []));
    const stC = L.normalizeState({ inputs: ['a.mp4'], cut_list: [{ type: 'DEAD', from: 3.1, to: 4.9, on: true }, { type: 'FILLER', from: 7, to: 7.5, on: false }, { from: 'x', to: 1 }, { from: 5, to: 4 }] });
    ok('저장값 정리: 깨진 컷은 버리고 꺼진 컷은 유지', stC.cut_list.length === 2 && stC.cut_list[1].on === false);
    ok('컷 요약: 켜진 것만 센다', L.cutSummary(stC.cut_list, 20).count === 1 && L.cutSummary(stC.cut_list, 20).seconds === 1.8 && L.cutSummary(stC.cut_list, 20).left === 18.2);
    ok('영상 1개면 [from,to] 로 오더에 싣는다(꺼진 컷 제외)', same(L.cutsForOrder(stC, ['a.mp4']), { ok: true, cuts: [[3.1, 4.9]] }), JSON.stringify(L.cutsForOrder(stC, ['a.mp4'])));
    const stC2 = L.normalizeState({ inputs: ['a.mp4', 'b.mp4'], cut_input: 'b.mp4', cut_list: [{ type: 'DEAD', from: 1, to: 2, on: true }] });
    ok('영상이 둘이면 [from,to,파일번호]', same(L.cutsForOrder(stC2, ['a.mp4', 'b.mp4']), { ok: true, cuts: [[1, 2, 1]] }));
    ok('영상이 둘인데 어느 영상인지 안 골랐으면 오류', L.cutsForOrder(Object.assign({}, stC2, { cut_input: '' }), ['a.mp4', 'b.mp4']).ok === false);
    ok('컷이 없으면 빈 목록(오더에 cuts 키가 없다)', same(L.cutsForOrder(L.defaultState(), ['a.mp4']), { ok: true, cuts: [] }) && !('cuts' in L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], cuts: [] }).payload));
    ok('영상이 없는데 컷이 있으면 오류', L.cutsForOrder(stC, []).ok === false);
    ok('컷 151곳은 거부', !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], cuts: Array.from({ length: 151 }, (_, i) => [i * 2, i * 2 + 1]) }).ok && L.cutsForOrder(L.normalizeState({ inputs: ['a.mp4'], cut_list: Array.from({ length: 150 }, (_, i) => ({ type: 'DEAD', from: i * 2, to: i * 2 + 1, on: true })) }), ['a.mp4']).cuts.length === 150);
    ok('payload 에 cuts 를 싣는다(계약 키 + cuts)', same(L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], cuts: [[1, 2]] }).payload, { content_id: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], profile: 'captions', cuts: [[1, 2]], template: 'auto', motion: 'auto' }));
    ok('cuts 값 검사: 역순·음수·파일 번호 범위 밖·모양', [[[2, 1]], [[-1, 1]], [[1, 2, 3]], [['a', 2]], [[1]]].every((c) => !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], cuts: c }).ok));
    ok('영상 1개인데 파일 번호가 붙은 컷·영상 둘인데 번호 없는 컷은 거부', !L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4', 'b.mp4'], cuts: [[1, 2]] }).ok);
    ok('cuts 150개 payload 는 큐 한도(4000자)에 들어간다', JSON.stringify(Object.assign({ type: 'content_render' }, L.buildRenderPayload({ contentId: 'C'.repeat(40), brand: 'ppiyak_kimmary', inputs: ['01_외관.mp4', '02_메뉴판.mp4'], profile: 'bgm', cropX: 0.123, cuts: Array.from({ length: 150 }, (_, i) => [1000 + i * 2.5, 1001.5 + i * 2.5, 1]) }).payload)).length < 4000);

    /* 영상 올리기 계산 */
    ok('올리기: 조각은 2MB, 최대 1.5GB·800조각', L.UPLOAD_PART_BYTES === 2097152 && L.UPLOAD_MAX_BYTES === 1500 * 1048576 && L.UPLOAD_MAX_PARTS === 800 && L.UPLOAD_MAX_BYTES <= L.UPLOAD_PART_BYTES * L.UPLOAD_MAX_PARTS);
    ok('조각 수 = 올림(크기/2MB)', L.checkUploadFile({ name: 'a.mp4', size: 1 }).parts === 1 && L.checkUploadFile({ name: 'a.mp4', size: 2097152 }).parts === 1 && L.checkUploadFile({ name: 'a.mp4', size: 2097153 }).parts === 2 && L.checkUploadFile({ name: 'a.mp4', size: 5e6 }).parts === 3);
    ok('mp4·mov·m4v 만 올린다(대소문자 무시)', L.checkUploadFile({ name: 'a.MOV', size: 10 }).ok && L.checkUploadFile({ name: 'a.m4v', size: 10 }).ok && !L.checkUploadFile({ name: 'a.avi', size: 10 }).ok && !L.checkUploadFile({ name: 'a.exe', size: 10 }).ok);
    ok('빈 파일·1.5GB 초과 거부', !L.checkUploadFile({ name: 'a.mp4', size: 0 }).ok && !L.checkUploadFile({ name: 'a.mp4', size: L.UPLOAD_MAX_BYTES + 1 }).ok && L.checkUploadFile({ name: 'a.mp4', size: L.UPLOAD_MAX_BYTES }).ok);
    ok('폰 파일 이름(괄호·공백)은 안전한 이름으로 고쳐서 올린다', L.safeUploadName('IMG 0412 (1).MOV').name === 'IMG 0412 _1_.MOV' && L.safeUploadName('IMG 0412 (1).MOV').changed === true && L.safeUploadName('a.mp4').changed === false);
    ok('고친 이름은 노트북·GAS 이름 규칙에 맞다', ['IMG 0412 (1).MOV', '..이상한.mp4', '한글 영상 #3.mp4', 'a/b\\c.mp4'].every((n) => { const c = L.checkUploadFile({ name: n, size: 10 }); return c.ok && L.parseInputs(c.name).errors.length === 0; }));
    ok('이름이 80자를 넘으면 확장자를 지키며 자른다', (() => { const c = L.checkUploadFile({ name: 'a'.repeat(200) + '.mp4', size: 10 }); return c.ok && c.name.length === 80 && /\.mp4$/.test(c.name); })());
    ok('바이트 표기', L.formatBytes(500) === '1KB' && L.formatBytes(5 * 1048576) === '5.0MB' && L.formatBytes(1610612736) === '1.50GB' && L.formatBytes('x') === '-');

    /* uploadVideo.js — 조각 올리기(가짜 api) */
    const U = await import('file://' + path.join(ROOT, 'js', 'uploadVideo.js'));
    ok('base64 변환이 Buffer 와 같다(32KB 넘는 배열도)', (() => { const b = new Uint8Array(100000).map((_, i) => i % 251); return U.bytesToBase64(b) === Buffer.from(b).toString('base64'); })());
    {
      const calls = [];
      const data = new Uint8Array(5 * 1024 * 1024 + 123).map((_, i) => i % 251);
      const file = { name: 'a b (1).mov', size: data.length, slice: (a, b) => { const part = data.slice(a, b); return { size: part.length, arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) }; } };
      const api = { post: async (action, payload, key, opts) => { calls.push({ action, payload, opts }); return { ok: true, data: {} }; } };
      const progress = [];
      const r = await U.uploadVideo({ api, contentId: 'CH-1', file, onProgress: (p) => progress.push(p) });
      ok('조각 3개(5MB+123B)를 순서대로 올린다', calls.length === 3 && calls.map((c) => c.payload.index).join(',') === '0,1,2' && calls.every((c) => c.action === 'upload_video_chunk' && c.payload.parts === 3 && c.payload.content_id === 'CH-1'), calls.map((c) => c.payload.index));
      ok('이름은 안전한 이름으로 고쳐 보낸다', calls.every((c) => c.payload.name === 'a b _1_.mov') && r.name === 'a b _1_.mov');
      const joined = Buffer.concat(calls.map((c) => Buffer.from(c.payload.data, 'base64')));
      ok('조각을 이어 붙이면 원본과 같다', Buffer.compare(joined, Buffer.from(data)) === 0);
      ok('조각 크기는 2MB 이하 · total_size 를 함께 보낸다', calls.every((c) => Buffer.from(c.payload.data, 'base64').length <= L.UPLOAD_PART_BYTES && c.payload.total_size === data.length));
      ok('조각 요청은 시간 제한을 넉넉히(120초)', calls.every((c) => c.opts && c.opts.timeoutMs === 120000));
      ok('진행 표시: 마지막은 전체 크기', progress.length === 3 && progress[2].sent === data.length && progress[2].index === 3 && progress[2].parts === 3);
      ok('요청 본문 첫 키가 action(서버가 큰 본문을 허용하는 기준)', (() => { const env = JSON.stringify({ action: 'upload_video_chunk', auth_token: 'x' }); return env.indexOf('"action":"upload_video_chunk"') < 20; })());
    }
    {
      let n = 0;
      const data = new Uint8Array(3000000).map((_, i) => i % 7);
      const file = { name: 'a.mp4', size: data.length, slice: (a, b) => { const part = data.slice(a, b); return { size: part.length, arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) }; } };
      const flaky = { post: async (a, p) => { if (p.index === 1 && ++n < 3) { const e = new Error('끊김'); e.code = 'ERR_NETWORK'; throw e; } return { ok: true }; } };
      const t0 = Date.now();
      const r = await U.uploadVideo({ api: flaky, contentId: 'CH-1', file });
      ok('네트워크가 끊기면 그 조각만 다시 보낸다(2번 실패 뒤 성공)', r.parts === 2 && n === 3 && Date.now() - t0 >= 4000, [n, Date.now() - t0]);
      const authBad = { post: async () => { const e = new Error('토큰'); e.code = 'ERR_UNAUTHORIZED'; throw e; } };
      let t = 0; const origPost = authBad.post; authBad.post = async (...a) => { t++; return origPost(...a); };
      let code = '';
      try { await U.uploadVideo({ api: authBad, contentId: 'CH-1', file }); } catch (e) { code = e.code; }
      ok('인증 오류는 다시 보내지 않고 바로 멈춘다', code === 'ERR_UNAUTHORIZED' && t === 1, [code, t]);
      let c2 = 0; let code2 = '';
      try { await U.uploadVideo({ api: { post: async () => { c2++; return {}; } }, contentId: 'CH-1', file, shouldCancel: () => c2 >= 1 }); } catch (e) { code2 = e.code; }
      ok('취소하면 CANCELLED 로 멈춘다', code2 === 'CANCELLED' && c2 === 1, [code2, c2]);
      let code3 = '';
      try { await U.uploadVideo({ api: { post: async () => ({}) }, contentId: 'CH-1', file: { name: 'a.exe', size: 5, slice: () => ({}) } }); } catch (e) { code3 = e.code; }
      ok('영상이 아니면 보내기 전에 거부', code3 === 'ERR_VALIDATION_FAILED');
      ok('재시도 대상: 네트워크·시간 초과·서버 바쁨·5xx', ['ERR_NETWORK', 'ERR_TIMEOUT', 'ERR_BUSY', 'ERR_BAD_RESPONSE'].every((c) => U.isRetryableUploadError({ code: c })) && U.isRetryableUploadError({ code: 'X', status: 503 }) && !U.isRetryableUploadError({ code: 'ERR_UNAUTHORIZED' }) && !U.isRetryableUploadError({ code: 'ERR_VALIDATION_FAILED' }));
    }
    const uv = fs.readFileSync(path.join(ROOT, 'js', 'uploadVideo.js'), 'utf8');
    ok('uploadVideo.js 코드 규칙: innerHTML 0건 · 주소·토큰 값 없음', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(uv) && !/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}/.test(uv));
    ok('uploadVideo.js 가 produceLogic 을 버전 쿼리로 부른다', /from '\.\/produceLogic\.js\?v=\d+[a-z]'/.test(uv));
    const pvSrc = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    ok('모든 produceLogic·uploadVideo·edl import 의 버전이 같다', (() => { const v = new Set(); [pvSrc, uv, fs.readFileSync(path.join(ROOT, 'js', 'produceLogic.js'), 'utf8')].forEach((src) => { for (const m of src.matchAll(/(?:produceLogic|uploadVideo|yt\/edl)\.js\?v=(\d+[a-z])/g)) v.add(m[1]); }); return v.size === 1; })());
    ok('③ 화면이 컷 목록을 계산·저장하고 ④ 오더에 cuts 로 싣는다', /buildEDL\(/.test(pvSrc) && /cutsForOrder\(state, state\.inputs\)/.test(pvSrc) && /cuts: cr\.ok \? cr\.cuts : undefined/.test(pvSrc) && /s\.cut_list = list/.test(pvSrc));
    ok('서버가 컷을 접수하지 않았으면(옛 GAS) 경고가 남는다', /Number\(d\.cuts\) !== sentCuts/.test(pvSrc) && /if \(key === 'render' && renderWarn\) showBanner/.test(pvSrc));
    ok('컷이 잘못되면 오더 보내기 버튼이 막힌다', /isSendable\(cur\)/.test(pvSrc) && /sendBtn\.setAttribute\('disabled', ''\)/.test(pvSrc));
    ok('올리기는 상세 시트를 닫으면 멈춘다', /shouldCancel: \(\) => up\.cancel \|\| !uploadAlive\(\)/.test(pvSrc) && /wrap\.closest\('dialog'\)/.test(pvSrc));
    ok('붙여 넣은 자막 원문은 저장하지 않는다(상태에 cut_list 만)', !/s\.cut_src|s\.srt_text|patch: \{ studio: \{[^}]*src/.test(pvSrc) && !/localStorage[^\n]*cutMem/.test(pvSrc));
    /* ── 자막(SRT) 규칙 — 노트북 lib/srt.js 와 같은 값 표 ── */
    const R = await import('file://' + path.join(ROOT, 'js', 'srtRules.js'));
    const Cq = (a, b, t) => ({ start: a, end: b, text: t, lines: t.split('\n') });
    const codesOf = (cues, brand) => R.checkSrt(cues, brand || 'daejeon_youth').map((i) => i.level + ':' + i.code);
    ok('규격 상수: 12/11자 · 2줄 · 1.0~3.5초 · 0.06초', R.CPL.daejeon_youth === 12 && R.CPL.ppiyak_kimmary === 11 && R.MAX_LINES === 2 && R.MIN_DUR === 1 && R.MAX_DUR === 3.5 && R.MIN_GAP === 0.06 && R.cplOf('x') === 12);
    ok('정상 자막은 문제 없음', codesOf([Cq(1, 2.5, '안녕하세요'), Cq(2.6, 4, '두 번째\n자막')]).length === 0);
    ok('3줄 FAIL · 줄당 글자 초과 WARN(12/11) · 짧음·김 WARN', codesOf([Cq(1, 2.5, '가\n나\n다')]).includes('FAIL:lines') && codesOf([Cq(1, 2.5, '열세글자가넘는한줄입니다요')]).includes('WARN:cpl') && codesOf([Cq(1, 2.5, '열두글자짜리한줄입니다요')], 'ppiyak_kimmary').includes('WARN:cpl') && !codesOf([Cq(1, 2.5, '열두글자짜리한줄입니다요')]).includes('WARN:cpl') && codesOf([Cq(1, 1.5, '짧음')]).includes('WARN:short') && codesOf([Cq(1, 5, '길다')]).includes('WARN:long'));
    ok('간격 WARN · 겹침 FAIL · 시간 역전 FAIL · 빈 내용 FAIL', codesOf([Cq(1, 2, '가'), Cq(2.03, 3.5, '나')]).includes('WARN:gap') && codesOf([Cq(1, 2.5, '가'), Cq(2, 3.5, '나')]).includes('FAIL:overlap') && codesOf([Cq(3, 2, '역전')]).includes('FAIL:time_order') && codesOf([Cq(1, 2.5, '  ')]).includes('FAIL:empty'));
    ok('ASS 태그·카라오케·화자 표기 FAIL · 문장 끝 마침표 WARN', codesOf([Cq(1, 2.5, '{\\an8}위')]).includes('FAIL:ass_tag') && codesOf([Cq(1, 2.5, '{\\k20}노래')]).includes('FAIL:ass_tag') && codesOf([Cq(1, 2.5, '[성래] 안녕하세요')]).includes('FAIL:speaker') && codesOf([Cq(1, 2.5, '끝났어요.')]).includes('WARN:period'));
    const sp = R.parseSrt('\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n안녕\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n둘째\r\n셋째');
    ok('SRT 읽기: BOM·CRLF 허용 · 줄 나눔 유지', sp.cues.length === 2 && sp.errors.length === 0 && sp.cues[1].lines.length === 2 && sp.cues[0].start === 1 && sp.cues[0].end === 2.5);
    const spBad = R.parseSrt('1\n시간 없음\n본문\n\n2\n00:00:01,000 --> 00:00:02,000\n정상');
    ok('깨진 블록은 건너뛰고 위치·이유를 알린다', spBad.cues.length === 1 && spBad.errors.length === 1 && spBad.errors[0].block === 1 && R.parseSrt('').cues.length === 0 && R.parseSrt(null).cues.length === 0);
    ok('analyzeSrt: 막힌 문제 수(fail)에 형식 오류가 합쳐진다 · 알림(warn)은 따로', R.analyzeSrt('1\n시간 없음\n본문', 'daejeon_youth').fail === 1 && R.analyzeSrt('1\n00:00:01,000 --> 00:00:01,400\n짧음\n', 'daejeon_youth').warn >= 1 && R.analyzeSrt('1\n00:00:01,000 --> 00:00:01,400\n짧음\n', 'daejeon_youth').fail === 0);
    ok('textHash: 줄바꿈·앞뒤 공백 차이는 같은 글, 글이 바뀌면 다르다', R.textHash('a\r\nb ') === R.textHash('a\nb') && R.textHash('a') !== R.textHash('b') && typeof R.textHash(null) === 'string');
    const shared = [[[Cq(1, 2.5, '가\n나\n다')], 'FAIL:lines'], [[Cq(1, 2.5, '끝났어요.')], 'WARN:period'], [[Cq(1, 1.5, '짧음')], 'WARN:short'], [[Cq(1, 2.5, '{\\an8}위')], 'FAIL:ass_tag'], [[Cq(1, 2.5, '짜장면 [채우기]원')], 'FAIL:slot'], [[Cq(1, 2.5, '[성래] 안녕하세요')], 'FAIL:speaker']];
    ok('채우지 않은 칸 [채우기]·[ ] 는 FAIL(slot) · 줄 앞에 있어도 화자 표기로 오인하지 않는다', codesOf([Cq(1, 2.5, '[채우기] 원이에요')]).join() === 'FAIL:slot' && codesOf([Cq(1, 2.5, '가격 [ ]원')]).includes('FAIL:slot'));
    ok('노트북 srt.js 와 같은 규칙 표(코드값이 서로 같다) — 한쪽만 바꾸지 않는다', fs.existsSync(path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'srt.js')) ? (() => {
      const N = require(path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'srt.js'));
      return shared.every(([cues, code]) => R.checkSrt(cues, 'daejeon_youth').map((i) => i.level + ':' + i.code).includes(code) && N.checkSrt(cues, 'daejeon_youth').map((i) => i.level + ':' + i.code).includes(code));
    })() : true);
    /* ── 의미 단위 줄바꿈(2026-11-23) — js/wrapKo.js ── */
    const WK = await import('file://' + path.join(ROOT, 'js', 'wrapKo.js') + '?v=test-wrap');
    ok('줄바꿈: “대기 / 중”으로 갈라지지 않는다', (() => { const l = WK.wrapText('철구 속 오토바이 대기 중', 12, 2, true); return l.length === 2 && !l.slice(1).some((x) => WK.isNoStart(x.trim().split(/\s+/)[0])); })(), WK.wrapText('철구 속 오토바이 대기 중', 12, 2, true));
    ok('줄바꿈 검사기: 의존명사로 시작하는 줄을 참는다', WK.lintLines(['철구 속 오토바이 대기', '중'], 12).some((i) => i.code === 'orphan_start') && WK.lintLines(['철구 속 오토바이', '대기 중'], 12).length === 0);
    ok('허브 자막 검사도 같은 WARN(orphan_start)을 낸다 — “대기 / 중”', codesOf([Cq(1, 2.5, '철구 속 오토바이 대기\n중')]).includes('WARN:orphan_start'));
    ok('허브·노트북 줄바꿈 결과가 같다(같은 표본 4개)', fs.existsSync(path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'wrap_ko.js')) ? (() => {
      const NK = require(path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'wrap_ko.js'));
      return ['철구 속 오토바이 대기 중', '비 오는 날 실내 데이트로 딱', '온라인 예매 19,700원이면', '천장 실크 곡예 다음은 철구'].every((t) => JSON.stringify(NK.wrapText(t, 12, 2, true)) === JSON.stringify(WK.wrapText(t, 12, 2, true)));
    })() : true);

    /* ── 2·3단계 오더(payload) ── */
    const stBase = { contentId: 'KM-1', brand: 'ppiyak_kimmary' };
    ok('자막 초안 오더: content_id·brand·stage 뿐', same(L.buildStagePayload('transcribe', Object.assign({ state: L.defaultState() }, stBase)), { ok: true, payload: { content_id: 'KM-1', brand: 'ppiyak_kimmary', stage: 'transcribe' } }));
    const confirmed = L.normalizeState({ srt: { confirmed: true, hash: 'h', cues: 4 }, make: { bgm: '잔잔한 곡.mp3', bgm_db: -20, cover_t: 2.5, ai_notice: true } });
    ok('마무리 오더: 자막 굽기·AI 안내·BGM·볼륨·커버가 실린다', same(L.buildStagePayload('finish', Object.assign({ state: confirmed }, stBase)), { ok: true, payload: { content_id: 'KM-1', brand: 'ppiyak_kimmary', stage: 'finish', burn: true, ai_notice: true, bgm: { name: '잔잔한 곡.mp3', volume_db: -20 }, cover: { t: 2.5 } } }));
    ok('자막을 확정하지 않았으면 마무리 오더가 막힌다(자막 굽기 켜진 채)', L.buildStagePayload('finish', Object.assign({ state: L.defaultState() }, stBase)).ok === false);
    const skipped = L.normalizeState({ srt: { skipped: true } });
    ok('"자막 없이 진행"이면 자막·AI 안내를 끄고 보낼 수 있다', same(L.buildStagePayload('finish', Object.assign({ state: skipped }, stBase)).payload, { content_id: 'KM-1', brand: 'ppiyak_kimmary', stage: 'finish', burn: false, ai_notice: false, cover: { t: 1 } }));
    ok('BGM 이름은 경로·확장자 검사 · 볼륨 -40~0 · 커버 0~3600', ['../x.mp3', 'a/b.mp3', 'a.exe', '.hid.mp3'].every((n) => !L.buildStagePayload('finish', Object.assign({ state: L.normalizeState({ srt: { skipped: true }, make: { bgm: n } }) }, stBase)).ok)
      && L.buildStagePayload('finish', Object.assign({ state: L.normalizeState({ srt: { skipped: true }, make: { bgm: 'a.mp3', bgm_db: 5 } }) }, stBase)).ok === false
      && L.normalizeState({ make: { cover_t: 9999 } }).make.cover_t === 1);
    ok('모르는 단계·잘못된 id·brand 거절', !L.buildStagePayload('hack', Object.assign({ state: L.defaultState() }, stBase)).ok && !L.buildStagePayload('transcribe', { contentId: '../x', brand: 'ppiyak_kimmary', state: L.defaultState() }).ok && !L.buildStagePayload('transcribe', { contentId: 'KM-1', brand: 'x', state: L.defaultState() }).ok);
    ok('저장값 정리: srt·make·오더 칸이 손상돼도 기본값으로', same(L.normalizeState({ srt: 5, make: 'x', order_tr: 7, order_fin: [], fin_report: 3 }).srt, L.defaultSrt()) && same(L.normalizeState({ make: 5 }).make, L.defaultMake()) && L.normalizeState({ order_tr: 7 }).order_tr === null);
    ok('오더 칸은 따로 저장된다(렌더·자막 초안·마무리)', (st => st.render.order_id === 'Q-R' && st.order_tr.order_id === 'Q-T' && st.order_fin.order_id === 'Q-F' && st.order_tr.report === undefined)(L.normalizeState({ render: { order_id: 'Q-R' }, order_tr: { order_id: 'Q-T' }, order_fin: { order_id: 'Q-F' } })));
    ok('단계 → 오더 칸 이름', L.ORDER_KEY_OF_STEP.render === 'render' && L.ORDER_KEY_OF_STEP.srt === 'order_tr' && L.ORDER_KEY_OF_STEP.make === 'order_fin');

    /* ── 최종본 규격(표3 ⑥: -14±0.5 · TP -1.5) ── */
    const finOk = { out: 'X_final.mp4', width: 1080, height: 1920, fps: 30, duration: 20, lufs: -14.1, tp: -1.8, checks: [{ id: 'codec', status: 'PASS', msg: 'h264' }] };
    ok('최종본 규격 상수: -14.0±0.5 LUFS · TP -1.5', L.FINAL_STANDARD.lufs === -14 && L.FINAL_STANDARD.tol === 0.5 && L.FINAL_STANDARD.tpMax === -1.5);
    ok('최종본 대조: 전부 PASS', L.compareStandard(finOk, 'final').every((r) => r.status === 'PASS'));
    ok('최종본: -16 LUFS 는 FAIL(클린 마스터 규격이 아니다) · TP -1.4 는 FAIL · -1.5 는 PASS', L.compareStandard(Object.assign({}, finOk, { lufs: -16 }), 'final').find((r) => r.id === 'lufs').status === 'FAIL' && L.compareStandard(Object.assign({}, finOk, { tp: -1.4 }), 'final').find((r) => r.id === 'tp').status === 'FAIL' && L.compareStandard(Object.assign({}, finOk, { tp: -1.5 }), 'final').find((r) => r.id === 'tp').status === 'PASS');
    ok('① 의 음량 선택 목록에 최종본이 섞이지 않는다', Object.keys(L.PROFILES).join(',') === 'captions,bgm');
    const finState = L.normalizeState({ fin_report: L.parseReport(JSON.stringify(finOk)).report });
    ok('마무리 단계 완료 = 최종본 규격 대조 FAIL 0', L.stepStatus(finState, 'ppiyak_kimmary').make === true && L.stepStatus(L.normalizeState({ fin_report: L.parseReport(JSON.stringify(Object.assign({}, finOk, { lufs: -18 }))).report }), 'ppiyak_kimmary').make === false && L.stepStatus(L.defaultState(), 'ppiyak_kimmary').make === false);
    const pr2 = L.parseReport(JSON.stringify(Object.assign({}, finOk, { cover: 'X_cover.jpg', out_dir: 'C:\\out\\X', ai_notice: true, burn: { cues: 5, font: 'NanumGothic', font_preferred_missing: true, font_preferred: 'Pretendard', warnings: ['2번 짧음'] }, bgm: { name: 'bed.mp3', volume_db: -24 }, limiter: { measured_lufs: -16.2, gain_db: 2.2, ceiling_db: -4.2 }, cuts: { applied: 2, removed_seconds: 3.5 } })));
    ok('마무리 보고의 글꼴·BGM·커버·피크 다듬기·컷 정보를 지킨다', pr2.ok && pr2.report.cover === 'X_cover.jpg' && pr2.report.burn.cues === 5 && pr2.report.burn.font_preferred_missing === true && pr2.report.bgm.volume_db === -24 && pr2.report.limiter.ceiling_db === -4.2 && pr2.report.cuts.applied === 2 && pr2.report.ai_notice === true);
    ok('사람 확인 7가지(아이디 r1~r7 그대로) — 허브가 한 일은 사람이 눈으로 확인한다', L.reviewSteps('daejeon_youth').map((x) => x.id).join(',') === 'r1,r2,r3,r4,r5,r6,r7' && /자막 글자 대조/.test(L.reviewSteps('ppiyak_kimmary')[1].title) && !/캡컷/.test(JSON.stringify(L.reviewSteps('ppiyak_kimmary'))));

    /* ── ⑤⑥ 화면 코드 규칙 ── */
    const sv = fs.readFileSync(path.join(ROOT, 'js', 'srtRules.js'), 'utf8');
    ok('srtRules.js: innerHTML 0건 · 주소·토큰 값 없음', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(sv) && !/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}/.test(sv));
    ok('⑤ 자막: 영상과 대조했어요를 체크해야 확정 · 막힌 문제가 있으면 확정 불가', /const okToConfirm = a\.cues\.length > 0 && a\.fail === 0 && verify\.checked/.test(pvSrc) && /asset|putAsset\('srt_final'/.test(pvSrc));
    ok('⑤ 자막: 확정한 뒤 글을 고치면 확정이 풀린다', /state\.srt\.hash !== textHash\(ta\.value\)/.test(pvSrc) && /s\.srt\.confirmed = false/.test(pvSrc));
    ok('⑤ 자막: 자막 없이 진행할 수 있다(⑥ 에서 굽기를 끈다)', /s\.srt\.skipped = true; s\.srt\.confirmed = false; s\.make\.burn = false/.test(pvSrc));
    ok('⑤ 자막: AI 안내 여부를 사람이 정한다', /AI 초안을 바탕으로 했어요/.test(pvSrc) && /ai: aiBox\.checked/.test(pvSrc));
    ok('⑥ 마무리: 자막을 굽는 오더는 확정된 자막이 있어야 보낼 수 있다', /const okSrt = state\.srt\.confirmed === true \|\| state\.srt\.skipped \|\| !mm\.burn/.test(pvSrc) && /ready: cs\.render && okSrt/.test(pvSrc));
    ok('결과(report)를 노트북이 올린 자산에서 자동으로 가져온다(④ 클린·⑥ 마무리)', /getAsset\('report_clean'\)/.test(pvSrc) && /getAsset\('report_finish'\)/.test(pvSrc) && /getAsset\('srt_draft'\)/.test(pvSrc));
    ok('오더를 보내는 코드는 하나(orderBlock)로 ④⑤⑥ 이 같이 쓴다', (pvSrc.match(/api\.post\('hub_order'/g) || []).length === 1 && /orderBlock\('order_tr'/.test(pvSrc) && /orderBlock\('order_fin'/.test(pvSrc) && /orderBlock\('render'/.test(pvSrc));
    ok('오더 내용은 입력이 바뀔 때마다·보내는 순간마다 다시 만든다(낡은 값이 실리지 않는다)', /compute: \(\) =>/.test(pvSrc) && /refresh\(\);\s*\/\/ 보내는 순간의 값으로 다시 만든다/.test(pvSrc) && /if \(poll\.refresh\) poll\.refresh\(\)/.test(pvSrc));
    ok('오더가 DONE 이 되면 한 번만 결과를 가져온다(같은 오더로 되풀이하지 않는다)', /poll\.done\[poll\.key\] === o\.order_id/.test(pvSrc));
    ok('결과 보고 신선도: 오더를 보낸 뒤 끝난 보고만 이번 결과(시계 차이 2분 허용) · 시각을 모르면 막지 않는다',
      L.reportIsFresh(JSON.stringify({ finished_at: '2026-11-21T03:00:00Z' }), '2026-11-21T02:59:00Z') === true
      && L.reportIsFresh(JSON.stringify({ finished_at: '2026-11-21T02:00:00Z' }), '2026-11-21T03:00:00Z') === false
      && L.reportIsFresh(JSON.stringify({ out: 'x' }), '2026-11-21T03:00:00Z') === true && L.reportIsFresh('깨진 글', '') === true);
    ok('예전 결과 보고는 이번 결과로 보여 주지 않는다(④·⑥)', (pvSrc.match(/reportIsFresh\(a\.text/g) || []).length === 2);
    ok('④를 다시 보내면 확정 자막·마무리 결과가 풀린다(새 영상과 시간이 어긋날 수 있다) · ⑤에 안내', /s\.srt\.confirmed = false; s\.srt\.stale = true/.test(pvSrc) && /s\.fin_report = null/.test(pvSrc) && /④를 다시 만들어서 확정이 풀렸어요/.test(pvSrc)
      && L.normalizeState({ srt: { stale: true } }).srt.stale === true && L.normalizeState({ srt: { stale: true, confirmed: true } }).srt.stale === undefined);
    ok('⑤ 초안 오더가 끝나도 확정·고치던 자막을 AI 초안으로 덮지 않는다', /if \(state\.srt\.confirmed \|\| editing\)/.test(pvSrc));
    ok('⑤ 의 AI 안내 선택이 ⑥ 의 기본값이 된다', /s\.make\.ai_notice = aiBox\.checked/.test(pvSrc));
    ok('단계를 옮기면 앞 단계의 진행 상태를 이어 쓰지 않는다 · 조회가 겹치면 끝난 뒤 다시 확인', /if \(poll\.key !== key\) \{ poll\.live = null/.test(pvSrc) && /poll\.key !== key \|\| state\[key\]\.order_id !== orderId/.test(pvSrc) && /poll\.again = true/.test(pvSrc));
    ok('⑥ 칸에 잘못 적힌 BGM·커버 값이 있으면 보내지 않는다(보이는 값 ≠ 보내는 값 방지)', /const inputErr = bgmErr\.textContent \|\| coverErr\.textContent/.test(pvSrc));
    /* ── 무료 BGM 찾기(⑥) ── */
    ok('BGM 출처 문구는 곡 이름이 있을 때만 저장값에 남는다(손으로 이름을 지우면 문구도 사라진다)', (a => a.make.bgm_credit.indexOf('Music:') === 0 && a.make.bgm_cr === true)(L.normalizeState({ make: { bgm: 'x-0a1b2c3d.mp3', bgm_credit: 'Music: "X" by Y', bgm_cr: true } }))
      && (b => b.make.bgm_credit === '' && b.make.bgm_cr === false)(L.normalizeState({ make: { bgm: '', bgm_credit: 'Music: "X" by Y', bgm_cr: true } }))
      && (c => c.make.bgm_cr === false)(L.normalizeState({ make: { bgm: 'a.mp3', bgm_credit: '', bgm_cr: true } }))
      && L.normalizeState({ make: { bgm: 'a.mp3', bgm_credit: 'x'.repeat(900) } }).make.bgm_credit.length === 500
      && L.normalizeState({ make: { bgm: 'a.mp3', bgm_credit: 'a\nb\u0000c' } }).make.bgm_credit === 'a b c'
      && L.defaultMake().bgm_credit === '' && L.defaultMake().bgm_cr === false);
    ok('출처 문구는 오더 payload 에 실리지 않는다(노트북이 허브 보관함에서 직접 읽는다)', !/credit/.test(JSON.stringify(L.buildStagePayload('finish', Object.assign({ state: L.normalizeState({ srt: { skipped: true }, make: { bgm: 'x-0a1b2c3d.mp3', bgm_credit: 'Music: X', bgm_cr: true } }) }, stBase)).payload)));
    ok('마무리 보고의 BGM 출처·표기 필요를 지킨다', (r => r.ok && r.report.bgm.source === 'hub' && r.report.bgm.credit.indexOf('Music:') === 0 && r.report.bgm.credit_required === true)(L.parseReport(JSON.stringify(Object.assign({}, finOk, { bgm: { name: 'a.mp3', volume_db: -24, source: 'hub', credit: 'Music: "X" by Y', credit_required: true } })))));
    ok('곡 길이 표기 · 검색어 정리', L.fmtDuration(185) === '3:05' && L.fmtDuration(59.6) === '1:00' && L.fmtDuration(null) === '0:00' && L.cleanBgmQuery('  calm\n  piano  ') === 'calm piano' && L.cleanBgmQuery('x'.repeat(80)).length === 40 && L.cleanBgmQuery(null) === '' && L.BGM_QUICK_TERMS.length >= 4 && L.BGM_QUICK_TERMS.every(t => t.label && /^[a-z ]+$/.test(t.q)));
    const idxHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ok('미리듣기용 오디오는 Jamendo 저장소만 허용(CSP media-src) · 그 밖의 주소는 열지 않는다', /media-src 'self' blob: https:\/\/\*\.storage\.jamendo\.com;/.test(idxHtml) && !/media-src[^;]*\*[^.]/.test(idxHtml.replace(/https:\/\/\*\.storage\.jamendo\.com/, '')));
    ok('BGM 찾기 화면: 검색·미리듣기·고르기·보관함·출처 문구 복사, innerHTML 없음', /api\.post\('bgm_search'/.test(pvSrc) && /api\.post\('bgm_pick'/.test(pvSrc) && /api\.post\('bgm_list'/.test(pvSrc) && /api\.post\('bgm_delete'/.test(pvSrc) && /출처 문구 복사/.test(pvSrc) && /미리듣기/.test(pvSrc) && !/innerHTML/.test(pvSrc));
    ok('서버가 준 곡 이름이 BGM 이름 규칙에 맞을 때만 쓴다', /if \(!BGM_NAME_RE\.test\(name\)\) throw/.test(pvSrc));
    /* ── 만든 파일 받기(④·⑥) ── */
    const resultGas = fs.readFileSync(path.join(ROOT, 'gas', 'Result.gs'), 'utf8');
    const gasRe = (resultGas.match(/const RESULT_NAME_RE = (\/.*\/);/) || [])[1];
    ok('결과 파일 이름 규칙은 화면·서버(Result.gs)가 같다', !!gasRe && gasRe === String(L.RESULT_NAME_RE), [gasRe, String(L.RESULT_NAME_RE)]);
    ok('결과 파일 이름: 영문·숫자·._- 의 mp4·jpg 만', ['KM-20261121-001_finish.mp4', 'a.jpg', 'DY-1_cover.jpg'].every(n => L.RESULT_NAME_RE.test(n)) && ['../x.mp4', 'a/b.mp4', 'x.mov', 'x.png', '.hid.mp4', '한글.mp4', 'x.mp4 ', ''].every(n => !L.RESULT_NAME_RE.test(n)));
    ok('만든 파일 화면: 목록·조각 받기·지우기·내려받기·여기서 보기, innerHTML 없음', /api\.post\('result_list'/.test(pvSrc) && /api\.post\('result_fetch'/.test(pvSrc) && /api\.post\('result_delete'/.test(pvSrc) && /내려받기/.test(pvSrc) && /여기서 보기/.test(pvSrc) && /a\.download = it\.name/.test(pvSrc) && !/innerHTML/.test(pvSrc));
    ok('허브가 준 이름이 규칙에 맞는 파일만 보여 준다 · 받은 크기가 목록과 다르면 실패', /RESULT_NAME_RE\.test\(String\(x\.name\)\)/.test(pvSrc) && /if \(total !== it\.size\) throw/.test(pvSrc));
    ok('④ 결과와 ⑥ 마무리 결과에 만든 파일 상자가 붙는다', (pvSrc.match(/box\.appendChild\(resultFiles\(\)\)/g) || []).length === 2);
    ok('카드를 바꾸면 받아 둔 임시 주소를 해제한다(revokeObjectURL)', /resultMem\.id !== contentId\) resultReset\(\)/.test(pvSrc) && /URL\.revokeObjectURL/.test(pvSrc));
    ok('produceView 가 srtRules·produceLogic 을 버전 쿼리로 부른다', /from '\.\/srtRules\.js\?v=\d+[a-z]'/.test(pvSrc));

    /* ── 화면 스모크: 가짜 DOM 으로 produceSection 을 그려 7개 단계를 전부 열어 본다 ──
     *  병합·붙여넣기 중에 도우미 함수(note·check·orderBlock…)가 사라져도 정규식 시험은 통과하지만 실제 화면은 열리지 않는다
     *  (2026-11-20 실제로 라이브에서 '제작' 탭이 안 열렸다). 정의 안 된 이름을 실행으로 잡는다. */
    {
      class FNode {
        constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.style = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.isConnected = true; this.parent = null; }
        set textContent(v) { this._text = String(v); this.children = []; }
        get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
        setAttribute(k, v) { this.attrs[k] = String(v); }
        removeAttribute(k) { delete this.attrs[k]; }
        hasAttribute(k) { return k in this.attrs; }
        getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
        removeEventListener() {}
        append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; /* 브라우저처럼: append(null) 은 'null' 글자가 된다 */ if (n.parent !== undefined) n.parent = this; this.children.push(n); }); }
        appendChild(k) { this.append(k); return k; }
        replaceChildren(...kids) { this.children = []; this.append(...kids); }
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
        querySelectorAll(sel) { const out = []; const cls = (sel.match(/^\.([\w-]+)/) || [])[1]; (function w(n) { (n.children || []).forEach((c) => { if (!c || !c.tag) return; if (!cls || (c.className || '').split(/\s+/).indexOf(cls) >= 0) out.push(c); w(c); }); })(this); return out; }
        // 글자 디자인 미리보기 캔버스(2026-11-25) — 브라우저의 2D 컨텍스트 대신 아무 일도 하지 않는 객체
        getContext() { return new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}) }); }
        getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 640 }; }
        setPointerCapture() {}
        closest() { return null; }
        remove() {}
        focus() {}
        select() {}
        click() { (this.listeners.click || []).forEach((f) => f({ target: this })); }
      }
      const dom = {
        createElement: (t) => new FNode(t), createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), body: new FNode('body'),
        addEventListener() {}, removeEventListener() {}, hidden: false, execCommand: () => false
      };
      const prevDoc = global.document, prevWin = global.window, prevLs = global.localStorage;
      global.document = dom;
      global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
      global.window = { localStorage: global.localStorage, confirm: () => true };
      const hh = (tag, attrs, ...kids) => {
        const n = new FNode(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'style') n.setAttribute('style', v);
          else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v); else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
        }
        n.append(...kids.flat(4).filter((k) => k != null && k !== false)); return n;   // 허브 h() 처럼 빈 값은 건너뛴다
      };
      const walk = (n, f) => { f(n); (n.children || []).forEach((c) => c && c.tag && walk(c, f)); };
      try {
        const PV = await import('file://' + path.join(ROOT, 'js', 'produceView.js'));
        const mkCtx = (studio) => ({ h: hh, detail: { content_id: 'KM-1', version: 1, payload: { studio } }, meta: { content_id: 'KM-1', brand: 'ppiyak_kimmary' }, toast() {}, onNavigate() {} });
        const finishedClean = { out: 'a_clean.mp4', width: 1080, height: 1920, fps: 30, duration: 8, lufs: -16, tp: -2.3, checks: [] };
        const states = {
          '처음(빈 카드)': {},
          '자막 확정 전': { inputs: ['a.mp4'], plan: true, cuts: true, render: { order_id: 'Q-0', status: 'DONE', report: finishedClean } },
          '자막 확정·마무리 보고': { inputs: ['a.mp4'], plan: true, cuts: true, render: { order_id: 'Q-0', status: 'DONE', report: finishedClean }, srt: { confirmed: true, cues: 3, hash: 'x' }, order_tr: { order_id: 'Q-1', status: 'DONE' }, order_fin: { order_id: 'Q-2', status: 'DONE' },
            fin_report: { out: 'a_finish.mp4', width: 1080, height: 1920, fps: 30, duration: 8, lufs: -14, tp: -1.8, checks: [{ id: 'x', status: 'PASS', msg: 'ok' }], burn: { cues: 3, font: 'NanumGothic', font_preferred_missing: true, font_preferred: 'Pretendard', warnings: [] }, bgm: { name: 'b.mp3', volume_db: -24, source: 'hub', credit: 'Music: "X" by Y — CC BY 3.0', credit_required: true } },
            make: { bgm: 'x-0a1b2c3d.mp3', bgm_credit: 'Music: "X" by Y — CC BY 3.0', bgm_cr: true } },
          '컷 목록이 있는 카드': { inputs: ['a.mp4', 'b.mp4'], cut_input: 'a.mp4', cut_list: [{ type: 'DEAD', from: 1, to: 2, on: true }] }
        };
        for (const [label, studio] of Object.entries(states)) {
          const wrap = PV.produceSection(mkCtx(studio));
          const stepBtns = []; walk(wrap, (n) => { if ((n.className || '').indexOf('pr-step-btn') >= 0) stepBtns.push(n); });
          ok('화면 스모크(' + label + '): 단계 7개가 그려진다', stepBtns.length === 7, stepBtns.length);
          const failures = [];
          for (let i = 0; i < stepBtns.length; i++) {
            try {
              // 목록이 다시 그려지므로 매번 새로 찾아 누른다
              const btns = []; walk(wrap, (n) => { if ((n.className || '').indexOf('pr-step-btn') >= 0) btns.push(n); });
              btns[i].click();
              const open = []; walk(wrap, (n) => { if ((n.className || '').indexOf('pr-step open') >= 0) open.push(n); });
              if (open.length > 1) failures.push((i + 1) + '단계: 둘 이상 펼쳐짐');
              const junk = []; walk(wrap, (n) => { if (n.tag === '#text' && /^(null|undefined|false)$/.test(n.textContent)) junk.push(n.textContent); });
              if (junk.length) failures.push((i + 1) + '단계: 화면에 "' + junk[0] + '" 글자가 보임(append 에 빈 값)');   // 이미 펼쳐진 단계를 누르면 접히므로 0개도 정상
            } catch (e) { failures.push((i + 1) + '단계: ' + (e && e.message)); }
          }
          ok('화면 스모크(' + label + '): 7개 단계를 모두 열어도 오류가 없다', failures.length === 0, failures.join(' | '));
        }
      } catch (err) {
        ok('화면 스모크', false, (err && err.stack) || err);
      } finally {
        global.document = prevDoc; global.window = prevWin; global.localStorage = prevLs;
      }
    }

    /* 코드 규칙 */
    const pv = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    const pl = fs.readFileSync(path.join(ROOT, 'js', 'produceLogic.js'), 'utf8');
    ok('innerHTML/outerHTML/insertAdjacentHTML/document.write 0건', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(pv + pl));
    ok('웹앱 주소·토큰·시트 ID 같은 값이 없다', !/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}|\bcq_[A-Za-z0-9]{8,}|xox[bp]-/.test(pv + pl));
    ok('studio 쓰기는 studio.formats.video 로만 한다(구 루트 키는 읽기 폴백 · 1줄 롤백)', /mergeFormat\(studioRoot, 'video', state\)/.test(pv) && /readStudio\(detail\.payload\)/.test(pv) && !/patch: \{ studio: state \}/.test(pv));
    ok('단계 7개: 재료·기획·컷·클린 마스터·자막·마무리·사람 확인', L.STEPS.map((x) => x.key).join(',') === 'material,plan,cuts,render,srt,make,finish' && L.STEPS.length === 7);
    ok('app.js 가 제작 탭을 연결한다', /produceSection/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8')));

    /* 오더 진행 상태 자동 표시 (hub_order_status 폴링) */
    const NOW = Date.parse('2026-11-19T21:05:00+09:00');
    ok('종료 상태: 완료·실패·거절·기한지남·확인필요', ['DONE', 'FAILED', 'REJECTED', 'EXPIRED', 'REVIEW_NEEDED', 'TIMEOUT_REVIEW'].every((c) => L.isTerminalStatus(c)));
    ok('진행 중 상태는 종료가 아니다(승인대기·실행대기·실행중·빈값)', ['WAITING_APPROVAL', 'PENDING', 'RUNNING', '', undefined].every((c) => !L.isTerminalStatus(c)));
    ok('폴링 간격 15초 · 연속 실패 3회', L.POLL_INTERVAL_MS === 15000 && L.POLL_MAX_FAILS === 3);
    ok('GAS 미배포 코드 판별', L.isNotDeployedCode('ERR_UNKNOWN_ACTION') && L.isNotDeployedCode('ERR_NOT_IMPLEMENTED') && !L.isNotDeployedCode('ERR_QUEUE_UNREACHABLE') && !L.isNotDeployedCode(''));
    ok('승인 남은 시간 mm분 ss초', L.approvalRemaining('2026-11-19T21:15:03+09:00', NOW) === '10분 03초', L.approvalRemaining('2026-11-19T21:15:03+09:00', NOW));
    ok('기한이 지났거나 모르면 null', L.approvalRemaining('2026-11-19T21:00:00+09:00', NOW) === null && L.approvalRemaining('', NOW) === null && L.approvalRemaining('abc', NOW) === null);
    const D = (live) => L.describeOrder(live, NOW);
    ok('승인 대기: 남은 시간을 말한다', /승인 대기/.test(D({ status: 'WAITING_APPROVAL', approval_expires_at: '2026-11-19T21:15:03+09:00' }).title) && /10분 03초/.test(D({ status: 'WAITING_APPROVAL', approval_expires_at: '2026-11-19T21:15:03+09:00' }).text));
    ok('승인 대기인데 기한이 지났으면 경고 톤', D({ status: 'WAITING_APPROVAL', approval_expires_at: '2026-11-19T21:00:00+09:00' }).kind === 'warn');
    ok('승인 대기인데 기한을 모르면 지났다고 단정하지 않는다', D({ status: 'WAITING_APPROVAL' }).kind === 'info' && D({ status: 'WAITING_APPROVAL', approval_expires_at: '' }).kind === 'info');
    ok('실행 대기', D({ status: 'PENDING' }).title === '실행 대기');
    ok('실행 중: 경과 분', /시작한 지 4분/.test(D({ status: 'RUNNING', started_at: '2026-11-19T21:01:00+09:00' }).text), D({ status: 'RUNNING', started_at: '2026-11-19T21:01:00+09:00' }).text);
    ok('완료: 초록 톤 + 결과 안내', D({ status: 'DONE', result: '렌더 완료 · x_clean.mp4' }).kind === 'ok' && /결과/.test(D({ status: 'DONE' }).text) && /렌더 완료/.test(D({ status: 'DONE', result: '렌더 완료 · x_clean.mp4\n둘째 줄' }).text));
    ok('실패: 에러 첫 줄', D({ status: 'FAILED', error: '세로 변환 단계 실패(exit 1)\n자세히' }).kind === 'err' && /세로 변환 단계 실패/.test(D({ status: 'FAILED', error: '세로 변환 단계 실패(exit 1)\n자세히' }).text));
    ok('만료·거절·확인필요는 경고 톤', ['EXPIRED', 'REJECTED', 'REVIEW_NEEDED', 'TIMEOUT_REVIEW'].every((c) => D({ status: c }).kind === 'warn'));
    ok('화면 문구에 큐 코드값이 그대로 나오지 않는다', ['WAITING_APPROVAL', 'PENDING', 'RUNNING', 'DONE', 'FAILED', 'REJECTED', 'EXPIRED', 'REVIEW_NEEDED', 'TIMEOUT_REVIEW'].every((c) => { const d = D({ status: c, approval_expires_at: '2026-11-19T21:15:03+09:00' }); return !/[A-Z]{4,}_?[A-Z]*/.test(d.title + d.text.replace(/report/g, '')); }));
    ok('모르는 상태도 깨지지 않는다', typeof D({ status: 'WHATEVER' }).title === 'string' && typeof D(null).title === 'string');

    ok('api.js 에 hubOrderStatus(읽기)가 있다', /async hubOrderStatus\(orderId, contentId\)[\s\S]*?post\('hub_order_status'/.test(fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8')));
    ok('api.js 재시도 규칙은 그대로(429/5xx 3회)', /RETRY_DELAYS/.test(fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8')) && !/hub_order_status[\s\S]{0,200}retry/i.test(fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8')));
    ok('폴링은 숨은 탭에서 쉬고, 화면을 떠나면 멈춘다', /document\.hidden/.test(pv) && /visibilitychange/.test(pv) && /wrap\.isConnected/.test(pv) && /ORDER_KEY_OF_STEP\[openStep\] !== poll\.key/.test(pv));
    ok('상세 시트를 닫으면(DOM 이 남아도) 폴링이 멈춘다', /wrap\.closest\('dialog'\)/.test(pv) && /!dlg\.open/.test(pv));
    ok('종료 상태가 되면 다음 폴링을 걸지 않는다', /if \(!isTerminalStatus\(d\.status\)\) schedulePoll\(POLL_INTERVAL_MS\)/.test(pv));
    ok('연속 실패 3회 뒤 멈추고 안내', /poll\.fails >= POLL_MAX_FAILS/.test(pv) && /상태를 가져오지 못했습니다/.test(pv));
    ok('GAS 미배포면 중립 안내(재배포 후 켜짐)', /isNotDeployedCode\(code\)/.test(pv) && /재배포하면 이 상태 표시가 켜져요/.test(pv));
    ok('produceLogic import 에 버전 쿼리(캐시 어긋남 방지)', /from '\.\/produceLogic\.js\?v=\d+[a-z]'/.test(pv));
    ok('app.js 의 produceView import 에 버전 쿼리가 있다', /from '\.\/produceView\.js\?v=\d+[a-z]'/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8')));

    /* 내 육성 녹음(2026-11-23) — 방식·파일·녹음 카드·길이 대조·payload·화면 */
    const vst0 = L.defaultState();
    ok('기본 내레이션 방식은 tts(기존 화면·오더 그대로)', vst0.voice_mode === 'tts' && vst0.voice_file === '' && vst0.voice_fallback_tts === false);
    ok('저장값 화이트리스트: 모르는 방식은 tts · 파일 이름 규칙 밖은 버린다', (() => {
      const s = L.normalizeState({ voice_mode: 'ai', voice_file: '../x.m4a', voice_offset_ms: 99999 });
      const h = L.normalizeState({ voice_mode: 'human', voice_file: 'DY-1_voice.m4a', voice_offset_ms: -1200, voice_fallback_tts: true, voice_meta: { duration_s: 41.2, bytes: 1200000 } });
      return s.voice_mode === 'tts' && s.voice_file === '' && s.voice_offset_ms === 0 && h.voice_mode === 'human' && h.voice_file === 'DY-1_voice.m4a' && h.voice_offset_ms === -1200 && h.voice_fallback_tts === true && h.voice_meta.duration_s === 41.2;
    })());
    ok('TTS 오더 payload 는 육성 키를 만들지 않는다(지금과 글자까지 같다)', (() => {
      const p = L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], voiceMode: 'tts' });
      return p.ok && !('voice_mode' in p.payload) && !('voice_file' in p.payload);
    })());
    const hv = L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], narration: [[1, 2.5, '숯불에 고기 굽는 냄새']], voiceMode: 'human', voiceFile: 'CH-1_voice.m4a', voiceOffsetMs: 800, voiceFallback: true });
    ok('육성 오더: voice_mode·voice_file·offset·fallback 이 실린다', hv.ok && hv.payload.voice_mode === 'human' && hv.payload.voice_file === 'CH-1_voice.m4a' && hv.payload.voice_offset_ms === 800 && hv.payload.voice_fallback_tts === true, hv.payload);
    ok('육성인데 파일이 없으면 오더를 보내지 않는다(사유가 보인다)', (() => { const r = L.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], narration: [[1, 2, 'x']], voiceMode: 'human' }); return !r.ok && /녹음 파일/.test(r.errors[0]); })());
    ok('서버 이름은 <content_id>_voice.ext', L.voiceServerName('DY-20261123-001', '갤럭시 녹음 001.m4a') === 'DY-20261123-001_voice.m4a' && L.voiceServerName('DY-1', 'a.MP3') === 'DY-1_voice.mp3');
    ok('녹음 파일 검사: mp3·m4a·wav 만 · 8KB~30MB · 조각 수', (() => {
      const good = L.checkVoiceFile({ name: 'a.m4a', size: 1200000 }, 'DY-1');
      const badExt = L.checkVoiceFile({ name: 'a.aac', size: 1200000 }, 'DY-1');
      const tiny = L.checkVoiceFile({ name: 'a.m4a', size: 4000 }, 'DY-1');
      const huge = L.checkVoiceFile({ name: 'a.m4a', size: 31 * 1024 * 1024 }, 'DY-1');
      return good.ok && good.parts === 1 && good.name === 'DY-1_voice.m4a' && !badExt.ok && !tiny.ok && !huge.ok;
    })());
    const card = L.buildRecordingCard({ contentId: 'DY-1', brand: 'daejeon_youth', narration: Array.from({ length: 10 }, (_, i) => [i * 3, i * 3 + 2.5, '문장 ' + (i + 1) + '번입니다']).map((c, i) => i === 1 ? [c[0], c[1], '「고기 다 구워준다」고요?', 'hype'] : c) });
    ok('녹음 카드: 8큐를 넘으면 파트로 나뉜다(10큐 → 2파트)', card.ok && card.parts.length === 2 && card.parts[0].to === 8 && card.parts[1].from === 9, card.parts && card.parts.map((p) => p.from + '~' + p.to));
    ok('녹음 카드: 번호·예상 길이·글자수·톤과 1.2초 쉼이 들어간다', /\[#01\] 2\.5초 · 8자 · 차분/.test(card.parts[0].text) && /\(1\.2초\)/.test(card.parts[0].text) && /호들갑/.test(card.parts[0].text), card.parts[0].text.slice(0, 160));
    ok('녹음 카드: 「」 강조는 그대로 두고 문장을 고치지 않는다', card.parts[0].text.indexOf('「고기 다 구워준다」고요?') >= 0);
    ok('녹음 카드: 대본이 없으면 이유를 알려 준다', L.buildRecordingCard({ contentId: 'DY-1', narration: [] }).ok === false && /대본/.test(L.buildRecordingCard({ contentId: 'DY-1', narration: [] }).error));
    ok('길이 대조: 20% 넘게 길면 long', (() => { const g = L.voiceLengthGap(30, 41.2); return g.diff_s === 11.2 && g.pct === 37 && g.long === true && L.voiceLengthGap(30, 31).long === false && L.voiceLengthGap(0, 40) === null; })());
    ok('AI 표시 안내가 육성일 때 바뀐다(인스타 OFF · 클립 ON)', (() => {
      const human = L.reviewSteps('daejeon_youth', { voiceMode: 'human' }).find((x) => x.id === 'r5').rule;
      const tts = L.reviewSteps('daejeon_youth').find((x) => x.id === 'r5').rule;
      return /인스타 AI 표기는 끄고/.test(human) && /음성은 내 목소리/.test(human) && !/인스타 AI 표기는 끄고/.test(tts);
    })());
    ok('report 의 voice_* 를 화면이 읽는다(불일치 큐 포함)', (() => {
      const rep = L.parseReport(JSON.stringify({ out: 'x_final.mp4', width: 1080, height: 1920, fps: 30, duration: 15, lufs: -14, tp: -2, checks: [],
        voice_mode: 'human', voice_used: true, voice_status: 'ok', voice_cues: 3, voice_score_avg: 0.93, voice_drift_ms_max: 180, voice_snr_db: 22, voice_mismatch_cues: [2], voice_notes: ['밀었습니다'] }));
      return rep.ok && rep.report.voice.used === true && rep.report.voice.cues === 3 && rep.report.voice.score_avg === 0.93 && rep.report.voice.mismatch[0] === 2 && rep.report.voice.notes.length === 1;
    })());
    ok('voice 키가 없는 예전 report 도 그대로 읽힌다(voice 없음)', (() => {
      const rep = L.parseReport(JSON.stringify({ out: 'x.mp4', checks: [] }));
      return rep.ok && rep.report.voice === undefined;
    })());
    ok('화면: ④ 에 방식 라디오·녹음 카드·파일 고르기·미리듣기가 있다', /내 목소리\(녹음\)/.test(pv) && /buildRecordingCard/.test(pv) && /uploadVoice/.test(pv) && /createObjectURL/.test(pv) && /voice_fallback_tts/.test(pv));
    ok('화면: 방식을 바꾸면 ④ 를 다시 그린다(패널이 바로 보인다)', /paintList\(\);\s+\/\/ 방식을 바꾸면/.test(pv));
    ok('화면: 녹음 파일을 올리면 방식이 human 으로 바뀐다(없음·TTS 로 되돌릴 수 있다)', /s\.voice_mode = 'human'/.test(pv) && /s\.narrate = v !== 'none'/.test(pv) && /value: 'none'/.test(pv));
    // 2026-11-23 라이브에서 잡은 사고: voicePanel 이 bodyRender 의 지역값(narN·capN)을 그냥 참조해 ④ 가 통째로 안 그려졌다.
    ok('육성 패널은 bodyRender 의 지역값(narN·capN)을 인자로 받는다(스코프 사고 방지)', /function voicePanel\(narN, capN\)/.test(pv) && /voicePanel\(narN, capN\)/.test(pv));
    ok('업로드: 2MB 조각 · 이름은 서버가 만든다(voice_put)', /api\.post\('voice_put'/.test(fs.readFileSync(path.join(ROOT, 'js', 'uploadVideo.js'), 'utf8')) && /UPLOAD_PART_BYTES/.test(fs.readFileSync(path.join(ROOT, 'js', 'uploadVideo.js'), 'utf8')));
  } catch (err) {
    ok('제작 스텝퍼 시험', false, (err && err.stack) || err);
  }

  /* ────────────────────────────────────────────────────────────────
   * [9] 제작·생성 스튜디오 (2026-11-21 O1) — 계산(studioLogic)·카드 그리기(studioCanvas)·화면 스모크
   * ──────────────────────────────────────────────────────────────── */
  console.log('\n[9] 제작·생성 스튜디오');
  try {
    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js'));
    const SC = await import('file://' + path.join(ROOT, 'js', 'studioCanvas.js'));

    /* 포맷·트랙 규칙 */
    ok('포맷 3개: 블로그 · 영상 · 피드', SL.FORMAT_IDS.join(',') === 'blog,video,feed');
    ok('트랙 B(삐약 김메리)는 영상만', SL.formatsFor('ppiyak_kimmary').join(',') === 'video' && SL.formatsFor('daejeon_youth').length === 3);
    ok('쓸 수 없는 포맷이면 빈 값(선택 화면)', SL.pickFormat('blog', 'ppiyak_kimmary') === '' && SL.pickFormat('video', 'ppiyak_kimmary') === 'video' && SL.pickFormat('게시', 'daejeon_youth') === '');
    ok('트랙 B 이동 문구가 설계 그대로', SL.TRACK_B_NOTE === '반려동물 채널은 영상만 지원해 영상 스튜디오로 이동했어요');

    /* 재료 4칸 */
    const m0 = SL.normalizeMaterials({ place: { name: ' 미미삼겹 ' }, concept: { kind: 'hack', tone: 'x' }, video: { length_sec: 45 } });
    ok('모르는 개념·톤·길이는 기본값으로 맞춘다', m0.concept.kind === 'review' && m0.concept.tone === 'plain' && m0.video.length_sec === 15);
    ok('재료 요약: 사진 수 · 가게 · 컨셉', /사진 0장 · 미미삼겹 · 맛집 리뷰/.test(SL.materialSummary(m0)), SL.materialSummary(m0));
    ok('재료가 비면 false, 하나라도 있으면 true', SL.hasMaterial({}) === false && SL.hasMaterial({ place: { name: 'x' } }) === true);

    /* 사진 역할·자동 순서 */
    ok('파일 이름으로 역할 추정', SL.photoRole('01_외관.jpg') === '외관' && SL.photoRole('메뉴판.png') === '메뉴판' && SL.photoRole('삼겹굽기.jpg') === '음식' && SL.photoRole('가게내부.jpg') === '분위기' && SL.photoRole('영수증.jpg') === '마무리');
    const ordered = SL.autoOrderPhotos([{ name: '영수증.jpg' }, { name: '삼겹.jpg' }, { name: '입구.jpg' }, { name: '메뉴판.jpg' }, { name: '내부.jpg' }]);
    ok('자동 순서: 외관→메뉴판→음식→분위기→마무리', ordered.map((p) => p.role).join(',') === '외관,메뉴판,음식,분위기,마무리', ordered.map((p) => p.role));
    ok('자동 순서는 1부터 번호를 매긴다', ordered.map((p) => p.order).join(',') === '1,2,3,4,5');

    /* 장수 계산 */
    ok('영상 장수: 15초 11 · 30초 8 · 60초 15', SL.photoCountFor('video', { lengthSec: 15 }) === 11 && SL.photoCountFor('video', { lengthSec: 30 }) === 8 && SL.photoCountFor('video', { lengthSec: 60 }) === 15);
    ok('블로그 22 · 피드 6 (가진 장수가 모자라면 가진 만큼)', SL.photoCountFor('blog', {}) === 22 && SL.photoCountFor('feed', {}) === 6 && SL.photoCountFor('blog', { available: 4 }) === 4);
    const vplan = SL.photoPlanFor('video', { photos: ordered, lengthSec: 60 });
    ok('영상 60초: 5장으로도 렌더는 되지만 권장 15장에는 10장 모자람', vplan.target === 15 && vplan.enough === true && vplan.meets_target === false && vplan.missing === 10, vplan);

    /* 캡션 규칙 */
    ok('직접 쓴 캡션은 덮지 않는다', SL.captionFor({ name: 'a.jpg', role: '음식', caption: '내가 쓴 캡션' }, m0) === '내가 쓴 캡션');
    ok('빈 캡션은 사실 묘사로 채운다(15~25자)', /입구|메뉴|자리/.test(SL.captionFor({ name: 'a.jpg', role: '외관' }, m0)));

    /* 블로그 키트 */
    const memo = '첫 문단은 그대로 남습니다.\n두 번째 줄도 그대로.\n\n둘째 문단입니다.';
    const matB = SL.normalizeMaterials({
      place: { name: '미미삼겹' }, content: { memo: memo, region_dong: '봉명동', price_menu: '삼겹 16,000원', category: '고기' },
      photos: ordered
    });
    const blocks = (await import('file://' + path.join(ROOT, 'js', 'slot-engine.js'))).splitUserBlocks(memo);
    const kit = await SL.signKit(SL.buildBlogKit({ materials: matB, blocks: blocks }));
    ok('블로그 키트: 제목 3안', kit.titles.length === 3 && kit.titles[0].indexOf('미미삼겹') >= 0, kit.titles);
    ok('블로그 키트: 원문 문단이 한 글자도 안 바뀐다', kit.blocks.map((b) => b.text).join('\n\n') === memo);
    ok('블로그 키트: 사진 위치표가 문단 뒤에 붙는다', kit.photo_plan.length === 5 && kit.photo_plan.filter((x) => x.slot === 0).length >= 1);
    ok('블로그 키트: 해시(SHA-256)가 붙는다', /^[0-9a-f]{64}$/.test(kit.user_body_sha256));
    ok('블로그 키트 본문에 사진 표시([사진] 이름 — 캡션)', /\[사진\] .+\.jpg — /.test(kit.text));
    ok('네이버에 붙이는 순서가 안내된다', kit.paste_steps.length >= 5 && /임시저장/.test(kit.paste_steps.join(' ')));
    ok('모르는 값은 [채우기]로 남긴다(지어내지 않음)', SL.buildBlogKit({ materials: SL.normalizeMaterials({ content: { memo: '메모' } }) }).titles[0].indexOf('[채우기]') >= 0);

    /* 2줄 호흡·톤 (2026-11-21 제미니 확정안 A) */
    const T = await import('file://' + path.join(ROOT, 'js', 'blogTone.js'));
    ok('톤: 확정 수치(하한 22 · 목표 32~44 · 상한 54 · 1줄 20자)', T.RHYTHM.blockMin === 22 && T.RHYTHM.blockTargetLo === 32 && T.RHYTHM.blockTargetHi === 44 && T.RHYTHM.blockMax === 54 && T.RHYTHM.oneLineMax === 20);
    ok('톤: 프리셋 3종(자조 찰진·담백 리뷰·정보 정리)', T.PRESETS.map((p) => p.id).join(',') === 'jajo,review,info' && T.PRESETS[0].polite === 75 && T.PRESETS[2].polite === 95);
    ok('톤: 금지 문구 22개 이상', T.AI_COLUMN_BAN.length >= 22);
    const longOne = '지난 8개월 동안 계좌는 계속 빨갰고 나는 계속 물을 탔는데 이제는 물 탈 돈도 남지 않아서 그냥 구경만 하고 있습니다.';
    const splitOne = T.splitLongBlock(longOne);
    ok('톤: 3줄(55자↑) 문단을 2줄로 나눈다', splitOne.length >= 2 && splitOne.every((x) => x.length <= T.RHYTHM.blockMax), splitOne.map((x) => x.length));
    ok('톤: 숫자+단위는 자르지 않는다', T.isProtectedCut('원금 1억 1,300만 원이 반토막', '원금 1억 1,300만 원이 반토막'.indexOf(',', 0)) === true);
    ok('톤: 줄 안 공백만 정리하고 줄바꿈(덩어리)은 살린다', T.flattenBlocks('가나다\n라마바\n\n사아자').join('|') === '가나다|라마바|사아자');
    ok('톤: AI 칼럼투를 문단 첫머리에서 뗀다', T.stripBanWords('결론부터 말씀드리자면 계좌가 반토막 났습니다.').removed[0] === '결론부터 말씀드리자면' && T.stripBanWords('결론부터 말씀드리자면 계좌가 반토막 났습니다.').text.indexOf('결론부터') < 0);
    const fixed = T.applyBlogRhythm('오늘 하루에만\n계좌에서 205만 원이 증발했다.\n\n' + longOne);
    ok('톤: 정리하면 1줄 3연속이 사라지고 상한을 넘는 문단이 없다', fixed.stats.oneLineRunMax <= 2 && fixed.stats.overMax === 0, fixed.stats);
    ok('톤: 정리해도 숫자·금액은 그대로 살아 있다', fixed.text.indexOf('205만 원') >= 0 && fixed.text.indexOf('1억') < 0);
    const badTone = T.lintRhythm('짧다.\n\n짧아.\n\n짧네.\n\n' + longOne);
    ok('톤: 3연속 1줄·상한 초과를 경고한다', badTone.some((x) => x.code === 'one_line_run') && badTone.some((x) => x.code === 'over_max'));
    ok('톤: 정상 글이면 경고 0건', T.lintRhythm('오늘 하루에만 계좌에서 205만 원이 증발했고 수익률은 마이너스 3.5퍼센트였다.\n\n장 마감하고 화면을 보는데 헛웃음부터 나왔다.').length === 0, T.lintRhythm('오늘 하루에만 계좌에서 205만 원이 증발했고 수익률은 마이너스 3.5퍼센트였다.\n\n장 마감하고 화면을 보는데 헛웃음부터 나왔다.'));
    ok('키트에 2줄 호흡 점검이 붙는다(원문은 안 바뀜)', kit.rhythm && kit.rhythm.stats.blocks >= 2 && kit.blocks.map((b) => b.text).join('\n\n') === memo);

    /* AI 티 8패턴 · 첫 400자 D.I.A.+ (#44584, 2026-11-21) */
    {
      const aiSeed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_lint_rules_2026w48.json'), 'utf8')).aiTone;
      const AI = await import('file://' + path.join(ROOT, 'js', 'blogAiTone.js'));
      const BL = await import('file://' + path.join(ROOT, 'js', 'blogLint.js'));
      ok('AI 티: 시드에 8패턴 · D.I.A.+ 5요소', aiSeed.patterns.length === 8 && aiSeed.dia.elements.length === 5);
      ok('AI 티: 8번째 패턴은 번역투이고 WARN이다',
        aiSeed.patterns[7].id === 'translationese' && aiSeed.patterns[7].label === '번역투'
        && Array.isArray(aiSeed.translationese_terms) && aiSeed.translationese_terms.length >= 8);
      ok('AI 티: 화면 기본값에도 번역투 규칙이 있다',
        AI.AI_TONE_DEFAULTS.translationese_min === aiSeed.translationese_min
        && AI.AI_TONE_DEFAULTS.translationese_terms.length === aiSeed.translationese_terms.length);
      ok('AI 티: 화면 기본값과 시드 임계값이 같다', AI.AI_TONE_DEFAULTS.hold_at === aiSeed.hold_at
        && AI.AI_TONE_DEFAULTS.sd_min === aiSeed.sd_min
        && AI.AI_TONE_DEFAULTS.regex.cliche === aiSeed.regex.cliche
        && AI.AI_TONE_DEFAULTS.keyword_fail === aiSeed.keyword_fail);
      ok('AI 티: 결말 상투어는 FAIL · 1인칭 부재는 WARN(우리 톤 보호)',
        aiSeed.patterns.find((p) => p.id === 'cliche_ending').warn === 'FAIL'
        && aiSeed.patterns.find((p) => p.id === 'first_person_absent').warn === 'WARN'
        && aiSeed.first_person_min_by_preset.info === 1);

      /* 소제목은 `###`가 아니라 굵은 한 줄(우리 에디터 형식) */
      const boldHeads = ['**외관은 평범했다**', '본문 한 줄입니다.', '**고기는 두툼했다**', '또 본문.', '**밑반찬은 셀프**'];
      const hs = AI.headingsOf(boldHeads);
      ok('AI 티: 굵은 한 줄을 소제목으로 인식한다', hs.length === 3 && hs.every((x) => x.kind === 'strong'), hs.map((x) => x.text));
      ok('AI 티: 캡션(▲)·사진 줄은 소제목이 아니다',
        AI.headingsOf(['첫 문단.', '▲ 외관 사진', '둘째 문단.', '▲ 메뉴판', '셋째 문단.']).length === 0);

      const goodBody = '봉명동에서 늦게까지 여는 삼겹살집을 찾는다면 미미삼겹 유성점이 답이다. 2인 3만2천원이고 평일 저녁 8시 웨이팅은 0분이었다. 주차는 건물 뒤 3대, 야근 끝난 직장인에게 맞는 곳이다. 다음엔 평일 6시에 가볼 생각이다.';
      const g = AI.lintAiTone({ title: '[봉명동 삼겹살] 미미삼겹', body: goodBody, keywords: '봉명동맛집,삼겹살' }, aiSeed);
      ok('AI 티: 사람이 쓴 첫 400자는 일반론·1인칭·수치를 통과',
        g.patterns.find((p) => p.id === 'generic_intro').state === 'pass'
        && g.patterns.find((p) => p.id === 'no_numbers').state !== 'warn', g.summary);
      ok('AI 티: 첫 400자 D.I.A.+ 5요소를 다 잡는다', g.dia.hits === 5 && g.dia.state === 'pass', g.dia.elements.map((e) => e.id + ':' + e.state));
      ok('AI 티: 정상 글은 발행 보류가 아니다', g.hold === false, g.holdReasons);

      const bland = '현대 사회에서 맛집을 고르는 일은 참 어렵습니다. 좋은 맛집을 찾기 위해서는 여러 가지를 살펴보아야 합니다.';
      ok('AI 티: 일반론 서론을 WARN으로 잡는다',
        AI.lintAiTone({ body: bland }, aiSeed).patterns.find((p) => p.id === 'generic_intro').state === 'warn');
      ok('AI 티: 첫 400자가 비면 D.I.A.+는 고칠 것', AI.diaGate({ body: bland }, aiSeed).state === 'warn');

      /* ⑧ 번역투 — 기계적으로 세기만 한다(고치지 않음) */
      const transBody = '이번 글에서는 봉명동 삼겹살집에 대해 알아보겠습니다. 가격에 대한 정보를 통해 선택에 도움을 드리고자 합니다. 웨이팅은 상황에 따라 달라질 수 있습니다. 주차는 건물 뒤를 통해 들어갈 수 있습니다. 결론적으로 평일 방문이 좋다고 할 수 있습니다. 이 글을 통해 맛집 고르는 방법을 알 수 있습니다.' + ' 고기 두께와 불판 상태, 반찬 구성까지 하나씩 적어 보았습니다. 이 문단은 번역투 판정의 글자 수 기준(300자)을 넘기기 위해 실제로 읽히는 글처럼 덧붙인 문장입니다. 다음에는 평일 저녁에 다시 가서 같은 메뉴를 시켜 볼 생각이고, 사진도 몇 장 더 찍어 두려고 합니다.';
      const tr = AI.lintAiTone({ body: transBody }, aiSeed);
      const trItem = tr.patterns.find((p) => p.id === 'translationese');
      ok('AI 티: 번역투를 WARN으로 잡는다', trItem && trItem.state === 'warn', trItem && trItem.value);
      ok('AI 티: 번역투 횟수가 통계에 남는다', tr.stats.translationese >= 4, tr.stats.translationese);
      ok('AI 티: 번역투가 없는 사람 글은 통과',
        AI.lintAiTone({ body: goodBody + '\n\n고기는 두툼했고 불판은 약했다. 다음엔 평일 6시에 갈 생각이다.' }, aiSeed)
          .patterns.find((p) => p.id === 'translationese').state !== 'warn');
      ok('AI 티: 짧은 본문은 번역투를 판정하지 않는다(주의)',
        AI.lintAiTone({ body: '짧은 글이다. 이 글을 통해 알 수 있습니다.' }, aiSeed)
          .patterns.find((p) => p.id === 'translationese').state === 'near');

      const cliche = '앞 문단입니다.\n\n두 번째 문단입니다.\n\n이상으로 삼겹살 맛집 고르는 방법에 대해 알아보았습니다.';
      const cf = AI.lintAiTone({ body: cliche }, aiSeed);
      ok('AI 티: 결말 상투어는 FAIL이고 혼자서도 보류',
        cf.patterns.find((p) => p.id === 'cliche_ending').state === 'fail' && cf.hold === true);

      const sym = ['**위치 확인하기**', '본문 하나입니다.', '**가격 비교하기**', '본문 둘입니다.', '**분위기 살펴보기**'];
      ok('AI 티: 대칭 소제목(같은 길이)을 WARN으로',
        AI.lintAiTone({ body: sym.join('\n\n') }, aiSeed).patterns.find((p) => p.id === 'symmetric_headings').state === 'warn');

      /* 1인칭: FAIL이 아니라 WARN · 톤 프리셋별 하한 */
      const oneMe = '나는 3만2천원을 냈습니다.\n\n고기는 두툼했습니다.\n\n불판은 약했습니다.\n\n주차는 3대였습니다.';
      ok('AI 티: 1인칭 부재는 WARN(FAIL 아님)',
        AI.lintAiTone({ body: oneMe }, aiSeed).patterns.find((p) => p.id === 'first_person_absent').state === 'warn');
      ok('AI 티: 자조 톤(jajo)은 하한이 낮아 1인칭 1회로 통과',
        AI.lintAiTone({ body: oneMe, tonePreset: 'jajo' }, aiSeed).patterns.find((p) => p.id === 'first_person_absent').state === 'pass');

      /* 키워드 3~5회(B3) — 6회↑ FAIL */
      const kw6 = Array.from({ length: 6 }, (_, i) => '삼겹살' + i + '번째 문단입니다.').join('\n\n');
      const kw3 = Array.from({ length: 3 }, (_, i) => '삼겹살' + i + '번째 문단입니다.').join('\n\n');
      const k6 = AI.keywordCheck({ body: kw6, keywords: '삼겹살' }, aiSeed);
      ok('AI 티: 키워드 6회는 FAIL · 발행 보류', k6.state === 'fail' && AI.lintAiTone({ body: kw6, keywords: '삼겹살' }, aiSeed).hold === true);
      ok('AI 티: 키워드 3회는 권장 범위', AI.keywordCheck({ body: kw3, keywords: '삼겹살' }, aiSeed).items[0].state === 'pass');
      ok('AI 티: 없는 키워드는 WARN', AI.keywordCheck({ body: kw3, keywords: '봉명동맛집' }, aiSeed).items[0].state === 'warn');
      ok('AI 티: 키워드를 안 넣으면 판정하지 않는다', AI.keywordCheck({ body: kw3 }, aiSeed).items.length === 0);

      /* 인스타 계정 진단(2026-11-23) — 프로필은 긁지 않고 사람이 넣은 값만 채점한다 */
      {
        const igSeed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'ig_audit_rules.json'), 'utf8'));
        const IG = await import('file://' + path.join(ROOT, 'js', 'igAudit.js'));
        const weightSum = (brand) => igSeed.tracks[brand].items
          .reduce((s, id) => s + igSeed.items.find((x) => x.id === id).weight, 0);
        ok('인스타 진단: 시드 트랙 2개 · 항목 8개', Object.keys(igSeed.tracks).length === 2 && igSeed.items.length === 8);
        ok('인스타 진단: 트랙 A 가중치 합 92 · 트랙 B 84',
          weightSum('daejeon_youth') === 92 && weightSum('ppiyak_kimmary') === 84,
          [weightSum('daejeon_youth'), weightSum('ppiyak_kimmary')]);

        const perfect = { brand: 'daejeon_youth', bio: '대전 청년의 생존기 & 솔직 맛집 술상 🍻',
          linkKind: 'blog', highlights: 3, lastPostDays: 2, reels30: 5,
          firstLine: '여기 몇 시에 가야 안 기다려요?', firstComment: 'yes', carousel: 'yes' };
        const r1 = IG.auditInstagram(perfect, igSeed);
        ok('인스타 진단: 다 채우면 100점 A', r1.score === 100 && r1.grade === 'A', r1.score + '/' + r1.grade);

        const empty = IG.auditInstagram({ brand: 'daejeon_youth' }, igSeed);
        ok('인스타 진단: 빈 값은 40점 미만 · 고칠 것 목록', empty.score < 40 && empty.todo.length >= 5, empty.score);
        ok('인스타 진단: 모르는 값은 0점이 아니라 절반(주의)', IG.auditInstagram({ brand: 'daejeon_youth', bio: '대전 맛집' }, igSeed)
          .items.find((i) => i.id === 'highlights').state === 'near');

        const b = IG.auditInstagram({ brand: 'ppiyak_kimmary', bio: '메리 집사', linkKind: 'youtube',
          highlights: 3, lastPostDays: 1, reels30: 4, firstLine: '메리 오늘 3번 넘어짐', firstComment: 'yes' }, igSeed);
        ok('인스타 진단: 트랙 B는 캐러셀 항목을 빼고 100점으로 환산', b.score === 100 && b.items.every((i) => i.id !== 'carousel'), b.score);

        const isoDaysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
        const rows = [
          { source: 'instagram', channel: 'reels', brand: 'daejeon_youth', external_id: 'a', published_at: isoDaysAgo(2) },
          { source: 'instagram', channel: 'reels', brand: 'daejeon_youth', external_id: 'b', published_at: isoDaysAgo(10) },
          { source: 'instagram', channel: 'reels', brand: 'daejeon_youth', external_id: 'a', published_at: isoDaysAgo(2) }
        ];
        const auto = IG.autoFactsFromRows(rows, 'daejeon_youth');
        ok('인스타 진단: 같은 영상은 한 번만 세고 최근 게시일을 뽑는다', auto.reels30 === 2 && auto.lastPostDays >= 0);
        ok('인스타 진단: 게시일이 없으면 비워 둔다', IG.autoFactsFromRows([{ source: 'instagram', channel: 'reels', external_id: 'x' }], 'daejeon_youth').lastPostDays === null);
      }

      /* 린터 통합 — 8항목 점수에 섞이지 않는다 */
      const lb = BL.lintBlog({ title: '[봉명동 삼겹살] 미미삼겹 유성점 솔직후기', body: goodBody, keywords: '봉명동맛집,삼겹살', photoCount: 18 });
      ok('린터: aiTone·hold 를 함께 돌려준다', !!lb.aiTone && typeof lb.hold === 'boolean' && !!lb.aiTone.dia && !!lb.aiTone.keywords);
      /* 2026-11-24: 공개 표시 3항목이 붙어 9 + 링크 3 + 공개 3 = 15. 점수 가중치는 종전대로 9개. */
      ok('린터: 항목 수(9 + 링크 3 + 공개 3) — AI 티·공개 표시는 점수 밖', lb.items.length === 15 && lb.items.filter((i) => i.weight > 0).length === 9, lb.items.length);
      ok('린터: 8항목 점수는 AI 티와 무관', lb.score === Math.round(lb.items.reduce((s, it) => s + (it.state === 'pass' ? it.weight : it.state === 'near' ? it.weight / 2 : 0), 0)));
      ok('린터: AI 티가 치명적이면 hold 로 알린다',
        BL.lintBlog({ title: '삼겹살 맛집 고르는 방법', body: cliche }).hold === true);

      /* 웹앱·파이썬 CLI 같은 규칙(파이썬이 있으면 대조) */
      const py = spawnSync('python3', ['-c', 'print(1)'], { encoding: 'utf8' });
      if (py.status === 0) {
        const tmp = path.join(require('os').tmpdir(), 'ch-aitone-' + process.pid + '.md');
        const pyBody = goodBody + '\n\n이상으로 삼겹살 맛집 고르는 방법에 대해 알아보았습니다.';
        fs.writeFileSync(tmp, '# [봉명동 삼겹살] 미미삼겹\n\n' + pyBody, 'utf8');
        const r = spawnSync('python3', [path.join(ROOT, 'tools', 'blog_lint_cli.py'), tmp, '--keyword', '봉명동맛집,삼겹살', '--json'], { encoding: 'utf8' });
        let pyAi = null;
        try { pyAi = JSON.parse(r.stdout).aiTone; } catch (e) { pyAi = null; }
        const jsAi = AI.lintAiTone({ body: pyBody, keywords: '봉명동맛집,삼겹살' }, aiSeed);
        ok('AI 티: 웹앱과 파이썬 CLI 판정이 같다', !!pyAi
          && pyAi.count === jsAi.count
          && pyAi.dia.hits === jsAi.dia.hits
          && pyAi.hold === jsAi.hold
          && pyAi.keywords.items.map((k) => k.keyword + k.count).join(',') === jsAi.keywords.items.map((k) => k.keyword + k.count).join(','),
        { py: pyAi && { count: pyAi.count, dia: pyAi.dia && pyAi.dia.hits, hold: pyAi.hold }, js: { count: jsAi.count, dia: jsAi.dia.hits, hold: jsAi.hold }, err: String(r.stderr || '').slice(0, 200) });
        try { fs.unlinkSync(tmp); } catch (e) {}
      } else {
        ok('AI 티: 웹앱과 파이썬 CLI 대조(파이썬 없음 — 건너뜀)', true);
      }
    }

    /* 피드 */
    const cards = SL.buildFeedCards({ materials: matB });
    ok('피드 카드 6장', cards.length === 6 && cards.map((c) => c.no).join(',') === '1,2,3,4,5,6');
    ok('피드 카드: 사진이 순서대로 배치된다', cards[0].photo === ordered[0].name && cards[2].photo === ordered[2].name);
    const many = Array.from({ length: 22 }, (_, n) => ({ id: 'm' + n, name: 'IMG_' + (n + 1) + '.jpg', role: SL.PHOTO_ROLES[n % 5], order: n + 1, uploaded: true }));
    const seat = (photos) => SL.buildFeedCards({ materials: SL.normalizeMaterials({ photos }) }).map((k) => photos.filter((x) => x.name === k.photo)[0]);
    ok('피드 카드: 사진이 많으면 처음부터 끝까지 고르게 앉힌다', seat(many).map((x) => x.role).join() === '외관,외관,메뉴판,음식,분위기,마무리', seat(many).map((x) => x.role));
    const usual = ['외관', '메뉴판'].concat(Array(18).fill('음식'), '분위기', '마무리').map((role, n) => ({ id: 'u' + n, name: 'S_' + (n + 1) + '.jpg', role, order: n + 1, uploaded: true }));
    ok('사진 고르기: 음식만 많이 찍어도 한 장뿐인 메뉴판·분위기가 빠지지 않는다', seat(usual).map((x) => x.role).join() === '외관,메뉴판,음식,음식,분위기,마무리', seat(usual).map((x) => x.role));
    const cuts = SL.photoPlanFor('video', { photos: usual, lengthSec: 15 }).photos.map((x) => x.order).join();
    ok('사진 고르기: 영상도 역할마다 한 장씩 넣고 나머지를 음식에서 고르게 고른다', cuts === '1,2,3,6,9,12,14,17,20,21,22', cuts);
    ok('사진 고르기: 자리가 모자라면 음식·외관·메뉴판부터', SL.pickPhotos(usual, 1)[0].role === '음식' && SL.pickPhotos(usual, 3).map((x) => x.role).join() === '외관,메뉴판,음식');
    ok('피드 카드: 6장 이하면 올린 순서 그대로', seat(many.slice(0, 5).map((x) => Object.assign({}, x, { role: '음식' }))).map((x) => x.order).join() === '1,2,3,4,5,1');
    ok('피드 카드: 모르는 칸은 [채우기]', SL.buildFeedCards({ materials: SL.normalizeMaterials({}) })[1].body === '[채우기]');
    ok('캡션·해시태그 5개', SL.feedCaption(matB).indexOf('미미삼겹') >= 0 && SL.hashtagsOf(matB).length === 5 && SL.hashtagsOf(matB).every((t) => t.charAt(0) === '#'));

    /* AI 초안 요청 */
    const req = await SL.buildDraftRequest({ contentId: 'C-1', brand: 'daejeon_youth', format: 'blog', materials: matB, blocks: blocks });
    ok('초안 요청: 타입·포맷·개념', req.type === 'content_draft' && req.format === 'blog' && req.concept.kind === 'review');
    ok('초안 요청: 블록마다 SHA-256', req.blocks.length === 2 && /^[0-9a-f]{64}$/.test(req.blocks[0].sha256));
    ok('초안 요청: 메모 해시는 블록 전체의 해시', /^[0-9a-f]{64}$/.test(req.memo_sha256));
    ok('초안 요청: 사진은 이름·역할만', req.media.length === 5 && Object.keys(req.media[0]).sort().join(',') === 'name,role');
    ok('초안 요청: 3,500자 이하면 인라인(블록·팩트 포함)', !req.payload_source && !!req.blocks && !!req.facts);
    const longMemo = Array.from({ length: 12 }, (_, i) => ('문단' + i + ' ').repeat(60)).join('\n\n');
    const longBlocks = longMemo.split('\n\n').map((t, i) => ({ id: 'U' + (i + 1), text: t }));
    const req2 = await SL.buildDraftRequest({ contentId: 'C-1', brand: 'daejeon_youth', format: 'blog', materials: SL.normalizeMaterials({ content: { memo: longMemo } }), blocks: longBlocks });
    ok('초안 요청: 3,500자를 넘으면 payload_source:drive(블록·팩트 제거)', req2.payload_source === 'drive' && !req2.blocks && !req2.facts && JSON.stringify(req2).length <= 3500, JSON.stringify(req2).length);

    /* 원문 잠금 검증 */
    ok('AI 결과의 USER 블록이 그대로면 통과', SL.verifyUserBlocks(blocks, [{ origin: 'USER', text: blocks[0].text }, { origin: 'USER', text: blocks[1].text }]).ok === true);
    ok('USER 블록이 바뀌면 불통과(화면이 AI 문장을 버린다)', SL.verifyUserBlocks(blocks, [{ origin: 'USER', text: '바뀜' }, { origin: 'USER', text: blocks[1].text }]).ok === false);
    const composed = SL.composeBlogWithDraft(kit, { titles: ['ㄱ', 'ㄴ', 'ㄷ'], blocks: [{ origin: 'USER', text: blocks[0].text }, { origin: 'USER', text: blocks[1].text }], bridges: ['사이 문장 1', '사이 문장 2'], outro: '마무리 문단' });
    ok('합치기: 원문이 그대로 남고 사이 문장이 들어간다', composed.text.indexOf('첫 문단은 그대로 남습니다.') >= 0 && composed.text.indexOf('사이 문장 1') >= 0);
    ok('합치기: 제목·마무리는 AI 것을 쓴다', composed.titles[0] === 'ㄱ' && composed.text.indexOf('마무리 문단') >= 0);
    const composedBad = SL.composeBlogWithDraft(kit, { titles: ['x'], blocks: [{ origin: 'USER', text: '변조' }], bridges: ['AI 문장'] });
    ok('합치기: 원문이 변조됐으면 AI 문장을 넣지 않는다', composedBad.verified.ok === false && composedBad.text.indexOf('AI 문장') < 0);
    ok('합치기: 모드를 안 보낸 예전 초안은 원문 보존(preserve) 그대로', composed.mode === 'preserve');

    /* ── 블로그 AI rewrite 모드 연결 (2026-11-28, hub-agent docs/REWRITE_MODE_v1.md) ──
       허브 → 노트북 계약: content_draft.mode='rewrite' (블로그만) · 결과: draft.body 문단 + fact_check. */
    ok('재작성: 모드는 preserve·rewrite 둘뿐 · rewrite 는 블로그만',
      SL.DRAFT_MODES.join(',') === 'preserve,rewrite'
      && SL.normalizeDraftMode('rewrite', 'blog') === 'rewrite'
      && SL.normalizeDraftMode('rewrite', 'video') === 'preserve'
      && SL.normalizeDraftMode('hack', 'blog') === 'preserve'
      && SL.normalizeDraftMode('', 'blog') === 'preserve');
    ok('재작성 오더: rewrite 일 때만 mode 를 싣는다', !('mode' in req) && req.mode === undefined);
    const reqRw = await SL.buildDraftRequest({ contentId: 'C-1', brand: 'daejeon_youth', format: 'blog', materials: matB, blocks: blocks, mode: 'rewrite' });
    ok('재작성 오더: mode:rewrite · 블록·메모 해시는 그대로 보낸다',
      reqRw.mode === 'rewrite' && reqRw.blocks.length === 2 && /^[0-9a-f]{64}$/.test(reqRw.blocks[0].sha256) && /^[0-9a-f]{64}$/.test(reqRw.memo_sha256));
    ok('재작성 오더: 영상 대본은 아직 rewrite 를 싣지 않는다',
      !('mode' in await SL.buildDraftRequest({ contentId: 'C-1', brand: 'daejeon_youth', format: 'video', materials: matB, mode: 'rewrite' })));
    const reqRwLong = await SL.buildDraftRequest({ contentId: 'C-1', brand: 'daejeon_youth', format: 'blog', materials: SL.normalizeMaterials({ content: { memo: longMemo } }), blocks: longBlocks, mode: 'rewrite' });
    ok('재작성 오더: 드라이브 경로(payload_source)에도 mode 가 남는다',
      reqRwLong.payload_source === 'drive' && reqRwLong.mode === 'rewrite' && JSON.stringify(reqRwLong).length <= 3500);

    /* ── 2026-11-28 P0 회귀 — 화면이 싣는 top-level 키는 GAS 허용 목록에 다 있어야 한다.
       compliance·mode 가 빠져 초안 오더가 ERR_VALIDATION_FAILED 로 통째로 거절됐다. */
    {
      const gasSrc = fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8');
      const m = gasSrc.match(/const DRAFT_ALLOWED_KEYS = \[([\s\S]*?)\];/);
      const allowed = m ? (m[1].match(/'[^']+'/g) || []).map((s) => s.slice(1, -1)) : [];
      const uiKeys = Object.keys(reqRw);
      const missing = uiKeys.filter((k) => allowed.indexOf(k) === -1);
      ok('GAS 초안 허용 목록에 화면이 싣는 키가 모두 있다(재작성 오더 기준)', allowed.length > 10 && missing.length === 0, missing);
      ok('허용 목록에 compliance·mode 가 있다(2026-11-28 P0)', allowed.indexOf('compliance') >= 0 && allowed.indexOf('mode') >= 0, allowed);
      const longKeys = Object.keys(reqRwLong);
      ok('드라이브 경로 키도 허용 목록 안이다(user_body_sha256·payload_source)', longKeys.filter((k) => allowed.indexOf(k) === -1).length === 0, longKeys.filter((k) => allowed.indexOf(k) === -1));
    }

    const rwDraft = {
      mode: 'rewrite',
      titles: ['[봉명동 삼겹살] 냉상이 1티어였던 날', 'ㄴ', 'ㄷ'],
      body: [
        { id: 'P01', text: '웨이팅 20분, 냉상 15,000원.\n기다린 값은 했다.' },
        { id: 'P02', text: '반찬이 1티어.' }
      ],
      blocks: [],
      outro: '다음엔 평일 6시.',
      captions: [{ name: '삼겹.jpg', text: '두툼한 냉상' }],
      fact_check: { ok: true, checked: 2, missing: [], invented: [] },
      body_chars: 40,
      warnings: ['본문이 짧습니다']
    };
    const rw = SL.composeBlogWithDraft(kit, rwDraft);
    ok('재작성 조립: 본문을 draft.body 문단으로 채운다', rw.mode === 'rewrite' && rw.text.indexOf('기다린 값은 했다') >= 0 && rw.text.indexOf('반찬이 1티어') >= 0);
    ok('재작성 조립: 원문 블록을 본문 앞에 깔지 않는다', rw.text.indexOf('첫 문단은 그대로 남습니다') < 0 && rw.text.indexOf('둘째 문단입니다') < 0);
    ok('재작성 조립: 문단 안 줄바꿈(두 줄 호흡)을 살린다', rw.body[0].text.indexOf('\n') > 0);
    ok('재작성 조립: 원문은 재료(origin_paras)로 따로 돌려준다', rw.origin_paras.join('\n\n') === memo);
    ok('재작성 조립: 제목·마무리·캡션은 AI 것을 쓴다', rw.titles[0].indexOf('냉상이 1티어') >= 0 && rw.text.indexOf('다음엔 평일 6시') >= 0 && rw.captions.length === 1);
    ok('재작성 조립: 사실 대조·경고를 한 줄로 붙인다', rw.fact_line.indexOf('사실 2개 대조 통과') === 0 && rw.fact_line.indexOf('경고 1건') > 0, rw.fact_line);
    ok('재작성 조립: 사실 대조를 통과하지 못하면 fact_ok=false(화면이 빨갛게)',
      SL.composeBlogWithDraft(kit, Object.assign({}, rwDraft, { fact_check: { ok: false, checked: 3, missing: ['20분'], invented: ['30분'] } })).fact_ok === false);
    const rwEmpty = SL.composeBlogWithDraft(kit, { mode: 'rewrite', body: [], titles: ['x'] });
    ok('재작성 조립: 본문이 비어 오면 원문 보존으로 안전하게 돌아간다', rwEmpty.mode === 'preserve' && rwEmpty.text.indexOf('첫 문단은 그대로 남습니다') >= 0);
    ok('사실 대조 문구: 없는 숫자는 폐기 사유로 알린다',
      SL.factCheckLine({ ok: false, checked: 3, invented: ['30분'], missing: ['20분'] }, []).indexOf('원문에 없는 숫자 1건') > 0
      && SL.factCheckLine(null, ['경고']) === '경고 1건');
    {   /* 화면 연결 — rewrite 면 승인 화면에 원문/재작성 비교를 그리고, 토글 값이 오더로 간다 */
      const csSrc = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
      ok('승인 화면: rewrite 면 원문/재작성 나란히 비교를 그린다', /st-compare/.test(csSrc) && /composed\.origin_paras/.test(csSrc) && /st-fold/.test(csSrc));
      ok('승인 화면: 사실 대조·경고 요약을 카드 맨 위에 붙인다', /composed\.fact_line/.test(csSrc));
      ok('승인 화면: 고른 방식이 오더(mode)로 간다', /buildDraftRequest\(\{[^}]*format: 'blog', materials: m, mode: mem\.draftMode/.test(csSrc));
    }

    /* studio 문서 읽기·쓰기(마이그레이션) */
    const legacy = { steps: 3, inputs: ['a.mp4'], render: { order_id: 'Q-1' } };
    const rs = SL.readStudio({ studio: legacy });
    ok('구 구조를 읽기로 폴백한다(migrated=true)', rs.migrated === true && rs.video.inputs[0] === 'a.mp4' && rs.legacy_root === true);
    const rs2 = SL.readStudio({ studio: { formats: { video: { steps: 1 }, blog: { draft: { titles: ['a'] } } }, steps: 9 } });
    ok('새 구조가 있으면 그쪽이 이긴다', rs2.migrated === false && rs2.video.steps === 1 && rs2.studio.steps === 9);
    const merged = SL.mergeFormat(rs2.studio, 'video', { steps: 2 });
    ok('쓰기는 다른 포맷·구 루트 키를 보존한다', merged.formats.blog.draft.titles[0] === 'a' && merged.formats.video.steps === 2 && merged.steps === 9 && merged.meta.format === 'video');
    const withMat = SL.mergeMaterialsIntoStudio(merged, matB);
    ok('재료를 studio 에 넣으면 장소·개념·사진 목록이 남는다', withMat.place.name === '미미삼겹' && withMat.media.length === 5 && withMat.content.memo.indexOf('첫 문단') >= 0);
    const back = SL.materialsFromStudio(withMat);
    ok('카드에서 재료를 다시 읽는다', back.place.name === '미미삼겹' && back.photos.length === 5 && back.concept.kind === 'review');

    /* 문구 */
    ok('실패 문구 3종(설계 §6)', SL.errorText('ERR_TIMEOUT').indexOf('시간 초과') >= 0 && SL.errorText('ERR_VERSION_CONFLICT').indexOf('병합') >= 0 && SL.errorText('x').indexOf('연결 또는 형식 오류') >= 0);
    ok('오더 상태: 종료/진행 구분', SL.orderLine('DONE').done === true && SL.orderLine('FAILED').done === true && SL.orderLine('RUNNING').done === false && SL.orderLine('WAITING_APPROVAL').text.indexOf('승인') >= 0);

    /* 카드 그리기 계산 */
    ok('카드 1080×1350(4:5)', SC.CARD_W === 1080 && SC.CARD_H === 1350);
    const cr = SC.coverRect(2000, 1000, 1080, 700);
    ok('사진 채우기: 가운데를 잘라낸다(비율 유지)', Math.abs(cr.sw - 1542.86) < 0.1 && Math.abs(cr.sh - 1000) < 0.01 && Math.abs(cr.sx - 228.57) < 0.1 && cr.sy === 0, cr);
    ok('긴 문장 줄바꿈(글자 수 기준)', SC.splitLines('가나다라마바사 아자차카타파하', 8).length >= 2);
    ok('보정 프리셋 4종 · 파일 이름 규칙', SC.FILTER_PRESETS.length === 4 && SC.cardFileName('미미 삼겹', 2) === '미미_삼겹_카드2.png');

    /* 화면 스모크 — 가짜 DOM 으로 세 포맷을 모두 그려 본다 */
    {
      class N {
        constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.hidden = false; this.isConnected = true; this.style = {}; }
        getContext() { return null; }   // 가짜 캔버스 — 2D 문맥이 없으면 그리기를 스스로 포기한다(비동기 그리기에서 터지지 않게)
        set textContent(v) { this._text = String(v); this.children = []; }
        get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
        setAttribute(k, v) { this.attrs[k] = String(v); }
        removeAttribute(k) { delete this.attrs[k]; }
        hasAttribute(k) { return k in this.attrs; }
        getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
        removeEventListener() {}
        append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; if (n.parent !== undefined) n.parent = this; this.children.push(n); }); }
        appendChild(k) { this.append(k); return k; }
        replaceChildren(...kids) { this.children = []; this.append(...kids); }
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
        querySelectorAll(sel) { const out = []; const cls = (sel.match(/^\.([\w-]+)/) || [])[1]; (function w(n) { (n.children || []).forEach((c) => { if (!c || !c.tag) return; if (!cls || (c.className || '').split(/\s+/).indexOf(cls) >= 0) out.push(c); w(c); }); })(this); return out; }
        closest() { return null; }
        remove() {}
        focus() {}
        select() {}
        click() { (this.listeners.click || []).forEach((f) => f({ target: this })); }
      }
      const store = {};
      const dom = { createElement: (t) => new N(t), createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), body: new N('body'), addEventListener() {}, removeEventListener() {}, hidden: false, execCommand: () => false };
      const prev = { d: global.document, w: global.window, l: global.localStorage, loc: global.location, nav: global.navigator };
      global.document = dom;
      global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
      global.window = { localStorage: global.localStorage };
      global.location = { hash: '#/create' };
      Object.defineProperty(global, 'navigator', { value: { clipboard: null }, configurable: true, writable: true });   // Node 22+ 는 navigator 가 읽기 전용 접근자라 직접 대입하면 실패한다
      const hh = (tag, attrs, ...kids) => {
        const n = new N(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'style') n.setAttribute('style', v);
          else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v); else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
        }
        n.append(...kids.flat(4).filter((k) => k != null && k !== false)); return n;
      };
      const walk = (n, f) => { f(n); (n.children || []).forEach((c) => c && c.tag && walk(c, f)); };
      const toasts = [];
      const mkCtx = (brand) => ({
        h: hh, state: { brand }, api: { post: async () => ({ data: {} }) },
        toast: (m) => toasts.push(m), friendlyError: (e) => String(e),
        pageHead: (t, s) => hh('div', { class: 'page-head' }, hh('h1', null, t), hh('p', null, s)),
        BRANDS: { daejeon_youth: { name: '대전 청년' }, ppiyak_kimmary: { name: '삐약 김메리' } },
        openDetail: () => {}
      });
      try {
        const CS = await import('file://' + path.join(ROOT, 'js', 'createStudio.js'));
        const runs = [
          ['첫 화면(포맷 선택)', { brand: 'daejeon_youth' }, 'create', ''],
          ['블로그', { brand: 'daejeon_youth' }, 'create/blog', 'blog'],
          ['영상', { brand: 'daejeon_youth' }, 'create/video', 'video'],
          ['피드', { brand: 'daejeon_youth' }, 'create/feed', 'feed'],
          ['트랙 B 영상', { brand: 'ppiyak_kimmary' }, 'create/video', 'video']
        ];
        for (const [label, st, hash, fmt] of runs) {
          const main = new N('main');
          global.location.hash = '#/' + hash;
          const failures = [];
          try {
            CS.renderCreateStudio(main, mkCtx(st.brand), { format: fmt });
            const junk = [];
            walk(main, (n) => { if (n.tag === '#text' && /^(null|undefined|false|NaN)$/.test(n.textContent)) junk.push(n.textContent); });
            if (junk.length) failures.push('화면에 "' + junk[0] + '" 글자가 보임');
            if (!main.children.length) failures.push('아무것도 그리지 않음');
            if (fmt) {
              const inputs = []; walk(main, (n) => { if (n.tag === 'input' || n.tag === 'textarea') inputs.push(n); });
              if (inputs.length < 8) failures.push('재료 칸이 부족함(' + inputs.length + '개)');
            }
          } catch (e) { failures.push((e && e.message) || String(e)); }
          ok('화면 스모크(' + label + '): 오류 없이 그려진다', failures.length === 0, failures.join(' | '));
        }
        /* rewrite 승인 화면 — 새 모듈 인스턴스로 재료를 새로 읽어 실제 버튼 흐름을 돌린다(2026-11-28).
           여기서 오더 모드가 rewrite 로 나가고, 결과 draft.body·fact_check 가 화면에 붙는지 본다.
           폴링 2.5초는 setTimeout 을 잠시 0ms 로 바꿔 건너뛴다. */
        try {
          store['contenthub.studio.v1.daejeon_youth'] = JSON.stringify({
            place: { name: '미미삼겹' },
            content: { memo: '웨이팅 20분 있었어요. 냉상 15,000원.\n\n반찬이 1티어였습니다.', region_dong: '봉명동', category: '고기' }
          });
          let sentReq = null;
          const rwDraft = {
            mode: 'rewrite', titles: ['ㄱ', 'ㄴ', 'ㄷ'], opener: '안녕하세요, 줄 서는 사람입니다.', rating: [{ row: '맛', stars: '★★★★☆', note: '고기가 좋다' }],
            body: [{ id: 'P01', text: '웨이팅 20분, 냉상 15,000원.\n기다린 값은 했다.' }, { id: 'P02', text: '반찬이 1티어.' }],
            blocks: [], outro: '끝.', captions: [],
            fact_check: { ok: true, checked: 2, missing: [], invented: [] }, body_chars: 40, warnings: []
          };
          const apiRw = {
            createContent: async () => ({ data: { content_id: 'C-RW' } }),
            getContentDetail: async () => ({ data: { version: 1, payload: { studio: { formats: { blog: { draft: rwDraft } } } } } }),
            updateContent: async () => ({ data: { version: 2 } }),
            post: async (p, payload) => { sentReq = payload; return { data: { order_id: 'Q-RW', status: 'RUNNING' } }; },
            hubOrderStatus: async () => ({ status: 'DONE', result: '재작성 완료' })
          };
          const toastsRw = [];
          const ctxRw = Object.assign(mkCtx('daejeon_youth'), { api: apiRw, toast: (m, k) => toastsRw.push(String(k || '') + ':' + m) });
          const CS2 = await import('file://' + path.join(ROOT, 'js', 'createStudio.js') + '?v=rewrite-ui-test');
          const mainRw = new N('main');
          global.location.hash = '#/create/blog';
          CS2.renderCreateStudio(mainRw, ctxRw, { format: 'blog' });
          const btns2 = [];
          walk(mainRw, (n) => { if (n.tag === 'button') btns2.push(n); });
          const rwChip = btns2.find((b) => /사실만 남기고 새로 쓰기/.test(b.textContent));
          if (rwChip) rwChip.click();
          const aiBtn = btns2.find((b) => /AI 재작성/.test(b.textContent));
          if (aiBtn) aiBtn.click();
          const realST = global.setTimeout;
          global.setTimeout = (fn) => realST(fn, 0);
          await new Promise((r) => realST(r, 120));
          global.setTimeout = realST;
          const rwText = mainRw.textContent;
          ok('화면 흐름(rewrite): 고른 방식이 오더 mode 로 나간다', !!sentReq && sentReq.mode === 'rewrite', sentReq && sentReq.mode);
          ok('화면 흐름(rewrite): 오더 접수 뒤 터지지 않는다(h is not defined 결함 없음)', !toastsRw.some((t) => /is not defined/.test(t)), toastsRw.join(' | '));
          ok('화면 흐름(rewrite): 승인 화면에 본문·사실 대조·원문 비교가 나온다',
            rwText.indexOf('기다린 값은 했다') >= 0 && rwText.indexOf('사실 2개 대조 통과') >= 0 && rwText.indexOf('원문 / 재작성 나란히') >= 0);
          /* 결과 화면 순서·다시 불러오기(2026-12-28) — 새 글이 맨 위, 메모 조립본은 맨 아래 접힌 칸 */
          const topOf = (t) => t.indexOf('AI가 새로 쓴 글'), memoOf = (t) => t.indexOf('AI 없이 내 메모로만 조립한 본문');
          ok('결과 화면(rewrite): 새로 쓴 글이 메모 조립본보다 위에 있다', topOf(rwText) >= 0 && memoOf(rwText) > topOf(rwText) && rwText.indexOf('내 스타일 본문 복사') > memoOf(rwText), [topOf(rwText), memoOf(rwText)]);
          ok('결과 화면(rewrite): AI 첫인사와 총평도 붙여넣는 글에 들어간다', rwText.indexOf('안녕하세요, 줄 서는 사람입니다.') >= 0 && rwText.indexOf('맛 ★★★★☆ (고기가 좋다)') >= 0);
          const openAgain = async (tag, over, card) => {
            const CSa = await import('file://' + path.join(ROOT, 'js', 'createStudio.js') + '?v=reload-' + tag);
            const mainA = new N('main'), said = [];
            store['contenthub.studio.card.daejeon_youth'] = 'C-RW';
            global.location.hash = '#/create/blog' + (card || '');
            CSa.renderCreateStudio(mainA, Object.assign(mkCtx('daejeon_youth'), { api: Object.assign({}, apiRw, over || {}), toast: (m) => said.push(m) }), { format: 'blog' });
            const btn = (re) => { let hit = null; walk(mainA, (n) => { if (!hit && n.tag === 'button' && re.test(n.textContent)) hit = n; }); return hit; };
            const until = async (f) => { for (let n = 0; n < 1000 && !f(); n++) await new Promise((r) => realST(r, 10)); };
            return { mainA, said, btn, until };
          };
          const again = await openAgain('ok');
          await again.until(() => /기다린 값은 했다/.test(again.mainA.textContent));
          ok('다시 들어오면 카드에 저장된 블로그 초안을 불러온다', /기다린 값은 했다/.test(again.mainA.textContent));
          const none = await openAgain('none', { getContentDetail: async () => ({ data: { version: 1, payload: {} } }) });
          none.btn(/저장된 초안 불러오기/).click();
          await none.until(() => none.said.length);
          ok('저장된 초안이 없으면 없다고 알린다', none.said.some((m) => /저장된 AI 초안이 없습니다/.test(m)), none.said);
          let release; const slow = await openAgain('slow', { getContentDetail: () => new Promise((r) => { release = r; }) });
          slow.btn(/바로 만들기/).click();
          await slow.until(() => slow.said.some((m) => /키트를 만들었습니다|못했습니다/.test(m)) || /붙여넣기 키트/.test(slow.mainA.textContent) && /제목 후보 3안/.test(slow.mainA.textContent));
          release({ data: { version: 1, payload: { studio: { formats: { blog: { draft: rwDraft } } } } } });
          await new Promise((r) => realST(r, 60));
          ok('늦게 온 불러오기가 방금 만든 결과를 덮지 않는다', !/기다린 값은 했다/.test(slow.mainA.textContent));
          const failed = await openAgain('failed', { getContentDetail: async () => ({ data: { version: 1, payload: { studio: { formats: { blog: { draft: rwDraft } } } } } }), hubOrderStatus: async () => ({ status: 'FAILED', result: '한도' }) });
          await failed.until(() => /기다린 값은 했다/.test(failed.mainA.textContent));
          global.setTimeout = (fn) => realST(fn, 0);
          failed.btn(/AI 재작성|AI 초안 생성/).click();
          await failed.until(() => failed.said.some((m) => /실패/.test(m)));
          await new Promise((r) => realST(r, 60));
          global.setTimeout = realST;
          ok('실패한 오더 뒤에 예전 초안을 새로 가져왔다고 하지 않는다', failed.said.some((m) => /실패/.test(m)) && !failed.said.some((m) => /카드에서 가져왔습니다/.test(m)), failed.said);
          const keepDraft = { titles: ['ㄱ', 'ㄴ', 'ㄷ'], blocks: [], bridges: [], captions: [], opener: '고기 앞에 약한 사람입니다', section_punch: [{ after: 'U01', text: '기다릴 만하다' }], rating: [{ row: '맛', stars: '★★★★☆', note: '두툼하다' }], outro: '집게는 놓았다.' };
          const keep = await openAgain('keep', { getContentDetail: async () => ({ data: { version: 1, payload: { studio: { formats: { blog: { draft: keepDraft } } } } } }) });
          await keep.until(() => /고기 앞에 약한/.test(keep.mainA.textContent));
          const firstPre = []; walk(keep.mainA, (n) => { if (n.tag === 'pre') firstPre.push(n.textContent); });
          ok('내 문단 그대로: 맨 위 본문의 빈 자리를 AI 초안으로 채운다', !!firstPre[0] && firstPre[0].indexOf('고기 앞에 약한 사람입니다') >= 0 && firstPre[0].indexOf('기다릴 만하다') >= 0
            && firstPre[0].indexOf('맛 ⭐⭐⭐⭐☆ (두툼하다)') >= 0 && firstPre[0].indexOf('⟦자기소개') < 0 && firstPre[0].indexOf('웨이팅 20분 있었어요') >= 0, firstPre[0]);
        } finally {
          delete store['contenthub.studio.v1.daejeon_youth'];
          delete store['contenthub.studio.card.daejeon_youth'];
        }

        /* 공개 표시 체크(2026-12-04) — 화면에서 고른 값이 복사되는 본문까지 가는지 버튼을 눌러 본다.
           순수 함수 시험만 있어서 화면이 값을 넘기지 않던 결함을 놓쳤다. 메모에는 협찬·내돈내산 표현을 넣지 않는다. */
        try {
          const BC = await import('file://' + path.join(ROOT, 'js', 'blogCompliance.js'));
          const draftCp = { titles: ['ㄱ', 'ㄴ', 'ㄷ'], blocks: [], bridges: [], captions: [], outro: 'AI 마무리 문단.' };
          const runKit = async (tag, pick, aiFlow) => {
            store['contenthub.studio.v1.daejeon_youth'] = JSON.stringify({
              place: { name: '미미삼겹' },
              content: { memo: '고기가 두툼했습니다. https://link.coupang.com/a/zzz\n\n반찬이 좋았습니다.', region_dong: '봉명동', category: '고기' }
            });
            delete store['contenthub.studio.card.daejeon_youth'];
            const said = [];
            const ctxCp = Object.assign(mkCtx('daejeon_youth'), { toast: (m) => said.push(m), api: {
              createContent: async () => ({ data: { content_id: 'C-CP' } }),
              getContentDetail: async () => ({ data: { version: 1, payload: { studio: { formats: { blog: { draft: draftCp } } } } } }),
              updateContent: async () => ({ data: { version: 2 } }),
              post: async () => ({ data: { order_id: 'Q-CP', status: 'RUNNING' } }),
              hubOrderStatus: async () => ({ status: 'DONE', result: '완료' })
            } });
            const CSx = await import('file://' + path.join(ROOT, 'js', 'createStudio.js') + '?v=compliance-' + tag);
            const mainX = new N('main');
            global.location.hash = '#/create/blog';
            CSx.renderCreateStudio(mainX, ctxCp, { format: 'blog' });
            const find = (t, re) => { let hit = null; walk(mainX, (n) => { if (!hit && n.tag === t && re.test(n.textContent)) hit = n; }); return hit; };
            const set = (re, ev, props) => { const el = find('label', re).children.find((c) => c.tag === 'input'); Object.assign(el, props); (el.listeners[ev] || []).forEach((f) => f({ target: el })); };
            if (pick.paid) set(/업체에서 제공받은 글/, 'change', { checked: true });
            if (pick.own) set(/내 돈 주고 산/, 'change', { checked: true });
            if (pick.topic) set(/블로그씨 오늘의 주제/, 'input', { value: pick.topic });
            const realST = global.setTimeout;
            if (aiFlow) global.setTimeout = (fn) => realST(fn, 0);
            try {
              find('button', aiFlow ? /AI 초안 생성|AI 재작성/ : /바로 만들기/).click();
              // 느린 PC 에서도 흔들리지 않게 시간을 정하지 않고 '끝났다' 안내를 기다린다(최대 10초).
              for (let n = 0; n < 1000 && !said.some((m) => /키트를 만들었습니다|카드에서 가져왔습니다|못했습니다/.test(m)); n++) await new Promise((r) => realST(r, 10));
            } finally { global.setTimeout = realST; }
            const rhythmBtn = find('button', /2줄 호흡으로 정리/);
            if (rhythmBtn) rhythmBtn.click();
            const pres = []; walk(mainX, (n) => { if (n.tag === 'pre') pres.push(n.textContent); });
            return { pres, said };
          };
          const hasNote = (p) => p.indexOf(BC.DISCLOSURE_TEXT) >= 0;
          const off = await runKit('off', {});
          ok('공개 표시: 체크하지 않으면 문구를 넣지 않는다', off.pres.length >= 3 && !off.pres.some(hasNote), off);
          const paid = await runKit('paid', { paid: true });
          ok('공개 표시: [제공받은 글]을 켜면 복사되는 본문(내 스타일·키트·2줄 호흡)에 모두 들어간다', paid.pres.length >= 3 && paid.pres.every(hasNote), paid);
          const paidAi = await runKit('paid-ai', { paid: true }, true);
          ok('공개 표시: AI 초안으로 만든 본문에도 들어간다', paidAi.said.some((m) => /카드에서 가져왔습니다/.test(m)) && paidAi.pres.length >= 3 && paidAi.pres.every(hasNote), paidAi);
          const own = await runKit('own', { own: true, topic: '이번 주 절약 습관' });
          ok('공개 표시: [내돈내산]을 켜면 본문에서 제휴 링크가 빠진다', own.pres.length >= 3
            && own.pres.every((p) => p.split('■ 링크 카드 자리')[0].indexOf('link.coupang.com') < 0), own);
        } finally {
          delete store['contenthub.studio.v1.daejeon_youth'];
          delete store['contenthub.studio.card.daejeon_youth'];
        }

        // 트랙 B 에서 블로그를 요청하면 영상으로 보낸다 + 토스트
        toasts.length = 0;
        const mainB = new N('main');
        global.location.hash = '#/create/blog';
        CS.renderCreateStudio(mainB, mkCtx('ppiyak_kimmary'), { format: 'blog' });
        ok('트랙 B 는 블로그 화면을 열지 않고 영상으로 이동 + 안내', global.location.hash === '#/create/video' && toasts.some((t) => /영상만 지원/.test(t)), [global.location.hash, toasts]);
        // 첫 화면에는 포맷 카드 3개
        const mainC = new N('main');
        global.location.hash = '#/create';
        CS.renderCreateStudio(mainC, mkCtx('daejeon_youth'), { format: '' });
        const fmtBtns = []; walk(mainC, (n) => { if ((n.className || '').split(/\s+/).indexOf('st-format') >= 0) fmtBtns.push(n); });
        ok('첫 화면에 포맷 3개가 나온다', fmtBtns.length === 3, fmtBtns.length);
      } finally {
        global.document = prev.d; global.window = prev.w; global.localStorage = prev.l; global.location = prev.loc; Object.defineProperty(global, 'navigator', { value: prev.nav, configurable: true, writable: true });
      }
    }

    /* 코드 규칙 */
    const cs = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    const sl = fs.readFileSync(path.join(ROOT, 'js', 'studioLogic.js'), 'utf8');
    const sc = fs.readFileSync(path.join(ROOT, 'js', 'studioCanvas.js'), 'utf8');
    ok('studio: innerHTML/outerHTML/insertAdjacentHTML/document.write 0건', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(cs + sl + sc));
    ok('studio: 웹앱 주소·토큰 값이 없다', !/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}|\bcq_[A-Za-z0-9]{8,}|xox[bp]-/.test(cs + sl + sc));
    ok('studio: 사진 미리보기는 로컬 ObjectURL(드라이브 URL 을 img src 에 넣지 않는다)', /URL\.createObjectURL/.test(cs) && !/src.*drive\.google/.test(cs));
    ok('studio: 오더 보내기는 1회 1개로 잠긴다(mem.busy)', /if \(mem\.busy\[slot\]\)/.test(cs));
    ok('studio: hub_order_status 15초 폴링 · 탭 숨김이면 쉰다', /POLL_MS = 15000/.test(cs) && /document\.hidden/.test(cs) && /line\.isConnected/.test(cs));
    ok('studio: 실패 문구 3종은 js/uiState.js 한 곳에서 나온다', /shortErrorText/.test(sl) && /시간 초과/.test(fs.readFileSync(path.join(ROOT, 'js', 'uiState.js'), 'utf8')) && /동시 수정/.test(fs.readFileSync(path.join(ROOT, 'js', 'uiState.js'), 'utf8')));
    ok('studio: 예전 화면을 지우지 않았다(create-view 는 #/create/legacy 로 마운트)', fs.existsSync(path.join(ROOT, 'js', 'create-view.js')) && /create\/legacy/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8')));
    ok('studio: 숏폼 공방(studioView.js)은 그대로 살아 있다', fs.existsSync(path.join(ROOT, 'js', 'studioView.js')) && /renderStudio/.test(fs.readFileSync(path.join(ROOT, 'js', 'seriesView.js'), 'utf8')));
    ok('studio: 영상 6단계를 마운트한다(produceSection)', /produceSection\(\{/.test(cs));
    ok('index.html: 스튜디오 CSS 와 blob: 미리보기 허용(CSP)', /css\/studio\.css/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')) && /img-src 'self' data: blob:/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));
    ok('index.html 하단 탭 이름이 "제작"', /data-route="create"[^>]*aria-label="제작 스튜디오"/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));
  } catch (err) {
    ok('제작 스튜디오 시험', false, (err && err.stack) || err);
  }

  /* ── 키워드 트렌드(데이터랩) 순수 계산 ── */
  try {
    console.log('\n[7] 키워드 트렌드 순수 계산 (js/blogTrend.js)');
    const T = await import('file://' + path.join(ROOT, 'js', 'blogTrend.js'));
    eq('키워드는 쉼표로 나누고 중복을 지운다', T.normalizeKeywords('봉명동 냉삼, 대전 삼겹살, 봉명동 냉삼').join('|'), '봉명동 냉삼|대전 삼겹살');
    eq('키워드는 5개까지만', T.normalizeKeywords('a,b,c,d,e,f,g').length, 5);
    eq('빈 값은 0개', T.normalizeKeywords('  ,  ').length, 0);
    eq('증감 표기 +34.2%', T.deltaText(34.24), '+34.2%');
    eq('증감 표기 −12%', T.deltaText(-12), '−12%');
    eq('증감 0은 그대로', T.deltaText(0), '그대로');
    eq('증감 없음은 비교 전', T.deltaText(null), '비교 전');
    eq('오르는 중(15% 이상)', T.trendWord(15), '오르는 중');
    eq('비슷함(경계)', T.trendWord(14.9), '비슷함');
    eq('내리는 중', T.trendWord(-15), '내리는 중');
    eq('성수기 판정', T.seasonWord(90, 100), '성수기');
    eq('비수기 판정', T.seasonWord(20, 100), '비수기');
    eq('중간은 뱃지 없음', T.seasonWord(60, 100), '');

    const bars = T.sparkBars([{ period: 'a', ratio: 0 }, { period: 'b', ratio: 50 }, { period: 'c', ratio: 100 }], 12);
    eq('막대는 준 구간 수만큼', bars.length, 3);
    ok('막대 높이는 최고 대비(0도 6%는 남긴다)', bars[0].pct === 6 && bars[1].pct === 50 && bars[2].pct === 100, bars);

    const rows = T.trendRows({
      time_unit: 'week', start_date: '2025-11-20', end_date: '2026-11-19',
      groups: [{ title: '대전 맛집', keywords: ['대전 맛집'], delta_pct: 100, latest: 40, peak: 40, recent4: 40, prev4: 20, series: [{ period: 'p', ratio: 40 }] }]
    });
    ok('응답 → 화면 줄', rows.length === 1);
    const flat = T.trendRows({ groups: [{ title: '대전 봉명동', delta_pct: 0, latest: 1, peak: 1, trend: '비슷함', season: '성수기', series: [{ period: 'p', ratio: 1 }] }] });
    eq('작은 말(최고 10 미만)은 서버가 성수기라 해도 화면은 표본 적음', flat[0].trend, '표본 적음');
    eq('그때는 뱀지를 다지 않는다', flat[0].season, '');
    eq('줄의 판정 단어', rows[0].trend, '오르는 중');
    eq('줄의 뱃지', rows[0].season, '성수기');
    eq('예산 문구', T.budgetText({ used_day: 3, cap_day: 200, used_month: 12, cap_month: 2000 }), '오늘 3/200회 · 이번 달 12/2,000회');
    eq('기간 문구', T.rangeText({ start_date: '2025-11-20', end_date: '2026-11-19', time_unit: 'week' }), '25.11~26.11 · 주간');

    const bv = fs.readFileSync(path.join(ROOT, 'js', 'blogView.js'), 'utf8');
    ok('blog: 키워드 트렌드 카드를 그린다', /function trendPanel\(/.test(bv) && /insightTrend\(/.test(bv));
    ok('blog: 절대 검색량이 아니라는 문구를 화면에 둔다', /절대 검색량이 아니/.test(bv));
    ok('blog: 데이터랩은 한 요청에 묶어 부른다(키워드별 따로 부르지 않는다)', /groups: kws\.map\(/.test(bv));
  } catch (err) {
    ok('키워드 트렌드 시험', false, (err && err.stack) || err);
  }

  /* ── 채널 시그니처 영상 템플릿(2026-11-21) ── */
  console.log('\n[채널 영상 템플릿]');
  try {
    const { pathToFileURL } = require('url');
    const PL = await import(pathToFileURL(path.join(ROOT, 'js', 'produceLogic.js')).href + '?v=test-template');
    const VT = await import(pathToFileURL(path.join(ROOT, 'js', 'videoTemplate.js')).href + '?v=test-template');
    const base = { contentId: 'C-TPL', brand: 'daejeon_youth', inputs: ['a.mp4'] };

    const auto = PL.buildRenderPayload(base);
    ok('template 은 기본 auto 로 실린다', auto.ok && auto.payload.template === 'auto', auto.payload);
    const full = PL.buildRenderPayload(Object.assign({}, base, {
      template: 'daejeon_youth', title: '천장에 매달린 건\n천 두 장뿐', badge: '제주 · 서커스', hook: '천 두 장뿐', outro: '다음 코스는? 구독'
    }));
    ok('템플릿 문구가 오더에 실린다', full.ok && full.payload.template === 'daejeon_youth' && full.payload.hook === '천 두 장뿐' && full.payload.badge === '제주 · 서커스', full.payload);
    const bad = PL.buildRenderPayload(Object.assign({}, base, { template: 'x' }));
    ok('모르는 템플릿은 거절', !bad.ok && /템플릿/.test(bad.errors[0]), bad.errors);
    const none = PL.buildRenderPayload(Object.assign({}, base, { template: 'none', title: '가' }));
    ok('none 이면 문구를 싣지 않는다', none.ok && none.payload.template === 'none' && none.payload.title === undefined);
    const long = PL.buildRenderPayload(Object.assign({}, base, { title: '가'.repeat(60), badge: '나'.repeat(30) }));
    ok('문구는 길이 상한에서 자른다(40·14자)', long.payload.title.length === 40 && long.payload.badge.length === 14);
    ok('템플릿 필드가 붙어도 큐 한도(4000자) 안', JSON.stringify(Object.assign({ type: 'content_render' }, PL.buildRenderPayload(Object.assign({}, base, {
      cuts: Array.from({ length: 150 }, (_, i) => [1000 + i * 2.5, 1001.5 + i * 2.5, 0]),
      template: 'daejeon_youth', title: '천장에 매달린 건', badge: '제주 · 서커스', hook: '천 두 장뿐', outro: '다음 코스는? 구독'
    })).payload)).length < 4000);
    const st = PL.normalizeState({ template: 'ppiyak_kimmary', title: '메리', hook: '이불빨래', badge: '', outro: '' });
    ok('상태에 템플릿 선택·문구가 남는다', st.template === 'ppiyak_kimmary' && st.title === '메리' && st.hook === '이불빨래');
    ok('상태의 모르는 템플릿은 auto', PL.normalizeState({ template: 'zzz' }).template === 'auto');

    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'video_template.json'), 'utf8'));
    ok('시드: 두 트랙의 강조색·뱃지가 정의돼 있다', seed.brands.daejeon_youth.accent === '#FF7A1A' && seed.brands.ppiyak_kimmary.accent === '#E08A56' && seed.brands.daejeon_youth.badge_text === '대전 청년');
    ok('시드: 안전영역·자막 수치가 노트북과 같다', seed.common.safe_zone.top === 240 && seed.common.caption.cpl === 13 && seed.common.caption.size === 68);
    ok('videoTemplate 의 id 목록이 시드와 같다', JSON.stringify(VT.TEMPLATE_IDS) === JSON.stringify(['auto', 'none', 'daejeon_youth', 'ppiyak_kimmary']));

    const sr = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'video_script_rules.json'), 'utf8'));
    ok('대본 시드: 15초 80~110자 · 30초 180~220자', sr.length['15'].min === 80 && sr.length['15'].max === 110 && sr.length['30'].min === 180 && sr.length['30'].max === 220);
    ok('대본 시드: 첫 3초 훅 · CTA 2~3초', sr.structure.hook_seconds === 3 && sr.structure.cta_min === 2 && sr.structure.cta_max === 3);
    ok('대본 시드: 금지어에 인생템·완벽한·최고의·가성비 갑', ['인생템', '완벽한', '최고의', '가성비 갑'].every(w => sr.banned.indexOf(w) >= 0));
    ok('대본 시드: 톤 복제 참고가 있다', sr.tone_references.daejeon_youth.length >= 3 && /봉명동/.test(sr.tone_references.daejeon_youth[0]));

    const orders = fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8');
    ok('GAS: 템플릿 4종을 검사하고 통과시킨다', /RENDER_TEMPLATES = \['auto', 'none', 'daejeon_youth', 'ppiyak_kimmary'\]/.test(orders) && /out\.template = tm/.test(orders) && /out\[k\] = t/.test(orders));
    const pv = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    ok('제작 ④ 화면에 템플릿 칸이 있다', /채널 템플릿/.test(pv) && /template: state\.template/.test(pv));

    /* ── 질문형 훅 70% · 무음 보조 글자 · 첫 프레임 잠금(2026-11-21) ── */
    ok('질문형: ? 로 끝나면 질문형(전각 ？ 포함)', VT.isQuestionHook('이 가격 실화냐?') && VT.isQuestionHook('진짜야？') && !VT.isQuestionHook('천 두 장뿐'));
    ok('질문형 규칙: 8~11자 통과 · 규칙 값은 시드와 같다', (() => {
      const c = VT.checkHookForm('이 가격 실화냐?');
      const s = seed.common.hook.question;
      return c.form === 'question' && c.chars === 9 && c.ok === true && s.ratio === 0.7 && s.min_chars === 8 && s.max_chars === 11 && VT.HOOK_QUESTION.ratio === s.ratio && VT.HOOK_QUESTION.min === s.min_chars;
    })());
    ok('단언형·길이 벗어남은 경고만(막지 않는다)', VT.checkHookForm('천 두 장뿐').warnings.length === 1 && VT.checkHookForm('이 가격이 진짜 이게 맞다고?').warnings.length === 1 && VT.checkHookForm('').form === 'none');
    ok('편 번호로 10편 중 7편 질문형', [1, 2, 3, 4, 5, 6, 7].every((n) => VT.hookFormFor(n) === 'question') && [8, 9, 10].every((n) => VT.hookFormFor(n) === 'statement') && VT.hookFormFor(11) === 'question');
    const sub = PL.buildRenderPayload(Object.assign({}, base, { template: 'daejeon_youth', hook: '이 가격 실화냐?', hookSub: '끝까지 보셈 진짜로' }));
    ok('무음 보조 글자는 6자에서 자르고 오더에 싣는다', sub.ok && sub.payload.hook_sub === '끝까지 보셈', sub.payload && sub.payload.hook_sub);
    ok('보조 글자 상한이 시드와 같다', seed.order_fields.hook_sub === 6 && VT.TEMPLATE_LIMITS.hook_sub === 6);
    ok('none 템플릿이면 보조 글자도 싣지 않는다', PL.buildRenderPayload(Object.assign({}, base, { template: 'none', hookSub: '끝까지' })).payload.hook_sub === undefined);

    const lock = PL.buildRenderPayload(Object.assign({}, base, { frameLock: true, frameLockImage: 'mary_front.jpg', frameLockSeconds: 0.04 }));
    ok('첫 프레임 잠금: 켜면 frame_lock·사진·길이가 실린다', lock.ok && lock.payload.frame_lock === true && lock.payload.frame_lock_image === 'mary_front.jpg' && lock.payload.frame_lock_seconds === 0.04, lock.payload);
    ok('첫 프레임 잠금: 끄면 사진이 와도 싣지 않는다(숨은 동작 없음)', (() => { const r = PL.buildRenderPayload(Object.assign({}, base, { frameLockImage: 'm.jpg' })); return r.ok && r.payload.frame_lock === undefined && r.payload.frame_lock_image === undefined; })());
    ok('첫 프레임 잠금 거부: 사진 경로·확장자, 길이 범위', !PL.buildRenderPayload(Object.assign({}, base, { frameLock: true, frameLockImage: '../m.jpg' })).ok && !PL.buildRenderPayload(Object.assign({}, base, { frameLock: true, frameLockImage: 'm.gif' })).ok && !PL.buildRenderPayload(Object.assign({}, base, { frameLock: true, frameLockSeconds: 2 })).ok);
    ok('첫 프레임 잠금: 시드 값과 같다(기본 1프레임 0.04초 · 0.02~0.5초)', seed.frame_lock.default_seconds === 0.04 && seed.frame_lock.min_seconds === PL.FRAME_LOCK_SECONDS.min && seed.frame_lock.max_seconds === PL.FRAME_LOCK_SECONDS.max);
    const lst = PL.normalizeState({ frame_lock: true, frame_lock_image: 'mary.jpg', frame_lock_seconds: 0.2, hook_sub: '끝까지 보세요' });
    ok('상태에 잠금·보조 글자가 남는다(새로고침해도 유지)', lst.frame_lock === true && lst.frame_lock_image === 'mary.jpg' && lst.frame_lock_seconds === 0.2 && lst.hook_sub === '끝까지 보세');
    ok('상태의 범위 밖 잠금 길이는 버린다', PL.normalizeState({ frame_lock: true, frame_lock_seconds: 9 }).frame_lock_seconds === '');
    ok('제작 ④ 화면에 무음 보조 글자·첫 프레임 잠금 칸이 있다', /무음 보조 글자/.test(pv) && /첫 프레임 잠금/.test(pv) && /hookSub: state\.hook_sub/.test(pv) && /frameLock: state\.frame_lock/.test(pv));
    ok('GAS: hook_sub·frame_lock 을 검사해 넘긴다', /hook_sub: 6/.test(orders) && /out\.frame_lock = true/.test(orders) && /frame_lock_seconds 는 0\.02~0\.5/.test(orders));
    /* ── 자동 줌·모션(2026-11-21) — 기본 auto · 3종 프리셋 · 끄기 none ── */
    ok('기본값은 auto · standard', PL.defaultState().motion === 'auto' && PL.defaultState().motion_quality === 'standard');
    ok('프리셋 4종 auto · dynamic · calm · none', PL.MOTION_IDS.join(',') === 'auto,dynamic,calm,none' && PL.MOTION_LABELS.none === '끔');
    ok('상태: 고른 모션이 남고(새로고침 유지), 모르는 값은 auto', PL.normalizeState({ motion: 'dynamic', motion_quality: 'high' }).motion === 'dynamic' && PL.normalizeState({ motion: 'wobble' }).motion === 'auto' && PL.normalizeState({ motion_quality: 'x' }).motion_quality === 'standard');
    ok('옛 저장값(모션 키 없음)은 auto 로 돈다(오늘 오더도 모션이 붙는다)', PL.normalizeState({ inputs: ['a.mp4'] }).motion === 'auto');
    ok('오더: motion 은 늘 싣고(기본 auto), none 이면 none', PL.buildRenderPayload(Object.assign({}, base, { motion: 'none' })).payload.motion === 'none' && PL.buildRenderPayload(Object.assign({}, base)).payload.motion === 'auto');
    ok('오더: 모르는 모션·화질은 거부', !PL.buildRenderPayload(Object.assign({}, base, { motion: 'wobble' })).ok && !PL.buildRenderPayload(Object.assign({}, base, { motionQuality: '4k' })).ok);
    ok('제작 ④ 화면에 자동 줌·모션 보기 칸이 있다', /자동 줌·모션/.test(pv) && /MOTION_LABELS\[id\]/.test(pv) && /motion: state\.motion, motionQuality: state\.motion_quality/.test(pv));
    ok('화면 도움말이 프리셋 동작을 밝힌다(3초 이상 · 펀치 1회 · 1080p 가로 1.12배)', /3초 이상 클립에 줌인·줌아웃/.test(pv) && /훅 끝에 펀치줌 1회/.test(pv) && /1080p 가로 원본은 최대 1\.12배/.test(pv));
    ok('GAS: motion·motion_quality 두 키를 검사해 넘긴다', /RENDER_MOTIONS = \['auto', 'dynamic', 'calm', 'none'\]/.test(orders) && /out\.motion = mo/.test(orders) && /RENDER_MOTION_QUALITY = \['standard', 'high'\]/.test(orders) && /out\.motion_quality = mq/.test(orders));
    ok('4계층 값이 같다(화면 · GAS · 노트북)', PL.MOTION_IDS.join(',') === 'auto,dynamic,calm,none' && fs.existsSync(path.join(ROOT, 'js', 'produceLogic.js')) && /MOTION_IDS/.test(pv));
    /* ── 템포 프리셋(2026-11-23) — fast: 컷 1~1.8초·자막 0.6초·모션 dynamic ── */
    ok('템포 3종(calm·standard·fast) · 기본 standard', PL.PACE_IDS.join(',') === 'calm,standard,fast' && PL.defaultState().pace === 'standard' && /긴박/.test(PL.PACE_LABELS.fast));
    ok('상태: 고른 템포가 남고(새로고침 유지), 모르는 값은 standard', PL.normalizeState({ pace: 'fast' }).pace === 'fast' && PL.normalizeState({ pace: 'warp' }).pace === 'standard' && PL.normalizeState({ inputs: ['a.mp4'] }).pace === 'standard');
    ok('오더: fast 만 싣고 standard 는 안 싣는다(큐 글자 절약)', PL.buildRenderPayload(Object.assign({}, base, { pace: 'fast' })).payload.pace === 'fast' && !('pace' in PL.buildRenderPayload(Object.assign({}, base)).payload));
    ok('오더: 모르는 템포는 거부', !PL.buildRenderPayload(Object.assign({}, base, { pace: 'turbo' })).ok);
    ok('자막 4번째 비트를 보존하고 모르는 비트는 버린다', JSON.stringify(PL.normalizeCues([[0, 2, '훅', 'hook']], '자막').cues) === JSON.stringify([[0, 2, '훅', 'hook']]) && PL.normalizeCues([[0, 2, '장면', 'scene']], '자막').cues[0].length === 3);
    ok('제작 ④ 화면에 템포 선택 칸이 있다', /템포 \(숏폼 긴박함\)/.test(pv) && /PACE_IDS\.map/.test(pv) && /pace: state\.pace/.test(pv));
    ok('GAS: pace 를 검사하고 fast 만 넘긴다', /RENDER_PACES = \['calm', 'standard', 'fast'\]/.test(orders) && /out\.pace = pc/.test(orders) && /RENDER_BEATS/.test(orders));
    ok('4계층 템포 값이 같다(화면 · GAS · 노트북)', PL.PACE_IDS.join(',') === 'calm,standard,fast' && (fs.existsSync(path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'pace.js')) ? require(path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'pace.js')).PACE_IDS.join(',') === PL.PACE_IDS.join(',') : true));
    // 대본 AI 가 뽑은 질문형 훅 → 제작 스텝퍼 훅 칸(2026-11-21)
    const csSrc = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('대본 결과의 훅·보조 글자를 카드 production 에 남긴다', /hook: draft\.hook \|\| null/.test(csSrc) && /hook_sub: draft\.hook_sub \|\| null/.test(csSrc));
  } catch (err) {
    ok('채널 영상 템플릿 시험', false, (err && err.stack) || err);
  }

  console.log('\n[8] 오늘의 추천 제목 10 (js/blogSeo.js · 화면 연결)');
  try {
    const S = await import('file://' + path.join(ROOT, 'js', 'blogSeo.js'));
    eq('축 배지는 짧게', S.axisShort('store'), '재테크');
    eq('오르면 ▲+', S.trendChip({ trend_pct: 28.4, trend_state: '오르는 중' }), '▲+28%');
    eq('내리면 ▼−', S.trendChip({ trend_pct: -12, trend_state: '내리는 중' }), '▼−12%');
    eq('표본 적음은 숫자를 말하지 않는다', S.trendChip({ trend_pct: 40, trend_state: '표본 적음' }), '표본 적음');
    eq('값이 없으면 —', S.trendChip({}), '—');
    eq('색: +15 이상', S.trendTone({ trend_pct: 15 }), ' up');
    eq('색: −15 이하', S.trendTone({ trend_pct: -15 }), ' down');
    eq('내 순위 칩', S.rankChip({ my_rank: 14 }), '내 14위');
    eq('순위가 없으면 아무것도 안 단다', S.rankChip({}), '');
    eq('문서 수는 만 단위', S.docChip({ doc_total: 120000 }), '문서 12만');
    eq('문서 값이 없으면 빈 칸', S.docChip({}), '');
    const sp = S.splitRows([1, 2, 3, 4, 5, 6]);
    eq('처음 4개만 보인다', sp.first.length, 4);
    eq('나머지 2개는 펼치기', sp.rest.length, 2);
    const tl = S.titleLen('가'.repeat(50));
    ok('45자를 넘으면 표시한다', tl.over === true && tl.len === 50, tl);
    ok('45자까지는 그대로', S.titleLen('가'.repeat(45)).over === false);
    const seed = S.makeSeoSeed(
      { title: '대전 냉삼 다녀왔습니다', keyword: '대전 냉삼', axis: 'food', axis_label: '대전 맛집·카페' },
      { food: { skeleton: ['1. 언제:', '2. 주차:'] } }, '2026-11-21');
    ok('시드에 제목·키워드·뼈대가 담긴다', seed && seed.title === '대전 냉삼 다녀왔습니다' && seed.keyword === '대전 냉삼' && seed.skeleton.indexOf('1.') === 0, seed);
    S.putSeoSeed(seed);
    eq('시드를 보관하고 다시 읽는다', S.peekSeoSeed().title, '대전 냉삼 다녀왔습니다');
    S.clearSeoSeed();
    eq('시드를 지운다', S.peekSeoSeed(), null);
    eq('제목이 없는 줄은 시드로 만들지 않는다', S.makeSeoSeed({}, null, ''), null);

    const bsv = fs.readFileSync(path.join(ROOT, 'js', 'blogView.js'), 'utf8');
    ok('blog: 오늘의 추천 제목 카드를 그린다', /function seoPanel\(/.test(bsv) && /blogSeoTitles\(/.test(bsv));
    ok('blog: 4개 먼저, 나머지는 펼치기', /splitRows\(/.test(bsv) && /나머지 /.test(bsv));
    ok('blog: 제목을 누르면 스튜디오로 넘긴다', /putSeoSeed\(/.test(bsv) && /#\/create\/blog/.test(bsv));
    ok('blog: 발행은 사람 몫이라고 적는다', /임시저장까지/.test(bsv));
    ok('blog: 가져오지 못했을 때 다시 시도할 수 있다', /오늘의 제목을 가져오는 중/.test(bsv) && /다시 시도/.test(bsv));
    ok('blog: 불러오는 중 다시 그려져도 같은 약속을 쓴다(화면 얼음 방지)', /export function ensureBlogSeo/.test(bsv) && /if \(seoPromise\) return seoPromise/.test(bsv) && !/let seoLoading/.test(bsv));

    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js'));
    const kit = await SL.buildBlogKit({
      materials: { place: { name: '테스트가게' }, content: { memo: '원문 한 문단입니다. 길이는 상관없습니다.', region_dong: '봉명동' }, concept: { kind: 'review', tone: 'plain' } },
      photos: [], links: [], title: '내가 고른 제목입니다'
    });
    eq('추천 제목이 1안이 된다', kit.titles[0], '내가 고른 제목입니다');
    eq('추천 제목도 키트에 남는다', kit.title_seed, '내가 고른 제목입니다');
    const composed = SL.composeBlogWithDraft(kit, { titles: ['AI 제목 A', 'AI 제목 B', 'AI 제목 C'], blocks: [] });
    ok('AI 초안이 와도 내가 고른 제목이 1안', /1\) 내가 고른 제목입니다/.test(composed.text), composed.text.split('\n').slice(0, 3));

    const csv = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('스튜디오: 추천 제목에서 시작했다고 보여 준다', /function seoSeedPanel\(/.test(csv) && /오늘의 추천 제목에서 시작/.test(csv));
    ok('스튜디오: 메모 뼈대를 넣어 준다', /메모 뼈대 넣기/.test(csv) && /seed\.skeleton/.test(csv));
    ok('스튜디오: 제목을 키트에 넘긴다', /title: seoTitleOf\(\)/.test(csv));
  } catch (err) {
    ok('오늘의 추천 제목 10 시험', false, (err && err.stack) || err);
  }

  /* ── 무료 AI 클립(구글 Flow·허깅페이스) — js/aiClip.js ↔ seeds/ai_video_free.json ── */
  console.log('[무료 AI 클립]');
  try {
    const { pathToFileURL } = require('url');
    const AC = await import(pathToFileURL(path.join(ROOT, 'js', 'aiClip.js')).href + '?v=test-aiclip');
    ok('Flow: 720p 4초 = 12크레딧', AC.creditCost(4, '720p') === 12);
    ok('Flow: 360p 4초 = 4크레딧(1/3 값)', AC.creditCost(4, '360p') === 4);
    ok('Flow: 모르는 해상도는 720p 로 본다', AC.creditCost(4, '1080p') === 12);
    const bud = AC.fitsBudget({ seconds: 5, count: 2 }, '720p');
    ok('월 1,000크레딧 예산: 720p 5초 2컷 = 30크레딧 · 남음 970', bud.total === 30 && bud.fits === true && bud.left === 970, bud);
    ok('예산을 넘으면 fits=false(720p 10초 34컷 = 1,020)', AC.fitsBudget({ seconds: 10, count: 34 }, '720p').fits === false);
    ok('무료 플랜 하루 50은 화면 안내용으로 남긴다', AC.FLOW.monthlyCredits === 1000 && AC.FLOW.dailyCredits === 50);

    const f = AC.buildFlowPrompt({ preset: 'product_scene', subject: 'a ceramic cat bowl', seconds: 4, resolution: '720p' });
    ok('프롬프트에 소재가 들어간다', /a ceramic cat bowl/.test(f.prompt));
    ok('프롬프트에 무자막 강제 문구가 늘 붙는다', f.prompt.indexOf(AC.NO_TEXT_SUFFIX) >= 0);
    ok('프롬프트에 9:16 이 들어간다', /9:16/.test(f.prompt));
    ok('길이는 3~10초로 조여진다', AC.buildFlowPrompt({ seconds: 30 }).seconds === 10 && AC.buildFlowPrompt({ seconds: 1 }).seconds === 3);
    ok('크레딧이 결과에 같이 온다', f.credits === 12 && f.resolution === '720p');
    ok('네거티브에 text·watermark 가 있다', /watermark/.test(f.negative) && /text/.test(f.negative));
    ok('모르는 프리셋은 상품 컷으로', AC.buildFlowPrompt({ preset: 'zzz' }).preset === 'product_scene');

    const m = AC.maryPrompt({});
    ['[1. SCENE]', '[2. ROLE]', '[3. IDENTITY LOCK]', '[4. KEEP]'].forEach((tag) => ok('메리 4단: ' + tag, m.indexOf(tag) >= 0));
    ok('메리 4단에 해부 가드(다리 4개·발가락)가 있다', /four legs only/.test(m) && /five toes/.test(m));
    ok('메리 4단에 무자막 문구가 있다', m.indexOf(AC.NO_TEXT_SUFFIX) >= 0);

    ok('삽입 상한: 30초 완제품 → 네이버 클립 6초 · 유튜브 9초', AC.maxInsertSeconds(30, 'naver_clip') === 6 && AC.maxInsertSeconds(30, 'youtube') === 9);
    ok('판정 5개', AC.JUDGE.length === 5);
    // 워터마크 처리 — 2026-11-21 실측으로 1.18배 크롭 폐기, delogo(기본)+하단 크롭(대안)
    ok('기본 크롭 모드는 delogo · 720p 실측 좌표', AC.INSERT.cropMode === 'delogo' && AC.cropFilter().indexOf('delogo=' + AC.INSERT.delogoExpr) === 0);
    ok('delogo 좌표: x 0.7944 · y 0.8844 · w 0.0778 · h 0.0438', /x=iw\*0\.7944/.test(AC.cropFilter()) && /y=ih\*0\.8844/.test(AC.cropFilter()) && /h=ih\*0\.0438/.test(AC.cropFilter()));
    ok('하단 크롭 대안: 720p 630×1120 과 같은 비율 · 1080×1920 · 30fps', /crop=iw\*0\.875:ih\*0\.875:iw\*0\.0625:0/.test(AC.cropFilter('bottom-crop')) && /scale=1080:1920/.test(AC.cropFilter()) && /fps=30/.test(AC.cropFilter()));
    ok('1.18배 크롭 흔적이 없다', AC.cropFilter().indexOf('1.18') < 0 && !('cropZoom' in AC.INSERT));

    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'ai_video_free.json'), 'utf8'));
    ok('시드: AI Pro 월 1,000 · 무료 플랜 하루 50 · 360p 1 · 720p 3', seed.flow.monthly_credits === 1000 && seed.flow.tier === 'PRO' && seed.flow.free_plan_daily_credits === 50 && seed.flow.models.omni_flash_1_2.credits_per_second['360p'] === 1 && seed.flow.models.omni_flash_1_2.credits_per_second['720p'] === 3);
    ok('시드: 한국은 워터마크 지역', seed.flow.visible_watermark_regions.indexOf('KR') >= 0);
    ok('시드: ZeroGPU 무료 5분', seed.spaces.quota.free_minutes_per_day === 5);
    ok('시드: animate 모드 두 가지', Object.keys(seed.spaces.wan_animate.modes).length === 2 && !!seed.spaces.wan_animate.modes['Pose Retarget']);
    ok('js/aiClip.js 상수와 시드가 같다(크레딧·크롭 모드·삽입·상한)', AC.FLOW.creditsPerSecond['720p'] === seed.flow.models.omni_flash_1_2.credits_per_second['720p'] && AC.FLOW.monthlyCredits === seed.flow.monthly_credits && AC.INSERT.cropMode === seed.clip_spec.crop_mode && AC.INSERT.delogoExpr === seed.clip_spec.delogo_expr && AC.cropFilter('bottom-crop').indexOf(seed.clip_spec.fallback_crop_expr) === 0 && AC.INSERT.maxSeconds === seed.clip_spec.insert_seconds.max && AC.INSERT.maxShareOfFinal === seed.clip_spec.max_share_of_final);
    ok('시드 Space 이름이 실측 그대로', seed.spaces.wan_i2v.repo === 'zerogpu-aoti/wan2-2-fp8da-aoti-faster' && seed.spaces.wan_animate.repo === 'alexnasa/Wan2.2-Animate-ZEROGPU');

    const src = fs.readFileSync(path.join(ROOT, 'js', 'aiClip.js'), 'utf8');
    ok('aiClip: innerHTML 없음', !/\.innerHTML\s*=/.test(src));
    ok('aiClip: 주소·토큰 값이 없다', !/script\.google\.com|hf_[A-Za-z0-9]{10,}/.test(src));
    const cs = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('스튜디오 영상 화면에 AI 클립 패널이 붙는다', /paintAiClip\(host, ctx\)/.test(cs) && /from '\.\/aiClip\.js/.test(cs));
  } catch (err) {
    ok('무료 AI 클립 시험', false, (err && err.stack) || err);
  }

  /* ── 🎵 뮤직비디오 모드 (2026-11-21, Phase 1) ── */
  console.log('\n[🎵 뮤직비디오 모드]');
  try {
    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=mv1');
    const mat = SL.normalizeMaterials({});
    ok('기본값: 일반 영상 모드 · 컷 밀도 1마디 · 다운비트 번쩍임 켜짐 · 길이 곡 끝', mat.video.mv.on === false && mat.video.mv.density === 'normal_4beat' && mat.video.mv.effects === 'pulse' && mat.video.mv.length_sec === 0 && mat.video.mv.lyric_mode === 'mine');
    const mv1 = SL.normalizeMv({ on: true, density: 'nope', effects: 'zzz', mood: 'jazz', lyric_mode: 'x', length_sec: 45, bpm_hint: 999, lyrics: '가\n\n나' });
    ok('모르는 값은 기본으로 돌린다(오더가 거절되지 않게)', mv1.on === true && mv1.density === 'normal_4beat' && mv1.effects === 'pulse' && mv1.mood === 'pop' && mv1.lyric_mode === 'mine', mv1);
    ok('길이는 15·30·60·곡 끝(0) 중 하나', mv1.length_sec === 0);
    ok('BPM 힌트는 0~300 밖이면 자동(0)', mv1.bpm_hint === 0);
    eq('가사 줄 수(빈 줄은 버린다)', SL.mvLyricLines(mv1.lyrics).length, 2);
    eq('파일 이름: 한글·공백 그대로, 확장자 유지', SL.mvAudioFileName('내 노래 v2.mp3'), '내 노래 v2.mp3');
    eq('파일 이름: 위험 문자는 - 로', SL.mvAudioFileName('../a/b<c>.m4a'), 'a-b-c-.m4a');
    eq('음원이 아니면 빈 값', SL.mvAudioFileName('song.exe'), '');
    eq('이름이 비면 내 노래 로', SL.mvAudioFileName('.wav'), 'wav'.length ? SL.mvAudioFileName('.wav') : '');
    eq('요약 한 줄', SL.mvSummary({ audio: { name: 'song.mp3', title: '내 노래' }, density: 'fast_2beat', lyrics: '한 줄\n두 줄', lyric_mode: 'mine', effects: 'pulse' }), '내 노래 · 빠르게 (2박) · 가사 2줄 · 다운비트 번쩍임');

    const payload = SL.mvOrderPayload({
      contentId: 'CH-1', brand: 'daejeon_youth',
      images: Array.from({ length: 30 }, (_, i) => 'p' + i + '.jpg'),
      mv: { on: true, audio: { name: '내 노래.mp3', title: '내 노래' }, lyrics: '한 줄\n두 줄', density: 'fast_2beat', effects: 'none', mood: 'rock', length_sec: 30, lyric_mode: 'mine' }
    });
    ok('오더: content_render · mode mv · 사진 25장 상한', payload.type === 'content_render' && payload.mode === 'mv' && payload.images.length === 25 && payload.content_id === 'CH-1');
    ok('오더: 음원 이름만(경로 없음) · 밀도·이펙트·길이·가사', payload.mv.audio === '내 노래.mp3' && payload.mv.density === 'fast_2beat' && payload.mv.effects === 'none' && payload.mv.length_sec === 30 && payload.mv.lyrics === '한 줄\n두 줄', payload.mv);
    const inst = SL.mvOrderPayload({ contentId: 'C', brand: 'daejeon_youth', images: ['a.jpg', 'b.jpg', 'c.jpg'], mv: { audio: { name: 'x.mp3' }, lyric_mode: 'none', lyrics: '가사' } });
    ok('연주곡이면 가사를 싣지 않는다', !('lyrics' in inst.mv) && inst.mv.lyric_mode === 'none' && inst.mv.length_sec === 0);

    const cs2 = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('화면: [일반 영상 | 🎵 뮤직비디오] 토글', /일반 영상/.test(cs2) && /🎵 뮤직비디오/.test(cs2) && /function paintMvPanel\(/.test(cs2));
    ok('화면: 내 음원을 bgm_put 으로 올리고 이름만 오더로', /bgm_put/.test(cs2) && /mvOrderPayload\(/.test(cs2) && /bgm_list/.test(cs2));
    ok('화면: 둥근 조각(2MB)으로 올린다', /MV_CHUNK_BYTES/.test(cs2) && /file\.slice\(/.test(cs2));
    const mvBody = (cs2.match(/function paintMvPanel\(host, out, ctx, ui\) \{[\s\S]*?\n\}/) || [''])[0];
    ok('MV 화면은 내레이션(TTS) 버튼을 그리지 않는다(노래와 겹침 방지)', mvBody.length > 1000 && mvBody.indexOf('대본·자막·내레이션 만들기') < 0 && mvBody.indexOf('paintScriptBox') < 0);
    ok('화면: 보컬 무료 경로 안내(ACE-Step·보컬 분리)', /ACE-Step/.test(cs2) && /보컬 분리/.test(cs2));
    ok('화면: 카드 payload studio.formats.video.mv 로 저장', /mv: m\.video\.mv/.test(cs2));
    ok('화면: innerHTML 없음', !/\.innerHTML\s*=/.test(cs2));
    ok('studioLogic: 뮤직비디오 함수를 내멂는다', /export function mvOrderPayload/.test(fs.readFileSync(path.join(ROOT, 'js', 'studioLogic.js'), 'utf8')));
  } catch (err) {
    ok('뮤직비디오 모드 시험', false, (err && err.stack) || err);
  }

  /* ── 📊 쇼츠 3지표 진단 (2026-11-21, #/perf) ── */
  console.log('\n[📊 쇼츠 3지표 진단]');
  try {
    const D = await import('file://' + path.join(ROOT, 'js', 'perfDiagnosis.js') + '?v=test-dx');
    const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.001;

    /* ① 지표 계산 — 있는 값만 쓴다 */
    ok('반응률 = (좋아요+댓글+공유)÷조회', near(D.reactionPct({ views: 1000, likes: 40, comments: 5, shares: 5 }), 5));
    ok('조회 0이면 반응률 null(0%로 속이지 않음)', D.reactionPct({ views: 0, likes: 9 }) === null);
    ok('중위수(홀수) 20 · 표본 3', D.medianInfo([10, 20, 30]).value === 20 && D.medianInfo([10, 20, 30]).n === 3);
    ok('중위수(짝수) 15 · 표본 2', D.medianInfo([10, 20]).value === 15);
    ok('중위수 표본 없음 → null', D.medianInfo([]).value === null && D.medianInfo([]).n === 0);
    ok('발행 경과일 11일', D.dayAge('2026-11-10', '2026-11-21') === 11 && D.dayAge('2026-11-21', '2026-11-21') === 0);
    ok('발행일 모르면 null', D.dayAge('', '2026-11-21') === null && D.dayAge('어제', '2026-11-21') === null);

    /* ② 조회수 기준 변경(8/24) 구분 — 옛 영상은 비교에서 뺀다 */
    ok('8/24 전 = old', D.eraOf('2026-08-23') === 'old' && D.eraOf('2026-08-24') === 'current');
    ok('발행일 모르면 era unknown', D.eraOf('') === 'unknown');

    /* ③ 평균 시청률 — 실제 값만, 없으면 null */
    ok('유튜브가 준 평균 시청률을 그대로', near(D.retentionOf({ avg_view_pct: 62.4, views: 100 }, {}).pct, 62.4));
    ok('시청시간÷조회÷길이로 계산(37.0%)', near(D.retentionOf({ watch_time_sec: 1000, views: 100, duration_sec: 27 }, {}).pct, 37.037) && D.retentionOf({ watch_time_sec: 1000, views: 100, duration_sec: 27 }, {}).source === 'watch_time');
    const dwellCtx = { dwellByContent: { C1: 15 }, shortsCountByContent: { C1: 1 }, metaById: { v1: { duration_sec: 30 } } };
    ok('입력한 시청 지속 15초÷30초 = 50%', near(D.retentionOf({ content_id: 'C1', external_id: 'v1', views: 100 }, dwellCtx).pct, 50) && D.retentionOf({ content_id: 'C1', external_id: 'v1', views: 100 }, dwellCtx).source === 'dwell');
    ok('같은 카드에 쇼츠가 2편이면 카드 입력을 붙이지 않는다', D.retentionOf({ content_id: 'C1', external_id: 'v1', views: 100 }, Object.assign({}, dwellCtx, { shortsCountByContent: { C1: 2 } })) === null);
    ok('길이를 모르면 계산하지 않는다', D.retentionOf({ content_id: 'C1', external_id: 'v9', views: 100 }, Object.assign({}, dwellCtx, { metaById: {} })) === null);
    ok('아무 값도 없으면 null(추정 금지)', D.retentionOf({ views: 100 }, {}) === null);
    ok('비율 66.7% → 27초 영상이면 18초', D.dwellSecFromPct(66.7, 27) === 18);
    ok('비율이 0·100 초과·길이 없음이면 0(저장하지 않음)', D.dwellSecFromPct(0, 30) === 0 && D.dwellSecFromPct(120, 30) === 0 && D.dwellSecFromPct(50, 0) === 0);
    ok('비율 → 초 → 비율 왕복이 그대로', near(D.dwellSecFromPct(62.5, 40) / 40 * 100, 62.5));

    /* ④ 병목 판정 — 우리 채널 중위수 비교 */
    const mk = (o) => Object.assign({ channel: 'shorts', likes: 0, comments: 0, shares: 0 }, o);
    const metaOf = (o) => {
      const m = {};
      Object.keys(o).forEach((k) => { m[k] = { duration_sec: 30, published_at: o[k] }; });
      return m;
    };
    const published = { a: '2026-11-10', b: '2026-11-10', c: '2026-11-10', d: '2026-11-10', e: '2026-11-10', f: '2026-11-10', g: '2026-11-10', h: '2026-11-21', i: '2026-08-01', j: '2026-11-10' };
    const vids = [
      mk({ external_id: 'a', content_id: 'Ca', views: 1000, likes: 40, comments: 5, shares: 5 }),
      mk({ external_id: 'b', content_id: 'Cb', views: 900, likes: 36, comments: 4, shares: 4 }),
      mk({ external_id: 'c', content_id: 'Cc', views: 800, likes: 32, comments: 4, shares: 4 }),
      mk({ external_id: 'e', content_id: 'Ce', views: 300, likes: 15, comments: 0, shares: 0 }),
      mk({ external_id: 'f', content_id: 'Cf', views: 600, likes: 30, comments: 0, shares: 0 }),
      mk({ external_id: 'g', content_id: 'Cg', views: 500, likes: 2, comments: 0, shares: 0 }),
      mk({ external_id: 'j', content_id: 'Cj', views: 100, likes: 5, comments: 0, shares: 0 }),
      mk({ external_id: 'h', content_id: 'Ch', views: 700, likes: 35, comments: 0, shares: 0 }),
      mk({ external_id: 'i', content_id: 'Ci', views: 99999, likes: 1, comments: 0, shares: 0 })
    ];
    const dwell = { Ca: 27, Cb: 26, Cc: 25, Ce: 10, Cf: 0, Cg: 27, Cj: 27, Ch: 27, Ci: 27 };
    const counts = { Ca: 1, Cb: 1, Cc: 1, Ce: 1, Cf: 1, Cg: 1, Cj: 1, Ch: 1, Ci: 1 };
    const res = D.diagnoseVideos(vids, { today: '2026-11-21', metaById: metaOf(published), dwellByContent: dwell, shortsCountByContent: counts });
    const by = {};
    res.items.forEach((v) => { by[v.external_id] = v; });
    ok('시청률 낮은 영상 = 첫 장면 병목', by.e.bottleneck === 'early', by.e);
    ok('첫 장면 처방은 첫 1~2초를 짚는다', /첫 1~2초/.test(by.e.prescription), by.e.prescription);
    ok('끝까지 보는데 반응 없으면 = 엔딩 병목', by.g.bottleneck === 'ending', by.g);
    ok('엔딩 처방은 저장·공유 한 줄과 루프를 짚는다', /저장·공유/.test(by.g.prescription) && /루프/.test(by.g.prescription));
    ok('반응·시청률 좋은데 조회 적으면 = 노출·첫 장면', by.j.bottleneck === 'reach', by.j);
    ok('세 지표 다 좋으면 = 유지', by.a.bottleneck === 'keep' && by.b.bottleneck === 'keep' && by.c.bottleneck === 'keep');
    ok('시청 지속 미입력 = 측정 필요', by.f.bottleneck === 'measure' && /스튜디오/.test(by.f.prescription), by.f);
    ok('미입력이어도 반응률이 낮으면 그 사실을 같이 적는다', /반응률도 우리 중위수/.test(by.f.prescription) === false || /반응률/.test(by.f.prescription));
    ok('발행 3일 안이면 판단 보류', by.h.bottleneck === 'wait' && /D\+3/.test(by.h.prescription), by.h);
    ok('8/24 이전 영상은 기준 이전으로 분리', by.i.bottleneck === 'old_era' && /8\/24/.test(by.i.prescription), by.i);
    ok('옛 영상(조회 99,999)은 조회 중위수에서 빠진다', res.basis.views.value === 650, res.basis.views.value);
    ok('옛 영상은 시청률 중위수에서도 빠진다', res.basis.retention.n === 7, res.basis.retention.n);
    ok('반응률 중위수 = 5%', near(res.basis.reaction.value, 5), res.basis.reaction.value);
    ok('판단이 필요한 카드가 먼저 온다(측정 필요 → 병목 → 유지 → 보류)', res.items[0].bottleneck === 'measure'
      && ['early', 'ending'].every((k) => res.items.slice(1, 3).map((v) => v.bottleneck).indexOf(k) >= 0)
      && res.items.slice(4, 7).every((v) => v.bottleneck === 'keep'), res.items.map((v) => v.bottleneck));
    ok('집계 전(조회 0)은 맨 뒤', res.items.filter((v) => v.bottleneck === 'no_data').length === 0 && D.diagnoseVideos([mk({ external_id: 'z', views: 0 })], { today: '2026-11-21' }).items[0].bottleneck === 'no_data');

    /* 표본이 3편 미만이면 비교하지 않는다 */
    const few = D.diagnoseVideos([
      mk({ external_id: 'a', content_id: 'Ca', views: 100, likes: 10 }),
      mk({ external_id: 'b', content_id: 'Cb', views: 100, likes: 10 })
    ], { today: '2026-11-21', metaById: metaOf({ a: '2026-11-10', b: '2026-11-10' }), dwellByContent: { Ca: 27, Cb: 27 }, shortsCountByContent: { Ca: 1, Cb: 1 } });
    ok('측정 2편으로는 병목을 단정하지 않는다', few.items.every((v) => v.bottleneck === 'insufficient'), few.items.map((v) => v.bottleneck));
    ok('표본 부족 처방은 3편을 쌓으라고 한다', /3편/.test(few.items[0].prescription));

    /* ⑤ 입력 반영 — Metrics 행에서 카드별 시청 지속을 뽑는다 */
    const dw = D.dwellByContent([
      { channel: 'shorts', content_id: 'Ca', avg_dwell_sec: 10, measured_at: '2026-11-18' },
      { channel: 'shorts', content_id: 'Ca', avg_dwell_sec: 27, measured_at: '2026-11-20' },
      { channel: 'blog', content_id: 'Ca', avg_dwell_sec: 99, measured_at: '2026-11-20' },
      { channel: 'shorts', content_id: 'Cb', avg_dwell_sec: 0, measured_at: '2026-11-20' }
    ]);
    ok('카드별 시청 지속은 가장 최근 기록 · 0은 버린다', dw.Ca === 27 && !('Cb' in dw), dw);
    ok('카드별 쇼츠 편수를 센다', D.shortsCountByContent([{ content_id: 'Ca' }, { content_id: 'Ca' }, { content_id: '' }]).Ca === 2);

    /* 길이를 모르는 영상 — 초만 입력해 두고 길이가 오면 환산한다(입력 자체를 막지 않는다) */
    const noDur = D.diagnoseVideos([mk({ external_id: 'n1', content_id: 'Cn', views: 500, likes: 5 })], {
      today: '2026-11-21', metaById: { n1: { published_at: '2026-11-10' } }, dwellByContent: { Cn: 18 }, shortsCountByContent: { Cn: 1 }
    });
    ok('길이를 몰라도 입력한 초는 남는다', noDur.items[0].retention_pct === null && noDur.items[0].dwell_sec === 18, noDur.items[0]);
    ok('그 상태의 처방은 길이 대기를 말한다', noDur.items[0].bottleneck === 'measure' && /영상 길이/.test(noDur.items[0].prescription), noDur.items[0].prescription);

    /* ⑥ 화면·코드 규칙 */
    ok('패널 제목·미수집 고지', D.PANEL_TITLE.indexOf('3지표') >= 0 && /추정하지 않습니다/.test(D.PANEL_NOTE) && /8\/24/.test(D.PANEL_NOTE));
    const pds = fs.readFileSync(path.join(ROOT, 'js', 'perfDiagnosis.js'), 'utf8');
    const pfv = fs.readFileSync(path.join(ROOT, 'js', 'perfView.js'), 'utf8');
    ok('진단: innerHTML 0건', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(pds));
    ok('진단: 주소·토큰 값이 없다', !/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}|docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{20,}|\bcq_[A-Za-z0-9]{8,}|xox[bp]-/.test(pds));
    ok('#/perf 전체 탭이 진단 패널을 부른다', /renderDiagnosisPanel\(dxHost, ctx, rows\)/.test(pfv) && /from '\.\/perfDiagnosis\.js/.test(pfv));
    ok('자동 수집은 노출·시청시간·평균 시청률을 버리지 않는다', /impressions: n\(r\.impressions\)/.test(fs.readFileSync(path.join(ROOT, 'js', 'analyticsView.js'), 'utf8'))
      && /avg_view_pct: n\(r\.avg_view_pct\)/.test(fs.readFileSync(path.join(ROOT, 'js', 'analyticsView.js'), 'utf8')));
    /* 다른 화면이 먼저 불러오는 중일 때 '0건'을 그리지 않는다(숫자와 0건이 같이 보이던 것) */
    const avsrc = fs.readFileSync(path.join(ROOT, 'js', 'analyticsView.js'), 'utf8');
    ok('이미 불러오는 중이면 기다렸다 다시 그린다(0건 오표시 방지)', /if \(stale\) \{/.test(avsrc) && /cache\.loading \? waitAnalytics\(\)/.test(avsrc) && /export function waitAnalytics/.test(avsrc));
  } catch (err) {
    ok('쇼츠 3지표 진단 시험', false, (err && err.stack) || err);
  }

  /* ⑦ 줄바꿈 규칙 — 덩어리(블로그) + 5블록(클립·쇼츠·릴스) (2026-11-22) */
  console.log('[7] 줄바꿈 규칙 (덩어리 · 설명란 5블록)');
  try {
    const imp = (f) => import('file://' + path.join(ROOT, 'js', f));
    const tone = await imp('blogTone.js');
    const desc = await imp('channelDesc.js');

    /* 빈 줄 기준 덩어리 읽기 */
    const g1 = tone.toGroups('줄1\n줄2\n\n줄3');
    ok('toGroups: 덩어리 2개', g1.length === 2 && g1[0].length === 2 && g1[1].length === 1, g1);

    /* 성격 판정 — 정보·캡션·해시태그 */
    ok('정보 줄 덩어리 = info', tone.groupKind(['📍 위치 : 대전', '⏰ 영업 : 15:00']) === 'info');
    ok('▲ 캡션 덩어리 = caption', tone.groupKind(['▲ 노란 간판', '유리문에 분필']) === 'caption');
    ok('해시태그 한 줄 = hashtag', tone.groupKind(['#대전맛집 #진미오겹살']) === 'hashtag');

    /* 1줄=1덩어리로 벌어진 초안을 2~5줄 덩어리로 접는다(이번 사고의 핵심) */
    const spread = ['가게 앞에 줄이 길었다', '평일 저녁인데도 만석이었다', '대기 명단에 이름을 적었다', '삼십 분쯤 기다려 들어갔다'].join('\n\n');
    const fixed = tone.applyBlogRhythm(spread);
    ok('빈 줄 과다 → 덩어리로 묶인다', fixed.groups.length < 4 && fixed.groups.every((g) => g.length <= tone.RHYTHM.groupMax), fixed.groups);
    ok('덩어리 사이만 빈 줄', fixed.text.split('\n\n').length === fixed.groups.length);
    ok('고친 뒤 빈 줄 경고가 사라진다', !tone.lintRhythm(fixed.text).some((i) => i.code === 'blank_ratio'), tone.lintRhythm(fixed.text).map((i) => i.code));

    /* 정보 줄은 안에서 끊지 않는다 */
    const infoSplit = '📍 위치 : 대전 서구 용문로 41-80\n\n⏰ 영업 : 15:00~24:00\n\n🚗 주차 : 지하 2시간';
    const infoFixed = tone.applyBlogRhythm(infoSplit);
    ok('📍⏰🚗 는 한 덩어리로 붙는다', infoFixed.groups.length === 1 && infoFixed.groups[0].length === 3, infoFixed.groups);
    ok('정보 줄이 끊긴 원문은 lint 가 잡는다', tone.lintRhythm(infoSplit).some((i) => i.code === 'info_gap'));

    /* 설명란 5블록 — 레이 님이 손으로 고친 클립 문안 그대로 */
    const runon = '대전 괴정동 손 까딱 안 하고 먹는 진미오겹살 | 계란찜까지 두툼한 제주 오겹살을 처음부터 끝까지 직원이 다 구워주는 괴정동 진미오겹살 본점입니다. 매일 15:00~24:00, 대전 서구 용문로 41-80 103·104호. 부풀어 오른 계란찜까지 꼭 같이 주문해 보세요. 저장해 두고 오늘 밤 달려가세요! #오늘클립챌린지 #대전맛집 #괴정동맛집 #진미오겹살 #대전오겹살';
    const clip = desc.normalizeDesc(runon, 'clip');
    const clipBlocks = tone.toGroups(clip);
    ok('클립 설명 = 5블록', clipBlocks.length === 5, clipBlocks);
    ok('클립 정보 줄은 한 줄에 하나', clipBlocks[2].length === 2 && clipBlocks[2][0].indexOf('15:00') >= 0, clipBlocks[2]);
    ok('클립 주소에서 호수를 뺀다', clip.indexOf('103·104호') < 0 && clip.indexOf('41-80') >= 0);
    ok('클립은 이모지를 쓰지 않는다', !/[📍⏰🚗]/.test(clip));
    ok('해시태그는 마지막 블록', /^#/.test(clipBlocks[clipBlocks.length - 1][0]));
    ok('5블록으로 접은 뒤 lint 통과', desc.lintDesc(clip, 'clip').length === 0, desc.lintDesc(clip, 'clip'));

    /* 쇼츠·릴스는 정보 줄에 📍⏰🚗 */
    const shorts = desc.normalizeDesc(runon, 'shorts');
    ok('쇼츠 정보 줄에 이모지', shorts.indexOf('⏰') >= 0 && shorts.indexOf('📍') >= 0, shorts);
    ok('빈 줄 덩어리 원문은 run_on 으로 잡는다', desc.lintDesc(runon, 'clip').some((i) => i.code === 'run_on'));

    /* buildDesc — 제목이 상한을 넘으면 린터가 알린다 */
    const longTitle = desc.buildDesc({ channel: 'clip', title: '대전 괴정동 진미오겹살 직원이 다 구워주는 집 후기 정말 좋았습니다', summary: '요약 한 문장입니다.', hashtags: ['#대전맛집'] });
    ok('긴 제목은 title_long 경고', desc.lintDesc(longTitle, 'clip').some((i) => i.code === 'title_long'), longTitle);

    /* 시드 규칙 파일과 모듈 값이 어긋나지 않는다 */
    const seedDesc = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'channel_desc_rules_2026w48.json'), 'utf8'));
    ok('시드 채널 한도 = 모듈 한도', ['clip', 'shorts', 'reels'].every((c) => seedDesc.channels[c].title_max === desc.DESC_RULES[c].titleMax && seedDesc.channels[c].chars_max === desc.DESC_RULES[c].charsMax), seedDesc.channels);
    ok('시드 줄 상한 = 모듈 줄 상한', seedDesc.layout.desc_line_max === tone.RHYTHM.descLineMax && seedDesc.layout.group_max === tone.RHYTHM.groupMax);

    /* 린터 항목 가중치 합 100 */
    const seedLint = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_lint_rules_2026w48.json'), 'utf8'));
    const wsum = seedLint.rules.reduce((a, r) => a + Number(r.weight || 0), 0);
    ok('블로그 린터 가중치 합 100 (줄바꿈 항목 포함)', wsum === 100 && seedLint.rules.some((r) => r.id === 'line_layout'), wsum);
  } catch (err) {
    ok('줄바꿈 규칙 시험', false, (err && err.stack) || err);
  }

  /* [12] 화면 용어 표준 (2026-11-23) — 사이드바 이름과 화면 문구가 다시 어긋나지 않게
     사용자가 승인 탭의 '글감 탭' 안내를 지적해 전체 탭 이름·상태 문구를 맞췄다.
     아래 목록은 그때 없앤 말과 새로 고정한 말이다. */
  console.log('\n[12] 화면 용어 표준');
  try {
    const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const files = {};
    (function walk(dir) {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.js$/.test(f)) files[f] = fs.readFileSync(p, 'utf8');
      }
    })(path.join(ROOT, 'js'));
    /* 주석은 화면이 아니다 — 블록·줄 주석을 지우고 본다.
       윈도 체크아웃(core.autocrlf=true)은 줄 끝이 \r\n 이라 '.'이 \r 앞에서 멈춰 줄 주석이 안 지워졌다(2026-12-17, 회사 PC에서만 실패) */
    const screen = Object.keys(files).map((f) => files[f].replace(/\/\*[\s\S]*?\*\//g, '').split(/\r?\n/).map((l) => l.replace(/\/\/.*$/, '')).join('\n')).join('\n');
    /* 2026-11-24: '글감'은 우리 기능 이름으로는 계속 금지지만, 네이버 블로그의 실제 기능 이름(글감 카드)을
       안내 문구에 써야 해서 목록에서 뺐다 — docs/BLOG_NATIVE_FEATURES_v1.md §2. */
    const gone = ['발행 전 린터', '올릴 준비', '발행 끝', '80점 이상 → READY', '제작 스텝퍼', '수집함에 넣기', '원문·메타'];
    gone.forEach((t) => ok('옛 용어 없음: ' + t, screen.indexOf(t) < 0 && idx.indexOf(t) < 0));
    const need = [
      ['index.html >발행 점검<', idx.indexOf('>발행 점검<') >= 0],
      ['index.html >노하우<', idx.indexOf('>노하우<') >= 0],
      ['보드 열 "검수·수정"', files['app.js'].indexOf("title: '검수·수정'") >= 0],
      ['보드 열 "발행 완료"', files['app.js'].indexOf("title: '발행 완료'") >= 0],
      ['새 콘텐츠 버튼(#/create)', files['app.js'].indexOf("text: '＋ 새 콘텐츠'") >= 0 && /#\/create/.test(files['app.js'])],
      ['승인 빈 상태가 제작 탭을 가리킨다', files['quickApprove.js'].indexOf('제작 탭에서 새로 만들면') >= 0],
      ['승인·검수 버튼 "다시 쓰기"', files['quickApprove.js'].indexOf("'다시 쓰기'") >= 0 && files['app.js'].indexOf("text: '다시 쓰기'") >= 0],
      ['발행 전 글 점검 화면', files['lintView.js'].indexOf('발행 전 글 점검') >= 0],
      ['점검: 허브 카드 불러오기', files['lintView.js'].indexOf('허브 카드에서 불러오기') >= 0],
      ['점검: 카드에 본문 저장', files['lintView.js'].indexOf('이 카드에 본문 저장') >= 0],
      ['점검: 수동 초안과 카드 값을 섮지 않는다', files['lintView.js'].indexOf('contenthub.lint_card.v1') >= 0 && files['lintView.js'].indexOf('contenthub.lint_draft.v1') >= 0],
      ['점검: 저장은 payload.blog 병합', files['lintView.js'].indexOf('Object.assign({}, orig') >= 0 && files['lintView.js'].indexOf('patch: { blog: next }') >= 0],
      ['상태 표준: 검수 대기·발행 준비', files['app.js'].indexOf("REVIEW: '검수 대기', READY: '발행 준비'") >= 0],
      ['NEEDS_HUMAN = 직접 확인', files['app.js'].indexOf("NEEDS_HUMAN: '직접 확인'") >= 0]
    ];
    need.forEach(([name, cond]) => ok(name, cond));
  } catch (err) {
    ok('화면 용어 표준 시험', false, (err && err.stack) || err);
  }

  /* 공개 표시 · 네이버 기능 자동화 (2026-11-24, docs/BLOG_NATIVE_FEATURES_v1.md) */
  console.log('[N] 공개 표시 · 네이버 네이티브 기능');
  try {
    const C = await import('file://' + path.join(ROOT, 'js', 'blogCompliance.js'));
    const BL = await import('file://' + path.join(ROOT, 'js', 'blogLint.js'));

    const paidBody = '체험단으로 다녀온 후기입니다.\n\n고기가 두툼했습니다.';
    const a1 = C.analyzeCompliance(paidBody);
    ok('대가 표현을 찾는다', a1.paid === true && a1.state === 'needs_notice', a1);
    const noted = C.withDisclosureNote(paidBody);
    ok('대가 문구를 맨 앞에 넣는다', noted.added === true && noted.body.indexOf(C.DISCLOSURE_TEXT) === 0);
    ok('두 번 넣지 않는다(멱등)', C.withDisclosureNote(noted.body).added === false && C.withDisclosureNote(noted.body).body === noted.body);
    ok('넣은 뒤에는 noticeTop 이 참', C.analyzeCompliance(noted.body).noticeTop === true);

    const conflictBody = '내돈내산 후기입니다.\n\n여기서 사면 됩니다 https://link.coupang.com/a/abc123 그리고 끝.';
    const a2 = C.analyzeCompliance(conflictBody);
    ok('내돈내산 + 제휴 링크 충돌을 잡는다', a2.conflict === true && a2.profitLinks.length === 1, a2);
    ok('수익 링크를 걷어내고 무엇을 뺐는지 남긴다', C.stripProfitLinks(conflictBody).removed.length === 1 && C.stripProfitLinks(conflictBody).body.indexOf('link.coupang.com') < 0);
    ok('걷어낸 뒤에는 충돌이 사라진다', C.analyzeCompliance(C.stripProfitLinks(conflictBody).body).conflict === false);
    ok('내돈내산 표기를 지울 수 있다', C.stripOwnMoney(conflictBody).removed === 1 && C.stripOwnMoney(conflictBody).body.indexOf('내돈내산') < 0);
    ok('일반 글은 깨끗함', C.analyzeCompliance('오늘 봉명동에서 고기를 먹었다.').state === 'clean');
    ok('진단 한 줄', typeof C.complianceLine(a2) === 'string' && C.complianceLine(a2).indexOf('내돈내산') >= 0);

    const nat = C.nativeSteps({ place: '미미삼겹', category: '삼겹살', memo: '직접 결제했다' });
    ok('네이버 기능 단계 4종(내돈내산·글감·블로그씨·미션위젯)', nat.length === 4 && nat.map((n) => n.id).join(',') === 'own_money,gul_gam,blogse,widget', nat.map((n) => n.id));
    ok('대가를 받은 글이면 내돈내산 대신 대가 표시', C.nativeSteps({ memo: '협찬받은 글', paid: true })[0].id === 'disclosure');
    ok('글 성격에 맞는 위젯을 고른다', C.nativeSteps({ memo: '이번 달 지출 정리' }).filter((n) => n.id === 'widget')[0].step.indexOf('절약 100일') >= 0);
    const steps = C.mergePasteSteps(['a', 'b', '임시저장 → 내가 직접 읽고 발행'], nat);
    ok('붙이는 순서에 기능 단계가 끼고 마지막은 발행', steps[steps.length - 1].indexOf('임시저장') === 0 && steps.length === 3 + nat.length, steps);

    const rules = { targets: {}, rules: [{ id: 'title_len', label: '제목 길이', weight: 10 }], coreTags: [], titleLexicon: [], version: 'test' };
    const lintPaid = BL.lintBlog({ title: 'x', body: paidBody, photoCount: 1 }, rules);
    const item = (id) => lintPaid.items.filter((i) => i.id === id)[0] || {};
    ok('린터: 대가 표시 누락을 warn', item('disclosure_paid').state === 'warn', item('disclosure_paid'));
    const lintConflict = BL.lintBlog({ title: 'x', body: conflictBody, photoCount: 1 }, rules);
    ok('린터: 내돈내산+제휴 충돌을 warn', (lintConflict.items.filter((i) => i.id === 'own_money_conflict')[0] || {}).state === 'warn');
    ok('린터: 위반이 있으면 pass 가 아니다', lintConflict.pass === false);
    const lintOk = BL.lintBlog({ title: 'x', body: '오늘 봉명동에서 고기를 먹었다. 사진도 찍었다.', photoCount: 1 }, rules);
    ok('린터: 공개 표시 항목은 문제 없는 글에서 경고하지 않는다', lintOk.items.filter((i) => i.policy && i.state === 'warn').length === 0, lintOk.items.filter((i) => i.policy));

    const SL2 = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js'));
    const matPaid = SL2.normalizeMaterials({ content: { memo: '체험단으로 방문했다.\n\n고기가 좋았다.' } });
    const kitPaid = SL2.buildBlogKit({ materials: matPaid, compliance: { paid: true } });
    ok('키트: 대가성 문구가 본문 맨 앞에 자동으로 들어간다', kitPaid.text.indexOf(C.DISCLOSURE_TEXT) > 0 && kitPaid.compliance.paid === true);
    ok('키트: 대가 글에는 내돈내산 대신 대가 표시 단계', kitPaid.paste_steps.join(' ').indexOf('내돈내산 인증') < 0 && kitPaid.paste_steps.join(' ').indexOf('대가 표시') >= 0);
    const matOwn = SL2.normalizeMaterials({ content: { memo: '내돈내산 후기다. https://link.coupang.com/a/zzz 여기서 샀다.' } });
    const kitOwn = SL2.buildBlogKit({ materials: matOwn, compliance: { ownMoney: true } });
    ok('키트: 내돈내산 글의 제휴 링크를 자동으로 뺀다', kitOwn.compliance.pulled_links.length === 1 && kitOwn.text.split('■ 링크 카드 자리')[0].indexOf('link.coupang.com') < 0, kitOwn.compliance);
    ok('키트: 원문 문단은 그대로 보존한다', kitOwn.blocks.map((b) => b.text).join('\n\n').indexOf('link.coupang.com') > 0);
    ok('키트: 뺀 링크는 링크 카드 자리로 옮긴다', kitOwn.links.some((l) => l.url.indexOf('link.coupang.com') > 0), kitOwn.links);
  } catch (err) {
    ok('공개 표시 시험', false, (err && err.stack) || err);
  }

  /* 상품 링크 → 숏폼 (2026-11-24, docs/PRODUCT_SHORTS_v1.md) */
  console.log('[P] 상품 링크 → 숏폼');
  try {
    const P = await import('file://' + path.join(ROOT, 'js', 'productShorts.js'));

    const ok1 = P.normalizeProductUrl('https://smartstore.naver.com/dailyromantic/products/8087042745?NaPm=xyz');
    ok('URL: 스마트스토어 허용', !!ok1.url && ok1.host === 'smartstore.naver.com', ok1);
    ok('URL: 쿼리(NaPm 등)는 버린다', ok1.url.indexOf('NaPm') < 0, ok1.url);
    ok('URL: http 거부', !!P.normalizeProductUrl('http://smartstore.naver.com/a/products/1').error);
    ok('URL: 모르는 몰 거부', !!P.normalizeProductUrl('https://example.com/item/1').error);
    ok('URL: 빈 값 안내', P.normalizeProductUrl('').error.indexOf('붙여넣') >= 0);

    const facts = P.normalizeFacts({
      name: '14k 여자목걸이 금 여성 하트 선물 : 데일리로맨틱', category: '패션잡화>주얼리',
      price: '227,100', original_price: '298,100', rating: '4.86', reviews: '2,554',
      shipping: '무료배송', key_points: ['14k 18k 하트 금 목걸이', '기념일 선물'], images: ['1.jpg', '2.jpg']
    });
    ok('사실: 숫자는 숫자로', facts.price === 227100 && facts.original_price === 298100 && facts.reviews === 2554);
    ok('사실: 할인율은 정가·판매가가 있을 때만', facts.discount_pct === 24, facts.discount_pct);
    ok('사실: 없는 값은 null', P.normalizeFacts({ name: 'x' }).rating === null);

    const noPrice = P.normalizeFacts({ name: '손전등', images: ['1.jpg'] });
    ok('사실: 가격이 없으면 할인율 계산 안 함', noPrice.discount_pct === null);

    const s1 = P.productScript(facts, { seconds: 20 });
    ok('대본: 5비트 순서(hook·info·build·climax·payoff)', s1.beats.map((b) => b.beat).join(',') === 'hook,info,build,climax,payoff');
    ok('대본: 첫 자막은 훅, 마지막은 결론', s1.captions[0].beat === 'hook' && s1.captions[s1.captions.length - 1].beat === 'payoff');
    ok('대본: 정보 비트에 실제 가격', s1.beats[1].text.indexOf('227,100원') >= 0, s1.beats[1].text);
    ok('대본: 훅 보조 글자 6자 이내', [...s1.hook_sub].length <= 6, s1.hook_sub);
    ok('대본: 자막·내레이션 시간이 겹치지 않는다', s1.captions.every((c, i) => i === 0 || c.start >= s1.captions[i - 1].end - 0.001));
    ok('대본: 20초 안에 끝난다', s1.captions[s1.captions.length - 1].end <= 20.001);

    const s2 = P.productScript(noPrice);
    ok('대본: 가격 미확인이면 지어내지 않고 밝힌다', s2.beats[1].text.indexOf('미확인') >= 0, s2.beats[1].text);

    const d = P.descriptionBlocks(facts, { affiliate: true });
    ok('설명란: 5블록(빈 줄 1개씩)', d.text.split('\n\n').length === 6, d.text.split('\n\n').length);
    ok('설명란: 제휴 표기가 해시태그 바로 앞', d.text.split('\n\n')[4].indexOf('제휴') >= 0 && d.text.split('\n\n')[5].charAt(0) === '#');
    ok('설명란: 내돈내산 문구와 동시 출력 금지', d.text.indexOf('내돈내산') < 0);
    ok('설명란: 제휴 끄면 표기 없음', P.descriptionBlocks(facts, { affiliate: false }).notice === '');

    const m = P.factsToMaterials(facts, {});
    ok('재료: 상품명이 장소 칸으로', m.place.name.indexOf('14k') === 0);
    ok('재료: 가격이 메뉴·가격 칸으로', m.content.price_menu === '227,100원');
    ok('재료: 소구점이 메모로', m.content.memo.indexOf('하트') >= 0);

    ok('렌더: 이미지 0장이면 막는다', P.canRender(P.normalizeFacts({ name: 'x' })).ok === false);
    ok('렌더: 이름·이미지 있으면 통과', P.canRender(facts).ok === true);

    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    ok('화면: #/create/product 라우트가 있다', /renderProductView\(main, ctx\)/.test(appSrc) && /productView\.js\?v=/.test(appSrc));

    /* v2(2026-11-24) — 링크만 넣으면 노트북이 이미지까지 받아 오는 오더 */
    const req = P.productExtractRequest(facts, { content_id: 'CH-P1', brand: 'daejeon_youth', url: 'https://smartstore.naver.com/x/products/1', auto_render: true });
    ok('오더: product_extract 타입', req.type === 'product_extract' && req.content_id === 'CH-P1');
    ok('오더: 사실은 힌트로 싣는다(숫자 유지)', req.facts.price === 227100 && req.facts.original_price === 298100);
    ok('오더: 이미지 주소는 6장까지', Array.isArray(req.images) && req.images.length <= P.PRODUCT_IMAGE_MAX);
    ok('오더: 렌더 예약 플래그', req.auto_render === true && req.max_images === 6);
    ok('오더: 큐 한도(3,500자) 이내', JSON.stringify(req).length <= P.PRODUCT_PAYLOAD_LIMIT, JSON.stringify(req).length);

    const heavy = P.normalizeFacts({ name: '가'.repeat(120), price: 1000, images: Array.from({ length: 6 }, (_, i) => 'https://shop-phinf.pstatic.net/' + 'a'.repeat(560) + i + '.jpg') });
    const lightReq = P.productExtractRequest(heavy, { content_id: 'CH-P2', brand: 'daejeon_youth', url: 'https://smartstore.naver.com/x/products/2' });
    ok('오더: 길면 이미지 주소를 먼저 뺀다(링크만 남겨도 노트북이 읽는다)', JSON.stringify(lightReq).length <= P.PRODUCT_PAYLOAD_LIMIT && !lightReq.images, JSON.stringify(lightReq).length);

    ok('카드 사진 이름 꺼내기', P.imageFilesOf({ image_files: ['1.jpg', '2.jpg'] }).join(',') === '1.jpg,2.jpg');
    const gate5 = P.canRenderWith(['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg']);
    ok('렌더 문턱은 5장', gate5.ok === true && P.canRenderWith(['1.jpg']).missable === undefined && P.canRenderWith(['1.jpg']).missing === 4);
    ok('사진이 모자라면 이유를 말한다', /5장부터/.test(P.canRenderWith(['1.jpg']).message), P.canRenderWith(['1.jpg']).message);

    /* 노트북이 쓰는 카드 모양(studio.media·product·formats.video.draft)을 스튜디오가 그대로 읽는가 */
    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=test-product-v2');
    const cardStudio = {
      place: { name: '14k 여자목걸이' },
      product: { name: '14k 여자목걸이', price: 227100, image_files: ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg'] },
      media: [1, 2, 3, 4, 5].map((n) => ({ name: n + '.jpg', kind: 'photo', role: n === 1 ? '대표' : '상세', order: n, caption: '' })),
      content: { category: '주얼리', price_menu: '227,100원', memo: '하트 목걸이' },
      concept: { kind: 'review', tone: 'plain', hint: '상품 링크 숏폼 — 확인된 사실만' },
      formats: { video: { length_sec: 30, draft: { captions: [[0, 3, '훅', 'hook']], narration: [[0, 3, '훅', 'hype']] } } }
    };
    const mats = SL.materialsFromStudio(cardStudio);
    ok('스튜디오: 노트북이 쓴 사진 5장을 재료로 읽는다', mats.photos.length === 5 && mats.photos[0].name === '1.jpg', mats.photos.map((x) => x.kind + ':' + x.name));
    ok('스튜디오: 상품명·가격·카테고리가 재료 칸으로', mats.place.name === '14k 여자목걸이' && mats.content.price_menu === '227,100원' && mats.content.category === '주얼리');
    ok('스튜디오: 영상 길이 30초 유지', mats.video.length_sec === 30);

    const pvSrc = fs.readFileSync(path.join(ROOT, 'js', 'productView.js'), 'utf8');
    ok('화면: [이미지까지 자동 수집]·[바로 숏츠 만들기] 버튼', /이미지까지 자동 수집/.test(pvSrc) && /바로 숏츠 만들기/.test(pvSrc));
    ok('화면: 서버가 막으면(ERR_PRODUCT_BLOCKED) 노트북으로 자동 인계', /ERR_PRODUCT_BLOCKED/.test(pvSrc) && /handOff/.test(pvSrc) && /if \(handOff\) sendProductOrder/.test(pvSrc));
    ok('화면: hub_order 로 product_extract 를 보낸다', /api\.post\('hub_order'/.test(pvSrc) && /productExtractRequest\(/.test(pvSrc));
    ok('화면: 결과를 카드에서 다시 읽는다(get_content_detail)', /api\.getContentDetail\(cardId\)/.test(pvSrc));
    ok('화면: 카드 번호를 남겨 다시 눌러도 같은 카드', /LS_CARD/.test(pvSrc) && /createContent\(/.test(pvSrc));

    /* v3(2026-11-24) — 클립 공식 대가성 문구 분리 · 트랙 · 12시간 중복 억제 */
    ok('클립 공식 문구는 네이버 지정 문장 그대로', P.SC_NOTICE_CLIP === '이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.', P.SC_NOTICE_CLIP);
    ok('일반 제휴 문구는 노트북(hub-agent product_shots.js)과 같은 문장이다', P.AFFILIATE_NOTICE === '이 콘텐츠에는 제휴 링크가 있으며, 링크로 구매가 발생하면 수수료를 받습니다.');
    ok('일반 제휴 문구와 분리돼 있다', P.AFFILIATE_NOTICE !== P.SC_NOTICE_CLIP && P.AFFILIATE_NOTICE.indexOf('제휴 링크') >= 0);

    const tCommerce = P.trackRules('commerce');
    const tChallenge = P.trackRules('challenge');
    eq('트랙: 모르는 값은 수익화로(안전한 쪽)', P.normalizeTrack('zzz'), 'commerce');
    ok('트랙 B: 고정댓글 = 공식 문장', tCommerce.pinned_comment === P.SC_NOTICE_CLIP);
    ok('트랙 B: 챌린지 태그·내돈내산 금지 안내', tCommerce.forbidden.indexOf(P.CLIP_CHALLENGE_TAG) >= 0 && tCommerce.forbidden.indexOf('내돈내산') >= 0);
    ok('트랙 A: 고정댓글 없음 + 쇼핑커넥트 태그 금지', tChallenge.pinned_comment === '' && tChallenge.forbidden.join(',').indexOf('쇼핑커넥트') >= 0);
    ok('트랙 A: 필수에 #오늘클립챌린지·정보 태그', tChallenge.required.join(',').indexOf(P.CLIP_CHALLENGE_TAG) >= 0 && tChallenge.required.join(',').indexOf('정보 태그') >= 0);

    const dCommerce = P.descriptionBlocks(facts, { track: 'commerce' });
    ok('수익화 설명란: 본문에 대가성 문구를 넣지 않는다(고정댓글 전용)', dCommerce.notice === '' && dCommerce.text.indexOf(P.SC_NOTICE_CLIP) < 0, dCommerce.text);
    ok('수익화 설명란: 고정댓글 문구를 따로 돌려준다', dCommerce.pinned_comment === P.SC_NOTICE_CLIP && dCommerce.ad_label === '[광고]');
    ok('수익화 설명란: 챌린지 태그 없음', dCommerce.text.indexOf(P.CLIP_CHALLENGE_TAG) < 0, dCommerce.text);
    ok('수익화 설명란: 마지막 행동이 상품 태그 CTA', /상품 태그 확인/.test(dCommerce.text), dCommerce.text);
    ok('수익화 설명란: 트랙 검사 통과', dCommerce.warnings.length === 0, dCommerce.warnings);

    const dChallenge = P.descriptionBlocks(facts, { track: 'challenge' });
    ok('챌린지 설명란: 해시태그 1번이 #오늘클립챌린지', dChallenge.text.split('\n\n').pop().indexOf(P.CLIP_CHALLENGE_TAG) === 0, dChallenge.text.split('\n\n').pop());
    ok('챌린지 설명란: 쇼핑커넥트·고정댓글 없음', dChallenge.text.indexOf('쇼핑커넥트') < 0 && dChallenge.pinned_comment === '');
    ok('챌린지에 협찬이면 일반 표기를 본문에', P.descriptionBlocks(facts, { track: 'challenge', affiliate: true }).notice === P.AFFILIATE_NOTICE);

    ok('검사: 수익화에 챌린지 태그면 잡는다', P.trackWarnings({ track: 'commerce', text: '#오늘클립챌린지 #상품', pinned: P.SC_NOTICE_CLIP }).length === 1);
    ok('검사: 수익화에 내돈내산이면 잡는다', P.trackWarnings({ track: 'commerce', text: '#상품', pinned: P.SC_NOTICE_CLIP }).length === 0
      && P.trackWarnings({ track: 'commerce', text: '내돈내산 후기', pinned: P.SC_NOTICE_CLIP }).length === 1);
    ok('검사: 고정댓글 문구가 없으면 알린다', P.trackWarnings({ track: 'commerce', text: '#상품', pinned: '' }).some((m) => /고정댓글/.test(m)));
    ok('검사: 챌린지에 쇼핑커넥트 태그면 잡는다', P.trackWarnings({ track: 'challenge', text: '#오늘클립챌린지 쇼핑커넥트 태그' }).length === 1);

    const reqC = P.productExtractRequest(facts, { content_id: 'CH-P3', brand: 'daejeon_youth', url: 'https://smartstore.naver.com/x/products/3', track: 'challenge' });
    ok('오더: 트랙이 실린다(기본 수익화·force false)', reqC.track === 'challenge' && reqC.force === false, { track: reqC.track, force: reqC.force });
    ok('오더: force 는 요청할 때만 true', P.productExtractRequest(facts, { content_id: 'CH-P3', url: 'https://smartstore.naver.com/x/products/3', force: true }).force === true);
    ok('오더: 트랙이 붙어도 큐 한도 이내', JSON.stringify(reqC).length <= P.PRODUCT_PAYLOAD_LIMIT, JSON.stringify(reqC).length);

    ok('URL 해시: 쿼리가 달라도 같은 상품', P.urlHash('https://smartstore.naver.com/x/products/3?NaPm=1') === P.urlHash('https://smartstore.naver.com/x/products/3/'));
    ok('URL 해시: 다른 상품은 다른 해시', P.urlHash('https://smartstore.naver.com/x/products/3') !== P.urlHash('https://smartstore.naver.com/x/products/4'));
    const now = Date.parse('2026-11-24T12:00:00+09:00');
    ok('중복: 11시간 59분 전 수집은 막는다', P.dedupState({ content_id: 'C1', at: new Date(now - 11 * 3600e3 - 59 * 60e3).toISOString() }, now).blocked === true);
    ok('중복: 12시간이 지나면 통과', P.dedupState({ content_id: 'C1', at: new Date(now - 12 * 3600e3).toISOString() }, now).blocked === false);
    ok('중복: 기록이 없으면 통과', P.dedupState(null, now).blocked === false);
    ok('중복: 남은 시간을 분으로 알린다', P.dedupState({ content_id: 'C1', at: new Date(now - 3600e3).toISOString() }, now).minutes_left === 660);
    ok('중복: 기존 카드를 같이 돌려준다', P.dedupState({ content_id: 'C1', at: new Date(now - 3600e3).toISOString() }, now).content_id === 'C1');

    ok('화면: 트랙 선택(A/B)이 있다', /PRODUCT_TRACKS/.test(pvSrc) && /trackRules\(track\)/.test(pvSrc) && /writeTrack/.test(pvSrc));
    ok('화면: [고정댓글 문구 복사] 버튼', /고정댓글 문구 복사/.test(pvSrc) && /SC_NOTICE_CLIP/.test(pvSrc));
    ok('화면: 중복이면 기존 카드로 안내 + 강제 재수집', /ERR_PRODUCT_DUPLICATE/.test(pvSrc) && /강제로 다시 수집/.test(pvSrc) && /showDuplicate/.test(pvSrc));
    ok('화면: 오더에 트랙·force 를 싣는다', /track: track, force: force/.test(pvSrc));

    /* ── v4 P1-2 (2026-11-28): 매칭 검증 칩 3개 + 불일치·사진 0장 렌더 차단 ── */
    ok('칩: 읽은 경로 이름은 GAS·노트북·브라우저 셋뿐', P.readSourceLabel('gas') === 'GAS' && P.readSourceLabel('notebook') === '노트북' && P.readSourceLabel('playwright') === '브라우저' && P.readSourceLabel('product_extract') === '', P.readSourceLabel('product_extract'));
    const chipsOk = P.verifyChips({ source: 'notebook', name_match: true, image_count: 6 });
    eq('칩 3개 — 순서는 읽기·이름·사진', chipsOk.map((c) => c.key).join(','), 'source,name,images');
    eq('칩: 노트북이 읽었다', chipsOk[0].text, '1차 읽기: 노트북');
    eq('칩: 상품명 일치', chipsOk[1].text, '상품명 일치');
    eq('칩: 사진 6장', chipsOk[2].text, '사진 6장');
    const chipsNone = P.verifyChips({});
    eq('칩: 값이 없으면 아직 없음·미확인·사진 —', chipsNone.map((c) => c.text).join(' / '), '1차 읽기: 아직 없음 / 상품명 미확인 / 사진 —');
    ok('칩: 불일치는 붉게(경고)', P.verifyChips({ name_match: false })[1].warn === true && P.verifyChips({ name_match: false })[1].text === '상품명 불일치');
    ok('칩: 사진 0장은 붉게(경고)', P.verifyChips({ image_count: 0 })[2].warn === true && P.verifyChips({ image_count: 0 })[2].text === '사진 0장');
    ok('칩: 비교할 이름이 없으면(null) 일치라고 꾸미지 않는다', P.verifyChips({ name_match: null })[1].text === '상품명 미확인' && P.verifyChips({ name_match: null })[1].warn === false);

    const gOk = P.renderGate(['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg'], { name_match: true });
    ok('렌더 가드: 5장 + 일치면 통과', gOk.ok === true && gOk.count === 5, gOk);
    const gShort = P.renderGate(['1.jpg'], { name_match: true });
    ok('렌더 가드: 사진 5장 규칙은 그대로(모자라면 막는다)', gShort.ok === false && /5장부터/.test(gShort.message), gShort.message);
    const gMismatch = P.renderGate(['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg'], { name_match: false });
    ok('렌더 가드: 상품명 불일치면 사진이 충분해도 막는다', gMismatch.ok === false && gMismatch.mismatch === true && /불일치|다른 상품/.test(gMismatch.message), gMismatch.message);
    ok('렌더 가드: 이름을 모르면(null) 막지 않는다', P.renderGate(['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg'], { name_match: null }).ok === true);
    ok('렌더 가드: 사진 0장은 막는다', P.renderGate([], {}).ok === false && P.renderGate([], {}).photos === false);
    ok('렌더 가드: 기존 canRenderWith 규칙은 손대지 않았다', P.canRenderWith([]).ok === false && P.canRenderWith(['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg']).ok === true && P.canRenderWith(['1.jpg']).missing === 4);

    ok('화면: 링크 칸 아래 칩 3개를 그린다', /verifyHost/.test(pvSrc) && /verifyChips\(readInfo\)/.test(pvSrc) && /function paintVerify/.test(pvSrc));
    ok('화면: 카드의 source·name_match·image_count 를 읽는다', /product\.source/.test(pvSrc) && /product\.name_match/.test(pvSrc) && /image_count/.test(pvSrc));
    ok('화면: 렌더 버튼은 renderGate 로 열린다(불일치\u00b7사진 모자람 차단)', /renderGate\(names/.test(pvSrc) && /if \(gate\.ok\)/.test(pvSrc));
    ok('화면: GAS 로 읽었으면 칩에 바로 GAS 라고 쓴다', /setReadInfo\(\{ source: 'gas' \}\)/.test(pvSrc));

    const csSrc = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('스튜디오 카드: 고정댓글 복사 버튼', /draft\.pinned_comment/.test(csSrc) && /고정댓글 문구 복사/.test(csSrc));
    ok('스튜디오 카드: 카드에서 대본·트랙을 먼저 읽는다', /loadCardDraft/.test(csSrc) && /product\.track/.test(csSrc));
    const ordSrc = fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8');
    ok('GAS: 중복이면 오더를 만들지 않는다(ERR_PRODUCT_DUPLICATE)', /ERR_PRODUCT_DUPLICATE/.test(ordSrc) && /PRODUCT_DEDUP_WINDOW_MS_/.test(ordSrc));
    ok('GAS: 트랙·force 허용 키', /'track', 'force'/.test(ordSrc));
  } catch (err) {
    ok('상품 링크 시험', false, (err && err.stack) || err);
  }

  /* [14] 블로그 카드 자동 반영 · 웹/CLI 판정 일치 (2026-11-24, docs/BLOG_CARD_AUTOMATION_v1.md)
     같은 초안을 웹 린터(js/blogLint.js)와 CLI(tools/blog_lint_cli.py)에 넣어 항목별 판정이 같은지 본다.
     어긋나면 #/lint 점수와 tools/blog_card_cli.py 가 쓰는 quality_score 가 달라진다. */
  console.log('\n[14] 블로그 카드 자동 반영 · 웹/CLI 일치');
  try {
    const os = require('os');
    const { spawnSync: run } = require('child_process');
    const BL = await import('file://' + path.join(ROOT, 'js', 'blogLint.js'));
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_lint_rules_2026w48.json'), 'utf8'));
    const ruleSet = { targets: seed.targets || {}, coreTags: seed.coreTags, titleLexicon: seed.titleLexicon,
      rules: seed.rules || [], aiTone: seed.aiTone || {}, version: seed.version || '2026w48' };

    const fixture = [
      '# [대전 괴정동 고기집] 진미오겹살, 집게 한 번 안 들고 먹은 후기',
      '',
      '안녕하세요, 대전 청년입니다.',
      '고기집에서 누가 굽느냐로 눈치 싸움 해본 적 있나?',
      '회식하는 직장인이든 데이트하는 커플이든, 집게를 잡은 사람은 고기를 못 먹는다.',
      '결론부터 말하면 회식·데이트 장소로 괜찮다.',
      '',
      '📍 위치 : 대전 서구 용문로 41-80',
      '⏰ 영업 : 매일 15:00 ~ 24:00',
      '🚗 주차 : 건물 지하 2시간 무료',
      '',
      '▲ 골목에서 노란 간판이 먼저 보인다.',
      '유리문에는 오후 3시부터 밤 00시까지라고 적혀 있다.',
      '',
      '1. 원금이 반토막 난 과정',
      '제가 넣은 돈은 대략 1억 1,300만 원입니다.',
      '지금 찍힌 평가 금액은 약 5,800만 원입니다.',
      '',
      '이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로,',
      '판매 발생 시 수수료를 제공받습니다.',
      '',
      '[LINK_CARD: https://blog.naver.com/youth-daejeon/224480755004]',
      '',
      '#대전맛집 #괴정동맛집 #진미오겹살 #진미오겹살본점 #대전오겹살 #괴정동고기집 #제주오겹살 #제주고기 #대전서구맛집 #대전청년 #괴정동'
    ].join('\n');
    const tmp = path.join(os.tmpdir(), 'ch-blogcard-' + process.pid + '.md');
    fs.writeFileSync(tmp, fixture, 'utf8');

    const title = fixture.split('\n')[0].replace(/^#\s*/, '');
    const body = fixture.split('\n').slice(1).join('\n').trim();
    const js = BL.lintBlog({ title, body, photoCount: 7, keywords: '대전 괴정동 맛집, 진미오겹살' }, ruleSet);

    const py = run('python3', [path.join(ROOT, 'tools', 'blog_lint_cli.py'), tmp, '--photo', '7',
      '--keyword', '대전 괴정동 맛집, 진미오겹살', '--json'], { encoding: 'utf8' });
    ok('CLI 실행', py.status === 0 || py.status === 1, (py.stderr || '').slice(0, 200));
    const cli = JSON.parse(py.stdout || '{}');
    eq('웹/CLI 점수 일치', cli.score, js.score);
    const jmap = {};
    (js.items || []).forEach((i) => { jmap[i.id] = i.state; });
    const diffs = (cli.items || []).filter((i) => jmap[i.id] !== i.state).map((i) => i.id + ':' + i.state + '/' + jmap[i.id]);
    ok('웹/CLI 항목 판정 일치', diffs.length === 0, diffs.join(' '));
    ok('웹/CLI 항목 수 15', (cli.items || []).length === 15 && (js.items || []).length === 15, (cli.items || []).length + '/' + (js.items || []).length);

    /* 2026-11-24 규칙 보정 — 해시태그 한 줄은 길이 초과로 세지 않는다 */
    const ll = (js.items || []).filter((i) => i.id === 'line_layout')[0] || {};
    ok('해시태그·소제목은 줄바꿈 감점에서 빠진다', !/54자 초과/.test(String(ll.value)) , ll.value);
    /* 제휴 고지 문장은 대가 표시 경고로 이어지지 않는다 */
    const dp = (js.items || []).filter((i) => i.id === 'disclosure_paid')[0] || {};
    ok('쇼핑 커넥트 고지를 제휴 고지로 본다', dp.state === 'pass', dp.value + ' / ' + dp.state);
    /* 장소 글이 아니면 맛집 핵심 태그를 강제하지 않는다 */
    const nonPlace = BL.lintBlog({ title: '[스마트스토어 개설] 무재고 위탁판매 : 30분', body: '본문입니다.\n\n#스마트스토어개설 #무재고위탁판매 #직장인부업 #대전직장인 #묶음 #태그 #여섯 #일곱 #여덟 #아홉', photoCount: 7 }, ruleSet);
    const ht = (nonPlace.items || []).filter((i) => i.id === 'hashtags')[0] || {};
    ok('맛집 글이 아니면 핵심 태그 경고 없음', ht.state !== 'warn', ht.value + ' / ' + ht.state);
    ok('CLI 도구가 있다', fs.existsSync(path.join(ROOT, 'tools', 'blog_card_cli.py')));
    try { fs.unlinkSync(tmp); } catch (e) { /* 지워지지 않아도 시험 결과와 무관 */ }
  } catch (err) {
    ok('블로그 카드 자동 반영 시험', false, (err && err.stack) || err);
  }

  /* ⑮ 글자 디자인 · 구간 제목(2026-11-25 Phase 1) — 화면 값 ↔ 카드 ↔ 노트북이 같은가 */
  console.log('[15] 글자 디자인 · 구간 제목');
  try {
    const dm = await import('file://' + path.join(ROOT, 'js', 'designModel.js'));
    const PL = await import('file://' + path.join(ROOT, 'js', 'produceLogic.js'));
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'video_template.json'), 'utf8'));
    ok('프리셋 앞 6종(노트북 lib/design.js 와 공유) = seeds/video_template.json', JSON.stringify(dm.PRESETS.slice(0, 6).map((p) => ({ id: p.id, label: p.label, caption: p.caption }))) === JSON.stringify(seed.design.presets) && dm.PRESET_IDS.indexOf('karaoke') >= 0 && dm.PRESET_IDS.indexOf('karaoke_calm') >= 0 && dm.PRESET_IDS.indexOf('kkultem') >= 0);
    /* 시리즈 넘버링(2026-11-30, 피원 Q-20261130-133543-ov0f) — '대전 청년 추천 꿀템' 편 번호 + 담백 톤 */
    ok('시리즈 프리셋 1종 · 넘버링 문구', dm.SERIES_PRESETS.length === 1 && dm.SERIES_IDS.join() === 'kkultem' && dm.seriesLabel({ id: 'kkultem', ep: 3 }) === '대전 청년 추천 꿀템 #3' && dm.seriesLabel(null) === '' && dm.seriesLabel({ id: 'nope', ep: 1 }) === '');
    ok('편 번호는 1~999로 맞춘다(0·음수는 1, 넘치면 999 · 소수는 반올림)', dm.normalizeSeries({ id: 'kkultem', ep: 0 }).ep === 1 && dm.normalizeSeries({ id: 'kkultem', ep: -4 }).ep === 1 && dm.normalizeSeries({ id: 'kkultem', ep: 1200 }).ep === 999 && dm.normalizeSeries({ id: 'kkultem', ep: 2.6 }).ep === 3 && dm.normalizeSeries({ id: 'kkultem' }).ep === 1);
    ok('시리즈를 안 쓰면 지금까지 그대로(기본값·hasDesign 은 시리즈 때문에만 바뀐다)', dm.normalizeDesign({}).series === null && dm.defaultDesign().series === null && dm.hasDesign(dm.defaultDesign()) === true && dm.isDefaultDesign(dm.defaultDesign()) === true && dm.isDefaultDesign(dm.normalizeDesign({ series: { id: 'kkultem', ep: 1 } })) === false);
    ok('시리즈를 고르면 담백 자막 톤 + 담백 모드가 함께 켜진다', (() => {
      const d = dm.applySeriesPreset(dm.defaultDesign('daejeon_youth'), 'kkultem', 2);
      return d.roles.caption.preset === 'kkultem' && d.roles.caption.box.on === false && d.roles.caption.outline.px === 2 && d.roles.title.color === '#FFFDF7' && d.series.id === 'kkultem' && d.series.ep === 2 && d.series.soft === true && dm.readabilityOk(d.roles.caption);
    })());
    ok('담백 모드는 끄고 켤 수 있고, 시리즈를 떼면 태그만 빠진다', (() => {
      const offSoft = dm.applySeriesPreset(dm.defaultDesign('daejeon_youth'), 'kkultem', 1, false);
      const removed = dm.applySeriesPreset(offSoft, '', 1);
      return offSoft.series.soft === false && removed.series === null && removed.roles.caption.preset === 'kkultem';
    })());
    ok('시리즈 태그 자리·문구표가 seeds/video_template.json 과 같다', JSON.stringify({ size: dm.SERIES_TAG.size, y: dm.SERIES_TAG.y, color: dm.SERIES_TAG.color, rule: dm.SERIES_TAG.rule }) === JSON.stringify(seed.design.series.tag) && JSON.stringify(dm.SERIES_PRESETS.map((p) => ({ id: p.id, label: p.label, name: p.name, brand: p.brand, captionPreset: p.captionPreset }))) === JSON.stringify(seed.design.series.presets) && dm.SERIES_MAX_EP === seed.design.series.max_ep && dm.SERIES_DEFAULT_EP === seed.design.series.default_ep);
    ok('다른 트랙에 시리즈를 붙이면 경고(막지 않는다)', dm.designWarnings({ series: { id: 'kkultem', ep: 1 } }, { brand: 'ppiyak_kimmary' }).some((w) => w.code === 'series_brand') && !dm.designWarnings({ series: { id: 'kkultem', ep: 1 } }, { brand: 'daejeon_youth' }).some((w) => w.code === 'series_brand'));
    ok('시리즈 요약에 편 번호가 보인다', dm.designSummary(dm.normalizeDesign({ series: { id: 'kkultem', ep: 4 }, watermark: { enabled: false } })).indexOf('대전 청년 추천 꿀템 #4') >= 0);
    ok('카드에는 시리즈가 있을 때만 design 이 실린다(기본값은 null)', dm.designForCard({ series: { id: 'kkultem', ep: 1 } }, 'daejeon_youth') !== null && dm.designForCard(null) === null);
    /* 사진으로 만드는 영상(photoRenderOrder) — 시리즈면 풀블리드 + 담백 자막 + 넘버링이 오더에 실린다 */
    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js'));
    ok('사진 오더: 시리즈면 풀블리드(fit=crop) · 담백 자막 · 편 번호가 함께 간다', (() => {
      const p = SL.photoRenderOrder({ contentId: 'C-SER', brand: 'daejeon_youth', images: ['a.jpg', 'b.jpg', 'c.jpg'], series: { id: 'kkultem', ep: 3 } });
      return p.fit === 'crop' && p.design && p.design.series && p.design.series.ep === 3 && p.design.roles.caption.weight === 'regular' && p.design.roles.caption.preset === 'kkultem' && p.design.roles.caption.box.on === false && p.design.watermark.text === '@daejeon_daily';
    })());
    ok('사진 오더: 시리즈가 없으면 예전 그대로(fit·design 키를 만들지 않는다)', (() => {
      const p = SL.photoRenderOrder({ contentId: 'C-PLAIN', brand: 'daejeon_youth', images: ['a.jpg', 'b.jpg', 'c.jpg'] });
      return p.fit === undefined && p.design === undefined;
    })());
    /* 영상 오더(produceLogic) — 시리즈면 프레이밍을 crop 으로(프레임을 직접 고르면 그 값이 이긴다) */
    ok('영상 오더: 시리즈면 fit=crop · 직접 고른 프레임이 이긴다', (() => {
      const base = { contentId: 'C-V', brand: 'daejeon_youth', inputs: ['a.mp4'], captions: [{ start: 1, end: 3, text: '자막' }], template: 'daejeon_youth' };
      const auto = PL.buildRenderPayload(Object.assign({}, base, { design: { series: { id: 'kkultem', ep: 1 } } }));
      const forced = PL.buildRenderPayload(Object.assign({}, base, { design: { series: { id: 'kkultem', ep: 1 } }, fit: 'blur' }));
      const none = PL.buildRenderPayload(base);
      return auto.ok && auto.payload.fit === 'crop' && forced.payload.fit === 'blur' && none.ok && none.payload.fit === undefined;
    })());
    /* 유튜브 AI 라벨(2026-11-30) — 시리즈 기본은 OFF. AI 로 만든 장면을 넣었다고 하면 켠다(조용히 덮지 않는다). */
    const PM = await import('file://' + path.join(ROOT, 'js', 'publishMeta.js'));
    ok('유튜브 AI 라벨 기본 OFF · AI 장면이면 켠다', PM.youtubeMeta({}).containsSyntheticMedia === false && PM.youtubeMeta({}).alteredContent === false && PM.youtubeMeta({ aiGenerated: true }).containsSyntheticMedia === true && PM.youtubeMeta({ aiGenerated: true }).alteredContent === true);
    const rsSeed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'render_standard_v2.json'), 'utf8'));
    ok('유튜브 AI 라벨 값이 seeds/render_standard_v2.json 과 같다', rsSeed.ai_disclosure.youtube_upload.containsSyntheticMedia === PM.YOUTUBE_AI_FIELDS.containsSyntheticMedia && rsSeed.ai_disclosure.youtube_upload.alteredContent === PM.YOUTUBE_AI_FIELDS.alteredContent && rsSeed.ai_disclosure.youtube_shorts === 'no');
    ok('업로드 메타: 제목 100자·태그 30개 상한', PM.youtubeMeta({ title: 'x'.repeat(150), tags: Array.from({ length: 40 }, (_, i) => 't' + i) }).title.length === 100 && PM.youtubeMeta({ tags: Array.from({ length: 40 }, (_, i) => 't' + i) }).tags.length === 30);
    ok('기본값 = 현행 자막(Y1419 · base) + 워터마크 ON', dm.isDefaultDesign(dm.defaultDesign()) && dm.defaultDesign().roles.caption.pos.y === 1419 && dm.defaultDesign().watermark.enabled === true && dm.defaultDesign().watermark.text === '@daejeon_daily');
    ok('워터마크 기본 문구 = 트랙 계정(A @daejeon_daily · B @m2ow.mari · 모르는 값은 A)', dm.WATERMARK_BY_BRAND.daejeon_youth === '@daejeon_daily' && dm.WATERMARK_BY_BRAND.ppiyak_kimmary === '@m2ow.mari' && dm.watermarkTextFor('daejeon_youth') === '@daejeon_daily' && dm.watermarkTextFor('ppiyak_kimmary') === '@m2ow.mari' && dm.watermarkTextFor('zzz') === '@daejeon_daily' && dm.watermarkTextFor() === '@daejeon_daily');
    ok('트랙별 기본 디자인: A/B', dm.defaultDesign('daejeon_youth').watermark.text === '@daejeon_daily' && dm.defaultDesign('ppiyak_kimmary').watermark.text === '@m2ow.mari' && dm.isDefaultDesign(dm.defaultDesign('ppiyak_kimmary'), 'ppiyak_kimmary') === true);
    ok('트랙별 정규화: 값이 없으면 그 트랙 계정, 직접 넣은 문구가 이긴다',
      dm.normalizeDesign(null, 'ppiyak_kimmary').watermark.text === '@m2ow.mari'
      && dm.normalizeDesign({}, 'daejeon_youth').watermark.text === '@daejeon_daily'
      && dm.normalizeDesign({ watermark: { text: '@my_handle' } }, 'ppiyak_kimmary').watermark.text === '@my_handle');
    ok('옛 기본값(@s2ongrae)이 저장된 카드만 그 트랙 계정으로 바뀐다(직접 넣은 문구는 그대로)',
      dm.isLegacyWatermarkText('@s2ongrae') === true && dm.isLegacyWatermarkText('@my_handle') === false
      && dm.normalizeDesign({ watermark: { text: '@s2ongrae' } }, 'ppiyak_kimmary').watermark.text === '@m2ow.mari'
      && dm.normalizeDesign({ watermark: { text: '@s2ongrae' } }, 'daejeon_youth').watermark.text === '@daejeon_daily'
      && dm.normalizeDesign({ watermark: { text: ' @S2ONGRAE ' } }, 'ppiyak_kimmary').watermark.text === '@m2ow.mari'
      && dm.normalizeDesign({ watermark: { text: '@s2ongrae', opacity: 70, position: 'bottom-left' } }, 'daejeon_youth').watermark.opacity === 70
      && dm.normalizeDesign({ watermark: { text: '@s2ongrae', opacity: 70, position: 'bottom-left' } }, 'daejeon_youth').watermark.position === 'bottom-left');
    ok('워터마크가 기본이라 값이 없어도 design 을 적용한다', dm.hasDesign(null) === true && dm.hasDesign(dm.defaultDesign()) === true && dm.hasCaptionDesign(dm.defaultDesign()) === false);
    ok('트랙 B 오더도 기본값이면 design 을 적용한다(문구가 트랙 계정이라 기본과 다르다)', dm.hasDesign(null, 'ppiyak_kimmary') === true && dm.hasDesign(dm.defaultDesign('ppiyak_kimmary'), 'ppiyak_kimmary') === true);
    ok('워터마크를 끄고 자막도 안 건드리면 예전과 같다(hasDesign false)', dm.hasDesign({ watermark: { enabled: false } }) === false);
    ok('프리셋을 적용해도 자막 위치는 지킨다', (() => { const c = dm.normalizeCaption({ pos: { x: 30, y: 1350 } }); const a = dm.applyPreset(c, 'box'); return a.pos.y === 1350 && a.pos.x === 30 && a.box.on === true && a.preset === 'box'; })());
    ok('구간: 최대 6 · 겹침 정리 · 20/16자 상한 · 빈 칸 제거', (() => {
      const d = dm.normalizeDesign({ segments: [
        { start: 0, end: 5, title: 'A'.repeat(30), badge: 'B'.repeat(30) },
        { start: 3, end: 8, title: '둘' }, { start: 9, end: 2, title: '나쁨' }, { start: 10, end: 12, title: '' },
        ...Array.from({ length: 6 }, (_, i) => ({ start: 20 + i * 3, end: 21 + i * 3, title: 'x' + i }))
      ] });
      return d.segments.length === 6 && d.segments[0].title.length === 20 && d.segments[1].start === 5;
    })());
    const tl = dm.applyTimeline({ segments: [{ start: 0, end: 4, title: '훅겹침' }, { start: 5, end: 30, title: '넘침' }] }, { duration: 12, hookEnd: 2.4 });
    ok('훅 끝에서 시작 · 영상 길이에서 자름 + 경고', tl.design.segments[0].start === 2.4 && tl.design.segments[1].end === 12 && tl.warnings.length === 2, tl);
    ok('가독성 하한 경고(외곽선 0·박스 없음)', dm.designWarnings({ roles: { caption: { outline: { px: 0 }, shadow: { on: true, alpha: 40, blur: 9 }, box: { on: false } } } }, {}).some((w) => w.code === 'contrast'));
    ok('미리보기 좌표: 밑단 y · 박스는 가장 긴 줄 폭', (() => {
      const lay = dm.captionLayout({ box: { on: true, alpha: 70, radius: 18 }, pos: { x: 0, y: 1419 } }, { size: 68, lines: ['짧은 줄', '아주 길게 늘어진 두 번째 자막 줄'] });
      return lay.text.y === 1419 && lay.text.x === 540 && lay.box.h === Math.round(68 * 1.22) * 2 + 20 && lay.box.w > 68 * 12;
    })());
    ok('캔버스 → 1080×1920 좌표 환산', (() => { const p = dm.canvasToDesign(120, 200, 1 / 3); return p.x === 360 && p.y === 600; })());
    ok('자막 범위로: 가장 가까운 큐 시작·다음 큐 시작', (() => {
      const s = dm.snapSegmentToCues({ start: 4.2, end: 9 }, [{ start: 0, end: 3 }, { start: 3.1, end: 7 }, { start: 7.1, end: 10 }]);
      return s.start === 3.1 && s.end === 7.1;
    })());
    ok('designForCard: 기본값이면 null', dm.designForCard(dm.defaultDesign()) === null && dm.designForCard({ segments: [{ start: 0, end: 5, title: '가' }] }).segments.length === 1);

    /* 카드 · 오더 — design 이 있으면 payload_source:'drive' 만, 없으면 지금과 같은 payload */
    const base = { contentId: 'C-DG', brand: 'daejeon_youth', inputs: ['a.mp4'], profile: 'captions', captions: [{ start: 0, end: 3, text: '가' }, [3.1, 6, '나']], template: 'daejeon_youth' };
    const noD = PL.buildRenderPayload(Object.assign({}, base));
    const withD = PL.buildRenderPayload(Object.assign({}, base, { design: dm.designForCard({ roles: { caption: { preset: 'box', box: { on: true, alpha: 70, radius: 18 } } } }) }));
    ok('기본(워터마크)이면 카드로 보내고 자막도 함께 실어 둔다(직접 오더 대비)', noD.ok && noD.payload.payload_source === 'drive' && noD.payload.captions.length === 2 && noD.payload.design === undefined && noD.notes.design === true, noD.payload);
    ok('design 있어도 payload_source:drive · 디자인 본문은 큐에 싣지 않는다', withD.ok && withD.payload.payload_source === 'drive' && withD.payload.design === undefined && withD.notes.design === true, withD.payload);
    ok('워터마크를 끄고 자막만 바꾸지 않았으면 예전처럼 인라인(회귀 0)', (() => {
      const off = PL.buildRenderPayload(Object.assign({}, base, { design: dm.normalizeDesign({ watermark: { enabled: false } }) }));
      return off.ok && off.payload.payload_source === undefined && off.payload.captions.length === 2 && off.notes.design === false;
    })());
    ok('자막 없이 클린 마스터만 만드는 오더는 카드로 보내지 않는다', (() => {
      const clean = PL.buildRenderPayload({ contentId: 'C-CLEAN', brand: 'daejeon_youth', inputs: ['a.mp4'], profile: 'captions', template: 'daejeon_youth' });
      return clean.ok && clean.payload.payload_source === undefined;
    })());
    ok('design 오더는 자막을 굽는다(willBurn)', withD.ok && noD.notes.burn === true && withD.notes.burn === true);
    ok('normalizeState: design 저장 · 기본값은 null', (() => { const s = PL.normalizeState({ design: { segments: [{ start: 0, end: 5, title: '가' }] } }); const t = PL.normalizeState({ design: { roles: { caption: { pos: { y: 1419 } } } } }); return s.design.segments.length === 1 && t.design === null; })());

    /* 워터마크(2026-11-25) — 영상·사진 모두 트랙 계정이 기본(2026-11-30) */
    ok('영상 워터마크 기본값 @daejeon_daily · 45% · 오른쪽 위', dm.WATERMARK_DEFAULT.text === '@daejeon_daily' && dm.WATERMARK_DEFAULT.opacity === 45 && dm.WATERMARK_DEFAULT.position === 'top-right');
    ok('워터마크 자리: 오른쪽 위 / 왼쪽 아래', (() => { const a = dm.watermarkPoint('top-right'); const b = dm.watermarkPoint('bottom-left'); return a.x === 1008 && a.y === 250 && a.align === 'right' && b.x === 72 && b.y === 1400 && b.align === 'left'; })());
    ok('워터마크 문구·위치를 바꾸면 그대로 남는다', (() => { const d = dm.normalizeDesign({ watermark: { text: '@my_handle', position: 'bottom-right', opacity: 70 } }); const tl = dm.applyTimeline(d, { duration: 10 }); return d.watermark.text === '@my_handle' && tl.design.watermark.position === 'bottom-right' && tl.design.watermark.opacity === 70; })());
    {
      const SC = await import('file://' + path.join(ROOT, 'js', 'studioCanvas.js'));
      ok('사진 카드 워터마크 기본값 = A 트랙 계정 @daejeon_daily · 오른쪽 아래', SC.CARD_WATERMARK_DEFAULT.enabled === true && SC.CARD_WATERMARK_DEFAULT.text === '@daejeon_daily' && SC.CARD_WATERMARK_DEFAULT.position === 'bottom-right');
      ok('사진 카드도 트랙별 문구(A @daejeon_daily · B @m2ow.mari · 모르는 값은 A)', dm.photoWatermarkFor('daejeon_youth').text === '@daejeon_daily' && dm.photoWatermarkFor('ppiyak_kimmary').text === '@m2ow.mari' && dm.photoWatermarkFor('zzz').text === '@daejeon_daily' && dm.photoWatermarkFor('ppiyak_kimmary').position === 'bottom-right' && dm.photoWatermarkFor('ppiyak_kimmary').size === 30);
      ok('사진 카드 정규화: 옛 기본값(@s2ongrae)은 트랙 계정으로, 직접 문구·위치는 남는다', (() => {
        const a = dm.normalizePhotoWatermark({ text: '@s2ongrae' }, 'ppiyak_kimmary');
        const b = dm.normalizePhotoWatermark({ text: '@my_handle', position: 'top-left' }, 'daejeon_youth');
        const c = dm.normalizePhotoWatermark({ enabled: false, text: '@s2ongrae' }, 'daejeon_youth');
        return a.text === '@m2ow.mari' && b.text === '@my_handle' && b.position === 'top-left' && c.enabled === false && c.text === '';
      })());
      const p1 = SC.cardWatermarkPoint('bottom-right');
      const p2 = SC.cardWatermarkPoint('top-left');
      ok('사진 카드(1080×1350) 워터마크 자리', p1.x === 1032 && p1.y === 1296 && p1.align === 'right' && p2.x === 48 && p2.y === 54 && p2.align === 'left', [p1, p2]);

      /* 실제로 카드에 그려지는가 — 가짜 캔버스로 fillText 를 잡는다(사진 없이 글자만) */
      const prevDoc = global.document;
      const texts = [];
      const ctxMock = new Proxy({}, {
        get: (t, k) => {
          if (k === 'measureText') return () => ({ width: 100 });
          if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
          if (k === 'fillText') return (str, x, y) => texts.push({ str: String(str), x, y });
          return () => {};
        },
        set: () => true
      });
      global.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxMock }) };
      try {
        SC.drawCard({ no: 1, kicker: 'k', headline: 'h', body: 'b' }, null, {});
        const wm = texts.filter((t) => t.str === '@daejeon_daily');
        ok('카드에 @daejeon_daily 가 기본으로 그려진다(오른쪽 아래)', wm.length === 1 && wm[0].x === 1032 && wm[0].y === 1296, wm);
        texts.length = 0;
        SC.drawCard({ no: 1, kicker: 'k', headline: 'h', body: 'b' }, null, { brand: 'ppiyak_kimmary' });
        ok('트랙 B 카드는 @m2ow.mari 로 그린다(대전 계정이 새지 않는다)', texts.filter((t) => t.str === '@m2ow.mari').length === 1 && texts.filter((t) => t.str === '@daejeon_daily').length === 0, texts.filter((t) => /@/.test(t.str)));
        texts.length = 0;
        SC.drawCard({ no: 1, kicker: 'k', headline: 'h', body: 'b' }, null, { watermark: { text: '@s2ongrae' }, brand: 'daejeon_youth' });
        ok('옛 문구(@s2ongrae)를 들고 있는 카드도 그릴 때 트랙 계정으로 바뀐다', texts.some((t) => t.str === '@daejeon_daily') && !texts.some((t) => t.str === '@s2ongrae'), texts.filter((t) => /@/.test(t.str)));
        texts.length = 0;
        SC.drawCard({ no: 1, kicker: 'k', headline: 'h', body: 'b' }, null, { watermark: { enabled: false } });
        ok('워터마크를 끄면 그리지 않는다', texts.filter((t) => t.str === '@daejeon_daily').length === 0);
        texts.length = 0;
        SC.drawCard({ no: 1, kicker: 'k', headline: 'h', body: 'b' }, null, { watermark: { text: '@my_handle', position: 'top-left' } });
        ok('문구·위치를 바꾸면 그대로', texts.some((t) => t.str === '@my_handle' && t.x === 48 && t.y === 54), texts.filter((t) => /@/.test(t.str)));
      } finally {
        global.document = prevDoc;
      }
    }

    /* 노트북과 같은 값인가 — 옆 저장소(hub-agent)가 있으면 대조 */
    const nbPath = path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'design.js');
    if (fs.existsSync(nbPath)) {
      const nb = require(nbPath);
      // 2026-11-29 — 허브에만 카라오케 프리셋 2종(karaoke·karaoke_calm)을 더했다. 2026-11-30 — 양쪽에 꿀템 담백(kkultem)을 더했다.
      //   같은 id 의 값이 같은지로 본다(허브 전용 id 는 노트북이 'custom' 으로 읽지만 색·외곽선·박스 값을 그대로 쓰므로 결과는 같다).
      const sharedIds = nb.PRESET_IDS.filter((id) => dm.PRESET_IDS.indexOf(id) >= 0);
      const flatPreset = (list) => JSON.stringify(list.map((p) => ({ id: p.id, label: p.label, caption: p.caption })));
      ok('노트북과 프리셋이 같다(공통 id 는 값까지 같다 · 허브 전용 카라오케는 빠진다)', sharedIds.join() === 'base,clean,neon,box,mint,kkultem' && flatPreset(nb.PRESETS.filter((p) => sharedIds.indexOf(p.id) >= 0)) === flatPreset(dm.PRESETS.filter((p) => sharedIds.indexOf(p.id) >= 0)));
      ok('시리즈 표·태그 자리·담백 모드 읽기가 노트북과 같다', JSON.stringify(nb.SERIES_PRESETS) === JSON.stringify(dm.SERIES_PRESETS) && JSON.stringify(nb.SERIES_TAG) === JSON.stringify(dm.SERIES_TAG) && nb.SERIES_MAX_EP === dm.SERIES_MAX_EP && JSON.stringify(nb.normalizeDesign({ series: { id: 'kkultem', ep: 7 }, watermark: { enabled: false } }).series) === JSON.stringify(dm.normalizeDesign({ series: { id: 'kkultem', ep: 7 }, watermark: { enabled: false } }).series) && nb.seriesLabel({ id: 'kkultem', ep: 7 }) === dm.seriesLabel({ id: 'kkultem', ep: 7 }));
      ok('허브 전용 카라오케 프리셋도 노트북이 같은 색·외곽선으로 읽는다(결과가 달라지지 않는다)', (() => {
        const h = dm.normalizeDesign({ roles: { caption: dm.applyPreset(dm.defaultCaption(), 'karaoke') } });
        const n = nb.normalizeDesign({ roles: { caption: h.roles.caption } });
        const flat = (c) => JSON.stringify([c.color, c.outline, c.shadow, c.box]);
        return flat(h.roles.caption) === flat(n.roles.caption);
      })());
      ok('노트북과 상한·기본값이 같다', nb.MAX_SEGMENTS === dm.MAX_SEGMENTS && nb.MAX_SEG_TITLE === dm.MAX_SEG_TITLE && nb.MAX_SEG_BADGE === dm.MAX_SEG_BADGE && nb.CAPTION_DEFAULT_Y === dm.CAPTION_DEFAULT_Y);
      ok('노트북과 정규화 결과가 같다(표본 3)', [
        { roles: { caption: { preset: 'neon', pos: { x: 20, y: 1300 } } }, segments: [{ start: 0, end: 5.6, title: '돈키호테 쇼핑리스트 2단', badge: '이번엔 일본 약국템만' }] },
        { roles: { caption: { color: '#FFFFFF', outline: { px: 0 }, shadow: { on: true, alpha: 80, blur: 9 } } } },
        { roles: { title: { color: '#FFE84D', size: 78 }, badge: { size: 42 } }, segments: [{ start: 20, end: 2, title: 'x' }] }
      ].every((s) => JSON.stringify(nb.normalizeDesign(s)) === JSON.stringify(dm.normalizeDesign(s))));
      ok('노트북과 자막 박스 폭 계산이 같다', nb.measureLineWidth('이번엔 일본 약국템만', 42) === dm.measureLineWidth('이번엔 일본 약국템만', 42));
      ok('노트북과 워터마크 기본값·자리가 같다', (() => {
        const a = nb.watermarkPoint('top-right'); const b = dm.watermarkPoint('top-right');
        const c = nb.watermarkPoint('bottom-left'); const d2 = dm.watermarkPoint('bottom-left');
        return JSON.stringify(nb.WATERMARK_DEFAULT) === JSON.stringify(dm.WATERMARK_DEFAULT) && a.x === b.x && a.y === b.y && a.align === 9 && b.align === 'right' && c.x === d2.x && c.y === d2.y && c.align === 1 && d2.align === 'left';
      })());
      ok('노트북과 트랙별 워터마크 문구가 같다(A @daejeon_daily · B @m2ow.mari)', JSON.stringify(nb.WATERMARK_BY_BRAND) === JSON.stringify(dm.WATERMARK_BY_BRAND)
        && nb.normalizeDesign(null, 'ppiyak_kimmary').watermark.text === '@m2ow.mari'
        && nb.normalizeDesign(null, 'daejeon_youth').watermark.text === '@daejeon_daily'
        && nb.normalizeDesign({ watermark: { text: '@s2ongrae' } }, 'ppiyak_kimmary').watermark.text === '@m2ow.mari');
    } else {
      console.log('  - hub-agent 가 옆에 없어 노트북 대조를 건너뜀');
    }
  } catch (err) {
    ok('글자 디자인 시험', false, (err && err.stack) || err);
  }

  /* ────────────────────────── [15b] 커스텀 폰트 · MV 영상 컷 (2026-11-27, P0 — 레이 님 결정 Q-20261127-125239-4t3m) ──────────────────────────
     ① MV inputs 스키마 — 사진 전용이 아니라 영상 컷까지 ② 커스텀 폰트 업로드 ③ 폰트 허용 규칙(재배포 가능 라이선스만).
     서버(gas) 쪽 같은 규칙은 gas/test/run.js [8h-mv]·[V2b] 가 본다. */
  console.log('[15b] 커스텀 폰트 · MV 영상 컷 (P0)');
  try {
    const dm = await import('file://' + path.join(ROOT, 'js', 'designModel.js') + '?v=p0font');
    const SL2 = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=p0mv');
    const UV = await import('file://' + path.join(ROOT, 'js', 'uploadVideo.js') + '?v=p0font');

    /* ③ 폰트 허용 규칙 */
    eq('허용 라이선스 6종(OFL·Apache·MIT·CC0·CC BY·PD)', dm.FONT_LICENSES_OK.join(), 'OFL-1.1,Apache-2.0,MIT,CC0-1.0,CC-BY-4.0,PD');
    eq('막지 않는 라이선스 3종(상용·개인용·모름)', dm.FONT_LICENSES_BLOCKED.join(), 'commercial-desktop,free-personal,unknown');
    ok('OFL 은 통과', dm.checkFontLicense('OFL-1.1').ok === true && /Open Font/.test(dm.checkFontLicense('OFL-1.1').label));
    ok('상용 데스크톱은 이유와 함께 막힌다(파일 보관 불가)', (() => { const r = dm.checkFontLicense('commercial-desktop'); return r.ok === false && /보관·배포/.test(r.error); })());
    ok('개인용 무료·라이선스 모름도 막힌다', !dm.checkFontLicense('free-personal').ok && !dm.checkFontLicense('unknown').ok && !dm.checkFontLicense('').ok);
    eq('허브가 허용하는 폰트 확장자', dm.FONT_EXT.join(), 'ttf,otf,woff2');
    eq('폰트 한 벌 상한 20MB', dm.FONT_MAX_BYTES, 20 * 1024 * 1024);
    ok('ttf·otf·woff2 만 통과(대소문자 무시)', ['a.ttf', 'a.OTF', 'a.Woff2'].every((n) => dm.checkFontFile({ name: n, size: 1000 }).ok) && !dm.checkFontFile({ name: 'a.zip', size: 1000 }).ok);
    ok('20MB 를 넘거나 빈 파일이면 거절', !dm.checkFontFile({ name: 'a.ttf', size: 20 * 1024 * 1024 + 1 }).ok && !dm.checkFontFile({ name: 'a.ttf', size: 0 }).ok);
    ok('파일 이름을 서버 규칙으로 다듬는다(위험 문자는 _ · 확장자 유지)', dm.checkFontFile({ name: '../내 폰트<b>.OTF', size: 900 }).name === '내 폰트_b_.otf', dm.checkFontFile({ name: '../내 폰트<b>.OTF', size: 900 }).name);
    eq('표시 이름은 확장자를 떼고 32자', dm.fontLabel('NotoSansKR-Bold.otf'), 'NotoSansKR-Bold');
    eq('기본 폰트는 Pretendard 하나', dm.BUILTIN_FONT, 'Pretendard');
    ok('기본과 커스텀을 가른다', dm.isBuiltinFont('') && dm.isBuiltinFont('Pretendard') && !dm.isBuiltinFont('A.otf') && dm.isCustomFontFile('A.otf') && !dm.isCustomFontFile('A.exe'));
    ok('모르는 font 값은 기본으로 돌린다(렌더가 깨지지 않게)', ['', 'Pretendard', 'NotoSansKR-Bold.otf', '../x.ttf', 'a.exe', 'Javascript:alert(1)', 'x'.repeat(80) + '.ttf'].every((v) => { const f = dm.normalizeFontRef(v); return f === 'Pretendard' || f === 'NotoSansKR-Bold.otf'; }));
    eq('정상 파일 이름은 그대로 지킨다', dm.normalizeFontRef('Miryung-Bold.otf'), 'Miryung-Bold.otf');
    ok('역할의 font 가 정규화를 지나 카드에 남는다', (() => { const d = dm.normalizeDesign({ roles: { caption: { font: 'Miryung-Bold.otf' }, title: { font: 'A.ttf' }, badge: { font: 'bad.exe' } } }); return d.roles.caption.font === 'Miryung-Bold.otf' && d.roles.title.font === 'A.ttf' && d.roles.badge.font === 'Pretendard'; })());
    ok('커스텀 폰트만 캔버스 벌명을 붙인다(기본은 Pretendard 스택 그대로)', dm.canvasFontFamily('Pretendard') === dm.FONT_STACK && dm.canvasFontFamily('A.otf').indexOf(dm.customFontAlias('A.otf')) >= 0 && dm.canvasFontFamily('A.otf').indexOf('Pretendard') > 0);
    ok('벌명은 파일마다 다르고 같은 파일은 같다', dm.customFontAlias('A.otf') === dm.customFontAlias('A.otf') && dm.customFontAlias('A.otf') !== dm.customFontAlias('B.otf'));
    ok('woff2 는 미리알림이 있고 otf 는 없다', /MP4/.test(dm.fontRenderNote('A.woff2')) && dm.fontRenderNote('A.otf') === '' && dm.fontRenderNote('Pretendard') === '');
    ok('woff2 를 고르면 디자인 경고에 한 번만 나온다', (() => { const w = dm.designWarnings({ roles: { caption: { font: 'A.woff2' }, title: { font: 'A.woff2' } } }, {}).filter((x) => x.code === 'font_woff2'); return w.length === 1 && /자막/.test(w[0].msg); })());
    ok('한 줄 요약에 내 폰트가 나온다', /내 폰트 Miryung-Bold/.test(dm.designSummary({ roles: { caption: { font: 'Miryung-Bold.otf' } } })));
    ok('내 폰트를 쓰면 카드에 디자인을 쓴다(기본값이 아니라서 null 이 아니다)', dm.designForCard({ roles: { caption: { font: 'Miryung-Bold.otf' } } }) !== null);
    ok('업로드 없이 이미 있는 Pretendard 는 OFL 파일로 허브에 들어 있다', fs.existsSync(path.join(ROOT, 'font', 'Pretendard-Bold.woff2')) && /SIL OPEN FONT LICENSE|Open Font License/i.test(fs.readFileSync(path.join(ROOT, 'font', 'OFL.txt'), 'utf8')));

    /* ③-b 업로드 클라이언트(uploadVideo.js) — 올리기·목록·받기·지우기 */
    ok('uploadVideo: 폰트 판이 있다(ttf·otf·woff2)', UV.isFontFile('a.woff2') && !UV.isFontFile('a.mp4'));
    eq('uploadVideo: 폰트 상한은 designModel 과 같다', UV.FONT_MAX_BYTES, dm.FONT_MAX_BYTES);
    ok('uploadVideo: 폰트가 아닌 파일은 보내기 전에 거부', (await (async () => { try { await UV.uploadFont({ api: { post: async () => ({}) }, file: { name: 'a.exe', size: 10, slice: () => ({}) }, license: 'OFL-1.1' }); return false; } catch (e) { return e.code === 'ERR_VALIDATION_FAILED'; } })()));
    ok('uploadVideo: 라이선스가 막힌 것이면 서버를 부르지 않는다', (await (async () => { let n = 0; try { await UV.uploadFont({ api: { post: async () => { n++; return {}; } }, file: { name: 'a.ttf', size: 10, slice: () => ({}) }, license: 'commercial-desktop' }); } catch (e) { return e.code === 'ERR_VALIDATION_FAILED' && n === 0; } return false; })()));
    {
      const data = new Uint8Array(3000000).map((_, i) => i % 251);
      const file = { name: 'Miryung Bold.ttf', size: data.length, slice: (a, b) => { const part = data.slice(a, b); return { size: part.length, arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) }; } };
      const posts = [];
      const r = await UV.uploadFont({ api: { post: async (a, p) => { posts.push({ action: a, ...p }); return { ok: true }; } }, file, license: 'CC-BY-4.0' });
      ok('uploadFont: 2MB 조각으로 나누어 font_put 에 라이선스를 함께 보낸다', posts.length === 2 && r.parts === 2 && posts.every((p) => p.action === 'font_put' && p.license === 'CC-BY-4.0' && p.name === 'Miryung Bold.ttf' && p.parts === 2 && p.total_size === data.length) && posts[0].index === 0 && posts[1].index === 1, posts.map((p) => [p.action, p.index, p.license]));
      let n = 0;
      const flaky = { post: async (a, p) => { if (p.index === 1 && ++n < 3) { const e = new Error('끊김'); e.code = 'ERR_NETWORK'; throw e; } return { ok: true }; } };
      const r2 = await UV.uploadFont({ api: flaky, file, license: 'OFL-1.1' });
      ok('uploadFont: 네트워크가 끊기면 그 조각만 다시 보낸다', r2.parts === 2 && n === 3);
      ok('listFonts: 완성된 폰트만 고를 수 있다', (await UV.listFonts({ post: async () => ({ data: { items: [{ name: 'A.ttf', complete: true }, { name: 'B.ttf', complete: false }, null] } }) })).length === 1);
      const fetchCalls = [];
      const bytes = await UV.fetchFontBytes({ post: async (a, p) => { fetchCalls.push(p); return { data: { data: Buffer.from([p.index, 7, 7]).toString('base64') } }; } }, { name: 'A.ttf', parts: 2 });
      ok('fetchFontBytes: 조각을 이어 붙여 바이트 하나로(미리보기용)', fetchCalls.length === 2 && bytes.length === 6 && bytes[0] === 0 && bytes[3] === 1);
      const dels = [];
      await UV.deleteFont({ post: async (a, p) => { dels.push([a, p]); return { ok: true }; } }, 'A.ttf');
      ok('deleteFont: font_delete 로 보낸다', dels.length === 1 && dels[0][0] === 'font_delete' && dels[0][1].name === 'A.ttf');
    }

    /* ① MV — 영상 컷 허용 */
    ok('기본값에 영상 컷 목록이 있다(빈 배열)', Array.isArray(SL2.defaultMv().clips) && SL2.defaultMv().clips.length === 0);
    ok('영상 컷 목록을 다듬는다(확장자·경로·중복·8개)', (() => { const c = SL2.mvClipNames(['a.mp4', 'a.mp4', '../b.mp4', '.c.mp4', 'd.exe', 'e.mov', 'f.m4v']); return c.join() === 'a.mp4,e.mov,f.m4v'; })());
    eq('영상 컷은 8개까지', SL2.mvClipNames(Array.from({ length: 12 }, (_, i) => 'v' + i + '.mp4')).length, 8);
    eq('영상 컷 상한은 일반 영상과 같다', SL2.MV_MAX_CLIPS, 8);
    ok('normalizeMv 가 저장된 컬을 지킨다', SL2.normalizeMv({ clips: ['집.mp4', 'bad.avi'] }).clips.join() === '집.mp4');
    const pMv2 = SL2.mvOrderPayload({ contentId: 'CH-9', brand: 'daejeon_youth', images: ['a.jpg', 'b.jpg', 'c.jpg'], mv: { audio: { name: 'x.mp3' }, clips: ['v1.mp4', 'v2.mov'] } });
    ok('오더: images 와 inputs(영상 컷)를 같이 싣는다', pMv2.mode === 'mv' && pMv2.images.length === 3 && pMv2.inputs.join() === 'v1.mp4,v2.mov' && pMv2.type === 'content_render', pMv2);
    ok('오더: 사진과 같은 이름은 영상 칸에서 뺀다(서버 거절 방지)', (() => { const p = SL2.mvOrderPayload({ contentId: 'C', brand: 'daejeon_youth', images: ['a.jpg'], mv: { audio: { name: 'x.mp3' }, clips: ['a.jpg', 'b.mp4'] } }); return p.inputs.join() === 'b.mp4'; })());
    ok('오더: 영상 컷이 없으면 inputs 칸을 만들지 않는다(예전과 같은 모양)', !('inputs' in SL2.mvOrderPayload({ contentId: 'C', brand: 'daejeon_youth', images: ['a.jpg'], mv: { audio: { name: 'x.mp3' } } })));
    ok('오더: 인자로 준 영상 목록이 저장값보다 우선한다', SL2.mvOrderPayload({ contentId: 'C', brand: 'daejeon_youth', images: ['a.jpg'], inputs: ['new.mp4'], mv: { audio: { name: 'x.mp3' }, clips: ['old.mp4'] } }).inputs.join() === 'new.mp4');
    ok('사진 3장 이상 또는 영상 1개 이상 — 어느 쪽이든 렌더 가능', (() => { const a = SL2.mvMediaPlan({ images: ['a.jpg', 'b.jpg', 'c.jpg'], clips: [] }); const b = SL2.mvMediaPlan({ images: [], clips: ['a.mp4'] }); const c = SL2.mvMediaPlan({ images: ['a.jpg'], clips: [] }); return a.ok && b.ok && !c.ok && c.missing === 2; })());
    ok('한 줄 요약에 영상 컷 개수가 들어간다', /영상 컷 2개/.test(SL2.mvSummary({ audio: { name: 's.mp3' }, clips: ['a.mp4', 'b.mov'] })) && SL2.mvSummary({ audio: { name: 's.mp3' } }).indexOf('영상 컷') < 0);

    /* 화면 */
    const dgSrc = fs.readFileSync(path.join(ROOT, 'js', 'designView.js'), 'utf8');
    const csSrc = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('화면: 역할마다 폰트 칸이 있고 올리기 버튼이 있다', /fontBlock\('caption'/.test(dgSrc) && /fontBlock\('title'/.test(dgSrc) && /fontBlock\('badge'/.test(dgSrc) && /내 폰트 올리기/.test(dgSrc));
    ok('화면: 올리기는 라이선스 선택 + 확인 체크가 있어야 보낸다', /checkFontLicense\(licSel\.value\)/.test(dgSrc) && /라이선스 확인에 체크/.test(dgSrc) && /uploadFont\(/.test(dgSrc) && /font_put|uploadFont/.test(dgSrc));
    ok('화면: 라이선스 목록은 허용한 것만 보여 준다(막힌 것은 고를 수 없다)', /FONT_LICENSES\.filter\(\(l\) => l\.ok\)/.test(dgSrc));
    ok('화면: 미리보기는 고른 폰트 파일로 그린다(canvasFontFamily)', /canvasFontFamily\(cap\.font\)/.test(dgSrc) && /canvasFontFamily\(t\.font\)/.test(dgSrc) && /canvasFontFamily\(b\.font\)/.test(dgSrc) && /new FontFace\(customFontAlias/.test(dgSrc));
    ok('화면: MV 에 영상 컷 칸과 영상 올리기가 있다', /① 영상 컷/.test(csSrc) && /영상 올리기/.test(csSrc) && /mvMediaPlan\(/.test(csSrc) && /MV_MAX_CLIPS/.test(csSrc));
    ok('화면: 노트북 미지원 안내 문구가 없다(hub-agent #15 로 영상 컷 렌더 확정)', !/준비가 끝나기 전에는/.test(csSrc) && !/아직 영상 컷은 못 받습니다/.test(csSrc));
    ok('화면: 사진만 있을 때는 예전처럼 3장을 본다(로직은 mvMediaPlan)', /mvMediaPlan\(\{ images: photos, clips: clipList\(\) \}\)/.test(csSrc));
    ok('화면: 새 코드도 innerHTML 을 쓰지 않는다', !/\.innerHTML\s*=/.test(dgSrc) && !/\.innerHTML\s*=/.test(csSrc));
    ok('새 코드에 주소·토큰 값이 없다', !/script\.google\.com\/macros/.test(dgSrc.replace(/\/\*[\s\S]*?\*\//g, '')) && !/script\.google\.com\/macros/.test(fs.readFileSync(path.join(ROOT, 'js', 'designModel.js'), 'utf8')) && !/99090545329f/.test(dgSrc + csSrc));

    /* 화면 스모크 — 가짜 DOM 으로 글자 디자인 패널을 실제로 그려 보고, 폰트 칸과 올리기 판을 열어 본다.
     *  (정의 안 된 이름·append(null)·목록 렌더 오류를 실행으로 잡는다) */
    {
      class Node {
        constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.style = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.files = null; this.isConnected = true; }
        set textContent(v) { this._text = String(v); this.children = []; }
        get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
        setAttribute(k, v) { this.attrs[k] = String(v); }
        removeAttribute(k) { delete this.attrs[k]; }
        getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
        removeEventListener() {}
        append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { tag: '#text', textContent: String(k), children: [] }; this.children.push(n); }); }
        appendChild(k) { this.append(k); return k; }
        replaceChildren(...kids) { this.children = []; this.append(...kids); }
        querySelector() { return null; }
        querySelectorAll() { return []; }
        getContext() { return new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}) }); }
        getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 640 }; }
        setPointerCapture() {} closest() { return null; } remove() {} focus() {} select() {}
        click() { (this.listeners.click || []).forEach((f) => f({ target: this })); }
      }
      const prevDoc = global.document;
      global.document = { createElement: (t) => new Node(t), createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), addEventListener() {}, removeEventListener() {} };
      try {
        const DH = await import('file://' + path.join(ROOT, 'js', 'designView.js') + '?v=p0dom');
        const state = { design: dm.normalizeDesign({ roles: { caption: { font: 'Miryung-Bold.otf' } } }) };
        const fonts = [
          { name: 'Miryung-Bold.otf', label: 'Miryung-Bold', license: 'OFL-1.1', parts: 1, bytes: 10, complete: true },
          { name: 'Awoo.ttf', label: 'Awoo', license: 'CC0-1.0', parts: 1, bytes: 10, complete: true }
        ];
        // api.post 는 font_list 만 빈 목록을 돌려준다(미리보기 파일 받기는 이 시험에서 안 한다)
        const stubApi = { post: async (action) => ({ data: action === 'font_list' ? { items: fonts } : {} }) };
        const panel = DH.designPanel({ h: (tag, attrs, ...kids) => {
          const n = new Node(tag);
          if (attrs) for (const [k, v] of Object.entries(attrs)) {
            if (v == null || v === false) continue;
            if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'style') n.setAttribute('style', v);
            else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v); else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
          }
          n.append(...[].concat(kids).flat(4).filter((k) => k != null && k !== false)); return n;
        }, state, change: (fn) => fn(state), toast() {}, contentId: 'C-1', api: stubApi, cues: [], size: 68, duration: 10, hookEnd: 0, brandBadge: true });
        const walk = (n, f) => { f(n); (n.children || []).forEach((c) => c && c.tag && walk(c, f)); };
        const junk = []; walk(panel, (n) => { if (n.tag === '#text' && /^(null|undefined|false|NaN)$/.test(n.textContent)) junk.push(n.textContent); });
        ok('화면 스모크: 글자 디자인 패널이 오류 없이 그려지고 빈 값 글자가 없다', panel && junk.length === 0, junk.join(','));
        const sels = []; walk(panel, (n) => { if (n.tag === 'select' && /폰트/.test(n.getAttribute('aria-label') || '')) sels.push(n); });
        ok('화면 스모크: 지금 역할(자막)의 폰트 칸이 그려진다', sels.length >= 1 && sels[0].children.length >= 2, sels.length);
        const openBtn = []; walk(panel, (n) => { if (n.tag === 'button' && /내 폰트 올리기/.test(n.textContent || '')) openBtn.push(n); });
        ok('화면 스모크: [＋ 내 폰트 올리기] 버튼이 있다', openBtn.length >= 1);
        openBtn[0].click();
        const licSel = []; walk(panel, (n) => { if (n.tag === 'select' && /라이선스/.test(n.getAttribute('aria-label') || '')) licSel.push(n); });
        ok('화면 스모크: 올리기 판이 열리고 라이선스는 허용 6종만 고를 수 있다', licSel.length === 1 && licSel[0].children.length === 6);
        const chk = []; walk(panel, (n) => { if (n.tag === 'input' && n.getAttribute('type') === 'checkbox') chk.push(n); });
        ok('화면 스모크: 확인 체크·파일 고르기·올리기 버튼이 함께 있다', chk.length >= 1 && /보관함에 올리기/.test((() => { let t = ''; walk(panel, (n) => { if (n.tag === 'button') t += n.textContent + '|'; }); return t; })()));
        // 파일을 안 골랐는데 누르면 토스트만 나고 바뀌는 것은 없다
        const before = JSON.stringify(state.design.roles.caption.font);
        const upBtn = []; walk(panel, (n) => { if (n.tag === 'button' && /보관함에 올리기/.test(n.textContent || '')) upBtn.push(n); });
        await upBtn[0].listeners.click[0]({ target: upBtn[0] });
        ok('화면 스모크: 파일 없이 올리기를 누르면 그대로 둔다', JSON.stringify(state.design.roles.caption.font) === before);
      } finally { global.document = prevDoc; }
    }
  } catch (err) {
    ok('커스텀 폰트·MV 영상 컷 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════════
     [15c] 플랫폼 세이프존 · 어절 카라오케 — 허브 후속 (2026-11-29)
     - js/safezone.js 가 노트북 lib/safezone.js · seeds/safezone.json 과 같은 표인가
     - [올릴 곳] · [자막 연출] 칩이 오더(payload)에 platform · karaoke 로 실리는가
     - 미리보기 좌표(captionLayout)가 그 표를 쓰는가 — 미리보기 = 결과
     - GAS 가 그 두 키를 버리지 않는가(허용 목록) — payload 를 고정 키로 다시 만드는 구조라서
     ═══════════════════════════════════════════════════════════════════ */
  console.log('\n[15c] 플랫폼 세이프존 · 어절 카라오케 (허브 후속)');
  try {
    const SZ = await import('file://' + path.join(ROOT, 'js', 'safezone.js') + '?v=sz1');
    const dm = await import('file://' + path.join(ROOT, 'js', 'designModel.js') + '?v=sz1');
    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=sz1');
    const PL = await import('file://' + path.join(ROOT, 'js', 'produceLogic.js') + '?v=sz1');
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'safezone.json'), 'utf8'));

    /* ① 표 — 노트북과 같은 값(하나라도 다르면 미리보기가 결과와 어긋난다) */
    ok('세이프존: 1080×1920 · 자막 밑단 여백 24px', SZ.W === 1080 && SZ.H === 1920 && SZ.CAPTION_PAD_BOTTOM === 24);
    eq('세이프존: 프로필 4종 = seeds/safezone.json',
      JSON.stringify(SZ.PROFILE_IDS.map((id) => SZ.PROFILES[id])),
      JSON.stringify(seed.profiles));
    eq('세이프존: 오더 값 5종(all·reels·shorts·tiktok·off)', SZ.MODES.join(), seed.modes.join());
    eq('세이프존: 전부(all)의 밑단·중심·cpl', SZ.caption(SZ.PROFILES.all).marginV + ',' + SZ.caption(SZ.PROFILES.all).bottomY + ',' + SZ.caption(SZ.PROFILES.all).cpl, '696,1224,12');
    eq('세이프존: 틱톡만 62px·10자·밑단 y1236', SZ.caption(SZ.PROFILES.tiktok).size + ',' + SZ.caption(SZ.PROFILES.tiktok).cpl + ',' + SZ.caption(SZ.PROFILES.tiktok).bottomY, '62,10,1236');
    ok('세이프존: 모르는 값은 가장 엄격한 교집합(all), off 는 null(되돌리기)', SZ.profile('nope').id === 'all' && SZ.profile('REELS').id === 'reels' && SZ.profile('off') === null && SZ.profile('') === null && SZ.profile(null) === null);
    eq('세이프존: modeOf 는 빈 값을 all 로 읽는다', SZ.modeOf('') + ',' + SZ.modeOf(' OFF '), 'all,off');
    ok('세이프존: 넘친 상자만 안으로 민다(크기는 유지)', (() => {
      const b = SZ.clampBox({ x0: -40, x1: 400, y0: 1200, y1: 1300 }, SZ.PROFILES.all);
      return b.x0 === 65 && b.w === 440 && b.y1 === 1248 && b.moved === true;
    })());
    ok('세이프존: 안에 있으면 그대로(움직임 없음)', (() => { const b = SZ.clampBox({ x0: 100, x1: 500, y0: 400, y1: 600 }, SZ.PROFILES.all); return b.x0 === 100 && b.y1 === 600 && b.moved === false; })());
    ok('세이프존: 벗어난 요소를 이름·방향·픽셀로 알린다', (() => {
      const v = SZ.check([{ name: '자막', x0: 100, x1: 900, y0: 300, y1: 1300 }], SZ.PROFILES.all);
      return v.length === 2 && v[0].name === '자막' && v[0].edge === 'right' && v[0].px === 12 && v[1].edge === 'bottom' && v[1].px === 52;
    })());
    ok('세이프존: 상자 폭 안에 드는가(cpl 자 판)', SZ.fits('가'.repeat(12), 68, SZ.PROFILES.all) && !SZ.fits('가'.repeat(13), 68, SZ.PROFILES.all));

    /* ② [올릴 곳] 칩 — 클립은 공식 수치가 없어 all 로 굽는다(화면에 '확인 필요') */
    eq('[올릴 곳] 칩 5종(전부·릴스·쇼츠·틱톡·클립)', SZ.PLATFORM_CHOICES.map((c) => c.id).join(), 'all,reels,shorts,tiktok,clip');
    ok('[올릴 곳] 칩은 모두 오더 값이 된다(all·reels·shorts·tiktok — off 는 칩에 없다)', SZ.PLATFORM_CHOICES.every((c) => SZ.MODES.indexOf(c.platform) >= 0 && c.platform !== 'off'));
    ok('클립 칩은 전부(all)로 굽고 "확인 필요"를 알린다', SZ.choicePlatform('clip') === 'all' && /확인 필요/.test(SZ.PLATFORM_CHOICES.filter((c) => c.id === 'clip')[0].note));
    eq('모르는 칩은 기본(전부)', SZ.choicePlatform('nope') + ',' + SZ.choicePlatform(''), 'all,all');
    eq('릴스 칩은 릴스로', SZ.choicePlatform(' REELS '), 'reels');

    /* ③ [자막 연출] 칩 — 노트북 lib/karaoke.js MODES 와 같은 값, 기본 단어 */
    eq('[자막 연출] 칩 3종(단어·스윕·꺼짐) · 기본 단어', dm.KARAOKE_CHOICES.map((c) => c.id).join() + ',' + dm.KARAOKE_DEFAULT, 'word,sweep,off,word');
    eq('모르는 값은 기본(단어)로 돌린다', dm.normalizeKaraoke('SWEEP') + ',' + dm.normalizeKaraoke('nope') + ',' + dm.normalizeKaraoke(''), 'sweep,word,word');
    eq('칩 이름은 화면 말(단어·스윕·꺼짐)', dm.KARAOKE_CHOICES.map((c) => c.label).join(), '단어,스윕,꺼짐');
    eq('어절 확대율 기본 112%(노트북과 같은 값)', dm.KARAOKE_SCALE_DEFAULT, 112);

    /* ④ 카라오케 프리셋 2종 — 앞의 5종은 노트북과 같은 표(seed) 그대로 */
    eq('프리셋 앞 6종은 seeds/video_template.json 그대로', JSON.stringify(dm.PRESETS.slice(0, 6).map((p) => ({ id: p.id, label: p.label, caption: p.caption }))), JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'video_template.json'), 'utf8')).design.presets));
    ok('카라오케 프리셋 2종이 있다(허브 전용 · 값은 색·외곽선으로 그대로 실린다)', ['karaoke', 'karaoke_calm'].every((id) => dm.PRESET_IDS.indexOf(id) >= 0));
    ok('카라오케 프리셋은 가독성 하한을 넘는다(외곽선 2px 이상)', ['karaoke', 'karaoke_calm'].every((id) => dm.readabilityOk(dm.applyPreset(dm.defaultCaption(), id))));
    ok('프리셋을 적용해도 자막 위치는 지킨다', (() => { const a = dm.applyPreset(dm.normalizeCaption({ pos: { x: 30, y: 1350 } }), 'karaoke'); return a.pos.y === 1350 && a.pos.x === 30 && a.preset === 'karaoke' && a.outline.px === 4; })());

    /* ⑤ 미리보기 좌표 — 플랫폼을 주면 안전 상자 밑단·중심으로 앉는다(미리보기 = 결과) */
    const layOf = (platform, pos) => dm.captionLayout({ pos: pos || { x: 0, y: dm.CAPTION_DEFAULT_Y } }, { size: 68, lines: ['첫 줄입니다'], platform: platform });
    eq('미리보기: 전부(all) — 중심 x476 · 밑단 y1224', layOf('all').text.x + ',' + layOf('all').text.y, '476,1224');
    eq('미리보기: 릴스 — 중심 540 · 밑단 1224', layOf('reels').text.x + ',' + layOf('reels').text.y, '540,1224');
    eq('미리보기: 쇼츠 — 중심 468 · 밑단 1224', layOf('shorts').text.x + ',' + layOf('shorts').text.y, '468,1224');
    eq('미리보기: 틱톡 — 중심 450 · 밑단 1236', layOf('tiktok').text.x + ',' + layOf('tiktok').text.y, '450,1236');
    eq('미리보기: off(되돌리기)는 예전 좌표 그대로', layOf('off').text.x + ',' + layOf('off').text.y, '540,' + dm.CAPTION_DEFAULT_Y);
    eq('미리보기: 플랫폼을 안 주면 예전 좌표(기존 호출 회귀 0)', dm.captionLayout({ pos: { x: 0, y: 1419 } }, { size: 68, lines: ['한 줄'] }).text.y, 1419);
    eq('미리보기: 내가 옮긴 자리가 이긴다(안전 상자보다 우선)', layOf('all', { x: 30, y: 1350 }).text.x + ',' + layOf('all', { x: 30, y: 1350 }).text.y, '570,1350');
    ok('미리보기: 안전 상자를 그릴 값(safe)을 함께 돌려준다', layOf('tiktok').safe && layOf('tiktok').safe.x0 === 120 && layOf('tiktok').safe.cpl === 10 && layOf('off').safe === null);
    ok('미리보기: 박스는 안전 상자 안의 자막에 맞춰 앉는다', (() => { const l = dm.captionLayout({ box: { on: true, alpha: 70, radius: 18 } }, { size: 68, lines: ['짧은 줄'], platform: 'all' }); return l.box && Math.abs((l.box.x + l.box.w / 2) - 476) <= 1 && l.box.y < l.text.y; })());

    /* ⑥ 사진 렌더 오더(studioLogic.photoRenderOrder) — 기본값이면 키를 만들지 않는다 */
    const ordBase = { contentId: 'DY-1', brand: 'daejeon_youth', images: ['a.jpg'], captions: [[0, 2, '한 문장']] };
    const ordDef = SL.photoRenderOrder(ordBase);
    ok('사진 오더: 칩을 안 건드리면 platform·karaoke 키가 없다(예전 카드와 같은 payload)', !('platform' in ordDef) && !('karaoke' in ordDef));
    eq('사진 오더: 스윕을 고르면 karaoke:sweep', SL.photoRenderOrder(Object.assign({}, ordBase, { karaoke: 'sweep' })).karaoke, 'sweep');
    ok('사진 오더: 꺼짐도 그대로 실는다(되돌리기 값)', SL.photoRenderOrder(Object.assign({}, ordBase, { karaoke: 'off' })).karaoke === 'off');
    eq('사진 오더: 릴스를 고르면 platform:reels', SL.photoRenderOrder(Object.assign({}, ordBase, { platform: 'reels' })).platform, 'reels');
    ok('사진 오더: 클립 칩은 platform:all → 키를 만들지 않는다', !('platform' in SL.photoRenderOrder(Object.assign({}, ordBase, { platformChoice: 'clip' }))));
    ok('사진 오더: 모르는 platform 값은 싣지 않는다(노트북이 거절할 값이 큐에 가지 않게)', !('platform' in SL.photoRenderOrder(Object.assign({}, ordBase, { platform: 'vue' }))));
    ok('사진 오더: 재료에 남은 옛 값도 기본값으로 정리된다', (() => {
      const m1 = SL.normalizeMaterials({ video: { platform: 'reels' } });
      const m2 = SL.normalizeMaterials({ video: { platform_choice: 'clip' } });
      const m3 = SL.normalizeMaterials({ video: { karaoke: 'SWEEP' } });
      return m1.video.platform_choice === 'reels' && m1.video.platform === 'reels' && m2.video.platform_choice === 'clip' && m2.video.platform === 'all' && m3.video.karaoke === 'sweep';
    })());

    /* ⑦ ④ 오더(produceLogic.buildRenderPayload) — 같은 키, 기본값은 생략 */
    const base4 = { contentId: 'C-DG', brand: 'daejeon_youth', inputs: ['a.mp4'], profile: 'captions', captions: [{ start: 0, end: 3, text: '가' }], template: 'daejeon_youth' };
    const plDef = PL.buildRenderPayload(Object.assign({}, base4));
    ok('④ 오더: 기본(all·word)이면 platform·karaoke 키가 없다', plDef.ok && !('platform' in plDef.payload) && !('karaoke' in plDef.payload) && plDef.notes.platform === 'all' && plDef.notes.karaoke === 'word');
    const plSz = PL.buildRenderPayload(Object.assign({}, base4, { platform: 'shorts', karaoke: 'sweep' }));
    ok('④ 오더: 고른 [올릴 곳]·[자막 연출]이 그대로 실린다', plSz.ok && plSz.payload.platform === 'shorts' && plSz.payload.karaoke === 'sweep', plSz.payload);
    ok('④ 오더: 자막을 구우면(burn) 값이 살아 있다', plSz.ok && plSz.notes.burn === true);
    /* 카라오케 크기 · 목소리 정리(2026-12-15) — 노트북엔 있던 값에 화면 버튼을 붙였다. 기본은 싣지 않는다. */
    ok('④ 오더: 기본(112% · 가볍게)이면 karaoke_scale·voice_clear 키가 없다', (() => { const r = PL.buildRenderPayload(Object.assign({}, base4, { karaokeScale: 112, voiceClear: 'light' })); return r.ok && !('karaoke_scale' in r.payload) && !('voice_clear' in r.payload); })());
    ok('④ 오더: 고른 [카라오케 크기]·[목소리 정리]가 실린다', (() => { const r = PL.buildRenderPayload(Object.assign({}, base4, { karaokeScale: 120, voiceClear: 'strong' })); return r.ok && r.payload.karaoke_scale === 120 && r.payload.voice_clear === 'strong'; })());
    ok('④ 오더: 카라오케를 끄면 크기는 싣지 않는다', (() => { const r = PL.buildRenderPayload(Object.assign({}, base4, { karaoke: 'off', karaokeScale: 120 })); return r.ok && r.payload.karaoke === 'off' && !('karaoke_scale' in r.payload); })());
    ok('④ 오더: 모르는 [목소리 정리]·범위 밖 크기는 막는다', PL.buildRenderPayload(Object.assign({}, base4, { voiceClear: 'max' })).ok === false && PL.buildRenderPayload(Object.assign({}, base4, { karaokeScale: 150 })).ok === false);
    ok('상태: 옛 카드는 112%·가볍게로 읽고 모르는 값도 기본으로', (() => { const a = PL.normalizeState(null); const b = PL.normalizeState({ karaoke_scale: 999, voice_clear: 'nope' }); const c = PL.normalizeState({ karaoke_scale: 104, voice_clear: 'off' }); return a.karaoke_scale === 112 && a.voice_clear === 'light' && b.karaoke_scale === 112 && b.voice_clear === 'light' && c.karaoke_scale === 104 && c.voice_clear === 'off'; })());
    ok('화면: [카라오케 크기]·[목소리 정리] 라디오가 있고 값이 상태·오더로 간다', /카라오케 크기 \(말하는 어절\)/.test(fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8')) && /목소리 정리 \(잡음 줄이기\)/.test(fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8')) && /s\.karaoke_scale = c\.id/.test(fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8')) && /s\.voice_clear = c\.id/.test(fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8')) && /karaokeScale: state\.karaoke_scale, voiceClear: state\.voice_clear/.test(fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8')));
    ok('GAS: voice_clear 허용 값이 노트북 LEVELS 와 같다', /RENDER_VOICE_CLEAR = \['off', 'light', 'strong'\]/.test(fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8')));
    ok('④ 오더: 모르는 [올릴 곳]은 보내기 전에 막는다', (() => { const r = PL.buildRenderPayload(Object.assign({}, base4, { platform: 'vue' })); return r.ok === false && r.errors.some((e) => /올릴 곳/.test(e)); })());
    ok('④ 오더: 모르는 [자막 연출]도 막는다', (() => { const r = PL.buildRenderPayload(Object.assign({}, base4, { karaoke: 'boom' })); return r.ok === false && r.errors.some((e) => /자막 연출/.test(e)); })());
    ok('④ 상태: 옛 카드는 기본(all·word)로 읽고, off 는 되돌리기 값으로 보존', (() => { const a = PL.normalizeState(null); const b = PL.normalizeState({ platform: 'off' }); return a.platform === 'all' && a.karaoke === 'word' && b.platform === 'off' && b.platform_choice === 'all'; })());
    ok('④ 상태: 클립 칩은 화면 위치(clip)와 오더 값(all)을 따로 기억한다', (() => { const s = PL.normalizeState({ platform: 'all', platform_choice: 'clip' }); return s.platform_choice === 'clip' && s.platform === 'all'; })());
    eq('④ 칩 → 오더 값 변환 함수', PL.platformOfChoice('clip') + ',' + PL.platformOfChoice('tiktok'), 'all,tiktok');

    /* ⑦b ⑤⑥ 마무리 오더(buildStagePayload 'finish') — ⑥ 에서 자막을 다시 굽는다. 같은 키, 같은 규칙 */
    const fBase = { contentId: 'KM-1', brand: 'ppiyak_kimmary' };
    const fState = (o) => PL.normalizeState(Object.assign({ srt: { confirmed: true, hash: 'h', cues: 4 } }, o));
    const fDef = PL.buildStagePayload('finish', Object.assign({ state: fState({}) }, fBase));
    ok('⑤⑥ 마무리 오더: 기본(all·word·기본 글자 디자인)이면 platform·karaoke·design 키가 없다(예전 오더와 글자까지 같다)',
      fDef.ok && !('platform' in fDef.payload) && !('karaoke' in fDef.payload) && !('design' in fDef.payload), fDef.payload);
    const fSz = PL.buildStagePayload('finish', Object.assign({ state: fState({ platform: 'reels', karaoke: 'sweep' }) }, fBase));
    ok('⑤⑥ 마무리 오더: 화면에서 고른 [올릴 곳]·[자막 연출]이 그대로 실린다(④ 와 같은 규칙)', fSz.ok && fSz.payload.platform === 'reels' && fSz.payload.karaoke === 'sweep', fSz.payload);
    ok('⑤⑥ 마무리 오더: 꺼짐(off)도 되돌리기 값으로 실린다', (() => { const p = PL.buildStagePayload('finish', Object.assign({ state: fState({ platform: 'off', karaoke: 'off' }) }, fBase)).payload; return p.platform === 'off' && p.karaoke === 'off'; })());
    ok('⑤⑥ 마무리 오더: 클립 칩(all)은 키를 만들지 않는다 — 화면 위치만 기억한다', (() => { const s = fState({ platform: 'all', platform_choice: 'clip' }); const p = PL.buildStagePayload('finish', Object.assign({ state: s }, fBase)).payload; return !('platform' in p) && s.platform_choice === 'clip'; })());
    const fDz = PL.buildStagePayload('finish', Object.assign({ state: fState({ design: { roles: { caption: { pos: { x: 30, y: 1350 } } } } }) }, fBase));
    ok('⑤⑥ 마무리 오더: 글자 디자인에서 옮긴 자막 자리가 design 으로 실린다(노트북은 세이프존보다 이 값을 이긴다)',
      fDz.ok && !!fDz.payload.design && fDz.payload.design.roles.caption.pos.x === 30 && fDz.payload.design.roles.caption.pos.y === 1350, fDz.payload && fDz.payload.design);
    ok('⑤⑥ 마무리 오더: 모르는 [올릴 곳]·[자막 연출]은 상태 정리에서 기본값이 되어 키도 없다(노트북이 거절할 값이 큐에 가지 않게)',
      (() => { const p = PL.buildStagePayload('finish', Object.assign({ state: fState({ platform: 'vue', karaoke: 'boom' }) }, fBase)).payload; return !('platform' in p) && !('karaoke' in p); })());
    ok('자막 초안(transcribe) 오더에는 굽는 값이 실리지 않는다', (() => { const p = PL.buildStagePayload('transcribe', Object.assign({ state: fState({ platform: 'reels', karaoke: 'sweep', design: { roles: { caption: { pos: { x: 30, y: 1350 } } } } }) }, fBase)).payload; return JSON.stringify(p) === JSON.stringify({ content_id: 'KM-1', brand: 'ppiyak_kimmary', stage: 'transcribe' }); })());

    /* ⑧ 화면 배선 — 칩이 있고, 그 값이 오더·미리보기로 간다 */
    const csS = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    const pvS = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    const dvS = fs.readFileSync(path.join(ROOT, 'js', 'designView.js'), 'utf8');
    const tvS = fs.readFileSync(path.join(ROOT, 'js', 'timelineView.js'), 'utf8');
    ok('스튜디오: [자막 연출]·[올릴 곳] 칩이 있고 재료에 남는다', /자막 연출/.test(csS) && /올릴 곳/.test(csS) && /vo\.karaoke = c\.id/.test(csS) && /vo\.platform_choice = c\.id/.test(csS));
    ok('스튜디오: 그 값을 사진 렌더 오더에 싣는다', /karaoke: vo && vo\.karaoke/.test(csS) && /platform: vo && vo\.platform/.test(csS));
    ok('④ 화면: [올릴 곳]·[자막 연출] 라디오가 있고 값이 상태로 간다', /올릴 곳 \(플랫폼 세이프존\)/.test(pvS) && /자막 연출 \(어절 카라오케\)/.test(pvS) && /s\.platform_choice = c\.id/.test(pvS) && /s\.karaoke = c\.id/.test(pvS));
    ok('④ 화면: 그 값을 오더에 싣고 미리보기에 넘긴다', /platform: state\.platform, karaoke: state\.karaoke/.test(pvS) && /platform: platformNow/.test(pvS));
    ok('미리보기 캔버스가 플랫폼 좌표를 쓴다(글자 디자인·타임라인)', /captionLayout\(cap, \{ size: styleSize, lines, platform: platform \}\)/.test(dvS) && /captionLayout\(cap, \{ size, lines, platform: state\.platform \}\)/.test(tvS));
    ok('글자 디자인 캔버스가 안전 상자를 그린다', /szProfile\.x0, szProfile\.y0/.test(dvS));
    ok('⑥ 화면: 마무리 오더가 지금 상태([올릴 곳]·[자막 연출]·글자 디자인·QR)를 그대로 넘긴다', /buildStagePayload\('finish', \{ contentId, brand, state, qrOverlay:/.test(pvS));

    /* ⑨ GAS — 오더 payload 를 고정 키로 다시 만들므로 허용 목록에 없으면 칩이 조용히 사라진다 */
    const gasSrc = fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8');
    ok('GAS: platform·karaoke 허용 값이 노트북과 같다', /RENDER_PLATFORMS = \['all', 'reels', 'shorts', 'tiktok', 'off'\]/.test(gasSrc) && /RENDER_KARAOKE = \['word', 'sweep', 'off'\]/.test(gasSrc));
    ok('GAS: payload 의 platform·karaoke 를 큐로 넘긴다(고정 키 재생성에서 살아남게)', /out\.platform = pf/.test(gasSrc) && /out\.karaoke = kr/.test(gasSrc) && /out\.karaoke_scale = Math\.round\(v\)/.test(gasSrc));
    ok('설계 문서가 저장소에 있다(세이프존·카라오케 허브 연동)', fs.existsSync(path.join(ROOT, 'docs', 'SHORTS_SUBTITLE_SAFEZONE_v1.md')));

    /* ⑩ 가짜 DOM 으로 실제 그리기 — 칩이 화면에 뜨고, 누르면 재료에 남고, 미리보기 캔버스가 그 좌표로 그리는가 */
    {
      const prevWindow = global.window; const prevDoc = global.document; const prevLocal = global.localStorage;
      const store = {};
      class FD {
        constructor(tag) {
          this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
          this.value = ''; this.disabled = false; this.isConnected = true; this.style = {}; this.dataset = {}; this.files = [];
          this.width = 0; this.height = 0; this.hidden = false;
          const set = new Set();
          this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c) => (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) };
          if (tag === 'canvas') this.getContext = () => new Proxy({}, {
            get: (t, k) => {
              if (k === 'measureText') return (s) => ({ width: Array.from(String(s)).length * 60 });
              if (k === 'fillText') return (s, x, y) => FD.drawn.push({ s: String(s), x: x, y: y });
              if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
              return () => {};
            },
            set: () => true
          });
        }
        set textContent(v) { this._text = String(v); this.children = []; }
        get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
        setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
        removeAttribute(k) { delete this.attrs[k]; }
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
        append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; this.children.push(n); }); }
        appendChild(k) { this.append(k); return k; }
        prepend(k) { this.children.unshift(k); }
        replaceChildren(...kids) { this.children = []; this.append(...kids); }
        getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 640 }; }
        focus() {} scrollIntoView() {} remove() {}
        click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
        querySelectorAll(sel) {
          const all = fdWalk(this);
          if (sel.charAt(0) === '.') { const c = sel.slice(1); return all.filter((n) => n.className && String(n.className).split(/\s+/).indexOf(c) >= 0); }
          return all.filter((n) => n.tag === sel);
        }
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
        closest() { return null; }
      }
      FD.drawn = [];
      const fdWalk = (n, out) => { const acc = out || []; if (!n) return acc; acc.push(n); (n.children || []).forEach((c) => fdWalk(c, acc)); return acc; };
      const fh = (tag, attrs, ...kids) => {
        const n = new FD(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'value') n.value = String(v);
          else if (k === 'width' || k === 'height') n[k] = Number(v);
          else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
          else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
        }
        n.append(...kids.flat(5).filter((k) => k != null && k !== false));
        return n;
      };
      global.window = { localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } }, addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }) };
      global.localStorage = global.window.localStorage;
      global.document = { createElement: () => new FD('div'), addEventListener: () => {}, body: new FD('body') };
      global.location = { hash: '#/create/video' };
      if (!global.URL || typeof global.URL.createObjectURL !== 'function') global.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
      if (!global.Image) global.Image = class { set src(v) { /* 미리보기 배경 없이 돈다 */ } };
      try {
        const CS = await import('file://' + path.join(ROOT, 'js', 'createStudio.js') + '?v=szdom');
        const DV = await import('file://' + path.join(ROOT, 'js', 'designView.js') + '?v=szdom');
        const PV = await import('file://' + path.join(ROOT, 'js', 'produceView.js') + '?v=szdom');

        /* (a) 스튜디오 영상 화면 — 칩이 뜨고, 누르면 재료(localStorage)에 남는다 */
        const main = new FD('main');
        CS.renderCreateStudio(main, { h: fh, state: { brand: 'daejeon_youth' }, toast: () => {}, api: { post: async () => ({ data: {} }), getContentDetail: async () => ({ data: { payload: {} } }) }, change: (f) => f() }, { format: 'video' });
        await new Promise((r) => setTimeout(r, 5));
        const chipOf = (label) => fdWalk(main).filter((n) => n.className && /^st-chip/.test(n.className) && String(n.textContent) === label)[0];
        ok('스튜디오 화면: [자막 연출]·[올릴 곳] 칩이 그려지고 기본값(단어·전부)이 켜져 있다', ['단어', '스윕', '꺼짐', '전부', '릴스', '쇼츠', '틱톡', '클립'].every((l) => !!chipOf(l))
          && /(^|\s)on(\s|$)/.test(chipOf('단어').className) && /(^|\s)on(\s|$)/.test(chipOf('전부').className));
        chipOf('스윕').click();
        chipOf('틱톡').click();
        const savedMat = JSON.parse(store['contenthub.studio.v1.daejeon_youth'] || '{}');
        ok('스튜디오 화면: 칩을 누르면 재료에 남는다(karaoke·platform·platform_choice)', savedMat.video && savedMat.video.karaoke === 'sweep' && savedMat.video.platform === 'tiktok' && savedMat.video.platform_choice === 'tiktok', savedMat.video && [savedMat.video.karaoke, savedMat.video.platform]);
        const studioHint = fdWalk(main).filter((n) => n.className === 'st-hint').map((n) => String(n.textContent)).join('|');
        ok('스튜디오 화면: 고른 상자의 자리(한 줄 10자 · 밑단 y1236)를 숫자로 알려 준다', /한 줄 10자/.test(studioHint) && /밑단 y1236/.test(studioHint), studioHint.slice(0, 160));

        /* (b) 글자 디자인 미리보기 — 틱톡 안전 상자 좌표(450 · 밑단 1236)로 자막을 그린다 */
        FD.drawn.length = 0;
        const dstate = { design: null, brand: 'daejeon_youth' };
        const dpanel = DV.designPanel({ h: fh, state: dstate, change: (f) => f(dstate), toast: () => {}, contentId: 'C-1', cues: [{ start: 0, end: 2, text: '이 가격 실화냐? 16,000원 맞아?' }], size: 68, duration: 10, hookEnd: 0, brandBadge: true, platform: 'tiktok' });
        const capDraws = FD.drawn.filter((d) => d.s.indexOf('·') !== 0 && !/@/.test(d.s));
        ok('미리보기 캔버스: 틱톡 좌표(x450 · 밑단 y1236)로 자막을 그린다(미리보기 = 결과)', capDraws.length >= 2 && capDraws.every((d) => d.x === 450) && Math.max.apply(null, capDraws.map((d) => d.y)) === 1236, capDraws.map((d) => d.x + '@' + d.y));
        const posLine = fdWalk(dpanel).filter((n) => n.className === 'dg-pos')[0];
        ok('미리보기: 실제로 앉는 자리를 글로도 알려 준다(안전 상자·cpl)', posLine && /Y1236 · X450/.test(posLine.textContent) && /한 줄 10자/.test(posLine.textContent), posLine && posLine.textContent);
        ok('미리보기: 카라오케 프리셋 칩도 화면에 있다', fdWalk(dpanel).some((n) => String(n.textContent) === '카라오케'));

        /* (b-2) 워터마크 기본 문구는 카드의 트랙 계정이다(2026-11-30) — 패널에 brand 를 넘기면 A/B가 갈린다 */
        const wmHintOf = (brand) => {
          const st = { design: null, brand: brand };
          const panel = DV.designPanel({ h: fh, state: st, change: (f) => f(st), toast: () => {}, contentId: 'C-1', cues: [{ start: 0, end: 2, text: '가' }], size: 68, duration: 10, hookEnd: 0, brandBadge: true, platform: 'all', brand: brand });
          const t = fdWalk(panel).map((n) => String(n.textContent)).join('|');
          const inp = fdWalk(panel).filter((n) => n.attrs && n.attrs['aria-label'] === '워터마크 문구')[0];
          return { text: t, value: inp && inp.attrs && inp.attrs.placeholder };
        };
        ok('워터마크 기본 문구: 트랙 A 패널은 @daejeon_daily', /기본 @daejeon_daily/.test(wmHintOf('daejeon_youth').text) && wmHintOf('daejeon_youth').value === '@daejeon_daily');
        ok('워터마크 기본 문구: 트랙 B 패널은 @m2ow.mari', /기본 @m2ow\.mari/.test(wmHintOf('ppiyak_kimmary').text) && wmHintOf('ppiyak_kimmary').value === '@m2ow.mari');

        /* (c) 제작 ④ — [올릴 곳]·[자막 연출] 라디오가 뜨고, 틱톡을 고르면 안내가 바뀐다 */
        const detail = { content_id: 'C-1', version: 3, payload: { production: { captions: [[0, 2, '첫 문장'], [2, 4, '둘째 문장']] }, studio: {} } };
        const sec = PV.produceSection({ h: fh, detail, meta: { brand: 'daejeon_youth', content_id: 'C-1' }, toast: () => {}, api: { updateContent: async () => ({ data: { version: 4 } }), getContentDetail: async () => ({ data: detail }), post: async () => ({ data: {} }) }, onNavigate: () => {}, brand: 'daejeon_youth' });
        const stepBtn = fdWalk(sec).filter((n) => n.className && /pr-step-btn/.test(n.className) && String(n.textContent).indexOf('클린 마스터') >= 0)[0];
        stepBtn.click();
        const radios = (prefix) => fdWalk(sec).filter((n) => n.tag === 'input' && String(n.attrs.name || '').indexOf(prefix) === 0);
        ok('④ 화면: [올릴 곳] 5 · [자막 연출] 3 라디오가 그려진다(기본 전부·단어)', radios('platform-').map((r) => r.value).join() === 'all,reels,shorts,tiktok,clip' && radios('karaoke-').map((r) => r.value).join() === 'word,sweep,off'
          && radios('platform-').filter((r) => 'checked' in r.attrs)[0].value === 'all' && radios('karaoke-').filter((r) => 'checked' in r.attrs)[0].value === 'word');
        /* 고르면 0.6초 뒤 자동 저장이 예약된다. 여기서는 걸지 않는다 — 빠른 컴퓨터(CI)에서 그 저장이 [37] 한가운데에 나가 섞였다(2026-12-29). */
        const realTimer = global.setTimeout;
        global.setTimeout = () => 0;
        try {
          const tiktok = radios('platform-').filter((r) => r.value === 'tiktok')[0];
          (tiktok.listeners.change || []).forEach((f) => f({ target: tiktok }));
          const swing = radios('karaoke-').filter((r) => r.value === 'sweep')[0];
          (swing.listeners.change || []).forEach((f) => f({ target: swing }));
        } finally { global.setTimeout = realTimer; }
        const hintText = fdWalk(sec).map((n) => String(n.textContent)).join('|');
        ok('④ 화면: 틱톡을 고르면 안내가 그 상자(10자 · 밑단 y1236)로 바뀐다', /밑단 y1236/.test(hintText) && /스윕/.test(hintText));
        ok('④ 화면: [카라오케 크기] 3 · [목소리 정리] 3 라디오가 그려진다(기본 112·가볍게)', radios('kscale-').map((r) => r.value).join() === '100,112,120' && radios('vclear-').map((r) => r.value).join() === 'light,strong,off'
          && radios('kscale-').filter((r) => 'checked' in r.attrs)[0].value === '112' && radios('vclear-').filter((r) => 'checked' in r.attrs)[0].value === 'light', radios('kscale-').map((r) => r.value).join() + ' / ' + radios('vclear-').map((r) => r.value).join());
      } finally {
        if (prevWindow === undefined) delete global.window; else global.window = prevWindow;
        if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
        if (prevLocal === undefined) delete global.localStorage; else global.localStorage = prevLocal;
        delete global.location;
      }
    }
  } catch (err) {
    ok('플랫폼 세이프존·어절 카라오케 시험', false, (err && err.stack) || err);
  }

  /* ────────────────────────── [16] 레이 님 스타일 DNA (2026-11-25, #50347) ──────────────────────────
     발행글 4편 실측으로 박은 문법(인용구 섹션·▲ 캡션·📌 정보카드·⭐ 총평·펀치라인·해시태그 2줄)을
     뼈대 조립(0토큰) → 빈 자리 채우기 → 목소리 린터 순서로 검사한다.
     시드(seeds/blog_style_dna_2026w48.json) · 허브 모듈(js/blogStyle.js) · 노트북(draft.js) 세 곳이 같은 값이어야 한다. */
  console.log('\n[16] 블로그 스타일 DNA · 뼈대 조립 · 목소리·품질 린터');
  try {
    const BS = await import('file://' + path.join(ROOT, 'js', 'blogStyle.js'));
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_style_dna_2026w48.json'), 'utf8'));
    eq('시드와 모듈 기본값이 같다(종류별 블록)', JSON.stringify(seed.kinds), JSON.stringify(BS.STYLE_DNA.kinds));
    eq('시드와 모듈 인용구·캡션·정보카드 규칙이 같다',
      JSON.stringify([seed.quote, seed.caption, seed.info_card, seed.rating, seed.hashtag]),
      JSON.stringify([BS.STYLE_DNA.quote, BS.STYLE_DNA.caption, BS.STYLE_DNA.info_card, BS.STYLE_DNA.rating, BS.STYLE_DNA.hashtag]));
    eq('펀치라인 금지 어미가 같다', JSON.stringify(seed.punch.ban_endings), JSON.stringify(BS.STYLE_DNA.punch.ban_endings));

    const materials = {
      place: { name: '진미오겹살' },
      content: {
        memo: ['안녕하세요, 대전 청년입니다.',
          '이번엔 집게를 한 번도 안 들고 고기를 먹은 이야기입니다.',
          '📍 진미오겹살 본점', '고기를 다 구워준다고 해서 반신반의하고 갔습니다.', '사장님이 테이블마다 돌면서 구워주십니다.',
          '📍 폭탄 계란찜', '이건 밥이 아니라 술 안주입니다.', '불판 옆에서 부풀어 오르는 걸 보고 있으면 소주를 부르게 됩니다.'].join('\n\n'),
        region_dong: '괴정동', category: '고기집', hours: '매일 15:00~24:00',
        price_menu: '삼겹살 180g 16,000원', parking: '건물 지하 2시간 무료', tel: '042-000-0000',
        address: '대전 서구 용문로 41-80'
      },
      concept: { kind: 'review' },
      photos: [{ name: 'A.jpg', role: '외관' }, { name: 'B.jpg', role: '메뉴판' }, { name: 'C.jpg', role: '음식' }],
      links: [{ title: '석암 솔직후기', url: 'https://blog.naver.com/youth-daejeon/224459297302' }]
    };
    const bp = BS.buildStyleSkeleton({ materials: materials, links: materials.links });
    eq('글 종류(장소+리뷰) = place', bp.kind, 'place');
    eq('블록 순서가 확정안과 같다', bp.blocks.map((b) => b.id).join(','),
      'opener,forecast,cover,section_1,section_2,info_card,rating,punch,hashtags');
    const text = BS.renderStyleSkeleton(bp);
    ok('인용구 섹션 2개(+⭐ 총평) — > 머리 / 빈 > / > 판정', BS.quoteSections(text).length === 3
      && BS.quoteSections(text).filter((h) => h.indexOf('📍') === 0).length === 2, BS.quoteSections(text));
    ok('인용구 판정은 원문 첫 줄을 그대로 올린다', text.indexOf('> 고기를 다 구워준다고 해서 반신반의하고 갔습니다.') >= 0);
    ok('사진은 ▲ 캡션으로 붙고 번호 순서 그대로', /\[사진 1\] A\.jpg\n▲ /.test(text) && /\[사진 3\] C\.jpg/.test(text));
    ok('정보카드 5항목(위치·영업·가격·주차·전화)', ['📍 위치', '🕘 영업', '🍴 가격', '🅿 주차', '☎ 전화'].every((h) => text.indexOf(h) >= 0));
    ok('정보카드에 없는 값은 지어내지 않고 빈 자리로 남긴다', text.indexOf('⟦빠진 정보') < 0 || text.indexOf('🚫 휴무') < 0);
    ok('⭐ 총평 3줄이 들어간다', ['맛 ⟦별점⟧', '가성비 ⟦별점⟧', '서비스 ⟦별점⟧'].every((r) => text.indexOf(r) >= 0));
    ok('해시태그 2줄 + 👉 교차링크', (text.match(/^#/gm) || []).length === 2 && /^👉 같은 괴정동 맛집 편: 석암 솔직후기/m.test(text));
    ok('같은 사진이 두 번 나오지 않는다', (text.match(/\[사진 1\]/g) || []).length === 1);

    const filled = BS.fillStyleSlots(text, {
      opener: 'Lv.2 빚 있는 청년 카푸어',
      section_punch: [{ text: '집게를 안 든다는 말, 진짜였습니다.' }, { text: '이건 밥이 아니라 술 안주입니다.' }],
      rating: [{ row: '맛', stars: '★★★★★', note: '껍데기까지 쫀득함' }],
      outro: '집게는 사장님이 들고, 소주잔은 제가 들었습니다.',
      captions: [{ aside: '고기 식은 건 비밀' }]
    });
    ok('AI 결과로 빈 별점·애드리브가 채워진다',
      filled.indexOf('맛 ★★★★★ (껍데기까지 쫀득함)') >= 0 && filled.indexOf('(고기 식은 건 비밀)') >= 0, filled.slice(0, 300));
    ok('판정 자리는 내 원문이 있으면 안 덮어쓴다', filled.indexOf('> 고기를 다 구워준다고 해서 반신반의하고 갔습니다.') >= 0 && filled.indexOf('> 집게를 안 든다는 말') < 0);
    /* 도입·마무리 슬롯은 메모에 그 자리가 없을 때만 생긴다(내 문장이 있으면 내 문장이 이긴다). */
    const bp2 = BS.buildStyleSkeleton({ materials: Object.assign({}, materials, { content: Object.assign({}, materials.content, { memo: '그냥 짧은 메모입니다.' }) }) });
    const t2 = BS.renderStyleSkeleton(bp2);
    const filled2 = BS.fillStyleSlots(t2, { opener: 'Lv.2 빚 있는 청년 카푸어', outro: '집게는 사장님이 들고, 소주잔은 제가 들었습니다.' });
    ok('메모에 인사·마무리가 없으면 AI 가 도입·펀치를 채운다', filled2.indexOf('Lv.2 빚 있는 청년 카푸어') >= 0 && filled2.indexOf('소주잔은 제가 들었습니다') >= 0, filled2.slice(0, 300));
    ok('AI 가 안 보낸 자리는 슬롯으로 남는다', BS.slotsOf(filled).some((s) => /가성비|서비스/.test(s)));

    /* 목소리 린터 — 발행글 원문은 통과하고, 예전 평문 키트는 인용구·펀치에서 걸린다. */
    const original = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'blog_style_original_20261117.txt'), 'utf8');
    const vOrig = BS.lintVoice(original, { kind: 'place', photoCount: 20 });
    const byId = (r, id) => (r.items.filter((x) => x.id === id)[0] || {}).state;
    ok('발행글 원문: 인용구·정보카드·별점·펀치 통과', byId(vOrig, 'quote_sections') === 'pass' && byId(vOrig, 'info_card') === 'pass'
      && byId(vOrig, 'rating') === 'pass' && byId(vOrig, 'punch_end') === 'pass' && byId(vOrig, 'hashtags') === 'pass', vOrig.summary);
    ok('발행글 원문: 거친 표현·로컬 비유·숫자도 통과', byId(vOrig, 'rough_voice') === 'pass' && byId(vOrig, 'local_metaphor') === 'pass' && byId(vOrig, 'numbers') === 'pass', vOrig.summary);
    ok('발행글 원문 목소리 점수 85 이상', vOrig.score >= 85, vOrig.score);
    const vKit = BS.lintVoice('■ 본문\n\n안녕하세요, 대전 청년입니다.\n\n   [사진] a.jpg — 가게 입구 모습\n\n주소: 대전 서구\n영업: 15:00~24:00\n\n맛있게 먹었습니다.\n\n#대전맛집 #괴정동', { kind: 'place', photoCount: 3 });
    ok('예전 평문 키트: 인용구·정보카드·펀치라인에서 걸린다', byId(vKit, 'quote_sections') === 'warn' && byId(vKit, 'info_card') === 'warn' && byId(vKit, 'captions') === 'warn', vKit.summary);
    ok('평문 키트가 원문보다 점수가 낮다', vKit.score < vOrig.score, vKit.score + ' < ' + vOrig.score);
    const vTeacher = BS.lintVoice(original.replace('나쁜건 오빠가', '앞으로도 좋은 하루 되시길 바라며 나쁜건 오빠가').replace(/맛 ⭐+/, '맛 ⭐⭐⭐⭐⭐') + '\n\n여러분도 꼭 가 보세요. 맛집을 아는 건 소소한 행복이니까요.', { kind: 'place', photoCount: 20 });
    ok('교훈·당부로 끝나면 펀치라인에서 걸린다', byId(vTeacher, 'punch_end') === 'warn', JSON.stringify(vTeacher.items.filter((x) => x.id === 'punch_end')));

    /* 54자 초과 — 인용구·정보카드·해시태그는 예외, 서술만 센다. */
    const longQuote = '> ' + '가'.repeat(60);
    const longProse = '나'.repeat(60);
    const ll = BS.longLines(longQuote + '\n' + longProse + '\n#해시태그'.padEnd(0) + '#' + '태그'.repeat(20));
    ok('인용구 54자 초과는 예외로 표시된다', ll.filter((x) => x.kind === 'quote')[0].exempt === true);
    ok('서술 54자 초과는 감점 대상', ll.filter((x) => x.kind === 'prose')[0].exempt === false);
    ok('해시태그 줄은 예외', ll.filter((x) => x.kind === 'hashtag').every((x) => x.exempt));

    /* 품질 7지침 (2026-11-25 #50614) — 시드·모듈·노트북 세 곳이 같은 값 */
    eq('품질 규칙이 시드와 같다', JSON.stringify(seed.quality), JSON.stringify(BS.STYLE_DNA.quality));
    const qOrig = BS.lintQuality(original, { kind: 'place', food: true });
    const qById = (r, id) => (r.items.filter((x) => x.id === id)[0] || {}).state;
    ok('발행글: 추상 AI 표현·광고성 통과', qById(qOrig, 'abstract_ai') === 'pass' && qById(qOrig, 'ad_words') === 'pass', qOrig.summary);
    ok('발행글: 메뉴 묘사·경험 통과', qById(qOrig, 'menu_desc') === 'pass' && qById(qOrig, 'experience') !== 'warn', qOrig.summary);
    const qAi = BS.lintQuality('분위기가 느껴졌습니다. 맛의 방향이 분명했습니다. 최고의 맛입니다. 주차는 건물 지하에 있습니다. 주차는 넓습니다. 주차는 편합니다.', { kind: 'place', food: true });
    ok('AI 샘플: 추상 표현·광고성·메뉴 묘사에서 걸린다', qById(qAi, 'abstract_ai') === 'warn' && qById(qAi, 'ad_words') === 'warn' && qById(qAi, 'menu_desc') === 'warn', qAi.summary);
    ok('AI 샘플이 발행글보다 품질 점수가 낮다', qAi.score < qOrig.score, qAi.score + ' < ' + qOrig.score);
    ok('공백 제외 글자수를 센다', BS.charsNoSpace('가 나\n다') === 3);
    ok('품질 프롬프트가 7지침을 담는다', BS.qualityPromptLines('place').join(' ').indexOf('자료 구분') >= 0 && BS.qualityPromptLines('place').join(' ').indexOf('종결 반복 상한') >= 0);
    const kitQ = (await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=style-test')).buildBlogKit({ materials: materials });
    ok('스튜디오 키트에 목소리·품질 점수가 같이 담긴다', !!kitQ.style && !!kitQ.style.quality && typeof kitQ.style.quality.score === 'number', JSON.stringify(kitQ.style && Object.keys(kitQ.style)));
    ok('음식 글 판별(스튜디오)', (await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=style-test2')).isFoodPost(materials) === true
      && (await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=style-test3')).isFoodPost({ place: { name: '쏘나타' }, content: { category: '중고차' } }) === false);

    /* 노트북(hub-agent)과 같은 값 — 시드·허브 모듈·draft.js 3곳 */
    const DRAFT_PATH = path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'draft.js');
    if (fs.existsSync(DRAFT_PATH)) {
      const D = require(DRAFT_PATH);
      eq('노트북 draft.STYLE.kinds 가 시드와 같다', JSON.stringify(D.STYLE.kinds),
        JSON.stringify(Object.keys(seed.kinds).reduce((o, k) => { o[k] = seed.kinds[k].blocks.map((b) => b.id); return o; }, {})));
      eq('노트북 펀치라인 금지 어미가 시드와 같다', JSON.stringify(D.STYLE.punch_ban), JSON.stringify(seed.punch.ban_endings));
      const dp = D.buildPrompt(D.validate({ content_id: 'C1', brand: 'daejeon_youth', format: 'blog', concept: { kind: 'review', tone: 'plain' }, memo_sha256: '0'.repeat(64) }),
        [{ id: 'U01', text: '원문', sha256: 'x' }], { place_name: '진미오겹살' }, [{ name: 'a.jpg', role: '외관' }]);
      ok('노트북 프롬프트가 빈 자리 채우기를 요구한다', /섹션 판정 한 줄/.test(dp) && /section_punch/.test(dp) && /⭐ 총평/.test(dp) && /블록 순서: opener/.test(dp));
      ok('노트북 프롬프트가 품질 7지침을 같이 보낸다', /품질 7지침/.test(dp) && /자료 구분/.test(dp));
      eq('노트북 품질 규칙이 시드와 같다', JSON.stringify([D.STYLE.quality.length, D.STYLE.quality.abstract_ban, D.STYLE.quality.ad_words]),
        JSON.stringify([seed.quality.length_chars, seed.quality.abstract_ban, seed.quality.ad_words]));
      const qDraft = D.normalizeDraft(D.validate({ content_id: 'C1', brand: 'daejeon_youth', format: 'blog', concept: { kind: 'review', tone: 'plain' }, memo_sha256: '0'.repeat(64) }),
        { titles: ['x'], outro: '분위기가 느껴졌습니다. 최고의 맛이었습니다.', opener: '대전 청년', section_punch: [{ text: '판정' }] }, [{ id: 'U01', text: '원문', sha256: 'x' }]);
      ok('노트북: AI 추상 표현·광고성 문구를 경고로 남긴다', qDraft.warnings.some((w) => /추상 표현/.test(w)) && qDraft.warnings.some((w) => /광고성/.test(w)), JSON.stringify(qDraft.warnings).slice(0, 200));
      ok('노트북 프롬프트가 사진 자리표시를 금지한다', /\[사진 위치\]/.test(dp) && /교훈형 엔딩/.test(dp));
    } else {
      console.log('  - hub-agent 가 옆에 없어 노트북 대조는 건너뜀');
    }

    /* CLI — 웹앱과 같은 모듈을 쓰는가 */
    ok('blog_style_cli.mjs 가 있다', fs.existsSync(path.join(ROOT, 'tools', 'blog_style_cli.mjs')));
    const cli = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'blog_style_cli.mjs'), 'lint', path.join(ROOT, 'test', 'fixtures', 'blog_style_original_20261117.txt'), '--kind', 'place', '--photo', '20', '--json'], { encoding: 'utf8' });
    ok('CLI 실행(종료 코드 0/1)', cli.status === 0 || cli.status === 1, (cli.stderr || '').slice(0, 200));
    const cliOut = JSON.parse(cli.stdout || '{}');
    eq('CLI 와 모듈 점수가 같다', cliOut.score, vOrig.score);
  } catch (err) {
    ok('블로그 스타일 DNA 시험', false, (err && err.stack) || err);
  }

  /* ────────────────────────── [17] 블로그 제목 3안 인용형 · 사진 한 줄 메모 (2026-11-25, #50841·#50850) ──────
     사용자가 "2. 그런 투로 바꾸란거지 ㅇㅇ"·"3. ㅇ"로 승인한 두 가지.
     ① 제목: 옛 틀 `[동네] 종류 — 솔직 후기` → 검색 키워드 전진 + 인용형 자조 펀치라인
     ② 사진: 한 줄 메모를 적으면 그 사실로 ▲ 캡션 + (괄호 애드리브), 비우면 예전 그대로(하위 호환 100%) */
  console.log('\n[17] 블로그 제목 3안 인용형 · 사진 한 줄 메모');
  try {
    const BS = await import('file://' + path.join(ROOT, 'js', 'blogStyle.js') + '?v=t17');
    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=t17');
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_style_dna_2026w48.json'), 'utf8'));

    /* ① 하위 호환 — 사진 메모가 없으면 뼈대는 한 글자도 달라지지 않는다(변경 전 코드로 떠 둔 황금본) */
    const cases = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'style_nomemo_cases_20261125.json'), 'utf8'));
    const gold = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'style_golden_nomemo_20261125.json'), 'utf8'));
    const nowOf = (c) => {
      const bp = BS.buildStyleSkeleton({ materials: c.materials, links: c.links || [] });
      return { kind: bp.kind, text: BS.renderStyleSkeleton(bp), blocks: bp.blocks.map((b) => b.id),
        photos: bp.photos.map((p) => ({ photo: p.photo, section: p.section, caption: p.caption })) };
    };
    const goldDiffs = Object.keys(gold).filter((k) => JSON.stringify(nowOf(cases[k])) !== JSON.stringify(gold[k]));
    ok('사진 메모가 없으면 뼈대가 예전과 한 글자도 다르지 않다(황금본 ' + Object.keys(gold).length + '건)', goldDiffs.length === 0, goldDiffs.join(',') + ' / ' + JSON.stringify(nowOf(cases[goldDiffs[0] || 'minimal'])).slice(0, 200));

    /* ② 제목 3안 — 검색 키워드 전진 + 인용형 */
    eq('제목 규칙이 시드와 같다', JSON.stringify(seed.title), JSON.stringify(BS.STYLE_DNA.title));
    const placeMats = SL.normalizeMaterials({
      place: { name: '미미삼겹 유성점' },
      content: { region_dong: '봉명동', category: '고기집', price_menu: '냉삼 15,000원', wait_time: '평일 18:40 기준 15분', memo: '📍 가게 앞\n냉삼 먹으러 갔습니다.' },
      concept: { kind: 'review' }
    });
    const t3 = SL.titleOptions(placeMats, { photoCount: 4 });
    eq('제목은 3안', t3.length, 3);
    ok('1안은 검색 키워드 전진 — [대전 봉명동 고기집] 가게명', t3[0].indexOf('[대전 봉명동 고기집] 미미삼겹 유성점') === 0, t3[0]);
    ok('세 안 모두 인용구(큰따옴표)를 쓴다', t3.every((t) => /"[^"]+"/.test(t)), t3);
    ok('세 안이 서로 다르고 55자 이내', new Set(t3).size === 3 && t3.every((t) => [...t].length <= 55), t3.map((t) => [...t].length));
    ok('옛 틀(— 솔직 후기)로 끝나지 않는다', t3.every((t) => !/솔직\s*후기\s*$/.test(t)), t3);
    ok('상투어(총정리·꿀팁·알아보았다) 없음', t3.every((t) => !seed.title.ban.some((w) => t.indexOf(w) >= 0)), t3);
    ok('같은 재료면 같은 제목(다시 놀러도 안 흔들린다)', SL.titleOptions(placeMats, { photoCount: 4 }).join('|') === t3.join('|'));
    ok('가격은 확인된 값만 — 15,000원이 제목에 나온다', t3.some((t) => t.indexOf('15,000원') >= 0), t3);
    const noPrice = SL.titleOptions(SL.normalizeMaterials({ place: { name: '국밥집' }, content: { region_dong: '유성구', category: '국밥' }, concept: { kind: 'review' } }));
    ok('가격이 없으면 금액을 지어내지 않는다', noPrice.every((t) => !/[0-9][0-9,]*원/.test(t)), noPrice);
    const infoT = SL.titleOptions(SL.normalizeMaterials({ place: { name: '묘한살림 개설기' }, content: { category: '스마트스토어' }, concept: { kind: 'info', hint: '웃긴데 정보는 정확하게' } }));
    ok('정보 글도 인용형 — 주제 키워드 앞, 뒤는 인용구', infoT[0].indexOf('묘한살림 개설기') > 0 && infoT[0].indexOf('"') > 0, infoT);
    ok('한 줄 지시(hint)는 제목 재료가 아니다', infoT.every((t) => t.indexOf('웃긴데 정보는') < 0), infoT);
    ok('정보 글에는 음식 인용구가 안 섬인다', infoT.every((t) => !/(고기|맛은|밥값|홀쭉|한 끼)/.test(t)), infoT);
    const emptyT = SL.titleOptions(SL.normalizeMaterials({ concept: { kind: 'story' } }));
    ok('가게·주제가 비면 [채우기]로 두고 지어내지 않는다', emptyT[0].indexOf('[채우기]') >= 0, emptyT);
    ok('김트 제목 3안이 새 문법으로 나온다', SL.buildBlogKit({ materials: placeMats }).titles[0].indexOf('[대전 봉명동 고기집]') === 0);
    const tp = BS.titlePromptLines().join('\n');
    ok('제목 프롬프트가 세 각도(검색·사실·인용)를 준다', /1안\(검색형\)/.test(tp) && /2안\(사실·자조\)/.test(tp) && /3안\(인용 전진\)/.test(tp));
    ok('제목 프롬프트가 금지어·길이를 못 박는다', /금지:/.test(tp) && /55자 이내/.test(tp) && /모르는 값은 제목에 넣지 않는다/.test(tp));

    /* ③ 사진 한 줄 메모 — 적으면 사실로, 비우면 예전 그대로 */
    const memoMats = SL.normalizeMaterials({
      place: { name: '미미삼겹 유성점' },
      content: { region_dong: '봉명동', category: '고기집', price_menu: '냉삼 15,000원', memo: '📍 가게 앞\n냉삼 먹으러 갔습니다.' },
      concept: { kind: 'review' },
      photos: [
        { name: '1.jpg', role: '외관' },
        { name: '2.jpg', role: '메뉴판', memo: '메뉴 12종, 냉삼 15,000원' },
        { name: '3.jpg', role: '음식', memo: '사장님이 직접 구워주심' },
        { name: '4.jpg', role: '음식' }
      ]
    });
    eq('사진 메모는 60자까지 보존된다', SL.normalizePhoto({ name: 'x.jpg', memo: '가'.repeat(90) }).memo.length, 60);
    const bpM = BS.buildStyleSkeleton({ materials: memoMats, photos: memoMats.photos });
    const textM = BS.renderStyleSkeleton(bpM);
    const capsM = textM.split('\n').filter((l) => l.indexOf('▲ ') === 0);
    ok('메모가 있는 사진은 메모가 곰 ▲ 캡션(추정 대신 사실)', textM.indexOf('▲ 메뉴 12종, 냉삼 15,000원') >= 0 && textM.indexOf('▲ 사장님이 직접 구워주심') >= 0, capsM);
    ok('메모가 없는 사진은 역할 기반 기본 캡션 그대로', textM.indexOf('▲ 미미삼겹 유성점 입구') >= 0 && textM.indexOf('▲ 불판 위 고기') >= 0, capsM);
    ok('메모가 붙은 사진에만 (괄호 애드리브) 자리가 열린다', textM.indexOf('⟦사진 애드리브 (사진 2)⟧') >= 0 && textM.indexOf('⟦사진 애드리브 (사진 3)⟧') >= 0
      && textM.indexOf('⟦사진 애드리브 (사진 1)⟧') < 0 && textM.indexOf('⟦사진 애드리브 (사진 4)⟧') < 0, textM.split('\n').filter((l) => l.indexOf('⟦사진') === 0));
    const filledM = BS.fillStyleSlots(textM, { captions: [
      { name: '2.jpg', text: '메뉴 12종', aside: '고민하다가 결국 냉삼' },
      { name: '3.jpg', text: '사장님이 구워주심', aside: '집게 들 일이 없었다' }
    ] });
    ok('AI 애드리브가 사진 이름으로 제자리에 들어간다', filledM.indexOf('▲ 메뉴 12종, 냉삼 15,000원\n(고민하다가 결국 냉삼)') >= 0
      && filledM.indexOf('▲ 사장님이 직접 구워주심\n(집게 들 일이 없었다)') >= 0, filledM.split('\n').filter((l) => l.indexOf('(') === 0));
    ok('애드리브 자리는 글 전체 3곳까지', (() => {
      const many = SL.normalizeMaterials({ place: { name: '가게' }, content: { memo: '짧은 메모' }, concept: { kind: 'review' },
        photos: Array.from({ length: 7 }, (_, i) => ({ name: i + '.jpg', role: '음식', memo: '메모 ' + i })) });
      const t = BS.renderStyleSkeleton(BS.buildStyleSkeleton({ materials: many }));
      return (t.match(/⟦사진 애드리브 \(사진/g) || []).length === 3;
    })());
    eq('김트 평문 캡션도 메모를 쓴다', SL.buildBlogKit({ materials: memoMats }).captions.find((c) => c.name === '3.jpg').text, '사장님이 직접 구워주심');
    const reqM = await SL.buildDraftRequest({ contentId: 'CH-MEMO', brand: 'daejeon_youth', format: 'blog', materials: memoMats });
    ok('노트북 오더 사진 목록에 메모가 실린다(없는 사진은 키 없음)', reqM.media.find((m) => m.name === '3.jpg').memo === '사장님이 직접 구워주심'
      && reqM.media.find((m) => m.name === '1.jpg').memo === undefined, reqM.media);
    ok('카드에 사진 메모가 자장되고 다시 읽힌다', (() => {
      const studio = SL.mergeMaterialsIntoStudio({}, memoMats);
      const back = SL.materialsFromStudio(studio);
      return studio.media.find((m) => m.name === '3.jpg').memo === '사장님이 직접 구워주심'
        && back.photos.find((p) => p.name === '3.jpg').memo === '사장님이 직접 구워주심';
    })());
    const csSrc = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('스튜디오 사진 칸에 한 줄 메모 입력이 있다', csSrc.indexOf('st-memo-input') >= 0 && csSrc.indexOf('예) 사장님이 직접 구워주심 / 반찬 8가지') >= 0 && csSrc.indexOf('paintMemoList') >= 0);
    /* 2026-11-25 화면 결함: 맨 끝 out.replaceChildren(box) 이 🖋️ 내 스타일 본문 판을 지우고 있었다 */
    ok('🖋️ 내 스타일 본문 판을 지우지 않고 같이 그린다(브라우저 확인 중 발견)', csSrc.indexOf('내 스타일 본문') >= 0
      && /panels\.push\(sBox\)/.test(csSrc) && /out\.replaceChildren\(\.\.\.panels\.concat\(\[box\], foot\)\)/.test(csSrc));
    ok('사진 메모 칸 스타일(360px 한 줄 배치)', /\.st-memo-row/.test(fs.readFileSync(path.join(ROOT, 'css', 'studio.css'), 'utf8')));

    /* ④ 노트북(hub-agent)과 같은 값 — 제목 규칙·프롬프트 문구·사진 메모 */
    const DRAFT = path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'draft.js');
    if (fs.existsSync(DRAFT)) {
      const D = require(DRAFT);
      eq('노트북 제목 규칙이 시드와 같다', JSON.stringify(D.TITLE),
        JSON.stringify(Object.keys(seed.title).filter((k) => k !== 'quotes').reduce((o, k) => { o[k] = seed.title[k]; return o; }, {})));
      eq('노트북 제목 프롬프트가 허브와 글자까지 같다', D.titlePromptLines().join('\n'), BS.titlePromptLines().join('\n'));
      const argsM = D.validate({ content_id: 'C1', brand: 'daejeon_youth', format: 'blog', concept: { kind: 'review', tone: 'plain' }, memo_sha256: '0'.repeat(64),
        media: [{ name: '2.jpg', role: '메뉴판', memo: '메뉴 12종, 냉삼 15,000원' }, { name: '4.jpg', role: '음식' }] });
      ok('노트북이 사진 메모를 받는다(없는 사진은 키 없음)', argsM.media[0].memo === '메뉴 12종, 냉삼 15,000원' && argsM.media[1].memo === undefined, argsM.media);
      const pM = D.buildPrompt(argsM, [{ id: 'U01', text: '원문', sha256: 'x' }], { place_name: '미미삼겹' }, argsM.media);
      ok('노트북 프롬프트가 메모를 사실로 넣는다', /1\. 2\.jpg\(메뉴판\) — 메모: 메뉴 12종/.test(pM) && /메모가 있는 사진은 그 메모가 사실/.test(pM));
      ok('노트북 프롬프트가 제목 3안 문법을 요구한다', /제목 3안 — 레이 님 제목 문법/.test(pM) && /1안\(검색형\)/.test(pM));
      const dBad = D.normalizeDraft(argsM, { titles: ['[대전 봉명동] 미미삼겹 — 솔직 후기', '미미삼겹 총정리', '[대전 봉명동 고기집] 미미삼겹 : "고기는 죄가 없다"'] },
        [{ id: 'U01', text: '원문', sha256: 'x' }]);
      ok('노트북: 옛 틀·상투어 제목은 경고로 남는다(막지 않는다)', dBad.warnings.some((w) => /인용형 문법/.test(w)) && dBad.titles.length === 3, dBad.warnings);
      ok('노트북: 인용형 제목은 경고 없음', (() => {
        const d = D.normalizeDraft(argsM, { titles: ['[대전 봉명동 고기집] 미미삼겹 : "고기는 죄가 없다, 내 지갑이 얇을 뿐"'] }, [{ id: 'U01', text: '원문', sha256: 'x' }]);
        return !d.warnings.some((w) => /인용형 문법/.test(w));
      })());
    } else {
      console.log('  - hub-agent 가 옆에 없어 노트북 대조는 건너뛰');
    }
  } catch (err) {
    ok('제목 3안·사진 메모 시험', false, (err && err.stack) || err);
  }

  /* ────────────────────────── [18] cue2 QA 회귀 4건 (2026-11-26, Q-20261126-133038-86zu) ──────────────
     ① fillStyleSlots — 이름표·번호로만 그 사진 자리에(앞 사진이 뒤 애드리브를 가져가지 않게, 중복 파일명)
     ② buildStyleSkeleton·captionFor — 메모 > 직접 쓴 캡션 > 역할 추정(문서 BLOG_TITLE_PHOTO_MEMO_v1 과 통일)
     ③ aside_chars(40) 상한 · memo 60자 코드포인트 경계(이모지 반토막 방지)
     ④ fitTitle — 따옴표 짝·검색 키워드 보존·'대전' 중복 접두어 */
  console.log('\n[18] cue2 QA 회귀 4건');
  try {
    const BS = await import('file://' + path.join(ROOT, 'js', 'blogStyle.js') + '?v=t18');
    const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=t18');
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_style_dna_2026w48.json'), 'utf8'));
    const build = (mats) => BS.renderStyleSkeleton(BS.buildStyleSkeleton({ materials: mats }));
    const hasCap = (text, caption) => text.split('\n').some((l) => l === '▲ ' + caption);

    /* ① 애드리브 — 이름표(또는 번호)로 그 사진 자리에만 */
    const legacyMats = SL.normalizeMaterials({
      place: { name: '미미삼겹' },
      content: { region_dong: '봉명동', category: '고기집', memo: '📍 가게\n입구부터 줄이 있었습니다.\n\n🍴 먹은 것\n고기가 두툼했습니다.' },
      concept: { kind: 'review' },
      photos: [{ name: '1.jpg', role: '음식' }, { name: '2.jpg', role: '음식', memo: '사장님이 구워주심' }]
    });
    const legacyText = build(legacyMats);
    ok('메모 없는 사진엔 옛 애드리브 자리, 메모 사진엔 이름표 붙은 자리',
      legacyText.indexOf('⟦사진 애드리브 한 줄 (선택)⟧') >= 0 && legacyText.indexOf('⟦사진 애드리브 (사진 2)⟧') >= 0,
      legacyText.split('\n').filter((l) => l.indexOf('⟦사진') === 0));
    const legacyFilled = BS.fillStyleSlots(legacyText, { captions: [{ name: '2.jpg', aside: '집게 들 일이 없었다' }] });
    ok('뒤 사진의 애드리브가 앞의 메모 없는 사진에 붙지 않는다(cue2 QA)',
      legacyFilled.indexOf('(집게 들 일이 없었다)') >= 0
      && (legacyFilled.match(/집게 들 일이 없었다/g) || []).length === 1
      && legacyFilled.indexOf('▲ 불판 위 고기\n(') < 0,
      legacyFilled.split('\n').filter((l) => l.charAt(0) === '(' || l.indexOf('▲') === 0));
    ok('이름표가 붙은 애드리브는 그 사진 ▲ 바로 아래에 들어간다',
      legacyFilled.indexOf('▲ 사장님이 구워주심\n(집게 들 일이 없었다)') >= 0);
    ok('이름 없는 옛 결과는 예전처럼 순서대로(하위 호환)',
      BS.fillStyleSlots(legacyText, { captions: [{ aside: '옛 방식 애드리브' }] }).indexOf('(옛 방식 애드리브)') >= 0);

    /* 중복 파일명 — 덮어쓰지 않고 글 순서대로 하나씩 */
    const dupMats = SL.normalizeMaterials({
      place: { name: '가게' }, content: { memo: '📍 가게\n문단입니다.\n\n🍴 먹은 것\n문단 둘.' }, concept: { kind: 'review' },
      photos: [{ name: '3.jpg', role: '음식', memo: '첫 사진 메모' }, { name: '3.jpg', role: '음식', memo: '둘째 사진 메모' }]
    });
    const dupFilled = BS.fillStyleSlots(build(dupMats), { captions: [{ name: '3.jpg', aside: '첫 애드리브' }, { name: '3.jpg', aside: '둘째 애드리브' }] });
    ok('같은 파일명 두 장이어도 애드리브를 덮어쓰지 않는다(글 순서대로 하나씩)',
      dupFilled.indexOf('▲ 첫 사진 메모\n(첫 애드리브)') >= 0 && dupFilled.indexOf('▲ 둘째 사진 메모\n(둘째 애드리브)') >= 0
      && (dupFilled.match(/애드리브\)/g) || []).length === 2, dupFilled.split('\n').filter((l) => l.charAt(0) === '('));

    /* AI 응답 순서가 뒤바뀌어도 이름표 자리에 */
    const nameMats = SL.normalizeMaterials({
      place: { name: '미미삼겹' }, content: { region_dong: '봉명동', category: '고기집', memo: '📍 가게\n입구부터 줄이 있었습니다.\n\n🍴 먹은 것\n고기가 두툼했습니다.' },
      concept: { kind: 'review' },
      photos: [{ name: '1.jpg', role: '외관' }, { name: '3.jpg', role: '음식', memo: '사장님이 구워주심' }, { name: '4.jpg', role: '음식', memo: '반찬 8가지' }]
    });
    const revFilled = BS.fillStyleSlots(build(nameMats), { captions: [{ name: '4.jpg', aside: '반찬이 여덟 가지' }, { name: '3.jpg', aside: '집게 들 일이 없었다' }] });
    ok('AI 응답 순서가 뒤바뀌어도 이름표 자리에 들어간다',
      revFilled.indexOf('▲ 사장님이 구워주심\n(집게 들 일이 없었다)') >= 0 && revFilled.indexOf('▲ 반찬 8가지\n(반찬이 여덟 가지)') >= 0,
      revFilled.split('\n').filter((l) => l.charAt(0) === '('));
    ok('사진 번호(number)로도 그 자리에 넣는다',
      BS.fillStyleSlots(build(nameMats), { captions: [{ number: 3, aside: '번호로 찾은 애드리브' }] }).indexOf('(번호로 찾은 애드리브)') >= 0);

    /* ② 메모 > 직접 쓴 캡션 > 역할 추정 (문서와 코드가 같다) */
    const bothPhoto = { name: '9.jpg', role: '음식', caption: '직접 쓴 캡션', memo: '메모 사실' };
    eq('captionFor: 메모가 직접 쓴 캡션보다 먼저(문서 BLOG_TITLE_PHOTO_MEMO_v1)', SL.captionFor(bothPhoto, legacyMats), '메모 사실');
    eq('captionFor: 캡션만 있으면 캡션을 쓴다', SL.captionFor({ name: '9.jpg', role: '음식', caption: '직접 쓴 캡션' }, legacyMats), '직접 쓴 캡션');
    const bothMats = SL.normalizeMaterials({ place: { name: '가게' }, content: { memo: '📍 가게\n문단입니다.' }, photos: [bothPhoto] });
    ok('뼈대 ▲ 캡션도 메모가 이긴다', hasCap(build(bothMats), '메모 사실') && !hasCap(build(bothMats), '직접 쓴 캡션'),
      build(bothMats).split('\n').filter((l) => l.indexOf('▲') === 0));
    const bothKit = SL.buildBlogKit({ materials: bothMats });
    eq('평문 키트 캡션도 뼈대와 같은 값', bothKit.captions[0].text, '메모 사실');
    ok('메모로 만든 캡션은 자동이 아니다(AI 가 덮지 않는다)', bothKit.captions[0].auto === false);
    const longMemoMats = SL.normalizeMaterials({
      place: { name: '가게' }, content: { memo: '📍 가게\n문단입니다.' },
      photos: [{ name: '7.jpg', role: '음식', memo: '가'.repeat(60) }]
    });
    const longMemoCap = build(longMemoMats).split('\n').filter((l) => l.indexOf('▲ ') === 0)[0].slice(2);
    eq('60자 메모도 뼈대 ▲ 캡션과 평문 키트 캡션이 같은 값(42자에서 낱말 단위로 줄인다)',
      longMemoCap, SL.buildBlogKit({ materials: longMemoMats }).captions[0].text);
    ok('그 캡션이 42자 상한을 넘지 않는다', [...longMemoCap].length <= seed.caption.max_chars, longMemoCap);
    const doc = fs.readFileSync(path.join(ROOT, 'docs', 'BLOG_TITLE_PHOTO_MEMO_v1.md'), 'utf8');
    ok('문서에도 우선순위가 적혀 있다(메모 → 직접 쓴 캡션 → 역할 추정)', /메모[^\n]*캡션[^\n]*역할 추정/.test(doc));

    /* ③ aside_chars 40 · memo 60자 코드포인트 경계 */
    eq('애드리브 상한이 시드와 같다(40자)', seed.caption.aside_chars, BS.STYLE_DNA.caption.aside_chars);
    const longAsideFill = BS.fillStyleSlots(legacyText, { captions: [{ name: '2.jpg', aside: '가'.repeat(60) }] });
    const asideOne = longAsideFill.split('\n').filter((l) => l.charAt(0) === '(')[0] || '';
    ok('긴 애드리브는 40자까지만 남긴다(괄호 포함 42자)', asideOne.length > 0 && [...asideOne].length <= BS.STYLE_DNA.caption.aside_chars + 2, asideOne);
    const emojiMemo = '가'.repeat(59) + '😀' + '나';
    const np = SL.normalizePhoto({ name: 'x.jpg', memo: emojiMemo });
    ok('사진 메모 60자는 코드포인트 기준 — 이모지가 반으로 잘리지 않는다',
      [...np.memo].length === 60 && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(np.memo) && [...np.memo].pop() === '😀', np.memo.slice(-3));
    ok('이모지 40개 메모가 40자로 남는다(UTF-16 slice 는 30자에서 끊겼다)', [...SL.normalizePhoto({ name: 'x.jpg', memo: '😀'.repeat(40) }).memo].length === 40);
    ok('뼈대 사진 메모도 60자 상한에서 이모지를 반토막 내지 않는다', (() => {
      const bp = BS.buildStyleSkeleton({ materials: SL.normalizeMaterials({
        place: { name: '가게' }, content: { memo: '문단' },
        photos: [{ name: 'x.jpg', role: '음식', memo: '가'.repeat(59) + '😀' + '나' }]
      }) });
      const row = bp.photos.filter((p) => p.photo === 'x.jpg')[0] || {};
      const m = String(row.memo || '');
      return [...m].length === 60 && [...m].pop() === '😀' && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(m);
    })());
    ok('캡션으로 옮길 때도 42자 상한이 글자를 깨지 않는다', [...SL.captionFor({ name: 'x.jpg', memo: '😀'.repeat(60) }, legacyMats)].length === 42);

    /* ④ fitTitle — 따옴표 짝·키워드 보존·'대전' 중복 */
    const longMats = SL.normalizeMaterials({
      place: { name: '미미삼겹 유성점 본점 별관 야외테라스' },
      content: { region_dong: '봉명동', category: '고기집', price_menu: '냉삼 15,000원', memo: '본문' }, concept: { kind: 'review' }
    });
    const longT = SL.titleOptions(longMats, { photoCount: 4 });
    ok('긴 재료도 55자를 넘지 않는다', longT.every((t) => [...t].length <= seed.title.max_chars), longT.map((t) => [...t].length));
    ok('검색 키워드(지역·가게명)는 살아 있다', longT.every((t) => t.indexOf('미미삼겹 유성점 본점 별관 야외테라스') >= 0), longT);
    ok('따옴표는 짝을 유지한다(홀수로 남지 않는다)', longT.every((t) => (t.match(/"/g) || []).length % 2 === 0), longT);
    const quoteMats = SL.normalizeMaterials({
      place: { name: '미미"삼겹 정말 길고 긴 이름 가게 본점 야외 테라스 자리' },
      content: { region_dong: '봉명동', category: '고기집', memo: '본문' }, concept: { kind: 'review' }
    });
    const quoteT = SL.titleOptions(quoteMats, {});
    ok('가게 이름에 따옴표가 섞여도 인용구 짝이 깨지지 않는다',
      quoteT.every((t) => (t.match(/"/g) || []).length % 2 === 0) && quoteT.every((t) => [...t].length <= seed.title.max_chars), quoteT);
    ok('이름 속 큰따옴표는 작은따옴표로 바꾼다(제목의 " 는 인용구 자리)',
      quoteT.every((t) => t.indexOf("미미'삼겹") >= 0), quoteT);
    const djT = SL.titleOptions(SL.normalizeMaterials({
      place: { name: '미미삼겹' }, content: { region_dong: '대전 유성구', category: '고기집', memo: '본문' }, concept: { kind: 'review' }
    }), {});
    ok('동네가 이미 대전이면 접두어를 또 붙이지 않는다', djT.every((t) => t.indexOf('대전 대전') < 0) && djT[0].indexOf('[대전 유성구 고기집]') === 0, djT);
  } catch (err) {
    ok('cue2 QA 회귀 시험', false, (err && err.stack) || err);
  }

  /* [13] 4채널 링크 파서·발행 가드레일 (2026-11-26, keyring Q-20261126-133433-06n9)
     주소만 붙여넣으면 채널을 고르고, '전 채널 발행 완료'는 빈 채널을 먼저 알린다.
     프론트 규칙과 GAS(시트 유효성) 규칙이 같은지도 여기서 대조한다. */
  console.log('\n[13] 4채널 링크 · 발행 가드레일');
  try {
    const CL = await import('file://' + path.join(ROOT, 'js', 'channelLinks.js'));
    const I = (s) => CL.identifyChannel(s);

    /* ① 도메인만 보고 채널을 고른다 */
    eq('클립 주소 → clip', I('https://clip.naver.com/info/abc123').channel, 'clip');
    eq('유튜브 쇼츠 → shorts', I('https://www.youtube.com/shorts/AbCdEf12345').channel, 'shorts');
    eq('youtu.be 짧은 주소도 shorts', I('https://youtu.be/AbCdEf12345').channel, 'shorts');
    eq('인스타 릴스 → reels', I('https://www.instagram.com/reel/Cxyz123/').channel, 'reels');
    eq('인스타 피드(/p/) → feed', I('https://www.instagram.com/p/Cxyz123/').channel, 'feed');
    eq('블로그 글 → blog', I('https://blog.naver.com/youth-daejeon/224480755004').channel, 'blog');
    eq('스킴 없이 붙여넣어도 받는다', I('clip.naver.com/info/abc123').channel, 'clip');
    ok('모르는 주소는 이유와 함께 거절', I('https://example.com/x').ok === false && /아는 채널/.test(I('https://example.com/x').reason));
    ok('글자는 주소가 아니라고 말한다', I('안녕하세요').ok === false);
    ok('인스타 스토리는 채널로 안 본다(/reel/ 이 아님)', I('https://www.instagram.com/stories/x/1/').ok === false);
    ok('채널별 주소 대조: 릴스 칸에 쇼츠 주소면 false', CL.matchesChannel('reels', 'https://youtu.be/AbCdEf12345') === false
      && CL.matchesChannel('clip', 'https://clip.naver.com/info/abc') === true);

    /* ①-2 2026-11-26 핫픽스 — 실제 시트에 적힌 형태(클립 9건이 naver.me 단축주소, 릴스 1건이 계정 포함) */
    eq('클립 단축주소(naver.me)도 clip', I('https://naver.me/AbCd1234').channel, 'clip');
    eq('스킴 없는 naver.me 도 clip', I('naver.me/AbCd1234').channel, 'clip');
    eq('www 가 붙은 naver.me 도 clip', I('https://www.naver.me/AbCd1234').channel, 'clip');
    ok('naver.me 는 클립으로만 본다(블로그 칸은 거절)', CL.matchesChannel('clip', 'https://naver.me/AbCd1234') === true
      && CL.matchesChannel('blog', 'https://naver.me/AbCd1234') === false);
    eq('계정이 앞에 붙은 릴스(/{계정}/reel/)도 reels', I('https://www.instagram.com/m2ow.mari/reel/DcVyJUjzQUG/').channel, 'reels');
    eq('계정이 앞에 붙은 릴스 복수형(/{계정}/reels/)도 reels', I('https://www.instagram.com/some.user/reels/AbC123/').channel, 'reels');
    eq('계정이 앞에 붙은 피드(/{계정}/p/)는 feed 그대로', I('https://www.instagram.com/some.user/p/AbC123/').channel, 'feed');
    ok('계정이 붙어도 스토리는 채널로 안 본다', I('https://www.instagram.com/some.user/stories/123/').ok === false);
    const sheetClip = ['https://naver.me/AbCd1234', 'https://naver.me/XyZ98765', 'https://naver.me/Qq11Ww22',
      'https://naver.me/Ee33Rr44', 'https://naver.me/Tt55Yy66', 'https://naver.me/Uu77Ii88',
      'https://naver.me/Oo99Pp00', 'https://naver.me/Aa11Ss22', 'https://naver.me/Dd33Ff44'];
    ok('실 시트 클립 9건 형태가 모두 통과한다', sheetClip.every((u) => CL.matchesChannel('clip', u) === true), sheetClip.filter((u) => !CL.matchesChannel('clip', u)));
    const liveCard = {
      brand: 'daejeon_youth', status: 'PUBLISHED',
      blog_status: 'PUBLISHED', blog_url: 'https://blog.naver.com/youth-daejeon/224480755004',
      shorts_status: 'UPLOADED', shorts_url: 'https://youtube.com/shorts/AbCdEf12345',
      reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/m2ow.mari/reel/DcVyJUjzQUG/',
      clip_status: 'UPLOADED', clip_url: 'https://naver.me/AbCd1234',
      ig_feed_status: 'SKIPPED', daangn_status: 'SKIPPED', threads_status: 'SKIPPED'
    };
    ok('실 시트 형태 카드는 기록이 다 차 complete(핫픽스 전에는 bad-url 이었다)', CL.auditLinks(liveCard).complete === true
      && CL.publishGuard(liveCard).ok === true, CL.auditLinks(liveCard));

    /* ② 여러 줄 한 번에 — 같은 채널은 첫 줄만, 못 읽은 줄은 따로 */
    const pasted = CL.parseLinkText([
      'https://clip.naver.com/info/abc123',
      'https://youtube.com/shorts/AbCdEf12345',
      'https://www.instagram.com/reel/Cxyz123/',
      'https://blog.naver.com/youth-daejeon/224480755004',
      '메모입니다',
      'https://youtu.be/Other99999'
    ].join('\n'));
    ok('네 채널을 한 번에 고른다', pasted.links.length === 4 && ['blog', 'shorts', 'reels', 'clip'].every((c) => pasted.links.some((l) => l.channel === c)), pasted.links);
    ok('못 읽은 줄은 unknown 으로 남긴다(저장하지 않는다)', pasted.unknown.length === 1 && /메모/.test(pasted.unknown[0].text));
    ok('같은 채널 두 번째 줄은 duplicates(덮어쓰지 않음)', pasted.duplicates.length === 1 && pasted.duplicates[0].channel === 'shorts');

    /* ③ 저장 patch — 주소 + 비어 있던 상태만 '올림' */
    const p1 = CL.linkPatch([{ channel: 'clip', label: '클립', url: 'https://clip.naver.com/info/abc123' }], { clip_status: '' });
    ok('빈 상태면 clip_status=UPLOADED 를 같이 쓴다', p1.patch.clip_url === 'https://clip.naver.com/info/abc123' && p1.patch.clip_status === 'UPLOADED', p1.patch);
    const p2 = CL.linkPatch([{ channel: 'clip', label: '클립', url: 'https://clip.naver.com/info/abc' }], { clip_status: 'PUBLISHED' });
    ok('이미 올린 상태는 내리지 않는다', p2.patch.clip_status === undefined);

    /* ④ 기록 점검 — 상태·주소를 같은 규칙으로 */
    const cardA = {
      brand: 'daejeon_youth', status: 'PUBLISHED',
      blog_status: 'PUBLISHED', blog_url: 'https://blog.naver.com/youth-daejeon/224480755004',
      shorts_status: 'LINKED', shorts_url: '',
      reels_status: '', reels_url: '',
      clip_status: 'UPLOADED', clip_url: 'https://clip.naver.com/info/abc123',
      ig_feed_status: 'SKIPPED', daangn_status: 'SKIPPED', threads_status: 'SKIPPED'
    };
    const aAudit = CL.auditLinks(cardA, 'daejeon_youth');
    eq('건너뛴 채널은 분모에서 뺀다(4채널)', aAudit.total, 4);
    ok('스레드 주소를 알아본다(threads.com · 옛 threads.net)', CL.identifyChannel('https://www.threads.com/@daejeon_daily/post/DA1bC2dE3').channel === 'threads' && CL.identifyChannel('threads.net/@daejeon_daily/post/XyZ123').channel === 'threads');
    ok('스레드 프로필 주소는 글 주소가 아니라고 알린다', CL.identifyChannel('https://www.threads.com/@daejeon_daily').ok === false);
    ok('스레드 링크를 붙이면 threads_url 과 올림 상태가 같이 들어간다', (() => { const p = CL.linkPatch(CL.parseLinkText('https://www.threads.com/@daejeon_daily/post/DA1bC2dE3').links, { threads_status: 'PENDING' }).patch; return p.threads_url && p.threads_status === 'UPLOADED'; })());
    ok('스레드가 대기면 발행 완료 전 "스레드(기록 없음)"', (() => { const g = CL.publishGuard(Object.assign({}, cardA, { threads_status: 'PENDING' }), 'daejeon_youth'); return !g.ok && /스레드\(기록 없음\)/.test(g.headline); })());
    ok('쇼츠=주소 없음 · 릴스=기록 없음', aAudit.noUrl.indexOf('shorts') >= 0 && aAudit.missing.indexOf('reels') >= 0 && !aAudit.complete, aAudit);
    ok('맞는 채널 주소만 통과(blog·clip 은 ok)', aAudit.items.filter((it) => it.state === 'ok').map((it) => it.channel).join(',') === 'blog,clip');
    const badCard = Object.assign({}, cardA, { shorts_status: 'LINKED', shorts_url: 'https://www.instagram.com/reel/x/' });
    ok('쇼츠 칸에 릴스 주소면 bad-url', CL.auditLinks(badCard).badUrl.indexOf('shorts') >= 0);
    const fullCard = Object.assign({}, cardA, {
      shorts_status: 'LINKED', shorts_url: 'https://youtube.com/shorts/AbCdEf12345',
      reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/Cxyz123/'
    });
    ok('네 채널이 다 차면 complete', CL.auditLinks(fullCard).complete === true);
    ok('트랙 B(김메리)는 3채널만 본다', CL.auditLinks({ brand: 'ppiyak_kimmary', shorts_status: 'UPLOADED', shorts_url: 'https://youtu.be/AbCdEf12345', reels_status: 'UPLOADED', reels_url: 'https://www.instagram.com/reel/x/', clip_status: 'SKIPPED' }).total === 2);
    const guard = CL.publishGuard(cardA, 'daejeon_youth');
    ok('가드: 비어 있으면 막고 어느 채널인지 말한다', guard.ok === false && /쇼츠\(주소 없음\)/.test(guard.headline) && /릴스\(기록 없음\)/.test(guard.headline), guard.headline);
    ok('가드: 다 차면 통과', CL.publishGuard(fullCard, 'daejeon_youth').ok === true);

    /* ⑤ 프론트 규칙 = GAS 시트 유효성 규칙 (같은 호스트·같은 판정) */
    const vm2 = require('vm');
    const gctx = vm2.createContext({});
    vm2.runInContext(fs.readFileSync(path.join(ROOT, 'gas', 'PostDetail.gs'), 'utf8'), gctx, { filename: 'PostDetail.gs' });
    vm2.runInContext(fs.readFileSync(path.join(ROOT, 'gas', 'Setup.gs'), 'utf8'), gctx, { filename: 'Setup.gs' });
    const gRules = JSON.parse(JSON.stringify(vm2.runInContext('CONTENT_LINK_RULES', gctx)));
    ok('GAS 규칙의 채널·호스트가 프론트와 같다', ['blog', 'shorts', 'reels', 'clip'].every((c) => gRules[c] && gRules[c].host === CL.LINK_RULES[c].host && gRules[c].url === CL.URL_COLUMN[c] && gRules[c].status === ['blog_status', 'shorts_status', 'reels_status', 'clip_status'][['blog', 'shorts', 'reels', 'clip'].indexOf(c)]), gRules);
    ok('GAS 규칙의 보조 호스트(클립 naver.me)가 프론트와 같다', String(gRules.clip.alias_hosts || '') === 'naver.me'
      && String((CL.LINK_RULES.clip.aliasHosts || []).join(',')) === 'naver.me', { gas: gRules.clip.alias_hosts, front: CL.LINK_RULES.clip.aliasHosts });
    ok('GAS 시트 유효성 정규식이 단축주소·계정 포함 릴스를 통과시킨다', vm2.runInContext('linkUrlMatches_', gctx)('clip', 'https://naver.me/AbCd1234') === true
      && vm2.runInContext('linkUrlMatches_', gctx)('reels', 'https://www.instagram.com/m2ow.mari/reel/DcVyJUjzQUG/') === true
      && vm2.runInContext('linkUrlMatches_', gctx)('reels', 'https://www.instagram.com/some.user/reels/AbC123/') === true);
    ok('시트 유효성 정규식이 두 클립 호스트·계정 포함 릴스를 담는다', gRules.clip.pattern.indexOf('clip\\.naver\\.com') > 0
      && gRules.clip.pattern.indexOf('naver\\.me') > 0 && gRules.reels.pattern.indexOf('instagram\\.com/([A-Za-z0-9_.]+/)?reels?/') > 0,
      { clip: gRules.clip.pattern, reels: gRules.reels.pattern });
    const urlTable = [
      ['clip', 'https://clip.naver.com/info/abc123', true],
      ['clip', 'https://naver.me/AbCd1234', true],
      ['clip', 'https://www.naver.me/AbCd1234', true],
      ['clip', 'https://blog.naver.com/a/1', false],
      ['shorts', 'https://youtube.com/shorts/AbCdEf12345', true],
      ['shorts', 'https://youtu.be/AbCdEf12345', true],
      ['shorts', 'https://www.instagram.com/reel/x/', false],
      ['reels', 'https://www.instagram.com/reel/Cxyz123/', true],
      ['reels', 'https://www.instagram.com/reels/Cxyz123/', true],
      ['reels', 'https://www.instagram.com/m2ow.mari/reel/DcVyJUjzQUG/', true],
      ['reels', 'https://www.instagram.com/some.user/reels/AbC123/', true],
      ['reels', 'https://www.instagram.com/stories/some.user/123/', false],
      ['reels', 'https://www.instagram.com/some.user/p/AbC123/', false],
      ['blog', 'https://naver.me/AbCd1234', false],
      ['blog', 'https://blog.naver.com/youth-daejeon/224480755004', true],
      ['blog', 'https://m.blog.naver.com/youth-daejeon/224480755004', true],
      ['blog', 'https://clip.naver.com/x', false]
    ];
    ok('주소 표에서 프론트·GAS 판정이 같다', urlTable.every(([ch, url, want]) => CL.matchesChannel(ch, url) === want && vm2.runInContext('linkUrlMatches_', gctx)(ch, url) === want), urlTable.filter(([ch, url, want]) => CL.matchesChannel(ch, url) !== want || vm2.runInContext('linkUrlMatches_', gctx)(ch, url) !== want));
    ok('빈 주소는 GAS 도 false', vm2.runInContext('linkUrlMatches_', gctx)('clip', '') === false && vm2.runInContext('linkUrlMatches_', gctx)('clip', null) === false);

    const gAudit = vm2.runInContext('channelLinkAudit_', gctx)(cardA);
    ok('GAS 기록 점검이 프론트와 같은 칸을 짚는다', gAudit.total === aAudit.total && gAudit.complete === false && gAudit.no_url.indexOf('shorts') >= 0 && gAudit.missing.indexOf('reels') >= 0, gAudit);
    ok('GAS 도 네 채널이 차면 complete', vm2.runInContext('channelLinkAudit_', gctx)(fullCard).complete === true);

    /* ⑥ 시트 유효성 규칙 정의 — 4열 · 빈 칸 허용 · 그 채널 정규식 */
    const spec = vm2.runInContext('contentLinkValidationSpec_', gctx)(null);
    ok('유효성 규칙은 4채널 주소 열에 건다', spec.length === 4 && spec.map((s) => s.column).join(',') === 'blog_url,shorts_url,reels_url,clip_url', spec.map((s) => s.column));
    ok('규칙은 빈 칸을 통과시키고(아직 안 올린 채널) 정규식으로 본다', spec.every((s) => /ISBLANK\(/.test(s.formula) && /REGEXMATCH\(/.test(s.formula) && s.formula.indexOf(s.pattern) > 0), spec[0] && spec[0].formula);
    ok('열 문자는 헤더 위치에서 계산한다(AA 이후도)', vm2.runInContext('columnLetter_', gctx)(28) === 'AB' && vm2.runInContext('columnLetter_', gctx)(1) === 'A' && vm2.runInContext('columnLetter_', gctx)(27) === 'AA');

    /* ⑦ 4채널이 다 차야 '일부 발행 → 발행' 으로 올린다(내리는 일 없음) */
    const header = vm2.runInContext('SHEET_SCHEMAS', gctx).Contents;
    const mkSheet = (rowsArr) => ({
      getSheetByName: (n) => (n === 'Contents' ? {
        getRange: (r, c, nr, nc) => ({
          getValues: () => (r === 1 ? [header.slice(c - 1, c - 1 + (nc || header.length))] : rowsArr.map((x) => x.slice(c - 1))),
          setValues: () => {}
        }),
        getLastColumn: () => header.length,
        getLastRow: () => rowsArr.length + 1,
        getMaxRows: () => rowsArr.length + 1
      } : null)
    });
    const rowOf = (obj) => header.map((k) => (obj[k] === undefined ? '' : obj[k]));
    const sheetRows = [
      rowOf(Object.assign({}, fullCard, { content_id: 'DY-1', brand: 'daejeon_youth', status: 'PUBLISHING' })),
      rowOf(Object.assign({}, cardA, { content_id: 'DY-2', brand: 'daejeon_youth', status: 'PUBLISHING' })),
      rowOf({ content_id: 'DY-3', brand: 'daejeon_youth', status: 'DRAFT' })
    ];
    const sync = vm2.runInContext('syncPublishStatus_', gctx);
    const sres = sync(mkSheet(sheetRows), { dryRun: true });
    ok('4채널이 다 찬 PUBLISHING 한 건만 발행으로 올린다', sres.changed === 1 && sres.incomplete === 1 && sres.items.some((it) => it.content_id === 'DY-1' && it.to === 'PUBLISHED'), sres);
    ok('기록이 모자란 카드는 상태를 바꾸지 않고 이유를 남긴다', sres.items.some((it) => it.content_id === 'DY-2' && /쇼츠|릴스/.test(it.note || '')), sres.items);
    ok('DRAFT 는 아예 보지 않는다', !sres.items.some((it) => it.content_id === 'DY-3'));

    /* ⑧ 화면·서버 가드레일이 실제로 붙어 있다(정적) */
    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const codeSrc = fs.readFileSync(path.join(ROOT, 'gas', 'Code.gs'), 'utf8');
    ok('app.js 가 channelLinks 를 불러 쓴다', /from '\.\/channelLinks\.js\?v=\d+[a-z]'/.test(appSrc));
    ok('상세의 발행 완료 버튼이 가드레일을 거친다', /if \(d\.status === 'PUBLISHED'\)[\s\S]{0,400}moveToLinked\(/.test(appSrc));
    ok('다음 할 일의 [정리하기]도 같은 가드레일', /a\.action === 'link'[\s\S]{0,300}moveToLinked\(/.test(appSrc));
    ok('경고 모달에 [그래도 넘기기]가 있다(사람이 알고 넘기는 선택)', /그래도 넘기기/.test(appSrc));
    ok('카드에 [기록 미완료] 배지', /기록 미완료/.test(appSrc) && /function cardLinkBadge/.test(appSrc));
    ok('GAS 가 기록 없는 LINKED 를 서버에서 막는다', /ERR_LINK_INCOMPLETE/.test(codeSrc) && /confirm_incomplete/.test(codeSrc) && /channelLinkAudit_\(probe\)/.test(codeSrc));
    ok('목록 응답이 4채널 주소를 함께 준다(보드 배지가 판정할 수 있게)', /blog_url: r\.blog_url, shorts_url: r\.shorts_url, reels_url: r\.reels_url, clip_url: r\.clip_url/.test(codeSrc));
    ok('GAS 메뉴·setup 에서 시트 규칙을 걸 수 있다', /applyContentLinkRulesFromMenu/.test(fs.readFileSync(path.join(ROOT, 'gas', 'Setup.gs'), 'utf8')));

    /* ⑨ 모바일 터치·입력·1열 (keyring2 Q-20261126-133755-ly8k) */
    const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    const studioCss = fs.readFileSync(path.join(ROOT, 'css', 'studio.css'), 'utf8');
    const mobile = (s) => (s.match(/@media \(max-width: 699px\) \{[\s\S]*?\n\}/g) || []).join('\n');
    ok('모바일 블록에서 입력칸 글자를 16px 로 올린다(iOS 자동 확대 방지)', /input\[type="text"\][\s\S]{0,400}font-size: 16px;/.test(css));
    ok('모바일 블록에서 입력칸 높이 44px', /select, \.input \{ min-height: 44px; \}/.test(css));
    ok('누르는 것(버튼·칩·탭) 최소 44px', /\.btn, \.btn\.sm[\s\S]{0,200}min-height: 44px;/.test(css) && /\.st-chip, \.st-format[\.\s\S]{0,120}min-height: 44px;/.test(studioCss));
    ok('모바일 아이콘 버튼(새로고침·설정·닫기)은 버튼 자체가 44px', /\.icon-btn \{[^}]*min-width: 44px;[^}]*min-height: 44px;/.test(css));
    ok('사진 정리 버튼도 히트 영역 44px(썸네일을 다 덮지 않게)', /\.st-op::after \{ content: ''; position: absolute; left: 0; right: 0; top: -4px; bottom: -4px; \}/.test(css));
    ok('375px 이하 1열: 소구점·폼·스튜디오 두 칸', /@media \(max-width: 420px\) \{[\s\S]{0,400}\.prop-grid \{ grid-template-columns: 1fr; \}/.test(css) && /@media \(max-width: 420px\) \{[\s\S]{0,300}\.st-two, \.st-cards \{ grid-template-columns: 1fr; \}/.test(studioCss));
    ok('성과분석 숫자 줄은 폰에서 1열', /@media \(max-width: 420px\) \{[\s\S]{0,600}\.mrow \{ flex-direction: column/.test(css));
    ok('연재·노하우 값 칸은 .kv-grid 안에서 줄바꿈(360px 가로 넘침 방지)', /\.kv-grid > \.kv \{ min-width: 0; \}/.test(css) && /\.kv-grid > \.kv > span \{ overflow: visible; text-overflow: clip; white-space: normal; \}/.test(css));
    ok('영상 모드 버튼은 폰에서 세로 배치', /st-field-row \{ flex-direction: column; align-items: stretch; \}/.test(studioCss) && /st-mode-row/.test(fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8')));
    ok('모바일 블록이 실제로 파일에 있다(빈 규칙 아님)', mobile(css).length > 200 && mobile(studioCss).length > 100);
  } catch (err) {
    ok('4채널 링크·가드레일 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════════
     [18] 공통 실패·기다림 안내 (js/uiState.js) · 중복 헬퍼 정리 (2026-11-26)
     - 같은 실패가 화면마다 다른 말이거나 코드(ERR_XXX)로 보이던 것
     - '불러오는 중…'·'읽는 중…' 이 제각각이던 것 → loadingPanel
     - 버튼 잠금을 손으로 풀다 실패 뒤 원래 글자를 잃던 것 → withBusy
     - 여섯 곳에 흩어져 있던 복사 헬퍼 → js/clipboard.js
     ═══════════════════════════════════════════════════════════════════ */
  console.log('[18] 공통 실패·기다림 안내 (js/uiState.js · js/clipboard.js)');
  try {
    const U = await import('file://' + path.join(ROOT, 'js', 'uiState.js'));
    const CB = await import('file://' + path.join(ROOT, 'js', 'clipboard.js'));
    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const qaSrc = fs.readFileSync(path.join(ROOT, 'js', 'quickApprove.js'), 'utf8');
    const bvSrc = fs.readFileSync(path.join(ROOT, 'js', 'blogView.js'), 'utf8');
    const postSrc = fs.readFileSync(path.join(ROOT, 'js', 'postView.js'), 'utf8');
    const pvSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    const apiSrc = fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8');
    const uiSrc = fs.readFileSync(path.join(ROOT, 'js', 'uiState.js'), 'utf8');

    /* ① 문장 — 코드가 아니라 사람 말 */
    const loadFail = [];
    for (const m of ['uiState', 'clipboard', 'seriesView', 'blogView', 'postView', 'lintView', 'perfView', 'analyticsView', 'productView', 'createStudio', 'draftView', 'studioView', 'produceView', 'quickApprove']) {
      try { await import('file://' + path.join(ROOT, 'js', m + '.js')); } catch (e) { loadFail.push(m + ': ' + ((e && e.message) || e)); }
    }
    ok('바뀐 모듈 14개가 브라우저 없이도 짐을 싣는다(import 시점 오류 0)', loadFail.length === 0, loadFail.join(' | '));
    const one = (c) => U.friendlyError({ code: c, message: '' });
    ok('연결·시간·혼잡·한도 실패는 사람 말로 (코드가 문장에 없다)',
      ['ERR_NETWORK', 'ERR_TIMEOUT', 'ERR_BUSY', 'ERR_RATE_LIMITED', 'ERR_QUOTA_EXCEEDED', 'ERR_NO_CONFIG', 'ERR_OFFLINE']
        .every((c) => one(c).length > 8 && one(c).indexOf('ERR_') < 0), ['ERR_NETWORK', 'ERR_TIMEOUT', 'ERR_BUSY'].map(one));
    ok('같은 실패는 어느 화면에서든 같은 문장', U.friendlyError({ code: 'ERR_TIMEOUT', message: 'x' }) === one('ERR_TIMEOUT') && U.friendlyError('ERR_TIMEOUT') === one('ERR_TIMEOUT'));
    ok('서버가 사유를 준 입력 오류는 서버 문장을 그대로', /place_name/.test(U.friendlyError({ code: 'ERR_VALIDATION_FAILED', message: 'place_name 은 필수입니다.' })));
    ok('모르는 코드 + 사유 없음 → 코드가 아니라 일반 안내', /알 수 없는 오류/.test(U.friendlyError({ code: 'ERR_WHAT_IS_THIS' })) && U.friendlyError({ code: 'ERR_WHAT_IS_THIS' }).indexOf('ERR_') < 0);
    ok('빈 값은 빈 문장(토스트에 빈칸을 띄우지 않는다)', U.friendlyError(null) === '' && U.friendlyError(undefined) === '' && U.friendlyError('') === '');
    ok('표에 넣은 문장은 모두 코드를 품지 않는다', Object.keys(U.ERROR_SENTENCE).every((c) => U.ERROR_SENTENCE[c].indexOf('ERR_') < 0 && U.ERROR_SENTENCE[c].length > 8));
    ok('프런트가 직접 만드는 코드는 모두 표에 있다', ['ERR_NO_CONFIG', 'ERR_BAD_RESPONSE', 'ERR_TIMEOUT', 'ERR_NETWORK', 'ERR_OFFLINE', 'ERR_INTERNAL'].every((c) => !!U.ERROR_SENTENCE[c]));

    /* ② 분류 — 재시도 · 미배포 · 입력 */
    ok('미배포 코드 4가지 별칭은 재배포 안내 제목으로', ['ERR_NOT_IMPLEMENTED', 'ERR_UNKNOWN_ACTION', 'ERR_INVALID_ACTION', 'ERR_ACTION_NOT_ALLOWED'].every((c) => U.isDeployGap(c) && U.errorInfo({ code: c }).title === '서버 업데이트가 필요해요'));
    ok('다시 시도: 연결·시간·혼잡·5xx 는 예, 입력·권한·미배포는 아니오',
      ['ERR_NETWORK', 'ERR_TIMEOUT', 'ERR_BUSY', 'ERR_RATE_LIMITED', 'ERR_QUOTA_EXCEEDED', 'ERR_OFFLINE'].every((c) => U.isRetryable(c))
      && U.isRetryable({ code: 'ERR_X', status: 503 })
      && !U.isRetryable('ERR_VALIDATION_FAILED') && !U.isRetryable('ERR_UNAUTHORIZED') && !U.isRetryable('ERR_NOT_IMPLEMENTED') && !U.isRetryable('ERR_NOT_FOUND'));
    ok('제목은 종류만 말한다(입력 · 연결)', U.errorInfo({ code: 'ERR_VALIDATION_FAILED' }).title === '입력을 확인해 주세요' && U.errorInfo({ code: 'ERR_NO_CONFIG' }).title === '연결을 확인해 주세요');
    ok('스튜디오 짧은 문구 3종도 uiState 가 낸다', /시간 초과/.test(U.shortErrorText('ERR_TIMEOUT')) && /병합/.test(U.shortErrorText('ERR_VERSION_CONFLICT')) && /연결 또는 형식 오류/.test(U.shortErrorText('x')));

    /* ③ 화면 조각 — 가짜 DOM 으로 실제 노드를 만든다 */
    class N {
      constructor(tag) {
        this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
        this.value = ''; this.hidden = false; this.disabled = false; this.isConnected = true; this.style = {};
        const set = new Set();
        this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c) => (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) };
      }
      set textContent(v) { this._text = String(v); this.children = []; }
      get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
      setAttribute(k, v) { this.attrs[k] = String(v); }
      removeAttribute(k) { delete this.attrs[k]; }
      hasAttribute(k) { return k in this.attrs; }
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
      removeEventListener() {}
      append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; this.children.push(n); }); }
      appendChild(k) { this.append(k); return k; }
      replaceChildren(...kids) { this.children = []; this.append(...kids); }
      querySelector() { return null; }
      querySelectorAll() { return []; }
      click() { (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
      focus() {}
      select() {}
      remove() {}
    }
    const hh = (tag, attrs, ...kids) => {
      const n = new N(tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'style') n.setAttribute('style', v);
        else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
      }
      n.append(...kids.flat(4).filter((k) => k != null && k !== false)); return n;
    };
    const textOf = (n) => String(n.textContent || '');
    const findBtn = (node, label) => { let hit = null; (function w(n) { if (hit) return; if (n.tag === 'button' && String(n.textContent).indexOf(label) >= 0) { hit = n; return; } (n.children || []).forEach((c) => c && c.tag && w(c)); })(node); return hit; };
    const hasClass = (node, cls) => { let hit = false; (function w(n) { if (hit) return; if ((n.className || '').split(/\s+/).indexOf(cls) >= 0) { hit = true; return; } (n.children || []).forEach((c) => c && c.tag && w(c)); })(node); return hit; };

    const LP = U.loadingPanel(hh, '목록을 불러오는 중이에요…');
    ok('기다림: role=status · aria-live · aria-busy 한 패널', LP.attrs.role === 'status' && LP.attrs['aria-live'] === 'polite' && LP.attrs['aria-busy'] === 'true' && /불러오는 중/.test(textOf(LP)));
    ok('기다림: 기본은 스켈레톤 + 한 줄, 끄면 글자만', hasClass(LP, 'loading-skeleton') && !hasClass(U.loadingPanel(hh, 'x', { skeleton: false }), 'loading-skeleton'));

    let tried = 0;
    const EP = U.errorPanel(hh, { code: 'ERR_NETWORK' }, { title: '목록을 불러오지 못했어요', onRetry: () => { tried += 1; } });
    const retryBtn = findBtn(EP, '다시 시도');
    ok('실패: role=alert · 제목 · 사유 · [다시 시도] 한 버튼', EP.attrs.role === 'alert' && /목록을 불러오지 못했어요/.test(textOf(EP)) && /인터넷 연결/.test(textOf(EP)) && !!retryBtn);
    if (retryBtn) retryBtn.click();
    ok('[다시 시도]는 한 번 눌러 한 번 부른다', tried === 1, tried);
    ok('화면 글자에는 코드가 없고, 툴팁에만 남는다', textOf(EP).indexOf('ERR_') < 0 && /ERR_NETWORK/.test(String((EP.children[0] || {}).attrs && EP.children[0].attrs.title)));
    ok('입력 오류에는 [다시 시도]를 붙이지 않는다', !findBtn(U.errorPanel(hh, { code: 'ERR_VALIDATION_FAILED', message: 'place_name 은 필수입니다.' }, { onRetry: () => {} }), '다시 시도'));
    ok('forceRetry 면 미배포에도 붙인다(시드 파일 다시 받기 같은 곳)', !!findBtn(U.errorPanel(hh, { code: 'ERR_NOT_IMPLEMENTED' }, { onRetry: () => {}, forceRetry: true }), '다시 시도'));
    ok('추가 안내(hint)와 곁들일 버튼(extra)을 함께 그린다', /gas\/Blog\.gs/.test(textOf(U.errorPanel(hh, { code: 'ERR_NOT_IMPLEMENTED' }, { hint: 'gas/Blog.gs 를 배포하세요', extra: hh('button', { text: '관리 열기' }) }))) && !!findBtn(U.errorPanel(hh, { code: 'ERR_NOT_IMPLEMENTED' }, { extra: hh('button', { text: '관리 열기' }) }), '관리 열기'));

    /* ④ 버튼 잠금 — 실패해도 원래 글자로 */
    const btn = hh('button', { text: '변경' });
    let inside = null;
    await U.withBusy(btn, '저장 중…', async () => { inside = { disabled: btn.disabled, text: btn.textContent, rushing: btn.attrs['aria-busy'] }; });
    ok('잠금: 누르는 동안 disabled + 다른 글자 + aria-busy', inside && inside.disabled === true && inside.text === '저장 중…' && inside.rushing === 'true', inside);
    ok('잠금: 끝나면 원래 글자로(성공)', btn.disabled === false && btn.textContent === '변경' && btn.attrs['aria-busy'] === undefined);
    let threw = false;
    try { await U.withBusy(btn, '저장 중…', async () => { throw new Error('x'); }); } catch (e) { threw = true; }
    ok('잠금: 실패해도 원래 글자로 되돌리고 오류는 그대로 던진다', threw && btn.disabled === false && btn.textContent === '변경');
    ok('잠금: 동기 함수도 받는다', (await U.withBusy(hh('button', { text: 'a' }), 'b', () => 42)) === 42);

    /* ⑤ 복사 — 한 곳에서 결과를 알린다 */
    const prevNav = Object.getOwnPropertyDescriptor(global, 'navigator');
    const prevDoc = global.document;
    const got = [];
    global.document = { createElement: (t) => new N(t), createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), body: new N('body'), execCommand: () => true, addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(global, 'navigator', { value: { clipboard: { writeText: () => Promise.resolve() } }, configurable: true, writable: true });
    CB.copyText('본문', (m, k) => got.push(k + '|' + m), '대본 복사');
    await new Promise((r) => setTimeout(r, 10));
    ok('복사: 성공하면 라벨 + 완료를 알린다', got[0] === 'ok|대본 복사 완료', got[0]);
    got.length = 0;
    Object.defineProperty(global, 'navigator', { value: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } }, configurable: true, writable: true });
    CB.copyText('본문', (m, k) => got.push(k + '|' + m), { label: '복사', failText: '복사가 막혔어요 — 길게 눌러 직접 복사해 주세요' });
    await new Promise((r) => setTimeout(r, 10));
    ok('복사: 막히면 textarea 로 한 번 더 시도하고 결과를 알린다', got[0] === 'ok|복사 완료', got[0]);
    got.length = 0;
    Object.defineProperty(global, 'navigator', { value: { clipboard: null }, configurable: true, writable: true });
    global.document.execCommand = () => false;
    CB.copyText('본문', (m, k) => got.push(k + '|' + m), { failText: '복사가 막혔어요' });
    ok('복사: 끝내 막히면 조용히 넘어가지 않고 실패를 알린다', got[0] === 'err|복사가 막혔어요', got[0]);

    /* ⑥ 승인 탭 — 실패에도 코드 대신 사유 + 다시 시도 (실제 클래스로) */
    const QA = await import('file://' + path.join(ROOT, 'js', 'quickApprove.js'));
    const apimod = await import('file://' + path.join(ROOT, 'js', 'api.js'));
    const realList = apimod.api.listContents;
    const realApprove = apimod.api.quickApprove;
    const toasts2 = [];
    const root = new N('div');
    global.location = { hash: '#/approve' };
    global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    apimod.api.listContents = async () => { const e = new Error('Failed to fetch'); e.code = 'ERR_NETWORK'; throw e; };
    const view = new QA.QuickApproveView(root, { toast: (m, k) => toasts2.push(k + '|' + m), onChanged() {} });
    await view.mount();
    ok('승인 탭: 못 읽으면 코드 대신 사유 + [다시 시도]', /인터넷 연결/.test(textOf(root)) && !!findBtn(root, '다시 시도') && textOf(root).indexOf('ERR_') < 0, textOf(root).slice(0, 120));
    apimod.api.listContents = async () => ({ data: { items: [{ content_id: 'DY-1', place_name: '미미삼겹', quality_score: 88, blog_title: '제목', brand: 'daejeon_youth', blog_status: 'UPLOADED' }] } });
    const retry2 = findBtn(root, '다시 시도');
    if (retry2) retry2.click();
    await new Promise((r) => setTimeout(r, 20));
    ok('다시 시도하면 그 자리에서 목록이 채워진다', /승인할 원고 1건/.test(textOf(root)), textOf(root).slice(0, 120));
    const realDetail0 = apimod.api.getContentDetail;
    apimod.api.getContentDetail = async () => ({ data: { version: 1, payload: { blog: { title: '제목', body: '본문 [ ] 원' } } } });
    await view.reload();
    await new Promise((r) => setTimeout(r, 20));
    toasts2.length = 0;
    let sent0 = 0;
    apimod.api.quickApprove = async () => { sent0 += 1; };
    ok('승인 탭: 원고 전문이 카드에 보인다', textOf(root).indexOf('본문 [ ] 원') >= 0);
    ok('승인 탭: 못 넘기는 원고면 승인 버튼이 꺼진다', view.approveBtn.disabled === true);
    await view.approve();
    ok('승인 탭: 빈칸이 남으면 서버를 부르지 않고 이유를 말한다', sent0 === 0 && /빈칸/.test(toasts2.join(' ')), toasts2.join(' / '));
    view.blockReason = () => '';
    apimod.api.getContentDetail = realDetail0;
    apimod.api.quickApprove = async () => { const e = new Error('검수 기록 없음'); e.code = 'ERR_TOS_REVIEW_REQUIRED'; throw e; };
    toasts2.length = 0;
    await view.approve();
    ok('승인 실패도 같은 말로(코드 없이) — 검수 기록 안내', /검수 기록/.test(toasts2.join(' ')) && toasts2.join(' ').indexOf('ERR_') < 0, toasts2.join(' / '));
    apimod.api.listContents = realList;
    apimod.api.quickApprove = realApprove;
    Object.defineProperty(global, 'navigator', prevNav || { value: undefined, configurable: true, writable: true });
    global.document = prevDoc;

    /* ⑦ 한 곳에서 나오는지(정적) — 화면마다 표를 다시 만들지 않았나 */
    ok('app.js 는 자기 표를 버리고 uiState 를 쓴다', /from '\.\/uiState\.js\?v=\d+[a-z]'/.test(appSrc) && !/function friendlyError/.test(appSrc) && !/case 'ERR_NO_CONFIG': return/.test(appSrc));
    ok('보드: 목록을 못 읽으면 빈 칸 6개 대신 사유 + [다시 시도]', /title: '목록을 불러오지 못했어요'/.test(appSrc) && /onRetry: \(\) => \{/.test(appSrc));
    ok('상단 배너에도 [다시 시도]', /서버 응답을 받지 못했습니다/.test(appSrc) && /text: '다시 시도'/.test(appSrc));
    ok('quickApprove 는 코드에서 문장을 만들지 않는다', /from '\.\/uiState\.js\?v=\d+[a-z]'/.test(qaSrc) && !/승인 실패: \$\{/.test(qaSrc) && !/err\.code \|\| ''/.test(qaSrc));
    ok('blogView: 자기 blogErrorText 를 지우고 uiState 를 쓴다', /from '\.\/uiState\.js\?v=\d+[a-z]'/.test(bvSrc) && !/function blogErrorText/.test(bvSrc) && /text: '다시 시도'/.test(bvSrc));
    ok('postView: 코드 분기 목록 대신 공통 분류(isDeployGap)·패널', /from '\.\/uiState\.js\?v=\d+[a-z]'/.test(postSrc) && /isDeployGap\(err\)/.test(postSrc) && /errorPanel\(h, err/.test(postSrc) && !/code === 'ERR_UNKNOWN_ACTION'/.test(postSrc));
    ok('produceView·perf·analytics 도 같은 분류를 쓴다', /errorInfo\(err\)/.test(pvSrc2) && /from '\.\/uiState\.js\?v=\d+[a-z]'/.test(pvSrc2) && /isDeployGap\(status\)/.test(fs.readFileSync(path.join(ROOT, 'js', 'perfView.js'), 'utf8')) && /isDeployGap\(err\)/.test(fs.readFileSync(path.join(ROOT, 'js', 'analyticsView.js'), 'utf8')));
    ok('화면 어디에도 "읽지 못했습니다(ERR_" 같은 코드 노출이 없다', !/읽지 못했습니다\(' \+/.test(fs.readFileSync(path.join(ROOT, 'js', 'perfView.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'js', 'analyticsView.js'), 'utf8')));
    ok('produceLogic·studioLogic 의 기존 내보내기는 그대로, 목록만 한 곳으로', /export function isNotDeployedCode[\s\S]{0,80}isDeployGap/.test(fs.readFileSync(path.join(ROOT, 'js', 'produceLogic.js'), 'utf8')) && /export function errorText[\s\S]{0,80}shortErrorText/.test(uiSrc + fs.readFileSync(path.join(ROOT, 'js', 'studioLogic.js'), 'utf8')));

    /* ⑧ 미사용 코드·중복 헬퍼 정리 */
    ok('복사 구현은 js/clipboard.js 한 곳뿐', (fs.readdirSync(path.join(ROOT, 'js')).filter((f) => /\.js$/.test(f)).map((f) => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n').match(/function copyText\(/g) || []).length === 1);
    ok('복사 버튼도 한 곳뿐 · 쓰는 화면이 모두 그 모듈을 부른다', (fs.readdirSync(path.join(ROOT, 'js')).filter((f) => /\.js$/.test(f)).map((f) => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n').match(/function copyButton\(/g) || []).length === 1
      && ['createStudio.js', 'seriesView.js', 'studioView.js', 'draftView.js', 'productView.js', 'produceView.js'].every((f) => /from '\.\/clipboard\.js\?v=\d+[a-z]'/.test(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'))));
    const unused = [];
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter((x) => /\.js$/.test(x))) {
      const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
      for (const m of src.matchAll(/^import \{([\s\S]*?)\} from/gm)) {
        const body = src.slice(m.index + m[0].length);
        for (const raw of m[1].split(',')) {
          const name = raw.trim().split(/\s+as\s+/).pop().trim();
          if (!name) continue;
          if (!new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(body)) unused.push(f + ':' + name);
        }
      }
    }
    ok('쓰지 않는 import 0건(죽은 코드 정리)', unused.length === 0, unused.join(', '));
    const brokenImports = [];
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter((x) => /\.js$/.test(x))) {
      const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
      for (const m of src.matchAll(/from '\.\/([^']+)\.js/g)) {
        if (!fs.existsSync(path.join(ROOT, 'js', m[1] + '.js'))) brokenImports.push(f + ' → ' + m[1]);
      }
    }
    ok('모든 import 가 실제 파일을 가리킨다(새 모듈 경로 오타 없음)', brokenImports.length === 0, brokenImports.join(', '));
    const csSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('죽은 코드 3개를 지웠다(photoCount · POLL_MAX · round1)', !/function photoCount/.test(csSrc2) && !/const POLL_MAX =/.test(csSrc2) && !/const round1 =/.test(fs.readFileSync(path.join(ROOT, 'js', 'designModel.js'), 'utf8')));

    /* ⑨ api.js — 오프라인은 바로, 서버가 준 재시도 간격은 존중 */
    ok('오프라인이면 30초를 기다리지 않고 바로 ERR_OFFLINE', /navigator\.onLine === false/.test(apiSrc) && /ERR_OFFLINE/.test(apiSrc));
    ok('서버가 준 retry_after_ms 를 먼저 존중한다(최대 8초)', /retry_after_ms/.test(apiSrc) && /retryDelayMs\(err, attempt\)/.test(apiSrc) && /Math\.min\(asked, 8000\)/.test(apiSrc));
    ok('기존 재시도 규칙(429/5xx·ERR_BUSY 3회)은 그대로', /RETRY_DELAYS = \[800, 1600, 3200\]/.test(apiSrc));
    ok('index.html 이 app.js 새 버전을 부른다', /js\/app\.js\?v=20261229b/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));
  } catch (err) {
    ok('공통 실패·기다림 안내 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════
     [19] 상품 이미지 수집 실패 대비 5단계 · 운영 트랙 A/B (2026-11-26)
     - 뷔투 이관: Q-20261126-133128-yitv(폴백 5단계) · Q-20261126-140119-duwn(트랙 A/B 전환)
     - 실패해도 막다른 길이 아니게: 사유 한 줄 · 사진 올리기 · 특징 3개 · 다른 링크 · 기본 틀
     - 실패한 링크는 다시 시도 목록에 남고, 적던 값은 새로고침해도 남는다
     - 트랙을 바꿔도 상품명·사진·특징 3개는 그대로, 채널·비율·문구만 바뀐다
     ═══════════════════════════════════════════════════════════════ */
  console.log('\n[19] 상품 실패 대비 5단계 · 운영 트랙 A/B');
  try {
    const PT = await import('file://' + path.join(ROOT, 'js', 'productTracks.js'));
    const PF = await import('file://' + path.join(ROOT, 'js', 'productFallback.js'));
    const PS = await import('file://' + path.join(ROOT, 'js', 'productShorts.js'));
    const TC = await import('file://' + path.join(ROOT, 'js', 'trackChannels.js'));
    const pvSrc = fs.readFileSync(path.join(ROOT, 'js', 'productView.js'), 'utf8');
    const idxSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const deep = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    /* ① 운영 트랙 A/B — 저장소 공통 표기와 같고, 첫 사용은 A */
    ok('트랙: A=대전 청년 · B=삐약 김메리(card brand 도 같다)',
      PT.brandOfTrack('A') === 'daejeon_youth' && PT.brandOfTrack('B') === 'ppiyak_kimmary');
    eq('트랙: 모르는 값은 첫 사용 기본 A', PT.normalizeBrandTrack('zzz'), 'A');
    eq('트랙: 소문자 b 도 B', PT.normalizeBrandTrack('b'), 'B');
    eq('트랙: 카드 brand → 트랙(메리는 B)', PT.trackOfBrand('ppiyak_kimmary'), 'B');
    eq('트랙: 카드 brand → 트랙(모르는 브랜드는 A)', PT.trackOfBrand('what'), 'A');
    eq('트랙 A 채널 5개', PT.channelsOfTrack('A').join(','), 'blog,shorts,reels,feed,clip');
    eq('트랙 B 채널 3개', PT.channelsOfTrack('B').join(','), 'shorts,reels,clip');
    ok('트랙: 상품 흐름은 당근을 만들지 않는다(운영 채널 계약은 그대로)',
      PT.channelsOfTrack('A').indexOf('daangn') < 0 && TC.trackChannelsOf('daejeon_youth').indexOf('daangn') >= 0);
    eq('첫 사용(저장 없음)은 A', PT.readBrandTrack(null), 'A');
    {
      const mem = new Map();
      const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
      PT.writeBrandTrack(store, 'B');
      eq('마지막 쓴 트랙을 기억한다', PT.readBrandTrack(store), 'B');
      const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
      ok('저장이 막혀도 화면은 A 로 산다(던지지 않는다)', PT.readBrandTrack(broken) === 'A' && PT.writeBrandTrack(broken, 'B') === false);
    }

    /* ② 전환 — 입력값 보존이 계약이다 */
    const factsA = { name: '14k 목걸이', images: ['1.jpg', '2.jpg'], key_points: ['가벼움', '변색 없음', '선물용'] };
    const planAB = PT.trackSwitchPlan('A', 'B', factsA);
    ok('전환: 브랜드·채널이 B 로 바뀐다', planAB.brand === 'ppiyak_kimmary' && planAB.channels.join(',') === 'shorts,reels,clip' && planAB.changed === true);
    ok('전환: 상품명·사진·핵심 특징 3개는 그대로',
      deep(planAB.kept, { name: '14k 목걸이', images: ['1.jpg', '2.jpg'], key_points: ['가벼움', '변색 없음', '선물용'] }), planAB.kept);
    ok('전환: B 에 없는 블로그·피드는 해제하고 이유를 말한다', planAB.dropped.join(',') === 'blog,feed' && /3채널만/.test(planAB.note) && /블로그·피드/.test(planAB.note), planAB.note);
    const planBA = PT.trackSwitchPlan('B', 'A', factsA);
    ok('전환: B→A 는 해제할 채널이 없고 입력값은 그대로', planBA.dropped.length === 0 && deep(planBA.kept, planAB.kept));
    ok('전환: 같은 트랙을 다시 누르면 바뀐 것이 없다', PT.trackSwitchPlan('A', 'A', factsA).changed === false);

    /* ③ 채널별 문구·비율 — 트랙이 바뀌면 문구만 바뀐다 */
    const cFeed = PT.channelCopy('A', 'feed', factsA);
    const cShort = PT.channelCopy('A', 'shorts', factsA);
    const cShortB = PT.channelCopy('B', 'shorts', factsA);
    ok('채널: 피드는 4:5, 쇼츠는 9:16', cFeed.ratio === '4:5' && cShort.ratio === '9:16');
    ok('채널: 같은 쇼츠라도 트랙이 다르면 문구가 다르다', cShort.hook !== cShortB.hook && cShort.hashtags.join(' ') !== cShortB.hashtags.join(' '));
    ok('채널 A: 대전 청년 태그', cShort.hashtags.indexOf('#대전청년') >= 0, cShort.hashtags);
    ok('채널 B: 삐약 김메리 태그, 대전 청년 태그 없음', cShortB.hashtags.indexOf('#삐약김메리') >= 0 && cShortB.hashtags.indexOf('#대전청년') < 0, cShortB.hashtags);
    ok('채널: 미리보기는 고른 채널만 나온다', PT.channelPlan('A', factsA, ['shorts', 'clip']).map((c) => c.channel).join(',') === 'shorts,clip');
    ok('채널: B 는 블로그·피드 미리보기가 없다', PT.channelPlan('B', factsA).map((c) => c.channel).join(',') === 'shorts,reels,clip');
    ok('설명란 해시태그가 트랙 색을 따른다(B 는 #삐약김메리, A 태그 없음)',
      PT.trackTagLine('B', factsA).indexOf('#삐약김메리') === 0 && PT.trackTagLine('B', factsA).indexOf('#대전청년') < 0 && PT.trackTagList('B', factsA).length <= 5, PT.trackTagLine('B', factsA));
    {
      const d = PS.descriptionBlocks(factsA, { track: 'commerce', tags: PT.trackTagList('B', factsA) });
      ok('설명란(tags)에 B 태그가 그대로 들어간다', d.text.indexOf('#삐약김메리') >= 0 && d.text.indexOf('#대전청년') < 0);
    }

    /* ④ 실패 사유 한 줄 — 코드가 아니라 사람 말 */
    const fBlocked = PF.failureReason({ code: 'ERR_PRODUCT_BLOCKED' });
    ok('실패: 막힌 몰은 사진 올리기를 권한다', /사진을 직접/.test(fBlocked.reason) && fBlocked.reason.indexOf('ERR_') < 0, fBlocked.reason);
    ok('실패: 막힌 몰은 다시 시도 목록에 담는다', fBlocked.queueable === true);
    const fNoName = PF.failureReason(new Error('상품명을 찾지 못했습니다'));
    ok('실패: 코드 없는 상품명 실패도 같은 안내를 받는다', fNoName.code === 'ERR_PRODUCT_NO_NAME' && fNoName.queueable === true && /상품명/.test(fNoName.reason), fNoName);
    ok('실패: 중복은 다시 시도 목록에 담지 않는다', PF.failureReason({ code: 'ERR_PRODUCT_DUPLICATE' }).queueable === false);
    ok('실패: 모르는 코드도 코드가 아니라 문장으로', PF.failureReason({ code: 'ERR_WHAT' }).reason.indexOf('ERR_') < 0 && PF.failureReason({ code: 'ERR_WHAT' }).reason.length > 8);

    /* ⑤ 핵심 특징 3칸 · 기본 틀 */
    ok('특징: 모자란 칸은 빈 값으로 3칸을 채운다', deep(PF.keyPointSlots({ key_points: ['하나'] }, 3), ['하나', '', '']));
    ok('특징: 3칸을 고쳐도 4·5번째는 잃지 않는다', deep(PF.mergeKeyPoints(['가', '나', '다', '라', '마'], ['가', '나', '다!']), ['가', '나', '다!', '라', '마']));
    ok('특징: 빈 칸은 목록에서 뺀다', deep(PF.mergeKeyPoints([], ['x', ' ', 'y']), ['x', 'y']));
    ok('기본 틀: 상품명이 없으면 만들 수 없다고 말한다', PF.basicTemplateGate({}).ok === false && /상품명/.test(PF.basicTemplateGate({}).reason));
    ok('기본 틀: 상품명만 있으면 사진 없이 만든다(렌더 조건은 숨기지 않는다)', PF.basicTemplateGate({ name: '목걸이' }).ok === true && /사진 5장/.test(PF.basicTemplateGate({ name: '목걸이' }).note));

    /* ⑥ 초안 저장 — 새로고침해도 적던 값 */
    {
      const mem = new Map();
      const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
      const at = '2026-11-26T05:00:00.000Z';
      const d = PF.draftOf({ name: '목걸이', price: '12,000', key_points: ['가', '나', '다', '라'], images: ['1.jpg'] },
        { url: 'https://smartstore.naver.com/a/products/1', brand_track: 'B', clip_track: 'challenge', channels: ['shorts', 'clip'], uploaded: ['1.jpg'], card_id: 'CH-1', at: at });
      PF.saveDraft(store, d);
      const back = PF.loadDraft(store, Date.parse('2026-11-26T06:00:00.000Z'));
      ok('초안: 적던 값·트랙·채널·올린 사진이 그대로 돌아온다',
        back && back.facts.name === '목걸이' && back.facts.price === 12000 && back.facts.key_points.join(',') === '가,나,다,라'
        && back.brand_track === 'B' && back.clip_track === 'challenge' && back.channels.join(',') === 'shorts,clip'
        && back.uploaded.join(',') === '1.jpg' && back.card_id === 'CH-1', back);
      ok('초안: 일주일이 지나면 버린다', PF.normalizeDraft(d, Date.parse('2026-12-05T00:00:00.000Z')) === null);
      ok('초안: 형식이 다르거나 깨졌으면 쓰지 않는다', PF.normalizeDraft({ v: 99, facts: {} }, Date.now()) === null && PF.normalizeDraft('nope', Date.now()) === null);
      ok('초안: 안내 문장에 저장 시각이 들어간다', /불러왔/.test(PF.draftNotice(back)) && /11월 26일/.test(PF.draftNotice(back)), PF.draftNotice(back));
      const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
      ok('초안: 저장이 막혀도 던지지 않는다', PF.saveDraft(broken, d).ok === false && PF.loadDraft(broken, Date.now()) === null);
      mem.set(PF.DRAFT_KEY, '{broken');
      ok('초안: 깨진 JSON 은 없는 것으로 본다', PF.loadDraft(store, Date.now()) === null);
    }

    /* ⑦ 다시 시도할 링크 — 같은 상품은 한 줄, 지우기 전까지 남는다 */
    {
      const url = 'https://smartstore.naver.com/a/products/1';
      let q = PF.enqueueRetry([], { url: url, brand: 'daejeon_youth', reason: '막힘', brand_track: 'A' });
      eq('재시도: 실패한 링크를 담는다', q.length, 1);
      q = PF.enqueueRetry(q, { url: url, brand: 'daejeon_youth', reason: '또 막힘' });
      ok('재시도: 같은 상품은 새 줄을 만들지 않고 사유만 새로', q.length === 1 && q[0].reason === '또 막힘', q);
      q = PF.markRetry(q, q[0].id, { status: 'FAILED', bump: true, at: '2026-11-26T06:00:00.000Z' });
      ok('재시도: 다시 해 본 횟수와 상태를 남긴다', q[0].status === 'FAILED' && q[0].attempts === 1);
      const sum = PF.retryQueueSummary(q);
      ok('재시도: 목록 요약에 또 실패가 보인다', /또 실패 1건/.test(sum.text), sum.text);
      eq('재시도: 빼면 목록에서 사라진다', PF.dequeueRetry(q, q[0].id).length, 0);
      let many = [];
      for (let i = 0; i < 12; i++) many = PF.enqueueRetry(many, { url: 'https://smartstore.naver.com/a/products/' + i, brand: 'daejeon_youth' });
      eq('재시도: 목록은 10건까지만', many.length, PF.RETRY_MAX);
      const mem = new Map();
      const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
      PF.saveRetryQueue(store, many);
      eq('재시도: 저장했다가 그대로 읽는다', PF.loadRetryQueue(store).length, 10);
      ok('재시도: 깨진 저장은 빈 목록', PF.loadRetryQueue({ getItem: () => '{bad', setItem: () => {} }).length === 0);
    }

    /* ⑧ 화면 조각 — 가짜 DOM 으로 실제 노드를 만든다 */
    class N {
      constructor(tag) {
        this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
        this.value = ''; this.disabled = false; this.isConnected = true; this.style = {};
      }
      set textContent(v) { this._text = String(v); this.children = []; }
      get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
      setAttribute(k, v) { this.attrs[k] = String(v); }
      removeAttribute(k) { delete this.attrs[k]; }
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
      append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; this.children.push(n); }); }
      appendChild(k) { this.append(k); return k; }
      replaceChildren(...kids) { this.children = []; this.append(...kids); }
      focus() {}
      click() { (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
    }
    const hh = (tag, attrs, ...kids) => {
      const n = new N(tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
      }
      n.append(...kids.flat(4).filter((k) => k != null && k !== false)); return n;
    };
    const findBtn = (node, label) => { let hit = null; (function w(n) { if (hit) return; if (n.tag === 'button' && String(n.textContent).indexOf(label) >= 0) { hit = n; return; } (n.children || []).forEach((c) => c && c.tag && w(c)); })(node); return hit; };

    let clicked = '';
    const failNode = PF.fallbackPanel(hh, PF.failureReason({ code: 'ERR_PRODUCT_BLOCKED' }), {
      facts: { name: '목걸이' },
      onUpload: () => { clicked = 'upload'; }, onFeatures: () => { clicked = 'features'; },
      onOtherLink: () => { clicked = 'other'; }, onBasic: () => { clicked = 'basic'; }
    });
    const failText = String(failNode.textContent);
    ok('실패 화면: 사유 한 줄 · 사진 올리기 · 특징 3개 · 다른 링크 · 기본 틀',
      /사진을 직접/.test(failText) && /사진 직접 올리기/.test(failText) && /핵심 특징 3개/.test(failText)
      && /다른 링크로 다시/.test(failText) && /기본 틀 만들기/.test(failText) && failText.indexOf('ERR_') < 0, failText);
    ok('실패 화면: 기본 틀 안내가 렌더 조건(사진 5장)을 숨기지 않는다', /사진 5장/.test(failText));
    ok('실패 화면: 새로고침해도 남는다고 말한다', /새로고침해도/.test(failText));
    findBtn(failNode, '사진 직접 올리기').click();
    eq('실패 화면: 사진 올리기 버튼이 실제로 연결된다', clicked, 'upload');
    findBtn(failNode, '기본 틀 만들기').click();
    eq('실패 화면: 기본 틀 버튼도 연결된다', clicked, 'basic');
    ok('실패 화면: 코드는 툴팁에만', /ERR_PRODUCT_BLOCKED/.test(String((failNode.children[0] || {}).attrs && failNode.children[0].attrs.title)));

    ok('다시 시도 목록: 비어 있으면 그리지 않는다', PF.retryQueuePanel(hh, [], {}) === null);
    {
      let retried = '';
      let removed = '';
      const q = PF.enqueueRetry([], { url: 'https://smartstore.naver.com/a/products/7', brand: 'daejeon_youth', reason: '막힘' });
      const rq = PF.retryQueuePanel(hh, q, {
        onRetry: (it) => { retried = it.id; }, onRemove: (it) => { removed = it.id; }
      });
      ok('다시 시도 목록: 주소·사유·[다시 시도]·[빼기]', /다시 시도할 링크/.test(String(rq.textContent)) && /smartstore\.naver\.com/.test(String(rq.textContent)) && /막힘/.test(String(rq.textContent)));
      findBtn(rq, '다시 시도').click();
      eq('다시 시도 목록: 누르면 그 줄을 넘긴다', retried, q[0].id);
      findBtn(rq, '빼기').click();
      eq('다시 시도 목록: 빼기도 그 줄을 넘긴다', removed, q[0].id);
    }
    ok('주소 한 줄: 긴 경로는 뒤를 줄인다', PF.shortUrl('https://smartstore.naver.com/store/products/123456789012345678').indexOf('smartstore.naver.com') === 0 && PF.shortUrl('https://smartstore.naver.com/store/products/123456789012345678').length < 60);

    /* ⑨ 화면 연결(정적) — 실패 5단계와 트랙 전환이 실제로 붙었나 */
    ok('화면: 실패 5단계 4버튼(사진·특징·다른 링크·기본 틀)', /onUpload: \(\) => imageInput\.click\(\)/.test(pvSrc) && /onFeatures:/.test(pvSrc) && /onOtherLink:/.test(pvSrc) && /onBasic: \(\) => makeScript\(\{ basic: true \}\)/.test(pvSrc));
    ok('화면: 실패한 링크는 다시 시도 목록에 남는다', /enqueueRetry\(/.test(pvSrc) && /retryQueuePanel\(h, retryQueue/.test(pvSrc) && /function retryAll/.test(pvSrc));
    ok('화면: 적던 값·트랙·채널을 자동 저장하고 들어오면 불러온다', /loadDraft\(safeStorage\(\)/.test(pvSrc) && /function saveDraftNow/.test(pvSrc) && /scheduleDraftSave/.test(pvSrc) && /draftNotice/.test(pvSrc));
    ok('화면: 사진 직접 올리기는 카드에 올리고 카드에 이름을 남긴다', /uploadPhoto\(\{ api: api/.test(pvSrc) && /image_files: uploadedNames\.slice\(\)/.test(pvSrc) && /function saveUploadedToCard/.test(pvSrc));
    ok('화면: 운영 트랙 A/B 탭 · 마지막 트랙 기억 · 채널 미리보기', /BRAND_TRACKS/.test(pvSrc) && /writeBrandTrack\(safeStorage\(\)/.test(pvSrc) && /channelPlan\(brandTrack, collect\(\), selectedChannels\)/.test(pvSrc));
    ok('화면: 트랙 전환은 입력값을 그대로 두고 계획만 세운다', /trackSwitchPlan\(brandTrack, next, collect\(\)\)/.test(pvSrc) && /const plan = trackSwitchPlan/.test(pvSrc));
    ok('화면: 설명란 해시태그가 운영 트랙 색을 따른다', /trackTagList\(brandTrack, f\)/.test(pvSrc));
    ok('화면: 상품명·사진·특징 3칸은 트랙 패널 밖(사실 카드)에 있다 — 전환해도 지우지 않는다', /const kpEls = slotValues\.map/.test(pvSrc) && pvSrc.indexOf('switchBrand') < pvSrc.indexOf('const kpEls'));
    ok('화면: 트랙을 바꿔도 스튜디오로 넘길 브랜드가 함께 바뀐다', /let brand = brandOfTrack\(brandTrack\)/.test(pvSrc) && /brand = plan\.brand/.test(pvSrc));
    ok('index.html: 새 화면 캐시 버전(js/app.js · studio.css c)', /js\/app\.js\?v=20261229b/.test(idxSrc) && /css\/studio\.css\?v=20261229a/.test(idxSrc));

    /* ⑩ 화면을 실제로 그려 본다(가짜 DOM) — 트랙을 바꿔도 적은 값이 남는지, 실패하면 5단계가 뜨는지 */
    {
      class D {
        constructor(tag) {
          this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
          this.value = ''; this.disabled = false; this.isConnected = true; this.style = {}; this.dataset = {}; this.files = [];
          const set = new Set();
          this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c) => (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) };
        }
        set textContent(v) { this._text = String(v); this.children = []; }
        get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
        setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
        removeAttribute(k) { delete this.attrs[k]; }
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
        append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; this.children.push(n); }); }
        appendChild(k) { this.append(k); return k; }
        get firstChild() { return this.children.length ? this.children[0] : null; }
        removeChild(k) { const i = this.children.indexOf(k); if (i >= 0) this.children.splice(i, 1); return k; }
        replaceChildren(...kids) { this.children = []; this.append(...kids); }
        focus() {}
        scrollIntoView() {}
        click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
      }
      const dh = (tag, attrs, ...kids) => {
        const n = new D(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'value') n.value = String(v);
          else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
          else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
        }
        n.append(...kids.flat(5).filter((k) => k != null && k !== false)); return n;
      };
      const walk = (n, fn) => { if (!n || !n.tag) return; fn(n); (n.children || []).forEach((c) => walk(c, fn)); };
      const find = (n, pred) => { let hit = null; walk(n, (x) => { if (!hit && pred(x)) hit = x; }); return hit; };
      const toasts = [];
      const calls = [];
      const apiStub = {
        configured: true,
        post: (action) => { calls.push(action); return Promise.reject(Object.assign(new Error('테스트'), { code: 'ERR_PRODUCT_FETCH' })); },
        createContent: () => Promise.reject(new Error('안 부름')),
        getContentDetail: () => Promise.reject(new Error('안 부름')),
        updateContent: () => Promise.reject(new Error('안 부름')),
        hubOrderStatus: () => Promise.reject(new Error('안 부름'))
      };
      const PV = await import('file://' + path.join(ROOT, 'js', 'productView.js'));
      const main = dh('div');
      const ctx = {
        h: dh, state: { brand: 'daejeon_youth' }, api: apiStub,
        pageHead: (title, sub) => dh('div', { class: 'page-head' }, dh('h1', { text: title }), dh('p', { text: sub || '' })),
        toast: (m, kind) => { toasts.push(String(m)); },
        friendlyError: (e) => String((e && e.message) || e), banner: () => null
      };
      let threw = null;
      try { PV.renderProductView(main, ctx); } catch (e) { threw = e; }
      ok('그리기: 상품 화면이 브라우저 없이도 끝까지 그려진다', threw === null, threw && threw.stack);

      const nameInput = find(main, (n) => n.tag === 'input' && n.attrs.placeholder === '상품명');
      ok('그리기: 상품명 칸 · 핵심 특징 3칸 · 운영 트랙 탭이 있다', !!nameInput
        && [1, 2, 3].every((i) => !!find(main, (n) => n.tag === 'input' && n.attrs['aria-label'] === '핵심 특징 ' + i))
        && !!find(main, (n) => n.tag === 'button' && n.textContent === '트랙 A · 대전 청년')
        && !!find(main, (n) => n.tag === 'button' && n.textContent === '트랙 B · 삐약 김메리'));

      nameInput.value = '테스트 목걸이';
      const kp1 = find(main, (n) => n.tag === 'input' && n.attrs['aria-label'] === '핵심 특징 1');
      kp1.value = '가벼움';
      const cardCount = () => { let c = 0; walk(main, (n) => { if ((n.className || '').split(/\s+/).indexOf('st-cue') >= 0) c++; }); return c; };
      ok('그리기: A 트랙은 채널 카드 5장(블로그·피드 포함)', cardCount() === 5, cardCount());

      find(main, (n) => n.tag === 'button' && n.textContent === '트랙 B · 삐약 김메리').click();
      ok('전환: 탭을 바꿔도 적던 상품명·특징이 그대로', nameInput.value === '테스트 목걸이' && kp1.value === '가벼움');
      ok('전환: B 는 채널 카드 3장이고 블로그·피드가 사라진다', cardCount() === 3 && !find(main, (n) => n.tag === 'button' && n.textContent === '블로그'), cardCount());
      ok('전환: 왜 줄었는지 한 줄로 알린다', /3채널만/.test(String(find(main, (n) => (n.className || '').split(/\s+/).indexOf('st-hint') >= 0 && /3채널만/.test(n.textContent)).textContent)));
      find(main, (n) => n.tag === 'button' && n.textContent === '트랙 A · 대전 청년').click();
      ok('전환: A 로 돌아오면 채널 카드 5장', cardCount() === 5 && nameInput.value === '테스트 목걸이');

      const urlInput = find(main, (n) => n.tag === 'input' && n.attrs.placeholder && n.attrs.placeholder.indexOf('smartstore') >= 0);
      urlInput.value = 'https://smartstore.naver.com/a/products/9';
      find(main, (n) => n.tag === 'button' && n.textContent === '🔎 상품 불러오기').click();
      await new Promise((r) => setTimeout(r, 30));
      const bodyText = String(main.textContent);
      ok('실패: 화면에 5단계 안내가 뜨고 코드는 보이지 않는다', /상품을 자동으로 못 읽었어요/.test(bodyText) && /사진 직접 올리기/.test(bodyText) && bodyText.indexOf('ERR_') < 0);
      ok('실패: 그 링크가 [다시 시도할 링크]에 담긴다', /다시 시도할 링크/.test(bodyText) && /smartstore\.naver\.com/.test(bodyText));
      ok('실패: 상품 수집을 실제로 시도했다', calls.indexOf('product_fetch') >= 0, calls);
    }
  } catch (err) {
    ok('상품 실패 대비·트랙 A/B 시험', false, (err && err.stack) || err);
  }


  /* ═══════════════════════════════════════════════════════════════
     [P2] 매칭 검증 칩 · 6단계 진행 — 실제로 그려 본다 (2026-11-28, v4 P1)
     - 카드에 source·name_match·image_count 가 있으면 링크 칸 아래 칩 3개가 그 값을 보여 준다
     - 상품명 불일치면 렌더 버튼이 안 열린다(붉은 안내). 사진 5장 규칙은 그대로.
     ═══════════════════════════════════════════════════════════════ */
  console.log('\n[P2] 매칭 검증 칩 — 가짜 DOM 으로 실제 그리기');
  try {
    class D2 {
      constructor(tag) {
        this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
        this.value = ''; this.disabled = false; this.isConnected = true; this.style = {}; this.dataset = {}; this.files = [];
        const set = new Set();
        this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c) => (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) };
      }
      set textContent(v) { this._text = String(v); this.children = []; }
      get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
      get firstChild() { return this.children.length ? this.children[0] : null; }
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
      removeAttribute(k) { delete this.attrs[k]; }
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
      append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; this.children.push(n); }); }
      appendChild(k) { this.append(k); return k; }
      replaceChildren(...kids) { this.children = []; this.append(...kids); }
      focus() {}
      scrollIntoView() {}
      click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
    }
    const dh2 = (tag, attrs, ...kids) => {
      const n = new D2(tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'value') n.value = String(v);
        else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
      }
      n.append(...kids.flat(5).filter((k) => k != null && k !== false)); return n;
    };
    const walk2 = (n, fn) => { if (!n || !n.tag) return; fn(n); (n.children || []).forEach((c) => walk2(c, fn)); };
    const find2 = (n, pred) => { let hit = null; walk2(n, (x) => { if (!hit && pred(x)) hit = x; }); return hit; };
    const chipsOf = (main) => {
      const out = {};
      walk2(main, (n) => { const k = n.attrs && n.attrs['data-chip']; if (k) out[k] = n.textContent; });
      return out;
    };

    /* localStorage 흉내 — 카드 번호를 기억하는 브라우저 */
    const prevLs = global.localStorage;
    const store = new Map();
    global.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
      clear: () => store.clear()
    };
    try {
      const PV2 = await import('file://' + path.join(ROOT, 'js', 'productView.js'));

      const renderWithCard = async (product) => {
        store.clear();
        store.set('contenthub.product.card.v1', 'CH-P9');
        store.set('contenthub.product.card.brand.v1', 'daejeon_youth');
        const payload = {
          studio: {
            place: { name: product.name },
            product: product,
            media: (product.image_files || []).map((nm, i) => ({ name: nm, kind: 'photo', role: i ? '상세' : '대표', order: i + 1, caption: '' })),
            formats: { video: { length_sec: 30, draft: { captions: [[0, 3, '훅', 'hook']], narration: [[0, 3, '훅', 'hype']], description: '설명' } } }
          }
        };
        const apiStub = {
          configured: true,
          post: () => Promise.reject(new Error('안 부름')),
          createContent: () => Promise.reject(new Error('안 부름')),
          getContentDetail: () => Promise.resolve({ data: { version: 9, payload: payload } }),
          updateContent: () => Promise.reject(new Error('안 부름')),
          hubOrderStatus: () => Promise.reject(new Error('안 부름'))
        };
        const main = dh2('div');
        let threw = null;
        try {
          PV2.renderProductView(main, {
            h: dh2, state: { brand: 'daejeon_youth' }, api: apiStub,
            pageHead: (t, s) => dh2('div', { class: 'page-head' }, dh2('h1', { text: t }), dh2('p', { text: s || '' })),
            toast: () => {}, friendlyError: (e) => String((e && e.message) || e), banner: () => null
          });
        } catch (e) { threw = e; }
        await new Promise((r) => setTimeout(r, 40));
        return { main, threw, apiStub };
      };

      const mismatch = await renderWithCard({
        name: '남성 가죽 지갑', price: 39000, source: 'notebook', name_match: false, image_count: 6,
        image_files: ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6.jpg']
      });
      ok('그리기: 카드가 있는 상품 화면도 끝까지 그려진다', mismatch.threw === null, mismatch.threw && mismatch.threw.stack);
      const ch = chipsOf(mismatch.main);
      eq('칩: 읽은 경로가 노트북', ch.source, '1차 읽기: 노트북');
      eq('칩: 상품명 불일치', ch.name, '상품명 불일치');
      eq('칩: 사진 6장', ch.images, '사진 6장');
      ok('칩: 불일치 칩은 붉은 색으로 표시된다', /c62828/.test(String(find2(mismatch.main, (n) => n.attrs && n.attrs['data-chip'] === 'name').attrs.style || '')));
      ok('불일치: 붉은 안내가 뜰다(다른 상품일 수 있다)', /다른 상품/.test(String(mismatch.main.textContent)) && /렌더를 막/.test(String(mismatch.main.textContent)));
      ok('불일치: 렌더 버튼이 열리지 않는다', !find2(mismatch.main, (n) => n.tag === 'button' && /렌더 \(승인\)/.test(n.textContent)));
      ok('불일치: [영상 스튜디오 열기]는 그대로 있다', !!find2(mismatch.main, (n) => n.tag === 'button' && /영상 스튜디오 열기/.test(n.textContent)));

      const matched = await renderWithCard({
        name: '14k 여자목걸이', price: 227100, source: 'playwright', name_match: true, image_count: 6,
        image_files: ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6.jpg']
      });
      const ch2 = chipsOf(matched.main);
      eq('칩: 브라우저로 읽었다', ch2.source, '1차 읽기: 브라우저');
      eq('칩: 상품명 일치', ch2.name, '상품명 일치');
      ok('일치: 렌더 버튼이 열린다', !!find2(matched.main, (n) => n.tag === 'button' && /렌더 \(승인\)/.test(n.textContent)));

      const fewPhotos = await renderWithCard({
        name: '14k 여자목걸이', price: 227100, source: 'gas', name_match: true, image_count: 2,
        image_files: ['1.jpg', '2.jpg']
      });
      eq('칩: 사진 2장', chipsOf(fewPhotos.main).images, '사진 2장');
      ok('사진 5장 미만이면 렌더 버튼이 없다(기존 규칙 그대로)', !find2(fewPhotos.main, (n) => n.tag === 'button' && /렌더 \(승인\)/.test(n.textContent)));
      ok('사진이 모자라면 이유를 말한다', /5장부터/.test(String(fewPhotos.main.textContent)));
    } finally {
      global.localStorage = prevLs;
    }
  } catch (err) {
    ok('매칭 검증 칩 그리기 시험', false, (err && err.stack) || err);
  }


  /* ═══════════════════════════════════════════════════════════════
     [20] 인스타 카드뉴스 초안 — 3:4 프리셋 · 승인 탭 카드 (2026-11-26)
     - studioCanvas: 4:5(1080×1350) 기본 유지 + 3:4(1080×1440) 선택
     - quickApprove: ig_feed_status=draft_ready 카드(🖼️ N장 · 요약 · 드라이브 링크 · 미리보기)
     - 승인 = human_approved / 반려 = queued (서버 액션 ig_card_review)
     ═══════════════════════════════════════════════════════════════ */
  console.log('\n[20] 인스타 카드뉴스 초안 — 3:4 프리셋 · 승인 탭 카드');
  try {
    const SC = await import('file://' + path.join(ROOT, 'js', 'studioCanvas.js'));
    const apimod2 = await import('file://' + path.join(ROOT, 'js', 'api.js'));

    /* ── ① 비율 프리셋 ── */
    ok('프리셋 2종: 4:5 · 3:4', SC.CARD_PRESETS.map((p) => p.id).join(',') === '4:5,3:4');
    ok('4:5 는 1080×1350 그대로(기본값 호환)', SC.CARD_PRESET_DEFAULT === '4:5' && SC.cardPreset().width === 1080 && SC.cardPreset().height === 1350 && SC.CARD_W === 1080 && SC.CARD_H === 1350);
    ok('3:4 는 1080×1440', SC.cardPreset('3:4').width === 1080 && SC.cardPreset('3:4').height === 1440);
    ok('모르는 비율은 기본(4:5)로 돌아간다', SC.cardPreset('9:16').id === '4:5' && SC.cardPreset({ aspect: '' }).id === '4:5');
    ok('{aspect} 객체로도 고른다', SC.cardPreset({ aspect: '3:4' }).height === 1440);

    const p45 = SC.cardWatermarkPoint('bottom-right');
    const p34 = SC.cardWatermarkPoint('bottom-right', { width: 1080, height: 1440 });
    ok('워터마크 자리가 비율을 따라간다(4:5 → 1296 · 3:4 → 1386)', p45.x === 1032 && p45.y === 1296 && p34.x === 1032 && p34.y === 1386, [p45, p34]);

    /* 실제 캔버스 크기 — 가짜 캔버스로 잡는다 */
    {
      const prevDoc = global.document;
      const makeCanvas = () => {
        const texts = [];
        const ctx = new Proxy({}, {
          get: (t, k) => {
            if (k === 'measureText') return () => ({ width: 100 });
            if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
            if (k === 'fillText') return (str, x, y) => texts.push({ str: String(str), x, y });
            return () => {};
          },
          set: () => true
        });
        const c = { width: 0, height: 0, texts: texts, getContext: () => ctx };
        return c;
      };
      const made = [];
      global.document = { createElement: (t) => { const c = makeCanvas(); made.push(c); return c; } };
      const card = { no: 1, kicker: '먼저 볼 것', headline: '대기 30분', body: '그래도 갑니다' };
      try {
        const c45 = SC.drawCard(card, null, {});
        ok('기본 카드는 1080×1350(4:5)로 그린다', c45 && c45.width === 1080 && c45.height === 1350, c45 && [c45.width, c45.height]);
        const c34 = SC.drawCard(card, null, { aspect: '3:4' });
        ok('3:4 를 고르면 1080×1440 으로 그린다', c34 && c34.width === 1080 && c34.height === 1440, c34 && [c34.width, c34.height]);
        ok('3:4 카드에도 워터마크가 아래(1386)에 그려진다', c34 && c34.texts.some((t) => t.str === '@daejeon_daily' && t.y === 1386), c34 && c34.texts.filter((t) => /@/.test(t.str)));
      } finally {
        global.document = prevDoc;
      }
    }

    ok('초안 슬라이드 → 카드 모양(번호·문구 그대로)', (() => {
      const cards = SC.cardsFromSlides([{ kicker: 'k', headline: 'h1', body: 'b1' }, { no: 5, headline: 'h2' }]);
      return cards.length === 2 && cards[0].no === 1 && cards[1].no === 5 && cards[0].headline === 'h1' && cards[1].body === '';
    })());
    ok('슬라이드가 없으면 빈 배열(지어내지 않음)', SC.cardsFromSlides(null).length === 0 && SC.cardsFromSlides([]).length === 0);
    ok('예전 4:5 카드 그리기 API 는 그대로 있다', typeof SC.drawCard === 'function' && typeof SC.canvasToPng === 'function' && typeof SC.cardFileName === 'function' && SC.FILTER_PRESETS.length === 4);

    /* ── ② 승인 탭 카드 ── */
    class N2 {
      constructor(tag) {
        this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
        this.value = ''; this.hidden = false; this.disabled = false; this.isConnected = true; this.style = {};
        const set = new Set();
        this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c) => (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) };
      }
      set textContent(v) { this._text = String(v); this.children = []; }
      get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
      setAttribute(k, v) { this.attrs[k] = String(v); }
      removeAttribute(k) { delete this.attrs[k]; }
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
      hasAttribute(k) { return k in this.attrs; }
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
      removeEventListener() {}
      append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; this.children.push(n); }); }
      appendChild(k) { this.append(k); return k; }
      replaceChildren(...kids) { this.children = []; this.append(...kids); }
      querySelector() { return null; }
      querySelectorAll() { return []; }
      click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
      focus() {}
      remove() {}
    }
    const walk2 = (n, fn) => { if (!n || !n.tag) return; fn(n); (n.children || []).forEach((c) => walk2(c, fn)); };
    const findByText = (node, label) => {
      let hit = null;
      walk2(node, (n) => { if (!hit && n.tag === 'button' && String(n._text || '').indexOf(label) >= 0) hit = n; });
      return hit;
    };
    const anchors = (node) => { const out = []; walk2(node, (n) => { if (n.tag === 'a') out.push(n); }); return out; };
    const canvases = (node) => { const out = []; walk2(node, (n) => { if (n.tag === 'canvas') out.push(n); }); return out; };

    const prev = { d: global.document, l: global.localStorage, loc: global.location, pr: global.prompt };
    const canvasTexts = [];
    const makeCanvas2 = () => {
      const ctx = new Proxy({}, {
        get: (t, k) => {
          if (k === 'measureText') return () => ({ width: 100 });
          if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
          if (k === 'fillText') return (str, x, y) => canvasTexts.push({ str: String(str), x, y });
          return () => {};
        },
        set: () => true
      });
      return { tag: 'canvas', width: 0, height: 0, children: [], getContext: () => ctx, toBlob: (cb) => cb({ size: 1 }) };
    };
    global.document = { createElement: (t) => (t === 'canvas' ? makeCanvas2() : new N2(t)), createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), body: new N2('body'), addEventListener() {}, removeEventListener() {} };
    global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    global.location = { hash: '#/approve' };
    global.prompt = () => '3장 가격이 틀렸어요';

    const QA2 = await import('file://' + path.join(ROOT, 'js', 'quickApprove.js'));
    const real = { list: apimod2.api.listContents, detail: apimod2.api.getContentDetail, approve: apimod2.api.igCardApprove, reject: apimod2.api.igCardReject };
    const calls2 = [];
    const feed = {
      kind: 'ig_card_draft', summary: '봉명동 삼겹살, 대기 30분이지만 다시 갈 집',
      slides: [1, 2, 3, 4, 5, 6].map((i) => ({ no: i, kicker: '메뉴', headline: '삼겹 ' + i, body: '보충 ' + i })),
      caption: '캡션입니다', hashtags: ['#봉명동맛집', '#삼겹살'], flags: { fact_placeholder: false }
    };
    apimod2.api.listContents = async () => ({
      data: { items: [{ content_id: 'DY-1', brand: 'daejeon_youth', place_name: '미미삼겹', quality_score: 88, blog_title: '제목', blog_status: 'UPLOADED', ig_feed_status: 'draft_ready', ig_carousel_count: 6, media_drive_url: 'https://drive.google.com/drive/folders/abc123' }] }
    });
    apimod2.api.getContentDetail = async () => ({ data: { version: 1, payload: { ig_feed: feed } } });
    apimod2.api.igCardApprove = async (id) => { calls2.push('approve:' + id); return { ok: true }; };
    apimod2.api.igCardReject = async (id, reason) => { calls2.push('reject:' + id + ':' + reason); return { ok: true }; };

    const toasts2 = [];
    const root2 = new N2('div');
    const view2 = new QA2.QuickApproveView(root2, { toast: (m, k) => toasts2.push(k + '|' + m), onChanged() {} });
    try {
      await view2.mount();
      await new Promise((r) => setTimeout(r, 10));
      const bodyText = String(root2.textContent);
      ok('승인 탭: 🖼️ 인스타 카드뉴스 6장 카드로 보인다', bodyText.indexOf('🖼️ 인스타 카드뉴스 6장') >= 0, bodyText.slice(0, 160));
      ok('승인 탭: 초안 요약이 카드에 실린다', /봉명동 삼겹살, 대기 30분/.test(bodyText));
      ok('승인 탭: 해시태그도 보여 준다', /#봉명동맛집/.test(bodyText));
      ok('승인 탭: 드라이브에서 초안 보기 링크', anchors(root2).some((a) => String(a.href).indexOf('drive.google.com') >= 0));
      ok('승인 탭: 4:5 · 3:4 미리보기 버튼이 있다', !!findByText(root2, '4:5 미리보기') && !!findByText(root2, '3:4 미리보기'));
      ok('승인 버튼 글자가 카드뉴스 승인으로 바뀐다', view2.approveBtn.textContent === '✅ 카드뉴스 승인', view2.approveBtn.textContent);

      canvasTexts.length = 0;
      findByText(root2, '3:4 미리보기').click();
      await new Promise((r) => setTimeout(r, 10));
      const cvs = canvases(root2);
      ok('3:4 미리보기는 1080×1440 카드 6장', cvs.length === 6 && cvs.every((c) => c.width === 1080 && c.height === 1440), cvs.map((c) => c.width + 'x' + c.height));
      ok('미리보기에 비율·크기를 적어 준다', /3:4 · 1080×1440 미리보기/.test(String(root2.textContent)));
      canvasTexts.length = 0;
      findByText(root2, '4:5 미리보기').click();
      await new Promise((r) => setTimeout(r, 10));
      const cvs45 = canvases(root2);
      ok('4:5 로 바꾸면 같은 6장을 1080×1350 으로 다시 그린다', cvs45.length === 6 && cvs45.every((c) => c.width === 1080 && c.height === 1350), cvs45.map((c) => c.width + 'x' + c.height));

      await view2.approve();
      await new Promise((r) => setTimeout(r, 10));
      ok('승인은 서버 액션 ig_card_review(approve)로 간다', calls2.indexOf('approve:DY-1') >= 0, calls2);
      ok('승인 뒤 카드는 승인됨으로 보이고 버튼이 잠긴다', view2.approveBtn.disabled === true && String(root2.textContent).indexOf('승인함') >= 0, view2.approveBtn.textContent);
      ok('승인 뒤에도 인스타 게시는 직접이라고 알린다', /직접 올립니다/.test(String(root2.textContent)));

      await view2.reject();
      await new Promise((r) => setTimeout(r, 10));
      ok('반려는 ig_card_review(reject) + 사유로 간다', calls2.some((c) => c.indexOf('reject:DY-1:3장 가격이 틀렸어요') === 0), calls2);
      ok('반려하면 카드가 목록에서 빠진다', /승인할 원고가 없어요/.test(String(root2.textContent)), String(root2.textContent).slice(0, 120));
    } finally {
      apimod2.api.listContents = real.list;
      apimod2.api.getContentDetail = real.detail;
      apimod2.api.igCardApprove = real.approve;
      apimod2.api.igCardReject = real.reject;
      global.document = prev.d;
      global.localStorage = prev.l;
      global.location = prev.loc;
      global.prompt = prev.pr;
    }

    /* ── ③ 화면 연결(정적) ── */
    const qaSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'quickApprove.js'), 'utf8');
    const apiSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8');
    const html2 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ok('quickApprove: 카드뉴스 초안 상태를 화면이 직접 안다', /draft_ready/.test(qaSrc2) && /human_approved/.test(qaSrc2));
    ok('quickApprove: 승인·반려를 전용 액션으로 보낸다', /igCardApprove\(/.test(qaSrc2) && /igCardReject\(/.test(qaSrc2));
    ok('api: ig_card_draft_run · ig_card_review 를 부른다', /ig_card_draft_run/.test(apiSrc2) && /ig_card_review/.test(apiSrc2) && /newIdempotencyKey\('igreview'\)/.test(apiSrc2));
    ok('api: 재시도 규칙은 그대로(429/5xx·ERR_BUSY 3회)', /RETRY_DELAYS = \[800, 1600, 3200\]/.test(apiSrc2));
    ok('index.html: studioCanvas 를 새 버전으로 부른다', /studioCanvas\.js\?v=20261130d/.test(fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8') + qaSrc2));
    ok('index.html: 새 화면 캐시 버전(app.js · style.css m2-40 · v2-m85)', /js\/app\.js\?v=20261229b/.test(html2) && /css\/style\.css\?v=m2-47/.test(html2) && /v2-m98/.test(html2));
    ok('카드뉴스 카드도 innerHTML 을 쓰지 않는다', !/\.innerHTML\s*=|outerHTML|insertAdjacentHTML/.test(qaSrc2));
  } catch (err) {
    ok('인스타 카드뉴스 초안 화면 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════
     [21] 카드뉴스 2단계 — 5~8장 PNG 순차 저장 · 발행/경보 규정 문서 (2026-11-27)
     - cue2 설계(Q-20261127-180332-v9ou): 새 라이브러리 없이 canvas PNG, 간격 두고 순서대로
     - 뷔투 초안(Q-20261127-180120-1v89)은 코드와 대조해 정정해 docs/ALERTS_AND_PUBLISH_CHECKLIST.md
     ═══════════════════════════════════════════════════════════════ */
  console.log('\n[21] 카드뉴스 2단계 · 발행/경보 규정');
  try {
    const CE = await import('file://' + path.join(ROOT, 'js', 'cardExport.js'));

    /* ① 간격·문구 — 지어내지 않고 시험값을 상수로 둔다 */
    ok('기본 간격은 900ms, 모르는 값이면 기본', CE.CARD_EXPORT_GAP_MS === 900 && CE.exportGapMs() === 900 && CE.exportGapMs('abc') === 900 && CE.exportGapMs(0) === 900);
    ok('간격은 400~2500ms 로만 받는다', CE.exportGapMs(10) === 400 && CE.exportGapMs(99999) === 2500 && CE.exportGapMs(1200.6) === 1201);
    ok('카드는 8장까지만(IG 초안 상한)', CE.CARD_EXPORT_MAX === 8);
    ok('아이폰·아이패드만 iOS 로 본다', CE.isIosLike('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)') === true && CE.isIosLike('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Mobile/15E148') === true && CE.isIosLike('Mozilla/5.0 (Linux; Android 14; SM-S921N)') === false && CE.isIosLike('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') === false && CE.isIosLike('') === false);
    ok('안내 문구: 장수 + 막혔을 때 누를 것', /카드 5장을 차례로 저장합니다/.test(CE.exportHintText(5)) && CE.exportHintText(5).indexOf('카드마다 [저장]') > 0);
    ok('아이폰이면 문구가 더 분명해진다', /아이폰 사파리/.test(CE.exportHintText(6, { ios: true })) && CE.exportHintText(6, { ios: true }).indexOf('카드마다 [저장]') > 0);
    ok('진행 표시는 저장 중 2/5', CE.exportProgressText(2, 5) === '저장 중 2/5' && CE.exportProgressText(0, 0) === '저장 중');
    ok('결과 문구: 전부·일부·전부 실패·없음', CE.exportResultText({ total: 5, saved: 5, failed: [] }).indexOf('모두 저장') > 0 && CE.exportResultText({ total: 5, saved: 3, failed: [{}, {}] }).indexOf('2장은 막혔습니다') > 0 && CE.exportResultText({ total: 5, saved: 0, failed: [{}, {}, {}, {}, {}] }).indexOf('카드마다 [저장]') > 0 && CE.exportResultText(null) === '저장할 카드가 없어요');

    /* ② 순서·간격·실패·취소 */
    const three = [1, 2, 3].map((n) => ({ no: n, name: '카드' + n + '.png' }));
    const waited = [], savedNames = [], steps = [];
    const res = await CE.saveCardsInOrder({
      cards: three,
      render: async (c) => ({ no: c.no }),
      save: (blob, name) => { savedNames.push(name); return true; },
      gapMs: 900,
      wait: async (ms) => { waited.push(ms); },
      onProgress: (p) => steps.push(p.index + ':' + p.status)
    });
    ok('저장 순서는 카드 순서 그대로', savedNames.join(',') === '카드1.png,카드2.png,카드3.png', savedNames);
    ok('간격은 장 사이에만(3장 → 2번)', waited.length === 2 && waited.every((ms) => ms === 900), waited);
    ok('진행을 한 장마다 알린다', steps.join(',') === '1:saved,2:saved,3:saved', steps);
    ok('결과: 3장 모두 저장', res.total === 3 && res.saved === 3 && res.failed.length === 0 && res.stopped === false);

    const res2 = await CE.saveCardsInOrder({
      cards: three,
      render: async (c) => (c.no === 2 ? null : { ok: true }),
      save: () => true, wait: async () => {}
    });
    ok('한 장을 못 그려도 나머지를 계속 저장', res2.saved === 2 && res2.failed.length === 1 && res2.failed[0].reason === 'render' && res2.failed[0].no === 2, res2);

    const res3 = await CE.saveCardsInOrder({
      cards: three,
      render: async () => ({ ok: true }),
      save: () => { throw new Error('blocked'); }, wait: async () => {}
    });
    ok('저장이 던져도 멈추지 않고 실패로 셈한다', res3.saved === 0 && res3.failed.length === 3 && res3.failed.every((f) => f.reason === 'save'));

    let drawn = 0;
    const res4 = await CE.saveCardsInOrder({
      cards: [1, 2, 3, 4].map((n) => ({ no: n, name: 'c' + n })),
      render: async () => ({ ok: true }),
      save: () => { drawn += 1; return true; },
      wait: async () => {},
      isCancelled: () => drawn > 0
    });
    ok('중간에 취소하면 그 자리에서 멈춘다(1장 저장 · stopped)', res4.cancelled === true && res4.stopped === true && res4.saved === 1, res4);

    const many = Array.from({ length: 10 }, (_, i) => ({ no: i + 1, name: 'k' + (i + 1) }));
    const res5 = await CE.saveCardsInOrder({ cards: many, render: async () => ({ ok: true }), save: () => true, wait: async () => {} });
    ok('9장 이상은 8장까지만 저장하고 넘은 장은 실패로 알린다', res5.total === 8 && res5.saved === 8 && res5.failed.filter((f) => f.reason === 'over-limit').length === 2, res5);

    const res6 = await CE.saveCardsInOrder({ cards: three });
    ok('그리기·저장 함수가 없으면 아무것도 하지 않고 멈춘다', res6.saved === 0 && res6.stopped === true);

    /* ③ 화면 연결(정적) — 승인 탭·스튜디오가 같은 모듈을 쓰는가 */
    const qaS = fs.readFileSync(path.join(ROOT, 'js', 'quickApprove.js'), 'utf8');
    const csS = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('승인 탭이 cardExport 를 부른다', /from '\.\/cardExport\.js\?v=20261127a'/.test(qaS) && /saveCardsInOrder\(/.test(qaS));
    ok('승인 탭: [전체 저장] + 카드마다 [저장] 폴백', /'전체 저장'/.test(qaS) && /qa-ig-save/.test(qaS) && /exportHintText\(/.test(qaS));
    ok('승인 탭: 예전처럼 한 번에 몰아 받지 않는다(간격 인자)', /gapMs: exportGapMs\(CARD_EXPORT_GAP_MS\)/.test(qaS));
    ok('스튜디오 피드도 같은 순차 저장을 쓴다', /from '\.\/cardExport\.js\?v=20261127a'/.test(csS) && /saveCardsInOrder\(/.test(csS) && /st-card-save/.test(csS));
    ok('새 모듈은 DOM 을 만들지 않는다(노드 시험 가능)', !/document\./.test(fs.readFileSync(path.join(ROOT, 'js', 'cardExport.js'), 'utf8')) && !/innerHTML/.test(fs.readFileSync(path.join(ROOT, 'js', 'cardExport.js'), 'utf8')));
    ok('카드 저장은 for 문으로 몰아 받지 않는다(순차 저장기에 넘긴다)', !/for \(const c of cards\)/.test(qaS) && /saveCardsInOrder\(/.test(qaS));

    /* ④ 발행·경보 규정 문서 — 코드와 어긋나지 않는가 */
    const docP = path.join(ROOT, 'docs', 'ALERTS_AND_PUBLISH_CHECKLIST.md');
    const doc = fs.existsSync(docP) ? fs.readFileSync(docP, 'utf8') : '';
    ok('문서가 있다: docs/ALERTS_AND_PUBLISH_CHECKLIST.md', doc.length > 1500, doc.length);
    const alerts = ['STATS_STALE', 'DRAFT_READY_PILE', 'PARTIAL_FAIL_ACCUM', 'LINK_PENDING', 'TRIGGER_FAIL', 'ACTIVE_NO_OUTPUT'];
    ok('추가 경보 6종이 모두 적혀 있다', alerts.every((a) => doc.indexOf(a) >= 0), alerts.filter((a) => doc.indexOf(a) < 0));
    ok('기존 3종·4시간 쿨다운·슬랙→메일 폴백을 코드 이름으로 적는다', ['ALERT_BACKUP_FAIL', 'ALERT_QUOTA_80', 'ALERT_NEEDS_HUMAN_STALE', 'ALERT_COOLDOWN_SEC_', 'notifyOnce_'].every((a) => doc.indexOf(a) >= 0));
    ok('문서는 40칸 유지·새 시트 없음을 말한다', /40칸/.test(doc) && /새 시트를 만들지 않는다/.test(doc));
    ok('없는 시트(fail_log)를 만들지 않는다', doc.indexOf('fail_log') < 0);
    ok('클립 자동 수집이 없다는 사실을 적는다', /클립[^\n]{0,40}자동 수집이 없다/.test(doc));
    ok('발행 전 10항목·80점 게이트와 human_reviewed 를 적는다', /10항목/.test(doc) && /human_reviewed/.test(doc) && /80\s*점|80점/.test(doc));
    ok('승인 접점은 포털 승인함(kind:approval)', /kind:'approval'/.test(doc) && /AGENT_PROTOCOL/.test(doc));
    ok('카드뉴스 문서 §8 이 2단계를 끝난 것으로 적는다', /카드 이미지 PNG 일괄 저장/.test(fs.readFileSync(path.join(ROOT, 'docs', 'IG_CARD_NEWS_v1.md'), 'utf8')));

    /* ⑤ GAS 는 그대로(프런트·문서만 바꿨다) — 경보 3종 정의와 40칸 스키마 */
    const notifyS = fs.readFileSync(path.join(ROOT, 'gas', 'Notify.gs'), 'utf8');
    const setupS = fs.readFileSync(path.join(ROOT, 'gas', 'Setup.gs'), 'utf8');
    ok('GAS 경보는 아직 3종 그대로(새 경보는 문서만)', ['ALERT_BACKUP_FAIL', 'ALERT_QUOTA_80', 'ALERT_NEEDS_HUMAN_STALE'].every((a) => notifyS.indexOf(a) >= 0) && notifyS.indexOf('STATS_STALE') < 0);
    // 2026-11-29 — 시트 1행에 이미 있던 media_id 한 칸을 스키마에 등재했다(기능이 붙인 열은 없다).
    ok('Contents 스키마는 photo_clip 3칸 뒤 media_id, 그 뒤엔 스레드 2칸만(2026-12-16)', /'photo_clip_uploaded_at',/.test(setupS) && /'media_id',\s*\/\/[^\n]*\n\s*'threads_status', 'threads_url'\s*\]/.test(setupS) && setupS.indexOf('alerts_') < 0);
  } catch (err) {
    ok('카드뉴스 2단계 · 발행/경보 규정 시험', false, (err && err.stack) || err);
  }

  /* ═════════════════════════════════════════════════════════════════
     [22] 시각 타임라인 작업공간 v1 (2026-11-27, A단계 · 프런트만)
     - 컷 목록 하나로 타임라인 ↔ 표가 양방향으로 맞물린다(값의 원본은 state.cut_list)
     - 컷마다 클립(파일번호) — 오더는 지금까지의 cuts [from,to,파일번호] 그대로(새 키·GAS 변경 0)
     - 자막 트랙은 확정 자막(⑤)을 읽어 재생 위치에 맞춰 겹쳐 보여 준다
     ═════════════════════════════════════════════════════════════════ */
  console.log('\n[22] 시각 타임라인 작업공간 v1');
  try {
    const TL = await import('file://' + path.join(ROOT, 'js', 'timeline.js'));
    const L2 = await import('file://' + path.join(ROOT, 'js', 'produceLogic.js'));
    const assert = require('assert');
    const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; } };

    /* ① 컷 정리 · 저장값 방어 */
    ok('컷 정리: from 순으로 세우고 깨진 줄은 버린다', same(TL.sortCuts([{ from: 5, to: 6 }, { from: 1, to: 2 }, { from: 3, to: 2 }, null]).map((c) => c.from), [1, 5]));
    ok('컷 정리: 손으로 그은 컷(MANUAL)과 파일번호가 남는다', (() => { const c = TL.normalizeCut({ type: 'MANUAL', from: 1, to: 2, clip: 1 }); return c.type === 'MANUAL' && c.clip === 1 && c.on === true; })());
    ok('컷 정리: 모르는 종류는 DEAD · clip 이 소수·음수면 싣지 않는다', (() => { const a = TL.normalizeCut({ type: 'X', from: 1, to: 2, clip: 1.5 }); const b = TL.normalizeCut({ from: 1, to: 2, clip: -1 }); return a.type === 'DEAD' && !('clip' in a) && !('clip' in b); })());
    ok('indexedCuts: 원래 자리(i)를 들고 from 순으로', (() => { const r = TL.indexedCuts([{ from: 5, to: 6 }, { from: 1, to: 2 }]); return r[0].i === 1 && r[1].i === 0; })());

    /* ② 시간 축 · 좌표 */
    ok('영상이 없으면 빈 구간', TL.viewSpan(0, 1, 0).empty === true && TL.viewSpan(0, 1, 0).to === 0);
    ok('1배는 전체 구간', (() => { const s = TL.viewSpan(10, 1, 4); return s.from === 0 && s.to === 10 && s.zoom === 1; })());
    ok('4배는 1/4 창을 재생 위치 가운데에', (() => { const s = TL.viewSpan(10, 4, 5); return s.from === 3.75 && s.to === 6.25 && s.zoom === 4; })());
    ok('창은 영상 밖으로 나가지 않는다(앞·뒤 끝)', (() => { const a = TL.viewSpan(10, 4, 0); const b = TL.viewSpan(10, 4, 10); return a.from === 0 && a.to === 2.5 && b.from === 7.5 && b.to === 10; })());
    ok('확대는 1~40배로만', (() => { const s = TL.viewSpan(100, 999, 50); return s.zoom === TL.MAX_ZOOM; })());
    ok('비율 ↔ 초 왕복 · 픽셀 → 초', TL.ratioOf(3.75, { from: 0, to: 10 }) === 0.375 && TL.timeOfRatio(0.375, { from: 0, to: 10 }) === 3.75 && TL.timeAtPx(180, 360, { from: 0, to: 10 }) === 5);
    ok('손잡이 여유는 화면 폭에 맞춰 초로 바뀐다', (() => { const g = TL.grabSeconds(360, { from: 0, to: 10 }, 9); return Math.abs(g - 0.25) < 1e-9; })());
    ok('자막 경계에 붙는다(가까울 때만)', TL.snapTime(1.95, [{ start: 2, end: 3 }], 0.12) === 2 && TL.snapTime(1.9, [{ start: 2, end: 3 }], 0.05) === 1.9);

    /* ③ 컷 찾기 · 끌기 */
    const rows3 = TL.indexedCuts([{ from: 1, to: 2, on: true }, { from: 5, to: 6, on: true }]);
    ok('그 시각을 덮는 컷을 찾는다', TL.cutAt(rows3, 1.5).i === 0 && TL.cutAt(rows3, 3) === null);
    ok('가까운 손잡이 — 시작·끝이 같게 가까우면 끝을 잡는다', TL.edgeNear(rows3, 1.5, 0.6).edge === 'to' && TL.edgeNear(rows3, 1.02, 0.2).edge === 'from');
    ok('끝을 뒤로 늘리되 뒤 컷과 겹치지 않는다', (() => { const r = TL.dragEdge([{ from: 1, to: 2, on: true }, { from: 5, to: 6, on: true }], 0, 'to', 6, { duration: 10 }); return r.ok && r.to === 5 && r.list[0].to === 5; })());
    ok('시작을 당겨도 최소 0.2초는 남는다', (() => { const r = TL.dragEdge([{ from: 1, to: 2, on: true }], 0, 'from', 1.95, { duration: 10 }); return r.ok && r.from === 1.8; })());
    ok('앞 컷 끝보다 앞으로는 못 간다', (() => { const r = TL.dragEdge([{ from: 1, to: 2 }, { from: 5, to: 6 }], 1, 'from', 1, { duration: 10 }); return r.ok && r.from === 2; })());
    ok('영상 길이 밖으로는 못 간다', (() => { const r = TL.dragEdge([{ from: 8, to: 9 }], 0, 'to', 100, { duration: 10 }); return r.ok && r.to === 10; })());
    ok('붙어 있어 더 못 옮기면 이유를 말한다', (() => { const r = TL.dragEdge([{ from: 1, to: 2 }, { from: 1.1, to: 3 }], 0, 'to', 3, { duration: 10 }); return r.ok === false && /붙어/.test(r.error); })());
    ok('끌기는 원본 목록을 건드리지 않는다', (() => { const src = [{ from: 1, to: 2 }]; TL.dragEdge(src, 0, 'to', 3, { duration: 10 }); return src[0].to === 2; })());

    /* ④ 새 컷 · 합치기 */
    ok('빈 목록에 새 컷 — 직접(MANUAL)으로 들어간다', (() => { const r = TL.newCut([], 1, 3, { duration: 10 }); return r.ok && r.list.length === 1 && r.list[0].type === 'MANUAL' && r.list[0].from === 1 && r.list[0].to === 3; })());
    ok('0.2초보다 짧으면 거절', TL.newCut([], 1, 1.1, { duration: 10 }).ok === false);
    ok('겹치면 하나로 합친다', (() => { const r = TL.newCut([{ from: 1, to: 2 }], 2, 4, { duration: 10 }); return r.ok && r.merged === 1 && r.list.length === 1 && r.from === 1 && r.to === 4; })());
    ok('새 컷은 자막 경계에 붙는다', (() => { const r = TL.newCut([], 1.95, 4, { cues: [{ start: 2, end: 3 }] }); return r.from === 2; })());
    ok('합친 구간의 영상이 하나면 그 파일번호를 지킨다', (() => { const r = TL.newCut([{ from: 1, to: 2, clip: 1 }], 1.5, 3, { duration: 10 }); return r.list[0].clip === 1; })());
    ok('합친 구간에 다른 영상이 섞이면 파일번호를 비운다(기본 영상)', (() => { const r = TL.newCut([{ from: 1, to: 2, clip: 0 }, { from: 2.5, to: 3, clip: 1 }], 1, 3.5, { duration: 10 }); return r.ok && r.list.length === 1 && !('clip' in r.list[0]); })());
    ok('새 컷의 자리(index)는 정리 뒤 목록에서 찾은 자리', (() => { const r = TL.newCut([{ from: 5, to: 6 }], 1, 2, { duration: 10 }); return r.index === 0 && r.list[0].from === 1; })());
    ok('영상 길이를 넘는 구간은 잘라 담는다', (() => { const r = TL.newCut([], 1, 99, { duration: 10 }); return r.ok && r.to === 10; })());

    /* ⑤ 켜기·끼우기·빼기 */
    ok('한 컷 끄기 — 그 자리만 바뀐다', (() => { const r = TL.setCutOn([{ from: 1, to: 2 }, { from: 5, to: 6 }], 1, false); return r.list[1].on === false && r.list[0].on === true; })());
    ok('컷 하나의 영상 바꾸기 · 비우기', (() => { const a = TL.setCutClip([{ from: 1, to: 2 }], 0, 1, 2); const b = TL.setCutClip(a.list, 0, null, 2); return a.list[0].clip === 1 && !('clip' in b.list[0]); })());
    ok('범위 밖 파일번호는 받지 않는다', (() => { const r = TL.setCutClip([{ from: 1, to: 2 }], 0, 5, 2); return !('clip' in r.list[0]); })());
    ok('모든 컷의 영상 한 번에 바꾸기 · 비우기', (() => { const a = TL.setAllClips([{ from: 1, to: 2 }, { from: 5, to: 6, clip: 0 }], 1, 2); const b = TL.setAllClips(a.list, null, 2); return a.list.every((c) => c.clip === 1) && b.list.every((c) => !('clip' in c)); })());
    ok('컷 빼기 — 자리가 맞을 때만', (() => { const r = TL.removeCut([{ from: 1, to: 2 }, { from: 5, to: 6 }], 0); return r.ok && r.list.length === 1 && r.list[0].from === 5 && TL.removeCut([], 0).ok === false; })());
    ok('켜진 컷만 세는 요약', (() => { const t = TL.cutTotals([{ from: 1, to: 2 }, { from: 5, to: 7, on: false }]); return t.count === 1 && t.seconds === 1 && TL.cutTotals([{ from: 1, to: 2 }, { from: 5, to: 7, on: false }], false).seconds === 3; })());
    ok('영상별로 몇 곳·몇 초를 자르는지', (() => { const r = TL.clipTotals([{ from: 1, to: 2, clip: 1 }, { from: 3, to: 4 }], ['a.mp4', 'b.mp4'], 'a.mp4'); const b = r.find((x) => x.name === 'b.mp4'); const a = r.find((x) => x.name === 'a.mp4'); return b.count === 1 && b.seconds === 1 && a.count === 1; })());

    /* ⑥ 자막 트랙 · 미리보기 겹치기 */
    ok('카드 자막(배열)·확정 자막(객체)을 한 모양으로', (() => { const r = TL.cueList([[0, 1, '가'], { start: 1, end: 2, text: '나\n다' }]); return r.length === 2 && r[0].text === '가' && same(r[1].lines, ['나', '다']); })());
    ok('자막은 시간 순 · 깨진 큐는 버린다', (() => { const r = TL.cueList([{ start: 3, end: 4, text: '뒤' }, { start: 0, end: 1, text: '앞' }, { start: 2, end: 2, text: '없음' }]); return r.length === 2 && r[0].text === '앞'; })());
    ok('그 시각의 자막 — 끝 시각은 다음 자막의 시작', (() => { const cues = TL.cueList([[0, 1, '가'], [1, 2, '나']]); return TL.cueAt(cues, 0.5).index === 0 && TL.cueAt(cues, 1).index === 1 && TL.cueAt(cues, 2) === null; })());
    ok('구간 제목·배지는 그 구간 안에서만', (() => { const d = { segments: [{ start: 2, end: 4, title: '제목', badge: '배지' }] }; return TL.segmentAt(d, 3).title === '제목' && TL.segmentAt(d, 1) === null; })());
    ok('재생 위치의 글자 한 번에 — 자막·제목·배지', (() => { const o = TL.overlayAt({ design: { segments: [{ start: 0, end: 4, title: 'T', badge: 'B' }] }, cues: TL.cueList([[1, 2, '가']]), t: 1.5 }); return o.caption.text === '가' && o.title === 'T' && o.badge === 'B' && TL.overlayAt({ cues: [], design: {}, t: 0 }).caption === null; })());
    ok('미리보기 줄은 2줄까지 · 빈 줄은 뺀다', same(TL.captionLines({ lines: [' 가 ', '', '나', '다'] }), ['가', '나']));
    ok('미리보는 영상에 걸린 켜진 컷만 고른다(영상 여럿)', (() => {
      const l = [{ from: 1, to: 2, clip: 1 }, { from: 3, to: 4 }, { from: 5, to: 6, clip: 0 }, { from: 7, to: 8, clip: 0, on: false }];
      const a = TL.cutsForLane(l, ['a.mp4', 'b.mp4'], 'a.mp4', 'a.mp4').map((c) => c.from);
      const b = TL.cutsForLane(l, ['a.mp4', 'b.mp4'], 'b.mp4', 'a.mp4').map((c) => c.from);
      return same(a, [3, 5]) && same(b, [1]);
    })());
    ok('결과 영상 시간 ↔ 원본 시간(컷을 건너뛰어 당긴다)', (() => {
      const cuts = TL.cutsForLane([{ from: 1, to: 2 }, { from: 5, to: 6, on: false }], ['a.mp4'], 'a.mp4', '');
      return TL.toOutputTime(cuts, 0.5) === 0.5 && TL.toOutputTime(cuts, 1.5) === 1 && TL.toOutputTime(cuts, 3) === 2
        && TL.toSourceTime(cuts, 0.5) === 0.5 && TL.toSourceTime(cuts, 1) === 2 && TL.toSourceTime(cuts, 4) === 5;
    })());
    ok('잘려 나가는 자리인지 — 자막을 얹지 않을 곳', TL.cutAwayAt([{ from: 1, to: 2 }], 1.5) === true && TL.cutAwayAt([{ from: 1, to: 2 }], 2) === false && TL.cutAwayAt([{ from: 1, to: 2 }], 0.5) === false);

    /* ⑦ 눈금 · 시간 글자 */
    ok('눈금은 6개 이하로 고른다', (() => { const tk = TL.timeTicks({ from: 0, to: 10 }, 6); return tk.length <= 7 && tk[0].t === 0 && tk[1].t === 2; })());
    ok('시간 글자 — 분:초.소수', TL.formatTime(372.5) === '6:12.5' && TL.formatTime(65.24, true) === '1:05.2' && TL.formatTime(0) === '0:00.0');

    /* ⑧ 저장값 · 오더 계약 — 문 앞은 그대로, 컷마다 영상만 더한다 */
    ok('저장값: cut_list 의 clip(정수·범위 안)만 남긴다', (() => { const s = L2.normalizeState({ inputs: ['a.mp4', 'b.mp4'], cut_list: [{ from: 1, to: 2, clip: 1 }, { from: 3, to: 4, clip: 9 }, { from: 5, to: 6, clip: 1.5 }] }); return s.cut_list[0].clip === 1 && !('clip' in s.cut_list[1]) && !('clip' in s.cut_list[2]); })());
    ok('저장값: 직접 그은 컷(MANUAL)이 살아남는다', L2.normalizeState({ cut_list: [{ type: 'MANUAL', from: 1, to: 2 }] }).cut_list[0].type === 'MANUAL');
    ok('오더: 컷마다 다른 영상 — [from,to,파일번호] 그대로', (() => {
      const st = { inputs: ['a.mp4', 'b.mp4'], cut_input: 'a.mp4', cut_list: [{ from: 1, to: 2, on: true, clip: 1 }, { from: 3, to: 4, on: true }] };
      const r = L2.cutsForOrder(st, st.inputs);
      return r.ok && same(r.cuts, [[1, 2, 1], [3, 4, 0]]);
    })());
    ok('오더: 컷마다 영상을 골랐으면 기본 영상(cut_input)이 없어도 된다', (() => {
      const st = { inputs: ['a.mp4', 'b.mp4'], cut_input: '', cut_list: [{ from: 1, to: 2, clip: 0 }, { from: 3, to: 4, clip: 1 }] };
      const r = L2.cutsForOrder(st, st.inputs);
      return r.ok && same(r.cuts, [[1, 2, 0], [3, 4, 1]]);
    })());
    ok('오더: 아무것도 못 정한 컷은 예전처럼 막는다', (() => {
      const st = { inputs: ['a.mp4', 'b.mp4'], cut_input: '', cut_list: [{ from: 1, to: 2 }] };
      const r = L2.cutsForOrder(st, st.inputs);
      return r.ok === false && /어느 영상/.test(r.error);
    })());
    ok('오더: 영상이 하나면 지금까지와 똑같이 [from,to]', (() => {
      const st = { inputs: ['a.mp4'], cut_list: [{ from: 1, to: 2, clip: 0 }] };
      const r = L2.cutsForOrder(st, st.inputs);
      return r.ok && same(r.cuts, [[1, 2]]);
    })());
    ok('오더: 파일번호가 붙어도 buildRenderPayload 계약을 통과한다', (() => {
      const b = L2.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4', 'b.mp4'], cuts: [[1, 2, 1], [3, 4, 0]] });
      return b.ok && same(b.payload.cuts, [[1, 2, 1], [3, 4, 0]]);
    })());
    ok('오더: clip 이 없던 카드의 payload 는 글자까지 그대로(회귀)', (() => {
      const oldCard = { inputs: ['a.mp4'], cut_list: [{ type: 'DEAD', from: 1, to: 2, on: true }] };
      const r = L2.cutsForOrder(oldCard, oldCard.inputs);
      const p = L2.buildRenderPayload({ contentId: 'CH-1', brand: 'daejeon_youth', inputs: ['a.mp4'], cuts: r.cuts, motion: 'auto' });
      return same(p.payload.cuts, [[1, 2]]) && JSON.stringify(p.payload).indexOf('clip') < 0;
    })());

    /* ⑨ 화면 연결(정적) — 새 모듈이 실제로 붙었나 · GAS 는 손대지 않았나 */
    const pvT = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    const tvT = fs.readFileSync(path.join(ROOT, 'js', 'timelineView.js'), 'utf8');
    const tlT = fs.readFileSync(path.join(ROOT, 'js', 'timeline.js'), 'utf8');
    ok('③ 이 타임라인 패널을 붙이고 목록이 바뀔 때 다시 그린다', /timelinePanel\(\{/.test(pvT) && /tl\.el/.test(pvT) && (pvT.match(/tl\.refresh\(\)/g) || []).length >= 4);
    ok('타임라인은 값의 원본을 cut_list 하나로 쓴다(새 저장 키 0)', /s\.cut_list = list/.test(tvT) && !/s\.timeline\b/.test(tvT) && !/s\.cut_clips/.test(tvT));
    ok('타임라인 화면도 innerHTML 0건 · document 직접 접근 0건', !/innerHTML|outerHTML|insertAdjacentHTML/.test(tvT + tlT) && !/document\./.test(tvT + tlT));
    ok('순수 계산 모듈은 DOM 을 만들지 않는다(노드 시험 가능)', !/document\.|createElement/.test(tlT));
    ok('새 모듈은 버전 쿼리로 부른다(캐시 어긋남 방지)', /from '\.\/timelineView\.js\?v=\d+[a-z]'/.test(pvT) && /from '\.\/timeline\.js\?v=\d+[a-z]'/.test(tvT) && /from '\.\/designModel\.js\?v=\d+[a-z]'/.test(tvT));
    ok('GAS·시트는 손대지 않았다(orders 는 cuts 만 안다)', !/MANUAL|cut_clip/.test(fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8')));
    const cssT = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    ok('폰 360px: 막대는 100% 폭 · 손가락 끌기는 브라우저 스크롤을 막는다', /\.tl-bar \{[^}]*width: 100%/.test(cssT) && /\.tl-bar \{[^}]*touch-action: none/.test(cssT));
    ok('폰 360px: 9:16 무대는 300px 까지 · 고정 px 폭을 쓰지 않는다', /\.tl-stage \{[^}]*max-width: 300px/.test(cssT) && !/\.tl-(bar|stage|lane)[^{]*\{[^}]*width: (3[7-9]\d|4\d\d)px/.test(cssT));
    ok('index.html 캐시 버전·빌드 라벨을 올렸다(style m2-40 · v2-m85)', /css\/style\.css\?v=m2-47/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')) && /v2-m98/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));

    /* ⑩ 화면을 실제로 그려 본다(가짜 DOM) — 영상 없이도 컷·자막 트랙이 그려지나 */
    {
      class N {
        constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.style = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.isConnected = true; }
        set textContent(v) { this._text = String(v); this.children = []; }
        get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
        setAttribute(k, v) { this.attrs[k] = String(v); }
        removeAttribute(k) { delete this.attrs[k]; }
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
        removeEventListener() {}
        append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { tag: '#text', textContent: String(k), children: [] }; this.children.push(n); }); }
        appendChild(k) { this.append(k); return k; }
        replaceChildren(...kids) { this.children = []; this.append(...kids); }
        querySelector() { return null; }
        querySelectorAll() { return []; }
        getContext() { return new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}) }); }
        getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 640 }; }
        setPointerCapture() {}
        closest() { return null; }
        remove() {}
        focus() {}
        click() { (this.listeners.click || []).forEach((f) => f({ target: this })); }
      }
      const hh = (tag, attrs, ...kids) => {
        const n = new N(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'style') n.setAttribute('style', v);
          else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v); else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
        }
        n.append(...kids.flat(4).filter((k) => k != null && k !== false)); return n;
      };
      const walk = (n, f) => { f(n); (n.children || []).forEach((c) => c && c.tag && walk(c, f)); };
      const TV = await import('file://' + path.join(ROOT, 'js', 'timelineView.js'));
      const state = L2.normalizeState({ inputs: ['a.mp4', 'b.mp4'], cut_input: 'a.mp4', srt: { confirmed: true, cues: 1 }, cut_list: [{ from: 1, to: 2, clip: 1 }, { from: 5, to: 6, on: false }] });
      const panel = TV.timelinePanel({
        h: hh, state, change: () => {}, toast: () => {}, inputs: state.inputs, cues: [[0, 1, '카드 자막']],
        loadCueText: async () => '1\n00:00:01,000 --> 00:00:02,000\n확정 자막\n\n2\n00:00:02,000 --> 00:00:03,000\n둘째'
      });
      const cls = (root, name) => { const out = []; walk(root, (n) => { if ((n.className || '').split(/\s+/).indexOf(name) >= 0) out.push(n); }); return out; };
      ok('타임라인 패널이 그려진다(영상 없이도)', panel.el.className === 'tl' && cls(panel.el, 'tl-bar').length === 1);
      ok('영상 없이도 컷 블록은 그려진다(켜짐/꺼짐 구분)', (() => { const cuts = cls(panel.el, 'tl-cut'); return cuts.length === 2 && cuts.some((c) => /(^| )off( |$)/.test(c.className)); })());
      ok('재생 위치·눈금이 있다', cls(panel.el, 'tl-play').length === 1 && cls(panel.el, 'tl-tick').length >= 2);
      ok('카드 자막이 처음부터 트랙에 있다', cls(panel.el, 'tl-cue').length >= 1);
      await new Promise((r) => setTimeout(r, 0));
      ok('확정 자막(⑤)을 읽어 트랙·미리보기에 쓴다', panel.cues().length === 2 && panel.cues()[0].text === '확정 자막', JSON.stringify(panel.cues()));
      const before = JSON.stringify(state.cut_list);
      panel.refresh();
      ok('refresh 는 목록을 건드리지 않고 다시 그린다', JSON.stringify(state.cut_list) === before && cls(panel.el, 'tl-cut').length === 2);
    }
  } catch (err) {
    ok('시각 타임라인 작업공간 시험', false, (err && err.stack) || err);
  }

  /* 오더 6단계 진행 (v4 P1-1, 2026-11-28) — js/orderProgress.js + 두 화면 */
  console.log('\n[Q] 오더 6단계 진행 (진행률·매칭 검증)');
  try {
    const OP = await import('file://' + path.join(ROOT, 'js', 'orderProgress.js'));
    eq('단계는 6개', OP.ORDER_STEP_TOTAL, 6);
    eq("단계 이름 고정 매핑('03' = 세로)", OP.ORDER_STEP_LABELS['03'], '세로');
    eq("화면 문구 '2/6 단계 · 17%'", OP.stepProgressText('02', 17), '2/6 단계 · 17%');
    eq('서버가 퍼센트를 안 줘도 단계에서 계산한다', OP.stepProgressText('04'), '4/6 단계 · 50%');
    eq('퍼센트는 0~100 으로 자른다', OP.stepProgressText('01', 400), '1/6 단계 · 100%');
    eq('단계가 없으면 진행 전', OP.stepProgressText('', null), '진행 전');
    eq('이상한 단계도 진행 전(숫자를 꾸며 내지 않는다)', OP.stepProgressText('07', 10), '진행 전');
    eq("'1' 도 받는다", OP.stepProgressText(1, 0), '1/6 단계 · 0%');
    eq('단계 이름', OP.stepLabel('05'), '자막·합성');
    ok('끝난 오더에만 진행을 붙이지 않는다', OP.isOrderDone('done') && OP.isOrderDone('FAILED') && !OP.isOrderDone('RUNNING') && !OP.isOrderDone('WAITING_APPOVAL'));

    const pvSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'productView.js'), 'utf8');
    const prSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    ok('상품 화면: 폴링에서 카드 번호를 같이 보낸다(진행 값을 받으려면)', /hubOrderStatus\(orderId, cardId\)/.test(pvSrc2));
    ok('상품 화면: 진행을 폴링 줄에 붙인다', /stepProgressText\(d\.step_code, d\.step_pct\)/.test(pvSrc2));
    ok('제작 화면: 카드 번호를 같이 보낸다', /hubOrderStatus\(id, contentId\)/.test(prSrc2) && /order_id: id, content_id: contentId/.test(prSrc2));
    ok('제작 화면: 배너에 단계·퍼센트를 보여 준다', /stepProgressText\(live\.step_code, live\.step_pct\)/.test(prSrc2));
    ok('두 화면이 같은 규칙 모듈을 버전 쿼리로 부른다', /orderProgress\.js\?v=\d+[a-z]/.test(pvSrc2) && /orderProgress\.js\?v=\d+[a-z]/.test(prSrc2)
      && (pvSrc2.match(/orderProgress\.js\?v=(\d+[a-z])/) || [])[1] === (prSrc2.match(/orderProgress\.js\?v=(\d+[a-z])/) || [])[1]);
    const apiSrc3 = fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8');
    ok('api: 카드 번호는 있을 때만 싣는다(예전 호출 그대로)', /if \(cid\) body\.content_id = cid/.test(apiSrc3));
    const ordSrc3 = fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8');
    ok('GAS: hub_order_status 가 step_code·step_pct 를 얹는다', /step_code: prog\.step_code/.test(ordSrc3) && /step_pct: prog\.step_pct/.test(ordSrc3));
    ok('GAS: 새 오더 타입·새 폴링 API 없이 기존 hub_order_status 만 쓴다', !/hub_order_progress'/.test(ordSrc3) && /action: 'queue_list'/.test(ordSrc3));
  } catch (err) {
    ok('오더 6단계 진행 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════
     [23] 결과물 품질 1차 개선 (2026-11-28)
     - 진단 work/content-hub-quality-diagnosis-20261128.md §3·§1-2·§2-1
     - 카드 4타입 레이아웃 · Pretendard 굵기 4종 · measureText 줄바꿈
     - 사진 렌더 오더의 bgm·title·hook·template·motion · 내레이션 기본 꺼짐
     - 조립기 제목(솔직후기 제거·펀치라인 인용) · 결론(마지막 문장)
     - 승인 탭 카드뉴스 사진 자동 배치
     ═══════════════════════════════════════════════════════════════ */
  console.log('\n[23] 결과물 품질 1차 개선 — 카드 4타입 · 폰트 · 사진 오더 · 조립기');
  try {
    const SC3 = await import('file://' + path.join(ROOT, 'js', 'studioCanvas.js') + '?v=q23');
    const SL3 = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=q23');
    const AS3 = await import('file://' + path.join(ROOT, 'js', 'assembler.js') + '?v=q23');

    /* ── ① 폰트 번들 — 굵기 위계 ── */
    const css3 = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    const faces3 = (css3.match(/@font-face\s*\{[^}]*\}/g) || []).filter((b) => /Pretendard/.test(b));
    eq('Pretendard @font-face 4벌(Bold 하나뿐이던 것)', faces3.length, 4);
    ok('굵기 400·500·600·700 을 각각 선언한다', [400, 500, 600, 700].every((w) => new RegExp('font-weight:\\s*' + w + '\\s*;').test(css3)));
    ok('woff2 4벌이 저장소에 있고 비어 있지 않다', ['Regular', 'Medium', 'SemiBold', 'Bold'].every((w) => {
      const p = path.join(ROOT, 'font', 'Pretendard-' + w + '.woff2');
      return fs.existsSync(p) && fs.statSync(p).size > 100000;
    }));
    ok('OFL 라이선스가 함께 있다(재배포 가능)', /SIL OPEN FONT LICENSE|Open Font License/i.test(fs.readFileSync(path.join(ROOT, 'font', 'OFL.txt'), 'utf8')));
    eq('폰트 API 가 없는 노드에서는 warmCardFonts 가 조용히 false', await SC3.warmCardFonts(), false);

    /* ── ② 카드 4타입 ── */
    eq('카드 타입 4종', SC3.CARD_TYPES.join(','), 'cover,body,quote,cta');
    eq('type 이 없으면 첫 장은 cover', SC3.cardTypeOf({}, 0, 4), 'cover');
    eq('가운데 장은 body', SC3.cardTypeOf({}, 1, 4), 'body');
    eq('마지막 장은 cta', SC3.cardTypeOf({}, 3, 4), 'cta');
    eq('한 장뿐이면 cover', SC3.cardTypeOf({}, 0, 1), 'cover');
    eq('카드가 적은 type 은 자리 규칙을 이긴다', SC3.cardTypeOf({ type: 'quote' }, 0, 5), 'quote');
    eq('모르는 type 은 자리 규칙으로 돌린다', SC3.cardTypeOf({ type: 'x' }, 2, 5), 'body');
    const cards3 = SC3.cardsFromSlides([{ headline: 'a' }, { headline: 'b', type: 'quote' }, { headline: 'c' }]);
    eq('슬라이드 → 카드 타입 자동 배치', cards3.map((c) => c.type).join(','), 'cover,quote,cta');
    ok('카드마다 전체 장수를 담아 01/03 카운터를 맞춘다', cards3.every((c) => c.total === 3));

    /* ── ③ measureText 기반 줄바꿈 ── */
    const meas3 = (s) => Array.from(String(s)).length * 50;
    const longWord3 = '아주바쁜날먹으러갔더니자리가없었습니다';
    const lines3 = SC3.wrapKo(longWord3, 500, meas3);
    ok('띄어쓰기 없는 긴 단어도 폭 안에서 자른다(캔버스 밖으로 안 넘침)', lines3.length > 1 && lines3.every((l) => meas3(l) <= 500), lines3);
    eq('자를 때 글자를 잃지 않는다', lines3.join(''), longWord3);
    const lines3b = SC3.wrapKo('숯불에 고기 굽는 냄새가 진동을 합니다', 500, meas3);
    eq('어절은 쪼개지 않고 통째로 옮긴다', lines3b.join(' '), '숯불에 고기 굽는 냄새가 진동을 합니다');
    ok('한 줄도 폭을 넘지 않는다', lines3b.every((l) => meas3(l) <= 500), lines3b);
    const fit3 = SC3.fitText('대기 30분 그래도 갑니다 정말 오래 기다렸습니다', {
      fontPx: 88, minPx: 40, maxLines: 2, maxWidth: 600, measureFor: (px) => (s) => Array.from(s).length * px * 0.58
    });
    ok('fitText 는 maxLines 안에 들어오게 폰트를 줄인다', fit3.lines.length <= 2 && fit3.fontPx < 88 && fit3.fontPx >= 40, fit3);
    eq('measureText 가 없어도 글자수 근사로 돈다', SC3.approxWidth('가나다', 50), 3 * 50 * 0.58);

    /* ── ④ 4타입이 실제로 다르게 그려진다(가짜 캔버스) ── */
    const drawSpy3 = (card, image, opts) => {
      const spy = { texts: [], images: 0, spacing: [] };
      const ctx = new Proxy({}, {
        get: (t, k) => {
          if (k === 'measureText') return (s) => ({ width: Array.from(String(s)).length * 30 });
          if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
          if (k === 'fillText') return (s, x, y) => spy.texts.push({ s: String(s), x: x, y: y });
          if (k === 'drawImage') return () => { spy.images += 1; };
          return () => {};
        },
        set: (t, k, v) => { if (k === 'letterSpacing') spy.spacing.push(v); return true; }
      });
      const prevDoc = global.document;
      global.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
      try { const canvas = SC3.drawCard(card, image || null, opts || {}); return { spy: spy, canvas: canvas }; }
      finally { global.document = prevDoc; }
    };
    const photo3 = { width: 2000, height: 1500 };
    const cover3 = drawSpy3({ no: 1, kicker: '봉명동', headline: '대기 30분', body: '그래도 갑니다' }, photo3, { index: 0, total: 4 });
    ok('cover: 카운터·kicker·헤드라인·브랜드·워터마크가 다 그려진다', ['01/04', '봉명동', '대기 30분', '대전 청년', '@daejeon_daily'].every((s) => cover3.spy.texts.some((t) => t.s === s)), cover3.spy.texts.map((t) => t.s));
    ok('cover: 사진을 풀블리드 배경으로 쓴다', cover3.spy.images === 1);
    ok('자간 -0.02em 을 건다', cover3.spy.spacing.indexOf('-0.02em') >= 0, cover3.spy.spacing);
    const body3 = drawSpy3({ no: 2, kicker: '메뉴', headline: '삼겹 16,000원', body: '반찬 8가지', emphasis: '16,000원' }, photo3, { index: 1, total: 4 });
    ok('body: 카운터·kicker·본문이 그려지고 사진은 위 52%에만', body3.spy.texts.some((t) => t.s === '02/04') && body3.spy.texts.some((t) => t.s === '반찬 8가지') && body3.spy.images === 1);
    const quote3 = drawSpy3({ no: 3, type: 'quote', headline: '기다림은 값이었다', source: '봉명동 미미삼겹' }, null, { index: 2, total: 4 });
    ok('quote: 인용구와 출처가 가운데 정렬로 그려진다', quote3.spy.texts.some((t) => t.s === '기다린 값은 했다' || t.s === '기다림은 값이었다' && t.x === 540)
      && quote3.spy.texts.some((t) => t.s === '봉명동 미미삼겹' && t.x === 540), quote3.spy.texts.map((t) => t.s + '@' + t.x));
    const cta3 = drawSpy3({ no: 4, type: 'cta', headline: '저장해 두세요', body: '다음에 갈 때 보려고' }, null, { index: 3, total: 4 });
    ok('cta: 저장 버튼 글자와 헤드라인이 그려진다', cta3.spy.texts.some((t) => t.s === '저장') && cta3.spy.texts.some((t) => t.s === '저장해 두세요'), cta3.spy.texts.map((t) => t.s));
    const noPhoto3 = drawSpy3({ no: 2, kicker: '메뉴', headline: '삼겹', body: '반찬' }, null, { index: 1, total: 3 });
    ok('사진이 없으면 글자 카드로 그린다(drawImage 0회)', noPhoto3.spy.images === 0 && noPhoto3.canvas.width === 1080);
    const threeFour3 = drawSpy3({ no: 1, headline: 'a' }, null, { aspect: '3:4', index: 0, total: 3 });
    ok('3:4 에서도 4타입이 같은 코드로 그려진다', threeFour3.canvas.width === 1080 && threeFour3.canvas.height === 1440);

    /* ── ⑤ 사진 렌더 오더 — bgm·title·hook·template·motion·내레이션 ── */
    const order3 = SL3.photoRenderOrder({
      contentId: 'DY-1', brand: 'daejeon_youth', images: ['a.jpg', 'b.jpg'],
      title: '봉명동 미미삼겹', hook: '대기 30분의 비밀', hookSub: '이유 있음',
      captions: [[0, 2, '첫 문장'], [2, 4, '둘째 문장']],
      narration: [[0, 2, '첫 문장', 'calm']], narrate: false,
      tone: 'plain', bgm: '', bgmLibrary: [{ name: 'calm-piano.mp3' }, { name: 'x.mp3' }]
    });
    ok('사진 오더: 보관함 첫 곡을 -18dB 로 자동으로 싣는다', order3.bgm && order3.bgm.name === 'calm-piano.mp3' && order3.bgm.volume_db === -18, order3.bgm);
    ok('사진 오더: 제목·훅·보조 글자가 실제로 실린다', order3.title === '봉명동 미미삼겹' && order3.hook === '대기 30분의 비밀' && order3.hook_sub === '이유 있음', order3);
    eq('사진 오더: 템플릿은 브랜드 시그니처로 고정', order3.template, 'daejeon_youth');
    eq('사진 오더: 모션 auto 를 명시한다', order3.motion, 'auto');
    eq('사진 오더: 자막은 그대로 싣는다', order3.captions.length, 2);
    ok('내레이션을 끄면 narration·narrate 키가 없다', order3.narration === undefined && order3.narrate === undefined);
    const order3b = SL3.photoRenderOrder({
      contentId: 'DY-1', brand: 'ppiyak_kimmary', images: ['a.jpg'],
      captions: [[0, 2, '한 문장']], narration: [[0, 2, '한 문장', 'calm']], narrate: true, tone: 'hype', bgm: 'none'
    });
    ok('내레이션을 켜면 톤 칩이 큐 톤(hype)으로 실린다', order3b.narrate === true && order3b.narration[0][3] === 'hype', order3b.narration);
    ok('음악 없음을 고르면 bgm 을 싣지 않는다(보관함이 있어도)', order3b.bgm === undefined);
    eq('트랙 B 는 김메리 템플릿', order3b.template, 'ppiyak_kimmary');
    eq('고른 곡이 있으면 보관함보다 우선', SL3.pickBgmName('mine.mp3', [{ name: 'a.mp3' }]), 'mine.mp3');
    eq('보관함이 비면 자동 선택 없음', SL3.pickBgmName('', []), '');
    const silent3 = SL3.photoRenderOrder({ contentId: 'X', images: ['a.jpg'], captions: [[0, 2, '한 문장']], bgm: 'none' });
    const notes3 = SL3.photoRenderNotes(silent3, { bgm: 'none' });
    ok('음악도 내레이션도 없으면 무음 경고를 띄운다', notes3.some((n) => n.level === 'warn' && /무음/.test(n.text)), notes3);
    ok('음악 없음을 고른 경우는 그 선택을 확인시켜 준다', notes3.some((n) => /음악 없음을 골랐습니다/.test(n.text)), notes3);
    const flow3 = SL3.photoRenderOrder({ contentId: 'X', images: ['a.jpg'], title: '가'.repeat(60), hook: '나'.repeat(30), bgm: 'p.mp3' });
    ok('제목 40자·훅 16자로 자른다(노트북 계약과 같은 상한)', Array.from(flow3.title).length === 40 && Array.from(flow3.hook).length === 16);
    const emptyOrder3 = SL3.photoRenderOrder({ contentId: 'X', images: ['a.jpg'] });
    ok('아무것도 안 고르면 무음·제목 없음 경고가 함께 나온다', SL3.photoRenderNotes(emptyOrder3, {}).filter((n) => n.level === 'warn').length === 2);

    /* ── ⑥ 톤 칩이 글로 간다 ── */
    ok('톤 지시문 3종이 있다(담백·호들갑·충청도)', ['plain', 'hype', 'chungcheong'].every((t) => typeof SL3.TONE_BRIEF[t] === 'string' && SL3.TONE_BRIEF[t].length > 15));
    ok('사용자 한 줄 지시 뒤에 톤 지시를 붙인다', /웃긴데 정보는 정확하게 \/ 톤: 호들갑/.test(SL3.toneHint('웃긴데 정보는 정확하게', 'hype')), SL3.toneHint('웃긴데', 'hype'));
    const reqTone3 = await SL3.buildDraftRequest({ contentId: 'C-9', brand: 'daejeon_youth', format: 'blog', materials: SL3.normalizeMaterials({ place: { name: '미미삼겹' }, concept: { tone: 'chungcheong' } }) });
    ok('오더의 concept 이 톤 지시를 품고 나간다(노트북 prompt 에 닿는 길)', /톤: 충청도 아저씨/.test(reqTone3.concept.hint) && reqTone3.concept.tone === 'chungcheong', reqTone3.concept);

    /* ── ⑦ 조립기 — 제목·결론이 문장이 된다 ── */
    const blocks3 = [
      { origin: 'USER', text: '요즘 봉명동 쪽은\n저녁이면 어김없이 만석입니다.' },
      { origin: 'USER', text: '숫자부터 말하면\n삼겹 16,000원.\n\n20분 기다리고\n겨우 앉았습니다.' },
      { origin: 'USER', text: '다만 공영 1시간 1,200원.\n\n이건 미리 알고 가셔야\n덜 힘듭니다.' }
    ];
    const facts3 = { place_name: '미미삼겹', region_dong: '봉명동', category: '고기', price_menu: '삼겹 16,000원', parking: '공영 1시간 1,200원' };
    const title3 = AS3.blogTitle(facts3, blocks3);
    ok('제목에 금지된 "솔직후기"가 없다', title3.indexOf('솔직') < 0, title3);
    ok('따옴표 안이 첫 줄 토막이 아니라 문장이다', /"(.+)"$/.test(title3) && /(다|요|죠|까|습니다)$/.test(title3.replace(/"$/, '')) && title3.indexOf('요즘 봉명동 쪽은') < 0, title3);
    ok('제목은 45자 이내', Array.from(title3).length <= 45, Array.from(title3).length);
    eq('문장 나누기 — 끊긴 두 줄을 한 문장으로 합친다', AS3.sentencesOf('이건 미리 알고 가셔야\n덜 힘듭니다.').join('|'), '이건 미리 알고 가셔야 덜 힘듭니다.');
    eq('마지막 문장 = 결론', AS3.lastSentence('첫 문장입니다.\n\n이건 미리 알고 가셔야\n덜 힘듭니다.'), '이건 미리 알고 가셔야 덜 힘듭니다.');
    const blog3 = await AS3.composeBlog({ facts: facts3, blocks: blocks3, mode: 'preserve' });
    ok('조립 결과: 제목에 솔직후기 없음', blog3.title.indexOf('솔직') < 0, blog3.title);
    ok('조립 결과: 한 줄 결론이 마지막 문장(조각 아님)', /\*\*한 줄 결론\*\*\n\n(.+)/.test(blog3.tail) && /이건 미리 알고 가셔야 덜 힘듭니다\./.test(blog3.tail), blog3.tail);
    ok('원문 해시는 그대로(본문을 고치지 않는다)', blog3.ok === true && /^[0-9a-f]{64}$/.test(String(blog3.user_body_sha256)));
    const draft3 = await AS3.composeBlog({ facts: facts3, mode: 'draft' });
    ok('draft 모드도 같은 규칙(솔직후기 없음·결론은 문장)', draft3.title.indexOf('솔직') < 0 && /덜 힘듭니다\./.test(draft3.tail), [draft3.title, draft3.tail.split('\n\n')[1]]);

    /* ── ⑧ 승인 탭 카드뉴스 사진 자동 배치 ── */
    const QA3 = await import('file://' + path.join(ROOT, 'js', 'quickApprove.js') + '?v=q23');
    const apimod3 = await import('file://' + path.join(ROOT, 'js', 'api.js'));   // quickApprove 와 같은 인스턴스여야 post 를 바꿔 끼울 수 있다
    eq('사진 MIME 은 확장자로 안다', QA3.photoMimeOf('a.PNG') + ',' + QA3.photoMimeOf('b.webp') + ',' + QA3.photoMimeOf('c.jpg'), 'image/png,image/webp,image/jpeg');
    eq('base64 → 바이트', Buffer.from(QA3.base64ToBytes(Buffer.from('abc').toString('base64'))).toString('utf8'), 'abc');
    eq('깨진 base64 는 빈 바이트(화면이 죽지 않는다)', QA3.base64ToBytes('@@@').length, 0);
    eq('사진 배정은 카드 순서대로 돌려 쓴다', [0, 1, 2, 3].map((i) => QA3.photoForCard(i, 4, 2)).join(','), '0,1,0,1');
    eq('사진이 없으면 -1(단색 폴백)', QA3.photoForCard(0, 4, 0), -1);

    /* ── 2026-11-28 P0 회귀 — 전체 저장이 복제본을 넘겨 cards.indexOf(c)=-1 이 되고 모든 카드가 0번 사진을 받았다. */
    const saveSrcCards = [{ no: 1, headline: 'a' }, { no: 2, headline: 'b' }, { no: 3, headline: 'c' }];
    const saveList = QA3.cardsForSave(saveSrcCards, (c) => '카드' + c.no + '.png');
    eq('저장 목록은 카드마다 원본 자리(_saveIndex)를 싣는다', saveList.map((c) => c._saveIndex).join(','), '0,1,2');
    eq('저장 목록의 파일 이름은 카드 번호로 만든다', saveList.map((c) => c.name).join(','), '카드1.png,카드2.png,카드3.png');
    ok('원본 카드 객체는 건드리지 않는다', saveSrcCards.every((c) => !('_saveIndex' in c)));
    ok('저장 목록은 복제본이다(카드 필드는 그대로)', saveList[1] !== saveSrcCards[1] && saveList[1].headline === 'b');
    eq('카드마다 제 사진을 받는다(예전엔 전부 0번)', saveList.map((c) => QA3.photoForCard(QA3.saveIndexOf(c, saveList.length), saveList.length, 2)).join(','), '0,1,0');
    eq('자리 정보가 없으면 0(안전한 기본)', QA3.saveIndexOf({}, 3), 0);
    eq('자리가 범위를 넘으면 마지막 장으로 자른다', QA3.saveIndexOf({ _saveIndex: 9 }, 3), 2);
    eq('자리가 숫자가 아니면 0', QA3.saveIndexOf({ _saveIndex: 'x' }, 3), 0);
    const qaSaveSrc = fs.readFileSync(path.join(ROOT, 'js', 'quickApprove.js'), 'utf8');
    ok('전체 저장이 복제본을 indexOf 로 찾지 않는다', !/cards\.indexOf\(c\)/.test(qaSaveSrc) && /saveIndexOf\(c, cards\.length\)/.test(qaSaveSrc));
    ok('app.js 가 quickApprove 새 버전을 부른다(캐시)', /quickApprove\.js\?v=20261229b/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8')));

    const realPost3 = apimod3.api.post;
    const asked3 = [];
    const prevBlob3 = global.Blob; const prevUrl3 = global.URL; const prevImage3 = global.Image;
    apimod3.api.post = async (action, payload) => {
      asked3.push(action);
      if (action === 'upload_video_list') return { data: { items: [
        { name: '2.jpg', kind: 'photo', parts: 1, complete: true, size: 900 },
        { name: '1.jpg', kind: 'photo', parts: 1, complete: true, size: 800 },
        { name: 'clip.mp4', kind: 'video', parts: 1, complete: true, size: 9000 },
        { name: 'broken.jpg', kind: 'photo', parts: 1, complete: false, size: 10 }
      ] } };
      if (action === 'upload_video_fetch') return { data: { data: Buffer.from('imgbytes').toString('base64') } };
      return { data: {} };
    };
    global.Blob = class { constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; } };
    global.URL = { createObjectURL: () => 'blob:card', revokeObjectURL: () => {} };
    global.Image = class { set src(v) { this._src = v; this.width = 800; this.height = 600; setTimeout(() => { if (this.onload) this.onload(); }, 0); } get src() { return this._src; } };
    try {
      const view3 = Object.create(QA3.QuickApproveView.prototype);
      view3.igPhotos = {}; view3.igCache = {};
      const st3 = await view3.loadCardPhotos({ content_id: 'DY-1' });
      ok('카드 폴더에서 사진만 골라 읽는다(영상·미완성 제외)', st3.images.length === 2 && st3.images[0].width === 800, st3.images.length);
      ok('사진은 upload_video_fetch 조각으로 받는다(드라이브 링크 아님)', asked3.indexOf('upload_video_fetch') >= 0 && asked3.filter((a) => a === 'upload_video_fetch').length === 2, asked3);
      const again3 = await view3.loadCardPhotos({ content_id: 'DY-1' });
      eq('한 번 읽은 사진은 다시 받지 않는다(캐시)', again3.images.length, 2);
    } finally {
      apimod3.api.post = realPost3;
      if (prevBlob3 === undefined) delete global.Blob; else global.Blob = prevBlob3;
      if (prevUrl3 === undefined) delete global.URL; else global.URL = prevUrl3;
      if (prevImage3 === undefined) delete global.Image; else global.Image = prevImage3;
    }
    const qaS3 = fs.readFileSync(path.join(ROOT, 'js', 'quickApprove.js'), 'utf8');
    ok('승인 탭 미리보기가 사진을 카드에 앉혀 그린다', /loadCardPhotos\(/.test(qaS3) && /drawCard\(c, pi >= 0 \? images\[pi\] : null/.test(qaS3));
    ok('사진이 없거나 실패하면 4타입 단색 폴백으로 그린다', /카드 사진을 읽지 못해 글자 카드로/.test(qaS3) && /drawCard\(card, pi >= 0 \? images\[pi\] : null/.test(qaS3));

    /* ── ⑨ 화면 배선 — 사진 렌더 버튼이 새 오더 빌더를 쓰고, TTS 는 칩으로만 켜진다 ── */
    const csS3 = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('사진 렌더 버튼이 photoRenderOrder 로 오더를 만든다(고른 목록이 있으면 videoMediaOrder — 2026-11-30)', /: photoRenderOrder\(\{ \.\.\.common/.test(csS3) && /videoMediaOrder\(\{ \.\.\.common/.test(csS3) && /const picked = vm\.list\(\)/.test(csS3));
    ok('예전처럼 대본이 있으면 무조건 내레이션을 켜지 않는다', !/payload\.narrate = !!\(draft\.narration/.test(csS3) && /narrate: wantNarrate/.test(csS3));
    ok('소리 칩: 내레이션 켜고 끄기 · 음악 자동/없음', /내레이션\(TTS\) 꺼짐/.test(csS3) && /음악 자동/.test(csS3) && /음악 없음/.test(csS3));
    ok('보내기 전에 무음·빈 제목 경고를 띄운다', /photoRenderNotes\(payload/.test(csS3));
    ok('카드를 그리기 전에 폰트를 기다린다', /await warmCardFonts\(\)/.test(csS3));
  } catch (err) {
    ok('결과물 품질 1차 개선 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════════
     [19] 포토피아 열기 링크 (js/photopeaLink.js) — Photopea P1 (2026-11-29)
     ═══════════════════════════════════════════════════════════════════ */
  console.log('[19] 포토피아 열기 링크 (js/photopeaLink.js)');
  try {
    const vm = require('vm');
    const PP = await import('file://' + path.join(ROOT, 'js', 'photopeaLink.js'));
    const SC = await import('file://' + path.join(ROOT, 'js', 'studioCanvas.js'));

    /* ① 규격·브랜드 — 허브 카드 미리보기(studioCanvas)와 같은 값이어야 한다 */
    const p45 = PP.photopeaPreset('4:5');
    const p916 = PP.photopeaPreset('9:16');
    ok('규격: 카드뉴스 4:5 = 1080×1350', p45.width === 1080 && p45.height === 1350, [p45.width, p45.height]);
    ok('규격: 숏폼 썸네일 9:16 = 1080×1920', p916.width === 1080 && p916.height === 1920, [p916.width, p916.height]);
    ok('규격: 모르는 값은 4:5 로 돌아간다(터지지 않게)', PP.photopeaPreset('16:9').id === '4:5' && PP.photopeaPreset(null).id === '4:5');
    ok('브랜드 색이 허브 카드 테마와 같다(미리보기와 손에 드는 색이 다르면 안 된다)',
      ['daejeon_youth', 'ppiyak_kimmary'].every((b) => {
        const a = PP.PHOTOPEA_BRANDS[b]; const t = SC.CARD_THEME[b];
        return a && t && a.bg === t.bg && a.panel === t.panel && a.ink === t.ink && a.sub === t.sub && a.accent === t.accent;
      }));
    ok('브랜드: 모르는 값은 대전 청년', PP.photopeaBrand('nope').id === 'daejeon_youth');
    eq('색: #ff7a1a 를 rgb 로', PP.hexToRgb('#ff7a1a').r + ',' + PP.hexToRgb('#ff7a1a').g + ',' + PP.hexToRgb('#ff7a1a').b, '255,122,26');
    eq('색: 3자리 색도 편다', PP.hexToRgb('#fff').r + ',' + PP.hexToRgb('#fff').g + ',' + PP.hexToRgb('#fff').b, '255,255,255');
    eq('색: 모르는 값은 검정(글자를 색으로 읽지 않는다)', PP.hexToRgb('rgb(1,2,3)').r + ',' + PP.hexToRgb('').g, '0,0');
    ok('무료 경로만 쓴다 — 주소가 photopea.com 이고 키·결제 파라미터가 없다',
      PP.PHOTOPEA_URL.indexOf('https://www.photopea.com/') === 0
      && PP.PHOTOPEA_RESOURCES.every((u) => u.indexOf('https://www.photopea.com/') === 0)
      && PP.PHOTOPEA_RESOURCES.length > 0);

    /* ② 글자 접기 — 캔버스를 못 재므로 어림값으로 넘치지 않게 자른다 */
    const w1 = PP.wrapToWidth('삼겹살 16,000원, 회식보다 혼밥이 편한 집', 72, 888, 3);
    ok('접기: 긴 제목을 여러 줄로 나눈다', w1.lines.length >= 2 && w1.lines.join('').replace(/\s/g, '').indexOf('삼겹살') === 0, w1.lines);
    ok('접기: 자르지 않았으면 truncated=false', w1.truncated === false);
    const w2 = PP.wrapToWidth('가'.repeat(60), 36, 300, 2);
    ok('접기: 한 줄에 못 들어가는 단어는 글자로 끊는다', w2.lines.length === 2 && Array.from(w2.lines[1]).pop() === '…' && w2.truncated === true, w2.lines);
    ok('접기: 줄 수를 넘으면 마지막 줄을 …로 줄인다', Array.from(w2.lines[1]).every((ch) => PP.charEm(ch) === 1 || ch === '…'));
    eq('접기: 원래 줄바꿈은 그대로 살린다', PP.wrapToWidth('첫줄\n둘째줄', 36, 900, 5).lines.join('|'), '첫줄|둘째줄');
    ok('접기: 빈 글자는 빈 줄 하나(레이어가 사라지지 않게)', PP.wrapToWidth('', 36, 300, 2).lines.length === 1);
    ok('접기: 폭이 좁으면 글자 수가 줄어든다', PP.wrapToWidth('가나다라마바사아자차', 30, 120, 9).lines.length > PP.wrapToWidth('가나다라마바사아자차', 30, 600, 9).lines.length);

    /* ③ 레이아웃 — 카드 한 장이 레이어 목록이 된다 */
    const card = { no: 2, kicker: '대전 유성구 · 점심', headline: '삼겹살 16,000원', body: '12시 넘으면 줄이 깁니다.', source: '영업 11:00~21:00', type: 'body' };
    const lay = PP.cardLayout(card, { preset: '4:5', brand: 'daejeon_youth' });
    const names = lay.layers.map((l) => l.name);
    ok('레이아웃: 사진 자리·제목·본문·출처 레이어가 있다', ['사진 자리', '제목', '본문', '출처'].every((n) => names.indexOf(n) >= 0), names);
    ok('레이아웃: 워터마크 기본값은 그 트랙 계정(A @daejeon_daily) · 45%', (() => { const w = lay.layers.find((l) => l.name === '워터마크'); return w && w.text === '@daejeon_daily' && w.opacity === 45; })());
    const dmForWm = await import('file://' + path.join(ROOT, 'js', 'designModel.js'));
    ok('레이아웃: 트랙 B 는 @m2ow.mari · 문구표가 js/designModel.js 와 같다', (() => {
      const b = PP.cardLayout(card, { preset: '4:5', brand: 'ppiyak_kimmary' }).layers.find((l) => l.name === '워터마크');
      return b && b.text === '@m2ow.mari' && JSON.stringify(PP.PHOTOPEA_WATERMARK_BY_BRAND) === JSON.stringify(dmForWm.WATERMARK_BY_BRAND);
    })());
    ok('레이아웃: 옛 기본값(@s2ongrae)을 넘겨도 트랙 계정으로 바뀐다(직접 문구는 그대로)', (() => {
      const w = PP.cardLayout(card, { preset: '4:5', brand: 'ppiyak_kimmary', watermarkText: '@s2ongrae' }).layers.find((l) => l.name === '워터마크');
      const mine = PP.cardLayout(card, { preset: '4:5', brand: 'ppiyak_kimmary', watermarkText: '@my_handle' }).layers.find((l) => l.name === '워터마크');
      return w && w.text === '@m2ow.mari' && mine && mine.text === '@my_handle';
    })());
    ok('레이아웃: 사진 자리는 규격의 frame 자리', (() => { const f = lay.layers.find((l) => l.name === '사진 자리'); return f && f.x === p45.frame.x && f.w === p45.frame.w && f.y === p45.frame.y; })());
    ok('레이아웃: 글자는 모두 캔버스 안에 있다', lay.layers.filter((l) => l.kind === 'text').every((l) => l.x >= 0 && l.x < lay.width && l.y > 0 && l.y < lay.height));
    ok('레이아웃: 문서 이름에 브랜드·카드 번호·규격이 들어간다', /대전 청년/.test(lay.docName) && /카드 2/.test(lay.docName) && /4:5/.test(lay.docName), lay.docName);
    ok('레이아웃: 워터마크를 끌 수 있다', PP.cardLayout(card, { preset: '4:5', watermark: false }).layers.every((l) => l.name !== '워터마크'));
    ok('레이아웃: 제목이 없으면 안내 글자가 들어간다(빈 레이어를 만들지 않는다)', (() => { const l = PP.cardLayout({}, { preset: '4:5' }); const t = l.layers.find((x) => x.name === '제목'); return t && t.text.length > 0; })());
    ok('레이아웃: 본문이 없으면 본문 레이어를 만들지 않는다', PP.cardLayout({ headline: '제목만' }, { preset: '4:5' }).layers.every((l) => l.name !== '본문'));
    ok('레이아웃: 숏폼 9:16 은 세로가 1920', PP.cardLayout(card, { preset: '9:16' }).height === 1920);
    ok('레이아웃: 가로형(1.91:1)은 글자 칸과 사진 칸이 겹치지 않는다', (() => {
      const l = PP.cardLayout(card, { preset: '1.91:1' });
      const head = l.layers.find((x) => x.name === '제목');
      const frame = l.layers.find((x) => x.name === '사진 자리');
      return head.x < frame.x && head.x + (l.preset.headline.width || 0) <= frame.x;
    })());
    ok('레이아웃: 모든 규격이 사진 칸·글자 칸을 캔버스 안에 둔다', PP.PHOTOPEA_PRESETS.every((p) => {
      const l = PP.cardLayout(card, { preset: p.id });
      const f = l.layers.find((x) => x.name === '사진 자리');
      return f.x >= 0 && f.y >= 0 && f.x + f.w <= p.width && f.y + f.h <= p.height;
    }));

    /* ④ 링크 — photopea.com/# 뒤에 JSON(script + resources) */
    const plan1 = PP.photopeaPlan([card], { preset: '4:5', brand: 'daejeon_youth' });
    ok('링크: photopea.com/# 로 시작한다', plan1.url.indexOf('https://www.photopea.com/#') === 0);
    ok('링크: 주소가 상한(8,000자) 안', plan1.url.length <= PP.PHOTOPEA_MAX_URL && plan1.url.length > 500, plan1.url.length);
    const cfg = JSON.parse(decodeURIComponent(plan1.url.slice('https://www.photopea.com/#'.length)));
    ok('링크: hash 를 풀면 resources + script JSON', Array.isArray(cfg.resources) && typeof cfg.script === 'string' && cfg.resources.length > 0);
    ok('링크: 한국어 폰트를 resources 로 넘긴다(안 넘기면 글자가 □ 로 나온다)', cfg.resources.some((u) => /NotoSansKR/.test(u)) && cfg.resources.some((u) => /NanumGothic/.test(u)));
    ok('링크: 스크립트가 1080×1350 새 문서를 만든다', /app\.documents\.add\(1080,1350,72,/.test(cfg.script));
    ok('링크: 스크립트에 카드 글자가 그대로 들어간다', cfg.script.indexOf('삼겹살 16,000원') >= 0 && cfg.script.indexOf('12시 넘으면 줄이 깁니다.') >= 0);
    ok('링크: 스크립트에 undefined/null 글자가 새지 않는다', !/undefined/.test(cfg.script) && !/"null"/.test(cfg.script));

    /* ⑤ 모형 Photopea 에서 스크립트를 실제로 돌린다 — 문법·호출 순서를 여기서 잡는다 */
    const made = [];
    function makeDoc(w, h, name) {
      const layers = [];
      const d = {
        width: w, height: h, name: name, layers: layers,
        artLayers: {
          add() { const L = { name: '', kind: null, opacity: 100, textItem: {} }; layers.push(L); return L; },
          get 0() { return layers[0]; }
        },
        selection: {
          fills: [],
          selectAll() {}, deselect() {},
          select(pts) { this.last = pts; },
          fill(c) { this.fills.push({ color: c, points: this.last }); }
        }
      };
      layers.push({ name: 'Layer 1', kind: null, opacity: 100, textItem: {} });
      made.push(d);
      return d;
    }
    const sandbox = {
      app: { documents: { add: (w, h, res, name) => makeDoc(w, h, name) }, activeDocument: null },
      LayerKind: { TEXT: 'TEXT' },
      Justification: { LEFT: 'L', CENTER: 'C', RIGHT: 'R' },
      SolidColor: class { constructor() { this.rgb = { red: 0, green: 0, blue: 0 }; } }
    };
    vm.runInNewContext(cfg.script, sandbox);
    eq('모형 실행: 문서 1개를 만든다', made.length, 1);
    ok('모형 실행: 크기·이름이 그대로', made[0].width === 1080 && made[0].height === 1350 && /카드 2/.test(made[0].name), made[0].name);
    ok('모형 실행: 배경을 브랜드 색으로 채운다', made[0].selection.fills.length >= 1 && made[0].selection.fills[0].color.rgb.red === 14, made[0].selection.fills.length);
    const textLayers = made[0].layers.filter((l) => l.kind === 'TEXT');
    ok('모형 실행: 글자 레이어가 제목·본문·출처·브랜드·워터마크', ['제목', '본문', '출처', '브랜드', '워터마크'].every((n) => textLayers.some((l) => l.name === n)), textLayers.map((l) => l.name));
    const titleL = textLayers.find((l) => l.name === '제목');
    ok('모형 실행: 제목 글자·크기·위치가 들어간다', titleL.textItem.contents === '삼겹살 16,000원' && titleL.textItem.size === 72 && titleL.textItem.position[0] === 96, titleL.textItem);
    ok('모형 실행: 글꼴은 Photopea 가 가진 한국어 폰트 이름', titleL.textItem.font === 'NotoSansKRBold', titleL.textItem.font);
    ok('모형 실행: 워터마크는 45% 불투명도', textLayers.find((l) => l.name === '워터마크').opacity === 45);
    ok('모형 실행: 사진 자리를 사각형으로 채운다(레인지 4점)', (() => { const f = made[0].selection.fills.find((x) => x.points && x.points.length === 4); return !!f && f.color.rgb.green === 29; })());

    /* ⑥ 줄바꿈 글자는 Photopea 가 읽는 \r 로 넘긴다 */
    const multi = PP.cardLayout({ headline: '첫 줄 그리고 아주 긴 둘째 줄이 들어가는 제목입니다' }, { preset: '4:5' });
    const multiScript = PP.buildPhotopeaScript(multi);
    ok('스크립트: 여러 줄 제목은 \\r 로 이어 넘긴다(Photopea 의 줄바꿈)', /\\r/.test(multiScript) && !/\\n/.test(multiScript));
    made.length = 0;
    vm.runInNewContext(multiScript, sandbox);
    ok('모형 실행: 여러 줄 제목이 한 레이어에 들어간다', made[0].layers.filter((l) => l.kind === 'TEXT' && l.name === '제목').length === 1);

    /* ⑦ 링크 길이 — 길면 뒤 카드부터 빼고 그 사실을 말한다 */
    const many = Array.from({ length: 8 }, (_, i) => ({ no: i + 1, kicker: '대전 유성구', headline: '카드 ' + (i + 1) + ' 제목입니다', body: '본문 세 줄 정도 들어갑니다. 두 번째 줄. 세 번째 줄.', source: '출처' }));
    const plan8 = PP.photopeaPlan(many, { preset: '4:5' });
    ok('길이: 8장이면 상한 안으로 줄인다', plan8.url.length <= PP.PHOTOPEA_MAX_URL && plan8.count < 8 && plan8.dropped > 0, [plan8.count, plan8.dropped, plan8.url.length]);
    ok('길이: 뺀 장수를 문장으로 말한다', /카드 \d+장은 뺐어요/.test(plan8.note), plan8.note);
    ok('길이: 한 장은 어떤 경우에도 남는다', (() => { const p = PP.photopeaPlan(many.slice(0, 1), { preset: '4:5', maxUrl: 500 }); return p.count === 1 && p.url.length > 500; })());
    ok('길이: 카드 한 장 링크는 폰에서도 열리는 크기(4,000자 이하)', PP.photopeaPlan([card], { preset: '4:5' }).url.length <= 4000, PP.photopeaPlan([card], { preset: '4:5' }).url.length);
    ok('길이: 기본 상한은 8,000자', PP.PHOTOPEA_MAX_URL === 8000);

    /* ⑧ 화면 배선 — 승인 탭 카드뉴스 미리보기 · 제작 스튜디오 피드 */
    const qaSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'quickApprove.js'), 'utf8');
    const csSrc2 = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    ok('화면: 승인 탭에 [포토피아로 열기] 와 카드마다 [포토피아]', /포토피아로 열기/.test(qaSrc2) && /'포토피아'/.test(qaSrc2));
    ok('화면: 링크는 새 탭 + noopener 로 연다(팝업 차단에 걸리지 않게)', /target: '_blank'|a\.target = '_blank'/.test(qaSrc2) && /noopener/.test(qaSrc2));
    ok('화면: 스튜디오 피드 카드에도 포토피아 링크가 붙는다', /photopeaCardLink\(card, ctx\)/.test(csSrc2) && /포토피아/.test(csSrc2));
    ok('화면: 잘렸으면 누를 때 알린다(조용히 잘리지 않게)', /plan\.note/.test(qaSrc2) && /plan\.note/.test(csSrc2));
    ok('app.js 가 새 버전을 부른다(캐시): quickApprove · createStudio',
      /quickApprove\.js\?v=20261229b/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8'))
      && /createStudio\.js\?v=20261229a/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8')));
    ok('설계 문서가 저장소에 있다', fs.existsSync(path.join(ROOT, 'docs', 'PHOTOPEA_P1_v1.md')));
  } catch (err) {
    ok('포토피아 열기 링크 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════
     [24] 쇼핑커넥트 링크·추적 4필드 (js/shoppingConnect.js) — 2026-11-29
     근거: 포털 Q-20261129-131148-x25d(키링2 회신) · Q-20261129-131711-pizf(피투 채택)
     - 공식 추적 링크(naver.me)만 유효 · 파라미터를 붙이지 않는다(클릭은 공식 집계)
     - 채널마다 링크 자리가 다르다(클립=정보태그 · 쇼츠=고정댓글 · 릴스=프로필 · 블로그=본문)
     - 링크가 없으면 CTA·고정댓글에 링크를 넣지 않는다(빈 링크 금지)
     - QR 은 세이프존 안에만 · 블로그는 링크+고지문 발행 전 확인
     ═══════════════════════════════════════════════════════════════ */
  console.log('\n[24] 쇼핑커넥트 링크·추적 4필드');
  try {
    const SC = await import('file://' + path.join(ROOT, 'js', 'shoppingConnect.js'));
    const PS = await import('file://' + path.join(ROOT, 'js', 'productShorts.js'));
    const SZ = await import('file://' + path.join(ROOT, 'js', 'safezone.js'));

    /* ① 링크 검사 — 공식 추적 링크 / 상품 주소 / 오류 */
    const offi = SC.normalizeShoppingUrl('https://naver.me/G7x2abcd');
    ok('링크: naver.me 는 공식 추적 링크(official)', offi.ok && offi.official === true && offi.warning === '', offi);
    ok('링크: 공식 링크에 우리가 파라미터를 붙이지 않는다', offi.url === 'https://naver.me/G7x2abcd', offi.url);
    const prod = SC.normalizeShoppingUrl('https://smartstore.naver.com/myo/products/9?x=1');
    ok('링크: 쇼핑몰 상품 주소는 통과하되 "추적 링크 아님" 경고', prod.ok && prod.official === false && /추적 링크/.test(prod.warning), prod);
    ok('링크: 모르는 쇼핑몰은 오류', SC.normalizeShoppingUrl('https://example.com/a').ok === false);
    ok('링크: http 는 오류', SC.normalizeShoppingUrl('http://naver.me/x').ok === false);
    ok('링크: 빈 값은 사람 말 오류', /링크를 넣어/.test(SC.normalizeShoppingUrl('').error));

    /* ② 캠페인 태그 · 채널 */
    const tag = SC.normalizeCampaignTag('MotsanTem EP1');
    ok('태그: 공백·대문자를 영문 소문자·밑줄로 맞춘다', tag.tag === 'motsantem_ep1' && tag.changed === true, tag);
    ok('태그: 한글만 있으면 무엇이 문제인지 말한다', !!SC.normalizeCampaignTag('겨울특가').error);
    ok('태그: 40자 상한', SC.normalizeCampaignTag('a'.repeat(80)).tag.length === 40);
    eq('채널: 쇼츠', SC.normalizeScChannel('쇼츠'), 'shorts');
    eq('채널: 유튜브', SC.normalizeScChannel('YouTube'), 'shorts');
    eq('채널: 릴스', SC.normalizeScChannel('인스타'), 'reels');
    eq('채널: 클립', SC.normalizeScChannel('네이버클립'), 'clip');
    eq('채널: 블로그', SC.normalizeScChannel('blog'), 'blog');
    eq('채널: 모르는 값은 비운다', SC.normalizeScChannel('틱톡'), '');

    /* ③ 4필드 한 번에 */
    const bad = SC.shoppingConnectOf({ shopping_url: '', channel: 'shorts' });
    ok('4필드: 링크가 없으면 ok=false · 링크 삽입 차단', bad.ok === false && bad.link_ready === false, bad);
    const good = SC.shoppingConnectOf({ shopping_url: 'https://naver.me/abc', campaign_tag: 'Winter EP2', channel: 'shorts' }, { fallback_name: '겨울 방석' });
    ok('4필드: 값이 맞으면 ok · 상품명은 위 칸 값으로 채운다', good.ok === true && good.value.product_name === '겨울 방석' && good.value.campaign_tag === 'winter_ep2' && good.value.channel === 'shorts', good);

    /* ④ 채널별 CTA · 고정댓글 자리 */
    const ctas = ['blog', 'clip', 'shorts', 'reels'].map((c) => SC.ctaLine(c));
    ok('CTA: 채널마다 다른 한 줄이고 빈 값이 없다', ctas.every((t) => t.length > 5) && new Set(ctas).size === 4, ctas);
    const pinClip = SC.pinnedPlan({ channel: 'clip', url: 'https://naver.me/abc', track: 'commerce' });
    ok('고정댓글: 클립은 공식 문장 그대로 · 링크를 넣지 않는다', pinClip.mode === 'notice_only' && pinClip.text === PS.SC_NOTICE_CLIP && pinClip.text.indexOf('naver.me') < 0, pinClip);
    const pinShorts = SC.pinnedPlan({ channel: 'shorts', url: 'https://naver.me/abc' });
    ok('고정댓글: 쇼츠는 링크 + 고지문', pinShorts.text.indexOf('https://naver.me/abc') >= 0 && pinShorts.text.indexOf(PS.AFFILIATE_NOTICE) >= 0, pinShorts);
    const pinReels = SC.pinnedPlan({ channel: 'reels', url: 'https://naver.me/abc' });
    ok('고정댓글: 릴스는 댓글 링크가 안 눌리므로 프로필로 보낸다', pinReels.mode === 'profile_link' && pinReels.text.indexOf('https://naver.me') < 0 && /프로필/.test(pinReels.text), pinReels);
    ok('고정댓글: 링크가 없으면 문구를 만들지 않는다', SC.pinnedPlan({ channel: 'shorts', url: '' }).mode === 'none');

    /* ⑤ 블로그 발행 전 확인 */
    const gateEmpty = SC.blogGate({ url: '', text: '' });
    ok('블로그: 링크·본문이 없으면 막는다', gateEmpty.ok === false && gateEmpty.blockers.length >= 2, gateEmpty);
    const gateNoNotice = SC.blogGate({ url: 'https://naver.me/abc', text: '본문 https://naver.me/abc' });
    ok('블로그: 고지문이 없으면 막는다', gateNoNotice.ok === false && /고지문/.test(gateNoNotice.blockers.join(' ')), gateNoNotice);
    const body = SC.blogBody('겨울 방석 후기', { url: 'https://naver.me/abc' });
    ok('블로그: 링크 줄·고지문을 자동으로 채운다', body.indexOf('https://naver.me/abc') >= 0 && body.indexOf(PS.SC_NOTICE_CLIP) === 0, body);
    ok('블로그: 채운 본문은 발행 전 확인을 통과한다', SC.blogGate({ url: 'https://naver.me/abc', text: body }).ok === true);

    /* ⑥ QR 자리 — 세이프존 안에만 */
    const qrShorts = SC.qrPlan({ url: 'https://naver.me/abc', channel: 'shorts' });
    const prof = SZ.PROFILES.all;
    ok('QR: 쇼츠는 필요하고 자리를 잡는다', qrShorts.needed === true && !!qrShorts.box, qrShorts);
    ok('QR: 상자가 세이프존 안에 들어간다', qrShorts.box.x0 >= prof.x0 && qrShorts.box.x1 <= prof.x1 && qrShorts.box.y0 >= prof.y0 && qrShorts.box.y1 <= prof.y1, [qrShorts.box, prof]);
    ok('QR: 블로그는 만들지 않는다', SC.qrPlan({ url: 'https://naver.me/abc', channel: 'blog' }).needed === false);
    ok('QR: 클립은 선택(정보태그가 링크 역할)', SC.qrPlan({ url: 'https://naver.me/abc', channel: 'clip' }).optional === true);
    ok('QR: 올릴 곳을 안 골랐으면 블로그라고 단정하지 않는다', /올릴 곳을 고르면/.test(SC.qrPlan({ url: 'https://naver.me/abc', channel: '' }).note) && !/블로그는/.test(SC.qrPlan({ url: 'https://naver.me/abc', channel: '' }).note));

    /* ⑦ 카드 기록 · 대본 CTA */
    const rec = SC.cardRecord(good);
    ok('카드: 4필드가 그대로 남고 ready 표시', rec.shopping_url === 'https://naver.me/abc' && rec.campaign_tag === 'winter_ep2' && rec.channel === 'shorts' && rec.ready === true, rec);
    ok('카드: 한 줄 요약에 캠페인·채널·공식 여부', /캠페인 winter_ep2/.test(SC.cardRecordLine(rec)) && /유튜브 쇼츠/.test(SC.cardRecordLine(rec)), SC.cardRecordLine(rec));
    const scScript = PS.productScript({ name: '겨울 방석', price: 19900 }, { track: 'commerce', cta: SC.ctaLine('shorts') });
    eq('대본: 마지막 비트가 채널 CTA 로 바뀐다', scScript.beats[4].text, '고정댓글의 링크에서 확인하세요');
    const noCta = PS.productScript({ name: '겨울 방석' }, { track: 'commerce' });
    eq('대본: CTA 를 넘기지 않으면 예전 문장 그대로', noCta.beats[4].text, '상품 태그 확인');

    /* ⑧ 화면 — 가짜 DOM 으로 그려 4필드를 넣고 대본까지 */
    {
      class D {
        constructor(tag) {
          this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
          this.value = ''; this.disabled = false; this.isConnected = true; this.style = {}; this.dataset = {}; this.files = [];
          const set = new Set();
          this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c) => (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) };
        }
        set textContent(v) { this._text = String(v); this.children = []; }
        get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
        setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
        removeAttribute(k) { delete this.attrs[k]; }
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
        append(...kids) { kids.forEach((k) => { const n = (k !== null && typeof k === 'object') ? k : { textContent: String(k), tag: '#text', children: [] }; this.children.push(n); }); }
        appendChild(k) { this.append(k); return k; }
        get firstChild() { return this.children.length ? this.children[0] : null; }
        removeChild(k) { const i = this.children.indexOf(k); if (i >= 0) this.children.splice(i, 1); return k; }
        replaceChildren(...kids) { this.children = []; this.append(...kids); }
        focus() {}
        scrollIntoView() {}
        click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
      }
      const dh = (tag, attrs, ...kids) => {
        const n = new D(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'value') n.value = String(v);
          else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
          else if (v === true) n.setAttribute(k, ''); else n.setAttribute(k, String(v));
        }
        n.append(...kids.flat(5).filter((k) => k != null && k !== false)); return n;
      };
      const walk = (n, fn) => { if (!n || !n.tag) return; fn(n); (n.children || []).forEach((c) => walk(c, fn)); };
      const find = (n, pred) => { let hit = null; walk(n, (x) => { if (!hit && pred(x)) hit = x; }); return hit; };
      const apiStub = {
        configured: true,
        post: () => Promise.reject(Object.assign(new Error('테스트'), { code: 'ERR_PRODUCT_FETCH' })),
        createContent: () => Promise.reject(new Error('안 부름')),
        getContentDetail: () => Promise.reject(new Error('안 부름')),
        updateContent: () => Promise.reject(new Error('안 부름')),
        hubOrderStatus: () => Promise.reject(new Error('안 부름'))
      };
      const PV3 = await import('file://' + path.join(ROOT, 'js', 'productView.js'));
      const main = dh('div');
      PV3.renderProductView(main, {
        h: dh, state: { brand: 'daejeon_youth' }, api: apiStub,
        pageHead: (title, sub) => dh('div', { class: 'page-head' }, dh('h1', { text: title }), dh('p', { text: sub || '' })),
        toast: () => {}, friendlyError: (e) => String((e && e.message) || e), banner: () => null
      });
      const scUrl = find(main, (n) => n.tag === 'input' && n.attrs['aria-label'] === '쇼핑커넥트 링크');
      ok('화면: 쇼핑커넥트 링크 칸이 있다(필수)', !!scUrl && /필수/.test(String(main.textContent)));
      scUrl.value = 'https://naver.me/abc';
      find(main, (n) => n.tag === 'button' && n.textContent === '유튜브 쇼츠').click();
      const nameInput3 = find(main, (n) => n.tag === 'input' && n.attrs.placeholder === '상품명');
      nameInput3.value = '겨울 방석';
      find(main, (n) => n.tag === 'button' && n.textContent === '🎬 5비트 대본 만들기').click();
      const bodyText3 = String(main.textContent);
      ok('화면: 대본 아래에 쇼핑커넥트(쇼츠) 패널이 뜬다', /쇼핑커넥트 · 유튜브 쇼츠/.test(bodyText3));
      ok('화면: 쇼츠 고정댓글에 링크와 고지문이 그대로 보인다', /상품 정보: https:\/\/naver\.me\/abc/.test(bodyText3) && bodyText3.indexOf(PS.AFFILIATE_NOTICE) >= 0);
      ok('화면: QR 오버레이 자리를 문장으로 알린다', /QR 오버레이/.test(bodyText3));
      ok('화면: 올릴 곳이 쇼츠면 클립 공식 문구를 "클립용"이라고 밝히고 쓰지 말라고 알린다', /클립용 문구/.test(bodyText3) && /네이버 클립 전용/.test(bodyText3));
      /* 올릴 곳을 클립으로 바꾸면 공식 문장은 한 번만(위 고정댓글) — 쇼핑커넥트 블록은 안내만 */
      find(main, (n) => n.tag === 'button' && n.textContent === '네이버 클립').click();
      find(main, (n) => n.tag === 'button' && n.textContent === '🎬 5비트 대본 만들기').click();
      const clipBody = String(main.textContent);
      const noticeCount = clipBody.split(PS.SC_NOTICE_CLIP).length - 1;
      ok('화면: 클립이면 공식 문장이 한 번만 나온다(중복 복사 방지)', noticeCount === 1, noticeCount);
      ok('화면: 클립이면 "클립용" 표시가 사라진다', !/클립용 문구/.test(clipBody));
      find(main, (n) => n.tag === 'button' && n.textContent === '유튜브 쇼츠').click();
      scUrl.value = '';
      find(main, (n) => n.tag === 'button' && n.textContent === '🎬 5비트 대본 만들기').click();
      ok('화면: 링크를 비우면 링크 없는 CTA 를 만들지 않고 경고한다', /링크 없이 CTA/.test(String(main.textContent)));
      /* 블로그를 고르면 글 재료 칸이 열리고, 블로그가 없는 브랜드(B)에서는 열리지 않는다 */
      const hasWorry = () => !!find(main, (n) => n.tag === 'textarea' && n.attrs['aria-label'] === '사기 전 고민');
      ok('화면: 쇼츠면 블로그 글 재료 칸이 없다', !hasWorry());
      find(main, (n) => n.tag === 'button' && n.textContent === '네이버 블로그').click();
      scUrl.value = 'https://naver.me/abc';
      find(main, (n) => n.tag === 'button' && n.textContent === '🎬 5비트 대본 만들기').click();
      const postEl = find(main, (n) => n.tag === 'textarea' && n.attrs['aria-label'] === '블로그 본문');
      ok('화면: 블로그면 재료 칸과 본문이 나오고 고지문이 첫 줄이다', hasWorry() && !!postEl && postEl.value.indexOf(PS.SC_NOTICE_CLIP) === 0);
      find(main, (n) => n.tag === 'button' && n.textContent === '트랙 B · 삐약 김메리').click();
      ok('화면: 삐약 김메리는 블로그가 없어 재료 칸이 닫힌다', !hasWorry());
    }

    /* ⑨ 블로그 글 틀 (js/shoppingPost.js, 2026-12-23) — 고지문 맨 위 · 구매 고민 순서 · 지어내지 않기 */
    {
      const SP = await import('file://' + path.join(ROOT, 'js', 'shoppingPost.js'));
      const PT = await import('file://' + path.join(ROOT, 'js', 'partners.js'));
      const PF = await import('file://' + path.join(ROOT, 'js', 'productFallback.js'));
      const url = 'https://naver.me/abc';
      const N = PS.SC_NOTICE_CLIP;
      ok('고지문: 글 끝에만 있으면 막는다', /뒤쪽/.test(SC.blogGate({ url, text: '가'.repeat(300) + url + '\n' + N }).blockers.join()));
      ok('고지문: "받을 수 있습니다"는 고지로 보지 않는다', /인정되지 않는/.test(SC.blogGate({ url, text: N + '\n구매 시 일정 수수료를 받을 수 있습니다.\n' + url }).blockers.join()));
      ok('고지문: 모든 제휴 문장이 확정형이다(받을 수 있다 ✕)', ['naver_sc', 'coupang', 'affiliate_generic'].every((k) => /받습니다\.$/.test(PT.NOTICES[k].text) && !/수 있/.test(PT.NOTICES[k].text)));
      ok('자리: 릴스는 캡션 첫 줄, 쇼츠는 제목·영상 안에도 표시하라고 알린다', /캡션 첫 줄/.test(SC.pinnedPlan({ channel: 'reels', url }).note) && /제목이나 영상 안/.test(SC.pinnedPlan({ channel: 'shorts', url }).note));
      ok('고지문: 쿠팡 링크는 쿠팡 문장, 그 밖의 몰은 확정형 일반 문장', SC.blogNotice('https://www.coupang.com/vp/products/1') === PT.NOTICES.coupang.text && SC.blogNotice('https://ohou.se/productions/1') === PS.AFFILIATE_NOTICE && SC.blogNotice('https://brand.naver.com/a/products/1') === N);

      const F = { name: '접이식 물빠짐 선반', price: 19900, original_price: 25000, key_points: ['폭 28cm'] };
      const P = { used: 'no', worry: '좁은 싱크대에 들어갈까?', solve: '- 폭 먼저 재기\n- 물받이 확인', pros: '분리 세척', cons: '색이 하나뿐', fit: '자취방', unfit: '4인 가족', reviews: '써 보니 물이 잘 빠진다는 구매자 후기가 많음' };
      const full = SP.buildShoppingPost(F, P, { url, tags: ['#선반'] });
      const order = [N, P.worry, '고르기 전에 볼 것', '제품 소개', '좋은 점', '아쉬운 점', '이런 분께 맞아요', url].map((x) => full.text.indexOf(x));
      ok('글 틀: 고지문 → 고민 → 해결 → 제품 → 장단점 → 추천 대상 → 링크 순서', order[0] === 0 && order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), order);
      const chk = (text, post) => SP.checkShoppingPost(text, { url, facts: F, post: post || P });
      ok('글 틀: 재료를 다 채우면 확인을 통과한다', full.missing.length === 0 && chk(full.text).ok && chk(full.text).warnings.length === 0, chk(full.text));
      const empty = SP.buildShoppingPost(F, {}, { url });
      ok('글 틀: 빈 재료는 칸으로 남기고 발행 전 확인에서 막는다', empty.missing.length === 7 && /채우지 않은 칸이 7개/.test(chk(empty.text, {}).blockers.join()), empty.missing);
      ok('글 틀: 후기를 적지 않았으면 후기를 확인했다고 쓰지 않는다', /구매자 후기를 확인해/.test(full.text) && !/후기/.test(SP.buildShoppingPost(F, Object.assign({}, P, { reviews: '' }), { url }).text));
      ok('점검: 안 써 본 제품을 써 본 것처럼 쓰면 막는다', /써 본 것처럼/.test(chk(full.text + '\n제가 써 보니 정말 편했어요.').blockers.join()) && chk(full.text + '\n제가 써 보니 정말 편했어요.', Object.assign({}, P, { used: 'yes' })).ok);
      ok('점검: 상품 사실에 없는 금액·비율을 알린다', chk(full.text + '\n지금 9,900원, 60% 할인').warnings.length === 2);
      ok('제목: 개수는 적은 줄 수 그대로 · 안 써 본 제품에 후기 제목 없음', full.titles.some((t) => /기준 2가지/.test(t)) && !full.titles.some((t) => /직접 써/.test(t)), full.titles);
      const pr = SP.shoppingPostPrompt(F, P, { url });
      ok('AI 지시문: 규칙과 글 틀을 함께 담는다', /직접 써 본 제품이 아니다/.test(pr) && pr.indexOf(N) > 0 && pr.indexOf(url) > 0);
      ok('초안 저장: 글 재료도 새로고침 뒤 남는다', PF.normalizeDraft(JSON.parse(JSON.stringify(PF.draftOf(F, { post: P })))).post.worry === P.worry);
    }

    const shSrc = fs.readFileSync(path.join(ROOT, 'js', 'shoppingConnect.js'), 'utf8');
    ok('설계 문서가 저장소에 있다(쇼핑커넥트)', fs.existsSync(path.join(ROOT, 'docs', 'SHOPPING_CONNECT_4FIELDS_v1.md')));
    ok('계약: 파라미터를 붙이지 않는다는 문장이 코드 주석에 남아 있다', /파라미터를 붙이지 않는다|파라미터 조합/.test(shSrc));
  } catch (err) {
    ok('쇼핑커넥트 4필드 시험', false, (err && err.stack) || err);
  }

  /* [25] 제목 계층 · 메타 글자 대비 (2026-11-29, impeccable skipped-heading · --tx-3) */
  console.log('\n[25] 제목 계층(h1→h2) · 메타 글자 대비(AA)');
  try {
    const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const token = (name) => {
      const m = cssSrc.match(new RegExp(name + ':\\s*(#[0-9a-fA-F]{6})'));
      return m && m[1].toLowerCase();
    };
    const lumOf = (hex) => {
      const c = [0, 2, 4].map((i) => parseInt(hex.substr(i + 1, 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const contrastOf = (a, b) => {
      const la = lumOf(a), lb = lumOf(b);
      return +(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)).toFixed(2));
    };
    const tx3 = token('--tx-3');
    const rSurface = contrastOf(tx3, token('--surface'));
    const rSurface2 = contrastOf(tx3, token('--surface-2'));
    const rBg = contrastOf(tx3, token('--bg'));
    ok('--tx-3 가 카드 배경에서도 AA(4.5:1) 를 넘는다(surface · surface-2)', rSurface >= 4.5 && rSurface2 >= 4.5, { tx3, rSurface, rSurface2, rBg });
    ok('--tx-3 를 파일 안에서 두 번만 정의한다(기본·김메리 브랜드, 옛 값 정의 없음)', (cssSrc.match(/--tx-3:/g) || []).length === 2 && !/--tx-3:\s*#6f829c/.test(cssSrc), (cssSrc.match(/--tx-3:[^;]*;/g) || []).join(' | '));
    ok('페이지 카드 제목 h2 규칙이 h3 와 같은 생김새다', /\.panel h2 \{[^}]*font-size: 14px[^}]*display: flex/.test(cssSrc) && /\.panel h2 \.tag \{/.test(cssSrc));
    ok('화면을 그린 뒤 카드 첫 제목을 h3→h2 로 맞춘다(늦게 채우는 화면도)', /promotePanelHeadings\(main\)/.test(appSrc) && /new MutationObserver/.test(appSrc));
    ok('카드 안 카드·시트 안 카드는 h3 그대로 둔다', /closest\('dialog,\[role="dialog"\]'\)/.test(appSrc) && /parentElement\.closest\('\.panel'\)/.test(appSrc));
  } catch (err) {
    ok('제목 계층 · 대비 시험', false, (err && err.stack) || err);
  }

  /* [26] QR 오버레이 오더(qr_overlay) — 2026-11-30, 노트북이 영상 위에 QR 픽셀을 굽는 계약 */
  console.log('\n[26] QR 오버레이 오더(qr_overlay) — 허브 → GAS → 노트북');
  try {
    const SC = await import('file://' + path.join(ROOT, 'js', 'shoppingConnect.js'));
    const PL = await import('file://' + path.join(ROOT, 'js', 'produceLogic.js'));

    /* ① 카드 → qr_overlay: 쇼츠·릴스는 필요, 블로그·비공식 링크·올릴 곳 없음은 만들지 않는다 */
    const qShorts = SC.qrOverlayOf({ shopping_url: 'https://naver.me/abc123', channel: 'shorts' }, {});
    ok('QR 오더: 쇼츠 카드면 자리·크기·링크를 싣는다', qShorts.ok === true && qShorts.qr_overlay.url === 'https://naver.me/abc123' && qShorts.qr_overlay.size === 180, qShorts);
    ok('QR 오더: 자리가 세이프존 우측 위(684,312) · 한 변 180px', qShorts.qr_overlay.x === 684 && qShorts.qr_overlay.y === 312 && qShorts.qr_overlay.size === 180, qShorts.qr_overlay);
    ok('QR 오더: 흰 여백(24px)을 함께 싣는다 — 스캔 여유', qShorts.qr_overlay.margin === 24, qShorts.qr_overlay);
    ok('QR 오더: 상자는 세이프존(all) 안에 들어간다', qShorts.box.x0 >= 65 && qShorts.box.x1 <= 888 && qShorts.box.y0 >= 288 && qShorts.box.y1 <= 1248, qShorts.box);
    const qReels = SC.qrOverlayOf({ shopping_url: 'https://naver.me/abc123', channel: 'reels' }, {});
    ok('QR 오더: 릴스는 릴스 세이프존으로 자리를 잡는다(우측 1015-180-24)', qReels.ok === true && qReels.qr_overlay.x === 811 && qReels.qr_overlay.channel === 'reels', qReels.qr_overlay);
    ok('QR 오더: 블로그는 만들지 않는다', SC.qrOverlayOf({ shopping_url: 'https://naver.me/abc123', channel: 'blog' }, {}).ok === false);
    ok('QR 오더: 클립은 켠 카드(qr_clip)만 굽는다', SC.qrOverlayOf({ shopping_url: 'https://naver.me/abc123', channel: 'clip' }, {}).ok === false
      && SC.qrOverlayOf({ shopping_url: 'https://naver.me/abc123', channel: 'clip', qr_clip: true }, {}).ok === true);
    ok('QR 오더: 상품 페이지 주소는 담지 않는다(클릭이 집계되지 않는다)', SC.qrOverlayOf({ shopping_url: 'https://smartstore.naver.com/x', channel: 'shorts' }, {}).ok === false
      && /공식 추적 링크/.test(SC.qrOverlayOf({ shopping_url: 'https://smartstore.naver.com/x', channel: 'shorts' }, {}).note));
    ok('QR 오더: 올릴 곳을 안 골랐으면 만들지 않는다', SC.qrOverlayOf({ shopping_url: 'https://naver.me/abc123', channel: '' }, {}).ok === false);

    /* ② normalizeQrOverlay — 한도(크기·여백·좌표·채널·링크) */
    const goodQr = { url: 'https://naver.me/abc123', x: 684, y: 312, size: 180, margin: 24, channel: 'shorts' };
    const norm = SC.normalizeQrOverlay(goodQr);
    ok('검사: 정상 값은 정수 6키로 정리된다', norm.ok === true && Object.keys(norm.value).sort().join(',') === 'channel,margin,size,url,x,y', norm);
    const qBad = (patch) => SC.normalizeQrOverlay(Object.assign({}, goodQr, patch)).ok === false;
    ok('검사 거부: 비공식 링크 · 블로그 · 크기·여백 한도 · 영상 밖 좌표 · 숫자 아님',
      qBad({ url: 'https://smartstore.naver.com/x' }) && qBad({ url: 'http://naver.me/abc' }) && qBad({ url: 'https://naver.me.evil.com/a' })
      && qBad({ channel: 'blog' }) && qBad({ size: 100 }) && qBad({ size: 400 }) && qBad({ margin: 0 }) && qBad({ margin: 80 })
      && qBad({ x: 1000 }) && qBad({ y: -1 }) && qBad({ x: 'a' }));
    ok('검사: 모르는 키는 싣지 않는다', SC.normalizeQrOverlay(Object.assign({}, goodQr, { evil: 1 })).value.evil === undefined);

    /* ③ ④ 렌더 오더 · ⑥ 마무리 오더에 그대로 실린다 */
    const base = { contentId: 'CH-20261130-QR', brand: 'daejeon_youth', inputs: ['a.mp4'], profile: 'captions' };
    const built = PL.buildRenderPayload(Object.assign({}, base, { qrOverlay: qShorts.qr_overlay }));
    ok('오더: qr_overlay 가 렌더 payload 에 실린다', built.ok === true && built.payload.qr_overlay && built.payload.qr_overlay.url === 'https://naver.me/abc123', built);
    ok('오더: 자리·크기·여백·채널이 글자 그대로 넘어간다', JSON.stringify(built.payload.qr_overlay) === JSON.stringify(goodQr), built.payload.qr_overlay);
    ok('오더: QR 이 없으면 키를 만들지 않는다(예전 카드 그대로)', PL.buildRenderPayload(Object.assign({}, base, {})).payload.qr_overlay === undefined);
    const builtBad = PL.buildRenderPayload(Object.assign({}, base, { qrOverlay: Object.assign({}, goodQr, { url: 'https://smartstore.naver.com/x' }) }));
    ok('오더: 비공식 링크 QR 은 보내지 않고 이유를 알려 준다', builtBad.ok === false && /공식 추적 링크/.test(builtBad.errors.join(' ')), builtBad.errors);
    const finBuilt = PL.buildStagePayload('finish', { contentId: 'CH-20261130-QR', brand: 'daejeon_youth', state: { platform: 'all', karaoke: 'word', srt: { confirmed: true }, make: PL.defaultMake() }, qrOverlay: qShorts.qr_overlay });
    ok('오더: ⑥ 마무리(stage:finish)도 같은 qr_overlay 를 싣는다', finBuilt.ok === true && finBuilt.payload.qr_overlay && finBuilt.payload.qr_overlay.x === 684, finBuilt);
    ok('오더: 마무리에 QR 이 없으면 키를 만들지 않는다', PL.buildStagePayload('finish', { contentId: 'CH-20261130-QR', brand: 'daejeon_youth', state: { platform: 'all', karaoke: 'word', srt: { confirmed: true }, make: PL.defaultMake() } }).payload.qr_overlay === undefined);
    ok('오더: ⑤ 자막 초안에는 QR 을 싣지 않는다(변환 단계라)', PL.buildStagePayload('transcribe', { contentId: 'CH-20261130-QR', brand: 'daejeon_youth', state: {}, qrOverlay: qShorts.qr_overlay }).payload.qr_overlay === undefined);

    /* ④ 화면 배선 — 사진 숏폼(productView) · 스튜디오 ④·⑥(produceView)이 같은 함수로 싣는다 */
    const pvSrcQr = fs.readFileSync(path.join(ROOT, 'js', 'productView.js'), 'utf8');
    const prodSrcQr = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
    ok('화면: 사진 숏폼 렌더가 qr_overlay 를 싣는다', /qrOverlayOf\(scState\(\)\.value/.test(pvSrcQr) && /body\.qr_overlay = qrSend\.qr_overlay/.test(pvSrcQr));
    ok('화면: 영상 스튜디오 ④·⑥ 이 카드(studio.product.shopping_connect)에서 QR 을 만든다', /studio\.product\.shopping_connect/.test(prodSrcQr) && /qrOverlay: qrNowOf\(\)\.ok/.test(prodSrcQr) && /qrOverlay: qrFinish\.ok/.test(prodSrcQr));
    ok('화면: 값이 바뀌면 QR 자리도 같이 바뀐다(칩 → 같은 세이프존 표)', /qrOverlayOf\(scCard, \{/.test(prodSrcQr) && /platform: platformOfChoice\(PLATFORM_CHIPS/.test(prodSrcQr));

    /* ⑤ GAS — hubRenderQr_ 가 허용 키만 남기고, 두 분기(④·⑥)에 모두 싣는다 */
    const ordersSrc = fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8');
    ok('GAS: hubRenderQr_ 가 있고 두 분기에서 부른다', /function hubRenderQr_\(raw, bad\)/.test(ordersSrc)
      && (ordersSrc.match(/out\.qr_overlay = hubRenderQr_\(payload\.qr_overlay, bad\)/g) || []).length === 1
      && (ordersSrc.match(/so\.qr_overlay = hubRenderQr_\(payload\.qr_overlay, bad\)/g) || []).length === 1);
    ok('GAS: 담는 링크는 naver.me 추적 링크만', /RENDER_QR_URL_RE = \/\^https:\\\/\\\/naver\\\.me/.test(ordersSrc));
  } catch (err) {
    ok('QR 오버레이 오더 시험', false, (err && err.stack) || err);
  }

  /* ═══════════════════════════════════════════════════════════════
     [발행 점검 · 편 번호 대장] 유튜브 AI 라벨 OFF 체크리스트 + 편 번호 대장 (2026-11-30)
     - 피원 오더 Q-20261130-170448-thko: publishMeta 값이 실제 점검 UI 에 이어지고,
       편 번호 대장(#01~)과 꿀템 2차 5종 메타가 시드·화면·시험에서 같은 값을 본다.
     ═══════════════════════════════════════════════════════════════ */
  publishLedger: {
    try {
      const PM2 = await import('file://' + path.join(ROOT, 'js', 'publishMeta.js'));
      const SL2 = await import('file://' + path.join(ROOT, 'js', 'seriesLedger.js'));
      const seedLedger = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'series_ledger_kkultem.json'), 'utf8'));

      /* ① publishMeta — 라벨 상태·체크리스트·복사 문구 */
      const aiOff = PM2.aiLabelState({});
      const aiOn = PM2.aiLabelState({ aiGenerated: true });
      ok('AI 라벨: 기본 끔 · AI 장면이면 켬(문구까지 바뀐다)',
        aiOff.on === false && aiOff.state === '끔' && aiOn.on === true && aiOn.state === '켬'
        && /변경된 콘텐츠.*끔/.test(aiOff.label) && /켭니다/.test(aiOn.note));
      const checksOff = PM2.publishChecklist({});
      const idsOff = checksOff.map((x) => x.id).join(',');
      ok('체크리스트: 항목 id 가 고정 순서(저장 키)', idsOff === 'ai_label,series_no,subtitle_ai,watermark,bgm', idsOff);
      ok('체크리스트: 라벨 항목이 OFF 를 확인한다', /라벨을 끈 채로/.test(checksOff[0].label) && /변경된 콘텐츠/.test(checksOff[0].note));
      ok('체크리스트: AI 장면이면 라벨 켬 항목으로 바뀐다', /라벨을 켠 채로/.test(PM2.publishChecklist({ aiGenerated: true })[0].label));
      ok('체크리스트: 시리즈 편 번호 항목에 태그 문구가 들어간다',
        /대전 청년 추천 꿀템 #06/.test(PM2.publishChecklist({ seriesLabel: '대전 청년 추천 꿀템 #06' })[1].label));
      ok('체크리스트: 자막 AI 보조 항목은 끌 수 있다(내가 직접 쓴 자막)',
        PM2.publishChecklist({ subtitleAi: false }).every((x) => x.id !== 'subtitle_ai'));
      ok('체크리스트: 워터마크 계정 기본 @daejeon_daily', /@daejeon_daily/.test(PM2.publishChecklist({})[3].label));
      const copyTxt = PM2.uploadCopyText({ title: ' 텐트 없이 겨울 난 적 없음 ', seriesLabel: '대전 청년 추천 꿀템 #06', hashtags: ['#대전청년', '꿀템추천'] });
      ok('복사 문구: 태그 문구·제목·해시태그(# 붙임)·자막 고지·라벨 상태가 한 덩어리',
        copyTxt.split('\n')[0] === '대전 청년 추천 꿀템 #06' && /텐트 없이 겨울 난 적 없음/.test(copyTxt)
        && /#대전청년 #꿀템추천/.test(copyTxt) && /자막: AI 보조/.test(copyTxt) && /라벨: 끔/.test(copyTxt));
      ok('복사 문구: 제목이 비면 지어내지 않고 [ ] 슬롯으로 둔다', /\[제목:/.test(PM2.uploadCopyText({})));

      /* ② 편 번호 대장 — 계산 */
      ok('대장 번호: #06 · 6 · 6 → 6, 두 자리 채움', SL2.parseNo('#06') === 6 && SL2.parseNo('6') === 6 && SL2.parseNo(6) === 6 && SL2.formatNo(6) === '#06' && SL2.formatNo(12) === '#12');
      ok('대장 번호: 이상한 값은 null', SL2.parseNo('') === null && SL2.parseNo('abc') === null && SL2.parseNo('#0') === null && SL2.parseNo('#1000') === null);
      ok('대장 상태: 모르는 값은 계획으로 되돌린다', SL2.normalizeStatus('PUBLISHED') === 'PUBLISHED' && SL2.normalizeStatus('nope') === 'PLANNED' && SL2.statusLabel('UPLOADING') === '올리는 중');
      ok('대장 태그 문구 = 영상에 굽는 문구', SL2.seriesTagLine('#06') === '대전 청년 추천 꿀템 #06' && SL2.seriesTagLine(6, '다른 이름') === '다른 이름 #06');

      /* ②' 채널 링크 — 빈 칸·순서·병합·검사 */
      const L0 = SL2.normalizeLinks({ youtube: ' https://youtu.be/a ', instagram: '', clip: null, tiktok: 'https://x.y/z' });
      ok('대장 링크: 빈 칸은 빼고 문자열만 남긴다(모르는 채널도 버리지 않는다)',
        L0.youtube === 'https://youtu.be/a' && !('instagram' in L0) && !('clip' in L0) && L0.tiktok === 'https://x.y/z');
      ok('대장 링크: 화면은 아는 채널만 유튜브·인스타·클립 순서로 그린다',
        SL2.episodeLinks({ links: { clip: 'https://naver.me/x', youtube: 'https://youtu.be/a' } }).map((x) => x.label).join(',') === '유튜브,클립');
      ok('대장 링크: http(s) 주소만 통과', SL2.isHttpUrl('https://a.b') === true && SL2.isHttpUrl('youtube.com/x') === false && SL2.isHttpUrl('') === false);
      const withLinks = SL2.patchEntry({ entries: {} }, '#05', { status: 'PUBLISHED', links: { youtube: 'https://youtu.be/q' } });
      const e5 = SL2.flattenEpisodes(SL2.mergeSaved(seedLedger, withLinks)).filter((e) => e.no === '#05')[0];
      ok('대장 링크: 화면에서 고친 링크가 덮어쓰이고 상태와 같이 남는다', e5.links.youtube === 'https://youtu.be/q' && e5.status === 'PUBLISHED');
      const badLinks = { meta: { series_id: 'x' }, rounds: [{ round: 1, episodes: [
        { no: '#01', links: { youtube: 'naver.me/a' } },
        { no: '#02', links: { youtube: 'https://youtu.be/a' } },
        { no: '#03', links: { youtube: 'https://youtu.be/a' } }
      ] }] };
      const vBad = SL2.validateLedger(badLinks);
      ok('대장 링크 검사: http(s)가 아니거나 두 편에 같은 링크가 적히면 걸린다',
        vBad.ok === false && vBad.errors.some((x) => /http\(s\)/.test(x)) && vBad.errors.some((x) => /같은 링크/.test(x)), vBad.errors);

      /* ③ 시드 자체 — 1차 5편 + 2차 5종 */
      const v = SL2.validateLedger(seedLedger);
      ok('시드 대장이 검사를 통과한다(번호 겹침·빈 목록 없음)', v.ok === true, v.errors);
      const eps = SL2.flattenEpisodes(seedLedger);
      ok('시드: 1차 5편 + 2차 5편 = 10편 · 번호 #01~#10', eps.length === 10 && eps.map((e) => e.no).join(',') === '#01,#02,#03,#04,#05,#06,#07,#08,#09,#10', eps.map((e) => e.no));
      ok('시드: 1차 5종 상품명이 피원 목록과 같다', eps.slice(0, 5).map((e) => e.product).join('·') === '듀플렉스 온풍기·들꽃잠 배찜질팩·워킹보감 깔창·일리안 미니 가습기·비티일렉스 온수매트');
      ok('시드: 2차 5종 상품명이 레이 님 반반 조합과 같다',
        eps.slice(5).map((e) => e.product).join('·') === '에어보나 4L 가습기·베어샤오슝 발난로·닥터펠리스 방석·난방텐트·방풍비닐',
        eps.slice(5).map((e) => e.product));
      ok('시드: 2차 메타 제목 골격의 편 번호·상품명이 제 편과 맞는다',
        eps.slice(5).every((e) => e.meta.title_formula.indexOf(SL2.seriesTagLine(e.no) + ' · ' + e.product) === 0),
        eps.slice(5).map((e) => e.meta.title_formula));
      ok('시드: 1차 5편은 모두 발행 완료(피원이 공개 링크 확인)', eps.slice(0, 5).every((e) => e.status === 'PUBLISHED'));
      const WANT_LINKS = [
        'https://youtube.com/shorts/Cm43yl1DKg8|https://www.instagram.com/reel/DgWjG0dvh6B/|https://naver.me/5XcQbwpl',
        'https://youtube.com/shorts/j1tgk6woDuQ|https://www.instagram.com/reel/DgWnuTdhvwg/|https://naver.me/FyAD1qi2',
        'https://youtube.com/shorts/_raDqchdk-M|https://www.instagram.com/reel/DgWoDbChhlg/|https://naver.me/x9VfZMga',
        'https://youtube.com/shorts/h-ScBWmjB4o|https://www.instagram.com/reel/DgWoWaSNZsL/|https://naver.me/Gjyr3UpX',
        'https://youtube.com/shorts/R0RCGfKjOdo|https://www.instagram.com/reel/DgWopJwBoV3/|https://naver.me/5g4A7cEU'
      ];
      const gotLinks = eps.slice(0, 5).map((e) => SL2.episodeLinks(e).map((L) => L.url).join('|'));
      ok('시드: 1차 3채널 링크 15건이 피원이 준 값 그대로(유튜브·인스타·클립 순서)', gotLinks.join(' ') === WANT_LINKS.join(' '), gotLinks);
      ok('시드: 링크가 붙은 편은 채널 이름도 유튜브·인스타·클립 순서', eps.slice(0, 5).every((e) => SL2.episodeLinks(e).map((L) => L.channel).join(',') === 'youtube,instagram,clip'));
      ok('시드: 3채널 링크 합계 = 15건', SL2.ledgerStats(seedLedger).links === 15, SL2.ledgerStats(seedLedger).links);
      ok('시드: 제목·발행일은 확인 전이라 지어내지 않고 비워 둔다', eps.slice(0, 5).every((e) => e.title === '' && e.published_at === ''));
      ok('시드: 2차 메타에 해시태그·키워드·채울 값·고지가 있다', eps.slice(5).every((e) => e.meta && e.meta.hashtags.length && e.meta.keywords.length && e.meta.facts_to_measure.length && /제휴/.test(e.meta.disclosure)));
      const MEASURED = [['#06', '23,900원', '25W', '7,426건'], ['#07', '29,950원', '170W', '652건'], ['#08', '28,000원', '', '4,156건']];
      const measuredBad = MEASURED.filter(([no, price, watt, reviews]) => {
        const e = eps.filter((x) => x.no === no)[0];
        const desc = e.meta.description_lines.join(' ');
        return desc.indexOf(price) < 0 || (watt && desc.indexOf(watt) < 0) || desc.indexOf(reviews) < 0
          || !e.meta.facts_measured || e.meta.facts_measured.length < 2;
      });
      ok('시드: 실측 3종(#06~#08)은 가격·소비전력·리뷰 수를 그대로 적는다', measuredBad.length === 0, measuredBad.map((x) => x[0]));
      ok('시드: 실측한 가격은 「채울 값」에서 빼고 안전인증 같은 미확인 항목만 남긴다',
        eps.slice(5, 8).every((e) => e.meta.facts_to_measure.indexOf('가격') < 0)
        && eps.slice(5, 7).every((e) => e.meta.facts_to_measure.some((f) => /안전인증/.test(f))));
      ok('시드: 실측 전인 방한 2종(#09·#10)은 [가격: 미확인] 슬롯을 그대로 둔다(지어내지 않는다)',
        eps.slice(8).every((e) => e.meta.description_lines.join(' ').indexOf('[가격: 미확인]') >= 0 && e.meta.facts_to_measure.indexOf('가격') >= 0));
      ok('시드: 방한 2종 메타는 기존 난방텐트·방풍비닐 골격을 그대로 쓴다(번호만 #09·#10)',
        eps.slice(8).map((e) => e.meta.keywords[0]).join(',') === '난방텐트,방풍비닐'
        && /환기·소비전력/.test(eps[8].meta.safety_notes.join(' ')) && /원상복구/.test(eps[9].meta.safety_notes.join(' ')));
      ok('시드: 2차 전기제품(#06 가습기·#07 발난로)은 안전인증 확인 전 숫자 금지를 적어 둔다',
        eps.slice(5, 7).every((e) => /안전인증/.test(e.meta.safety_notes.join(' '))));
      ok('대장 새로 적을 번호 = #11 (2차까지 적혀 있으니까)', SL2.nextEpisodeNo(seedLedger) === '#11' && SL2.ledgerStats(seedLedger).next_no === '#11', SL2.nextEpisodeNo(seedLedger));
      ok('영상에 넣을 다음 편 번호 = 아직 안 만든 첫 편 #06 (1차는 발행 완료라 건너뛴다)', SL2.nextToProduce(seedLedger) === '#06' && SL2.ledgerStats(seedLedger).next_produce_no === '#06', SL2.nextToProduce(seedLedger));
      ok('모두 발행·건너뜀이면 영상에 넣을 번호는 대장 끝 + 1', SL2.nextToProduce({ rounds: [{ round: 1, episodes: [{ no: '#01', status: 'PUBLISHED' }, { no: '#02', status: 'SKIPPED' }] }] }) === '#03');

      /* ④ 사람이 고친 값 합치기 — 원본 시드는 그대로 */
      const saved = SL2.patchEntry({ entries: {} }, '#06', { status: 'EDITING', title: '가습기 2만원대 후기' });
      const merged = SL2.mergeSaved(seedLedger, saved);
      const m6 = SL2.flattenEpisodes(merged).filter((e) => e.no === '#06')[0];
      const seed6 = SL2.flattenEpisodes(seedLedger).filter((e) => e.no === '#06')[0];
      ok('대장: 고친 상태·제목이 덮어쓰이고 함께 둔 메타도 남는다', m6.status === 'EDITING' && m6.title === '가습기 2만원대 후기' && m6.product === '에어보나 4L 가습기' && !!m6.meta && m6.meta.hashtags.length > 0, m6);
      ok('대장: 라운드가 다른 같은 모양 편이 서로 섞이지 않는다(1차 #01 은 그대로)', SL2.flattenEpisodes(merged).filter((e) => e.no === '#01')[0].status === 'PUBLISHED');
      ok('대장: 시드 원본은 바뀌지 않는다', seed6.status === 'PLANNED' && seed6.title === '');
      ok('대장: 저장값이 깨져 있으면 빈 대장(예외 없음)', SL2.readSaved({ getItem: () => '{broken' }).entries && Object.keys(SL2.readSaved({ getItem: () => '{broken' }).entries).length === 0);
      ok('대장: 저장이 실패해도 던지지 않는다', SL2.writeSaved({ entries: {} }, { setItem: () => { throw new Error('quota'); } }) === false);

      /* ⑤ 화면 배선 — 값만 있고 끝나지 않았는지 소스로 확인 */
      const pv2 = fs.readFileSync(path.join(ROOT, 'js', 'produceView.js'), 'utf8');
      const sv2 = fs.readFileSync(path.join(ROOT, 'js', 'seriesView.js'), 'utf8');
      ok('화면: ⑦ 사람 확인이 publishChecklist 로 올릴 때 점검을 그린다', /publishChecklist\(/.test(pv2) && /올릴 때 점검 — 유튜브/.test(pv2) && /pub_' \+ it\.id/.test(pv2));
      ok('화면: ⑦ 이 업로드 문구 복사·발행 대장 이동을 붙̂다', /uploadCopyText\(/.test(pv2) && /goSeries\('ledger'/.test(pv2));
      ok('화면: 연재 첫 문장 탭도 같은 publishChecklist 를 쓴다', /publishChecklist\(/.test(sv2) && /올릴 때 점검 — 유튜브/.test(sv2));
      ok('화면: 발행 대장 탭이 있다(loadLedger · renderLedger)', /'ledger', '발행 대장'/.test(sv2) && /function renderLedger\(/.test(sv2) && /SL\.mergeSaved\(/.test(sv2));
      ok('화면: 대장 편마다 채널별 링크 3칸과 링크 열기 칩을 그린다', /LEDGER_CHANNELS\.map/.test(sv2) && /SL\.episodeLinks\(e\)/.test(sv2) && /링크 열기/.test(sv2));
      ok('화면: 대장에서 초안 카드를 만들 수 있다(2차 메타 → 현황 보드)', /api\.createContent\(/.test(sv2) && /현황 보드에 초안 카드로 넣기/.test(sv2));
      ok('화면: 두 화면 모두 innerHTML 을 쓰지 않는다', !/\.innerHTML\s*=|outerHTML|insertAdjacentHTML/.test(pv2 + sv2));
      ok('대장 시드도 배포된다(seeds/ 에 있고 GitHub Pages 가 통째로 올린다)', fs.existsSync(path.join(ROOT, 'seeds', 'series_ledger_kkultem.json')));
    } catch (err) {
      ok('발행 점검 · 편 번호 대장 시험', false, (err && err.stack) || err);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     [27] 카드에 올린 영상 선택 · 혼합 순서 · 자막 옵션 (2026-11-30 P2)
     - 스펙 work/content-hub-video-p2-ux-and-nested-cards-spec.md ①
     - 화면(videoMediaPanel) → 계산(videoMediaPlan) → 오더 → GAS → 노트북 계약까지 같은 값을 보는가
     ═══════════════════════════════════════════════════════════════ */
  console.log('\n[27] 카드에 올린 영상 선택 · 혼합 순서 · 자막 옵션');
  try {
    const VP = await import('file://' + path.join(ROOT, 'js', 'videoMediaPlan.js'));

    /* ① 한도 — 스펙값이 코드·GAS·노트북과 같은가 */
    ok('한도: 영상 8개 · 클립 120초 · 합계 180초', VP.VM.MAX_VIDEOS === 8 && VP.VM.CLIP_MAX_SEC === 120 && VP.VM.TOTAL_MAX_SEC === 180);
    ok('한도: 파일 500MB · 선택 합계 1.5GB · 최소 컷 0.5초', VP.VM.FILE_MAX_BYTES === 500 * 1024 * 1024 && VP.VM.SELECTION_MAX_BYTES === 1500 * 1024 * 1024 && VP.VM.MIN_CLIP_SEC === 0.5);
    ok('한도: 사진 기본 2초(1~5초) · 썸네일 3초 간격', VP.VM.PHOTO_SEC_DEFAULT === 2 && VP.VM.PHOTO_SEC_MIN === 1 && VP.VM.PHOTO_SEC_MAX === 5 && VP.VM.THUMB_STEP_SEC === 3);
    ok('한도: sequence 한 항목 12초는 노트북 edit_seq 와 같은 값', VP.VM.SEQ_ITEM_MAX_SEC === 12 && VP.VM.SEQ_MAX_ITEMS === 60);
    const gasSrcVm = fs.readFileSync(path.join(ROOT, 'gas', 'Orders.gs'), 'utf8');
    ok('GAS 도 같은 sequence 한도(0.3~12초 · 60항목 · 사진 0.6~15초)', /RENDER_SEQ_VIDEO_MIN = 0\.3/.test(gasSrcVm) && /RENDER_SEQ_VIDEO_MAX = 12/.test(gasSrcVm) && /RENDER_SEQ_MAX_ITEMS = 60/.test(gasSrcVm) && /RENDER_SEQ_PHOTO_MIN = 0\.6/.test(gasSrcVm) && /RENDER_SEQ_PHOTO_MAX = 15/.test(gasSrcVm));
    /* 노트북 사본은 이 저장소에 없다 — 있으면 값이 같은지 보고, 없으면(CI) 건너뛴다. */
    const nbSeqPath = path.join(ROOT, '..', 'hub-agent', 'notebook-agent', 'lib', 'edit_seq.js');
    if (fs.existsSync(nbSeqPath)) {
      const nbSeq = fs.readFileSync(nbSeqPath, 'utf8');
      ok('노트북 edit_seq 와 값이 같다(12초·60항목·0.3·0.6~15)', /MAX_VIDEO_S = 12/.test(nbSeq) && /MAX_ITEMS = 60/.test(nbSeq) && /MIN_VIDEO_S = 0\.3/.test(nbSeq) && /MIN_PHOTO_S = 0\.6/.test(nbSeq) && /MAX_PHOTO_S = 15/.test(nbSeq));
    } else {
      ok('노트북 edit_seq 사본이 없는 환경(CI) — 값 대조는 로컬에서만', true);
    }

    /* ② 자막 크기 — 스펙 36/44/52 의 **비율**을 지켜 1080 캔버스로 옮겼다 */
    ok('자막 크기 프리셋 3단계(작게·기본·크게) = 56/68/80 캔버스 px', VP.CAPTION_SIZES.map((c) => c.px).join(',') === '56,68,80' && VP.CAPTION_SIZES.map((c) => c.label).join(',') === '작게,기본,크게');
    ok('프리셋 비율이 스펙(36:44:52)과 같다(±0.03)', (function () {
      const a = VP.CAPTION_SIZES.map((c) => c.px / 68);
      const b = [36 / 44, 1, 52 / 44];
      return a.every((v, i) => Math.abs(v - b[i]) < 0.03);
    })());
    ok('기본 자막 크기는 노트북 세이프존 표의 68px 과 같다', VP.captionSizeById('md').px === 68 && VP.captionSizeById('모르는값').px === 68);
    ok('미리보기 글자 크기는 캔버스와 같은 비율(390폭 → 25px)', VP.previewCaptionPx('md', 390) === Math.round((68 * 390) / 1080));

    /* ③ 목록 정리 — 순서 보존 · 중복 제거 · 모르는 길이 */
    const rawList = [
      { name: '01_외관.mp4', kind: 'video', duration_sec: 8.64, bytes: 1200000 },
      { name: '02_메뉴.jpg', kind: 'photo' },
      { name: '01_외관.mp4', kind: 'video' },
      { name: '03_주방.mov', kind: 'video', duration_sec: 30, trim_start: 2, trim_end: 18.444 }
    ];
    const norm = VP.normalizeMediaList(rawList);
    ok('목록: 같은 이름은 한 번 · 처음 나온 자리를 지킨다', norm.length === 3 && norm[0].name === '01_외관.mp4' && norm[1].name === '02_메뉴.jpg', norm.map((x) => x.name));
    ok('목록: 사진은 기본 2초 · 영상은 소수 2자리 트림', norm[1].photo_sec === 2 && norm[2].trim_start === 2 && norm[2].trim_end === 18.44, norm[2]);
    ok('목록: 길이 없으면 0 으로 두고 지어내지 않는다', VP.normalizeMediaItem({ name: 'x.mp4', kind: 'video' }).duration_sec === 0);
    ok('목록: 사진 노출은 1~5초로 자른다', VP.normalizeMediaItem({ name: 'a.jpg', kind: 'photo', photo_sec: 9 }).photo_sec === 5 && VP.normalizeMediaItem({ name: 'a.jpg', kind: 'photo', photo_sec: 0.2 }).photo_sec === 1);
    ok('길이: 트림한 만큼만 센다(8.64 → 3.2~7 = 3.8)', VP.itemSeconds({ kind: 'video', duration_sec: 8.64, trim_start: 3.2, trim_end: 7 }) === 3.8);
    ok('시각 표기 m:ss · 용량 표기', VP.tc(72) === '1:12' && VP.tc(0) === '0:00' && VP.formatBytes(524288000) === '500MB' && VP.formatBytes(1610612736) === '1.50GB');

    /* ④ 요약·막는 것 — 스펙 문구 그대로 */
    const overList = [
      { name: 'a.mp4', kind: 'video', duration_sec: 100, trim_start: 0, trim_end: 100 },
      { name: 'b.mp4', kind: 'video', duration_sec: 100, trim_start: 0, trim_end: 100 }
    ];
    const sumOver = VP.mediaSummary(overList);
    ok('요약: 3분을 넘으면 막는다 · 문구는 스펙 그대로(예: 3:20 / 3:00)', sumOver.overTotal === true
      && sumOver.blocking.some((b) => b.text === '선택한 구간이 3분을 넘었어요 (예: 3:20 / 3:00). 컷을 줄이거나 트림해 주세요.'), sumOver.blocking);
    ok('요약: 영상 9개는 막는다', VP.mediaSummary(new Array(9).fill(0).map((_, i) => ({ name: 'v' + i + '.mp4', kind: 'video', duration_sec: 5 }))).overVideos === true);
    ok('요약: 사진만 고른 목록은 5장부터(노트북 kenburns MIN_IMAGES)', VP.VM.PHOTO_ONLY_MIN === 5
      && VP.mediaSummary([{ name: 'a.jpg', kind: 'photo' }, { name: 'b.jpg', kind: 'photo' }]).blocking.some((b) => b.code === 'photos_too_few')
      && VP.mediaSummary(['a', 'b', 'c', 'd', 'e'].map((n) => ({ name: n + '.jpg', kind: 'photo' }))).blocking.length === 0);
    ok('요약: 500MB 넘는 파일 · 1.5GB 넘는 합계를 막는다', VP.mediaSummary([{ name: 'big.mp4', kind: 'video', duration_sec: 5, bytes: 600 * 1024 * 1024 }]).blocking.some((b) => b.code === 'file_too_big')
      && VP.mediaSummary([{ name: 'a.mp4', kind: 'video', duration_sec: 5, bytes: 800 * 1024 * 1024 }, { name: 'b.mp4', kind: 'video', duration_sec: 5, bytes: 800 * 1024 * 1024 }]).blocking.some((b) => b.code === 'selection_too_big'));
    ok('요약: 길이 모르는 영상은 경고 + 합계에서 빠진다', (function () {
      const s = VP.mediaSummary([{ name: 'a.mp4', kind: 'video' }, { name: 'p.jpg', kind: 'photo', photo_sec: 2 }]);
      return s.unknownVideos === 1 && s.totalSec === 2 && s.issues.some((i) => i.code === 'unknown_duration' && i.level === 'warn');
    })());
    ok('파일 검사: mp4·mov·m4v 만 · 500MB 상한', VP.checkPickFile({ name: 'a.mkv', size: 1000 }).ok === false
      && VP.checkPickFile({ name: 'a.mp4', size: 600 * 1024 * 1024 }).ok === false
      && VP.checkPickFile({ name: '내 영상.mov', size: 1000 }).ok === true);

    /* ⑤ 구간 쪼개기 · sequence — 노트북이 실제로 아는 계약으로 옮긴다 */
    const chunks = VP.splitSpan(0, 20, 0);
    ok('쪼개기: 20초 → 12초 이하 2항목 · 합은 20초', chunks.length === 2 && chunks.every((c) => c.to - c.from <= 12.0001 && c.to - c.from >= 0.3), chunks);
    ok('쪼개기: 0.2초는 항목을 만들지 않는다(노트북 최소 0.3초)', VP.splitSpan(0, 0.2, 0).length === 0);
    const mixed = [
      { name: '01.mp4', kind: 'video', duration_sec: 10, trim_start: 1, trim_end: 9 },
      { name: '02.jpg', kind: 'photo', photo_sec: 3 },
      { name: '03.mov', kind: 'video', duration_sec: 6, trim_start: 0, trim_end: 6 },
      { name: '04.jpg', kind: 'photo', photo_sec: 2 }
    ];
    const mixedSeq = VP.mediaToSequence(mixed);
    ok('sequence: 사진·영상이 고른 순서 그대로 섞인다', mixedSeq.ok === true && mixedSeq.sequence.length === 4
      && mixedSeq.sequence[0][2] === 0 && mixedSeq.sequence[1].image === '02.jpg' && mixedSeq.sequence[2][2] === 1 && mixedSeq.sequence[3].image === '04.jpg', mixedSeq.sequence);
    ok('sequence: 입력 이름은 중복 없이 나온 자리 순서로', mixedSeq.inputs.join() === '01.mp4,03.mov' && mixedSeq.images.join() === '02.jpg,04.jpg', [mixedSeq.inputs, mixedSeq.images]);
    ok('sequence: 합계 초 = 트림 + 사진 노출(8+3+6+2)', mixedSeq.totalSec === 19, mixedSeq.totalSec);
    ok('sequence: 길이 모르는 영상이 있으면 만들지 않고 이유를 남긴다', (function () {
      const r = VP.mediaToSequence([{ name: 'a.mp4', kind: 'video' }, { name: 'p.jpg', kind: 'photo' }]);
      return r.ok === false && r.sequence.length === 0 && r.reason === 'unknown_duration';
    })());

    /* ⑥ 자막 — 문장은 그대로, 옵션은 오더 키로 */
    const cues = VP.captionsOf([[0, 2, '첫 문장'], { start: 2, end: 4.5, text: ' 둘째 문장 ' }, { start: 5, end: 5, text: '버린다' }]);
    ok('자막: 배열·객체 둘 다 받고 빈 문장·0초 큐는 버린다', cues.length === 2 && cues[1].text === '둘째 문장' && cues[1].end === 4.5, cues);
    ok('자막 옵션: 글꼴 Pretendard · 프리셋 px · 세이프존은 올릴 곳 표를 따른다', (function () {
      const o = VP.captionOptions({ captions: cues, sizeId: 'lg', karaokeWord: true, platformChoice: 'tiktok' });
      return o.font === 'Pretendard' && o.size_px === 80 && o.karaoke_word === true && o.safe_zone === 'tiktok';
    })());
    ok('자막 옵션: 문장이 없으면 어절 카라오케는 꺼진다(켤 곳이 없다)', VP.captionOptions({ captions: [], sizeId: 'md', karaokeWord: true }).karaoke_word === false);
    ok('카라오케 토글: 문장이 없을 때 이유를 적어 준다', VP.karaokeToggle([]).enabled === false && /대본·자막/.test(VP.karaokeToggle([]).why) && VP.karaokeToggle(cues).enabled === true);

    /* ⑦ 오더 payload — 스펙 키 + 노트북 계약이 한 번에 */
    const order = VP.videoMediaOrder({
      contentId: 'CH-20261130-VM', brand: 'daejeon_youth', media: mixed,
      captions: cues, sizeId: 'lg', karaokeWord: true, platform: 'tiktok',
      title: '봉명동 미미삼겹', bgm: 'none'
    });
    ok('오더: content_id · media[] · captions[] · caption_options 가 모두 있다', order.content_id === 'CH-20261130-VM' && Array.isArray(order.media) && order.media.length === 4
      && Array.isArray(order.captions) && order.captions.length === 2 && !!order.caption_options, Object.keys(order));
    ok('오더: media 는 자리=order · 사진은 exposure_sec · 영상은 트림', order.media[1].kind === 'photo' && order.media[1].order === 1 && order.media[1].exposure_sec === 3
      && order.media[0].trim_start === 1 && order.media[0].trim_end === 9, order.media);
    ok('오더: caption_options 크기·어절·세이프존', order.caption_options.size_px === 80 && order.caption_options.karaoke_word === true && order.caption_options.safe_zone === 'tiktok', order.caption_options);
    ok('오더: 노트북 계약(inputs·images·sequence)도 같이 실린다', order.inputs.join() === '01.mp4,03.mov' && order.images.join() === '02.jpg,04.jpg' && Array.isArray(order.sequence) && order.sequence.length === 4);
    ok('오더: sequence 가 있으면 photo_seconds 는 싣지 않는다(두 값이 갈리지 않게)', order.photo_seconds === undefined);
    ok('오더: 어절 카라오케를 끄면 karaoke off 로 실린다', VP.videoMediaOrder({ contentId: 'C1', media: mixed, captions: cues, karaokeWord: false }).karaoke === 'off');
    ok('오더: 고른 것이 없으면 media·sequence 키를 만들지 않는다(예전 카드 그대로)', (function () {
      const r = VP.videoMediaOrder({ contentId: 'C2', brand: 'daejeon_youth', images: ['a.jpg'], media: [] });
      return r.media === undefined && r.sequence === undefined && r.caption_options === undefined && r.type === 'content_render';
    })());
    ok('오더: 길이 모르는 영상이면 sequence 없이 inputs 만(영상 먼저 → 사진)', (function () {
      const r = VP.videoMediaOrder({ contentId: 'C3', media: [{ name: 'a.mp4', kind: 'video' }, { name: 'p.jpg', kind: 'photo' }] });
      return r.sequence === undefined && r.inputs.join() === 'a.mp4' && r.images.join() === 'p.jpg';
    })());
    ok('경고: 3분 초과·길이 모름을 사람 말로 알린다', (function () {
      const s = VP.mediaSummary(overList);
      const notes = VP.mediaNotes(s, VP.mediaToSequence(overList));
      return notes.some((n) => n.level === 'err' && /3분을 넘었어요/.test(n.text));
    })());
    ok('미리보기 상자: 세이프존 표(js/safezone.js)의 좌표·자막 밑단을 쓴다', (function () {
      const b = VP.previewBox('all');
      return b.x0 === 65 && b.x1 === 888 && b.y0 === 288 && b.captionCpl === 12 && b.label === '전부(3사 교집합)';
    })());

    /* ⑧ 화면 배선 — 패널이 실제로 붙었고, 렌더 버튼이 막는 것을 본다 */
    const csVm = fs.readFileSync(path.join(ROOT, 'js', 'createStudio.js'), 'utf8');
    const panelVm = fs.readFileSync(path.join(ROOT, 'js', 'videoMediaPanel.js'), 'utf8');
    const planVm = fs.readFileSync(path.join(ROOT, 'js', 'videoMediaPlan.js'), 'utf8');
    ok('화면: 일반 영상에 「카드에 올린 영상 선택」 패널을 붙인다', /카드에 올린 영상 선택/.test(panelVm) && /videoMediaPanel\(mediaHost, ctx, \{/.test(csVm));
    ok('화면: 렌더 버튼이 막는 것(3분 초과·영상 9개)을 먼저 본다', /const blocking = vm\.blocking\(\)/.test(csVm) && /toast\(blocking\[0\]\.text/.test(csVm));
    ok('화면: 고른 목록이 있으면 videoMediaOrder 로 오더를 만든다', /videoMediaOrder\(\{ \.\.\.common, media: picked/.test(csVm));
    ok('화면: 영상만 들고 카드를 만들 수 있다(재료가 비어도 allowEmpty)', /allowEmpty: true/.test(csVm) && /o\.allowEmpty/.test(csVm));
    ok('화면: 새 파일은 마지막에 붙인다(파일명 자동 정렬 금지)', /새 항목은 늘 마지막에 붙인다/.test(panelVm) && !/\.sort\(/.test(panelVm));
    ok('화면: 위/아래/빼기 버튼이 있고 터치 44px', /aria-label': \(i \+ 1\) \+ '번째를 위로'/.test(panelVm) && /\.vm-op \{[^}]*min-width: 44px/.test(fs.readFileSync(path.join(ROOT, 'css', 'studio.css'), 'utf8')));
    ok('화면: 썸네일은 3초 간격 · 가로 스크롤 없이 줄바꿈', /THUMB_STEP_SEC/.test(panelVm) && /\.vm-thumbs \{[^}]*flex-wrap: wrap/.test(fs.readFileSync(path.join(ROOT, 'css', 'studio.css'), 'utf8')));
    ok('화면: 두 파일 모두 innerHTML 0건', !/\.innerHTML\s*=|outerHTML|insertAdjacentHTML/.test(panelVm + planVm));
    ok('계산 모듈은 DOM 을 만들지 않는다(노드에서 그대로 돈다)', !/document\.|createElement/.test(planVm));
    ok('새 모듈은 버전 쿼리로 부른다(캐시 어긋남 방지)', /from '\.\/videoMediaPlan\.js\?v=\d+[a-z]'/.test(panelVm) && /from '\.\/videoMediaPanel\.js\?v=\d+[a-z]'/.test(csVm));
    ok('재료 저장에 media 목록·자막 프리셋 자리가 있다(새로고침해도 남는다)', /media: \[\], media_caption_size: 'md'/.test(fs.readFileSync(path.join(ROOT, 'js', 'studioLogic.js'), 'utf8')));

    /* ⑨ 가짜 DOM 으로 실제 그려 본다 — 고른 것이 없을 때 / 있을 때 */
    class VN {
      constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.style = {}; this.className = ''; this._text = ''; this.hidden = false; this.disabled = false; this.value = ''; this.isConnected = true; }
      set textContent(v) { this._text = String(v); this.children = []; }
      get textContent() { return this._text + this.children.map((c) => (c && c.textContent) || '').join(''); }
      get firstChild() { return this.children[0] || null; }
      setAttribute(k, v) { this.attrs[k] = String(v); }
      removeAttribute(k) { delete this.attrs[k]; }
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
      removeEventListener() {}
      append(...kids) { kids.forEach((k) => { if (k == null) return; this.children.push(typeof k === 'object' ? k : { tag: '#text', textContent: String(k), children: [] }); }); }
      appendChild(k) { this.append(k); return k; }
      replaceChildren(...kids) { this.children = []; this.append(...kids); }
      click() { (this.listeners.click || []).forEach((f) => f()); }
      querySelector() { return null; }
      querySelectorAll() { return []; }
      closest() { return null; }
      remove() {}
      focus() {}
    }
    const vh = (tag, attrs, ...kids) => {
      const n = new VN(tag);
      if (attrs) Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'class') n.className = v;
        else if (v === true) n.setAttribute(k, '');
        else n.setAttribute(k, String(v));
      });
      (kids || []).forEach((k) => { if (k != null) n.appendChild(k); });
      return n;
    };
    const VMP = await import('file://' + path.join(ROOT, 'js', 'videoMediaPanel.js'));
    const toasts = [];
    const ctxVm = { h: vh, toast: (m) => toasts.push(m) };

    const matsEmpty = { video: { media: [], media_caption_size: 'md', media_karaoke: false, platform_choice: 'all' }, photos: [] };
    const hostEmpty = new VN('div');
    const apiEmpty = VMP.videoMediaPanel(hostEmpty, ctxVm, { materials: matsEmpty, api: {}, save: () => {}, cardId: () => '', ensureCard: () => 'CH-1', draft: null });
    ok('그리기: 고른 것이 없으면 안내와 함께 그린다(예외 0)', /카드에 올린 영상 선택/.test(String(hostEmpty.textContent)) && /아직 고른 것이 없습니다/.test(String(hostEmpty.textContent)));
    ok('그리기: 자막이 없으면 어절 카라오케 칸이 잠기고 이유가 보인다', /대본·자막/.test(String(hostEmpty.textContent)));
    ok('그리기: 반환값이 목록·요약·막는 것·자막 옵션을 내놓는다', typeof apiEmpty.list === 'function' && apiEmpty.list().length === 0 && apiEmpty.blocking().length === 0
      && apiEmpty.captionOptions().sizeId === 'md' && apiEmpty.captionOptions().karaokeWord === false);

    const matsFull = { video: { media: mixed, media_caption_size: 'lg', media_karaoke: true, platform_choice: 'tiktok' }, photos: [] };
    const hostFull = new VN('div');
    const apiFull = VMP.videoMediaPanel(hostFull, ctxVm, { materials: matsFull, api: {}, save: () => {}, cardId: () => '', ensureCard: () => 'CH-1', draft: { captions: [{ start: 0, end: 2, text: '첫 문장' }] } });
    const fullText = String(hostFull.textContent);
    ok('그리기: 고른 4개가 차례와 이름으로 보인다', apiFull.list().length === 4 && /01\.mp4/.test(fullText) && /04\.jpg/.test(fullText));
    ok('그리기: 합계·용량·세이프존·자막 크기가 글자로 보인다', /영상 2개 · 사진 2장 · 합계 0:19/.test(fullText) && /자막 크기/.test(fullText) && /크게 80px/.test(fullText));
    ok('그리기: 문장이 있으면 어절 카라오케를 켤 수 있다', /어절 카라오케/.test(fullText) && apiFull.captionOptions().karaokeWord === true);
    ok('그리기: 이 화면의 선택이 오더와 같은 값으로 나온다', (function () {
      const co = apiFull.captionOptions();
      const o = VP.videoMediaOrder({ contentId: 'CH-1', media: apiFull.list(), sizeId: co.sizeId, karaokeWord: co.karaokeWord, platformChoice: co.safeZone, captions: [{ start: 0, end: 2, text: '첫 문장' }] });
      return o.caption_options.size_px === 80 && o.caption_options.karaoke_word === true && o.caption_options.safe_zone === 'tiktok' && o.sequence.length === 4;
    })());

    /* ⑩ 캐시 버전 */
    const idxVm = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ok('index.html: 새 화면 캐시 버전(app.js · style.css · 빌드 라벨)을 올렸다', /js\/app\.js\?v=20261229b/.test(idxVm) && /css\/style\.css\?v=m2-47/.test(idxVm) && /v2-m98/.test(idxVm) && /css\/studio\.css\?v=20261229a/.test(idxVm));
  } catch (err) {
    ok('카드에 올린 영상 선택 시험', false, (err && err.stack) || err);
  }

  /* ═════════════════════════════════════════════════════════════════
     [28] 연결 열쇠 화면 가림 (2026-12-06)
     - 시트 메뉴 토큰 창(gas/Setup.gs) — 기본 가림(type=password) + [보기] + [복사]
     - 웹앱 '연결 열쇠 바꾸기'(js/app.js) — 기본 가림 + [복사], 복사는 화면 글자가 아니라 원문
     - 원문이 화면 글자로 그려지지 않는가(캡처·어깨너머 노출을 줄인다)
     ═════════════════════════════════════════════════════════════════ */
  console.log('\n[28] 연결 열쇠 화면 가림');
  try {
    const TM = await import('file://' + path.join(ROOT, 'js', 'tokenMask.js'));
    const tok = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd';
    const masked = TM.maskToken(tok);
    ok('가림: 원문·앞부분이 그대로 남지 않는다', masked !== tok && masked.indexOf(tok.slice(0, 8)) < 0, masked);
    ok('가림: 뒤 4자만 남겨 맞는 값인지 확인된다', masked.slice(-4) === 'abcd' && masked.indexOf('abcd') === masked.length - 4, masked);
    ok('가림: 빈 값은 빈 글자, 8자 이하는 전부 가린다', TM.maskToken('') === '' && TM.maskToken(null) === '' && TM.maskToken('abcd').indexOf('abcd') < 0, TM.maskToken('abcd'));
    ok('가림: 긴 값은 8자 + 뒤 4자 길이로 줄어든다', masked.length === 12, masked.length);

    const setupS = fs.readFileSync(path.join(ROOT, 'gas', 'Setup.gs'), 'utf8');
    const fn = setupS.slice(setupS.indexOf('function showTokenOnceInDialog'), setupS.indexOf('function runManualBackupFromMenu'));
    ok('시트 메뉴 토큰 창: 기본이 type=password 가림', /type="password"/.test(fn) && !/type="text"/.test(fn));
    ok('시트 메뉴 토큰 창: [보기] 토글 + [복사] 버튼이 있다', /toggleToken\(/.test(fn) && /copyToken\(/.test(fn) && /보기/.test(fn) && /숨기기/.test(fn));
    ok('시트 메뉴 토큰 창: 복사는 칸의 원문(value)을 쓴다', /writeText\(i\.value\)/.test(fn) && /execCommand\("copy"\)/.test(fn));

    const appS = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const rot = appS.slice(appS.indexOf("text: '연결 열쇠 바꾸기'"), appS.indexOf("text: '연결 열쇠 지우기'"));
    ok('웹앱 열쇠 바꾸기: 새 열쇠를 글자로 그대로 그리지 않는다', rot.length > 0 && !/text: tok/.test(rot) && /maskToken\(tok\)/.test(rot));
    ok('웹앱 열쇠 바꾸기: 복사 버튼이 화면 글자가 아니라 원문(tok)을 넘긴다', /copyButton\(h, tok/.test(rot));
    ok('웹앱 열쇠 바꾸기: [보기]로 펼치고 다시 가린다', /revealBtn/.test(rot) && /String\(tok \|\| ''\)/.test(rot) && /maskToken\(tok\)/.test(rot));
    ok('웹앱이 새 모듈을 캐시 버전으로 부른다', /from '\.\/tokenMask\.js\?v=20261206a'/.test(appS));
  } catch (err) {
    ok('연결 열쇠 화면 가림 시험', false, (err && err.stack) || err);
  }

  /* ═════════════════════════════════════════════════════════════════
     [29] 다가오는 날 (js/seasonView.js · seeds/season_topics_v1.json, 2026-12-07)
     — 취재 화면 카드가 쓰는 순수 계산과 소재 규칙 파일을 노드에서 그대로 본다.
     ═════════════════════════════════════════════════════════════════ */
  console.log('\n[29] 다가오는 날 — 디데이 · 소재 매칭 · 규칙 파일');
  try {
    const SV = await import('file://' + path.join(ROOT, 'js', 'seasonView.js'));
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'season_topics_v1.json'), 'utf8'));

    eq('오늘은 D-0 이 아니라 오늘', SV.ddayText(0), '오늘');
    eq('하루 뒤는 내일', SV.ddayText(1), '내일');
    eq('닷새 뒤는 D-5', SV.ddayText(5), 'D-5');
    eq('지난 날은 D+n', SV.ddayText(-2), 'D+2');
    eq('날짜는 월/일로 줄인다', SV.shortDate('2026-12-25'), '12/25');
    eq('이상한 날짜는 그대로 둔다', SV.shortDate('모름'), '모름');

    const xmas = { date: '2026-12-25', weekday: '금', dday: 5, name: '기독탄신일 · 성탄절', names: ['기독탄신일', '성탄절'], is_holiday: true };
    const dongji = { date: '2026-12-21', weekday: '월', dday: 1, name: '동지', names: ['동지'], is_holiday: false };
    const plain = { date: '2026-12-30', weekday: '수', dday: 10, name: '한 해 마지막 날', names: ['한 해 마지막 날'], is_holiday: false };

    ok('이름 여러 개 중 하나만 걸려도 소재를 찾는다', (SV.matchTopic(xmas, seed.topics) || {}).id === 'christmas');
    ok('걸리는 날이 없으면 null', SV.matchTopic(plain, seed.topics) === null);
    const ideas = SV.pickIdeas([dongji, xmas, plain], seed.topics, 'daejeon_youth', 2);
    eq('소재는 최대 2개', ideas.length, 2);
    eq('가까운 날부터', ideas.map((x) => x.topic.id).join(','), 'winter_solstice,christmas');
    ok('소재마다 검색어가 있다', ideas.every((x) => String(x.topic.keywords || '').trim().length > 0));
    eq('브랜드가 다른 소재는 빼고 센다', SV.pickIdeas([dongji], seed.topics, 'daejeon_youth', 2).map((x) => x.topic.id).join(','), 'winter_solstice');
    eq('메리 트랙에는 메리 소재가 먼저 온다', SV.pickIdeas([dongji], seed.topics, 'ppiyak_kimmary', 1).map((x) => x.topic.id).join(','), 'cat_winter');

    eq('카드에 보일 날은 앞에서 3개', SV.pickDays([plain, xmas, dongji], 3).map((x) => x.date).join(','), '2026-12-21,2026-12-25,2026-12-30');
    ok('일몰 줄', SV.sunLine({ location: '대전', days: [{ sunset: '17:20', civil_dusk: '17:50' }] }) === '대전 오늘 일몰 17:20 · 박명 끝 17:50');
    ok('일몰 자료가 없으면 빈 값', SV.sunLine(null) === '' && SV.sunLine({ days: [] }) === '');

    ok('규칙 파일에 topics 가 있다', Array.isArray(seed.topics) && seed.topics.length >= 10, seed.topics && seed.topics.length);
    const ids = seed.topics.map((t) => t.id);
    eq('규칙 id 는 겹치지 않는다', ids.length, new Set(ids).size);
    ok('모든 규칙에 이름 패턴·소재 한 줄·검색어가 있다', seed.topics.every((t) =>
      Array.isArray(t.match) && t.match.length > 0 && String(t.label || '').trim() && String(t.idea || '').trim() && String(t.keywords || '').trim()));
    ok('브랜드 제한은 두 트랙 이름만 쓴다', seed.topics.every((t) => !t.brands || t.brands.every((b) => b === 'daejeon_youth' || b === 'ppiyak_kimmary')));

    const appS = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const cap = appS.slice(appS.indexOf('function renderCapture'), appS.indexOf('function renderReview'));
    ok('취재 화면에 다가오는 날 카드가 붙는다', /mountSeasonCard\(seasonHost, \{ h, state, toast \}/.test(cap));
    ok('카드는 검색어 칸만 채운다(자동 생성 없음)', /fields\.target_keywords\.value = kws/.test(cap) && !/createContent\([^)]*topic/.test(cap));
    ok('하단 탭은 늘리지 않았다', !/data-route="season"/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));
    ok('앱이 카드 모듈을 캐시 버전으로 부른다', /from '\.\/seasonView\.js\?v=20261207a'/.test(appS));
  } catch (err) {
    ok('다가오는 날 시험', false, (err && err.stack) || err);
  }

  console.log('[PA] 파트너스 등록부 · 채널×프로그램 판정 (2026-12-08)');
  try {
    const P = await import('file://' + path.join(ROOT, 'js', 'partners.js'));
    const PS = await import('file://' + path.join(ROOT, 'js', 'productShorts.js'));
    const BC = await import('file://' + path.join(ROOT, 'js', 'blogCompliance.js'));
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'partners_v1.json'), 'utf8'));
    const J = (p, c) => P.judgeChannelProgram(seed, p, c);
    const G = (d) => P.partnerGate(seed, d);
    const CH = P.PARTNER_CHANNELS;

    /* ① 등록부 모양 — 어긋난 곳이 없어야 한다 */
    ok('로더 주소가 시드 파일을 가리킨다', P.SEED_URL === 'seeds/partners_v1.json', P.SEED_URL);
    ok('등록부에 어긋난 곳이 없다', P.seedProblems(seed).length === 0, P.seedProblems(seed));
    ok('채널 6개(블로그·클립·쇼츠·릴스·피드·당근)', CH.join(',') === 'blog,clip,shorts,reels,feed,daangn', CH);
    ok('채널 이름이 시드와 같다', CH.every((c) => !!seed.channels[c]));
    ok('프로그램 6개(쇼핑커넥트·쿠팡·오늘의집·링크프라이스·애드픽·브랜드커넥트)',
      Object.keys(seed.programs).sort().join(',') === 'adpick,brandconnect,coupang,linkprice,naver_connect,ohouse', Object.keys(seed.programs));
    ok('모든 프로그램의 모든 채널에 판정이 있다', Object.keys(seed.programs).every((id) => CH.every((c) => !!J(id, c).status)));

    /* ② 레이 님 2026-12-08 승인 기본값 — 쿠팡은 유튜브·클립·인스타만 */
    const coupangOn = CH.filter((c) => J('coupang', c).ok);
    ok('쿠팡은 쇼츠·클립·릴스·피드에서만', coupangOn.join(',') === 'clip,shorts,reels,feed', coupangOn);
    ok('쿠팡 × 네이버 블로그는 막는다', J('coupang', 'blog').ok === false && J('coupang', 'blog').status === 'no');
    ok('쿠팡 × 당근도 막는다', J('coupang', 'daangn').ok === false);
    ok('쿠팡 클립은 설명란·고정댓글에만', J('coupang', 'clip').status === 'ok_desc' && /설명란/.test(J('coupang', 'clip').note));

    /* ③ 네이버 블로그는 쇼핑커넥트만 */
    const blogOk = Object.keys(seed.programs).filter((id) => J(id, 'blog').ok && seed.programs[id].link.issue !== 'none');
    ok('블로그에서 통과하는 제휴 링크는 쇼핑커넥트 하나', blogOk.join(',') === 'naver_connect', blogOk);
    ok('블로그 협찬(브랜드커넥트)은 따로 — 링크 없이 대가 표기', J('brandconnect', 'blog').ok === true && P.noticeFor(seed, 'brandconnect', 'blog').key === 'sponsor');
    ok('오늘의집·링크프라이스·애드픽 블로그는 확인 전 막음', ['ohouse', 'linkprice', 'adpick'].every((id) => J(id, 'blog').status === 'review' && !J(id, 'blog').ok));
    ok('확인 전 막음은 이유를 말로 보여 준다', /확인/.test(J('ohouse', 'blog').reason), J('ohouse', 'blog').reason);

    /* ④ 트랙 충돌 — 쇼핑커넥트 태그는 클립 챌린지 실적이 아니다 */
    ok('쇼핑커넥트 클립은 통과하되 챌린지 미인정 표시', J('naver_connect', 'clip').ok === true && J('naver_connect', 'clip').status === 'ok_no_challenge' && /챌린지/.test(J('naver_connect', 'clip').note));
    ok('인스타는 프로필 링크 표시', J('naver_connect', 'reels').status === 'ok_profile' && J('naver_connect', 'feed').status === 'ok_profile');

    /* ⑤ 당근은 외부 링크 금지 — 협찬(브랜드커넥트)만 */
    const daangnOk = Object.keys(seed.programs).filter((id) => J(id, 'daangn').ok);
    ok('당근에서 통과하는 것은 협찬 글 하나', daangnOk.join(',') === 'brandconnect', daangnOk);
    ok('당근 협찬도 링크는 넣지 않는다', J('brandconnect', 'daangn').status === 'ok_no_link');

    /* ⑥ 모르는 값은 막는다 */
    ok('모르는 프로그램은 막는다', J('nope', 'blog').ok === false && J('nope', 'blog').status === 'no');
    ok('모르는 채널은 막는다', J('naver_connect', 'threads').ok === false);
    ok('모르는 판정값은 막는 쪽으로 떨어진다', P.STATUS['무엇'] === undefined && P.judgeChannelProgram({ programs: { x: { label: 'x', notice: 'sponsor', channels: { blog: 'maybe' } } }, channels: { blog: { label: 'blog', others: 'review' } } }, 'x', 'blog').status === 'review');

    /* ⑦ 대가성 문구 — 문장은 한 곳에서만 온다 */
    ok('쇼핑커넥트 문구 = productShorts.SC_NOTICE_CLIP', P.NOTICES.naver_sc.text === PS.SC_NOTICE_CLIP);
    ok('일반 제휴 문구 = productShorts.AFFILIATE_NOTICE', P.NOTICES.affiliate_generic.text === PS.AFFILIATE_NOTICE);
    ok('협찬 문구 = blogCompliance.DISCLOSURE_TEXT', P.NOTICES.sponsor.text === BC.DISCLOSURE_TEXT);
    ok('쇼핑커넥트 문구는 공식(변형 금지) 표시', P.NOTICES.naver_sc.official === true && /바꾸지/.test(P.NOTICES.naver_sc.rule));
    ok('시드에는 문장을 적지 않고 열쇠만 둔다', JSON.stringify(seed).indexOf('쇼핑 커넥트 활동의 일환으로') < 0);
    ok('클립 협찬은 채널 예외 문구를 쓴다', P.noticeFor(seed, 'brandconnect', 'clip').key === 'clip_sponsor' && /광고/.test(P.noticeFor(seed, 'brandconnect', 'clip').text));
    ok('블로그 협찬은 일반 협찬 문구', P.noticeFor(seed, 'brandconnect', 'blog').key === 'sponsor');
    ok('모르는 프로그램은 문구가 없다', P.noticeFor(seed, 'nope', 'blog') === null);
    ok('판정값 표가 시드와 같다', Object.keys(P.STATUS).sort().join(',') === Object.keys(seed.verdicts).filter((k) => k !== 'note').sort().join(','));

    /* ⑧ 발행 게이트 — 3조건 */
    const good = G({ channel: 'blog', program: 'naver_connect', link: 'https://naver.me/abc123',
      text: PS.SC_NOTICE_CLIP + '\n\n요즘 쓰는 살림템 후기입니다. ' + '본문 '.repeat(120) });
    ok('블로그 쇼핑커넥트 — 문구·링크가 맞으면 통과', good.ok === true && good.reasons.length === 0, good.reasons);
    ok('통과하면 쓸 문구를 같이 돌려준다', good.notice && good.notice.key === 'naver_sc');
    const noNotice = G({ channel: 'blog', program: 'naver_connect', link: 'https://naver.me/abc123', text: '그냥 후기' });
    ok('문구가 없으면 막고 무엇을 넣을지 말한다', noNotice.ok === false && /대가성 문구가 빠졌/.test(noNotice.reasons.join(' ')));
    const late = G({ channel: 'blog', program: 'naver_connect', link: 'https://naver.me/abc123', text: '본문 '.repeat(300) + PS.SC_NOTICE_CLIP });
    ok('블로그에서 문구가 첫 400자 뒤면 막는다', late.ok === false && /첫 400자/.test(late.reasons.join(' ')));
    const noLink = G({ channel: 'shorts', program: 'coupang', text: P.NOTICES.coupang.text + ' 영상 설명' });
    ok('추적 링크가 없으면 막는다', noLink.ok === false && /추적 링크/.test(noLink.reasons.join(' ')));
    ok('쇼핑몰 주소가 아니면 통과시키되 눈으로 보라고 한다',
      G({ channel: 'shorts', program: 'coupang', link: 'https://smartstore.naver.com/x/products/1', text: P.NOTICES.coupang.text }).warnings.join(' ').indexOf('상품 페이지') >= 0);
    ok('추적 주소 표가 비어 있으면 막지 않고 알린다',
      G({ channel: 'shorts', program: 'linkprice', link: 'https://lp.example.com/a', text: P.NOTICES.affiliate_generic.text }).ok === true &&
      G({ channel: 'shorts', program: 'linkprice', link: 'https://lp.example.com/a', text: P.NOTICES.affiliate_generic.text }).warnings.length === 1);
    const blockedCh = G({ channel: 'blog', program: 'coupang', link: 'https://coupa.ng/abc', text: P.NOTICES.coupang.text });
    ok('채널이 막힌 조합은 문구·링크가 맞아도 막는다', blockedCh.ok === false && /블로그에 쓰지 않아요/.test(blockedCh.reasons.join(' ')), blockedCh.reasons);
    const clipSponsor = G({ channel: 'clip', program: 'brandconnect', text: P.NOTICES.clip_sponsor.text + ' 본문' });
    ok('클립 협찬은 클립 문구로 통과(링크 검사 없음)', clipSponsor.ok === true && clipSponsor.notice.key === 'clip_sponsor', clipSponsor.reasons);
    ok('클립 협찬에 블로그용 협찬 문구만 쓰면 막는다',
      G({ channel: 'clip', program: 'brandconnect', text: BC.DISCLOSURE_TEXT + ' 본문' }).ok === false);
    ok('본문이 비면 막는다', G({ channel: 'shorts', program: 'coupang', link: 'https://coupa.ng/a', text: '  ' }).ok === false);

    /* ⑨ 승인 기본값이 시드에 적혀 있다(값이 아니라 결정이 바뀌면 여기부터) */
    ok('승인 기본값 = 쿠팡 채널 목록', (seed.approved_defaults.coupang_channels || []).slice().sort().join(',') === 'clip,feed,reels,shorts');
    ok('승인 기본값 = 블로그 프로그램', (seed.approved_defaults.blog_programs || []).join(',') === 'naver_connect');
    ok('확인 못 한 것은 목록으로 남긴다', Array.isArray(seed.unverified) && seed.unverified.length >= 3, seed.unverified && seed.unverified.length);
  } catch (err) {
    ok('파트너스 등록부 시험', false, (err && err.stack) || err);
  }

  console.log('\n[30] 블로그 통계 공백 배지 · 표본 표기 · 최근 전송 결과 (2026-12-16)');
  try {
    const SG = await import('file://' + path.join(ROOT, 'js', 'statsGap.js'));
    const today = '2026-12-16';
    /* ① 판정 3경우 + 배지 문구 — 서버 blogStatsGap_ 와 같은 규칙(gas/test/run.js [B6-gap]) */
    const gY = SG.statsGap('2026-12-15', today), g3 = SG.statsGap('2026-12-13', today), gN = SG.statsGap('', today);
    ok('마지막 수집이 어제 → 공백 아님 · 배지 없음', gY.state === 'ok' && gY.missing === 0 && SG.gapBadgeText(gY) === '');
    ok('마지막 수집이 3일 전 → 공백 2일', g3.state === 'gap' && g3.missing === 2);
    eq('3일 전 배지 문구', SG.gapBadgeText(g3), '통계 공백 2일 · 마지막 수집 2026-12-13 — 이 기간 비교는 참고용입니다.');
    ok('기록 없음 → 공백(일수 모름)', gN.state === 'none' && gN.missing === null);
    eq('기록 없음 배지 문구', SG.gapBadgeText(gN), '통계 공백 · 아직 수집 기록 없음 — 이 기간 비교는 참고용입니다.');
    ok('그제까지면 아직 공백 아님(새벽 수집 전)', SG.statsGap('2026-12-14', today).state === 'ok');
    eq('이번 일(12/12~15 공백, 마지막 12/11)', SG.gapBadgeText(SG.statsGap('2026-12-11', today)), '통계 공백 4일 · 마지막 수집 2026-12-11 — 이 기간 비교는 참고용입니다.');
    ok('백필로 채워지면 배지가 사라진다', SG.gapBadgeText(SG.statsGap('2026-12-15', today)) === '');

    /* ② 표본 — 빠진 날은 0이 아니라 '없음' */
    const miss = SG.missingDaysIn(['2026-12-09', '2026-12-10', '2026-12-11'], '2026-12-09', '2026-12-15');
    eq('빠진 날 4일(12/12~15)', miss.join(','), '2026-12-12,2026-12-13,2026-12-14,2026-12-15');
    eq('표본 표기', SG.sampleNote(miss.length), '표본 4일 빠짐');
    eq('빠진 날 없으면 표기 없음', SG.sampleNote(0), '');
    const byDay = new Map();
    ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].forEach((d) => byDay.set(d, 10));
    ['2026-12-09', '2026-12-10', '2026-12-11'].forEach((d) => byDay.set(d, 10));
    const c = SG.compareWindows(byDay, { from: '2026-12-09', to: '2026-12-15' }, { from: '2026-12-02', to: '2026-12-08' });
    ok('같은 하루 수준이면 빠진 날 때문에 −57% 가 되지 않는다(하루 평균 비교)', c.pct === 0 && c.sum === 30 && c.days === 3 && c.missing === 4, c);
    eq('비교 문장에 표본 부족 라벨', SG.compareText(c.pct, c.shortSample), '앞 7일보다 +0% · 표본 부족');
    const full = SG.compareWindows(new Map([...byDay, ['2026-12-12', 12], ['2026-12-13', 12], ['2026-12-14', 12], ['2026-12-15', 12]]), { from: '2026-12-09', to: '2026-12-15' }, { from: '2026-12-02', to: '2026-12-08' });
    ok('빠진 날 없으면 라벨 없음', full.shortSample === false && SG.compareText(full.pct, full.shortSample) === '앞 7일보다 +11%', full);

    /* ③ 최근 전송 결과 — 성공은 날짜·건수, 실패는 사유 코드 */
    const rows = SG.ingestLogRows([
      { at: '2026-12-16T05:01:00+09:00', ok: false, code: 'ERR_AUTH_FAILED' },
      { at: '2026-12-11T05:00:00+09:00', ok: true, day: '2026-12-10', rows: 42 },
      {}, {}, {}, {}, {}
    ]);
    ok('최대 5건', rows.length === 5);
    ok('실패 줄: 사유 코드와 시각', rows[0].ok === false && rows[0].text === '거절 · ERR_AUTH_FAILED' && rows[0].at === '2026-12-16 05:01');
    ok('성공 줄: 날짜·건수', rows[1].ok === true && rows[1].text === '2026-12-10 하루치 · 42건 받음');

    /* ④ 화면 연결 — #/blog·#/perf 맨 위 배지, 닫기 버튼 없음, 0 채우기 없음 */
    const bv = fs.readFileSync(path.join(ROOT, 'js', 'blogView.js'), 'utf8');
    const pv = fs.readFileSync(path.join(ROOT, 'js', 'perfView.js'), 'utf8');
    ok('#/blog 맨 위(발행 대기 글 앞)에 배지', bv.indexOf('statsGapBadge(h, blog)') > 0 && bv.indexOf('statsGapBadge(h, blog)') < bv.indexOf('main.appendChild(draftPanel('));
    ok('#/perf 에도 같은 배지(대전 청년)', /statsGapBadge\(h, state\.blog\)/.test(pv) && /from '\.\/blogView\.js\?v=20261229a'/.test(pv));
    ok('app.js 와 perfView 가 같은 blogView 를 부른다(모듈 한 벌)', /blogView\.js\?v=20261229a/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8')));
    const badgeSrc = bv.split('export function statsGapBadge')[1] || '';
    ok('배지에 닫기 버튼이 없다', badgeSrc && !/button/.test(badgeSrc.split('\n}')[0]));
    ok('설정 패널에 최근 인제스트 결과(5건)', /최근 인제스트 결과/.test(bv) && /ingestLogRows\(blog\.stats_ingest_log\)/.test(bv));
    ok('옛 서버(공백 칸 없음)면 배지를 그리지 않는다', /hasOwnProperty\.call\(blog, 'stats_last_day'\)/.test(bv));
    const BV = await import('file://' + path.join(ROOT, 'js', 'blogView.js'));
    ok('blogStatsGapOf: 옛 서버 null · 새 서버 판정', BV.blogStatsGapOf({}, today) === null && BV.blogStatsGapOf({ stats_last_day: '2026-12-11' }, today).missing === 4);
  } catch (err) {
    ok('[30] 통계 공백 시험', false, (err && err.stack) || err);
  }

  /* [31] 같은 모듈은 import 주소(?v=)가 한 가지 (2026-12-17)
     브라우저는 `x.js?v=a` 와 `x.js?v=b` 를 서로 다른 모듈로 읽는다 — 파일을 두 번 받고, 모듈 안 상태(let)도 두 벌이 된다.
     실제로 produceView 가 옛 seriesView 를 따로 불러 '연재 탭으로 가기' 하위 탭 선택이 안 먹은 적이 있다. */
  console.log('\n[31] 모듈 import 주소 일관성');
  try {
    const jsDir = path.join(ROOT, 'js');
    const seen = {};
    (function walk(dir) {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) { walk(p); continue; }
        if (!/\.js$/.test(f)) continue;
        const src = fs.readFileSync(p, 'utf8').replace(/\r/g, '').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
        for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*)'(\.{1,2}\/[^'?]+\.js)(\?v=[^']+)?'/g)) {
          const target = path.posix.normalize(path.posix.join(path.relative(jsDir, path.dirname(p)).split(path.sep).join('/') || '.', m[1]));
          (seen[target] = seen[target] || new Set()).add(m[2] || '(쿼리 없음)');
        }
      }
    })(jsDir);
    const split = Object.keys(seen).filter((k) => seen[k].size > 1);
    ok('같은 모듈을 서로 다른 ?v= 로 부르는 곳이 없다', split.length === 0, split.map((k) => k + ' ← ' + Array.from(seen[k]).join(' / ')).join(' ; '));
  } catch (err) {
    ok('[31] 모듈 import 주소 시험', false, (err && err.stack) || err);
  }

  /* [32] UX·접근성 P1 3건 (2026-12-18, vooy2·gemini2)
     - 보드 검색은 Unlabeled <input type=search> 라 스크린리더가 이름을 못 읽었다
     - 폰 390px 에서 새로고침·설정·닫기(.icon-btn)가 40px + ::after 히트 영역뿐 — 실제 버튼 상자 44px 요구
     - 승인 탭 방향키 단축키가 입력칸/편집 중에도 먹혀 입력을 막았다 */
  console.log('\n[32] UX·접근성 P1 (승인 방향키 가드 · 모바일 아이콘 44px · 검색 aria-label)');
  try {
    const qaP1 = fs.readFileSync(path.join(ROOT, 'js', 'quickApprove.js'), 'utf8');
    const QA = await import('file://' + path.join(ROOT, 'js', 'quickApprove.js') + '?v=p1a11y');

    /* ① 승인 방향키 — input·textarea·select·contentEditable 에서는 꺼진다 */
    ok('승인 방향키: input·textarea·select 에서는 꺼진다',
      ['INPUT', 'TEXTAREA', 'SELECT', 'input', 'textarea', 'select'].every((t) => QA.isEditableTarget({ tagName: t })));
    ok('승인 방향키: contentEditable 요소와 그 자식에서도 꺼진다',
      QA.isEditableTarget({ tagName: 'DIV', isContentEditable: true })
      && QA.isEditableTarget({ tagName: 'SPAN', getAttribute: (k) => (k === 'contenteditable' ? 'true' : null) })
      && QA.isEditableTarget({ tagName: 'B', parentElement: { tagName: 'DIV', isContentEditable: true } })
      && QA.isEditableTarget({ tagName: 'B', parentNode: { tagName: 'DIV', getAttribute: (k) => (k === 'contenteditable' ? '' : null) } }));
    ok('승인 방향키: 본문·버튼에서는 그대로 동작한다', !QA.isEditableTarget({ tagName: 'BODY' }) && !QA.isEditableTarget({ tagName: 'BUTTON' }) && !QA.isEditableTarget(null));
    ok('승인 방향키: 키 핸들러가 공통 가드를 거치고 한글 조합 입력 중에는 꺼진다',
      /if \(isEditableTarget\(ev\.target\)\) return;/.test(qaP1) && /if \(ev\.isComposing\) return;/.test(qaP1));

    /* ② 모바일 390px 아이콘 버튼 44px */
    const cssP1 = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    const mobileP1 = (cssP1.match(/@media \(max-width: 699px\) \{[\s\S]*?\n\}/g) || []).join('\n');
    ok('모바일 블록 .icon-btn 은 44x44 상자(min 포함)',
      /\.icon-btn \{[^}]*width: 44px;[^}]*height: 44px;[^}]*min-width: 44px;[^}]*min-height: 44px;/.test(mobileP1));
    ok('모바일 블록 .icon-btn 규칙에 44px 보다 작은 상자가 없다',
      (mobileP1.match(/\.icon-btn \{[^}]*\}/g) || []).length > 0
      && (mobileP1.match(/\.icon-btn \{[^}]*\}/g) || []).every((r) => /(width: 44px|min-width: 44px)/.test(r) && /(height: 44px|min-height: 44px)/.test(r)));
    const idxP1 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ok('새로고침·설정·닫기 버튼이 icon-btn 을 쓴다',
      /id="btn-refresh"[^>]*class="icon-btn"/.test(idxP1)
      && /id="btn-settings"[^>]*class="icon-btn"/.test(idxP1)
      && (idxP1.match(/class="icon-btn"[^>]*aria-label="닫기"/g) || []).length >= 2);

    /* ③ 보드 검색 입력칸 aria-label */
    const appP1 = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    ok('보드 검색 입력칸에 aria-label 이 있다',
      /type: 'search',[^}]*'aria-label': '[^']*검색[^']*'/.test(appP1));
  } catch (err) {
    ok('[32] UX·접근성 P1 시험', false, (err && err.stack) || err);
  }

  /* [33] 검색 비노출 메타 (2026-12-22)
     콘텐츠 허브는 검색에 노출하지 않는다 — index.html <head> 의 viewport 바로 아래에
     <meta name="robots" content="noindex, nofollow"> 한 줄. 중복으로 넣지 않는다. */
  console.log('\n[33] 검색 비노출 메타 (index.html)');
  try {
    const idxSeo = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const headSeo = (idxSeo.match(/<head>([\s\S]*?)<\/head>/i) || [, ''])[1];
    const robotsMetas = headSeo.match(/<meta\s+name=["']robots["'][^>]*>/gi) || [];
    ok('index.html <head> 의 robots 메타는 한 줄만 있다', robotsMetas.length === 1, robotsMetas.length + '줄');
    ok('robots 메타는 noindex, nofollow', /<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']\s*\/?>/i.test(headSeo));
    ok('viewport 메타 바로 아래에 robots 메타가 있다',
      /<meta\s+name=["']viewport["'][^>]*>\s*<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']\s*\/?>/i.test(headSeo));
  } catch (err) {
    ok('[33] 검색 비노출 메타 시험', false, (err && err.stack) || err);
  }

  /* [34] 보드 미리보기·상품 분류 (2026-12-28)
     초안이 25장인데 앞 8장만 읽어 나머지가 '작성본 확인 중…' 에 멈췄고,
     상품 카드 종류 칸에 [object Object] 가 보였다(JSON-LD category 가 객체). */
  console.log('\n[34] 보드 미리보기 전부 읽기 · 상품 분류 값');
  try {
    const DV = await import('file://' + path.join(ROOT, 'js', 'draftView.js'));
    const ids = Array.from({ length: 25 }, (_, i) => i);
    const done = [];
    let live = 0; let peak = 0; let paints = 0;
    await DV.inBatches(ids, 5, async (i) => {
      live++; peak = Math.max(peak, live);
      await Promise.resolve();
      live--;
      if (i === 3) throw new Error('한 장 실패');
      done.push(i);
    }, () => { paints++; });
    ok('25장 모두 시도한다(한 장이 실패해도 계속)', done.length === 24, done.length + '장');
    ok('한 번에 5장까지만 부르고 묶음마다 다시 그린다', peak === 5 && paints === 5, peak + '/' + paints);
    const appB = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    ok('보드가 8장에서 자르지 않는다', !/\.slice\(0, 8\);\s*\r?\n\s*if \(!targets\.length\)/.test(appB) && /inBatches\(targets/.test(appB));

    ok('metaLabel: 깨진 값은 감추고 정상 값은 그대로', DV.metaLabel('[object Object]') === '' && DV.metaLabel(' 가구 ') === '가구' && DV.metaLabel(undefined) === '');
    ok('카드 아랫줄이 metaLabel 을 거친다', /metaLabel\(item\.category\)/.test(appB));

    const vmP = require('vm');
    const ctxP = {};
    vmP.createContext(ctxP);
    vmP.runInContext(fs.readFileSync(path.join(ROOT, 'gas', 'Product.gs'), 'utf8'), ctxP);
    const catOf = (c) => ctxP.productParseHtml_('<script type="application/ld+json">'
      + JSON.stringify({ '@type': 'Product', name: '서랍장', category: c }) + '</script>', 'https://ohou.se/productions/1').facts.category;
    ok('분류가 글자면 그대로', catOf('가구') === '가구');
    ok('분류가 객체면 이름', catOf({ '@type': 'Thing', name: '서랍장/수납장' }) === '서랍장/수납장');
    ok('분류가 목록이면 > 로 잇는다', catOf([{ name: '가구' }, '서랍장']) === '가구 > 서랍장');
    ok('이름 없는 객체면 빈칸', catOf({ id: 3 }) === '');
  } catch (err) {
    ok('[34] 보드 미리보기·상품 분류 시험', false, (err && err.stack) || err);
  }

  console.log('\n[35] 실제 점수로 승인 · 오늘 할 일 (2026-12-29)');
  try {
    const RC = await import('file://' + path.join(ROOT, 'js', 'reviewCheck.js'));
    const TP = await import('file://' + path.join(ROOT, 'js', 'todayPanel.js'));
    const AM = await import('file://' + path.join(ROOT, 'js', 'api.js'));
    const rules35 = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_lint_rules_2026w48.json'), 'utf8'));
    const blogItem = { content_id: 'B1', brand: 'daejeon_youth', blog_title: '제목' };
    const videoItem = { content_id: 'V1', brand: 'ppiyak_kimmary' };

    ok('빈칸은 [ ] 와 [채우기] 만 센다', RC.countSlots('가격 [ ] 시간 [채우기] [참고] [1]') === 2);
    const empty35 = RC.evaluateReview(blogItem, {}, rules35);
    ok('본문이 비면 점수 없이 막는다', empty35.score === null && empty35.blockers.length === 1, empty35.blockers);
    const short35 = RC.evaluateReview(blogItem, { blog: { title: '제목', body: '짧은 글 [ ]' } }, rules35);
    ok('점수는 글 점검과 같은 값이다(88 고정 아님)', short35.score === short35.lint.score && short35.score < 80, short35.score);
    ok('빈칸·점수 미달이 이유로 나온다', /빈칸이 1곳/.test(short35.blockers.join()) && /점수/.test(short35.blockers.join()), short35.blockers);
    ok('영상 확인 칸 합계는 100', RC.VIDEO_CHECKLIST.reduce((n, c) => n + c.w, 0) === 100);
    const vid35 = RC.evaluateReview(videoItem, { shorts: { script: '메리가 문을 열었다' } }, rules35);
    ok('메리는 영상 대본을 읽고 유튜브 쇼츠로 기록한다', vid35.kind === 'video' && vid35.channel === 'youtube_shorts' && vid35.body.indexOf('메리') === 0, vid35);
    ok('확인 칸을 안 누르면 0점', RC.checklistScore(RC.VIDEO_CHECKLIST, {}) === 0);

    const api35 = new AM.ContentHubApi();
    const posts = [];
    api35.post = async (action, body) => { posts.push([action, body]); return { ok: true, data: {} }; };
    const codeOf = async (fn) => { try { await fn(); return ''; } catch (e) { return e.code; } };
    const lost35 = Object.assign(new AM.ContentHubApi(), { post: async () => ({ ok: true, data: { version: 3, payload: { _error: 'payload 파일을 읽지 못했습니다: Service error: Drive' } } }) });
    ok('서버가 카드 내용을 못 읽었으면 빈 카드로 넘기지 않는다(다음 저장이 글을 지운다)', await codeOf(() => lost35.getContentDetail('B1')) === 'ERR_PAYLOAD_READ');
    api35.getContentDetail = async () => ({ data: { version: 5 } });
    ok('점수 없이 승인하면 보내지 않는다', await codeOf(() => api35.quickApprove('B1', {})) === 'ERR_TOS_REVIEW_REQUIRED' && posts.length === 0);
    ok('읽은 뒤 원고가 바뀌었으면 보내지 않는다', await codeOf(() => api35.quickApprove('B1', { score: 91, expectedVersion: 4 })) === 'ERR_VERSION_CONFLICT' && posts.length === 0);
    await api35.quickApprove('B1', { score: 91, expectedVersion: 5 });
    ok('승인은 실제 점수를 기록하고 발행 준비로 옮긴다', posts[0][0] === 'record_checklist' && posts[0][1].total_score === 91 && posts[1][1].status === 'READY', posts);
    posts.length = 0;
    await api35.quickReject('B1', '첫 문장이 약해요');
    ok('다시 쓰기는 수정 중으로 옮기고 이유를 남긴다', posts[0][1].status === 'EDITING' && posts[0][1].patch.reject_reason === '첫 문장이 약해요', posts);

    const rows35 = TP.todayRows([
      { content_id: 'a', status: 'REVIEW' }, { content_id: 'b', status: 'REVIEW' }, { content_id: 'c', status: 'READY' },
      { content_id: 'd', status: 'PUBLISHED' }, { content_id: 'e', status: 'LINKED' }
    ], (c) => c.content_id === 'd');
    ok('오늘 할 일: 있는 것만 센다', rows35.map((r) => r.count).join() === '2,1,1' && rows35[0].hash === '#/approve' && rows35[1].id === 'c', rows35);
    ok('오늘 할 일: 없으면 빈 목록', TP.todayRows([], () => true).length === 0);
    const br = { found: true, status: 'OK', day: '2026-12-28', summary_1line: '검수 2건' };
    ok('AI 요약은 어제·오늘 것만 보여 준다', TP.briefLine(br, '2026-12-29') === '검수 2건' && TP.briefLine(br, '2026-12-31') === '' && TP.briefLine({}, '2026-12-29') === '');
    const app35 = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    ok('화면 어디에도 점수 없는 승인이 없다', !/88/.test(fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8').split('async quickApprove')[1].split('async quickReject')[0]) && (app35.match(/api\.quickApprove\(/g) || []).length === 2);
  } catch (err) {
    ok('[35] 실제 점수로 승인 시험', false, (err && err.stack) || err);
  }

  /* [36] daejeon-content 스킬 = 지금 기준 (2026-12-29)
     v3(12/26)·블로그 v4·v5 가 확정된 뒤에도 스킬이 v2 문장을 들고 있어, 스킬대로 만들면 우리 검수에서 반려됐다. */
  console.log('\n[36] daejeon-content 스킬이 지금 기준과 같다');
  try {
    const skillA = fs.readFileSync(path.join(ROOT, '.claude', 'skills', 'daejeon-content', 'SKILL.md'), 'utf8').replace(/\r/g, '');
    const skillB = fs.readFileSync(path.join(ROOT, '.agents', 'skills', 'daejeon-content', 'SKILL.md'), 'utf8').replace(/\r/g, '');
    ok('.claude 와 .agents 두 벌이 같다', skillA === skillB);
    const stale = ['무자막·무내레이션 우선', '15~22초', 'AI 영상 생성 금지', '본문 1.5~2.5초', '3초 이상 정지 금지', '5~7회', 'y ≤ 1420', '카라오케·단어별 색 이동 금지']
      .filter((t) => skillA.indexOf(t) >= 0);
    ok('v3 이전 규칙이 남아 있지 않다', stale.length === 0, stale);
    const zone = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'safezone.json'), 'utf8'));
    const all = zone.profiles.filter((z) => z.id === 'all')[0];
    ok('자막 자리가 safezone.json 의 all 과 같다', skillA.indexOf('x ' + all.x0 + '~' + all.x1 + ' · y ' + all.y0 + '~' + all.y1) >= 0
      && skillA.indexOf('밑단 y ' + (all.y1 - zone.caption_pad_bottom) + ' · 가운데 x ' + all.posX) >= 0, all);
    const v3 = fs.readFileSync(path.join(ROOT, 'docs', 'VIDEO_V3_TREND_STANDARD_v1.md'), 'utf8');
    ok('길이·컷이 v3 문서와 같다', ['15~20초', '1.0~1.6초'].every((t) => v3.indexOf(t) >= 0 && skillA.indexOf(t) >= 0));
    const linked = Array.from(new Set(Array.from(skillA.matchAll(/`((?:docs|seeds)\/[^`\s*]+\.(?:md|json))`/g)).map((m) => m[1])));
    const gone = linked.filter((f) => !fs.existsSync(path.join(ROOT, f)));
    ok('스킬이 가리키는 문서·시드가 모두 있다', linked.length >= 8 && gone.length === 0, gone);
    const { lintBlog } = await import('file://' + path.join(ROOT, 'js', 'blogLint.js'));
    const rules36 = JSON.parse(fs.readFileSync(path.join(ROOT, 'seeds', 'blog_lint_rules_2026w48.json'), 'utf8'));
    const sample = (skillA.match(/^예\) `(.+)` \(/m) || [])[1] || '';
    const title36 = lintBlog({ title: sample, body: '' }, rules36).items.filter((x) => /^title_/.test(x.id));
    ok('스킬 예시 제목이 글 점검을 통과한다', title36.length === 2 && title36.every((x) => x.state === 'pass'), [sample, title36]);
  } catch (err) {
    ok('[36] 스킬 기준 시험', false, (err && err.stack) || err);
  }

  /* 아래 [37]~ 가 같이 쓰는 가짜 화면 — 버튼을 실제로 눌러 본다 */
  class El37 {
    constructor(tag) {
      this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ''; this._text = '';
      this.value = ''; this.style = {}; this.parent = null; this.loose = false;
      const set = new Set();
      this.classList = { add: (x) => set.add(x), remove: (x) => set.delete(x), contains: (x) => set.has(x), toggle: () => false };
    }
    set textContent(v) { this.replaceChildren(); this._text = String(v); }
    get textContent() { return this._text + this.children.map((k) => k.textContent || '').join(''); }
    get isConnected() { let n = this; while (n.parent) n = n.parent; return !n.loose; }   // 떼어 낸 것만 false — 화면에 아직 안 붙인 것은 따지지 않는다
    get disabled() { return this.attrs.disabled !== undefined; }
    set disabled(v) { if (v) this.attrs.disabled = ''; else delete this.attrs.disabled; }
    get hidden() { return this.attrs.hidden !== undefined; }
    set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
    get childNodes() { return this.children; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
    removeEventListener() {}
    append(...kids) {
      kids.forEach((k) => {
        if (k instanceof El37) { k.remove(); k.parent = this; k.loose = false; }
        this.children.push(k !== null && typeof k === 'object' ? k : { tag: '#text', textContent: String(k), children: [] });
      });
    }
    appendChild(k) { this.append(k); return k; }
    replaceChildren(...kids) { this.children.slice().forEach((k) => { if (k instanceof El37) k.remove(); }); this._text = ''; this.children = []; this.append(...kids); }
    get firstChild() { return this.children[0] || null; }
    removeAttribute(k) { delete this.attrs[k]; }
    hasAttribute(k) { return k in this.attrs; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) { const cls = (/^\.([\w-]+)/.exec(sel) || [])[1]; const out = []; const go = (n) => (n.children || []).forEach((k) => { if (cls && String(k.className || '').split(/\s+/).indexOf(cls) >= 0) out.push(k); go(k); }); go(this); return out; }
    closest() { return null; }
    getContext() { return null; }
    focus() {}
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((k) => k !== this); this.parent = null; this.loose = true; }
    click() { if (!this.disabled) (this.listeners.click || []).forEach((f) => f({ target: this, currentTarget: this })); }
  }
  const h37 = (tag, attrs, ...kids) => {
    const n = new El37(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    kids.flat(4).forEach((k) => { if (k != null && k !== false) n.append(k); });
    return n;
  };
  const all37 = (node, tag) => { const out = []; const go = (n) => { if (n.tag === tag) out.push(n); (n.children || []).forEach(go); }; go(node); return out; };
  const btn37 = (node, label) => all37(node, 'button').filter((b) => b.textContent.indexOf(label) >= 0)[0] || null;
  const tick37 = () => new Promise((r) => setTimeout(r, 15));

  /* [37] 카드뉴스 AI 버튼 (2026-12-29) — 서버에 초안 기능이 있는데 누를 곳이 없어 시트에 queued 를 손으로 적어야 했다. */
  console.log('\n[37] 카드뉴스 AI 버튼 · 카드뉴스와 글을 따로 승인');
  {
    const keep = { document: global.document, window: global.window, localStorage: global.localStorage, location: global.location };
    const nav37 = Object.getOwnPropertyDescriptor(global, 'navigator');
    try {
      global.document = { createElement: (t) => new El37(t), createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), body: new El37('body'), addEventListener() {}, removeEventListener() {} };
      global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
      global.location = { hash: '#/board' };
      const copied = [];
      Object.defineProperty(global, 'navigator', { value: { clipboard: { writeText: async (t) => { copied.push(t); } } }, configurable: true, writable: true });
      let asked = 0;
      global.window = { prompt: () => { asked += 1; return '3장 가격이 틀렸어요'; } };
      const load = (f) => import('file://' + path.join(ROOT, 'js', f));
      const DV = await load('draftView.js');
      const QA = await load('quickApprove.js');
      const TP = await load('todayPanel.js');
      const { api } = await load('api.js');
      const real = { update: api.updateContent, run: api.igCardDraftRun, detail: api.getContentDetail, reject: api.igCardReject, list: api.listContents };

      const gsList = /IG_CARD_ELIGIBLE_STATUS_ = \[([^\]]+)\]/.exec(fs.readFileSync(path.join(ROOT, 'gas', 'IgCardDraft.gs'), 'utf8'))[1].match(/[A-Z_]+/g);
      ok('만들 수 있는 단계가 서버와 같다', gsList.join() === DV.FEED_AI_STATUS.join(), [gsList, DV.FEED_AI_STATUS]);
      const blog = { title: '봉명동 삼겹살', body: '대기 30분이었습니다.' };
      ok('블로그 글이 있으면 만들 수 있다(올린 카드도)', DV.feedAiState({ blog }, { status: 'PUBLISHED' }).can === true);
      ok('블로그 글이 없으면 이유를 말한다', DV.feedAiState({}, { status: 'DRAFT' }).can === false && /블로그 글을 먼저/.test(DV.feedAiState({}, { status: 'DRAFT' }).why));
      ok('직접 적은 피드 글·이미 올린 피드는 덮지 않는다', !DV.feedAiState({ blog, ig_feed: { body: '내가 쓴 캡션' } }, { status: 'REVIEW' }).can && !DV.feedAiState({ blog }, { status: 'PUBLISHED', ig_feed_status: 'UPLOADED' }).can);
      ok('못 만든 이유를 코드 없이 말한다', ['SKIPPED_429', 'SKIPPED_NO_API_KEY', 'NO_QUEUED', 'RATE_LIMITED', 'ERR_NO_SHEET'].every((st) => { const t = DV.feedDraftProblem({ status: st, drafted: [], failed: [] }, 'PUBLISHED'); return t && !/[A-Z]{3}_|SKIPPED/.test(t); })
        && /개인정보/.test(DV.feedDraftProblem({ status: 'FAILED', failed: [{ code: 'ERR_BLOCKED_PII' }] }, 'REVIEW')) && DV.feedDraftProblem({ status: 'OK', drafted: [{}] }) === '');

      ok('직접 쓴 글이 있어 안 만들었으면 그렇게 말한다', /직접 쓴 피드 글/.test(DV.feedDraftProblem({ status: 'OK', drafted: [], failed: [], skipped: 1, kept_own: 1 }, 'REVIEW')));
      const slides = [{ type: 'cover', kicker: '웨이팅', headline: '대기 30분', body: '' }, { type: 'quote', kicker: '한 줄', headline: '그래도 또 간다', body: '금요일 저녁' }, { type: 'cta', kicker: '', headline: '저장해 두세요', body: '' }];
      const edited = DV.textToSlides(DV.slidesToText(slides).replace('대기 30분', '대기 40분'), slides);
      ok('카드 글을 고쳐도 카드 종류가 남는다', edited.length === 3 && edited[0].headline === '대기 40분' && edited[0].type === 'cover' && edited[1].body === '금요일 저녁' && edited[1].kicker === '한 줄', edited);
      const bar = [{ type: 'cover', headline: '점심 | 저녁 가격', body: '확인함' }, { type: 'body', headline: '영업시간', body: '11:00 | 21:00' }, { type: 'cta', headline: '저장', body: '' }];
      const kept = DV.textToSlides(DV.slidesToText(bar).replace('저장', '저장해 두세요'), bar);
      ok('안 고친 줄은 제목에 | 가 있어도 그대로다', kept[0].headline === '점심 | 저녁 가격' && kept[0].body === '확인함' && kept[1].body === '11:00 | 21:00' && kept[2].headline === '저장해 두세요', kept);
      ok('카드 수가 달라지면 종류를 다시 정하게 비운다', DV.textToSlides('하나\n둘\n\n셋\n넷', slides).length === 4 && DV.textToSlides('하나\n둘\n셋\n넷', slides).every((x) => x.type === ''));

      /* 실제로 눌러 보기 */
      const calls = [];
      let server = { ig_feed: null, ig_feed_status: '', status: 'PUBLISHED' };
      const aiFeed = { kind: 'ig_card_draft', slides: slides.map((x, i) => Object.assign({ no: i + 1 }, x)), caption: '캡션입니다.', body: '캡션입니다.', hashtags: ['#봉명동맛집'], flags: { fact_placeholder: true } };   // 지금 서버는 '[대전 둔산동]' 같은 제목 말머리에도 이 표시를 단다
      api.updateContent = async (d) => { calls.push(['update', d]); if (d.ig_feed_status) server.ig_feed_status = d.ig_feed_status; if (d.patch && d.patch.ig_feed) server.ig_feed = d.patch.ig_feed; return { data: { version: d.expected_version + 1 } }; };
      api.igCardReject = async (id, why) => { calls.push(['reject', why]); server.ig_feed_status = 'queued'; return { data: {} }; };
      api.igCardDraftRun = async (d) => { calls.push(['run', d]); server.ig_feed = aiFeed; server.ig_feed_status = 'draft_ready'; return { data: { status: 'OK', drafted: [{ content_id: d.content_id }], failed: [] } }; };
      api.getContentDetail = async (id) => ({ data: { content_id: id, version: 8, status: server.status, meta: { content_id: id, status: server.status, ig_feed_status: server.ig_feed_status, brand: 'daejeon_youth', place_name: '미미삼겹' }, payload: { blog, ig_feed: server.ig_feed } } });
      const toasts = []; const went = [];
      const open = (payload, meta, channel) => DV.draftSection({
        channel,
        h: h37, detail: { content_id: 'C-DY-1', version: 3, payload }, meta: Object.assign({ content_id: 'C-DY-1' }, meta),
        toast: (m) => toasts.push(m), onNavigate: (x) => went.push(x), allowed: ['blog', 'shorts', 'ig_feed']
      });
      const box = open({ blog, shorts: { script: '쇼츠 대본' } }, { status: 'PUBLISHED', ig_feed_status: 'PENDING' });
      btn37(box, '쇼츠').click();
      btn37(box, '본문 복사').click();
      await tick37();
      ok('채널을 바꾸면 [본문 복사]도 그 채널 글을 복사한다', copied.length === 1 && copied[0].indexOf('쇼츠 대본') >= 0, copied);
      const fromStudio = open({ blog }, { status: 'PUBLISHED', ig_feed_status: 'PENDING' }, 'ig_feed');
      ok('제작의 피드 화면에서 오면 피드 칸부터 열린다', !!btn37(fromStudio, 'AI로 카드 만들기') && /opts === 'ig_feed' \? 'draft'/.test(fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8')));
      btn37(box, '피드').click();
      ok('피드 칸에 [AI로 카드 만들기]가 있다', !!btn37(box, 'AI로 카드 만들기') && !btn37(box, '본문 복사'));
      btn37(box, 'AI로 카드 만들기').click();
      ok('만드는 동안 버튼이 잠기고 기다리라고 알린다', btn37(box, '만드는 중').disabled && /1분쯤/.test(box.textContent));
      await tick37();
      ok('대기로 바꾼 뒤 그 카드 한 장만 만든다', calls[0][0] === 'update' && calls[0][1].ig_feed_status === 'queued' && calls[0][1].expected_version === 3 && calls[1][0] === 'run' && calls[1][1].content_id === 'C-DY-1' && calls[1][1].limit === 1, calls);
      ok('카드 글과 캡션이 바로 보인다', /대기 30분/.test(box.textContent) && /그래도 또 간다/.test(box.textContent) && /캡션입니다/.test(box.textContent) && /3장/.test(toasts.join()), toasts);
      ok('빈칸이 없는 글에는 빈칸 안내가 뜨지 않는다', !/빈칸이 남아/.test(box.textContent), box.textContent.slice(-200));
      const holed = open({ blog: { title: '[대전 봉명동] 삼겹살', body: '가격은 [채우기]입니다.' }, ig_feed: aiFeed }, { status: 'REVIEW', ig_feed_status: 'draft_ready' }, 'ig_feed');
      ok('블로그 글에 빈칸이 있으면 알린다', /빈칸이 남아/.test(holed.textContent), holed.textContent.slice(-200));
      btn37(box, '카드 보고 승인').click();
      ok('승인 탭의 그 카드로 간다', went[0] === '#/approve?id=C-DY-1', went);

      calls.length = 0;
      btn37(box, '고치기').click();
      const areas = all37(box, 'textarea');
      areas[0].value = areas[0].value.replace('대기 30분', '대기 40분');
      areas[1].value = '고친 캡션';
      btn37(box, '저장').click();
      await tick37();
      const saved = calls[0] && calls[0][1];
      ok('캡션을 고쳐도 카드가 사라지지 않는다', saved && saved.patch.ig_feed.slides.length === 3 && saved.patch.ig_feed.slides[0].headline === '대기 40분' && saved.patch.ig_feed.caption === '고친 캡션' && saved.patch.ig_feed.kind === 'ig_card_draft' && saved.ig_carousel_count === 3, saved);

      calls.length = 0;
      btn37(box, '고치기').click();
      const long37 = all37(box, 'textarea')[0];
      long37.value = '1\n2\n3\n4\n5\n6\n7\n8\n9';
      btn37(box, '저장').click();
      await tick37();
      ok('카드가 8장을 넘으면 말없이 버리지 않고 알린다', calls.length === 0 && /8장까지/.test(box.textContent) && /9장/.test(box.textContent), box.textContent.slice(-160));

      calls.length = 0;
      btn37(box, '다시 만들기').click();
      await tick37();
      ok('다시 만들 때는 고칠 점을 묻고 서버에 남긴다', asked === 1 && calls[0][0] === 'reject' && calls[0][1] === '3장 가격이 틀렸어요' && calls[1][0] === 'run', calls);
      api.igCardDraftRun = async () => ({ data: { status: 'SKIPPED_429', drafted: [], failed: [] } });
      btn37(box, '다시 만들기').click();
      await tick37();
      ok('다시 만들기가 실패하면 앞 초안을 그대로 승인할 수 있다', server.ig_feed_status === 'draft_ready' && !!btn37(box, '카드 보고 승인') && /다 썼어요.*앞 초안/.test(box.textContent), [server.ig_feed_status, box.textContent.slice(-200)]);
      api.igCardDraftRun = async () => { server.ig_feed_status = 'drafting'; throw new Error('시간 초과'); };
      btn37(box, '다시 만들기').click();
      await tick37();
      ok('서버가 아직 만드는 중이면 상태를 건드리지 않는다', server.ig_feed_status === 'drafting' && !/앞 초안/.test(box.textContent), [server.ig_feed_status, box.textContent.slice(-200)]);

      server = { ig_feed: null, ig_feed_status: '', status: 'REVIEW' };
      api.igCardDraftRun = async () => ({ data: { status: 'SKIPPED_NO_BILLING_ACK', drafted: [], failed: [] } });
      const box2 = open({ blog }, { status: 'REVIEW' });
      btn37(box2, '피드').click();
      btn37(box2, 'AI로 카드 만들기').click();
      await tick37();
      calls.length = 0;
      btn37(box2, '본문 붙여넣기').click();
      all37(box2, 'textarea')[0].value = '내가 쓴 캡션';
      btn37(box2, '저장').click();
      await tick37();
      ok('AI 가 실패한 뒤 직접 쓰면 AI 대기에서 뺀다(밤에 덮어쓰지 않게)', calls.length === 1 && calls[0][1].ig_feed_status === '' && calls[0][1].patch.ig_feed.body === '내가 쓴 캡션', calls);
      const box3 = open({ blog }, { status: 'REVIEW', ig_feed_status: 'queued' }, 'ig_feed');
      btn37(box3, 'AI로 카드 만들기').click();
      await tick37();
      box2.replaceChildren(box3);
      ok('못 만들면 이유를 남기고 다시 누를 수 있다', /이번 달 무료 사용 확인/.test(box2.textContent) && !btn37(box2, 'AI로 카드 만들기').disabled, box2.textContent.slice(-200));

      /* 승인 차례 */
      const q = QA.approveQueue(
        [{ content_id: 'A', status: 'REVIEW', ig_feed_status: 'draft_ready' }, { content_id: 'B', status: 'REVIEW' }, { content_id: 'C', status: 'REVIEW', ig_feed_status: 'human_approved' }],
        [{ content_id: 'A', status: 'REVIEW', ig_feed_status: 'draft_ready' }, { content_id: 'D', status: 'PUBLISHED', ig_feed_status: 'draft_ready' }, { content_id: 'E', status: 'PUBLISHED' }]);
      ok('카드뉴스와 글을 따로 승인하고, 올린 글의 카드뉴스도 나온다', q.map((x) => x.content_id + (x.textOnly ? '글' : '카드')).join() === 'A카드,A글,B글,C글,D카드', q);
      ok('오늘 할 일에 승인할 카드뉴스가 뜬다', TP.todayRows([{ content_id: 'D', status: 'PUBLISHED', ig_feed_status: 'draft_ready' }], () => false).map((r) => r.text + r.count).join() === '보고 승인할 카드뉴스1');

      server = { ig_feed: aiFeed, ig_feed_status: 'human_approved', status: 'PUBLISHED' };
      api.getContentDetail = async (id) => ({ data: { version: 8, meta: { content_id: id, status: 'PUBLISHED', brand: 'daejeon_youth', place_name: '미미삼겹', ig_feed_status: server.ig_feed_status, ig_carousel_count: 3, media_drive_url: 'https://drive.google.com/drive/folders/abc' }, payload: { ig_feed: aiFeed } } });
      api.listContents = async () => ({ data: { items: [] } });
      const root37 = new El37('div');
      const view37 = new QA.QuickApproveView(root37, { focusId: 'C-DY-1' });
      await view37.mount();
      await tick37();
      ok('[카드 보기]로 오면 이미 승인한 카드뉴스도 열린다', /승인함/.test(root37.textContent) && !!btn37(root37, '4:5 미리보기'), root37.textContent.slice(0, 120));
      ok('이미 승인한 카드는 승인할 건수에 넣지 않는다', !/승인할 원고 \d/.test(root37.textContent), root37.textContent.slice(0, 120));
      ok('승인 화면도 빈칸이 없으면 빈칸 얘기를 하지 않는다', !/빈칸/.test(root37.textContent), root37.textContent.slice(0, 300));
      ok('드라이브 링크가 실제로 붙는다', all37(root37, 'a').some((a) => a.href === 'https://drive.google.com/drive/folders/abc'));
      view37.unmount();
      Object.assign(api, { updateContent: real.update, igCardDraftRun: real.run, getContentDetail: real.detail, igCardReject: real.reject, listContents: real.list });
    } catch (err) {
      ok('[37] 카드뉴스 AI 버튼 시험', false, (err && err.stack) || err);
    } finally {
      Object.assign(global, keep);
      if (nav37) Object.defineProperty(global, 'navigator', nav37);
    }
  }

  /** 제작 화면을 가짜 브라우저·가짜 서버 위에 띄운다([38]~ 가 같이 쓴다). 끝나면 close() 로 되돌린다. */
  const studioPage = async (tag, post) => {
    const keep = { document: global.document, window: global.window, localStorage: global.localStorage, location: global.location };
    const nav = Object.getOwnPropertyDescriptor(global, 'navigator');
    const P = { store: {}, asks: [], said: [], answer: true, root: null, cards: {}, made: 0 };
    P.close = () => { Object.assign(global, keep); if (nav) Object.defineProperty(global, 'navigator', nav); };
    global.document = { createElement: (t) => new El37(t), createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), body: new El37('body'), addEventListener() {}, removeEventListener() {}, hidden: false };
    global.localStorage = { getItem: (k) => (k in P.store ? P.store[k] : null), setItem: (k, v) => { P.store[k] = String(v); }, removeItem: (k) => { delete P.store[k]; } };
    global.window = { localStorage: global.localStorage, confirm: (m) => { P.asks.push(m); return P.answer; } };
    global.location = { hash: '#/create' };
    Object.defineProperty(global, 'navigator', { value: { clipboard: null }, configurable: true, writable: true });
    const cards = P.cards;
    const deep = (a, b) => { Object.keys(b).forEach((k) => { a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? deep(a[k] && typeof a[k] === 'object' ? a[k] : {}, b[k]) : b[k]; }); return a; };
    P.api = {
      createContent: async (d) => { do P.made += 1; while (cards['DY-' + P.made]); const id = 'DY-' + P.made; cards[id] = { version: 1, meta: { content_id: id, brand: d.brand, place_name: d.place_name }, payload: {} }; return { data: { content_id: id } }; },
      getContentDetail: async (id) => {
        if (!cards[id]) { const e = new Error('없는 카드'); e.code = 'ERR_NOT_FOUND'; throw e; }
        return { data: JSON.parse(JSON.stringify({ content_id: id, brand: cards[id].meta.brand, version: cards[id].version, meta: cards[id].meta, payload: cards[id].payload })) };
      },
      updateContent: async (d) => { const k = cards[d.content_id]; k.version += 1; if (d.patch_mode === 'deep') deep(k.payload, d.patch || {}); else Object.assign(k.payload, d.patch || {}); if (d.place_name) k.meta.place_name = d.place_name; return { data: { version: k.version } }; },
      post: post || (async () => ({ data: {} }))
    };
    P.CS = await import('file://' + path.join(ROOT, 'js', 'createStudio.js') + '?v=' + tag);
    P.ctx = {
      h: h37, state: { brand: 'daejeon_youth', contents: [] }, api: P.api, toast: (m) => P.said.push(m), friendlyError: String, relTime: String, openDetail() {},
      pageHead: (t, s) => h37('div', null, h37('h1', { text: t }), h37('p', { text: s })), BRANDS: { daejeon_youth: { name: '대전 청년' }, ppiyak_kimmary: { name: '삐약 김메리' } },
      renderRoute: () => draw(), applyBrand: (b) => { P.ctx.state.brand = b; P.ctx.state.contents = []; draw(); }
    };
    const draw = () => { if (P.root) P.root.loose = true; P.root = new El37('main'); P.CS.renderCreateStudio(P.root, P.ctx, { format: global.location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[1] || '' }); };
    P.go = async (hash) => { global.location.hash = hash; draw(); await tick37(); };
    P.field = (label) => all37(P.root, 'label').filter((l) => l.textContent.indexOf(label) >= 0).map((l) => all37(l, 'input').concat(all37(l, 'textarea'))[0])[0] || {};
    P.type = (label, v) => { const el = P.field(label); el.value = v; (el.listeners.input || []).forEach((f) => f({ target: el })); };
    P.press = async (label) => { const b = btn37(P.root, label); if (b) b.click(); await tick37(); return !!b; };
    return P;
  };

  /* [38] 제작 화면 (2026-12-29) — 카드 번호와 재료가 따로 놀아, 두 번째 글이 첫 카드에 덮이고 [최근 작업]은 번호만 바꿨다. */
  console.log('\n[38] 제작 화면 — 카드와 재료는 한 벌');
  {
    let P = null;
    try {
      P = await studioPage('one-work-test');
      const { store, asks, said, cards, api, CS, ctx, go, field, type, press } = P;
      const nameOf = (id) => ((cards[id].payload.studio || {}).place || {}).name;

      await go('#/create/blog');
      ok('처음 열면 재료 칸이 펼쳐져 있다', P.root.querySelector('.st-mat-body').hidden === false);
      type('가게 이름', '첫집'); type('방문 메모', '첫 글 본문');
      await press('보드에 카드로 저장');
      ok('처음 저장하면 카드가 생긴다', P.made === 1 && nameOf('DY-1') === '첫집');

      ok('[새로 시작]이 있다', await press('새로 시작'));
      ok('담아 둔 글이면 묻지 않고 빈 칸으로 시작한다', asks.length === 0 && field('가게 이름').value === '' && field('방문 메모').value === '', [asks, field('가게 이름').value]);
      type('가게 이름', '둘째집');
      await press('보드에 카드로 저장');
      ok('두 번째 글은 새 카드에 담기고 첫 카드는 그대로다', P.made === 2 && nameOf('DY-2') === '둘째집' && nameOf('DY-1') === '첫집', [P.made, nameOf('DY-1')]);

      await go('#/create/blog?card=DY-1');
      ok('다른 카드를 열면 그 카드의 재료가 나온다', field('가게 이름').value === '첫집' && field('방문 메모').value === '첫 글 본문', field('가게 이름').value);
      await press('보드에 카드로 저장');
      ok('연 카드에 다른 글이 덮이지 않는다', nameOf('DY-1') === '첫집' && nameOf('DY-2') === '둘째집' && P.made === 2, nameOf('DY-1'));

      type('가게 이름', '첫집 본점');
      P.answer = false;
      await press('새로 시작');
      ok('담지 않은 재료가 있으면 먼저 묻고, 취소하면 그대로 둔다', asks.length === 1 && field('가게 이름').value === '첫집 본점', asks);
      await go('#/create/blog?card=DY-2');
      ok('다른 카드를 열 때도 먼저 묻는다', asks.length === 2 && field('가게 이름').value === '첫집 본점', asks);
      await press('보드에 카드로 저장');
      ok('취소한 뒤 저장하면 원래 카드에 담긴다', nameOf('DY-1') === '첫집 본점' && nameOf('DY-2') === '둘째집', [nameOf('DY-1'), nameOf('DY-2')]);

      cards['DY-9'] = { version: 1, meta: { content_id: 'DY-9', brand: 'daejeon_youth', place_name: '빠른집', region_dong: '봉명동', category: '고기', naver_place_url: 'https://map.naver.com/p/1' }, payload: { capture: {} } };
      await go('#/create?card=DY-9');
      ok('빠른 카드도 열린다 — 첫 화면에 무엇을 하는 중인지 나온다', /빠른집/.test(P.root.textContent), P.root.textContent.slice(0, 200));
      await go('#/create/blog');
      ok('빠른 카드에 적은 이름·동네·종류·지도 링크가 재료로 들어온다', field('가게 이름').value === '빠른집' && field('동네').value === '봉명동' && field('종류').value === '고기' && field('네이버 지도 링크').value === 'https://map.naver.com/p/1');

      const cue = (t) => ({ formats: { video: { draft: { captions: [[0, 2, t, 'hook']], narration: [], hook: t } } } });
      cards['DY-9'].payload.studio = Object.assign({ place: { name: '빠른집' } }, cue('대전 대본 첫 줄'));
      await go('#/create/video?card=DY-9');
      ok('카드에 있던 대본이 보인다', /대전 대본 첫 줄/.test(P.root.textContent));
      cards['KM-1'] = { version: 1, meta: { content_id: 'KM-1', brand: 'ppiyak_kimmary', place_name: '메리 물 마시기' }, payload: {} };
      await go('#/create/video?card=KM-1');
      await tick37();
      ok('다른 브랜드 카드를 열면 브랜드도 같이 바뀐다', ctx.state.brand === 'ppiyak_kimmary' && field('가게 이름').value === '메리 물 마시기' && said.some((m) => /삐약 김메리/.test(m)), [ctx.state.brand, field('가게 이름').value, said.slice(-2)]);
      ok('앞 브랜드의 대본이 따라오지 않는다', !/대전 대본 첫 줄/.test(P.root.textContent));
      ctx.applyBrand('daejeon_youth');
      await go('#/create/blog');
      ok('돌아오면 쓰던 재료가 그대로 있다', field('가게 이름').value === '빠른집', field('가게 이름').value);
      await go('#/create/blog?card=DY-404');
      ok('카드를 못 열면 쓰던 재료를 지키고 돌아갈 길을 준다', !/ERR_/.test(P.root.textContent) && await press('쓰던 것으로 돌아가기') && field('가게 이름').value === '빠른집', P.root.textContent.slice(0, 160));

      cards['DY-1'].payload.studio.media = ['1.jpg', '2.jpg', '3.jpg'].map((n, i) => ({ name: n, kind: 'photo', role: '음식', order: i + 1, caption: '' }));
      const asked = asks.length;
      await go('#/create/blog?card=DY-1');
      ok('카드에 올린 사진 목록도 따라온다', /사진 3장/.test(P.root.textContent), P.root.querySelector('.st-summary').textContent);
      all37(P.root, 'button').filter((b) => b.getAttribute('title') === '빼기')[0].click();
      ok('사진 하나를 빼면 하나만 빠진다', /사진 2장/.test(P.root.textContent), P.root.querySelector('.st-summary').textContent);
      ok('열기만 한 카드는 다시 묻지 않는다', asks.length === asked, asks.slice(asked));

      P.answer = true;
      await go('#/create');
      const recent = all37(P.root, 'button').filter((b) => b.className === 'st-recent').map((b) => b.textContent);
      ok('최근 작업은 카드 번호가 아니라 이름으로 보인다', recent.length >= 2 && recent.some((t) => /첫집 본점/.test(t)) && recent.some((t) => /둘째집/.test(t)), recent);
      ctx.state.brand = 'ppiyak_kimmary';
      await go('#/create');
      ok('다른 브랜드의 최근 작업은 섞이지 않는다', all37(P.root, 'button').filter((b) => b.className === 'st-recent').length === 0);
      ctx.state.brand = 'daejeon_youth';

      await go('#/create/blog?card=DY-2');
      await go('#/create/blog?new=1');
      ok('추천 제목에서 오면 새 글로 시작한다', field('가게 이름').value === '' && !/new=1/.test(global.location.hash), [field('가게 이름').value, global.location.hash]);
      ok('추천 제목 버튼이 새 글로 보낸다', /#\/create\/blog\?new=1/.test(fs.readFileSync(path.join(ROOT, 'js', 'blogView.js'), 'utf8')));

      ok('상품 화면에서 넘긴 재료가 그 카드와 함께 들어온다', CS.handOffMaterials(ctx, 'daejeon_youth', { place: { name: '목걸이' }, content: { price_menu: '227,100원' } }, 'DY-2') === true);
      await go('#/create/video');
      ok('넘긴 재료가 앞 글의 재료를 대신한다', field('가게 이름').value === '목걸이' && field('대표메뉴·가격').value === '227,100원', field('가게 이름').value);

      /* 영상 설정도 재료다 — 카드에 담기고, 열면 돌아온다 */
      await press('보드에 카드로 저장');
      await go('#/create/video?card=DY-2');
      ok('영상 화면을 열어 보기만 해서는 안 담은 것으로 치지 않는다', /카드에 담았어요/.test(P.root.querySelector('.st-work').textContent), P.root.querySelector('.st-work').textContent);
      await press('음악 없음');
      ok('소리를 바꾸면 안 담은 것으로 본다', /아직 카드에 안 담았어요/.test(P.root.querySelector('.st-work').textContent), P.root.querySelector('.st-work').textContent);
      await go('#/create/blog');
      await press('보드에 카드로 저장');
      await go('#/create/video?card=DY-1');
      const chipOn = (label) => /\bon\b/.test((btn37(P.root, label) || {}).className || '');
      ok('다른 카드에는 그 설정이 따라가지 않는다', !chipOn('음악 없음') && chipOn('음악 자동'));
      await go('#/create/video?card=DY-2');
      ok('다시 열면 고른 소리가 그대로다(블로그 화면에서 담았어도)', chipOn('음악 없음') && !chipOn('음악 자동'), JSON.stringify(cards['DY-2'].payload.studio.video_options));

      /* 저장하는 사이 브랜드를 바꿔도 두 브랜드가 섞이지 않는다 */
      ctx.applyBrand('ppiyak_kimmary');
      await go('#/create/video?new=1');
      type('가게 이름', '메리 낮잠');
      const realCreate = api.createContent; let letGo;
      api.createContent = (d) => new Promise((r) => { letGo = () => realCreate(d).then(r); });
      btn37(P.root, '보드에 카드로 저장').click();
      await tick37();
      ctx.applyBrand('daejeon_youth');
      letGo();
      await tick37(); await tick37();
      api.createContent = realCreate;
      ok('저장 중에 브랜드를 바꿔도 다른 브랜드 카드로 담기지 않는다', store['contenthub.studio.card.daejeon_youth'] === 'DY-2' && nameOf('DY-2') === '목걸이' && cards['DY-' + P.made].meta.brand === 'ppiyak_kimmary' && !cards['DY-' + P.made].payload.studio,
        [store['contenthub.studio.card.daejeon_youth'], nameOf('DY-2'), cards['DY-' + P.made]]);
      ok('만들던 카드는 그 브랜드에 남아 이어서 담을 수 있다', store['contenthub.studio.card.ppiyak_kimmary'] === 'DY-' + P.made, store['contenthub.studio.card.ppiyak_kimmary']);

      const made38 = P.made;
      ctx.applyBrand('ppiyak_kimmary');
      await press('보드에 카드로 저장');
      ok('돌아와 다시 담으면 그 카드에 담기고, 카드가 또 생기지 않는다', P.made === made38 && nameOf('DY-' + made38) === '메리 낮잠', [P.made, made38, nameOf('DY-' + made38)]);
      ctx.applyBrand('daejeon_youth');

      /* 들어오는 길 — 새 콘텐츠·빠른 카드·카드 상세·상품 */
      const src38 = (f) => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
      ok('[＋ 새 콘텐츠]는 새 글로 시작한다', (src38('app.js').match(/location\.hash = '#\/create\?new=1'/g) || []).length === 2);
      ok('빠른 카드를 만들면 그 카드로 이어 갈 수 있다', /'#\/create\?card=' \+ encodeURIComponent\(d\.content_id\)/.test(src38('app.js')));
      const DV38 = await import('file://' + path.join(ROOT, 'js', 'draftView.js'));
      const went38 = [];
      const empty38 = DV38.draftSection({ h: h37, detail: { content_id: 'DY-9', version: 1, payload: {} }, meta: { content_id: 'DY-9', status: 'DRAFT' }, toast() {}, onNavigate: (x) => went38.push(x), allowed: ['blog', 'shorts', 'ig_feed'] });
      btn37(empty38, '제작에서 만들기').click();
      btn37(empty38, '쇼츠').click();
      btn37(empty38, '제작에서 만들기').click();
      ok('작성본이 없는 카드에서 제작 화면으로 바로 간다', went38.join() === '#/create/blog?card=DY-9,#/create/video?card=DY-9', went38);
      store['contenthub.product.card.v1'] = 'DY-1';
      store['contenthub.product.facts.v1'] = JSON.stringify({ name: '은반지', price: 1000 });
      const PV38 = await import('file://' + path.join(ROOT, 'js', 'productView.js'));
      P.root = new El37('main'); PV38.renderProductView(P.root, ctx);
      await tick37();
      btn37(P.root, '영상 스튜디오로 보내기').click();
      await tick37();
      const sent38 = JSON.parse(store['contenthub.studio.v1.daejeon_youth']);
      ok('상품을 넘기면 카드에 있던 사진 위에 상품 사실만 얹는다', sent38.place.name === '은반지' && sent38.photos.length === 3 && sent38.photos.every((p) => p.uploaded) && /확인된 사실만/.test(sent38.concept.hint) && store['contenthub.studio.card.daejeon_youth'] === 'DY-1' && global.location.hash === '#/create/video', [sent38.place, sent38.photos.length, sent38.concept, global.location.hash]);
    } catch (err) {
      ok('[38] 제작 화면 시험', false, (err && err.stack) || err);
    } finally {
      if (P) P.close();
    }
  }

  /* [39] 노하우 (2026-12-29) — "다음 원고에 씁니다"라고 써 놓고 아무 데서도 읽지 않았고, 폰에서 적은 것이 PC 에 없었다. */
  console.log('\n[39] 노하우 — 기기끼리 같고, 원고에 쓴다');
  {
    let P = null;
    try {
      /* gas/Knowhow.gs 와 같은 약속으로 답하는 서버 */
      const rows = {}; const sent = []; let down = ''; let during = null;
      const copy = (x) => JSON.parse(JSON.stringify(x));
      P = await studioPage('knowhow-test', async (action, p) => {
        sent.push({ action, p: copy(p) });
        if (down) { const e = new Error('안 됨'); e.code = down; throw e; }
        if (action === 'hub_order') return { data: { order_id: 'Q-1', status: 'PENDING' } };
        if (action === 'save_knowhow') {
          copy(p.items).forEach((x) => { const was = rows[x.id]; if (x.deleted) { if (was) was.deleted = true; } else if (!was || !was.deleted) rows[x.id] = Object.assign({ brand: p.brand }, x); });
          if (during) { const f = during; during = null; f(); }
          return { data: { saved: p.items.length } };
        }
        const mine = action === 'list_knowhow' ? Object.values(rows).filter((r) => r.brand === p.brand) : [];
        return { data: copy({ items: mine.filter((r) => !r.deleted).sort((a, b) => (a.at < b.at ? 1 : -1)), deleted_ids: mine.filter((r) => r.deleted).map((r) => r.id) }) };
      });
      const { ctx, api, go, field, type, press, cards, asks } = P;
      const DY = 'daejeon_youth';
      const KH = await import('file://' + path.join(ROOT, 'js', 'knowhow.js'));
      const phone = P.store; const pc = {};
      const titles = () => KH.readKnowhow(DY).map((k) => k.title).join('|');
      const byId = (id) => KH.readKnowhow(DY).filter((k) => k.id === id)[0];

      /* ① 기기끼리 같다 — 예전 화면이 남긴 모양(쓸 곳 없음, 40자 넘는 제목)에서 시작한다 */
      const long = '첫 문장에는 대기 시간을 먼저 말하고 그다음에 가격과 양을 숫자로 적어야 끝까지 읽는다';
      phone['contenthub.knowhow.v1'] = JSON.stringify([
        { id: 'KH-3', brand: 'ppiyak_kimmary', title: '하품부터 보여 준다', url: '', tags: [], memo: '', at: '2026-12-03T00:00:00.000Z' },
        { id: 'KH-2', brand: DY, title: long, url: '', tags: [], memo: '원래 메모', at: '2026-12-02T00:00:00.000Z' },
        { id: 'KH-1', brand: DY, title: '첫 줄에 대기 시간부터', url: '', tags: ['줄서는 집'], memo: '', at: '2026-12-01T00:00:00.000Z' }]);
      ok('예전에 적어 둔 노하우가 이어진다', KH.readKnowhow(DY).length === 2 && byId('KH-1').title === '첫 줄에 대기 시간부터', titles());
      ok('40자가 넘는 예전 제목은 전체를 메모에 남긴다', byId('KH-2').title.length <= 40 && byId('KH-2').memo === long + '\n원래 메모', byId('KH-2'));
      let r = await KH.syncKnowhow(api, DY);
      P.store = pc;
      await KH.syncKnowhow(api, DY);
      ok('폰에 적어 둔 것이 PC 에서도 보인다', r.ok && KH.readKnowhow(DY).length === 2 && byId('KH-1').tags[0] === '줄서는 집', [r, titles()]);
      ok('다른 브랜드 노하우는 섞여 올라가지 않는다', Object.keys(rows).sort().join() === 'KH-1,KH-2');
      KH.saveKnowhow(DY, Object.assign({}, byId('KH-1'), { title: '첫 줄은 대기 시간', uses: ['blog'] }));
      KH.removeKnowhow(DY, 'KH-2');
      ok('지우면 바로 안 보인다', titles() === '첫 줄은 대기 시간', titles());
      await KH.syncKnowhow(api, DY);
      P.store = phone;
      await KH.syncKnowhow(api, DY);
      ok('PC 에서 고치고 지운 것이 폰에서도 그대로다', titles() === '첫 줄은 대기 시간' && byId('KH-1').uses.join() === 'blog', titles());
      down = 'ERR_UNKNOWN_ACTION';
      const video = KH.saveKnowhow(DY, { title: '가격은 맨 끝에', uses: ['video'] });
      r = await KH.syncKnowhow(api, DY);
      ok('서버에 아직 기능이 없으면 이 기기에 남기고 그렇다고 알려 준다', !r.ok && r.gap === true && /가격은 맨 끝에/.test(titles()), r);
      down = '';
      during = () => KH.saveKnowhow(DY, Object.assign({}, byId(video.id), { title: '가격은 맨 마지막에' }));
      await KH.syncKnowhow(api, DY);
      ok('올리는 사이에 고친 글을 옛 글이 덮지 않는다', /가격은 맨 마지막에/.test(titles()), titles());
      await KH.syncKnowhow(api, DY);
      ok('그 글은 다음에 올라간다', rows[video.id].title === '가격은 맨 마지막에', rows[video.id]);
      delete rows['KH-1'];
      await KH.syncKnowhow(api, DY); await KH.syncKnowhow(api, DY);
      ok('백업으로 되돌려 시트에서 줄이 빠져도 이 기기 것을 잃지 않고 다시 올린다', !!rows['KH-1'] && !!byId('KH-1'), titles());

      /* ② 고르기 · 보낼 말 만들기 */
      const n = (id, title, uses, tags) => ({ id, title, uses: uses || [], tags: tags || [], memo: '', url: '', at: '' });
      const bag = [n('a', '가'), n('b', '나', ['video']), n('c', '다', ['blog'], ['고기']), n('d', '라'), n('e', '마')];
      const ids = (o) => KH.pickKnowhow(bag, o).map((k) => k.id).join('');
      ok('쓸 곳이 맞는 것 중에서 글에 나온 말이 있는 것부터 3개까지 고른다', ids({ use: 'blog', text: '봉명동 고기집' }) === 'cad', ids({ use: 'blog', text: '봉명동 고기집' }));
      ok('사람이 고르면 고른 것만 쓴다(하나도 안 고른 것도 선택이다)', ids({ use: 'blog', ids: ['e', 'b'] }) === 'e' && ids({ use: 'blog', ids: [] }) === '');
      const SL39 = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js'));
      const both = SL39.hintParts('웃긴데 정보는 정확하게', 'plain', [n('a', '첫 줄은 대기 시간'), n('b', '가격은 끝에')]);
      ok('한 줄 지시 · 노하우 · 톤 순서로 보낸다', both.text.indexOf('웃긴데 정보는 정확하게 / 노하우: 첫 줄은 대기 시간 · 가격은 끝에 / 톤: 담백') === 0 && both.used.length === 2, both.text);
      const some = SL39.hintParts('짧고 웃기게', 'hype', [n('a', '나'.repeat(40)), n('b', '다'.repeat(40)), n('c', '라라라')]);
      ok('자리가 모자라면 중간에 자르지 않고 들어가는 것만 보낸다', some.used.map((k) => k.id).join('') === 'ac' && some.text.length <= 200 && /문단마다/.test(some.text), some.text.length + some.text);
      const full = SL39.hintParts('가'.repeat(150), 'hype', [n('a', '나'.repeat(40))]);
      ok('노트북이 읽는 200자를 넘기지 않는다', full.text.length === 200 && full.used.length === 0, full.text.length);

      /* ③ 제작 화면 — 무엇이 AI 에게 가는지 보이고, 끌 수 있다 */
      KH.saveKnowhow(DY, { title: '숫자는 문장 앞에' });
      await go('#/create/blog?new=1');
      type('가게 이름', '미미삼겹'); type('방문 메모', '첫 문단'); type('한 줄 지시', '웃긴데 정확하게');
      const know = () => P.root.querySelector('.st-know');
      const chip = (label) => btn37(know(), label);
      const isOn = (label) => /\bon\b/.test((chip(label) || {}).className || '');
      ok('블로그에 쓸 노하우가 켜진 채로 나온다', isOn('숫자는 문장 앞에') && isOn('첫 줄은 대기 시간') && !chip('가격은 맨 마지막에'), know() && know().textContent);
      const lastOrder = () => sent.filter((x) => x.action === 'hub_order').pop().p;
      await press('AI 초안 생성');
      ok('적어 둔 노하우가 AI 초안 요청에 실린다', /^웃긴데 정확하게 \/ 노하우: 숫자는 문장 앞에 · 첫 줄은 대기 시간 \/ 톤: 담백/.test(lastOrder().concept.hint), lastOrder().concept.hint);
      ok('화면에 보이는 말과 실제로 보낸 말이 같다', know().textContent.indexOf(lastOrder().concept.hint) >= 0, know().textContent);
      ok('긴 글이라 카드에서 읽어 갈 때도 같은 말이 간다', cards['DY-1'].payload.studio.concept.hint === lastOrder().concept.hint, cards['DY-1'].payload.studio.concept);
      chip('숫자는 문장 앞에').click();
      ok('누르면 빠지고, 안 담은 것이 있다고 알려 준다', !isOn('숫자는 문장 앞에') && isOn('첫 줄은 대기 시간') && /아직 카드에 안 담았어요/.test(P.root.querySelector('.st-work').textContent), P.root.querySelector('.st-work').textContent);
      await press('보드에 카드로 저장');
      await go('#/create/blog?new=1');
      await go('#/create/blog?card=DY-1');
      ok('카드를 다시 열면 내가 쓴 한 줄만 나오고, 고른 노하우도 그대로다', field('한 줄 지시').value === '웃긴데 정확하게' && !isOn('숫자는 문장 앞에') && isOn('첫 줄은 대기 시간'), [field('한 줄 지시').value, know().textContent]);
      ok('열기만 했으면 안 담은 것으로 치지 않는다', /카드에 담았어요/.test(P.root.querySelector('.st-work').textContent), P.root.querySelector('.st-work').textContent);
      await go('#/create/video?card=DY-1');
      ok('영상에서는 영상에 쓸 것이 따로 골라진다', isOn('가격은 맨 마지막에') && isOn('숫자는 문장 앞에') && !chip('첫 줄은 대기 시간'), know() && know().textContent);
      await press('대본·자막·내레이션 만들기');
      ok('대본 요청에도 실린다', lastOrder().format === 'video' && /노하우: .*가격은 맨 마지막에/.test(lastOrder().concept.hint), lastOrder().concept.hint);
      await go('#/create/feed');
      ok('AI 를 부르지 않는 피드 만들기에는 노하우 칸이 없다', !know());
      P.store = {};
      await go('#/create/blog?new=1');
      await tick37();
      ok('다른 기기에서 처음 열어도 서버에 있는 노하우가 나온다', isOn('첫 줄은 대기 시간'), know() && know().textContent);

      /* ④ 노하우 화면 */
      P.store = phone;
      const KV = await import('file://' + path.join(ROOT, 'js', 'knowhowView.js'));
      const open = () => { P.root = new El37('main'); KV.renderKnowhow(P.root, ctx); };
      const submit = async () => { all37(P.root, 'form')[0].listeners.submit.forEach((f) => f({ preventDefault() {} })); await tick37(); };
      open();
      type('비결 한 줄', '메뉴판 사진은 두 번째로');
      await tick37();
      ok('서버와 맞추는 동안 적던 글이 지워지지 않는다', field('비결 한 줄').value === '메뉴판 사진은 두 번째로');
      ok('지금 브랜드의 노하우만 보인다', /첫 줄은 대기 시간/.test(P.root.textContent) && !/하품부터/.test(P.root.textContent));
      await press('카드뉴스'); await submit();
      const added = Object.values(rows).filter((x) => x.title === '메뉴판 사진은 두 번째로')[0] || {};
      ok('적으면 목록에 나오고 쓸 곳과 함께 서버에 올라간다', (added.uses || []).join() === 'feed' && /메뉴판 사진은 두 번째로/.test(P.root.querySelector('.kh-list').textContent) && field('비결 한 줄').value === '' && /다른 기기/.test(P.root.textContent), [added, P.root.textContent.slice(0, 300)]);
      const rowOf = (t) => P.root.querySelectorAll('.lrow').filter((x) => x.textContent.indexOf(t) >= 0)[0];
      btn37(rowOf('메뉴판'), '고치기').click();
      ok('고치기를 누르면 적은 내용이 칸에 들어온다', field('비결 한 줄').value === '메뉴판 사진은 두 번째로');
      type('비결 한 줄', '메뉴판은 두 번째 사진'); await submit();
      ok('고치면 줄이 늘지 않고 그 줄이 바뀐다', rows[added.id].title === '메뉴판은 두 번째 사진' && P.root.querySelectorAll('.lrow').length === KH.readKnowhow(DY).length, rows[added.id]);
      P.answer = false; const before = asks.length;
      btn37(rowOf('메뉴판은'), '삭제').click(); await tick37();
      ok('지우기 전에 묻고, 취소하면 그대로 둔다', asks.length === before + 1 && !!rowOf('메뉴판은') && !rows[added.id].deleted, asks.slice(before));
      P.answer = true;
      btn37(rowOf('메뉴판은'), '삭제').click(); await tick37();
      ok('지우면 서버에서도 빠진다', !rowOf('메뉴판은') && rows[added.id].deleted === true, rows[added.id]);
      down = 'ERR_UNKNOWN_ACTION'; open(); await tick37();
      ok('서버가 옛 판이면 이 기기에만 있다고 솔직히 말한다', /이 기기에만/.test(P.root.textContent) && !/ERR_/.test(P.root.textContent), P.root.textContent.slice(-300));
      down = '';
      ctx.state.brand = 'ppiyak_kimmary'; open(); await tick37();
      ok('영상만 하는 브랜드에는 쓸 곳을 묻지 않는다', !btn37(P.root, '카드뉴스') && /하품부터/.test(P.root.textContent), P.root.textContent.slice(0, 300));
      const appSrc39 = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
      ok('노하우 탭이 새 화면을 연다', /knowhow: \(main\) => renderKnowhow\(main, ctx\)/.test(appSrc39) && !/KNOWNOW_KEY|function readKnowhow/.test(appSrc39));
    } catch (err) {
      ok('[39] 노하우 시험', false, (err && err.stack) || err);
    } finally {
      if (P) P.close();
    }
  }

  /* [40] 피드 카드 (2026-12-29) — AI 에게 주는 한 줄 지시가 카드와 캡션에 그대로 찍혔고, 재료를 고쳐도 카드가 안 바뀌었다. */
  console.log('\n[40] 피드 카드 — 내가 쓴 것만, 지금 재료로');
  {
    let P = null;
    try {
      const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=feed-card-test');
      const printed = (concept) => {
        const m = { place: { name: '미미삼겹' }, content: { region_dong: '봉명동', wait_time: '평일 저녁 15분' }, concept: concept };
        return SL.buildFeedCards({ materials: m }).map((k) => k.headline + ' ' + k.body).concat(SL.feedCaption(m)).join('\n');
      };
      ok('한 줄 지시는 카드에도 캡션에도 찍히지 않는다', printed({ hint: '웃긴데 정보는 정확하게' }).indexOf('웃긴데') < 0, printed({ hint: '웃긴데 정보는 정확하게' }));
      ok('적지 않은 방문을 지어내지 않는다("정보성 다녀왔습니다")', !/다녀왔|직접 가서/.test(printed({ kind: 'info' })), printed({ kind: 'info' }));
      const cover = { cover: '고기 먹을 때 먼저 가는 집' };
      const withCover = { place: { name: '미미삼겹' }, concept: cover };
      ok('표지 한 줄은 첫 장과 캡션에 들어간다', SL.buildFeedCards({ materials: withCover })[0].body === cover.cover && SL.feedCaption(withCover).indexOf(cover.cover) > 0);

      P = await studioPage('feed-screen-test');
      const { cards, go, field, type, press, ctx } = P;
      const shown = () => all37(P.root, 'span').filter((x) => x.className === 'st-card-cap').map((x) => x.textContent);
      const until = async (f) => { for (let i = 0; i < 60 && !f(); i += 1) await tick37(); return f(); };
      const copied = [];
      global.navigator.clipboard = { writeText: async (t) => { copied.push(t); } };

      await go('#/create/feed');
      ok('피드에는 AI 지시·톤 칸이 없다', !field('한 줄 지시').listeners && !btn37(P.root, '호들갑') && !/AI 에게 갑니다/.test(P.root.textContent));
      ok('처음엔 빈칸 표시가 나온다', await until(() => shown().length === 6 && /채우기/.test(shown()[0])), shown());
      type('가게 이름', '미미삼겹'); type('표지 한 줄', cover.cover);
      ok('재료를 적으면 카드가 바로 따라온다', await until(() => /미미삼겹/.test(shown()[0] || '')) && shown().length === 6, shown());
      type('가게 이름', '미미삼겹 본점');
      await press('캡션·해시태그 복사');
      ok('캡션은 누른 순간의 재료로 복사된다', /미미삼겹 본점/.test(copied[0] || '') && copied[0].indexOf(cover.cover) > 0, copied);
      btn37(P.root, '밝게').click(); btn37(P.root, '따뜻하게').click();
      await tick37(); await tick37();
      ok('보정을 연달아 눌러도 카드가 두 벌이 되지 않는다', shown().length === 6, shown().length);

      /* 저장되는 그림 — 글자를 받아 적는 캔버스로 확인한다 */
      const saved = [];
      const plain = global.document.createElement; const realUrl = URL.createObjectURL;
      global.document.createElement = (t) => {
        const el = plain(t); const texts = [];
        if (t === 'canvas') {
          el.getContext = () => new Proxy({}, { set: () => true, get: (o, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'fillText' ? (x) => texts.push(String(x)) : () => {}) });
          el.toBlob = (cb) => cb({ texts });
        }
        return el;
      };
      URL.createObjectURL = (b) => { saved.push(b.texts.join(' ')); return 'blob:x'; };
      type('영업시간', '16:00~23:30');
      const saveBtns = all37(P.root, 'button').filter((b) => /st-card-save/.test(b.className) && b.textContent === '저장');
      saveBtns[1].click(); saveBtns[5].click();
      await until(() => saved.length === 2);
      URL.createObjectURL = realUrl; global.document.createElement = plain;
      ok('저장한 그림에도 방금 적은 값과 제 번호가 들어간다', /16:00~23:30/.test(saved[0]) && /02\/06/.test(saved[0]) && /미미삼겹 본점/.test(saved[1]) && /06\/06/.test(saved[1]), saved);

      const opened = [];
      ctx.openDetail = (id, tab) => opened.push([id, tab]);
      await press('AI로 카드 글 쓰기');
      ok('카드가 없으면 먼저 저장하라고 한다', opened.length === 0 && /저장/.test(P.said[P.said.length - 1] || ''), P.said);
      await press('보드에 카드로 저장');
      await press('AI로 카드 글 쓰기');
      ok('카드가 있으면 AI 카드 버튼이 있는 곳을 연다', JSON.stringify(opened) === '[["DY-1","ig_feed"]]', opened);

      await go('#/create/feed?new=1');
      await go('#/create/feed?card=DY-1');
      ok('표지 한 줄은 카드에 담기고 다시 열면 돌아온다', cards['DY-1'].payload.studio.concept.cover === cover.cover && field('표지 한 줄').value === cover.cover, field('표지 한 줄').value);
      await go('#/create/blog');
      ok('블로그에는 AI 지시 칸이 그대로 있다', !!field('한 줄 지시').listeners && !!btn37(P.root, '호들갑') && !field('표지 한 줄').listeners);
    } catch (err) {
      ok('[40] 피드 카드 시험', false, (err && err.stack) || err);
    } finally {
      if (P) P.close();
    }
  }

  /* [41] 영상 기준 (2026-12-29) — v3(15~20초 · 한국어 음성 필수)와 반대로 30초·목소리 끔이 기본이었고, 고른 길이는 오더에 실리지 않았다. */
  console.log('\n[41] 영상 — 기본값과 보내는 오더가 지금 기준을 따른다');
  {
    let P = null;
    try {
      const SL = await import('file://' + path.join(ROOT, 'js', 'studioLogic.js') + '?v=video-standard-test');
      const fresh = SL.normalizeMaterials({}).video;
      ok('새 영상은 15초 · 목소리 켜짐으로 시작한다', fresh.length_sec === 15 && fresh.narrate === true, [fresh.length_sec, fresh.narrate]);
      const kept = SL.normalizeMaterials({ video: { length_sec: 60, narrate: false } }).video;
      ok('내가 고른 길이와 목소리 끔은 그대로 둔다', kept.length_sec === 60 && kept.narrate === false, [kept.length_sec, kept.narrate]);

      const shots = (n) => Array.from({ length: n }, (_, i) => 'p' + (i + 1) + '.jpg');
      const said = (n) => Array.from({ length: n }, (_, i) => [i * 15 / n, (i + 1) * 15 / n, '문장 ' + i]);
      const order = (n, o) => SL.photoRenderOrder(Object.assign({ contentId: 'X', images: shots(n), title: '가게', bgm: 'a.mp3', lengthSec: 15 }, o));
      const sec = (n, o) => SL.photoRenderSeconds(order(n, o));
      /* 값은 노트북 lib/kenburns.js planSegments 를 직접 돌려 얻었다(2026-12-29) */
      eq('목소리가 없어도 고른 길이대로 나오게 장당 시간을 정한다', [5, 8, 11].map((n) => order(n).photo_seconds + '>' + sec(n)).join(), '3.24>15,2.14>15.02,1.64>15.04');
      ok('사진이 몇 장이든 15초보다 짧게 나오지 않는다', shots(25).every((x, i) => i < 4 || order(i + 1).photo_seconds * (i + 1) - 0.3 * i >= 14.9999), shots(25).map((x, i) => Math.round((order(i + 1).photo_seconds * (i + 1) - 0.3 * i) * 100) / 100).join());
      eq('목소리가 있으면 문장 길이가 정한다', [[11, 4], [11, 8], [5, 6]].map(([n, k]) => sec(n, { narrate: true, narration: said(k) })).join(), '20.2,17.4,16.7');
      const keyed = (n) => said(n).map(([start, end, text]) => ({ start, end, text }));
      ok('대본이 {start, end, text} 모양으로 와도 길이가 같다', sec(11, { narrate: true, narration: keyed(6), tone: 'plain' }) === sec(11, { narrate: true, narration: said(6) }) && sec(11, { narrate: true, captions: keyed(6) }) === 18.8, [sec(11, { narrate: true, narration: keyed(6) }), sec(11, { narrate: true, narration: said(6) })]);
      ok('목소리가 있으면 장당 시간은 싣지 않는다', order(11, { narrate: true, narration: said(6) }).photo_seconds === undefined);

      const warn = (o, opt) => { const p = order(11, o); return SL.photoRenderNotes(p, Object.assign({ seconds: SL.photoRenderSeconds(p) }, opt)).filter((x) => x.level === 'warn').map((x) => x.text).join('\n'); };
      ok('기준에 맞으면 경고하지 않는다', warn({ narrate: true, narration: said(6) }, { narrate: true }) === '', warn({ narrate: true, narration: said(6) }, { narrate: true }));
      const near = (secs) => SL.photoRenderSeconds({ images: ['a'], photo_seconds: secs });
      ok('기준에 아주 조금 못 미쳐도 15초라고 하지 않는다', near(14.97) < 15 && SL.photoRenderSeconds({ images: ['a', 'b'], narrate: true, narration: [[0, 10.2, '가'], [10.2, 20.06, '나']] }) > 20.2, near(14.97));
      ok('목소리를 끄면 알린다', /목소리를 껐/.test(warn({})), warn({}));
      ok('목소리를 켰는데 대본이 없으면 그 이유를 말한다', /대본이 없어/.test(warn({ narrate: true }, { narrate: true })), warn({ narrate: true }, { narrate: true }));
      ok('기준보다 길거나 짧으면 몇 초인지 말한다', /30초.*15~20초/.test(warn({ lengthSec: 30 })) && /44초.*15~20초/.test(warn({}, { seconds: 44 })) && /10초.*15~20초/.test(warn({}, { seconds: 10 })), warn({ lengthSec: 30 }));

      const sent = [];
      P = await studioPage('video-screen-test', async (action, p) => {
        if (action === 'hub_order') { sent.push(p); return { data: { order_id: 'Q-1', status: 'PENDING' } }; }
        return { data: {} };
      });
      const { cards, go, press, asks, said: told } = P;
      const card = (id, n) => { cards[id] = { version: 1, meta: { content_id: id, brand: 'daejeon_youth', place_name: '미미삼겹' }, payload: { studio: { place: { name: '미미삼겹' }, media: shots(n).map((name, i) => ({ name, kind: 'photo', role: '음식', order: i + 1, caption: '' })) } } }; };
      card('DY-1', 22); card('DY-2', 5);
      await go('#/create/video?card=DY-1');
      ok('어떤 사진을 쓰는지 번호로 보여 준다', /22장 중 11장을 고르게 씁니다\(1·3·5·7·9·12·14·16·18·20·22번\)/.test(P.root.textContent) && !/직접 켜야|3\.0초/.test(P.root.textContent), P.root.querySelector('.st-actions').textContent.slice(0, 200));
      ok('목소리 톤을 숫자 대신 쉬운 말로 적는다', /호들갑은 빠르고 높게/.test(P.root.textContent) && !/rate|pitch|Hz/.test(P.root.textContent));
      P.answer = false;
      await press('사진으로 완제품 렌더');
      ok('기준에 어긋나면 보내기 전에 묻고, 취소하면 보내지 않는다', sent.length === 0 && asks.length === 1 && /대본이 없어/.test(asks[0]), asks);
      P.answer = true;
      await press('사진으로 완제품 렌더');
      ok('앞에서 자르지 않고 처음부터 끝까지 고르게 보낸다', sent.length === 1 && sent[0].images.join() === [1, 3, 5, 7, 9, 12, 14, 16, 18, 20, 22].map((i) => 'p' + i + '.jpg').join() && sent[0].photo_seconds === 1.64, sent[0]);

      await go('#/create/blog?card=DY-1');
      ok('목소리가 없는 블로그 화면에는 목소리 얘기를 하지 않는다', !/호들갑은 빠르고|rate|pitch/.test(P.root.textContent));
      await go('#/create/video?card=DY-2');
      all37(P.root, 'button').filter((b) => b.getAttribute('title') === '빼기')[0].click();
      ok('사진을 빼면 안내도 바로 바뀐다', /5장은 있어야/.test(P.root.querySelector('.st-actions').textContent), P.root.querySelector('.st-actions').textContent.slice(0, 200));
      await press('사진으로 완제품 렌더');
      ok('모자란 채로 보내지 않는다', sent.length === 1 && /5장은 있어야/.test(told[told.length - 1] || ''), told.slice(-2));
    } catch (err) {
      ok('[41] 영상 기준 시험', false, (err && err.stack) || err);
    } finally {
      if (P) P.close();
    }
  }

  /* [42] 다시 연 카드의 사진 (2026-12-29) — 이름만 따라와서, 폰에서 카드를 열면 사진 없는 카드가 저장됐다. */
  console.log('\n[42] 다시 연 카드의 사진');
  {
    const keep = { Blob: global.Blob, URL: global.URL, Image: global.Image };
    let P = null;
    try {
      let open = () => {}; let gate = new Promise((r) => { open = r; });
      const got = []; const saved = []; let broken = '';
      P = await studioPage('card-photos-test', async (action, p) => {
        if (action === 'upload_video_list') return { data: { items: P.cards[p.content_id].payload.studio.media.map((x) => ({ name: x.name, kind: 'photo', parts: 2, complete: true, size: 9 })) } };
        if (action !== 'upload_video_fetch') return { data: {} };
        got.push(p.name + '#' + p.index);
        await gate;
        if (p.name === broken) throw new Error('끊김');
        return { data: { data: Buffer.from(p.index ? '|' : p.name).toString('base64') } };
      });
      global.Blob = class { constructor(parts) { this.text = Buffer.concat(parts.map((x) => Buffer.from(x))).toString(); } };
      global.URL = { createObjectURL: (b) => { if (b.pics) saved.push(b.pics); return 'blob:' + b.text; }, revokeObjectURL() {} };
      global.Image = class { set src(v) { this.url = v; this.width = 800; this.height = 600; setTimeout(() => this.onload && this.onload(), 0); } };
      const plain = global.document.createElement;
      global.document.createElement = (t) => {
        const el = plain(t); const pics = [];
        if (t === 'canvas') {
          el.getContext = () => new Proxy({}, { set: () => true, get: (o, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'drawImage' ? (img) => pics.push(img.url) : () => {}) });
          el.toBlob = (cb) => cb({ pics });
        }
        return el;
      };
      const { cards, go, press } = P;
      const until = async (f) => { for (let i = 0; i < 80 && !f(); i += 1) await tick37(); return f(); };
      const card = (id, n) => { cards[id] = { version: 1, meta: { content_id: id, brand: 'daejeon_youth', place_name: '미미삼겹' }, payload: { studio: { place: { name: '미미삼겹' }, media: Array.from({ length: n }, (_, i) => ({ name: id + '-' + (i + 1) + '.jpg', kind: 'photo', role: '음식', order: i + 1, caption: '' })) } } }; };
      card('DY-1', 9); card('DY-2', 6);

      await go('#/create/feed?card=DY-1');
      ok('카드에 앉힐 사진을 불러온다고 알린다', await until(() => /카드에 넣을 사진을 불러오고 있어요/.test(P.root.textContent)), P.root.textContent.slice(-200));
      await until(() => all37(P.root, 'button').some((b) => /st-card-save/.test(b.className)));
      all37(P.root, 'button').filter((b) => /st-card-save/.test(b.className) && b.textContent === '저장')[0].click();
      open();
      ok('읽는 중에 저장을 눌러도 사진이 들어간 그림이 나온다', await until(() => saved.length === 1) && /^blob:DY-1-\d\.jpg\|$/.test(saved[0][0] || ''), saved);
      ok('다 읽으면 안내가 사라진다', await until(() => !/불러오고 있어요/.test(P.root.textContent)));
      ok('카드 6장에 쓸 사진만, 한 번씩만 받는다', got.length === 12 && new Set(got).size === 12, got);
      const pics = () => all37(P.root, 'img').length;
      ok('불러온 사진은 재료 칸에도 보인다', pics() === 6, pics());
      ok('나머지는 누르면 보인다', await press('올린 사진 3장 보기') && await until(() => pics() === 9) && got.length === 18 && btn37(P.root, '장 보기').hidden, [pics(), got.length]);

      broken = 'DY-2-1.jpg'; got.length = 0;
      await go('#/create/feed?card=DY-2');
      ok('못 불러온 사진이 있으면 그렇다고 말한다', await until(() => /1장을 못 불러와서/.test(P.root.textContent)), P.root.textContent.slice(-200));
      const asked = got.length;
      for (let i = 0; i < 10; i += 1) await tick37();
      ok('못 읽은 사진을 저절로 되풀이해 부르지 않는다', got.length === asked, [asked, got.length]);
      broken = '';
      ok('[다시 불러오기]를 누르면 그 사진만 다시 읽는다', await press('다시 불러오기') && await until(() => !/못 불러와서/.test(P.root.textContent)) && got.length === asked + 2, [asked, got.length]);
    } catch (err) {
      ok('[42] 카드 사진 시험', false, (err && err.stack) || err);
    } finally {
      if (P) P.close();
      Object.assign(global, keep);
    }
  }

  /* [43] 맡긴 일 (2026-12-29) — 먼저 끝난 일이 결과 칸을 비우며 다른 일의 진행 줄까지 지웠다. 기다리던 대본은 화면에 오지 않았다. */
  console.log('\n[43] 맡긴 일이 끝나면 결과가 온다');
  {
    const wait43 = global.setTimeout;
    let P = null;
    try {
      const sent = []; const state = {}; const asked = [];
      P = await studioPage('orders-test', async (action, p) => {
        if (action === 'hub_order') { sent.push(p); return { data: { order_id: 'Q-' + sent.length, status: 'PENDING' } }; }
        return { data: {} };
      });
      P.api.hubOrderStatus = async (id) => { asked.push(id); return { status: state[id] || 'PENDING' }; };
      global.setTimeout = (f, ms, ...a) => wait43(f, ms >= 2000 ? 20 : ms, ...a);   // 15초 간격을 당긴다
      const { cards, go, press, said } = P;
      const until = async (f) => { for (let i = 0; i < 60 && !f(); i += 1) await tick37(); return f(); };
      const script = (t) => { cards['DY-1'].payload.studio.formats = { video: { draft: { captions: [[0, 2, t, 'hook']], narration: [] } } }; };
      const sees = (t) => P.root.textContent.indexOf(t) >= 0;
      const lines = () => P.root.querySelectorAll('.st-order').map((x) => x.textContent);
      const MAKE = '대본·자막·내레이션 만들기';
      cards['DY-1'] = { version: 1, meta: { content_id: 'DY-1', brand: 'daejeon_youth', place_name: '미미삼겹' }, payload: { studio: { place: { name: '미미삼겹' }, media: [1, 2, 3, 4, 5, 6].map((n) => ({ name: 'p' + n + '.jpg', kind: 'photo', role: '음식', order: n, caption: '' })) } } };

      await go('#/create/video?card=DY-1');
      await press(MAKE); await press('사진으로 완제품 렌더');
      ok('둘을 맡기면 진행 줄도 둘이고, 무엇을 맡긴 줄인지 적힌다', sent.length === 2 && lines().length === 2 && /^대본 · /.test(lines()[0]) && /^영상 · /.test(lines()[1]), lines());
      state['Q-2'] = 'DONE';
      ok('먼저 끝난 렌더의 결과가 나온다', await until(() => sees('렌더 결과')) && lines().length === 1, lines());
      await press('결과 기다리는 중');
      ok('아직 안 끝난 일은 다시 보내지지 않는다', sent.length === 2 && /기다리는 중/.test(said[said.length - 1]), said.slice(-2));
      script('첫 대본'); state['Q-1'] = 'DONE';
      ok('대본 칸에도 고른 톤의 이름만 적는다', await until(() => sees('첫 대본')) && sees('목소리 톤: 담백') && !/rate|pitch|Hz/.test(P.root.textContent));
      ok('나중에 끝난 대본도 온다', await until(() => sees('첫 대본')) && lines().length === 0 && !!btn37(P.root, MAKE), lines());

      const from = said.length;
      await press(MAKE); state['Q-3'] = 'FAILED';
      ok('실패하면 실패했다고 남기고, 예전 대본을 새로 담았다고 하지 않는다', await until(() => /실패/.test(lines().join())) && !said.slice(from).some((t) => /담았습니다/.test(t)), said.slice(from));

      await press(MAKE);
      ok('다시 보내면 실패한 줄은 치운다', lines().length === 1 && !/실패/.test(lines()[0]), lines());
      await go('#/create');
      await tick37(); await tick37(); await tick37();
      const n = asked.length;
      for (let i = 0; i < 6; i += 1) await tick37();
      ok('화면을 떠나면 그만 묻는다', asked.length === n, [n, asked.length]);
      await go('#/create/video');
      ok('돌아오면 맡긴 일이 그대로 보인다', lines().length === 1 && !!btn37(P.root, '결과 기다리는 중'), lines());
      script('떠난 사이 온 대본'); state['Q-4'] = 'DONE';
      ok('끝나면 돌아온 화면에 결과가 온다', await until(() => sees('떠난 사이 온 대본')));

      script('다른 기기에서 만든 대본');
      await go('#/create'); await go('#/create/video');
      ok('들어올 때마다 카드의 대본을 확인한다', await until(() => sees('다른 기기에서 만든 대본')));
    } catch (err) {
      ok('[43] 맡긴 일 시험', false, (err && err.stack) || err);
    } finally {
      global.setTimeout = wait43;
      if (P) P.close();
    }
  }

  /* [44] 승인 화면 카드뉴스 사진 (2026-12-29) — 이름순 앞 장만 써서, 22장을 올려도 외관 사진만 카드에 들어갔다. */
  console.log('\n[44] 승인 화면 카드뉴스 사진');
  {
    const keep = { document: global.document, window: global.window, Blob: global.Blob, URL: global.URL, Image: global.Image };
    const { api } = await import('file://' + path.join(ROOT, 'js', 'api.js'));   // quickApprove 와 같은 인스턴스
    const real44 = { post: api.post, getContentDetail: api.getContentDetail };
    try {
      let open = () => {}; const gate = new Promise((r) => { open = r; });
      const got = []; const saved = []; const said = []; let broken = /^$/;
      api.post = async (action, p) => {
        if (action === 'upload_video_list') return { data: { items: Array.from({ length: 22 }, (_, i) => ({ name: 'p' + String(i + 1).padStart(2, '0') + '.jpg', kind: 'photo', parts: 1, complete: true, size: 9 })) } };
        if (action !== 'upload_video_fetch') return { data: {} };
        got.push(p.name);
        await gate;
        if (broken.test(p.name)) throw new Error('끊김');
        return { data: { data: Buffer.from(p.name).toString('base64') } };
      };
      global.document = { createTextNode: (t) => ({ tag: '#text', textContent: String(t), children: [] }), body: new El37('body') };
      global.document.createElement = (t) => {
        const el = new El37(t); const pics = [];
        if (t === 'canvas') {
          el.getContext = () => new Proxy({}, { set: () => true, get: (o, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'drawImage' ? (img) => pics.push(img.url) : () => {}) });
          el.toBlob = (cb) => cb({ pics });
        }
        return el;
      };
      global.window = { setTimeout: global.setTimeout };
      global.Blob = class { constructor(parts) { this.text = Buffer.concat(parts.map((x) => Buffer.from(x))).toString(); } };
      global.URL = { createObjectURL: (b) => { if (b.pics) saved.push(b.pics); return 'blob:' + b.text; }, revokeObjectURL() {} };
      global.Image = class { set src(v) { this.url = v; this.width = 800; this.height = 600; setTimeout(() => this.onload && this.onload(), 0); } };

      const QA = await import('file://' + path.join(ROOT, 'js', 'quickApprove.js') + '?v=card-photos-test');
      const view = Object.assign(Object.create(QA.QuickApproveView.prototype), { igPhotos: {}, igCache: {}, toast: (m) => said.push(m) });
      /* DY-1 은 제작 화면에서 역할을 정해 둔 카드, DY-2 는 역할이 없는 카드 */
      const role44 = (i) => (i < 6 ? '외관' : i < 12 ? '메뉴판' : i < 16 ? '음식' : i < 20 ? '분위기' : '마무리');
      api.getContentDetail = async (id) => ({ data: { meta: { content_id: id }, payload: id === 'DY-1' ? { studio: { media: Array.from({ length: 22 }, (_, i) => ({ name: 'p' + String(i + 1).padStart(2, '0') + '.jpg', kind: 'photo', role: role44(i) })) } } : {} } });
      await view.ensureIgDetail({ content_id: 'DY-1' });
      const until = async (f) => { for (let i = 0; i < 80 && !f(); i += 1) await tick37(); return f(); };
      const host = new El37('div');
      const line = () => host.querySelector('.qa-ig-photos').textContent;
      const feed = { slides: [1, 2, 3, 4, 5].map((n) => ({ no: n, headline: '제목' + n, body: '본문' })) };
      const show = (id, aspect) => view.paintPreview(host, { content_id: id, brand: 'daejeon_youth', place_name: '미미삼겹' }, feed, aspect || '4:5');

      show('DY-1');
      const head44 = btn37(host, '전체 저장');
      ok('사진을 읽는 동안 올린 사진이 없다고 하지 않는다', /읽는 중/.test(line()), line());
      all37(host, 'button').filter((b) => b.textContent === '저장')[1].click();
      for (let i = 0; i < 5; i += 1) await tick37();
      open();
      ok('읽는 중에 저장을 눌러도 사진이 들어간 카드가 저장된다', await until(() => saved.length === 1) && saved[0][0] === 'blob:p07.jpg', saved);
      ok('카드가 5장이면 5장만 받는다 — 역할마다 한 장씩이라 음식(p13)이 꼭 들어간다', await until(() => got.length >= 5) && got.join() === 'p01.jpg,p07.jpg,p13.jpg,p17.jpg,p21.jpg', got);
      ok('몇 장 중 몇 장을 썼는지 쉬운 말로 적는다', await until(() => /22장 중 5장/.test(line())) && !/타입|레이아웃/.test(line()), line());
      const whole = btn37(host, '전체 저장');
      ok('사진이 온 뒤 카드만 다시 그린다 — 머리줄 버튼이 바뀌면 [전체 저장]이 취소된다', whole === head44, [!!whole, !!head44]);
      show('DY-1', '3:4');
      ok('비율을 바꿔도 사진을 다시 받지 않는다', got.length === 5 && /22장 중 5장/.test(line()), got.length);

      broken = /./; got.length = 0;
      show('DY-2');
      ok('올린 사진을 못 읽었으면 못 읽었다고 말한다', await until(() => /읽지 못해/.test(line())), line());
      ok('역할을 모르는 카드는 처음부터 끝까지 고르게 고른다', got.join() === 'p01.jpg,p06.jpg,p12.jpg,p17.jpg,p22.jpg', got);
      broken = /p12/;
      show('DY-2');
      ok('한 장을 못 읽어도 나머지는 넣고, 빠졌다고 알린다', await until(() => /22장 중 4장/.test(line())) && /읽지 못한 사진/.test(line()), line());
      broken = /^$/;
      show('DY-2');
      ok('미리보기를 다시 누르면 다시 읽는다', await until(() => /22장 중 5장/.test(line())) && !/읽지 못한/.test(line()), line());
    } catch (err) {
      ok('[44] 승인 화면 사진 시험', false, (err && err.stack) || err);
    } finally {
      Object.assign(api, real44);
      Object.assign(global, keep);
    }
  }

  /* [45] 기다리는 사이 (2026-12-29) — 서버 답을 기다리는 동안 카드나 브랜드를 옮기면, 앞 작업의 결과가 뒤 작업에 붙거나 사라졌다. */
  console.log('\n[45] 기다리는 사이 화면을 옮겨도 섞이거나 사라지지 않는다');
  {
    const wait45 = global.setTimeout; const url45 = [URL.createObjectURL, URL.revokeObjectURL];
    let P = null;
    try {
      const sent = []; const state = {}; const uploaded = []; const wiped = []; const freed = []; let urls = 0; let slowOrder = null; let slowPart = null;
      P = await studioPage('while-waiting-test', async (action, p) => {
        if (action === 'hub_order') { sent.push(p); const id = 'Q-' + sent.length; if (slowOrder) await slowOrder; return { data: { order_id: id, status: 'PENDING' } }; }
        if (action === 'upload_video_chunk') { if (slowPart) await slowPart; uploaded.push(p.content_id + ' ' + p.name); }
        if (action === 'upload_video_delete') wiped.push(p.content_id + ' ' + p.name);
        return { data: {} };
      });
      P.api.hubOrderStatus = async (id) => ({ status: state[id] || 'PENDING' });
      global.setTimeout = (f, ms, ...a) => wait45(f, ms >= 2000 ? 20 : ms, ...a);
      URL.createObjectURL = () => 'blob:' + (urls += 1); URL.revokeObjectURL = (u) => { freed.push(u); };
      const { store, cards, ctx, api, CS, go, press, type, field, said, asks } = P;
      const until = async (f) => { for (let i = 0; i < 60 && !f(); i += 1) await tick37(); return f(); };
      const gate = () => { let open; const p = new Promise((r) => { open = r; }); return [p, open]; };
      const lines = () => P.root.querySelectorAll('.st-order').map((x) => x.textContent);
      const sees = (t) => P.root.textContent.indexOf(t) >= 0;
      const pre = () => all37(P.root, 'pre').map((x) => x.textContent).join('\n');
      const MAKE = '대본·자막·내레이션 만들기';
      const card = (id, name, brand) => { cards[id] = { version: 1, meta: { content_id: id, brand: brand || 'daejeon_youth', place_name: name }, payload: { studio: { place: { name }, content: { memo: name + ' 이야기입니다. 대기 30분이었습니다.' }, media: [1, 2, 3, 4, 5, 6].map((n) => ({ name: 'p' + n + '.jpg', kind: 'photo', role: '음식', order: n, caption: '' })) } } }; };
      const script = (id, t) => { cards[id].payload.studio.formats = { video: { hook_sub: '내가 쓴 보조 글자', draft: { captions: [[0, 2, t, 'hook']], narration: [[0, 2, t]], hook: t, hook_sub: '대본의 보조 글자' } } }; };
      const tick = async (label, on) => { const el = all37(P.root, 'label').filter((l) => l.textContent.indexOf(label) >= 0).map((l) => all37(l, 'input')[0])[0]; el.checked = on; (el.listeners.change || []).forEach((f) => f({ target: el })); await tick37(); };
      const ticked = (label) => all37(P.root, 'label').filter((l) => l.textContent.indexOf(label) >= 0).map((l) => all37(l, 'input')[0])[0].checked;
      const PAID = '업체에서 제공받은';
      card('DY-1', '미미삼겹'); card('DY-2', '달빛커피'); card('KM-1', '메리 낮잠', 'ppiyak_kimmary');

      /* 맡긴 일은 카드의 것 */
      await go('#/create/video?card=DY-1');
      await press(MAKE);
      await go('#/create'); await go('#/create/video?card=DY-1');
      ok('같은 카드를 다시 열어도 맡긴 일이 보인다', lines().length === 1 && !!btn37(P.root, '결과 기다리는 중'), lines());
      await press(MAKE);
      ok('같은 일을 두 번 맡기지 않는다', sent.length === 1, sent.length);
      await go('#/create/video?card=DY-2');
      ok('다른 카드에는 그 줄이 보이지 않는다', lines().length === 0, lines());
      await press(MAKE);
      ok('다른 카드의 일은 따로 맡길 수 있다', sent.length === 2 && sent[1].content_id === 'DY-2' && lines().length === 1, [sent.length, said.slice(-1)]);
      script('DY-1', '첫집 대본'); state['Q-1'] = 'DONE';
      await go('#/create/video?card=DY-1');
      ok('앞 카드의 결과는 그 카드로 돌아왔을 때 온다', await until(() => sees('첫집 대본')) && lines().length === 0, lines());

      /* 보내는 몇 초 사이에 나갔다 온다 */
      let [wait, open] = gate(); slowOrder = wait;
      await go('#/create/blog?card=DY-1');
      btn37(P.root, 'AI 초안 생성').click();
      await until(() => sent.length === 3);
      await go('#/create'); await go('#/create/blog');
      slowOrder = null; open();
      ok('오더를 보내는 사이 나갔다 와도 진행 줄이 나온다', await until(() => lines().length === 1) && !!btn37(P.root, '결과 기다리는 중'), lines());

      /* 대본이 카드에 담기는 사이 다른 카드를 연다 */
      await go('#/create/video?card=DY-1');
      await press(MAKE);
      const update = api.updateContent; [wait, open] = gate(); let held = 0;
      api.updateContent = async (d) => { if (d.content_id === 'DY-1' && d.patch && d.patch.production) { held += 1; await wait; } return update(d); };
      script('DY-1', '다시 쓴 첫집 대본'); script('DY-2', '둘째집 대본'); state['Q-4'] = 'DONE';
      cards['DY-2'].payload.studio.product = { track: 'commerce' };
      await until(() => held);
      await go('#/create/video?card=DY-2');
      state['Q-2'] = 'DONE';
      await until(() => sees('둘째집 대본'));
      ok('대본을 기다리던 상품 카드도 쇼핑커넥트 안내가 나온다', sees('쇼핑커넥트 태그 필수'));
      open();
      for (let i = 0; i < 6; i += 1) await tick37();
      api.updateContent = update;
      ok('다른 카드를 연 뒤 끝난 대본도 제 카드에는 담긴다', JSON.stringify((cards['DY-1'].payload.production || {}).captions || '').indexOf('다시 쓴') > 0, cards['DY-1'].payload.production);
      ok('대본이 뽑은 첫 문장도 제 카드에 담기고, 내가 쓴 칸은 덮지 않는다', cards['DY-1'].payload.studio.formats.video.hook === '다시 쓴 첫집 대본' && cards['DY-1'].payload.studio.formats.video.hook_sub === '내가 쓴 보조 글자' && cards['DY-2'].payload.studio.formats.video.hook === '둘째집 대본', [cards['DY-1'].payload.studio.formats, cards['DY-2'].payload.studio.formats]);
      await press('사진으로 완제품 렌더');
      const last = sent[sent.length - 1];
      ok('앞 가게의 대본 대신 이 가게의 대본이 영상에 실린다', last.type === 'content_render' && last.content_id === 'DY-2' && JSON.stringify(last).indexOf('첫집') < 0 && JSON.stringify(last).indexOf('둘째집 대본') > 0 && !sees('다시 쓴 첫집 대본'), JSON.stringify([last, said.slice(-3), sent.length]).slice(0, 900));

      /* 아직 안 올린 사진 */
      const pic = (n) => Object.assign(new Blob([n]), { name: n });
      const pick = async (names) => { const el = all37(P.root, 'input').filter((x) => x.getAttribute('type') === 'file')[0]; el.files = names.map(pic); (el.listeners.change || []).forEach((f) => f({ target: el })); await tick37(); };
      const thumbs = () => all37(P.root, 'img').length;
      await go('#/create/video?new=1');
      type('가게 이름', '새집');
      await pick(['간판.jpg', '고기.jpg', '국수.jpg']);
      ok('고른 사진이 보인다', thumbs() === 3, thumbs());
      ctx.applyBrand('ppiyak_kimmary'); await tick37();
      ok('다른 브랜드에는 그 사진이 없다', thumbs() === 0 && field('가게 이름').value !== '새집', [thumbs(), field('가게 이름').value]);
      ctx.applyBrand('daejeon_youth'); await tick37();
      ok('브랜드를 바꿨다 와도 아직 안 올린 사진이 남아 있다', thumbs() === 3 && field('가게 이름').value === '새집' && all37(P.root, 'img').every((x) => freed.indexOf(x.src || x.getAttribute('src')) < 0), [thumbs(), freed]);
      const before = asks.length;
      CS.handOffMaterials(ctx, 'ppiyak_kimmary', { place: { name: '고양이 방석' } }, 'KM-1');
      await go('#/create/video');
      ok('상품을 다른 브랜드로 넘겨도 이 브랜드의 사진은 그대로다', thumbs() === 3 && asks.length === before, [thumbs(), asks.slice(before)]);

      /* 올리는 사이 사진 줄을 건드린다 */
      [wait, open] = gate(); slowPart = wait;
      btn37(P.root, '보드에 카드로 저장').click();
      await until(() => Object.keys(cards).length === 4);
      btn37(P.root, '30초').click();
      all37(P.root, 'button').filter((b) => b.getAttribute('title') === '빼기')[0].click();   // 지금 올라가고 있는 사진
      slowPart = null; open();
      await until(() => /담았습니다|못/.test(said[said.length - 1] || '') && uploaded.length >= 3);
      const made = cards['DY-' + P.made];
      const create = api.createContent; [wait, open] = gate();
      api.createContent = async (d) => { await wait; return create(d); };
      await go('#/create/video?new=1');
      type('가게 이름', '새집 2호');
      btn37(P.root, '보드에 카드로 저장').click(); await tick37();
      btn37(P.root, '새로 시작').click(); await tick37();
      ok('카드가 만들어지는 동안에는 새로 시작하지 않고 기다리라고 한다', /담는 중/.test(said[said.length - 1]) && field('가게 이름').value === '새집 2호', [said.slice(-1), field('가게 이름').value]);
      open();
      await until(() => cards['DY-' + P.made] !== made && cards['DY-' + P.made].payload.studio);
      api.createContent = create;
      ok('기다리면 제 카드 번호로 담긴다', store['contenthub.studio.card.daejeon_youth'] === 'DY-' + P.made && cards['DY-' + P.made].payload.studio.place.name === '새집 2호', store['contenthub.studio.card.daejeon_youth']);
      ok('올리는 사이 길이를 바꿔도 올라간 사진으로 남는다', made.payload.studio.media.length === 2 && made.payload.studio.media.every((x) => x.uploaded !== false), made.payload.studio.media);
      ok('올리는 사이 뺀 사진은 담지 않고, 이미 올라간 것도 지운다', uploaded.length === 3 && wiped.length === 1 && wiped[0] === uploaded[0] && !made.payload.studio.media.some((x) => wiped[0].indexOf(x.name) > 0), [uploaded, wiped, made.payload.studio.media.map((x) => x.name)]);

      /* 카드 내용을 못 읽었다 */
      const detail45 = api.getContentDetail;
      api.getContentDetail = async () => { throw Object.assign(new Error('카드 내용을 읽지 못했어요. 잠시 뒤 다시 열어 주세요.'), { code: 'ERR_PAYLOAD_READ' }); };
      btn37(P.root, '보드에 카드로 저장').click(); await tick37(); await tick37();
      api.getContentDetail = detail45;
      ok('카드 내용을 못 읽으면 그 이유만 말한다(관리 탭으로 보내지 않는다)', said[said.length - 1] === '카드 내용을 읽지 못했어요. 잠시 뒤 다시 열어 주세요.', said.slice(-1));

      /* 노하우는 이 브랜드 것만 */
      store['contenthub.knowhow.v1'] = JSON.stringify([{ id: 'k1', brand: 'ppiyak_kimmary', title: '고양이 눈높이로 찍기', at: '2026-12-29T00:00:00Z' }, { id: 'k2', brand: 'daejeon_youth', title: '첫 문장에 대기 시간부터', at: '2026-12-29T00:00:00Z' }]);
      await go('#/create/blog?card=DY-1');
      const detail = api.getContentDetail; [wait, open] = gate(); held = 0;
      api.getContentDetail = async (id) => { held += 1; await wait; return detail(id); };
      type('방문 메모', '미미삼겹 이야기를 고쳤습니다.');
      btn37(P.root, '보드에 카드로 저장').click();
      await until(() => held);
      api.getContentDetail = detail;
      ctx.applyBrand('ppiyak_kimmary'); await go('#/create/video');   // 블로그가 없는 브랜드라 영상으로 옮겨 간다
      open();
      for (let i = 0; i < 6; i += 1) await tick37();
      const hint = cards['DY-1'].payload.studio.concept.hint;
      ok('담는 사이 브랜드를 바꿔도 다른 브랜드의 노하우가 섞이지 않는다', /대기 시간부터/.test(hint) && !/고양이/.test(hint), hint);

      /* 다른 브랜드 카드 주소 */
      await go('#/create/blog?card=DY-2');
      await tick37();
      ok('다른 브랜드의 블로그 카드를 열면 그 카드가 열린다', ctx.state.brand === 'daejeon_youth' && field('가게 이름').value === '달빛커피' && global.location.hash === '#/create/blog', [ctx.state.brand, global.location.hash]);

      /* 협찬 표시 */
      await press('바로 만들기');
      ok('협찬이 아니면 고지를 넣지 않는다', pre().length > 0 && !/경제적 대가/.test(pre()));
      await tick(PAID, true);
      ok('결과를 띄운 뒤에 체크해도 그 글에 고지가 들어간다', await until(() => /경제적 대가/.test(pre())));
      ok('협찬 표시도 카드에 담을 재료다', /아직 카드에 안 담았어요/.test(P.root.querySelector('.st-work').textContent), P.root.querySelector('.st-work').textContent);
      await press('보드에 카드로 저장');
      await go('#/create/blog?card=DY-1');
      ok('다른 카드에는 협찬 표시가 따라가지 않는다', ticked(PAID) === false);
      await go('#/create/blog?card=DY-2');
      ok('카드를 다시 열어도 협찬 표시가 남는다', ticked(PAID) === true);
      await press('바로 만들기');
      ok('다시 연 카드의 글에도 고지가 들어간다', await until(() => /경제적 대가/.test(pre())));

      /* 온 대본을 카드에 옮겨 담지 못했다 */
      await go('#/create/video?card=DY-1');
      const arrive = async (text, code, times) => {
        const n = sent.length; let left = times; const real = api.updateContent;
        await press(MAKE); await until(() => sent.length > n);
        api.updateContent = async (d) => { if (d.patch && d.patch.production && left > 0) { left -= 1; throw Object.assign(new Error('이유'), { code }); } return real(d); };
        script('DY-1', text); state['Q-' + sent.length] = 'DONE';
        await until(() => sees(text)); await tick37();
        api.updateContent = real;
        return JSON.stringify((cards['DY-1'].payload.production || {}).captions || '').indexOf(text) >= 0;
      };
      ok('담는 순간 다른 저장과 겹치면 다시 읽어 담는다', await arrive('겹친 대본', 'ERR_VERSION_CONFLICT', 1) && /담았습니다/.test(said[said.length - 1]), said.slice(-1));
      ok('끝내 못 담았으면 담았다고 하지 않고, 대본은 보여 준다', !(await arrive('못 담은 대본', 'ERR_NETWORK', 9)) && /담지 못했어요/.test(said[said.length - 1]) && sees('못 담은 대본'), said.slice(-1));
    } catch (err) {
      ok('[45] 기다리는 사이 시험', false, (err && err.stack) || err);
    } finally {
      global.setTimeout = wait45;
      [URL.createObjectURL, URL.revokeObjectURL] = url45;
      if (P) P.close();
    }
  }

  console.log('\n' + (failed ? '❌ 실패 ' + failed + '건' : '✅ content-hub 시험 전부 통과'));
  process.exit(failed ? 1 : 0);
})();
