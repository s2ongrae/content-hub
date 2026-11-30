/**
 * js/publishMeta.js — 올릴 때 유튜브에 붙는 값 (2026-11-30, 피원 Q-20261130-133543-ov0f)
 *
 * 왜 이 파일이 있나
 *  · 유튜브는 'AI 로 만든·바꾼 장면'이 있으면 업로드할 때 라벨(변경된 콘텐츠)을 켜라고 요구한다.
 *  · '대전 청년 추천 꿀템' 시리즈는 **실제로 찍은 사진·영상**만 쓰므로 라벨을 켜지 않는다(OFF).
 *  · 이 저장소에는 유튜브 업로드를 자동으로 하는 코드가 없다(올리는 건 사람이다). 그래서 여기에는
 *    업로드 화면·스크립트가 그대로 읽어 쓸 **값과 문장**만 둔다 — 화면·오더 어디에서도 같은 값을 본다.
 *
 * 지키는 선
 *  · AI 로 만든 장면을 실제로 넣었다면(aiGenerated: true) 라벨을 **켠다**. 조용히 false 로 덮지 않는다.
 *  · 이 값은 업로드 메타데이터일 뿐, 영상 파일 자체를 바꾸지 않는다.
 */

/** 이 파이프라인의 기본값 — 실제 촬영분만 쓰는 영상이라 AI 라벨 OFF. seeds/render_standard_v2.json 과 같아야 한다. */
export const YOUTUBE_AI_FIELDS = Object.freeze({
  containsSyntheticMedia: false,   // 합성(생성) 미디어 없음
  alteredContent: false            // 실제 장면을 AI 로 바꾼 곳 없음
});

/** 업로드 화면에 그대로 쓰는 안내 한 줄. */
export const YOUTUBE_AI_NOTE = '이 영상은 직접 찍은 사진·영상만 씁니다 — 유튜브 "변경된 콘텐츠" 라벨은 끔(2026-11-30 시리즈 기본값). AI 로 만든 장면을 넣었다면 켜 주세요.';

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
    aiLabelNote: ai
      ? 'AI 로 만든·바꾼 장면이 있어 라벨을 켭니다(유튜브 변경된 콘텐츠 고지).'
      : YOUTUBE_AI_NOTE
  };
  const title = String(i.title == null ? '' : i.title).trim();
  const desc = String(i.description == null ? '' : i.description).trim();
  if (title) out.title = title.slice(0, 100);
  if (desc) out.description = desc.slice(0, 5000);
  if (Array.isArray(i.tags)) out.tags = i.tags.map((t) => String(t == null ? '' : t).trim()).filter(Boolean).slice(0, 30);
  if (i.aiNote) out.aiLabelNote = String(i.aiNote).slice(0, 200);
  return out;
}
