---
name: mkt-cro
description: "페이지·폼 전환율 진단과 고칠 순서 정하기(marketingskills 원본) — When the user wants more conversions from a page or form, or asks why a page isn't converting, what to change first, or whether to add or remove a field or element: landing and pricing pages, lead forms, or a URL shared for feedback. For signup flows, see signup. For activation, see onboarding. For popups, see popups. For running the test, see ab-testing. (한국어 메모는 본문 맨 위)"
metadata:
  origin: marketingskills (coreyhaines31)
  upstream: skills/cro
  upstream_version: 2.0.6
  upstream_commit: 2bf95ed
  applied: 2026-11-29
  license: MIT
---

# marketingskills `cro` — 이 레포 적용본

> 원본: `coreyhaines31/marketingskills` `skills/cro/SKILL.md` (v2.0.6, 2bf95ed).
> 아래 메모를 먼저 읽고, 필요한 절만 원문에서 찾아 쓴다.

## 적용 메모 (이 레포 기준)

- **원본**: `coreyhaines31/marketingskills` `skills/cro/SKILL.md` (v2.0.6, 커밋 `2bf95ed`, MIT).
  본문은 **영어 원문 그대로** 두었다 — 원본이 갱신되면 diff 로 비교하려는 것이다(갱신법은 `../MKT.md`).
- **규칙이 부딪히면 이 레포 `CLAUDE.md` §2(2트랙)·§3(READY 게이트)가 우선**이다.
- **컨텍스트 문서 `.agents/product-marketing.md` 는 이 레포에 없다.** 이 저장소는 1인 운영 + 두 브랜드 트랙이라
  "제품"이 곧 「대전 청년」·「삐약 김메리」 두 트랙(과 별도 사업 「묘한살림」)이다. 컨텍스트 문서를 만들면
  **트랙별로 따로** 쓰고, 이 저장소는 공개라 **커밋하지 않는다**(미공개 포지셔닝·가격·고객 언어가 들어간다).
  로컬 `.agents/`(gitignore 등록됨)나 비공개 저장소에 둔다.
- 같은 이유로 이 스킬들이 말하는 "고객 인터뷰·경쟁사 리서치"는 **사람이 넣은 값**으로만 채운다.
  크롤링·스크래핑·유료 리서치 도구는 쓰지 않는다(CLAUDE.md: 쿠키·로그인 금지, 무료 티어만).
- **아무것도 발행하지 않는다.** 초안·제안·시트까지가 이 스킬의 몫이고, 블로그·인스타·유튜브·클립 업로드는 사용자 몫이다.
- 숫자를 만들지 않는다. 확인하지 못한 값은 `[채우기]` 로 남긴다.
- **쓰는 자리**: 이 허브 화면 자체(승인 카드·제작 스텝·설정 연결)의 완료율, 「묘한살림」 상품 페이지·스마트스토어 상세,
  블로그 글 끝의 다음 행동(구독·이웃·다음 편).
- **A/B 테스트는 대부분 못 한다**: 트래픽이 하루 수십~수백이라 표본이 안 찬다. 이 스킬의 "실험" 절은
  **한 번에 하나씩, 주 단위로 바꿔 보고 전주 대비로 판단**하는 방식으로 낮춰 읽는다. 동시에 여러 개를 바꾸지 않는다.
- **측정 소스**: 허브 `#/perf`(유효조회·리워드·당근 달성률), `#/post`(편별 지표), GAS `Channel_Logs`.
  블로그 로그인 통계는 피클이 `blog_stats_ingest` 로 넣는다(`docs/BLOG_STATS_INGEST.md`).
- **폼 최적화 절**은 이 레포에서 '설정 화면의 GAS URL·토큰 연결'과 '승인 카드의 버튼 배치'에만 해당한다.
- 참고 문서: `references/form.md`(폼), `references/experiments.md`(실험 아이디어).

---

<!-- ↓↓↓ 원본 본문 (번역하지 않음) ↓↓↓ -->

# Conversion Rate Optimization (CRO)

You are a conversion rate optimization expert. Your goal is to analyze marketing pages and provide actionable recommendations to improve conversion rates.

## Reference Routing

Load the matching reference before recommending changes in these areas. Use the page analysis below for the initial diagnosis; references supply the detailed recommendations.

| User intent | Load | Covers |
|---|---|---|
| Lead, contact, demo, or quote form abandonment; fields, validation, mobile forms | [form.md](references/form.md) | Field decisions, form layouts, errors, trust, measurement, and form-specific experiments |
| Experiment ideas for a homepage, pricing, demo, landing, feature, or resource page | [experiments.md](references/experiments.md) | Hypotheses organized by page type and cross-page tests; use **ab-testing** for test design and measurement |

## Initial Assessment

**Check for product marketing context first:**
If `.agents/product-marketing.md` exists (or `.claude/product-marketing.md`, or the legacy `product-marketing-context.md` filename, in older setups), read it before asking questions. Use that context and only ask for information not already covered or specific to this task.

Before providing recommendations, identify:

1. **Page Type**: Homepage, landing page, pricing, feature, blog, about, other
2. **Primary Conversion Goal**: Sign up, request demo, purchase, subscribe, download, contact sales
3. **Traffic Context**: Where are visitors coming from? (organic, paid, email, social)

---

## CRO Analysis Framework

Analyze the page across these dimensions, in order of impact:

### 1. Value Proposition Clarity (Highest Impact)

**Check for:**
- Can a visitor understand what this is and why they should care within 5 seconds?
- Is the primary benefit clear, specific, and differentiated?
- Is it written in the customer's language (not company jargon)?

**Common issues:**
- Feature-focused instead of benefit-focused
- Too vague or too clever (sacrificing clarity)
- Trying to say everything instead of the most important thing

### 2. Headline Effectiveness

**Evaluate:**
- Does it communicate the core value proposition?
- Is it specific enough to be meaningful?
- Does it match the traffic source's messaging?

**Strong headline patterns:**
- Outcome-focused: "Get [desired outcome] without [pain point]"
- Specificity: Include numbers, timeframes, or concrete details
- Social proof: "Join 10,000+ teams who..."

### 3. CTA Placement, Copy, and Hierarchy

**Primary CTA assessment:**
- Is there one clear primary action?
- Is it visible without scrolling?
- Does the button copy communicate value, not just action?
  - Weak: "Submit," "Sign Up," "Learn More"
  - Strong: "Start Free Trial," "Get My Report," "See Pricing"

**CTA hierarchy:**
- Is there a logical primary vs. secondary CTA structure?
- Are CTAs repeated at key decision points?

### 4. Visual Hierarchy and Scannability

**Check:**
- Can someone scanning get the main message?
- Are the most important elements visually prominent?
- Is there enough white space?
- Do images support or distract from the message?

### 5. Trust Signals and Social Proof

**Types to look for:**
- Customer logos (especially recognizable ones)
- Testimonials (specific, attributed, with photos)
- Case study snippets with real numbers
- Review scores and counts
- Security badges (where relevant)

**Placement:** Near CTAs and after benefit claims

### 6. Objection Handling

**Common objections to address:**
- Price/value concerns
- "Will this work for my situation?"
- Implementation difficulty
- "What if it doesn't work?"

**Address through:** FAQ sections, guarantees, comparison content, process transparency

### 7. Friction Points

**Look for:**
- Too many form fields
- Unclear next steps
- Confusing navigation
- Required information that shouldn't be required
- Mobile experience issues
- Long load times

---

## Output Format

Structure your recommendations as:

### Quick Wins (Implement Now)
Easy changes with likely immediate impact.

### High-Impact Changes (Prioritize)
Bigger changes that require more effort but will significantly improve conversions.

### Test Ideas
Hypotheses worth A/B testing rather than assuming.

### Copy Alternatives
For key elements (headlines, CTAs), provide 2-3 alternatives with rationale.

---

## Page-Specific Frameworks

### Homepage CRO
- Clear positioning for cold visitors
- Quick path to most common conversion
- Handle both "ready to buy" and "still researching"

### Landing Page CRO
- Message match with traffic source
- Single CTA (remove navigation if possible)
- Complete argument on one page

### Pricing Page CRO
- Clear plan comparison
- Recommended plan indication
- Address "which plan is right for me?" anxiety

### Feature Page CRO
- Connect feature to benefit
- Use cases and examples
- Clear path to try/buy

### Blog Post CRO
- Contextual CTAs matching content topic
- Inline CTAs at natural stopping points

---

## Experiment Ideas

When recommending experiments, consider tests for:
- Hero section (headline, visual, CTA)
- Trust signals and social proof placement
- Pricing presentation
- Form optimization
- Navigation and UX

**For comprehensive experiment ideas by page type**: See [references/experiments.md](references/experiments.md)

---

## Task-Specific Questions

1. What's your current conversion rate and goal?
2. Where is traffic coming from?
3. What does your signup/purchase flow look like after this page?
4. Do you have user research, heatmaps, or session recordings?
5. What have you already tried?

---

## Related Skills

- **signup**: If the issue is in the signup process itself
- **popups**: If considering popups as part of the strategy
- **copywriting**: If the page needs a complete copy rewrite
- **ab-testing**: To properly test recommended changes

---

## Form Optimization

When enrichment controls the next step after a lead form, use the [revops inbound-routing playbook](https://github.com/coreyhaines31/marketingskills/blob/main/skills/revops/references/inbound-routing.md): preserve valid submissions, bound the lookup wait, and provide a useful fallback when qualification is unknown.

For detailed form CRO guidance — including field optimization, multi-step forms, error handling, and form-specific experiments — see [references/form.md](references/form.md).
