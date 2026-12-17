# AGENTS.md — content-hub (aside · 코드 에이전트 공용)

이 저장소를 만지는 모든 코딩 에이전트(클로드 코드, aside, 기타)가 **먼저 읽는** 파일입니다.
전체 내용은 [`CLAUDE.md`](CLAUDE.md)에 있고, 여기에는 **어겨서는 안 되는 것만** 다시 적었습니다.
두 문서가 어긋나면 `CLAUDE.md`와 실제 코드를 기준으로 판단하고, 차이를 사용자에게 알립니다.

## 이 저장소는

대전 청년(🍺)과 삐약 김메리(🐱) **두 브랜드의 콘텐츠를 한 화면에서 기획·검수·발행**하는 서버리스 웹앱입니다.
프론트 = GitHub Pages(`main` 푸시 → 30~60초 배포), 백엔드 = Google Sheets + Apps Script(`gas/`).
라이브: <https://s2ongrae.github.io/content-hub/> · **저장소는 공개(public)**.

## 지켜야 하는 것 (요약)

1. **2트랙을 섞지 않는다** — 대전 청년(블로그·쇼츠·릴스·클립, 숏폼→블로그→역삽입 2단계) /
   김메리(쇼츠·릴스·클립, 업로드 즉시 `LINKED`, 블로그만 `SKIPPED` — 2026-11-16 사용자 확정). 분기는 `brand` 하나로만.
2. **`READY` 승격 게이트를 우회하지 않는다** — 80점 이상 + 사람 검수, 서버가 `ERR_TOS_REVIEW_REQUIRED`로 재검증.
   M2부터 **팩트 슬롯 `[ ]`가 남아 있으면 `READY` 금지**, S1(커버·훅 일치)·S3(인트로 0초)·S4(밀도) 필수.
3. **시리즈는 JSON → 렌더러 순서만** — 원본 `seeds/series_pack_2026w47.json`, 문서는
   `python3 tools/render_series_pack.py`가 생성. 생성 문서를 직접 고치지 않는다.
4. **비밀·개인정보 금지(공개 저장소)** — GAS `/exec` URL·토큰은 `localStorage`에만, 시드·문서에 실명·전화번호·영수증 URL 금지.
5. **렌더링은 `textContent` 전용** — `innerHTML` 금지, CSP 유지, 토큰 마스킹.
6. **배포 절차** — 프론트를 고치면 `index.html`의 `js/app.js?v=`(날짜+글자)와 `#build-label`을 올리고 푸시(Pages 캐시 최대 10분). 같은 모듈을 부르는 `?v=` 는 어디서나 같은 값(`test/run.js [31]`).
   `gas/`는 붙여넣기 후 **새 버전 배포**까지 해야 반영.
7. **화면을 바꿨으면 폰(360·390px)·PC(1400px)에서 직접 확인**한 뒤 "됐다"고 말한다.
8. **폰에서 가로 스크롤을 만들지 않는다** — 보드는 ≤699px에서 상태별 세로 스택, 시리즈 제목은 여러 줄 허용. 표는 좁은 화면에서 글자를 줄이거나 줄바꿈한다.
9. **화면 문구는 쉬운 한국어** — 내부 코드값(DRAFT·REVIEW·READY·PUBLISHED·LINKED·NEEDS_HUMAN)은 시트·GAS에 그대로 두고,
   화면에는 `STATUS_LABEL`(app.js)로 옮긴 말만 보여 준다. '역삽입·payload·훅·콜드스타트·무결성·쿼터·인제스트·린터·메타' 같은 말은 화면에 남기지 않는다
   (`취재→새 콘텐츠·초안`, `역삽입→블로그 주소 달기`, `무결성 점검→시트·파일 점검`, `콜드스타트→초기 세팅`, `린터→글 점검`, `메타→정보`).
   **탭 이름·상태·행동 버튼은 [`docs/UI_TERMS_v1.md`](docs/UI_TERMS_v1.md) 표가 기준**이고, `test/run.js [12]`가 옛 용어가 돌아오면 실패한다.
10. **PWA는 manifest + 192/512 아이콘까지.** `tools/make_icons.py`로 아이콘을 다시 만들고, **Service Worker는 넣지 않는다**(캐시 꼬임).
11. **블로그 초안은 카드·린트까지 한 번에 (2026-11-24)** — 초안을 만들었으면 `tools/blog_card_cli.py --apply`로
   본문·`blog.lint`·`quality_score`를 카드에 남긴다. CLI 판정은 웹 `#/lint`와 같아야 하고 `test/run.js [14]`가 확인한다
   ([`docs/BLOG_CARD_AUTOMATION_v1.md`](docs/BLOG_CARD_AUTOMATION_v1.md)). 발행은 자동으로 누르지 않는다.
12. **AI 도구는 Google AI Pro 세 가지로 고정 (2026-12-14)** — 구독 혜택은 **웹앱(Gemini 앱·Flow·Flow Music)에서만** 붙고
   **API 키 한도는 그대로**다(`docs/GEMINI_FREE_TIER_v1.md`).
   - **B롤 컷 = Flow** — 구독 몫 월 1,000크레딧 + 하루 50(720p 3cr/초). 1~2.5초 무자막 컷만, 720p 를 기본으로.
   - **BGM = Lyria 3.5** — 인스트루멘탈 30~60초. 무료 BGM 보관함(CC0)으로 톤이 안 맞을 때만 쓰고,
     쓴 편은 설명란에 `BGM: Lyria 3.5 (AI 생성)` 한 줄을 넣는다. 가사 있는 곡은 쓰지 않는다.
   - **이미지·스타일 고정 = Nano Banana 3** — 참조 이미지로 커스텀 스타일 `@daejeon`·`@mary`·`@card` 를 만들어 두고 태그로 부른다.
     글자는 굽지 않고(자막은 렌더가 굽는다), 실존 인물 얼굴·확인 안 된 상품 사진은 만들지 않는다.
   - **결제 연결 금지** — AI Pro 의 월 $10 Gemini API 크레딧은 Cloud Billing + $5 선불이 필요하다.
     사람이 결정하기 전에는 붙이지 않는다(에이전트가 결제를 켜지 않는다).
   세부 프롬프트·음량·확인 날짜: [`docs/AI_PRO_MODELS_v1.md`](docs/AI_PRO_MODELS_v1.md).

## 판단 기준 (콘텐츠)

- 유튜브랜딩 4원칙: 타겟 1명 / 썸네일=간판·첫 2초=문턱 / 끝이 보이는 5편 / 통제 가능한 숫자 3개(24h·72h·7d).
  롱폼 10분 원칙은 채택하지 않았다(`rejected_from_source`).
- 증거형 훅(`PROOF_FIRST`)은 **실측 수치가 있을 때만**. 숫자를 만들지 않는다.
- 네이버 클립 챌린지: 정보태그 + `#오늘클립챌린지` + 전체공개. AI 전체 생성 클립은 정산 제외(`ai_generated_ratio ≥ 0.5` 경고),
  동일 내용 재업로드 제외. 보상·조건은 월별로 바뀌므로 기준일을 함께 적는다.

## 문서

`README.md`(기능·구조) · `DEPLOY_GUIDE.md`(시트+GAS 3분 배포) · `docs/M2_ROADMAP.md`(서버가 받아야 할 것) ·
`docs/AI_PRO_MODELS_v1.md`(Google AI Pro — Flow·Lyria 3.5·Nano Banana 3 과 결제 경계) ·
`seeds/series_pack_2026w47.json`(시리즈10편·키워드팩·훅A/B) · `tools/render_series_pack.py`(문서 렌더러)

## 공통 에이전트 규칙 및 스킬 참고 (Antigravity)

- **시작·종료**: 작업 전 `git pull --ff-only`, `CLAUDE.md`·`AGENTS.md` 먼저 읽기 → 완료 후 테스트(`node test/run.js` 등) 통과 확인 뒤 `git push`까지 진행한다. 회사 PC와 집 노트북 둘 다 개발·push하며 충돌 시 임의로 덮지 않고 보고한다.
- **보안**: API 키, 토큰, 비밀번호, 개인정보(고객/보험 데이터)는 코드나 커밋에 절대 넣지 않는다.
- **보고**: 한국어 반말/구어체, 간결하게 결과 중심으로 보고한다.
- **스킬 참고 문서**: 프로젝트 스킬은 `.agents/skills/`에 있으며, 스킬 안내 문서는 `.claude/skills/ECC.md`, `.claude/skills/MKT.md`, `.claude/skills/README.md`, `.claude/skills/yt-cheatsheet.md`를 참조한다.
