# content-hub — 클로드 코드·aside 작업 안내

> 1인 크리에이터(성래 님)가 성격이 다른 **두 브랜드 트랙**을 한 화면에서 기획·검수·발행·성과까지 처리하는
> 서버리스 웹앱입니다. 프론트는 이 저장소(GitHub Pages), 데이터는 Google Sheets + Apps Script.
> 이 파일은 `git pull` 하는 순간 클로드 코드가 자동으로 읽습니다. 프론트를 고치기 전에 §2(2트랙)를 먼저 읽으세요.

사용자는 **성래 님**입니다. 개발자가 아니고, 폰에서 화면을 확인합니다. 한국어로, 전문용어는 풀어서 말합니다.
확인하지 않은 것은 "확인하지 못했다"고 밝히고, 화면을 바꿨으면 **폰 폭(360·390px)과 PC 폭(1400px)에서 직접 확인한 뒤에** "됐다"고 말합니다.

---

## 1. 이 저장소는

| 항목 | 값 |
|---|---|
| 라이브 | <https://s2ongrae.github.io/content-hub/> (GitHub Pages, PR 을 `main` 에 병합 → 30~60초 뒤 배포) |
| 저장소 | **공개(public)** — 비밀·개인정보를 절대 넣지 않는다 |
| 백엔드 | Google Sheets + Apps Script(`gas/`). 배포 주소(`/exec`)와 API 토큰은 **각 기기 브라우저 `localStorage`에만** 있고 요청 본문으로만 전송 |
| 상태 | M1(프론트 6화면 + GAS 25액션 — 영상 올리기 4개 포함, 코드는 올라갔고 GAS 새 버전 배포는 사용자가 해야 켜짐) 배포됨. `#/series`는 M2 시리즈·키워드팩·훅 A/B (시드 JSON 기반, 서버 불필요) |

### 고치기 전에 읽을 문서

아래를 고치기 전에 해당 문서를 **먼저 읽는다**. 절 번호 §2·§3·§4 는 스킬과 코드 주석이 가리키므로 바꾸지 않는다.

| 고칠 것 | 문서 |
|---|---|
| 어느 파일이 무엇을 하는지, GAS 액션·드라이브 폴더 | `docs/rules/structure.md` |
| `#/series`, `seeds/series_pack_2026w47.json`, 렌더러 | `docs/rules/series.md` |
| 콘텐츠 기획·훅·대본 판단, 네이버 클립 챌린지 | `docs/rules/content.md` |
| 블로그 초안·린트·카드 반영 | `docs/rules/blog-card.md` |
| 시험·화면 확인 방법 | `docs/rules/verify.md` |
| 화면 문구·탭 이름 | `docs/UI_TERMS_v1.md` |
| AI 도구·무료 한도 | `docs/AI_PRO_MODELS_v1.md`, `docs/GEMINI_FREE_TIER_v1.md` |
| GAS 처음 배포 | `DEPLOY_GUIDE.md` |

기능별 기획서는 `docs/<기능>_v1.md` 에 있다. 새 규칙·결정은 해당 문서에 날짜와 이유를 붙여 적고, 이 파일에는 모든 작업에 필요한 것만 둔다.

## 2. 2트랙 분리 원칙 (가장 중요)

| 트랙 | 채널 | 발행 규칙 |
|---|---|---|
| `daejeon_youth` 🍺 대전 청년 | 네이버 블로그(`youth-daejeon`) · 유튜브 쇼츠(`@daejeon_daily`) · 인스타 릴스(`@daejeon_daily`) · 네이버 클립 | **2단계 순환**: 숏폼 3종 업로드 → 블로그 발행(숏폼 임베드) → 숏폼 고정댓글에 블로그 URL 역삽입 → `LINKED` |
| `ppiyak_kimmary` 🐱 삐약 김메리 | 유튜브 쇼츠(`@m2owmari`) · 인스타 릴스(`@m2ow.mari`) · 네이버 클립 | **1단계 완결**: 쇼츠·릴스·클립 3개가 올라가면 즉시 `LINKED`. 블로그·인스타 피드 사진·당근은 운영하지 않는다(2026-11-16 확정, 2026-11-19 피드까지 제외) |

- **두 트랙의 콘텐츠·계정·해시태그·톤을 섞지 않는다.** 메리 소재는 메리 트랙에만, 대전 맛집·일상은 대전 청년 트랙에만.
- 인스타는 대전 청년 계정의 **맛집 전용** 규칙을 지킨다(개인 일상은 별도).
- **인스타는 표면이 둘이다** — 릴스(`reels_*`, 비팔로워 추천·완주·공유)와 피드 카드뉴스(`ig_feed_*`, 팔로워 관계·저장·슬라이드). 한 칸으로 합치지 않는다.
  트랙 A 피드는 블로그 핵심 요약 5~8장 캐러셀로 **블로그 발행 뒤 D+1~D+2 시차** 발행(동시 게시는 초기 노출을 나눠 먹는다). 트랙 B 는 피드 사진을 운영하지 않는다(릴스만) — `seeds/track_channels.json`.
  컬럼: `ig_feed_status` · `ig_feed_url` · `ig_carousel_count` (2026-11-16 시트에 추가, GAS 재배포 전까지는 **읽기·표시 전용**).

- 코드에서 트랙 분기는 `brand`(`daejeon_youth` / `ppiyak_kimmary`) 하나로만 한다. 새 화면을 만들 때도 `BRANDS` 정의를 쓰고 문자열을 흩뿌리지 않는다.
- 상태값: `DRAFT · GENERATING → REVIEW → READY → PUBLISHING/PUBLISHED → LINKED`, 격리 열 `NEEDS_HUMAN`·`PARTIAL_FAIL`.

## 3. READY 승격 게이트 (서버가 재검증)

- **80점 이상 + 사람 검수(`human_reviewed=true`)** 여야 `READY`. 아니면 서버가 `ERR_TOS_REVIEW_REQUIRED`로 거부한다(`gas/Code.gs` `handleUpdateContent_`·`handleRecordChecklist_`).
- M2에서 추가할 판정(전부 코드로 판정 가능, `docs/M2_ROADMAP.md` §2-3): 첫 2초 자막 12자 이내(WARN) · 커버 문구와 첫 2초 자막의 **숫자 집합 일치**(다르면 FAIL) · `series_id`가 있으면 `episode_no`/`total` 필수 · **팩트 슬롯 잔존 시 `READY` 차단**.
- **지금 구현된 게이트**: `record_checklist`가 100점 만점 채점을 해 `total_score >= 80`과 `human_reviewed`를 함께 보고, `update_content`가 `READY` 승격 때 서버에서 다시 확인한다(아니면 `ERR_TOS_REVIEW_REQUIRED`).
- **M2에서 추가할 채점·필수 항목**(`downloads/콘텐츠허브_PRDv2_부록A_참고영상반영.md` §6): B1~B6(30점) + S1~S8(70점). **S1(커버·훅 일치)·S3(인트로 0초)·S4(밀도)는 필수** — 90점이어도 S3가 실패면 승격 불가. 서버에 넣기 전까지는 체크리스트 문구로만 존재한다.
- 게이트를 "일단 통과시키는" 우회(강제 `READY`, 검수 생략 플래그)를 만들지 않는다. 필요하면 사용자에게 이유를 설명하고 확인받는다.

## 4. 보안 — 이 저장소는 공개다

- **비밀 없음**: GAS `/exec` URL·API 토큰은 브라우저 `localStorage`에만. 코드·시드·문서·커밋에 넣지 않는다. `.env`·`config.local.js`·`*.local.json`은 `.gitignore` 대상.
- **개인정보 금지**: 시드 JSON과 문서에 고객·계정 실명, 전화번호, 영수증 이미지 URL, 계정 캡처를 넣지 않는다. 팩트 슬롯은 `[ ]`로 비워 둔다.
- **렌더링은 `textContent` 전용**(`innerHTML` 금지). CSP meta 유지. 토큰 입력은 마스킹.
- 계정 비밀번호·쿠키·2FA 코드는 앱도 서버도 저장하지 않는다(서버가 `ERR_SENSITIVE_FIELD`로 거부). 캡차·2FA·로그인 만료는 `NEEDS_HUMAN`으로 격리해 사람이 처리.
- 토큰 유출 의심 시 운영 패널의 **토큰 회전** 1회(이전 토큰 즉시 무효).
- 광고·협찬 표기와 AI 활용 표시는 끄지 않는다(네이버 클립 챌린지 정산 조건).
- 흩어진 금지선 한 장 요약: [`docs/GUARDRAILS_v1.md`](docs/GUARDRAILS_v1.md) (0원·유료 API 차단 · 비밀 금지 · 외부 계정 로그인 금지 · ffmpeg-skill 3.14.1 핀).

## 5. 시리즈·시드 (상세 `docs/rules/series.md`)

- 원본은 시드 JSON 하나. **JSON → `tools/render_series_pack.py`** 순서로만 고치고, 생성된 문서는 직접 고치지 않는다.
- 팩트 슬롯 `[ ]` 가 남은 편은 `READY` 로 올리지 않는다. 확인하지 않은 가격·시각·수치를 만들지 않는다.

## 7. 고치고 배포하는 순서

1. 프론트(`index.html`·`css/`·`js/`) 수정 → **`index.html`의 `js/app.js?v=`(날짜+글자)와 `#build-label`을 한 단계 올린다**(캐시 때문에 안 올리면 옛 화면이 보인다). 모듈끼리 부르는 `?v=` 는 같은 모듈이면 **어디서나 같은 값**이어야 한다(다르면 브라우저가 두 벌로 읽는다 — `test/run.js [31]` 이 확인).
2. 작업 브랜치에 푸시 → 드래프트 PR → 시험 통과 → `gh pr ready` → **사용자가 정하면 병합** → Pages가 30~60초 뒤 배포. `main` 에 직접 푸시하지 않는다(순서는 `AGENTS.md` "이어받기 규칙"). **Pages 캐시는 최대 10분** — 바로 안 바뀌면 기다리거나 강제 새로고침(`Ctrl+Shift+R`).
3. `gas/`를 고쳤으면 Apps Script 편집기에 다시 붙여넣고 **배포 → 배포 관리 → 편집 → 새 버전**(URL 유지). 붙여넣기만 하고 새 버전을 안 올리면 반영되지 않는다.
4. 화면을 바꿨으면 **폰(360·390px)과 PC(1400px) 캡처를 직접 확인**한다. PC 화면은 꼭 필요할 때만 바꾼다.
5. 사용자에게는 "무엇이 바뀌었고 / 무엇을 확인했고 / 무엇은 확인 못 했는지"를 짧게 알린다.

## 8. 검증 (상세 `docs/rules/verify.md`)

- 푸시 전에 `node test/run.js` · `node gas/test/run.js` · `node tools/analytics/test/run.js` 세 개가 전부 통과해야 한다(CI 와 같음).
- **한 줄 verify(2026-12-31)** — 저장소 루트에서 이 한 줄을 돌려 종료 코드 0을 확인한다:
  ```
  node test/run.js && node gas/test/run.js && node tools/analytics/test/run.js && python3 tools/render_series_pack.py --out /tmp/check.md && python3 -m json.tool seeds/series_pack_2026w47.json >/dev/null
  ```
  보고에는 돌린 명령과 결과를 첨부하고, 못 돌린 것은 못 돌렸다고 적는다. PowerShell 5.1 은 `&&` 가 없으니 명령을 하나씩 돌린다.
- 확인하지 못한 것은 보고에 그대로 적는다.

## 9. 코드를 고칠 때 자주 나는 사고

- `innerHTML`로 되돌리기 금지(CSP·XSS). 태그가 필요하면 `createElement`.
- 시드 JSON을 화면에서 수정하는 코드 금지(읽기 전용). 저장이 필요하면 GAS 액션을 만든다.
- `api.js`의 재시도 규칙(429/5xx만 3회)을 넓히지 않는다 — 중복 생성 사고가 난다. 쓰기는 `idempotency_key`를 유지.
- `#/series` fetch 경로는 상대경로 `seeds/…`다. 하위 경로 배포를 가정해 `/seeds/…` 같은 절대경로로 바꾸지 않는다.
- 라우터에 화면을 추가하면 `index.html`의 탭(`data-route`)과 `js/app.js`의 렌더 맵 두 곳을 같이 고친다.
- 톤: 사용자는 "짜치다"(유행·감성 부족)에 민감하다. 카드·뱃지·이모지를 더 얹기보다 여백·정렬·색을 다듬는다.
- 오더 payload 새 칸: 허브 GAS(`Orders.gs hubRenderPayload_`)에 칸을 더하면 **포털 큐 GAS(`s2ongrae.github.io/apps-script/Code.gs qqRenderPayloadOf_`)에도 같이 더하고 재배포**해야 한다. 큐가 payload 를 고정 키로 다시 만들어서, 빠진 칸은 오류 없이 조용히 사라진다(2026-11-20 컷·stage 가 그랬다)
- 초안을 만들었으면 같은 작업에서 `docs/rules/blog-card.md` 대로 카드·린트까지 남긴다. **발행은 절대 자동으로 누르지 않는다.**

## 어느 PC에서 열어도 (2026-11-19)

- **시작 전에 `git pull --ff-only` 한 번.** 회사 PC와 집 노트북이 같은 `main` 을 쓴다. force·merge 로 밀지 말고, 갈라지면 멈추고 알린다.
- **구글 드라이브·OneDrive 폴더 안의 `.git` 은 만지지 않는다.** 회사 PC 코드는 `C:\dev`, 집 노트북은 기존 로컬 폴더. 드라이브는 문서·산출물 보관 전용이고 `.env`·키 파일은 드라이브 밖(`%USERPROFILE%\.freellmapi.key`)에 둔다.
- 두 기기가 같은 파일을 동시에 고치지 않는다: 코드 작업은 한 곳(집 노트북 워커 또는 회사 PC)에서만 돌리고, 커밋하면 `pcbeat hook` 이 포털 관제에 알린다.
- 게이트: 워커는 드래프트 PR 을 올리기 전에 시험·문법과 **최근 30분 원격 터치**를 확인한다(겹치거나 시험을 못 돌렸으면 `auto-review/<order_id>` 로 보류).
- 위 게이트를 통과한 워커의 자동 편집은 `hub-agent` 코드가 아직 `main` 에 바로 올린다. 이 예외는 그 워커에만 해당하고, 사람이나 다른 AI 는 PR 로만 올린다.

## 에이전트 동시 작업 규칙 (피클·집 노트북·회사 PC 공통, 2026-11-19)

- **먼저 `AGENTS.md` 의 "이어받기 규칙"을 읽고 지킨다**(드래프트 PR 로 진행 상황을 남긴다). 세션 시작·종료 훅은 `.claude/settings.json`, 상태 확인은 `node tools/ai-status.js`.
- **시작**: `git pull --ff-only` → 같은 기기에서 `agent-lock lock <레포> "작업명"` → `pcbeat start "작업명" <프로젝트>`. ff 불가·잠금 충돌이면 **멈추고 보고**한다(임의 merge·force 금지).
- **같은 레포를 병렬로** 해야 하면 `agent-lock wt <레포> <작업이름>`(로컬 워크트리·브랜치 `agent/<기기>/<작업>`), 끝나면 테스트 후 PR 로 올린다(`agent-lock wtdone` 은 main 에 바로 합치므로 쓰지 않는다).
- **끝**: 테스트 → 한 가지씩 커밋 → 즉시 작업 브랜치를 `git push` 하고 PR 갱신 → `agent-lock unlock <레포>` → `pcbeat done`.
- **금지**: `main` 직접 푸시·`push --force`·`reset --hard`·충돌 파일 통째 덮어쓰기·남의 `agent/…`·`auto/…` 브랜치 수정·`status/agent.json` 직접 수정(피클 전용). 키·주소·고객 정보는 어디에도 넣지 않는다.
- 전체 규칙·한계·설치: `s2ongrae.github.io` 의 `docs/AGENT_COORDINATION.md`, 도구 `tools/agent-lock.ps1`.

## 가져온 스킬

- `ecc-*` 는 `.claude/skills/ECC.md`, `mkt-*` 는 `.claude/skills/MKT.md` 에 고른 이유와 갱신법이 있다. **부딪히면 이 CLAUDE.md §2·§3이 우선한다.**
- `product-marketing`이 쓰는 `.agents/product-marketing.md`는 **공개 저장소에 커밋하지 않는다**(gitignore). 트랙별로 따로 만들고, 미공개 포지셔닝·가격·고객 언어는 로컬이나 비공개 저장소에 둔다.
