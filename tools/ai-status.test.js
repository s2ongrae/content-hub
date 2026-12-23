'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const S = require('./ai-status.js');

const BODY = (left, next = '- 없음') => `## 작업자\n- 클로드 / 회사 PC\n\n## 한 일\n- 스크립트 추가\n\n## 남은 일\n${left}\n\n## 다음 할 일\n${next}\n`;

test('PR 검사: 네 칸을 채우고 남은 일이 끝났으면 통과', () => {
  assert.deepEqual(S.checkPr(BODY('- [x] 시험'), false), []);
  assert.deepEqual(S.checkPr(BODY('없음'), false), []);
  assert.deepEqual(S.checkPr(BODY('- [x] 시험').replace(/\n/g, '\r\n'), false), []);
});

test('PR 검사: 빈 본문·안내 주석만 있는 틀은 네 칸 모두 걸린다', () => {
  assert.equal(S.checkPr('', true).length, 4);
  const tpl = fs.readFileSync(path.join(__dirname, '..', '.github', 'pull_request_template.md'), 'utf8');
  assert.equal(S.checkPr(tpl, true).length, 4);
});

test('PR 검사: 남은 일이 있으면 드래프트일 때만 통과', () => {
  assert.deepEqual(S.checkPr(BODY('- [ ] 폰 확인'), true), []);
  assert.equal(S.checkPr(BODY('- [ ] 폰 확인'), false).length, 1);
});

test('브랜치: 열린 PR·스쿼시로 합쳐진 것은 빼고, 합친 뒤 더 올린 것은 남긴다', () => {
  const b = (name, oid) => ({ name, oid });
  const got = S.orphanBranches([b('open', '1'), b('merged', '2'), b('merged-more', '9'), b('lost', '4')],
    [{ headRefName: 'open' }], [{ headRefName: 'merged', headRefOid: '2' }, { headRefName: 'merged-more', headRefOid: '3' }]);
  assert.deepEqual(got.map((x) => x.name), ['merged-more', 'lost']);
});

test('작은 계산: 주소·오래됨·제어문자·새 변경', () => {
  assert.equal(S.repoSlug('https://github.com/a/b.github.io.git'), 'a/b.github.io');
  assert.equal(S.repoSlug('git@github.com:a/b.git'), 'a/b');
  const now = Date.parse('2026-12-23T12:00:00Z');
  assert.equal(S.isStale('2026-12-22T11:00:00Z', now), true);
  assert.equal(S.isStale('2026-12-23T11:00:00Z', now), false);
  assert.equal(S.clean('a\u001b[31m\nb'), 'a [31m b');
  assert.deepEqual(S.newSince(['a', 'b'], ['a']), ['b']);
});

test('훅 출력: 도구마다 맞는 모양의 JSON', () => {
  assert.equal(S.startOutput('claude', 'x'), 'x');
  assert.equal(JSON.parse(S.startOutput('gemini', 'x')).hookSpecificOutput.additionalContext, 'x');
  assert.equal(JSON.parse(S.startOutput('agy', 'x')).injectSteps[0].systemMessage.systemMessage, 'x');
  assert.equal(JSON.parse(S.stopOutput('claude', 'r')).decision, 'block');
  assert.equal(JSON.parse(S.stopOutput('gemini', 'r')).decision, 'deny');
  assert.equal(JSON.parse(S.stopOutput('agy', 'r')).decision, 'continue');
  assert.equal(S.stopOutput('claude'), '');
});

test('종료 훅: 남의 변경에는 조용하고, 내 변경은 한 번만 알린다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-status-'));
  try {
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: dir, stdio: 'pipe' });
    fs.mkdirSync(path.join(dir, 'tools'));
    fs.copyFileSync(path.join(__dirname, 'ai-status.js'), path.join(dir, 'tools', 'ai-status.js'));
    git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-q', '-m', 'init');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const hook = (flag, extra = {}) => spawnSync(process.execPath, [path.join(dir, 'tools', 'ai-status.js'), flag, 'claude'],
      { cwd: dir, encoding: 'utf8', input: JSON.stringify({ session_id: 's1', ...extra }) }).stdout.trim();
    fs.writeFileSync(path.join(dir, 'other.txt'), '남의 것');
    assert.equal(hook('--stop'), '', '기준점이 없으면 조용하다');
    assert.match(hook('--start'), /이어받기 상태/);
    assert.equal(hook('--stop'), '', '시작 전부터 있던 변경');
    fs.writeFileSync(path.join(dir, 'mine.txt'), '내 것');
    assert.equal(hook('--stop', { stop_hook_active: true }), '', '이미 이어서 도는 중이면 멈추게 둔다');
    const said = JSON.parse(hook('--stop'));
    assert.equal(said.decision, 'block');
    assert.match(said.reason, /mine\.txt/);
    assert.doesNotMatch(said.reason, /other\.txt/);
    assert.equal(hook('--stop'), '', '같은 상태로 두 번 말하지 않는다');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
