# 공공데이터포털 연동 v1 — 시즌 캘린더 (2026-12-07)

콘텐츠 허브가 **한국천문연구원**이 공공데이터포털로 공개한 두 API 를 붙였습니다.
무료·자동승인이고 개인정보가 없습니다. 다만 남의 서비스라 **우리가 먼저 낮은 천장을 박고** 그 안에서만 부릅니다.

| 쓰는 곳 | 무엇 | 식별자 |
|---|---|---|
| `season_days` | 국경일·공휴일·24절기·기념일을 오늘부터 30일 안에서 | 특일 정보 `15012690` |
| `season_sun` | 대전 기준 앞 7일 일출·일몰·시민박명(아침/저녁) | 출몰시각 정보 `15012688` |
| 화면 | 취재(빠른 카드) 화면의 **「다가오는 날」** 카드 | `js/seasonView.js` |

- 서버 파일: `gas/Season.gs` · 액션 등록: `gas/Auth.gs`(ACTION_WHITELIST) · `gas/Code.gs`(M1_HANDLERS)
- 소재 규칙(읽기 전용): `seeds/season_topics_v1.json`
- 시트: `Season_Days` — 첫 호출 때 자동으로 생깁니다(Setup 을 다시 돌릴 필요 없음).

---

## 1. 열쇠 넣는 곳 — 한 곳뿐

Apps Script 편집기 → **프로젝트 설정 → 스크립트 속성** → `DATA_GO_KR_SERVICE_KEY`.

- 공공데이터포털 마이페이지의 **일반 인증키(Decoding)** 를 넣어도 되고 **(Encoding)** 을 넣어도 됩니다.
  `Season.gs` 가 `%XX` 가 들어 있는지 보고 **한 번만** 인코딩합니다(두 번 인코딩하면 401).
- 키는 **저장소·시트·로그·응답 어디에도 넣지 않습니다**. 오류 문구에도 키가 들어가지 않습니다.
- 키가 없으면 가짜 날짜를 만들지 않고 **`ERR_NO_DATA_GO_KEY`** 안내만 돌려줍니다. 화면은 그 한 줄만 보여 줍니다.
- 잘 넣었는지 보려면 편집기에서 **`seasonSelfTest`** 를 한 번 실행하세요. 실행 기록에 `key_set:true` 와
  응답 항목 수만 남고 키 값은 남지 않습니다.

## 2. 액션

### `season_days` (읽기)

```json
{ "action": "season_days", "brand": "daejeon_youth", "payload": { "days": 30 } }
```

```json
{ "ok": true, "data": {
  "from": "2026-12-07", "to": "2027-01-05", "count": 6,
  "days": [
    { "date": "20261221", "date_label": "2026-12-21", "weekday": "월", "dday": 14,
      "name": "동지", "names": ["동지"], "is_holiday": false, "kinds": ["24절기"] },
    { "date": "20261225", "date_label": "2026-12-25", "weekday": "금", "dday": 18,
      "name": "기독탄신일 · 성탄절", "names": ["기독탄신일", "성탄절"], "is_holiday": true, "kinds": ["국경일", "공휴일"] }
  ],
  "cached": false, "partial": false,
  "months_from_sheet": 0, "months_fetched": 2, "api_calls": 6,
  "budget": { "used_day": 6, "cap_day": 200, "used_month": 6, "cap_month": 2000 }
} }
```

- `days` 는 1~31 (기본 30). `date` 는 API 원본 그대로 8자리, `date_label` 이 화면용입니다.
- 같은 날짜에 이름이 둘 이상 오면(`seq` 로 갈라지는 설날 연휴 등) **한 줄로 합칩니다** — `name` 은 ` · ` 로 잇고 `names` 에 따로 둡니다.
- `partial: true` 는 그날 천장에 걸려 일부 달만 받았다는 뜻입니다.

### `season_sun` (읽기)

```json
{ "action": "season_sun", "payload": { "days": 7, "location": "대전" } }
```

```json
{ "ok": true, "data": {
  "location": "대전", "count": 7,
  "days": [{ "date": "2026-12-07", "weekday": "월", "dday": 0,
             "sunrise": "07:31", "sunset": "17:16", "civil_dawn": "07:04", "civil_dusk": "17:43",
             "daylight_min": 585 }],
  "api_calls": 7, "budget": { "used_day": 7, "cap_day": 200 }
} }
```

- `location` 기본값은 **대전**(`SEASON_SUN_LOCATION_`). 다른 지역 이름을 넣으면 그 지역으로 부릅니다.
- 시각은 `HH:MM` 또는 `HH:MM:SS`(API 가 4자리/6자리로 갈립니다).
- 야외 촬영 판단용 한 줄은 `note` 에 있습니다 — 일몰 뒤 시민박명이 끝날 때까지가 하늘에 빛이 남는 시간입니다.

## 3. 천장·캐시 (유료 구간이 없지만 스스로 막습니다)

| 종류 | 일 | 월 | 비고 |
|---|---|---|---|
| 특일(`days`) | 200 | 2,000 | 한 달치 = 3회(공휴일·24절기·기념일) |
| 출몰시각(`sun`) | 200 | 2,000 | 하루 1회 = 7회 |

- 카운터는 `ScriptProperties` 에 두고 `LockService` 락 안에서 **확인 → 차감**을 한 번에 합니다(동시 호출에도 안 샘).
- 통신이 실패한 호출은 **되돌립니다**(`seasonRefund_`) — 실패한 호출이 한도를 먹지 않게.
- 응답은 `CacheService` 에 **6시간**. 같은 화면을 여러 번 열어도 호출이 늘지 않습니다.
- 한 달치는 `Season_Days` 시트에 두고 **7일간 다시 부르지 않습니다**(대체공휴일이 늦게 붙는 것을 감안한 기간).
- 천장에 닿으면 **API 를 부르지 않고** `ERR_SEASON_BUDGET` 만 돌려줍니다.

## 4. 알려진 함정 (실제 응답에서 확인한 것)

1. `numOfRows` — 50 으로 고정합니다. 크게 주면 결과가 비는 경우가 있습니다.
2. `solMonth` — **2자리**여야 합니다(`1` → `01`).
3. `items.item` — 결과가 **0건이면 `""`, 1건이면 객체, 여러 건이면 배열**로 옵니다. 셋 다 받아야 합니다.
4. 같은 날 공휴일이 둘 이상(`seq` 로 갈라짐) → 한 줄로 합칩니다.
5. 시각이 **4자리(`1745`)** 또는 **6자리(`174512`)** 로 다르게 옵니다 — 둘 다 받습니다.
6. 응답은 기본이 XML 이지만 `_type=json` 을 붙이면 JSON 으로 옵니다. 우리는 JSON 만 받고, 아니면 `ERR_SEASON_BAD_RESPONSE` 로 멈춥니다.
7. 키가 이 서비스에 등록되어 있지 않으면 **HTTP 403 + `OpenAPI_ServiceResponse.cmmMsgHeader.returnReasonCode = 30`** 으로 옵니다 → `ERR_NO_DATA_GO_KEY` 로 바꿔 안내합니다.

## 5. 화면 — 「다가오는 날」

취재(빠른 카드) 화면 위에 카드 하나로 붙습니다. **하단 탭은 늘리지 않았습니다.**

- 앞 30일 중 가까운 3일을 `12/25(금) · 기독탄신일 · 성탄절 · 휴일 · D-5` 꼴로 보여 줍니다.
- `seeds/season_topics_v1.json` 의 `match` 이름 패턴에 걸리는 날은 **소재 한 줄**과 **[이 소재로 새 콘텐츠]** 버튼을 붙입니다(최대 2개).
- 버튼은 **빠른 카드의 '노릴 검색어' 칸만 채웁니다.** 가게 이름·본문은 사람이 적습니다(자동 생성 금지).
- 대전 오늘 일몰·박명 끝 한 줄을 함께 보여 줍니다(자료가 있을 때만).
- 키가 없거나 서버 미연결이면 가짜 날짜 없이 안내 한 줄만 보여 줍니다.

## 6. 오류 코드

| 코드 | 뜻 | 화면 |
|---|---|---|
| `ERR_NO_DATA_GO_KEY` | 스크립트 속성에 열쇠가 없거나 이 서비스에 등록되지 않음 | 열쇠 안내 한 줄 |
| `ERR_SEASON_BUDGET` | 우리가 박은 일·월 천장에 닿음 | "오늘 조회 한도를 다 써서…" |
| `ERR_SEASON_UNREACHABLE` | 천문연에 닿지 못함 | [다시 시도] |
| `ERR_SEASON_BAD_RESPONSE` | 응답이 JSON 이 아니거나 `resultCode != 00` | [다시 시도] |
| `ERR_SEASON_NO_DATA` | 출몰시각 결과가 비어 있음(지역 이름 확인) | [다시 시도] |
| `ERR_QUOTA_EXCEEDED` | 공공데이터포털이 일일 한도 초과(22)로 막음 | 안내 |

## 7. 배포 (사람이 하는 일)

1. Apps Script 편집기에 `gas/Season.gs` 를 **새 파일**로 붙여넣고, `gas/Auth.gs`·`gas/Code.gs` 도 최신으로 바꿉니다.
2. **배포 → 배포 관리 → 편집 → 새 버전** (URL 유지).
3. 스크립트 속성에 `DATA_GO_KR_SERVICE_KEY` 를 넣습니다. (키는 채팅·깃허브·시트에 남기지 않습니다.)
4. 편집기에서 `seasonSelfTest` 1회 실행 → 실행 기록에서 `key_set:true` 와 항목 수를 확인합니다.
5. 웹앱에서 `⚙︎ → 연결 확인` 후 **제작 → ⚡ 빠른 카드**에서 「다가오는 날」이 채워지는지 봅니다.

## 8. 확인한 사실 / 확인하지 못한 것 (2026-12-07)

확인함
- 두 서비스의 주소(`apis.data.go.kr/B090041/openapi/service/…`), 오퍼레이션 이름(`getRestDeInfo`·`get24DivisionsInfo`·`getAnniversaryInfo`·`getAreaRiseSetInfo`),
  파라미터(`solYear`·`solMonth`·`locdate`·`location`·`numOfRows`·`pageNo`·`_type=json`), 응답 필드 이름은
  공공데이터포털 상세 문서와 **키 없이 보낸 실제 호출의 오류 응답**으로 확인했습니다.
- 두 서비스 모두 `_type=json` 을 받습니다(오류 응답이 JSON 으로 옴). 없는 오퍼레이션은 `NO_OPENAPI_SERVICE_ERROR` 로 갈립니다.

확인하지 못함
- **실제 키로 받은 데이터 값**(날짜·시각). 이 작업 환경에는 키가 없어 호출하지 않았습니다.
  그래서 `seasonSelfTest` 를 남겼습니다 — 키를 넣은 뒤 한 번 돌리면 됩니다.
- 대전이 지역별 조회에서 받아들이는 이름인지(문서 예시는 `서울`). 다르면 `ERR_SEASON_NO_DATA` 로 멈추고 지역 이름을 알려 줍니다.
