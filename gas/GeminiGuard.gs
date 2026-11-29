/**
 * gas/GeminiGuard.gs — 무료 티어 Gemini 호출 공통 가드 (2026-11-29)
 * ============================================================================
 * [왜 이 파일이 생겼나]
 * 무료 GEMINI_API_KEY 를 쓰는 곳이 둘(AiBrief.gs 야간 요약 · IgCardDraft.gs 카드뉴스 초안)인데,
 * 모델 허용목록·429 처리·호출 간격이 파일마다 따로 박혀 있었다. 그 결과:
 *  · 카드 초안이 분당 한도(RPM)에 한 번 걸리면 GEMINI_EXHAUSTED_<날짜> 플래그가 서고,
 *    같은 날 야간 요약까지 통째로 멈췄다(플래그를 지울 방법도 없었다).
 *  · 무료 키로는 쓸 수 없는 유료 전용 모델 이름이 어느 한쪽 허용목록에 실수로 들어가도
 *    막아 주는 곳이 없었다.
 * 이 파일은 그 셋을 한 곳에 모은다. 돈이 나가는 방향의 결정(유료 전환·결제 연결)은
 * 여전히 사람이 하고, 코드는 '무료 티어 밖으로 나가지 않는다'만 보장한다.
 *
 * [무료 티어 기준 — 2026-11-29 확인]
 *  · Google AI Plus 구독은 웹앱(Flow 등) 혜택이고 API 크레딧이 아니다. 그래서 이 키는
 *    일반 무료 티어와 같은 취급이고, AI Plus 를 켜도 API 한도는 늘지 않는다.
 *  · 결제수단을 연결하지 않은 프로젝트의 키는 한도를 넘으면 과금 없이 429 로 끝난다.
 *    → 결제 미연결을 유지하는 것이 0원 가드의 핵심이다(이 파일은 결제 상태를 바꾸지 않는다).
 *  · 무료 티어 모델: gemini-4-hydrogen · gemini-3.8-flash. Neon/Carbon/Argon·Genie 4 등은
 *    유료 티어 전용이라 부르면 404/403 이고, 쓸 수 있다 해도 결제가 붙어 있어야 한다.
 * ============================================================================
 */

/** 무료 티어에서 부를 수 있는 모델만. 여기 없는 이름은 어떤 경로로도 통과시키지 않는다. */
const GEMINI_FREE_TIER_MODELS_ = ['gemini-4-hydrogen', 'gemini-3.8-flash'];

/** 유료 티어 전용(결제 연결 필요) 모델 — 허용목록과 별개로 '왜 안 되는지'를 남기려고 둔다. */
const GEMINI_PAID_ONLY_MODELS_ = [
  'gemini-4-neon', 'gemini-4-carbon', 'gemini-4-argon',
  'genie-4', 'nano-banana-2.1', 'lyria-3.5', 'imagen-4', 'veo-3'
];

/** 무료 티어 분당 한도(RPM 10 안팎)에 스스로 걸리지 않도록 두 호출 사이 최소 간격. */
const GEMINI_MIN_GAP_MS_ = 6000;
const GEMINI_LAST_CALL_KEY_ = 'GEMINI_LAST_CALL_MS';

/**
 * 모델 정책 — 무료 티어 허용목록에 있을 때만 통과한다.
 * @return {{ok:boolean, model:string, code:string, message:string, paid_only:boolean}}
 */
function geminiModelPolicy_(model) {
  const name = String(model || '').trim();
  if (GEMINI_FREE_TIER_MODELS_.indexOf(name) >= 0) {
    return { ok: true, model: name, code: '', message: '', paid_only: false };
  }
  const paidOnly = GEMINI_PAID_ONLY_MODELS_.indexOf(name) >= 0;
  return {
    ok: false,
    model: name,
    code: 'ERR_MODEL_NOT_ALLOWED',
    message: paidOnly
      ? '유료 티어 전용 모델이라 무료 키로는 쓸 수 없습니다.'
      : '허용되지 않은 Gemini 모델입니다.',
    paid_only: paidOnly
  };
}

/**
 * 429 응답이 '오늘 다 씀(DAILY)' 인지 '잠깐 몰려서(RATE)' 인지 가른다.
 *  · DAILY 만 당일 잠금 플래그를 세운다 — 분당 한도 한 번에 하루치 일을 통째로 막지 않기 위해서다.
 *  · 어느 쪽인지 알 수 없으면 DAILY 로 본다(예전 동작 유지·할당량을 태우지 않는 쪽).
 * @param {string} bodyText 429 응답 본문(JSON)
 */
function geminiClassify429_(bodyText) {
  const out = { kind: 'DAILY', retryDelaySec: 0, quotaId: '' };
  let obj = null;
  try { obj = JSON.parse(String(bodyText || '')); } catch (err) { obj = null; }
  const errObj = (obj && obj.error) || {};
  const details = Array.isArray(errObj.details) ? errObj.details : [];
  const quotaIds = [];
  let delay = 0;
  for (let i = 0; i < details.length; i++) {
    const d = details[i] || {};
    const violations = Array.isArray(d.violations) ? d.violations : [];
    for (let v = 0; v < violations.length; v++) {
      const qid = String((violations[v] && (violations[v].quotaId || violations[v].quotaMetric)) || '');
      if (qid) quotaIds.push(qid);
    }
    const rd = String(d.retryDelay || '');
    const m = rd.match(/^(\d+(?:\.\d+)?)s$/);
    if (m) delay = Math.max(delay, Math.ceil(Number(m[1])));
  }
  out.retryDelaySec = delay;
  out.quotaId = quotaIds.join(',');
  if (quotaIds.length) {
    const joined = quotaIds.join(' ').toLowerCase();
    if (/perday|per_day|daily/.test(joined)) { out.kind = 'DAILY'; return out; }
    if (/perminute|per_minute|persecond|per_second/.test(joined)) { out.kind = 'RATE'; return out; }
    out.kind = 'DAILY';          // 모르는 quotaId 는 할당량을 태우지 않는 쪽으로
    return out;
  }
  // quota 상세가 없고 '잠시 뒤 다시' 안내만 있으면 분당 한도로 본다.
  if (delay > 0 && delay <= 120) out.kind = 'RATE';
  return out;
}

/**
 * 두 Gemini 호출 사이를 최소 간격만큼 띄운다(무료 티어 RPM 보호).
 * 마지막 호출 시각은 스크립트 속성에 남겨 두 파일·두 트리거가 같은 값을 본다.
 * @return {number} 실제로 기다린 밀리초
 */
function geminiThrottle_(props) {
  const store = props || PropertiesService.getScriptProperties();
  const gap = (Number(store.getProperty('GEMINI_MIN_GAP_MS')) || GEMINI_MIN_GAP_MS_);
  const last = Number(store.getProperty(GEMINI_LAST_CALL_KEY_) || 0);
  const now = nowMs_();
  let waited = 0;
  if (last > 0 && now - last < gap) {
    waited = gap - (now - last);
    try { Utilities.sleep(waited); } catch (err) { /* 잠을 못 자도 호출은 계속한다 */ }
  }
  store.setProperty(GEMINI_LAST_CALL_KEY_, String(now + waited));
  return waited;
}

/** 관리 탭·자기진단에 쓰는 무료 키 가드 상태(키 값은 절대 담지 않는다). */
function geminiGuardStatus_(dayCompact) {
  const props = PropertiesService.getScriptProperties();
  const day = String(dayCompact || kstDay_(new Date()).replace(/-/g, ''));
  return {
    has_api_key: Boolean(cleanText_(props.getProperty('GEMINI_API_KEY'), 256)),
    billing_ack_key: 'GEMINI_BILLING_ACK_' + day.slice(0, 6),
    free_tier_models: GEMINI_FREE_TIER_MODELS_.slice(),
    paid_only_models: GEMINI_PAID_ONLY_MODELS_.slice(),
    min_gap_ms: Number(props.getProperty('GEMINI_MIN_GAP_MS')) || GEMINI_MIN_GAP_MS_,
    last_call_at_ms: Number(props.getProperty(GEMINI_LAST_CALL_KEY_) || 0) || null,
    exhausted_today: props.getProperty('GEMINI_EXHAUSTED_' + day) === '1'
  };
}
