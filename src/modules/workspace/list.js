// 물체 목록 (모델링 모드 왼쪽 '목록' 탭): 몸체별로 묶어 보여 주고, 눌러서 고르고, 눈으로 숨기고, 이름을 바꾼다.
const EYE_ON = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M2 10 C5 4.5 15 4.5 18 10 C15 15.5 5 15.5 2 10 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="10" cy="10" r="2.6" fill="currentColor"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M2 10 C5 4.5 15 4.5 18 10 C15 15.5 5 15.5 2 10 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4 16 L16 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export function makeList(app, env) {
  const { store, ui, bus, h } = app;
  const el = ui.addLeftTab('model', 'list', '목록');
  el.classList.add('workspace-list');
  let renaming = false;

  function rename(part, nameEl) {
    if (store.locked || renaming) return;
    renaming = true;
    const input = h('input', { type: 'text', class: 'workspace-rename', value: part.name || '', 'aria-label': '물체 이름' });
    let done = false;
    const end = (save) => {
      if (done) return; done = true; renaming = false;
      const v = input.value.trim();
      if (save && v && v !== part.name) store.update('이름 바꾸기', ['parts'], (p) => { if (p.parts[part.id]) p.parts[part.id].name = v; });
      render();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') end(true); else if (e.key === 'Escape') { e.stopPropagation(); end(false); } });
    input.addEventListener('blur', () => end(true));
    nameEl.replaceWith(input); input.focus(); input.select();
  }

  function row(part, selected) {
    const name = h('span', { class: 'workspace-row-name', title: '두 번 누르면 이름을 바꿀 수 있어요' }, part.name || '물체');
    name.addEventListener('dblclick', (e) => { e.stopPropagation(); rename(part, name); });
    const eye = h('button', { class: 'workspace-eye', title: part.hidden ? '다시 보이기' : '숨기기', 'aria-label': part.hidden ? '다시 보이기' : '숨기기', html: part.hidden ? EYE_OFF : EYE_ON });
    eye.addEventListener('click', (e) => {
      e.stopPropagation(); if (store.locked) return;
      const hide = !part.hidden;
      const ok = store.update(hide ? '물체 숨기기' : '물체 보이기', ['parts'], (p) => { if (p.parts[part.id]) p.parts[part.id].hidden = hide; });
      if (ok && hide && store.selection.kind === 'part' && store.selection.ids.includes(part.id)) store.select('part', store.selection.ids.filter((id) => id !== part.id));
    });
    const r = h('div', { class: `workspace-row${selected ? ' on' : ''}${part.hidden ? ' off' : ''}`, dataset: { id: part.id } },
      h('span', { class: 'workspace-swatch', style: { background: part.color || '#8fb7e8' } }),
      name,
      part.hole ? h('span', { class: 'workspace-tag' }, '구멍') : null,
      part.group ? h('span', { class: 'workspace-tag' }, '묶음') : null,
      eye);
    r.addEventListener('click', (e) => {
      if (store.locked || ui.mode !== 'model' || e.target.closest('input')) return;
      if (ui.tool !== 'select') ui.setTool('select');
      env.select.setSelection('part', [part.id], e.shiftKey || e.ctrlKey || e.metaKey);
    });
    return r;
  }

  function render() {
    if (renaming) return;
    const p = store.project; const sel = store.selection.kind === 'part' ? new Set(store.selection.ids) : new Set();
    const parts = Object.values(p.parts);
    el.replaceChildren();
    if (!parts.length) { el.append(h('div', { class: 'empty' }, '아직 물체가 없어요. 도형을 꺼내면 여기에 줄줄이 나와요.')); return; }
    const bodies = [p.bodies.base, ...Object.values(p.bodies).filter((b) => b.id !== 'base')].filter(Boolean);
    const known = new Set(bodies.map((b) => b.id));
    const stray = parts.filter((x) => !known.has(x.bodyId));
    for (const b of bodies) {
      const mine = parts.filter((x) => x.bodyId === b.id || (b.id === 'base' && stray.includes(x)));
      if (!mine.length && b.id !== 'base') continue;
      const head = h('div', { class: 'workspace-body-head', title: '이 덩어리의 물체를 모두 골라요' }, h('span', null, b.name || '몸체'), h('span', { class: 'muted' }, `${mine.length}개`));
      head.addEventListener('click', (e) => { if (store.locked || ui.mode !== 'model' || !mine.length) return; if (ui.tool !== 'select') ui.setTool('select'); env.select.setSelection('part', mine.filter((x) => !x.hidden).map((x) => x.id), e.shiftKey); });
      el.append(head);
      if (!mine.length) el.append(h('div', { class: 'muted workspace-none' }, '비어 있어요'));
      for (const part of mine) el.append(row(part, sel.has(part.id)));
    }
    el.append(h('p', { class: 'muted workspace-note' }, 'Shift 를 누른 채 누르면 여러 개를 고를 수 있어요.'));
  }
  bus.on('project:changed', (e) => { if (e.kinds.includes('parts') || e.kinds.includes('bodies')) render(); });
  bus.on('selection:changed', () => {
    const sel = store.selection.kind === 'part' ? new Set(store.selection.ids) : new Set();
    for (const r of el.querySelectorAll('.workspace-row')) r.classList.toggle('on', sel.has(r.dataset.id));
  });
  render();
  return { el, render };
}
