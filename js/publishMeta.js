/**
 * js/publishMeta.js — 올릴 때 유튜브에 붙는 값 (2026-11-30, 피원 Q-20261130-133543-ov0f)
 *
 * 왜 이 파일이 있나
 *  · 유튜브는 'AI 로 만든·바꾼 장면'이 있으면 업로드할 때 라벨(변경된 콘텐츠)을 켜라고 요구한다.
 *  · '대전 청년 추천 꿀템' 시리즈는 **실제로 찍은 사진·영상**만 쓰므로 라벨을 켜지 않는다(OFF).
 *  · 이 저장소에는 유튜브 업로드를 자동으로 하는 코드가 없다(올리는 건 사람이다). 그래서 여기에는
 *    업로드 화면·스크립트가 그대로 읽어 쓸 **값과 문장**만 둔다 — 화면·오더 어디에서도 같은 값을 본다.
 *
 * 2026-11-30 2차(피원 Q-20261130-170448-thko) — 값만 있던 것을 **사람이 실제로 확인하는 체크리스트**로 이었다.
 *  · ⑦ 사람 확인(제작 화면)의 '올릴 때 점검 — 유튜브'가 publishChecklist() 를 그대로 그린다.
 *  · 연재 → 첫 문장(발행 전 체크리스트)도 같은 항목을 맨 아래에 붙인다.
 *  · 항목 문구를 이 파일 한 곳에서만 고치면 두 화면이 같이 바뀐다(갈라지지 않게).
 *
 * 지키는 선
 *  · AI 로 만든 장면을 실제로 넣었다면(aiGenerated: true) 라벨을 **켠다**. 조용히 false 로 덮지 않는다.
 *  · 이 값은 업로드 메타데이터일 뿐, 영상 파일 자체를 바꾸지 않는다.
 *  · 여기서 유튜브로 아무것도 보내지 않는다(값·문장만 만든다).
 */

/** 이 파이프라인의 기본값 — 실제 촬영분만 쓰는 영상이라 AI 라벨 OFF. seeds/render_standard_v2.json 과 같아야 한다. */
export const YOUTUBE_AI_FIELDS = Object.freeze({
  containsSyntheticMedia: false,   // 합성(생성) 미디어 없음
  alteredContent: false            // 실제 장면을 AI 로 바꾼 곳 없음
});

/** 업로드 화면에 그대로 쓰는 안내 한 줄. */
export const YOUTUBE_AI_NOTE = '이 영상은 직접 찍은 사진·영상만 씁니다 — 유튜브 "변경된 콘텐츠" 라벨은 끔(2026-11-30 시리즈 기본값). AI 로 만든 장면을 넣었다면 켜 주세요.';

/** 라벨을 켜야 하는 쪽의 안내 — 실제로 AI 장면을 넣었을 때만 이 문장이 나간다. */
export const YOUTUBE_AI_ON_NOTE = 'AI 로 만든·바꾼 장면이 있어 라벨을 켭니다(유튜브 변경된 콘텐츠 고지).';

/** 트랙 A 의 업로드 계정 — 워터마크·설명란 문구를 사람이 눈으로 대조할 때 쓴다. */
export const YOUTUBE_ACCOUNT = '@daejeon_daily';

/**
 * 유튜브 업로드 메타데이터.
 * @param {{title?:string, description?:string, tags?:string[], aiGenerated?:boolean, aiNote?:string}} input
 * @returns {{title?:string, description?:string, tags?:string[], containsSyntheticMedia:boolean, alteredContent:boolean, aiLabelNote:string}}
 */
export function youtubeMeta(input) {
  const i = input || {};
  const ai = i.aiGenerated === true;
  const out = {
    containsSyntheticMedia: ai,
    alteredContent: ai,
    aiLabelNote: ai ? YOUTUBE_AI_ON_NOTE : YOUTUBE_AI_NOTE
  };
  const title = String(i.title == null ? '' : i.title).trim();
  const desc = String(i.description == null ? '' : i.description).trim();
  if (title) out.title = title.slice(0, 100);
  if (desc) out.description = desc.slice(0, 5000);
  if (Array.isArray(i.tags)) out.tags = i.tags.map((t) => String(t == null ? '' : t).trim()).filter(Boolean).slice(0, 30);
  if (i.aiNote) out.aiLabelNote = String(i.aiNote).slice(0, 200);
  return out;
}

/**
 * 라벨 상태 한 줄 — 화면이 그대로 찍는다.
 * @param {{aiGenerated?:boolean}} opts
 * @returns {{on:boolean, state:string, label:string, note:string}}
 *   state: '끔' | '켬'   label: '유튜브 "변경된 콘텐츠" 라벨: 끔'
 */
export function aiLabelState(opts) {
  const ai = !!(opts && opts.aiGenerated === true);
  return {
    on: ai,
    state: ai ? '켬' : '끔',
    label: '유튜브 "변경된 콘텐츠" 라벨: ' + (ai ? '켬' : '끔'),
    note: ai ? YOUTUBE_AI_ON_NOTE : YOUTUBE_AI_NOTE
  };
}

/**
 * 발행 직전에 사람이 확인하는 항목 — 문구는 여기 한 곳에서만 고친다.
 * 항목 id 는 저장 키(state.review['pub_<id>'], 연재 체크리스트 인덱스)에 쓰이므로 바꾸지 않는다.
 * @param {{aiGenerated?:boolean, seriesLabel?:string, account?:string, subtitleAi?:boolean}} opts
 * @returns {Array<{id:string, label:string, note:string, need?:string}>}
 */
export function publishChecklist(opts) {
  const o = opts || {};
  const ai = o.aiGenerated === true;
  const account = String(o.account || YOUTUBE_ACCOUNT).trim();
  const series = String(o.seriesLabel == null ? '' : o.seriesLabel).trim();
  const subtitleAi = o.subtitleAi !== false;   // 자막은 AI 초안 → 사람 확정이 이 파이프라인 기본값이다
  const items = [
    {
      id: 'ai_label',
      label: ai ? '유튜브 "변경된 콘텐츠" 라벨을 켠 채로 올렸어요' : '유튜브 "변경된 콘텐츠" 라벨을 끈 채로 올렸어요',
      note: ai ? YOUTUBE_AI_ON_NOTE : YOUTUBE_AI_NOTE
    },
    {
      id: 'series_no',
      label: series ? `시리즈 편 번호가 발행 대장의 다음 번호(${series})와 같아요` : '시리즈 편 번호가 발행 대장의 다음 번호와 같아요',
      note: series ? `영상 위쪽 태그 문구: ${series}` : '시리즈를 안 쓰는 카드면 대장에 적지 않아도 돼요'
    }
  ];
  if (subtitleAi) {
    items.push({
      id: 'subtitle_ai',
      label: '자막을 AI 초안으로 만들었다면 설명란에 "자막: AI 보조" 한 줄을 넣었어요',
      note: '마지막 2초 안내와 설명란 문구가 짝이에요(⑥ 에서 켠 "AI 자막 보조" 안내와 같은 내용)'
    });
  }
  items.push({
    id: 'watermark',
    label: `워터마크 ${account} 가 보이고 가장자리에서 잘리지 않았어요`,
    note: '트랙 A 영상의 기본 워터마크는 트랙 계정이에요(직접 고친 문구가 있으면 그 문구가 이겨요)'
  });
  items.push({
    id: 'bgm',
    label: 'BGM 은 내가 쓸 수 있는 곡이고, 필요하면 출처를 적었어요',
    note: 'CC BY 곡은 설명란 출처 표기가 필요해요 — ⑥ 에서 고른 곡의 출처 문구를 그대로 쓰면 돼요'
  });
  return items;
}

/**
 * 업로드 화면에 붙여 넣을 문구 — 제목·설명 골격과 라벨 상태를 한 덩어리로.
 * 빈 값은 빼고, 확인하지 않은 값은 [ ] 슬롯으로 남긴다(지어내지 않는다).
 * @param {{title?:string, seriesLabel?:string, hashtags?:string[]|string, description?:string,
 *          aiGenerated?:boolean, subtitleAi?:boolean, account?:string}} input
 * @returns {string}
 */
export function uploadCopyText(input) {
  const i = input || {};
  const ai = aiLabelState({ aiGenerated: i.aiGenerated });
  const lines = [];
  const series = String(i.seriesLabel == null ? '' : i.seriesLabel).trim();
  const title = String(i.title == null ? '' : i.title).trim();
  if (series) lines.push(series);
  lines.push(title || '[제목: 4단어 이내 — 커버 문구와 같은 숫자]');
  const desc = String(i.description == null ? '' : i.description).trim();
  if (desc) lines.push('', desc);
  const tags = Array.isArray(i.hashtags)
    ? i.hashtags.map((t) => String(t == null ? '' : t).trim()).filter(Boolean)
    : String(i.hashtags == null ? '' : i.hashtags).split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
  if (tags.length) lines.push('', tags.map((t) => (t.charAt(0) === '#' ? t : '#' + t)).join(' '));
  lines.push('');
  if (i.subtitleAi !== false) lines.push('자막: AI 보조');
  lines.push('유튜브 "변경된 콘텐츠" 라벨: ' + ai.state + (ai.on ? '' : ' (직접 찍은 사진·영상만)'));
  const account = String(i.account || YOUTUBE_ACCOUNT).trim();
  if (account) lines.push('촬영·편집: ' + account);
  return lines.join('\n');
}
