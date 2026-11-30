# 카드에 올린 영상 선택 · 혼합 순서 · 자막 옵션 (일반 내레이션 영상 P2)

2026-11-30. 스펙: `work/content-hub-video-p2-ux-and-nested-cards-spec.md` ①.
화면 `#/create/video` › 일반 영상 → `js/videoMediaPanel.js` → `js/videoMediaPlan.js` → `gas/Orders.gs` → 노트북.

## 1. 무엇이 바뀌었나

지금까지 일반 영상은 **사진만** 골라 굽는 길(`photoRenderOrder`)과, 뮤직비디오의 컷 선택(`mv.clips`)이 따로 있었다.
이제 일반 영상 카드에도 카드에 올린 **영상·사진을 한 줄 목록**으로 골라

- 순서(위/아래) · 영상 구간(트림) · 사진 노출 길이(1~5초, 기본 2초)를 정하고,
- 자막 크기 프리셋(작게·기본·크게)과 어절 카라오케를 고른 뒤,
- 그대로 렌더 오더로 보낸다.

아무것도 고르지 않으면 **지금까지와 똑같이** 사진 전체로 굽는다(기존 카드·결과 바이트 동일).

## 2. 한도 (화면에서 막는 값)

| 항목 | 값 | 근거 |
|---|---:|---|
| 영상 | 카드당 8개 | `MV_MAX_CLIPS` · `gas/Orders.gs` `RENDER_MAX_INPUTS` |
| 클립 하나 | 120초 | 스펙 P2 |
| 트림 후 합계 | 180초(3분) | 스펙 P2 — 넘으면 초과 시각과 함께 렌더를 막는다 |
| 파일 | 500MB | 화면 제한(서버 상한 `UPLOAD_MAX_BYTES` 1.5GB 보다 보수적) |
| 선택 영상 합계 | 1.5GB | 서버 상한과 같은 값 |
| 최소 남는 구간 | 0.5초 | 스펙 P2 |
| 사진 노출 | 1~5초, 기본 2초 | 스펙 P2 |
| 썸네일 | 3초 간격 | 스펙 P2 — 가로 스크롤 없이 줄바꿈 |

## 3. 전달값 (허브 → GAS → 노트북)

GAS `hubRenderPayload_` 는 payload 를 **고정 키로 다시 만든다** — 아래 키를 여기서 싣지 않으면 화면의 선택이 조용히 사라진다.

| 키 | 모양 | 규칙 |
|---|---|---|
| `content_id` | `CH-…` | 카드 ID |
| `media[]` | `{name, kind, order, trim_start, trim_end, duration_sec}` · 사진은 `{name, kind:'photo', order, exposure_sec}` | 배열 자리 = `order`. 이름은 `inputs`(영상)·`images`(사진) 안에 있어야 한다. 모르는 길이는 `duration_sec` 을 넣지 않는다 |
| `captions[]` | `{start, end, text}` | 문장 단위(최종 타임라인 초) |
| `caption_options` | `{font:'Pretendard', size_px, karaoke_word, safe_zone}` | `size_px` 40~120 · `safe_zone` 은 `js/safezone.js` MODES(all·reels·shorts·tiktok·off) |
| `sequence[]` | `[[from,to,파일번호], …]` · `{image, seconds}` | **노트북이 실제로 그 순서대로 굽는 키**. 한 항목 영상 0.3~12초 · 사진 0.6~15초 · 60항목 |
| `inputs[]` / `images[]` | 이름 배열 | 노트북 1세대 계약 — 중복 없이, 나온 자리 순서 |

### 왜 `sequence` 까지 같이 싣나

노트북 `lib/render.js` 는 `p.sequence` 를 `lib/edit_seq.js` 로 읽어 **섞인 순서·항목별 길이**를 실행한다.
`media[]` 는 이 화면과 스펙의 문서용 키이고, 노트북은 아직 모르는 키를 버리므로("모르는 필드는 버린다") 같은 뜻을 `sequence` 로 옮겨 싣는다.
영상 길이를 모르는 항목이 하나라도 있으면 `sequence` 를 만들지 않고(`inputs` 만) **영상 먼저 → 사진** 순서로 나가며, 화면이 그 사실을 경고한다.

## 4. 자막 크기 — 스펙 36/44/52 를 1080 캔버스로

스펙의 36/44/52px 은 **미리보기 기준 제안값**이었다. 실제 굽는 캔버스는 1080×1920 이고, 노트북 기본 자막은
`lib/safezone.js` 표의 **68px**(all·reels·shorts)·**62px**(tiktok)이며 줄 길이(cpl)도 그 값에 맞춰져 있다.

44px 를 캔버스로 옮기면 122px 이 되어 안전 상자(cpl 12 · 폭 823px)를 넘친다. 그래서 스펙의 **비율**(36:44:52 ≒ 0.82:1:1.18)을 지켜
**56 / 68 / 80px** 로 앉혔다(`CAPTION_SIZES`). 화면 미리보기는 같은 비율로 줄여 그리고, 오더에는 `caption_options.size_px` 로 캔버스 px 를 싣는다.

> **남은 일(노트북)**: `hub-agent/notebook-agent` 는 아직 `caption_options` 를 읽지 않는다.
> `lib/render.js` 가 `captionsLib.buildAss` 에 넘기는 `sizePx` 같은 키를 받아 `sizeBase` 를 덮어쓰면 화면과 결과가 같아진다.
> 그때까지 이 프리셋은 **미리보기·오더 값**으로만 남고, 굽는 크기는 세이프존 표 값을 따른다 — 화면 밑에도 그렇게 적어 두었다.

## 5. 화면 문구·동작

- 길이를 모르는 영상: "길이를 아직 모릅니다 · 이대로면 끝까지 씁니다." + [원본 파일에서 길이·썸네일 읽기]
  (카드에 올린 원본은 비공개 드라이브에 있어 브라우저가 직접 읽을 수 없다 — 같은 이름의 파일을 고르면 길이·썸네일을 읽고 **다시 올리지는 않는다**).
- 합계 초과: 스펙 문구 그대로 "선택한 구간이 3분을 넘었어요 (예: 3:12 / 3:00). 컷을 줄이거나 트림해 주세요."
- 어절 카라오케: 자막 문장이 없으면 잠기고 이유를 적는다(문장 시각만 있으면 노트북이 어절을 나눠 칠한다 — `lib/karaoke.js`).
- 미리보기: 세이프존 좌표는 `js/safezone.js` 표를 그대로 쓴다(임의 추정 금지). 올릴 곳 칩을 바꾸면 상자·자막 자리가 같이 바뀐다.

## 6. 시험

- `node test/run.js [27]` — 한도·목록 정리·요약/차단 문구·쪼개기·sequence·자막 옵션·오더 키·화면 배선·가짜 DOM 그리기·캐시 버전.
- `node gas/test/run.js [8h-media]` — `media`·`sequence`·`caption_options` 가 큐까지 가는가, 기본값은 키를 만들지 않는가, 잘못된 값 18종을 거부하는가.
- 실측(헤드리스 Chromium 158 · 폰 360/390 · PC 1400): 가로 넘침 0 · 위/아래/빼기 44×44 · 9:16 무대 · 썸네일 3초 간격(0:00·0:03) · 줄바꿈만.
