# 검증 상세 규칙

> 2026-12-22 `CLAUDE.md` 에서 옮겼다(절 번호는 그때 것). 새 규칙과 결정(날짜·이유)은 여기에 적는다.

## 8. 검증

- **자동 시험(2026-12 기준)**: `node test/run.js` · `node gas/test/run.js` · `node tools/analytics/test/run.js` 세 개가 전부 통과해야 한다(CI `.github/workflows/test.yml` 도 같은 세 개). 푸시 전에 직접 돌린다. 윈도우(CRLF 체크아웃)에서도 돌아가야 한다.

- 시드·렌더러: `python3 tools/render_series_pack.py --out /tmp/check.md`가 오류 없이 끝나고, 10편이 모두 나오는지 확인. JSON 문법은 `python3 -m json.tool seeds/series_pack_2026w47.json`.
- 프론트: 실제 GAS 연결 상태에서 보드·승인·검수·취재·`#/series`를 폰 폭(360·390)과 PC 폭(1400)으로 직접 눌러 본다. 콘솔 오류 0건.
- PWA: `manifest.webmanifest`·`icons/icon-192.png`(192×192)·`icons/icon-512.png`(512×512) 존재, `index.html` head에 manifest/icon/apple-touch-icon/mobile-web-app-capable. **Service Worker는 넣지 않는다**(캐시 꼬임).
- GAS: Apps Script 편집기에서 저장(문법) → `health` 1회 호출 응답 확인. 실제 시트에 붙이기 전에는 **새 버전 배포를 하지 않는다**(라이브 앱이 깨진다).
- 확인하지 못한 것은 보고에 그대로 적는다("화면은 봤지만 실제 GAS 저장은 확인 못 함" 등).
