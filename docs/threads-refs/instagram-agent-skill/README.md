# instagram-agent-skill 참고 JSON 3종 — 뮤원 릴스 훅 점수화 · 휴머나이저 검수

> 2026-12-26 이식. **파일 단위 참고 자료**로만 가져왔고 스킬 설치는 아니다.
> 파이썬 도구(`hookscore.py`·`humanize.py`·`detect.py` 등)와 `SKILL.md`·설치 파일은 넣지 않았다. 자동 게시 없음.

## 1. 무엇이 들어 있나

| 파일 | 원본 경로 | 내용 |
|---|---|---|
| `hooks.json` | `skills/ig-reel/hooks.json` | 릴스 훅 공식 26개(템플릿·예시·온스크린 문구·용도·실패 패턴·분류 정규식) + 훅 규칙 6개 + 분류 순서 `classify_order` |
| `slop.json` | `skills/ig-human/slop.json` | AI 말투 목록: 안 보이는 문자 18종 · 문장부호 11종 · 단어 96 · 표현 58 · 구조적 패턴 16 |
| `rubric.json` | `skills/ig-profile/rubric.json` | 인스타 프로필 100점 채점표 12항목(배점 · 만점 기준 · 흔한 실패) |

- 출처: <https://github.com/Jakeschincariol/instagram-agent-skill> (MIT, © 2026 Jake Schincariol)
- 가져온 커밋: `d03c56bb598be770c60b201f94237e5d1a4268a6` (2026-09-13, `main` 최신)
  - blob 해시: `hooks.json` `922884029dbd0c885cb7f8e90b885d2e03215a01` · `slop.json` `c691191a98892c19cd5fb69aa7fbbf861ff0853e` · `rubric.json` `e920392932fd7eea893f433d140d9dbf3873ba01` — 원본과 바이트 단위로 같다(수정 없음).
- 2026-12-26 확인: upstream 최신 커밋이 2026-09-13이고 그 뒤 갱신 · 릴리스가 없다. 참고 자료로만 쓰고 자동으로 의존하지 않는다.

## 2. 보안 점검 (2026-12-26, 세 파일 직접 열어 확인)

- **순수 데이터**: 문자열 · 숫자 · 목록뿐. 코드 실행, 파일 접근, 네트워크 호출이 없다.
- URL 0건 · HTML/스크립트 태그 0건 · 셸 명령 0건 · "이전 지시 무시" 류 프롬프트 인젝션 문구 0건.
- `match` · `regex` 값은 훅 공식 분류 · 문장 패턴을 찾는 **정규식 문자열**이지 실행 코드가 아니다.
- `slop.json`의 `invisible` 목록은 "지워야 할 보이지 않는 문자 코드"를 적어 둔 표다(파일에 그 문자가 숨어 있는 것이 아님 — 눈에 안 보이는 유니코드 문자 0개).
- `python3 -m json.tool` 3개 모두 통과.

## 3. 뮤원 릴스 — 26훅 3안 → 점수화 → 1안 채택

1. **공식 3개 고르기** — 아이디어 하나를 `hooks.json`의 `hooks[]`에 대보고, `id` · `name` · `template`이 맞는 **서로 다른 공식 3개**를 고른다(같은 공식을 세 번 고쳐 쓰는 것이 아님).
2. **말하는 훅과 화면 훅을 따로** — `template`으로 말하는 첫 문장을, `on_screen`처럼 **6단어 이하**의 화면 문구를 따로 쓴다. `trap`은 그 공식이 망하는 방식이니 피한다.
3. **점수표(5항목, 원본 `hookscore.py`와 같은 기준)** — 항목마다 0~100, 높을수록 좋다.
   - `LENGTH` — 5~12단어 만점(60자 넘으면 -12). 약 2초 안에 말하는 길이.
   - `SPECIFICITY` — 숫자 · 금액 · % · 고유명사 · "스무 명" 같은 말로 하는 숫자. 없으면 15점.
   - `STAKES` — 손실 · 비용 · 금지 · 실수 · 반전 단어(예: stop, never, wrong, lost, cost, mistake). 없으면 20점, 1개 70점, 2개 이상 100점.
   - `FRONTLOAD` — 핵심 단어가 앞 3단어 안(100) · 4~6번째(70) · 7번째 이후(40). "so · hey · today · in this · basically" 같은 약한 오프너는 -30.
   - `ADDRESS` — you/your(100) · 명령형 시작(90) · 1인칭(70) · 3인칭(35).
   - 종합 = 평균×0.6 + **가장 약한 항목**×0.4 − 딜브레이커×15.
     **STRONG** = 70 이상 + 모든 항목 55 이상 + 딜브레이커 0 / **OK** = 50 이상 / 그 아래는 WEAK.
4. **딜브레이커 5개(있으면 그 훅은 버린다)** — "stop scrolling" 시작 · "in this video / I'm going to show you" 예고 · 인사(hey/hi/welcome) · 해시태그 · 이모지.
5. **1등 채택** — 1등이 50 미만이면 그 아이디어로 훅이 아직 안 나온 것 → 다시 쓴다. 70 이상이면 그 문장으로 대본 · 온스크린 · 비트시트를 쓴다.
6. **`match` 정규식** — 세상에 나온 훅을 26개 공식 이름으로 분류할 때 `classify_order` 순서(가장 구체적인 것 먼저, 대소문자 무시)로 본다. 실제 훅의 약 절반(49%)만 분류되고 나머지는 "공식 없음"이 정답 — 억지로 맞추지 않는다.

**정직한 한계**: 원저자가 쇼츠 훅 74개로 재 보니 "나쁜 훅 거르기"는 AUC 0.83이지만, "잘 쓴 크리에이터의 히트/미스 가르기"는 AUC 0.56(동전 던지기 수준)이었다. **약한 훅을 거르는 체크리스트**로만 쓰고, 운은 레이 님의 잔존율 그래프로 판단한다.

**한국어 적용**: 공식 · 점수표는 영어 문장 기준이다. 한국어 대본은 `template`의 **뜻**만 가져와 짧은 구어체로 다시 쓰고, 점수는 기계적으로 매기지 말고 "5~12단어 · 구체 숫자 · 앞에 핵심 · 시청자 지목 · 손실/반전 · 딜브레이커 0" 체크리스트로 본다. 숫자를 지어내지 않는다 — 없으면 `{{숫자}}`로 두고 확인받는다.

## 4. 휴머나이저 검수 — 대본 · 캡션 올리기 전 한 번

`slop.json` 5묶음을 그대로 적용한다.

| 묶음 | 내용 | 처리 |
|---|---|---|
| `invisible` (18) | 제로폭 공백 · 조이너 · 소프트 하이픈 · BOM · 태그 문자 등 | 지운다 |
| `typographic` (11) | em dash(—)→`, ` · 곱은따옴표→직은따옴표 · …→... · ·→- 등 | 바꾼다 |
| `words` (96) · `phrases` (58) | delve · leverage · seamless… / "stop scrolling" · "follow for more" · "in today's video"… | `replace`로 바꾸거나 지운다 |
| `structures` (16) | "It's not just X, it's Y" · 3연속 나열 · 한 단어 수사 의문문 · 이모지 불릿 · 대문자 3연속 · 해시태그 5개 이상 등 | **고치지 않고 표시만** — 사람이 직접 다시 쓴다 |

- `detect` 5검사(원본 `detect.py` 기준): BURSTINESS(문장 길이 변화) · SPECIFICITY(숫자 · 고유명사) · SLOP DENSITY · FINGERPRINT(안 보이는 문자 · em dash · 곱은따옴표) · VOICE(축약형 · 인칭 · 구조적 tell). 종합 = 평균×0.6 + 최약×0.4, **PASS = 70 이상 + 모든 검사 55 이상**. 이 점수는 로컬 휴리스틱이며 GPTZero 같은 탐지기 판정이 아니다 — "탐지 안 된다"고 말하지 않는다.
- **검수 순서**: 초안 → 자동 치환(invisible · typographic · words · phrases) → `structures` 표시된 줄 손으로 고치기 → 다시 점수 확인(보통 2회) → 2회 안에 안 되면 문장을 새로 쓴다.
- **레이 님 기준과 겹치는 것**(2026-12-24): 정지 슬라이드 · 무음 금지, 첫 1~2초 후킹, 구어체 2줄 호흡. 금지 문구 「베타」 · 「오픈 베타」 · 「1월 31일까지」와 확정 전 요금 · 기간 문구는 이 JSON에 없으니 별도로 한 번 더 훑는다.
- **한국어 주의**: `words` · `phrases`는 **영어** 어휘다. 한국어 대본 · 캡션에는 ① invisible · typographic 정리 ② `structures`의 한국어 대응("X가 아니라 Y예요", "단순한 X가 아니에요", "이 영상에서 보여드릴게요", 이모지 불릿, 해시태그 5개 이상, "팔로우 부탁") ③ 금지 문구 3종만 적용한다. 영어 자막 · 영어 캡션이 붙을 때만 영어 목록을 그대로 쓴다.
- **검수표 한 줄 추가 제안**: `휴머나이저 검수: em dash 0 · 안 보이는 문자 0 · 금지 문구 0 · 구조적 tell 수동 수정 완료`

## 5. rubric.json — 프로필 100점표 (함께 둔 이유)

릴스가 아니라 **프로필 점검**용이다. 12항목 100점: name_field 12 · bio_first_line 12 · pinned_three 10 · recent_activity 10 · bio_body 8 · link 8 · highlights 8 · grid_legibility 8 · photo 6 · handle 6 · category_contact 6 · story_presence 6. 항목마다 `full_marks`(만점 기준)와 `common_fail`(흔한 실패)이 있어, 프로필을 볼 때 항목별로 근거 한 줄을 붙여 정직하게 채점하는 데만 쓴다(관대하게 주면 소용없다 — 원문 note). 인스타에 로그인하거나 대신 고치지 않는다.

## 6. 라이선스 고지 (MIT)

```
MIT License

Copyright (c) 2026 Jake Schincariol

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- 이 폴더의 JSON 3개는 원본 그대로(수정 없음)이며, 위 MIT 고지를 함께 둔다.
- 위 고지 블록 밖의 설명 · README는 이 저장소가 새로 썼다.

## 7. 갱신 방법

`gh api repos/Jakeschincariol/instagram-agent-skill/commits/main --jq .sha` 로 최신 커밋을 확인 → 바뀌었으면 `skills/ig-reel/hooks.json` · `skills/ig-human/slop.json` · `skills/ig-profile/rubric.json` 세 파일만 다시 받아 blob 해시를 대조하고, 이 문서의 커밋 SHA · 날짜를 함께 고친다. 파이썬 도구 · 스킬 설치는 하지 않는다.
