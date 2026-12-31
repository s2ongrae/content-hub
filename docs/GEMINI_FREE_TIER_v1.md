# 무료 Gemini 키 운영 규칙 v1 (2026-11-29)

> 이 문서는 **돈이 나가지 않게** 무료 `GEMINI_API_KEY` 를 어떻게 쓰는지만 다룹니다.
> 유료 전환·결제 연결은 사람이 결정하는 일이고, 코드는 그 결정을 대신하지 않습니다.

## 1. 지금 어디에 붙어 있나

| 위치 | 하는 일 | 모델 | 하루 상한 | 트리거 |
|---|---|---|---|---|
| `gas/AiBrief.gs` | 시트 원문을 120자씩 압축해 **하루 1줄 요약**(`AI_Brief` 시트) | `gemini-4-hydrogen`, `gemini-3.8-flash` | 80콜 | 야간 |
| `gas/IgCardDraft.gs` | `ig_feed_status='queued'` 카드의 **카드뉴스 초안**(슬라이드·캡션·해시태그) | 같음(기본 `gemini-3.8-flash`, 늦거나 붐비면 다른 하나) | 12콜 | 02:30 + 카드 상세의 [AI로 카드 만들기](2026-12-29) |
| `gas/AiReview.gs` | 승인·검수 화면의 **원고 의견**(2026-12-29, 사람이 누를 때만) | `gemini-4-hydrogen`, 늦거나 붐비면 `gemini-3.8-flash` | 위 80콜에 포함 | 없음 |
| `hub-agent` | **없음** — Gemini API 를 부르지 않습니다. `GEMINI_CONTEXT.md` 는 노트북 규칙 파일 이름일 뿐입니다. 단 노트북의 **`agy` 엔진**(제미나이 작업)은 **계정 OAuth(구독)** 로 붙고 API 키를 쓰지 않습니다 — `GEMINI_API_KEY` 를 노트북 환경에 두면 안 됩니다(hub-agent `AGENTS.md`). | — | — | — |

두 GAS 모듈 모두 `UrlFetchApp` 으로 `generativelanguage.googleapis.com/v1beta/models/<model>:generateContent` 를 직접 부르고,
키는 **스크립트 속성**(`GEMINI_API_KEY`)에만 있습니다(시트·로그·응답에 값이 나가지 않습니다).

## 2. 무료 티어 기준 (2026-11-29 확인 · 계획은 2026-12-14 Google AI Pro 로 바뀜)

- **구독(Google AI Pro)은 API 크레딧이 아닙니다.** Pro 혜택은 Flow·Gemini 앱 같은 **웹앱** 쪽이고(Flow 는 구독 몫 월 1,000크레딧),
  API 키는 일반 무료 티어와 같은 취급입니다. → Pro 를 켜도 무료 키의 API 한도는 늘지 않습니다.
- **예외 하나(2026-12-14 확인): Google AI Pro 는 Google Developer Program 으로 월 $10 Cloud 크레딧을 줍니다.** 다만 이 크레딧은
  **Cloud Billing 을 붙인 유료 API 키**에만 적용되고 **$5 선불**이 필요합니다. 붙이는 순간 “결제 미연결 = 0원” 가드가 깨지므로
  **사람이 결정할 때만** 켭니다(코드·에이전트는 결제 상태를 바꾸지 않습니다). → 웹 혜택과 API 를 섞지 않는다: [`AI_PRO_MODELS_v1.md`](AI_PRO_MODELS_v1.md).
- **결제수단을 연결하지 않은 키는 한도를 넘으면 과금 없이 429 로 끝납니다.** 0원 가드의 핵심은 이 상태를 유지하는 것입니다(코드는 결제 상태를 바꾸지 않습니다).
- **무료 티어 모델**: `gemini-4-hydrogen`, `gemini-3.8-flash`. `gemini-4-neon/carbon/argon`·`genie-4`·`nano-banana-2.1`·`lyria-3.5` 등은 유료 티어 안내에 나오는 모델이라 무료 키로 부르면 실패합니다.
- 정확한 분당/일일 수치는 AI Studio 화면에서만 보입니다. 코드는 그 값을 모르므로 **스스로 낮은 쪽에 맞춰** 부릅니다.

## 3. 코드가 지키는 것 (`gas/GeminiGuard.gs`)

1. **모델 정책** — `geminiModelPolicy_()`. 무료 목록에 없으면 호출 전에 `ERR_MODEL_NOT_ALLOWED` 로 끝냅니다. 유료 전용 모델은 `paid_only: true` 로 이유를 남깁니다. 새 모델을 붙이려면 이 파일의 `GEMINI_FREE_TIER_MODELS_` 에만 추가하면 두 기능이 함께 따라옵니다(시험이 `AiBrief`·`IgCardDraft` 목록과 같은지 봅니다).
2. **429 구분** — `geminiClassify429_()`. 응답의 `quotaId` 가 `…PerDay…` 면 `DAILY`, `…PerMinute…`/`…PerSecond…` 면 `RATE` 입니다.
   - `DAILY` 일 때만 `GEMINI_EXHAUSTED_<날짜>` 잠금을 세웁니다.
   - `RATE` 는 그 실행만 실패로 남기고(요약은 `RATE_LIMITED`, 카드 초안은 `ERR_GEMINI_RATE` → 카드는 `queued` 로 복귀) **다음 실행이 다시 시도**합니다. 하루치 일을 분당 한도 한 번으로 잃지 않습니다.
   - 어느 쪽인지 알 수 없으면 `DAILY` 로 봅니다(할당량을 태우지 않는 쪽).
3. **호출 간격** — `geminiThrottle_()`. 두 호출 사이 최소 `GEMINI_MIN_GAP_MS`(기본 6초)를 띄웁니다. 마지막 호출 시각은 `GEMINI_LAST_CALL_MS` 로 두 파일이 공유합니다. 무료 RPM 을 스스로 넘겨 429 를 만드는 일을 줄입니다.
4. **기존 가드 유지** — 키 없음(`SKIPPED_NO_API_KEY`), 당월 과금 인지 플래그 `GEMINI_BILLING_ACK_YYYYMM` 없음(`SKIPPED_NO_BILLING_ACK`), 일일 상한(LockService 선차감·실패 시 환불), PII 스크러빙, 5xx 만 1회 재시도.

## 4. 운영자가 하는 일

| 상황 | 할 일 |
|---|---|
| 달이 바뀜 | `GEMINI_BILLING_ACK_YYYYMM` 을 새 달 값(`1`)으로 다시 넣습니다. 없으면 두 기능 모두 `SKIPPED_NO_BILLING_ACK` 으로 조용히 쉽니다. |
| 요약이 `SKIPPED_429` | 그날 무료 할당량을 다 쓴 것입니다. 다음 날 자동으로 풀립니다. |
| 요약이 `RATE_LIMITED`, 카드가 `ERR_GEMINI_RATE` | 잠깐 몰린 것입니다. 다음 실행에서 다시 시도합니다. 반복되면 `GEMINI_MIN_GAP_MS` 를 늘립니다(예: 10000). |
| AI Studio 화면에서 무료 한도 확인 | 관리 탭이 아니라 AI Studio 의 프로젝트 화면에서 봅니다. 확인한 값을 문서에 적어 두면 다음에 또 찾지 않아도 됩니다. |

## 5. 이 문서가 다루지 않는 것

- **Google AI Pro 웹 혜택**(Flow 월 1,000크레딧 + 하루 50, Flow Music 의 Lyria 3.5, Nano Banana 3 등)은 API 로 자동화하지 않습니다. 필요하면 사람이 웹에서 만들고 결과 파일만 드라이브에 넣습니다([`AI_PRO_MODELS_v1.md`](AI_PRO_MODELS_v1.md)).
- **Photopea 공식 스크립트**로 카드뉴스·썸네일 템플릿을 보정하는 흐름은 설계 검토 단계입니다(`work/gemini-cli-ai-plus-design-20261129.md`).
- **Fish Audio 무료 보이스**(`s2.1-pro-free`)는 무료 제공 기한(2026-11-30 까지)이 확인돼 코드 반영을 보류했습니다. 기한이 연장되는지 확인한 뒤 별도로 다룹니다.
