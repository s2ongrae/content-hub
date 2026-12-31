/**
 * js/knowhowView.js — 노하우 화면 (#/knowhow) — 2026-12-29 js/app.js 에서 옮겨 왔다
 *
 *  적어 둔 비결 한 줄은 제작 화면 ④(블로그·영상)와 카드뉴스 AI 초안에서 AI 에게 같이 간다.
 *  저장·맞추기·고르기 규칙은 js/knowhow.js. 렌더링은 createElement/textContent 만(h()).
 */
import { USES, TITLE_MAX, MEMO_MAX, readKnowhow, saveKnowhow, removeKnowhow, syncKnowhow } from './knowhow.js?v=20261229a';
import { formatsFor } from './studioLogic.js?v=20261229a';

export function renderKnowhow(main, ctx) {
  const { h, api, toast } = ctx;
  const brand = ctx.state.brand;
  const places = USES.filter((u) => formatsFor(brand).indexOf(u.id) >= 0);
  let editing = null;   // 고치는 중인 노하우
  let uses = [];

  main.appendChild(ctx.pageHead('노하우', '적어 둔 비결은 AI 초안을 만들 때 같이 보냅니다'));

  /* ── 적기 ── */
  const title = h('input', { type: 'text', maxlength: String(TITLE_MAX), placeholder: '예: 첫 문장에 대기 시간부터', autocomplete: 'off' });
  const memo = h('textarea', { maxlength: String(MEMO_MAX), placeholder: '왜 먹혔는지, 어디서 봤는지' });
  const url = h('input', { type: 'url', placeholder: 'https://', autocomplete: 'off' });
  const tags = h('input', { type: 'text', placeholder: '예: 고기집, 줄서는 집', autocomplete: 'off' });
  const field = (label, el, hint) => h('label', { class: 'field' },
    h('span', { class: 'field-label', text: label }), el, hint ? h('span', { class: 'st-dim', text: hint }) : null);

  const chips = places.map((u) => ({ id: u.id, el: h('button', {
    class: 'st-chip', type: 'button', text: u.label,
    onclick: () => { uses = uses.indexOf(u.id) >= 0 ? uses.filter((x) => x !== u.id) : uses.concat(u.id); paintUses(); }
  }) }));
  const paintUses = () => chips.forEach((c) => {
    const on = uses.indexOf(c.id) >= 0;
    c.el.className = 'st-chip' + (on ? ' on' : '');
    c.el.setAttribute('aria-pressed', String(on));
  });

  const more = h('details', { class: 'st-fold' },
    h('summary', { text: '링크·태그 더 적기' }),
    h('div', { class: 'form-grid two' }, field('원문 링크', url), field('태그', tags, '글에 이 말이 있으면 먼저 씁니다')));
  const heading = h('h3', { text: '노하우 적기' });
  const save = h('button', { class: 'btn primary', type: 'submit', text: '노하우에 추가' });
  const cancel = h('button', { class: 'ghost-btn', type: 'button', text: '그만두기', onclick: () => fill(null) });

  /** 칸을 이 노하우로 채운다. null 이면 새로 적는 상태로. */
  const fill = (k) => {
    editing = k;
    title.value = k ? k.title : '';
    memo.value = k ? k.memo : '';
    url.value = k ? k.url : '';
    tags.value = k ? k.tags.join(', ') : '';
    uses = k ? k.uses.slice() : [];
    paintUses();
    if (k && (k.url || k.tags.length)) more.open = true;
    heading.textContent = k ? '노하우 고치기' : '노하우 적기';
    save.textContent = k ? '고친 내용 저장' : '노하우에 추가';
    cancel.hidden = !k;
  };

  const form = h('form', { class: 'panel' }, heading,
    field('비결 한 줄 *', title, 'AI 에게는 이 한 줄만 갑니다 · ' + TITLE_MAX + '자까지'),
    places.length > 1 ? h('div', { class: 'field' },
      h('span', { class: 'field-label', text: '쓸 곳' }), h('div', { class: 'st-chips' }, chips.map((c) => c.el)),
      h('span', { class: 'st-dim', text: '안 고르면 어디든 씁니다' })) : null,
    field('메모', memo, '나만 봅니다'),
    more,
    h('div', { class: 'row', style: 'margin-top:12px' }, save, cancel));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!title.value.trim()) { title.focus(); return; }
    const was = editing;
    saveKnowhow(brand, Object.assign({}, was, { title: title.value, memo: memo.value, url: url.value, tags: tags.value.split(','), uses: uses }));
    toast(was ? '노하우를 고쳤어요' : '노하우에 추가했어요', 'ok');
    fill(null);
    sync();
  });
  main.appendChild(form);

  /* ── 적어 둔 것 ── */
  const count = h('span', { class: 'tag' });
  const status = h('p', { class: 'hint', role: 'status' });
  const list = h('div', { class: 'list list-plain kh-list' });
  const save2file = h('button', { class: 'ghost-btn', type: 'button', text: '⬇ 파일로 내보내기', onclick: () => exportKnowhow(ctx, brand) });
  main.appendChild(h('div', { class: 'panel' }, h('h3', null, '적어 둔 노하우', count), status, list,
    h('div', { class: 'row', style: 'margin-top:12px' }, save2file)));

  const row = (k) => h('div', { class: 'lrow kh-row' },
    h('div', { class: 'l-main' },
      h('div', { class: 'l-title', text: k.title }),
      h('div', { class: 'l-sub', text: [
        places.length > 1 ? (USES.filter((u) => k.uses.indexOf(u.id) >= 0).map((u) => u.label).join('·') || '어디든') : '',
        k.tags.join(', '), ctx.relTime(k.at)].filter(Boolean).join(' · ') }),
      k.memo ? h('div', { class: 'l-sub kh-memo', text: k.memo }) : null,
      /^https?:\/\//i.test(k.url) ? h('a', { class: 'l-sub', href: k.url, target: '_blank', rel: 'noopener noreferrer', text: '원문 보기 ↗' }) : null),
    h('div', { class: 'l-side' },
      h('button', { class: 'ghost-btn sm', type: 'button', text: '고치기', onclick: () => { fill(k); title.focus(); } }),
      h('button', { class: 'ghost-btn sm', type: 'button', text: '삭제', onclick: () => {
        if (!window.confirm('이 노하우를 지울까요?\n' + k.title)) return;
        removeKnowhow(brand, k.id);
        if (editing && editing.id === k.id) fill(null);
        sync();
      } })));

  const paint = () => {
    const notes = readKnowhow(brand);
    count.textContent = String(notes.length);
    save2file.hidden = !notes.length;
    list.replaceChildren(...(notes.length ? notes.map(row)
      : [h('p', { class: 'empty-line', text: '아직 없습니다. 잘 된 글 하나를 골라 왜 먹혔는지부터 적어 보세요.' })]));
    return notes.length;
  };

  /** 이 기기 것을 먼저 보여 주고, 서버와 맞춘 뒤 목록만 다시 그린다(적던 칸은 건드리지 않는다). */
  const sync = async () => {
    status.textContent = paint() ? '서버와 맞추는 중…' : '';
    const r = await syncKnowhow(api, brand);
    const some = paint();
    const code = (r.err && r.err.code) || '';
    status.textContent = r.ok ? (some ? '서버에 저장돼 있어요. 다른 기기에서도 보입니다.' : '')
      : r.gap ? '지금은 이 기기에만 저장돼 있어요. 서버를 새로 배포하면 다른 기기에서도 보입니다.'
        : code === 'ERR_NO_CONFIG' ? '지금은 이 기기에만 저장돼 있어요. 서버를 연결하면 다른 기기에서도 보입니다.'
          : '이 기기에는 저장했고, 서버에는 다음에 열 때 다시 올립니다. ' + ctx.friendlyError(r.err);
  };

  fill(null);
  return sync();
}

function exportKnowhow(ctx, brand) {
  const { h, toast } = ctx;
  const doc = {
    exported_at: new Date().toISOString(),
    brand: brand,
    note: '이 브랜드에서 적어 둔 노하우 목록입니다.',
    items: readKnowhow(brand).map((k) => ({
      brand: k.brand, source_type: 'MANUAL_NOTE', source_url: k.url, source_title: k.title,
      raw_content: k.memo, tags: k.tags, uses: k.uses, collected_at: k.at
    }))
  };
  const a = h('a', {
    href: URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' })),
    download: 'knowhow_' + brand + '_' + new Date().toISOString().slice(0, 10) + '.json'
  });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('파일로 내보냈어요', 'ok');
}
