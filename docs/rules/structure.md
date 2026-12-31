# 파일·GAS 액션 상세 규칙

> 2026-12-22 `CLAUDE.md` 에서 옮겼다(절 번호는 그때 것). 새 규칙과 결정(날짜·이유)은 여기에 적는다.

## 파일별 역할

| 경로 | 무엇 |
|---|---|
| `index.html` | 앱 셸(CSP meta, 토큰 마스킹, 하단 탭 `data-route`). 스크립트는 `js/app.js?v=` 뒤에 날짜+글자, 빌드 표시는 `#build-label` |
| `js/app.js` | 해시 라우터 · 브랜드 스위처 · 화면 5종(보드·승인·검수·취재·운영). 렌더링은 `textContent`/`createElement` 전용 |
| `js/api.js` | GAS 호출(30s AbortController, 429/5xx만 3회 재시도, 멱등키, 미설정 시 `ERR_NO_CONFIG`) |
| `js/quickApprove.js` | 폰 10초 승인 카드 스택. **인스타 카드뉴스 초안(2026-11-26)** — `ig_feed_status='draft_ready'` 카드는 `🖼️ 인스타 카드뉴스 N장`으로 뜨고, 4:5/3:4 미리보기·드라이브 링크와 함께 [카드뉴스 승인](human_approved)/[다시 쓰기](queued)를 `ig_card_review`로 보낸다. **2026-11-27** 미리보기 아래 [전체 저장]이 5~8장을 간격을 두고 순서대로 PNG 로 받고, 카드마다 [저장]을 남긴다 |
| `js/cardPhotos.js` | 카드에 올려 둔 사진을 이 브라우저로 읽어 온다(`upload_video_fetch` → `blob:`). 승인 화면과 제작 화면이 같이 쓴다(2026-12-29) |
| `js/cardExport.js` | **카드뉴스 PNG 일괄 저장(2026-11-27, 2단계)** — `saveCardsInOrder` 가 장 사이 간격(기본 900ms)을 두고 저장하고, 한 장이 막혀도 나머지를 계속한다. 아이폰·사파리 안내 문구·폴백은 화면이 맡고, 이 파일은 DOM 을 모른다(노드 시험). 새 라이브러리 없음 |
| `gas/AiReview.gs` | **원고 AI 의견(2026-12-29)** `ai_review_run` — 승인·검수 화면에서 사람이 [AI 의견 받기]를 누를 때만 부른다. 화면에 보이는 글을 받아 좋은 점·약한 점·확인할 사실만 돌려주고, 글·점수·시트는 건드리지 않는다. 무료 키 가드와 하루 80콜 상한은 `AiBrief.gs` 와 같이 쓴다. **새 파일이라 Apps Script 에 파일 추가 후 새 버전 배포** |
| `js/knowhow.js` · `js/knowhowView.js` · `gas/Knowhow.gs` | **노하우(2026-12-29)** — `#/knowhow` 에 적은 비결 한 줄을 서버(`list_knowhow`·`save_knowhow`, `Benchmarks` 시트)에 맞추고 블로그·영상·카드뉴스 AI 초안에 같이 보낸다. **새 파일이라 Apps Script 에 추가하고 새 버전을 배포해야 켜진다.** `docs/KNOWHOW_v1.md` |
| `js/reviewCheck.js` | **승인·검수 공통 원고 판정(2026-12-29)** — 블로그는 글 점검(`blogLint.js`) 실제 점수, 영상은 사람이 누르는 확인 칸 점수. 본문이 비었거나 빈칸 `[ ]` 이 남으면 막는다. 승인 기준을 바꿀 때는 여기 한 곳만 고친다 |
| `js/todayPanel.js` | 현황 맨 위 "오늘 할 일" 계산(2026-12-29) |
| `js/aiStatus.js` | 무료 AI 가 답을 못 준 이유(`status`·`code`)를 화면 말로 바꾸는 표(2026-12-29). AI 를 부르는 화면은 모두 이 표를 쓴다 |
| `gas/GeminiGuard.gs` | **무료 티어 Gemini 공통 가드(2026-11-29)** — 무료 키로 부르는 곳(`AiBrief.gs`·`IgCardDraft.gs`)이 같이 쓰는 모델 허용목록·429 구분·호출 간격. 유료 전용 모델은 호출 전에 막고, 429 는 `quotaId` 로 `DAILY`(그날 다 씀)와 `RATE`(잠깐 몰림)를 갈라 **`DAILY` 일 때만** 당일 잠금을 세운다. 두 호출 사이 최소 6초(`GEMINI_MIN_GAP_MS` 로 조절). **새 파일이라 Apps Script 에 파일 추가 후 새 버전 배포** · `docs/GEMINI_FREE_TIER_v1.md` |
| `gas/IgCardDraft.gs` | **인스타 피드 카드뉴스 초안(2026-11-26, 1차 MVP)** — 카드 상세 → 작성본 → 피드의 [AI로 카드 만들기](2026-12-29) 또는 밤 02:30 실행이 `ig_feed_status='queued'` 카드를 `drafting`으로 선점하고 무료 Gemini로 슬라이드·캡션·해시태그 초안 JSON을 만들어 드라이브(`payload.ig_feed` + `ContentHubOS_Uploads/<content_id>/ig_card_draft.json`)에 저장한 뒤 `draft_ready`·`REVIEW`. 실패하면 `queued` 복구·`Channel_Logs`. **새 파일이라 Apps Script 에 파일 추가 후 새 버전 배포** · `docs/IG_CARD_NEWS_v1.md` |
| `js/trackChannels.js` · `js/channelView.js` · `js/postView.js` | 채널 드릴다운 — 트랙별 운영 채널 상수(`seeds/track_channels.json` 사본, 시험이 3곳 대조) · `#/perf` 유튜브·인스타 서브탭 · `#/post` 상세. `docs/CHANNEL_DRILLDOWN_v1.md` |
| `js/igAudit.js` · `seeds/ig_audit_rules.json` | **인스타 계정 100점 진단(2026-11-23)** — `#/perf` 인스타 탭 맨 아래 카드. 프로필을 긁지 않고 사람이 넣은 값만 채점하고, 게시일(`published_at`)이 있으면 최근 게시일·30일 편수를 미리 채운다. 값은 브라우저 `localStorage`에만. `docs/IG_AUDIT_v1.md` |
| `js/shoppingPost.js` | **쇼핑커넥트 블로그 글 틀(2026-12-23)** — `#/create/product` 에서 올릴 곳이 블로그일 때 글 틀·제목 후보·AI 지시문·발행 전 확인. `docs/SHOPPING_POST_v1.md` |
| `gas/PostDetail.gs` | `get_post_detail` · `upsert_media_meta` · `list_media_meta` + `Media_Meta` 시트(첫 올리기 때 자동 생성). 배포는 새 파일 추가 후 새 버전 |
| `js/seriesView.js` | `#/series` — 시리즈(대본 복사·보드에 DRAFT 생성)·키워드팩·훅 A/B 체크리스트(편별 `localStorage`) |
| `js/seriesLedger.js` | 발행 대장 계산 — `seeds/series_ledger_kkultem.json` 원본 + 이 기기 `localStorage` 덮어쓰기. 번호 계산·병합·다음 편 번호 (`docs/SERIES_LEDGER_v1.md`) |
| `js/publishMeta.js` | 유튜브 업로드 메타·AI 라벨 상태·`publishChecklist()`(올릴 때 점검 5항목)·`uploadCopyText()`. 문구 단일 출처(⑦ 사람 확인·연재 첫 문장 탭) |
| `manifest.webmanifest` · `icons/` | 홈 화면 앱(PWA). Service Worker 없음 |
| `tools/make_icons.py` | 아이콘 생성기(192/512). 디자인을 바꾸면 이 스크립트로 다시 만든다 |
| `css/style.css` | 브랜드 테마(네이비·오렌지 / 코랄·크림)·상태 배지·폰/PC 레이아웃 |
| `gas/Setup.gs` | 23시트·Drive 폴더·토큰(비노출)·시딩·트리거 |
| `gas/Auth.gs` | 상수시간 토큰·화이트리스트·`tryLock(1800)`·멱등·민감필드 차단(`ERR_SENSITIVE_FIELD`)·쿼터 서킷 |
| `gas/Code.gs` | `doGet`(liveness만) / `doPost` 라우터 + M1 핸들러 21종(`list_contents`·`create_content`·`update_content`·`record_checklist`·`backup_now`·`restore_from_snapshot`·`rotate_token`·`run_coldstart_onboarding` 등) |
| `gas/Backup.gs` | 일/주/월 스냅샷·80개 배치·manifest·보존·복구·무결성 6종 |
| `gas/Notify.gs` | 헬스 경보(슬랙/메일, 4시간 쿨다운) |
| `gas/Onboarding.gs` | 콜드스타트 위저드(훅·포맷·플레이스·키워드 + 2주 캘린더 10건) |
| `gas/Blog.gs` · `js/blogView.js` | `#/blog` 내 블로그 — 네이버 공개 데이터(글·댓글·공감·방문자) 수집·본문 린터·검색 순위(오픈API 키는 스크립트 속성에만). 쿠키·로그인 금지. 로그인 통계(조회수·검색어·독자)는 피클이 `blog_stats_ingest`로 보냄 → `docs/BLOG_STATS_INGEST.md` |
| `js/produceView.js` · `js/produceLogic.js` · `js/uploadVideo.js` | 카드 상세 '제작' 탭(스텝퍼). ① 영상을 구글 드라이브에 올리기(2MB 조각) · ③ 컷 목록(`js/yt/edl.js` 계산, 켜고 끄기) · ④ 노트북 렌더 오더(`cuts` 포함). 올리기·컷 계산은 `produceLogic.js`(순수 계산, 시험됨) |
| `gas/Upload.gs` | **글꼴 보관함 `font_put/list/fetch/delete`(2026-11-27 P0)** — 드라이브 `ContentHubOS_Fonts/` 비공개 폴더에 커스텀 폰트를 같은 2MB 조각으로 받는다. **재배포 가능한 라이선스만**(OFL-1.1·Apache-2.0·MIT·CC0-1.0·CC-BY-4.0·PD) — 상용·개인용·모름은 거절, ttf·otf·woff2 만, 첫 4바이트 서명으로 폰트 파일인지 확인, 한 벌 20MB·40종까지. 목록·라이선스는 폴더 안 `_fonts.json`. 영상 올리기 4액션 `upload_video_chunk/list/fetch/delete` — 드라이브 `ContentHubOS_Uploads/<content_id>/` 비공개 폴더에 조각 저장(감사 행 없음, 요청 본문 3.4MB 허용은 이 액션만). **새 파일이라 Apps Script 에 파일 추가 후 새 버전 배포.** 노트북은 `.env` 의 `CONTENT_HUB_GAS_URL`·`CONTENT_HUB_API_TOKEN` 으로 받아 간다. **자산 2액션(2026-11-20)** `asset_put`/`asset_get` — 짧은 글(`srt_draft`·`srt_final`·`srt_words`·`report_clean`·`report_transcribe`·`report_finish`)을 같은 폴더의 `<kind>.txt` 로 주고받는다(⑤ 자막 초안→사람 확정, ⑥ 마무리 보고). `srt_words`(2026-11-29)는 어절 카라오케용 Whisper 단어 시각 JSON — 노트북 transcribe 가 올리고 번인 단계가 받아 간다(큐 payload 4000자 보호, 노트북은 180KB 초과분은 올리지 않음) |
| `gas/Result.gs` | **만든 영상·커버 허브 보관(2026-11-21)** 4액션 `result_put/list/fetch/delete`. 노트북이 렌더 뒤에 최종 영상(`_final`·`_finish`·`_clean` mp4)·커버(jpg)를 2MB 조각으로 올리면 드라이브 `ContentHubOS_Uploads/out_<content_id>/` 비공개 폴더에 보관한다(영상 올리기 폴더와 따로). 허브 ④ 결과·⑥ 마무리 화면이 목록을 읽어 '내려받기'·'여기서 보기'·'지우기'를 보여 준다(조각을 받아 브라우저에서 이어 붙임, 크기 검사). `result_put` 은 `upload_video_chunk` 처럼 감사 행 없음·요청 3.4MB 허용(Auth.gs). 200MB·파일명 mp4·jpg 만. **새 파일이라 Apps Script 에 파일 추가 후 새 버전 배포.** 노트북 쪽 `RENDER_HUB_RESULTS=off` 로 끈다 |
| `gas/Bgm.gs` | **무료 BGM 찾기(2026-11-21)** 5액션 `bgm_search/pick/list/fetch/delete` + **내 음원 올리기 `bgm_put`**(2026-11-21 뮤직비디오 모드, 2MB 조각·mp3/m4a 25MB·wav 30MB·한글 이름 허용, 다시 올리면 덮어씀). Openverse 색인에서 Jamendo 곡만(라이선스 CC0·퍼블릭 도메인·CC BY, 30초~10분)을 찾고, 고른 곡은 서버가 한 번 내려받아 드라이브 `ContentHubOS_Uploads/_bgm/` 에 보관(`<slug>-<id8>.mp3` + `.credit.json`). 브라우저는 곡 **id 만** 보내고 서버가 라이선스·주소(`*.storage.jamendo.com`)를 다시 확인한다. 노트북은 오더에 실린 곡 **이름**으로 `bgm_fetch`(2MB 조각)를 받아 간다 — payload 는 그대로라 포털 큐 변경이 없다. CC BY 곡의 '출처 문구'(`credit`)는 ⑥·⑦ 화면과 마무리 보고에 나온다. **새 파일이라 Apps Script 에 파일 추가 후 새 버전 배포.** CSP `media-src` 에 Jamendo 저장소만 허용(미리듣기) |
| (교훈) 오더 payload 새 칸 | 허브 GAS(`Orders.gs hubRenderPayload_`)에 칸을 더하면 **포털 큐 GAS(`s2ongrae.github.io/apps-script/Code.gs qqRenderPayloadOf_`)에도 같이 더하고 재배포**해야 한다. 큐가 payload 를 고정 키로 다시 만들어서, 빠진 칸은 오류 없이 조용히 사라진다(2026-11-20 컷·stage 가 그랬다) |
| `seeds/series_pack_2026w47.json` | **시리즈 10편(2×5)·키워드팩·훅 A/B 시드.** 읽기 전용 정적 JSON(공개 페이지가 `fetch`로 읽음) |
| `tools/render_series_pack.py` | 시드 JSON → 기획 문서 렌더러. **문서를 직접 고치지 않는다** |
| `docs/M2_ROADMAP.md` | M2에서 서버(GAS)·시트가 받아야 할 것(스키마 3컬럼·액션·품질 게이트) |
| `DEPLOY_GUIDE.md` | 시트 + GAS 3분 배포 절차 |
