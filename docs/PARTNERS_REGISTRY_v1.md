# 파트너스 등록부 v1 — 채널×프로그램 판정 (`seeds/partners_v1.json` · `js/partners.js`)

- 기준일: 2026-12-08 · 근거: 레이 님 승인 기본값(2026-12-08) + `파트너스 마스터 보고서`(`partners-master-system-20261208.md`)
- 이 문서는 **초안의 계약서**다. 화면 배선(카드 `studio.partner` 블록·보드 필터)은 다음 PR이다.
- 공개 저장소이므로 여기에 계좌·실명·정산 금액은 적지 않는다.

## 1. 무엇이 들어 있나

| 파일 | 역할 |
|---|---|
| `seeds/partners_v1.json` | 프로그램 6개 × 채널 6개의 판정표, 수수료·정산 조건, 승인 기본값, **확인 못 한 것 목록** |
| `js/partners.js` | 로더(`loadPartnersSeed`) · 판정(`judgeChannelProgram`) · 문구(`noticeFor`) · 발행 게이트(`partnerGate`) · 모양 검사(`seedProblems`) |
| `test/run.js [PA]` | 위 계약 44건 |

대가성 **문장**은 이 파일들에 없다. `js/partners.js` 의 `NOTICES` 한 곳에 있고, 기존 상수(`productShorts.SC_NOTICE_CLIP`·`AFFILIATE_NOTICE`, `blogCompliance.DISCLOSURE_TEXT`)를 그대로 가져다 쓴다 — 문구를 두 곳에 적으면 한쪽만 고쳐진다.

## 2. 판정표 (2026-12-08)

기호: `ok` 통과 · `ok_no_challenge` 통과하나 클립 챌린지 실적 아님 · `ok_desc` 링크는 설명란·고정댓글만 · `ok_profile` 링크는 프로필에만 · `ok_no_link` 링크 금지(표기만) · `review` 정책 미확인 → 확인 전 막음 · `no` 금지

| 프로그램 | 블로그 | 클립 | 쇼츠 | 릴스 | 피드 | 당근 |
|---|---|---|---|---|---|---|
| 네이버 쇼핑커넥트 `naver_connect` | ok | ok_no_challenge | ok | ok_profile | ok_profile | no |
| 쿠팡 파트너스 `coupang` | **no** | ok_desc | ok | ok_profile | ok_profile | no |
| 오늘의집 `ohouse` | review | review | ok | ok_profile | ok_profile | no |
| 링크프라이스 `linkprice` | review | review | ok | ok_profile | ok_profile | no |
| 애드픽 `adpick` | review | review | ok | ok_profile | ok_profile | no |
| 브랜드커넥트 캠페인(체험단) `brandconnect` | ok | ok | ok | ok_profile | ok_profile | ok_no_link |

- **레이 님 승인 기본값 두 줄**: ① 쿠팡은 쇼츠·클립·릴스·피드만(블로그 금지) ② 네이버 블로그의 제휴 링크는 쇼핑커넥트만.
- `brandconnect` 는 제휴 링크가 아니라 **대가를 받고 쓰는 글**이다. 그래서 블로그·당근에서도 통과하되 문구가 다르다(블로그 `sponsor`, 클립 `clip_sponsor`, 당근은 링크 없이 표기만).
- 채널 규칙의 기본값(시드 `channels[].others`)은 `review` 다. **모르는 조합은 통과가 아니라 확인 전 막음**으로 떨어진다.

## 3. 쓰는 법

```js
import { loadPartnersSeed, judgeChannelProgram, partnerGate } from './partners.js';

const seed = await loadPartnersSeed();

judgeChannelProgram(seed, 'coupang', 'blog');
// { ok:false, status:'no', reason:'쿠팡 파트너스 링크는 네이버 블로그에 쓰지 않아요 …' }

partnerGate(seed, { channel:'blog', program:'naver_connect', link:'https://naver.me/…', text: 본문 });
// { ok:true|false, verdict, notice:{key,text,position}, reasons:[막는 이유], warnings:[사람이 볼 것] }
```

- `reasons` 가 비어야 발행 단계로 넘긴다. `warnings` 는 막지 않는다(추적 주소 표가 비었거나, 상품 페이지 주소로 보일 때).
- 링크 검사는 **호스트만** 본다. 링크 **발급**은 프로그램 공식 화면에서 사람이 받는다(파라미터를 붙이면 집계가 끊긴다).
- 판정값을 모르면 `review` 로 떨어진다. 새 값을 만들면 `STATUS`(js) 와 `verdicts`(시드) 두 곳을 같이 고친다 — `[PA]` 가 대조한다.

## 4. 다음 단계(이 PR 밖)

1. 카드 `studio.partner` 블록 + `partnerGate` 를 READY 승격 게이트에 연결(부이 · 리뷰 뷔투).
2. 보드 필터 칩 `partner-<연도W주차>`.
3. `linkprice`·`adpick` 추적 도메인 표 채우기(첫 링크 발급 뒤).
4. 네이버 블로그 외부 제휴 링크 정책 확인되면 `channels.blog` 의 `deny`/`others` 한 칸만 고친다.
