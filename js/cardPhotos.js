/**
 * js/cardPhotos.js — 카드에 올려 둔 사진을 이 브라우저로 읽어 온다 (2026-12-29)
 *
 * 드라이브는 비공개라 <img src> 로 못 부른다(CSP img-src 'self'). upload_video_fetch 조각을 받아 blob: 주소로 만든다.
 * 승인 화면에만 있던 것을 제작 화면과 같이 쓴다 — 다시 연 카드는 사진이 이름만 있어서 사진 없는 카드가 저장됐다.
 */

/** 파일 이름 → 사진 MIME. 모르면 image/jpeg. */
export function photoMimeOf(name) {
  const n = String(name || '').toLowerCase();
  if (/\.png$/.test(n)) return 'image/png';
  if (/\.webp$/.test(n)) return 'image/webp';
  return 'image/jpeg';
}

/** base64 → 바이트. 조각을 이어 붙일 때 글자 경계에서 깨지지 않게 조각마다 돈다. */
export function base64ToBytes(b64) {
  const s = String(b64 || '');
  if (!s) return new Uint8Array(0);
  try {
    const bin = (typeof atob === 'function') ? atob(s) : Buffer.from(s, 'base64').toString('binary');
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch (e) { return new Uint8Array(0); }
}

/**
 * 사진 한 장(조각 여러 개면 이어 붙인다) → blob: 주소. 못 만들면 ''. 다 쓰면 URL.revokeObjectURL 로 놓는다.
 * @param up upload_video_list 의 한 줄 { name, parts }
 */
export async function fetchPhotoUrl(api, contentId, up) {
  const parts = Math.max(1, Math.min(800, Number(up && up.parts) || 1));
  const chunks = [];
  for (let i = 0; i < parts; i += 1) {
    const res = await api.post('upload_video_fetch', { content_id: contentId, name: up.name, parts: parts, index: i });
    const bytes = base64ToBytes(res && res.data && res.data.data);
    if (!bytes.length) return '';
    chunks.push(bytes);
  }
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  return URL.createObjectURL(new Blob(chunks, { type: photoMimeOf(up.name) }));
}

/** 여러 장을 세 장씩 나눠 읽는다(결과는 받은 순서 그대로). 한꺼번에 부르면 폰에서 서로 늦어져 시간 초과가 난다. */
export async function inThrees(list, read) {
  const out = []; let next = 0;
  const run = async () => { while (next < list.length) { const i = next; next += 1; out[i] = await read(list[i]); } };
  await Promise.all([run(), run(), run()]);
  return out;
}
