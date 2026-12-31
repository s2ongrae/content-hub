# 제작·생성 스튜디오 v1 (2026-11-21)

확정 설계: 세션 기록 `downloads/콘텐츠허브_제작생성스튜디오_개편설계_20261120.md`(레이 × 제미니, 2026-11-20).
이 문서는 **구현된 계약**만 짧게 적는다. 코드가 바뀌면 여기부터 고친다.

> 2026-11-21 추가: 블로그 결과 화면에 **톤·2줄 호흡** 패널이 붙었다 — 수치·분할·금지어는 `docs/BLOG_TONE_v5.md`, 이미지 프롬프트는 `docs/IMAGE_AI_FREE_v1.md` 가 기준이다.

## 1. 화면 구조

| 라우트 | 화면 | 코드 |
|---|---|---|
| `#/create` | 하던 작업 한 줄 + 포맷 선택(3장) + 최근 작업 3개 | `js/createStudio.js` → `renderChooser` |
| `…?card=<카드>` | 그 카드의 재료를 서버에서 불러와 연다(어느 제작 주소에나 붙는다). 다른 브랜드 카드면 브랜드도 바꾼다 | `renderOpening` |
| `…?new=1` | 재료를 비우고 새 카드로 시작한다 — 현황 `＋ 새 콘텐츠`, 추천 제목 `초안` | `renderCreateStudio` |
| `#/create/blog` | 블로그 글 — 재료 → 키트 / AI 초안 | `renderFormat('blog')` |
| `#/create/video` | 영상 — 재료 → 대본 / 사진 렌더 + 기존 7단계 마운트 | `renderFormat('video')` |
| `#/create/feed` | 인스타 피드 — 4:5 카드 6장 | `renderFormat('feed')` |
| `#/create/legacy` | 예전 채널 조립기(지우지 않음) | `js/create-view.js` |
| 카드 상세 `제작` 탭 | 기존 `js/produceView.js`(영상 7단계) — 스튜디오 영상 안에도 마운트 | `produceSection` |

- `js/studioView.js` 는 **연재 탭의 숏폼 공방**(훅 채점·EDL·댓글 분류)이 이미 쓰고 있다. 설계의 'studioView.js(가칭)' 자리를 `createStudio.js` 로 잡았다(덮어쓰면 공방이 사라진다).
- 트랙 B(삐약 김메리)는 **영상만**: 블로그·피드 라우트를 열면 `#/create/video` 로 옮기고 토스트 `반려동물 채널은 영상만 지원해 영상 스튜디오로 이동했어요`.

## 2. 재료 4칸

| 칸 | 저장 | 규칙 |
|---|---|---|
| 사진 | `payload.studio.media[]` + 드라이브 `ContentHubOS_Uploads/<content_id>/` | jpg·jpeg·png·webp · 장당 10MB · 카드당 25장 · 올리기 전 장변 2048px·JPEG 0.85 (`js/uploadVideo.js preparePhoto`) |
| 장소 | `payload.studio.place` | 링크는 저장만(크롤링 없음) |
| 내용 | `payload.studio.content` | 메모는 **원문**(AI 가 고치지 않음) |
| 컨셉 | `payload.studio.concept` · `payload.studio.knowhow` | 유형 3 · 톤 3 · 한 줄 지시 · 노하우(블로그·영상, `docs/KNOWHOW_v1.md`) · 표지 한 줄(피드) |
| 공개 표시(블로그) | `payload.studio.compliance` | 제공받은 글(체험단·협찬) · 직접 결제 · 블로그씨 주제 |

- 기기에는 브랜드별 `localStorage('contenthub.studio.v1.<brand>')` 로 메타만 남긴다(Blob 은 못 넣는다 — 새로고침하면 미리보기만 사라지고 '올리기 필요'로 표시).
- 미리보기는 **로컬 ObjectURL** 만. 드라이브는 비공개라 `<img src>` 로 못 쓴다(CSP `img-src 'self' data: blob:`).

### 카드와 재료는 한 벌 (2026-12-29)

- **왜**: 카드 번호와 재료를 따로 저장해서, 한 번 만든 카드 번호를 지울 길이 없었다. 두 번째 글을 저장하면 첫 카드가 덮였고, [최근 작업]은 번호만 바꿔 앞 글의 재료가 그 카드에 들어갔다.
- 둘은 `swapWork`(메모리)·`setWork`(저장까지) 로만 함께 바꾼다. `mem.cardId` 나 `localStorage('contenthub.studio.v1.…')` 를 따로 쓰지 않는다. 다른 화면은 `handOffMaterials()` 로 넘긴다.
- `localStorage('contenthub.studio.saved.<brand>')` = 카드에 마지막으로 담은 재료의 지문(`materialStamp`). 지금 재료와 다르면 "아직 카드에 안 담았어요"를 보이고, 비우거나 다른 카드를 열기 전에 묻는다.
- 재료 칸을 늘리면 `studioMaterials` 와 `materialsFromStudio` 양쪽에 넣는다. 한쪽만 넣으면 카드를 다시 열 때 그 값이 사라진다.
- 담는 사이 다른 작업으로 옮기면 저장을 멈춘다(두 트랙이 섞이지 않게). 저장과 오더는 누른 순간의 작업을 `holdWork()` 로 붙잡고, 기다린 뒤마다 `still()` 로 확인한다. 시험은 `test/run.js [38]·[45]`.
- 브랜드를 바꾸면 하던 작업을 통째로 접어 둔다(`parked`). 아직 안 올린 사진은 메모리에만 있어서, 지우면 다시 골라야 한다. 새로고침하면 사라지는 것은 그대로다.
- **공개 표시는 카드에 담는다.** 전에는 화면 메모리에만 있어서, 협찬을 켠 카드를 다시 열면 표시가 풀리고 고지 문장이 빠진 글이 복사됐다. 글을 띄운 뒤에 켜거나 꺼도 바로 다시 조립한다.

### 피드 카드에 찍히는 말 (2026-12-29)

- **왜**: AI 에게 주는 한 줄 지시가 첫 장·다섯째 장·캡션에 그대로 찍혔다. 상품 화면이 자동으로 넣는 지시문("상품 링크 숏폼 — 확인된 사실만")도 표지에 나왔다.
- 피드 화면은 AI 를 부르지 않는다. 그래서 톤·한 줄 지시·노하우 칸을 감추고 `concept.cover`(표지 한 줄)만 받아 첫 장과 캡션에 넣는다. 비어 있으면 "확인한 것만 적었습니다"로 채운다. 다녀왔는지는 우리가 모르므로 쓰지 않는다.
- 미리보기·PNG·캡션 복사는 그 순간의 재료로 만든다. 전에는 화면을 열 때 한 번만 만들어서, 재료를 적고 바로 저장하면 `[채우기]`가 찍힌 카드가 나왔다.
- 글까지 AI 에게 맡기려면 [AI로 카드 글 쓰기]로 카드 상세의 피드 칸을 연다(`docs/IG_CARD_NEWS_v1.md`). 시험은 `test/run.js [40]`.

## 3. 사진 자동 배치

- 역할 추정: 파일 이름 → `마무리(영수증·계산)` → `메뉴판` → `분위기(내부·테이블)` → `외관(입구·간판)` → `음식`.
- 순서: 외관 → 메뉴판 → 음식 → 분위기 → 마무리. 사용자가 `‹ ›` 로 만진 순서는 유지.
- 장수: 블로그 22 · 영상 15초 11 / 30초 8 / 60초 15 · 피드 6. 모자라면 가진 만큼(영상은 최소 5장). 사진이 그보다 많으면 역할(외관·메뉴판·음식·분위기·마무리)마다 한 장씩 먼저 넣고, 남는 자리는 많이 찍은 역할에서 고르게 고른다(영상은 고른 번호를 화면에 적는다). 앞에서부터 자르면 음식과 마무리 사진이 빠졌다(2026-12-29).
- 캡션: **빈 칸만** 15~25자 사실 묘사. 직접 쓴 캡션은 덮지 않는다(`captions[].auto === false`).

### 맡긴 일의 결과 (2026-12-29)

- **왜**: 대본과 영상을 둘 다 맡기면 먼저 끝난 쪽이 결과 칸을 비우면서 다른 쪽 진행 줄까지 지웠다. 줄이 없어지면 화면을 떠난 것으로 보고 묻기를 멈춰서, 기다리던 대본이 화면에 오지 않았다. 화면을 나갔다 와도 마찬가지였다. 실패한 일 뒤에 예전 대본을 읽고 "카드에 담았습니다"라고도 했다.
- 진행 줄은 결과 칸 밖 `mem.orders` 에 둔다. 맡긴 일은 `mem.busy['카드 번호 종류'] = { card, orderId, … }` 로 기억한다. 종류만으로 찾으면 앞 카드에 맡긴 대본 때문에 다음 카드의 버튼이 막힌다.
- 화면을 떠나면 묻기만 멈춘다. 돌아와 버튼을 다시 그릴 때 `watchOrder` 가 이어서 지켜본다. 버튼을 새로 만드는 화면은 클릭 처리 뒤에 `watchOrder` 를 한 번 부른다.
- 결과를 읽는 함수(`onDone`)는 잘 끝났을 때만 불린다. 결과는 맡긴 그 카드에 담고, 화면에는 아직 그 카드를 보고 있을 때만 그린다. 새로고침하면 맡긴 일은 잊지만, 영상·블로그 화면은 들어올 때마다 카드에 온 결과를 읽는다. 시험은 `test/run.js [43]·[45]`.

### 다시 연 카드의 사진 (2026-12-29)

- **왜**: 카드에는 사진 이름만 남는다. 폰에서 올린 카드를 PC에서 열거나 새로고침하면 재료 칸이 ☁ 로만 보이고, 피드 카드는 사진 없이 글자만 저장됐다.
- 드라이브 사진은 `upload_video_fetch`(읽기 전용, 이미 배포된 액션)로 받아 `blob:` 주소로 쓴다. 승인 화면에만 있던 것을 `js/cardPhotos.js` 로 옮겨 같이 쓴다.
- 피드 화면은 글자만 먼저 그린 뒤 카드에 쓰는 사진(최대 6장)만 세 장씩 읽어 다시 그린다. 읽는 중에 저장을 누르면 기다렸다가 사진을 넣는다. 끝내 못 읽으면 몇 장이 빠졌는지 말하고 [다시 불러오기]를 둔다. 저절로 되풀이해 부르지 않는다.
- 블로그·영상은 만들 때 그림이 필요 없으므로 저절로 읽지 않는다. 보고 싶으면 [올린 사진 N장 보기]를 누른다(22장이면 요청이 22번이라서). 시험은 `test/run.js [42]`.

### 영상 길이와 목소리 (2026-12-29)

- **왜**: 지금 영상 기준(`docs/VIDEO_V3_TREND_STANDARD_v1.md`)은 15~20초에 한국어 목소리가 필수인데, 화면 기본값은 30초에 목소리 꺼짐이었다. 고른 길이도 오더에 실리지 않았다. 노트북은 길이를 모르면 장당 2초로 잡아서, 15초를 골라도 사진 5장이면 10초, 22장이면 44초가 나왔다.
- 새 영상은 **15초 · 목소리 켜짐**으로 시작한다. 카드에 저장된 값은 바꾸지 않는다.
- 목소리가 없으면 고른 길이를 장수로 나눠 `photo_seconds` 로 보낸다. 0.01초 자리에서 올린다(반올림하면 사진 9장이 14.97초가 돼 15초 기준에 걸린다). `length_sec` 는 허브와 포털 큐가 모두 버리는 칸이라 쓰지 않는다. 목소리가 있으면 문장 길이가 정하므로 `photo_seconds` 를 싣지 않는다.
- 15초에 11장인 이유: 화면 전환 10번 이상이 기준이고, 12장부터는 목소리를 넣었을 때 20.5초를 넘을 수 있다.
- 보내기 전에 예상 길이(`photoRenderSeconds`)와 목소리를 보고 기준에 어긋나면 묻는다. 계산은 노트북 `lib/kenburns.js planSegments` 와 같아야 하므로 한쪽을 바꾸면 다른 쪽도 본다. 시험은 `test/run.js [41]`.
- 아직 못 맞추는 것: 목소리가 있으면 문장 하나가 사진 한 장에 붙어 한 화면이 2~4초가 된다(기준은 1.0~1.6초). 노트북에서 사진을 나눠야 한다.

## 4. 오더 계약

### 4.1 `content_draft` (LOW · 자동승인)
```
{ type:'content_draft', content_id, brand, format:'blog'|'video', concept:{kind,tone,hint},
  facts:{…}, memo_sha256, blocks:[{id,origin:'USER',text,sha256}], media:[{name,role}],
  ask:{titles:1..3,bridge,captions,outro}, payload_source:'inline'|'drive', length_sec }
```
- 허브 검증(`hubDraftPayload_`): **허용 외 필드는 `ERR_VALIDATION_FAILED`**, 블록 해시 재계산, `memo_sha256` 재계산, 사진 25장, 블록 60문단.
- 직렬화가 **3,500자**를 넘으면 블록·팩트를 빼고 `payload_source:'drive'` — 워커가 `get_content_detail` 로 카드 `studio.content` 를 읽는다.
- 결과: 노트북이 `update_content` + **`patch_mode:'deep'`** 으로 `studio.formats.<format>.draft` 한 갈래만 쓴다. `ERR_VERSION_CONFLICT` 면 최신 버전을 다시 읽어 같은 하위 키만 재저장(3회).
- 원문 3중 잠금: ① 허브 해시 검증 ② 노트북이 USER 블록 사이에만 삽입 ③ 저장 전 재해시 불일치면 **폐기 후 1회 재시도**(두 번 다 다르면 아무것도 저장하지 않는다).

### 4.2 `content_render` + `images[]` (HIGH 유지)
- `images`: 사진 1~25장(영상 `inputs` 1~8개와 별개). 사진만이면 최소 5장.
- `photo_seconds`(1~15초) · `xfade`(0~2초) · `length_sec`(5~600초, 사진만일 때) 선택.
- 노트북(`lib/kenburns.js`): 내레이션 큐가 붙은 사진은 `max(2.0초, 큐 길이 + 0.3초)`, 큐가 없으면 `photo_seconds`(없으면 1초). 전환 0.3초 xfade, 1080×1920·30fps, 줌 1.00↔1.14 교대. (2026-12-29 노트북 코드와 대조해 고침)
- 사진 클립은 **맨 뒤**에 붙인다 — `cuts` 의 파일 번호(`inputs` 순서)를 흔들지 않게.

## 5. 카드 payload (시트 37칸 불변)
```
studio
├ meta {format, updated_at}
├ place {name, naver_url, kakao_url}
├ concept {kind, tone, hint, hint_user, cover}   ← hint 는 AI 에게 갈 말(한 줄 지시 / 노하우 / 톤), hint_user 는 내가 쓴 한 줄, cover 는 피드 표지 한 줄(2026-12-29)
├ knowhow {blog:[번호], video:[번호]}   ← 사람이 고른 것만. 없으면 자동으로 고른다
├ content {memo, hours, closed_days, price_menu, parking, wait_time, tel, address, region_dong, category}
├ media [{name, kind:'photo', role, order, caption, memo?, uploaded:false?}]   ← uploaded 는 못 올린 사진에만
├ video_options {length_sec, narrate, bgm, media, mv, …}   ← 제작 화면이 다시 열 때 읽는 값(2026-12-29). 노트북은 읽지 않는다
└ formats
  ├ blog {draft, kit, saved_at}
  ├ video {…기존 7단계 상태, length_sec, draft}
  └ feed {…}
production {captions, narration, script}   ← 완제품 렌더가 읽는 자막·내레이션
```
- **읽기**: `studio.formats.video` → 없으면 구 구조(`studio.steps`…) 폴백(`readStudio`).
- **쓰기**: 언제나 `studio.formats.video`(`mergeFormat`). 구 루트 키는 지우지 않는다 → 문제 시 읽기 우선순위 한 줄로 원복.
- `produceView` 도 같은 규칙으로 저장한다(동시 수정 시 최신 studio 를 다시 읽어 video 하위 키만 교체).

## 6. 검증

```
node gas/test/run.js        # GAS: 업로드(사진)·렌더 payload(images)·content_draft·deep 병합
node test/run.js            # 프론트: studioLogic/studioCanvas 계산 + 세 포맷 화면 스모크 + CSP·탭 이름
cd ../hub-agent/notebook-agent && node test/run.js   # 워커: draft(3중 잠금·버전 병합)·kenburns·렌더 회귀
cd ../hub-agent && node gas/test/run.js              # 큐: content_draft LOW
```

## 7. 🎵 뮤직비디오 모드 (Phase 1, 2026-11-21)

`#/create/video` 안의 토글 하나 — 새 라우트를 만들지 않는다. 일반 영상 화면은 그대로 두고 MV 모드에서만 입력이 바뀐다.

| 칸 | 입력 | 기본값 |
|---|---|---|
| ① 영상 컷 | 카드에 올린 mp4·mov·m4v 고르기(최대 8개) / `[🎬 영상 올리기]` → `upload_video_chunk` (2026-11-27 P0) | 없음 |
| ② 음원 | `[내 파일]`(mp3·m4a 25MB · wav 30MB, `bgm_put` 2MB 조각) / `[보관함에서 고르기]`(무료 BGM·내 파일, `bgm_list`) | 내 파일 |
| ③ 가사 | 여러 줄 붙여넣기 / 가사 없음(연주곡) | 내가 쓴 가사 |
| ④ 분위기 | 신나는 팝 · 감성 발라드 · 코믹·병맛 · 밴드·락 (기록·보고용, 곡 생성은 Phase 3) | 신나는 팝 |
| ⑤ 길이·컷 밀도 | 15·30·60초·곡 끝까지 × 2박·1마디·2마디 | 곡 끝까지 · 1마디 |
| 이펙트 | 다운비트 번쩍임 on/off | on |

- **사진 전용이 아니다(2026-11-27 레이 님 결정, P0)** — 영상 컷(`inputs`)을 사진과 함께 쓸 수 있다.
  영상 컷은 자기 길이만큼 그대로 들어가고, 모자라는 자리는 사진이 비트에 맞춰 채운다.
- **노래가 목소리라서 내레이션(TTS)·자막 레이어를 쓰지 않는다** — 가사 카라오케 레이어만.
- 저장: `studio.formats.video.mv`(일반 템플릿과 격리). 카드가 없으면 다른 포맷과 같이 `create_content` 로 만든다.
- 곡 파일은 큐로 오지 않는다 — `_bgm` 보관함에 올리고 **이름만** 오더에 싣는다. 노트북은 `bgm_fetch` 로 받는다.
- 유료 API 없음(Phase 1). 보컬 생성(ACE-Step 등)은 화면 안내대로 사용자가 뽑아 mp3 로 올린다.

### 오더 계약 (`content_render`, `mode:'mv'`)
```json
{ "content_id": "...", "brand": "daejeon_youth", "profile": "captions", "mode": "mv",
  "images": ["사진01.jpg", "…"],
  "inputs": ["첫 컷.mp4", "b.mov"],
  "mv": { "audio": "내 노래.mp3", "density": "normal_4beat", "bpm_hint": 0,
          "lyrics": "한 줄\n두 줄", "effects": "pulse", "mood": "pop",
          "length_sec": 0, "lyric_mode": "mine", "lines": 2 } }
```
- `density` ∈ `fast_2beat | normal_4beat | slow_1bar` · `effects` ∈ `pulse | none` · `mood` ∈ `pop | ballad | comic | rock`.
- `length_sec` 0 = 곡 끝까지. `lyric_mode:'none'` 이면 가사를 버린다(연주곡).
- `images` 사진 0~25장 · `inputs` 영상 1~8개(일반 영상과 같은 상한). **사진만이면 3장 이상, 영상 컷이 하나라도 있으면 사진 0장부터 된다.**
  둘 다 없으면 `ERR_VALIDATION_FAILED`(문구가 사진·영상 둘 다 알려 준다). 같은 파일 이름이 양쪽에 오면 거절한다.
- `inputs` 칸은 영상 컷이 없으면 만들지 않는다(예전 오더와 모양이 같다). 파일은 카드의 드라이브 폴더에 이미 올라가 있고 이름만 싣는다.
- 가사가 2,000자(또는 payload 3,500자)를 넘으면 `lyrics` 를 빼고 `payload_source:'drive'` 로 보낸다 — 노트북이 카드의 `studio.formats.video.mv` 에서 읽는다.
- GAS 는 `isRealRenderOrder_` 가 `mode` 만 있어도 렌더 경로로 보내 검증에서 거절한다(옛 `claude_prompt` 경로로 새지 않게).
- **노트북 측 확인됨(2026-11-27)**: `hub-agent` PR #15(`243d87c`)로 노트북 `lib/mv.js` 가 `inputs`(영상 1~8개)를 받아 사진과 함께 비트 컷으로 굽는다 — 검증 규칙(`validateMv`)이 GAS `hubRenderMvPayload_` 와 같고, 영상은 제 길이만큼 들어가며 모자라는 자리는 사진이 채운다. 그래서 화면에 "노트북 준비 전에는 거절될 수 있다"는 안내를 두지 않는다. 노트북에 `FFMPEG_SKILL_DIR`(ffmpeg-skill ≥ 3.x, `probe.py` 포함 — **현재 3.14.1 고정**: v5는 `scripts/`·`probe.py` 없이 `src/probe.rs`로 바뀜, 2026-12-31 실측)이 없으면 영상 컷 길이를 읽지 못해 이유를 알려 주며 거절한다.
- `Orders.gs` 를 고쳤으므로 **Apps Script 재배포가 필요하다**(프론트만으로는 안 된다).
