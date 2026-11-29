# `.claude/skills/mkt-*` — marketingskills에서 골라 온 스킬 (2026-11-29)

원본: `coreyhaines31/marketingskills` — `skills/` 53종 (커밋 `2bf95ed`, MIT, Copyright (c) 2025 Corey Haines).
이 레포에 필요한 **4개만** 골라 `.claude/skills/mkt-<원본이름>/`에 넣었다.
본문은 영어 원문 그대로, 앞머리에 이 레포 기준 한국어 메모. **규칙이 부딪히면 `CLAUDE.md` §2(2트랙)·§3(READY 게이트)가 우선이다.**

| 스킬 | 원본 | 이 레포에서 쓰는 자리 | 주의 |
|---|---|---|---|
| `mkt-product-marketing` | `product-marketing` | 트랙별 포지셔닝·타깃·고객 언어를 한 장으로 | 문서를 이 공개 저장소에 커밋하지 않는다. B2B 절(페르소나·교체·광고)은 건너뛴다 |
| `mkt-copywriting` | `copywriting` | 블로그 제목·도입부, 쇼츠 첫 문장, 인스타 캡션, 묘한살림 상품 상세 | `docs/BLOG_AI_TONE_v1.md`·`docs/BLOG_TONE_v5.md`가 우선. "landing page" 어휘는 블로그·숏폼으로 옮겨 읽는다 |
| `mkt-cro` | `cro` | 허브 화면 완료율, 묘한살림 상품 페이지, 글 끝 다음 행동 | A/B는 트래픽이 안 차서 한 번에 하나·주 단위 비교로 낮춰 쓴다 |
| `mkt-pricing` | `pricing` | 묘한살림 가격·묶음·배송비, (예정) 디지털 상품·컨설팅 제안 | content-hub 자체는 무료 — 여기서 가격을 만들지 않는다. 인상·할인은 제안까지만 |

## 왜 이 4개인가

원본 53종은 SaaS·B2B·유료 광고를 전제한 것이 많다(ads·revops·cold-email·churn-prevention·paywalls 등).
이 레포는 **1인이 두 브랜드를 굴리는 무료 정적 앱 + 네이버 블로그·숏폼·스마트스토어**라, 아래 네 가지만 실제로 쓰인다.

- `product-marketing` — 원본이 스스로 "다른 스킬의 토대"라고 말하는 문서. 트랙이 둘이라 오히려 더 필요하다.
- `copywriting` — 이 저장소가 결국 만드는 것이 글과 캡션이다. AI 상투어 금지 목록(`references/ai-tells.md`)이 바로 쓸 만하다.
- `cro` — 승인 카드·제작 스텝·상품 상세의 "다음 행동"을 정하는 기준.
- `pricing` — 「묘한살림」 개업(2027-01-02 목표) 전에 가격·묶음 구조를 정해야 한다.

## 빠진 것과 그 이유

- `evals/` — 원본 저장소의 자체 평가 하네스용. 이 레포 시험(`node test/run.js`)과 무관해 넣지 않았다.
- 스킬끼리 서로를 부르는 문장(`see ab-testing`, `see emails`, `see offers` 등)은 **원문 그대로** 두었다.
  그 스킬들은 이 레포에 없으니, 그 대목은 "해당 없음"으로 읽는다.
- `.agents/product-marketing.md` 규약은 그대로 살렸다. 다만 이 저장소는 **공개**라 그 파일을 커밋하지 않는다 —
  `.gitignore`에 `.agents/`를 넣어 두었다. 로컬이나 비공개 저장소(`insurance-manager-history-private` 같은 곳)에 둔다.

## 갱신

1. 원본에서 `skills/<이름>/SKILL.md`를 받아 구분선(`<!-- ↓↓↓ 원본 본문 -->`) 아래와 비교한다.
2. 바꾼다면 `metadata.upstream_version`·`upstream_commit`·`applied`도 같이 고친다.
3. `references/`는 파일 단위로 덮어쓴다. 앞머리 메모는 이 레포 사정이라 원본과 무관하게 유지한다.

## 제거

`mkt-*` 폴더를 지우면 끝. `node test/run.js`도 `tools/yt/install_skills.sh`도 이 폴더를 읽지 않는다
(`install_skills.sh`는 `yt-*`만 복사한다).
