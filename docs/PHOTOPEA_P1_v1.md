# 포토피아로 열기 (Photopea P1) — v1

작성 2026-11-29 · 레이 님 지시 "니가 알아서 잘 개선해놔. 모르는 건 찾고" · 코드 `js/photopeaLink.js`
관련: `work/gemini-cli-ai-plus-design-20261129.md` §5 (Photopea 설계), `docs/IG_CARD_NEWS_v1.md`(카드뉴스 초안), `js/studioCanvas.js`(카드 그리기)

---

## 1. 무엇이 달라졌나

허브의 카드뉴스 초안 화면(승인 탭)과 제작 스튜디오 피드 카드에 **[포토피아로 열기]** 링크가 붙었습니다.

- 누르면 Photopea 가 **새 탭**에서 열리고, 그 안에 **그 카드의 규격(1080×1350 등)에 맞는 새 문서**가 만들어집니다.
- 초안 글자(윗줄·제목·본문·출처·브랜드·워터마크)가 **각각 글자 레이어**로 들어 있습니다. 레이어 이름이 `제목`·`본문` 이라 바로 골라 고칠 수 있습니다.
- 사진 자리(브랜드 패널 색 사각형)와 포인트 선이 미리 깔려 있어, 사진만 얹고 글자만 고쳐 저장하면 됩니다.
- 저장은 Photopea 안에서 **파일 → 다른 이름으로 저장**(PSD/PNG)으로 직접 합니다. 허브로 자동 저장하지 않습니다(§5).

**비용 0원.** Photopea 공식 문서: "Usage of Photopea API is completely free." 키·결제·서버 없음.

---

## 2. 왜 "빈 캔버스 + 글자 레이어"인가 (PSD 템플릿이 아니라)

- 레이 님은 **쓰던 PSD 템플릿이 없다**고 확정했습니다(2026-11-29). 그래서 "드라이브의 내 PSD 를 연다" 방식은 쓸 수 없습니다.
- 카드뉴스 PNG 는 이미 허브가 canvas 로 그리고 있습니다(`js/studioCanvas.js` · `js/cardExport.js`). Photopea 는 그 위에 **손으로 고치고 싶을 때**의 보완재입니다.
- 그래서 P1 은 "허브 초안 → Photopea 새 문서" 한 방향만 합니다. 템플릿 파일을 저장소에 두지 않으므로(공개 저장소에 사업자 정보가 든 PSD 금지) 개인정보 문제도 없습니다.

---

## 3. 공식 URL API — 실측한 사실과 함정

근거: <https://www.photopea.com/api/> · <https://www.photopea.com/learn/scripts> · 2026-11-29 직접 열어 확인

| 사실 | 확인 방법 |
|---|---|
| `https://www.photopea.com/#<encodeURIComponent(JSON)>` 의 JSON 안 `script` 가 실행된다 | 브라우저에서 직접 열어 문서명 확인 |
| **`files` 가 없어도 스크립트는 돈다** → `app.documents.add(w,h,72,이름)` 로 빈 캔버스 생성 | `OK-1080x1350.psd` 문서가 만들어짐 |
| 스크립트는 Photoshop 스크립팅과 같은 모양: `artLayers.add()` · `LayerKind.TEXT` · `textItem.contents/size/color/font/position` · `selection.select()/fill()` | 4개 글자 레이어가 화면에 그려짐 |
| **함정 1**: `textItem.font` 만 지정하면 Photopea 가 폰트를 아직 안 받아 **한글이 □(네모)로 나온다** | 실제로 □ 로 나옴 |
| 해결: `resources` 에 폰트 파일을 넣어 미리 받게 하고, 그 뒤 PostScript 이름을 지정한다 | `NotoSansKRRegular` · `NotoSansKRBold` · `NanumGothic` 3종이 정상 렌더 |
| 폰트 파일은 Photopea 자기 서버에 있다(`rsrc/fonts/gf/NotoSansKRThin-Thin.otf`, `rsrc/fonts/fs/NanumGothic.otf`) — 같은 출처라 CORS 문제 없음 | HTTP 200 · 실제 표시 확인 |
| **함정 2**: URL 길이. 한글 한 글자가 URL 에서 9자로 늘어 카드 한 장이 약 3,400자 | 링크 길이 측정 |

그래서 코드는 이렇게 지킵니다.

- `PHOTOPEA_RESOURCES` — 한국어 폰트 2개 URL 을 항상 함께 넘깁니다.
- `PHOTOPEA_MAX_URL = 8000` — 넘으면 **뒤 카드부터** 빼고, 몇 장을 뺐는지 화면이 말합니다(`photopeaPlan().note`).
- 카드 화면에는 **카드마다 [포토피아]** 링크가 따로 있어, 여러 장이 필요하면 한 장씩 열면 됩니다. [포토피아로 열기]는 "상한 안에 들어가는 만큼"을 한 번에 엽니다.

---

## 4. 규격·브랜드 프리셋

| 규격 id | 크기 | 쓰는 곳 |
|---|---|---|
| `4:5` | 1080×1350 | 인스타 피드 카드뉴스(기본) |
| `3:4` | 1080×1440 | 세로로 길게 |
| `9:16` | 1080×1920 | 쇼츠·릴스·클립 첫 장(숏폼 썸네일) |
| `1.91:1` | 1200×630 | 블로그·카페 대표 이미지 |

브랜드 색은 `js/studioCanvas.js` 의 `CARD_THEME` 과 **같은 값**입니다(대전 청년 / 삐약 김메리). 시험이 두 표가 같은지 대조합니다.

레이어 구성(좌표는 규격별로 `PHOTOPEA_PRESETS` 에 적혀 있음):

1. `배경` — 브랜드 배경색
2. `사진 자리` — 브랜드 패널색 사각형(여기에 사진을 얹음)
3. `포인트 선` — 브랜드 강조색 짧은 선
4. `윗줄` — kicker(있을 때만)
5. `제목` — 초안 headline, 규격별 최대 3줄로 접음
6. `본문` — 초안 body(있을 때만)
7. `출처` — source(있을 때만)
8. `브랜드` — 브랜드 이름
9. `워터마크` — 카드 트랙의 계정 `@daejeon_daily`(대전 청년) · `@m2ow.mari`(삐약 김메리) 45% (끌 수 있음)

글자 접기는 캔버스를 못 재는 곳에서 하므로 **어림값**(한글 1em · 라틴 0.55em · 띄어쓰기 0.28em)으로 줄을 나눕니다. 넘치면 마지막 줄을 `…` 로 줄이고 화면이 그 사실을 알립니다. 정확한 조판은 Photopea 에서 손으로 맞추는 전제입니다.

---

## 5. 안 하는 것 (일부러)

- **자동 저장(server 파라미터)**: Photopea 의 `server` 저장은 GAS `doPost` 로 받을 수 없는 형식(2000바이트 JSON + 바이너리)입니다. P1 은 "내려받아 직접 올리기"로 끝냅니다. 노트북 자동화(P3)는 Photopea UI 가 바뀌면 조용히 깨지는 종류라 별도 오더로 미룹니다.
- **허브 안 iframe 미리보기(P2)**: CSP `default-src 'self'` 를 열어야 하고(`frame-src https://www.photopea.com`), 폰에서 무겁습니다. 필요해질 때 별도 오더로.
- **PSD 를 저장소·공개 드라이브에 두기**: 템플릿에 사업자 정보가 들어갈 수 있어 공개 저장소에는 넣지 않습니다.
- **유료 기능**: Photopea Distributor(광고 제거·화이트라벨)는 유료입니다. 쓰지 않습니다. 무료 모드에는 광고가 보입니다.

---

## 6. 한계·알아 둘 것

- Photopea 는 **브라우저 앱**입니다. 노트북·폰에서 열리지만 첫 로딩이 무겁고(수 MB), 광고 팝업이 뜰 수 있습니다(무료 모드).
- 폰트는 Photopea 가 가진 한국어 폰트 2종만 씁니다. 허브의 Pretendard 와 모양이 조금 다릅니다(waff2 만 저장소에 있어 Photopea 가 못 읽음 — Photopea 는 WOFF2 미지원).
- 링크가 길어 메신저로 공유하면 잘릴 수 있습니다. 공유용이 아니라 **그 자리에서 누르는** 링크입니다.
- Photopea 스크립트 API 는 "early stages of development" 라고 공식 문서가 밝히고 있습니다. 그래서 모든 단계를 `try` 로 감쌌고, 하나가 막혀도 문서와 나머지 레이어는 열립니다.

---

## 7. 시험

`node test/run.js` 의 `[19] 포토피아 열기 링크` 절이 다음을 봅니다.

- 규격·브랜드 값이 `studioCanvas.js` 와 같은지
- 글자 접기(줄바꿈·자르기·원래 줄바꿈 보존)
- 레이어 목록(이름·자리·워터마크·빈 본문 처리)
- 링크 구조(hash → JSON → `resources` + `script`, 1080×1350 문서 생성, 카드 글자 포함)
- **모형 Photopea**(`vm` 샌드박스의 `app`/`SolidColor`/`LayerKind`/`Justification`)에서 스크립트를 실제로 실행해 문서·레이어·색·불투명도 확인
- 링크 길이 상한과 "뺀 장수 안내"
- 화면 배선(승인 탭·스튜디오, `target=_blank` + `noopener`, 잘렸을 때 알림)
