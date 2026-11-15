// 물체(part) 설정 패널: 이름, 위치, 돌리기, 크기, 색, 재질, 무게 + 다른 조각이 붙이는 구역.
const MATERIALS = [{ value: 'light', label: '가벼움 (스티로폼)' }, { value: 'normal', label: '보통 (플라스틱)' }, { value: 'heavy', label: '무거움 (쇠)' }];
const AXES = ['X', 'Y', 'Z'];
const AXIS_TIP = ['X: 왼쪽·오른쪽', 'Y: 위·아래', 'Z: 앞·뒤'];
const round = (v, n = 100) => Math.round(v * n) / n;

export function makeInspector(app, env) {
  const { THREE, store, ui, bus, h } = app;
  const sections = [];   // 다른 조각의 render(el, part, ids)
  let massEl = null; let massIds = [];

  function vecRow(label, values, { step, min, onChange }) {
    const row = h('div', { class: 'workspace-vec' }, h('label', null, label));
    const inputs = values.map((v, i) => {
      const input = h('input', { type: 'number', step, value: round(v), title: AXIS_TIP[i], 'aria-label': `${label} ${AXES[i]}` });
      input.addEventListener('change', () => {
        const out = inputs.map((el, k) => { const n = parseFloat(el.value); return Number.isFinite(n) ? n : values[k]; });
        if (min != null) for (let k = 0; k < 3; k++) if (Math.abs(out[k]) < min) { out[k] = out[k] < 0 ? -min : min; inputs[k].value = out[k]; }
        onChange(out, i);
      });
      row.append(h('span', { class: `workspace-axis workspace-axis-${AXES[i].toLowerCase()}`, title: AXIS_TIP[i] }, AXES[i]), input);
      return input;
    });
    return row;
  }
  const eulerDeg = (quat) => { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...quat), 'XYZ'); return [e.x, e.y, e.z].map((r) => round((r * 180) / Math.PI, 10)); };
  const quatFromDeg = (d) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...d.map((v) => (v * Math.PI) / 180), 'XYZ')).toArray();
  const setProp = (label, ids, fn, opts) => store.update(label, ['parts'], (p) => { for (const id of ids) if (p.parts[id]) fn(p.parts[id]); }, opts);

  // 숫자로 고쳤을 때도 바닥 밑으로 들어가면 바닥 위로 올려 준다(되돌리기 한 칸)
  let moveSeq = 0;
  function moved(label, id, t) {
    const key = `workspace-inspect-${++moveSeq}`;
    env.edit.transformParts(label, new Map([[id, t]]), { coalesce: key });
    if (env.edit.liftAboveFloor([id], { coalesce: key })) ui.toast('바닥 밑으로는 못 내려가요. 바닥 위에 올려 두었어요.', 'info', 2200);
    store.endCoalesce();
  }

  function massText(ids) {
    const parts = ids.map((id) => store.project.parts[id]).filter(Boolean);
    const solid = parts.filter((p) => !p.hole);
    if (!solid.length) return '구멍 도형이라 무게가 없어요';
    const g = solid.reduce((s, p) => s + app.geom.partMass(p), 0);
    const txt = g >= 1000 ? `${round(g / 1000)} kg` : g >= 10 ? `${Math.round(g)} g` : `${round(g, 10)} g`;
    return `${parts.length > 1 ? '모두 합쳐 ' : ''}약 ${txt}`;
  }

  function render(el, ids) {
    const parts = ids.map((id) => store.project.parts[id]).filter(Boolean);
    massEl = null; massIds = [];
    if (!parts.length) { el.append(h('div', { class: 'empty' }, '물체를 누르면 여기에 설정이 나와요.')); return; }
    const pids = parts.map((p) => p.id); const one = parts.length === 1 ? parts[0] : null; const first = parts[0];
    const sec = h('div', { class: 'section' }, h('h3', null, one ? '물체' : `물체 ${parts.length}개`));
    el.append(sec);
    if (one) {
      sec.append(ui.textField({ label: '이름', value: one.name || '', onChange: (v) => setProp('이름 바꾸기', pids, (p) => { p.name = v.trim() || '물체'; }) }));
      sec.append(vecRow('위치 (cm)', one.pos, { step: 0.5, onChange: (v) => moved('물체 옮기기', one.id, { pos: v }) }));
      sec.append(vecRow('돌리기 (도)', eulerDeg(one.quat), { step: 15, onChange: (v) => moved('물체 돌리기', one.id, { quat: quatFromDeg(v) }) }));
      sec.append(vecRow('크기 (배)', one.scale, { step: 0.1, min: 0.02, onChange: (v) => moved('물체 크기 바꾸기', one.id, { scale: v }) }));
    } else {
      sec.append(h('p', { class: 'muted workspace-note' }, '여러 개를 골랐어요. 함께 바꿀 수 있는 것만 보여요.'));
    }
    const sameColor = parts.every((p) => p.color === first.color); const sameMat = parts.every((p) => (p.material || 'normal') === (first.material || 'normal'));
    let colorKey = null;
    sec.append(ui.colorField({
      label: '색', value: first.color || '#8fb7e8',
      onInput: (v) => { colorKey = colorKey || `workspace-color-${Date.now()}`; setProp('색 바꾸기', pids, (p) => { p.color = v; }, { coalesce: colorKey }); },
      onChange: (v) => { setProp('색 바꾸기', pids, (p) => { p.color = v; }, colorKey ? { coalesce: colorKey } : {}); store.endCoalesce(); colorKey = null; },
    }));
    if (!sameColor) sec.lastChild.append(h('span', { class: 'muted' }, '색이 서로 달라요'));
    sec.append(ui.selectField({
      label: '재질', value: sameMat ? (first.material || 'normal') : '',
      options: sameMat ? MATERIALS : [{ value: '', label: '서로 달라요' }, ...MATERIALS],
      onChange: (v) => { if (v) setProp('재질 바꾸기', pids, (p) => { p.material = v; }); },
    }));
    massEl = h('span', { class: 'workspace-mass' }, massText(pids)); massIds = pids;
    sec.append(h('div', { class: 'field' }, h('label', null, '무게'), massEl));

    const grouped = parts.some((p) => p.group);
    const canGroup = parts.length >= 2 && !(grouped && parts.every((p) => p.group === first.group));
    const acts = h('div', { class: 'workspace-actions' },
      ui.button('복사', () => env.actions.duplicate(), { small: true, title: '똑같은 것을 하나 더 만들어요 (Ctrl+D)' }),
      ui.button('대칭 복사', () => env.actions.mirror(), { small: true, title: '로봇 가운데를 거울 삼아 반대쪽에 똑같이 만들어요' }),
      canGroup ? ui.button('묶기', () => env.actions.group(), { small: true, title: '여러 개를 하나처럼 함께 움직이게 해요 (Ctrl+G)' }) : null,
      grouped ? ui.button('묶음 풀기', () => env.actions.ungroup(), { small: true, title: '묶은 것을 다시 따로따로 (Ctrl+Shift+G)' }) : null,
      ui.button('바닥에 놓기', () => env.actions.dropToFloor(), { small: true, title: '가장 아래가 바닥에 닿게 해요' }),
      ui.button('지우기', () => env.actions.remove(), { small: true, kind: 'danger', title: '고른 물체를 지워요 (Delete)' }),
    );
    el.append(h('div', { class: 'section' }, h('h3', null, '하기'), acts));

    for (const fn of sections) {
      const box = h('div', { class: 'section workspace-extra' });
      try { fn(box, first, pids); } catch (e) { console.error('[workspace] 설정 구역 오류', e); continue; }
      if (box.childNodes.length) el.append(box);
    }
  }
  ui.registerInspector('part', render);
  // 글자 칸에 커서가 있어 패널이 다시 그려지지 않을 때도 무게 글자는 맞춰 둔다
  bus.on('project:changed', () => { if (massEl && massEl.isConnected) massEl.textContent = massText(massIds); });

  /** part 설정 패널 아래에 구역을 추가한다. render(el, part, ids) — part 는 첫 번째로 고른 물체. → 빼는 함수 */
  function addPartSection(fn) {
    if (typeof fn !== 'function') return () => {};
    sections.push(fn); if (store.selection.kind === 'part') ui.refreshInspector();
    return () => { const i = sections.indexOf(fn); if (i >= 0) sections.splice(i, 1); };
  }
  return { addPartSection };
}
