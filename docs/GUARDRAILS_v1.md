# 가드레일 v1 — 0원 · 비밀 금지 · 계정 로그인 금지 · 도구 버전 핀 (2026-12-31)

> `CLAUDE.md`·`AGENTS.md`·기능 문서에 흩어진 **어기면 안 되는 선**을 한 장으로 모은 요약이다.
> 원칙을 프롬프트가 아니라 저장소 파일에 둔다(2026-12-31 Threads AI 수집 4회차 TOP 1·3 반영).
> **요약과 원문이 어긋나면 원문이 기준이다.** 새 규칙은 원래 문서에 날짜·이유와 함께 적고, 여기에는 1줄 요약과 링크만 더한다.

## 1. 비용 0원 — 유료 API·결제를 붙이지 않는다

- 이 저장소와 딸린 자동화는 **결제수단을 연결하지 않은 무료 티어**로만 돈다. 결제 연결 = "0원 가드"가 깨진 것.
- GAS 가 부르는 Gemini API 는 `gas/GeminiGuard.gs` 의 허용목록(`GEMINI_FREE_TIER_MODELS_`)만 부른다. 유료 티어 전용 모델은 호출 전에 `ERR_MODEL_NOT_ALLOWED` 로 끝난다.
- Google AI Pro 의 월 $10 Gemini API 크레딧은 **Cloud Billing 연결 + $5 선불**이 필요하다 → 에이전트는 붙이지 않는다. 사람이 결정할 때만 켠다. → [`AI_PRO_MODELS_v1.md`](AI_PRO_MODELS_v1.md) · [`GEMINI_FREE_TIER_v1.md`](GEMINI_FREE_TIER_v1.md)
- 영상 Phase 1 은 유료 API 없음. Flow 는 로그인·브라우저 세션 기반이라 자동화 대상이 아니다. → [`CREATE_STUDIO_v1.md`](CREATE_STUDIO_v1.md) · [`FREE_AI_VIDEO_V1.md`](FREE_AI_VIDEO_V1.md)
- 유료 SaaS·호스팅·유료 MCP/스킬 가입과 결제는 사람 몫. 에이전트는 무료·로컬 도구만 붙인다(가입·결제·카드 입력 금지).

## 2. 비밀·토큰·개인정보 — 이 저장소는 공개(public)다

- API 키, GAS `/exec` 주소, 토큰은 브라우저 `localStorage` 또는 Apps Script 스크립트 속성에만 둔다. **코드·시드·문서·커밋·PR·이슈에 쓰지 않는다.**
- 시드 JSON·문서·PR 본문에 실명, 전화번호, 영수증 이미지 URL, 계정 캡처, 고객(보험) 이야기를 넣지 않는다. 팩트 슬롯은 `[ ]` 로 비워 둔다.
- `.env`·`config.local.js`·`*.local.json`·`.agents/product-marketing.md` 는 `.gitignore` 대상 — 커밋하지 않는다.
- 렌더링은 `textContent` 전용(`innerHTML` 금지), CSP meta 유지, 토큰 입력은 마스킹.
- 토큰 유출이 의심되면 운영 패널의 **토큰 회전** 1회(이전 토큰 즉시 무효). → `CLAUDE.md` §4 · `AGENTS.md` 4·5번

## 3. 외부 계정 로그인·게시 금지

- 계정 비밀번호·쿠키·2FA 코드는 앱도 서버도 저장하지 않는다(서버가 `ERR_SENSITIVE_FIELD` 로 거부). 캡차·2FA·로그인 만료는 `NEEDS_HUMAN` 으로 격리해 사람이 처리한다.
- **에이전트는 외부 서비스 계정(스레드·인스타·네이버 블로그 등)에 직접 로그인하지 않는다.** 로그인이 필요한 일은 사람이 직접 하고, 에이전트는 초안·문구·명령까지다.
- 브라우저 세션·쿠키를 쓰는 자동화(Flow 조작, SNS 게시·댓글 자동화, 로그인된 Chrome 제어)를 붙이지 않는다.
- **발행은 절대 자동으로 누르지 않는다.** → `CLAUDE.md` §4·§9 · [`FREE_AI_VIDEO_V1.md`](FREE_AI_VIDEO_V1.md) §8

## 4. ffmpeg-skill 버전 핀 — 3.14.1 고정, 지금 업그레이드 금지

- `tools/video/install_video_skills.sh` 는 `FFMPEG_SKILL_VERSION="3.14.1"` · `REMOTION_SKILLS_COMMIT="6f55706"` 로 **버전을 고정**한다. 같은 것을 다시 내려받게 하려는 핀이다.
- **왜 올리면 안 되나(2026-12-31 실측)**: `kajisho5/ffmpeg-skill` v5.6.6(2026-12-30)은 Python `scripts/` 계층이 없고 `probe` 가 `src/probe.rs` 로 바뀌었다. `hub-agent` 의 `notebook-agent/lib/render.js` 는 `scripts/probe.py`·`fit.py`·`color.py`·`cut.py`·`check.py`·`audio.py`·`loudness.py`·`look.py` 를 직접 부르고, `notebook-agent/render-smoke.js` 는 `scripts/fit.py` 존재를 확인한다. 스크립트만 올리면 **노트북 렌더가 통째로 실패**하고 `_contract.py doctor` 스모크도 없다.
- **업그레이드는 `hub-agent` 의 `render.js`·`render-smoke.js` 를 함께 고치는 PR 로만.** 이 저장소의 핀 값만 바꾸지 않는다.
- 스킬 설치는 `~/.claude/skills/` (저장소 밖)에 하는 사람 실행 작업이다. → `tools/video/install_video_skills.sh` 주석 · [`CREATE_STUDIO_v1.md`](CREATE_STUDIO_v1.md)

## 5. 완료 전 verify — 결과 없이 "됐다"고 말하지 않는다

보고 전에 `CLAUDE.md` §8 의 한 줄 verify 명령을 돌려 종료 코드 0을 확인한다. 보고에는 돌린 명령과 결과를 첨부하고, 못 돌린 것은 **못 돌렸다고** 적는다(실패 로그는 원문 그대로).

```
node test/run.js && node gas/test/run.js && node tools/analytics/test/run.js && python3 tools/render_series_pack.py --out /tmp/check.md && python3 -m json.tool seeds/series_pack_2026w47.json >/dev/null
```

- PowerShell 5.1 은 `&&` 가 없으니 명령을 하나씩 돌린다. 화면을 바꿨으면 폰(360·390px)·PC(1400px) 직접 확인까지 더한다(`AGENTS.md` 7번).
- 상세: [`rules/verify.md`](rules/verify.md)

## 6. 원문 링크

| 주제 | 원문 |
|---|---|
| 보안·발행 순서·검증 | `CLAUDE.md` §4·§7·§8·§9, `docs/rules/verify.md` |
| 에이전트 공통 규칙 | `AGENTS.md` "이어받기 규칙"·"지켜야 하는 것" |
| 무료 티어·결제 경계 | [`GEMINI_FREE_TIER_v1.md`](GEMINI_FREE_TIER_v1.md), [`AI_PRO_MODELS_v1.md`](AI_PRO_MODELS_v1.md) |
| 영상 도구·ffmpeg-skill | [`CREATE_STUDIO_v1.md`](CREATE_STUDIO_v1.md), [`FREE_AI_VIDEO_V1.md`](FREE_AI_VIDEO_V1.md), `tools/video/install_video_skills.sh` |
