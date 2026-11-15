// 관절 모드 왼쪽 패널(단계 안내)과 오른쪽 관절 설정.
import { TYPES, bodyColor, bodyPartIds, parentJoint, isDescendant, wheelLike, centerOf, contactPoint, recommendDrive, chainUp } from './model.js';

const STEPS = [
  { title: '움직일 부분 고르기', desc: '작업장에서 움직이게 할 물체를 눌러요. Shift 를 누른 채 누르면 여러 개를 고를 수 있어요.' },
  { title: '붙일 곳 고르기', desc: '움직이는 부분이 매달릴 곳을 골라요. 보통은 몸통이에요.' },
  { title: '관절 종류 고르기', desc: '어떻게 움직이게 할지 골라요.' },
  { title: '위치와 방향 맞추기', desc: '관절이 놓일 자리와 도는 방향을 맞춰요.' },
  { title: '모터 달기', desc: '모터를 달아야 코드로 움직일 수 있어요.' },
  { title: '움직여 보기', desc: '막대를 끌어서 관절이 생각대로 움직이는지 봐요.' },
];
const ICONS = {
  fixed: '<svg width="56" height="36" viewBox="0 0 56 36"><rect x="6" y="14" width="26" height="16" rx="3" fill="#d8d2c6" stroke="#2b2a28" stroke-width="2"/><rect x="24" y="6" width="26" height="16" rx="3" fill="#b9b3a8" stroke="#2b2a28" stroke-width="2"/><circle cx="28" cy="18" r="4" fill="#77726a" stroke="#2b2a28" stroke-width="2"/></svg>',
  wheel: '<svg width="56" height="36" viewBox="0 0 56 36"><circle cx="24" cy="18" r="13" fill="#3f7fd1" stroke="#2b2a28" stroke-width="2"/><circle cx="24" cy="18" r="4" fill="#fffdf8" stroke="#2b2a28" stroke-width="2"/><path d="M42 8 A16 16 0 0 1 44 26" fill="none" stroke="#2b2a28" stroke-width="2.4" stroke-linecap="round"/><path d="M40 23 L44.5 27.5 L48 21.5" fill="none" stroke="#2b2a28" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  hinge: '<svg width="56" height="36" viewBox="0 0 56 36"><rect x="8" y="24" width="34" height="7" rx="3" fill="#d8d2c6" stroke="#2b2a28" stroke-width="2"/><rect x="8" y="24" width="34" height="7" rx="3" fill="#e0862f" stroke="#2b2a28" stroke-width="2" transform="rotate(-38 12 27.5)"/><circle cx="12" cy="27.5" r="3.4" fill="#fffdf8" stroke="#2b2a28" stroke-width="2"/><path d="M44 22 A26 26 0 0 0 39 9" fill="none" stroke="#2b2a28" stroke-width="2" stroke-dasharray="3 3" stroke-linecap="round"/></svg>',
  slider: '<svg width="56" height="36" viewBox="0 0 56 36"><rect x="5" y="22" width="46" height="6" rx="3" fill="#d8d2c6" stroke="#2b2a28" stroke-width="2"/><rect x="19" y="10" width="18" height="14" rx="3" fill="#4f9d69" stroke="#2b2a28" stroke-width="2"/><path d="M6 8 H14 M6 8 l4 -3 M6 8 l4 3 M50 8 H42 M50 8 l-4 -3 M50 8 l-4 3" fill="none" stroke="#2b2a28" stroke-width="2" stroke-linecap="round"/></svg>',
};
const AXES = [{ k: 'X', v: [1, 0, 0], t: '좌우' }, { k: 'Y', v: [0, 1, 0], t: '위아래' }, { k: 'Z', v: [0, 0, 1], t: '앞뒤' }];
const AXIS_HELP = { wheel: '바퀴 가운데를 꿰는 막대의 방향이에요.', hinge: '문 경첩의 심처럼, 이 방향의 막대를 중심으로 돌아요.', slider: '이 방향으로 왔다 갔다 해요.' };

export function createPanel(app, state, api, ctl) {
  const { ui, store } = app; const h = ui.h;
  const root = ui.left('rig'); root.classList.add('rigging-panel');
  const P = () => store.project;
  const jointOf = (id) => P().joints[id] || null;

  // ---- 관절 설정 칸(패널 ④·⑤ 와 오른쪽 설정이 같이 쓴다) ----
  function fieldsFor(j, where) {
    const id = j.id; const full = where === 'inspector';
    const done = () => { if (full) ui.refreshInspector(); };
    const act = (patch) => { api.updateJoint(id, patch); done(); };
    const soft = (patch) => { if (!full) state.softEdit = true; try { api.updateJoint(id, patch); } finally { state.softEdit = false; } };
    const out = [];
    if (full) {
      out.push(ui.textField({ label: '이름', value: j.name, onChange: (v) => soft({ name: v }) }));
      out.push(ui.selectField({ label: '종류', value: j.type, options: Object.entries(TYPES).map(([value, t]) => ({ value, label: `${t.label} — ${t.desc}` })), onChange: (v) => act({ type: v }) }));
      const cands = Object.values(P().bodies).filter((b) => b.id !== j.bodyB && !isDescendant(P(), b.id, j.bodyB));
      out.push(ui.selectField({ label: '붙은 곳', value: j.bodyA, options: cands.map((b) => ({ value: b.id, label: b.name })), onChange: (v) => act({ bodyA: v }) }));
    }
    if (j.type !== 'fixed') {
      const cur = AXES.find((a) => Math.abs(a.v[0] * j.axis[0] + a.v[1] * j.axis[1] + a.v[2] * j.axis[2]) > 0.999);
      out.push(h('div', { class: 'rigging-label' }, j.type === 'slider' ? '움직이는 방향' : '도는 축'));
      out.push(h('div', { class: 'rigging-row' }, AXES.map((a) => h('button', { class: `btn small ${cur === a ? 'on' : ''}`, title: `${a.t} 방향 (${a.k})`, onClick: () => act({ axis: a.v }) }, `${a.t} ${a.k}`))));
      out.push(h('div', { class: 'rigging-note' }, cur ? AXIS_HELP[j.type] : `${AXIS_HELP[j.type]} 지금은 비스듬한 방향이에요.`));
    }
    out.push(h('div', { class: 'rigging-label' }, '관절 자리 (cm)'));
    out.push(h('div', { class: 'rigging-note' }, '작업장에 보이는 화살표를 끌면 그 방향으로, 가운데 까만 공을 끌면 마음대로 옮길 수 있어요.'));
    ['좌우 X', '높이 Y', '앞뒤 Z'].forEach((label, i) => out.push(ui.numberField({ label, value: j.anchor[i], step: 0.5, onChange: (v) => { const a = [...(jointOf(id)?.anchor || j.anchor)]; a[i] = v; soft({ anchor: a }); } })));
    out.push(h('div', { class: 'rigging-row' },
      ui.button('가운데로', () => act({ anchor: centerOf(app, P(), bodyPartIds(P(), j.bodyB)) }), { small: true, title: '움직이는 부분의 한가운데로 옮겨요' }),
      ui.button('맞닿는 곳으로', () => act({ anchor: contactPoint(app, P(), j.bodyA, j.bodyB) }), { small: true, title: '두 부분이 만나는 곳으로 옮겨요' })));
    if (j.type === 'hinge' || j.type === 'slider') {
      const unit = j.type === 'hinge' ? '도' : 'cm'; const step = j.type === 'hinge' ? 5 : 0.5;
      const range = (key) => (v) => { soft({ [key]: v }); const n = jointOf(id); if (n && n[key] !== v) { if (full) ui.refreshInspector(); else ctl.render(); } };
      out.push(h('div', { class: 'rigging-label' }, j.type === 'hinge' ? '움직이는 각도' : '움직이는 거리'));
      out.push(ui.numberField({ label: '가장 작게', value: j.min, step, unit, onChange: range('min') }));
      out.push(ui.numberField({ label: '가장 크게', value: j.max, step, unit, onChange: range('max') }));
    }
    return out;
  }
  function motorFields(j, where) {
    const id = j.id; const full = where === 'inspector'; const done = () => { if (full) ui.refreshInspector(); };
    const out = [];
    if (j.type === 'fixed') { out.push(h('p', { class: 'rigging-note' }, '고정 관절은 움직이지 않아서 모터가 필요 없어요.')); return out; }
    const m = j.motorComp && P().components[j.motorComp];
    if (m) {
      out.push(h('p', { class: 'rigging-note' }, `달린 모터: ${m.name} (${app.catalog.CATALOG[m.type]?.label || m.type}). 회로 화면에서 전선을 이어 주세요.`));
      out.push(h('div', { class: 'rigging-row' }, ui.button('모터 떼기', () => { api.detachMotor(id); done(); }, { small: true })));
    } else {
      out.push(h('p', { class: 'rigging-note' }, j.type === 'wheel' ? 'DC 모터를 달아요. 바퀴를 계속 돌리는 모터예요.' : '서보 모터를 달아요. 정해 준 만큼만 움직이는 모터예요.'));
      out.push(h('div', { class: 'rigging-row' }, ui.button('모터 달기', () => { api.attachMotor(id); done(); }, { kind: 'primary' })));
    }
    if (j.type === 'wheel') {
      const rec = recommendDrive(j.anchor);
      out.push(ui.selectField({ label: '운전 방향', value: j.drive || '', options: [{ value: 'left', label: '왼쪽 바퀴' }, { value: 'right', label: '오른쪽 바퀴' }, { value: '', label: '운전에 안 써요' }], onChange: (v) => { api.updateJoint(id, { drive: v || null }); done(); } }));
      out.push(h('div', { class: 'rigging-note' }, rec ? `이 바퀴는 로봇의 ${rec === 'left' ? '왼쪽' : '오른쪽'}에 있어요. (로봇이 앞을 볼 때 기준)` : '이 바퀴는 로봇 한가운데에 있어요.'));
    }
    out.push(ui.checkField({ label: '방향 뒤집기', value: j.reverse, onChange: (v) => { api.updateJoint(id, { reverse: v }); done(); } }));
    out.push(h('div', { class: 'rigging-note' }, '앞으로 가라고 했는데 거꾸로 움직이면 켜요.'));
    return out;
  }

  // ---- 단계별 내용 ----
  const toolRow = (tool, label) => (ui.tool === tool ? null : h('div', { class: 'rigging-row' }, ui.button(label, () => ctl.syncTool(true), { small: true })));
  function step1() {
    const p = P(); const ids = [...state.picked].filter((id) => p.parts[id]);
    if (!Object.keys(p.parts).length) return [h('div', { class: 'empty' }, '아직 물체가 없어요. 모델링에서 몸체를 먼저 만들어 주세요.')];
    const out = [];
    const n = state.notice; const nj = n?.kind === 'dup' ? jointOf(n.jointId) : null;
    if (nj) {
      // 이미 관절이 달린 부분을 다시 골랐을 때
      out.push(h('div', { class: 'rigging-notice' },
        h('b', null, '이 부분에는 이미 관절이 있어요'),
        h('p', null, `"${p.bodies[nj.bodyB]?.name || ''}"은(는) ${TYPES[nj.type].label} 관절로 "${p.bodies[nj.bodyA]?.name || ''}"에 붙어 있어요. 한 부분에는 관절을 하나만 달 수 있어요.`),
        h('div', { class: 'rigging-row' },
          ui.button('그 관절 고치기', () => ctl.resolveDup('edit'), { small: true, kind: 'primary' }),
          ui.button('새 관절로 바꾸기', () => ctl.resolveDup('replace'), { small: true, title: '종류를 새로 고르면 옛 관절이 지워져요' }),
          ui.button('그만두기', () => ctl.clearNotice(), { small: true })),
        h('div', { class: 'rigging-note' }, nj.motorComp ? '새 관절로 바꾸면 달려 있던 모터와 전선은 지워져요.' : '새 관절로 바꾸면 옛 관절은 지워져요.')));
      return out;
    }
    out.push(ids.length ? h('div', { class: 'rigging-chips' }, ids.map((id) => h('span', { class: 'rigging-chip' }, p.parts[id].name || '물체'))) : h('p', { class: 'rigging-note' }, '아직 고른 물체가 없어요.'));
    out.push(toolRow('rig-pick', '작업장에서 고르기 켜기'));
    out.push(h('div', { class: 'rigging-row' }, h('button', { class: 'btn primary', disabled: !ids.length, onClick: () => ctl.useAsMoving(ids) }, '이 부분을 움직이는 부분으로')));
    if (ids.length && ids.every((id) => wheelLike(p.parts[id]))) {
      out.push(h('div', { class: 'rigging-row' }, h('button', { class: 'btn', onClick: () => ctl.quick(ids) }, '바퀴 관절과 모터 한 번에 달기')));
      out.push(h('div', { class: 'rigging-note' }, '바퀴 모양이면 관절, 모터, 왼쪽·오른쪽까지 한 번에 맞춰 줘요.'));
    } else out.push(h('div', { class: 'rigging-note' }, '바퀴나 원기둥 모양을 고르면 "한 번에 달기" 단추가 나와요.'));
    return out;
  }
  function step2() {
    const p = P(); const cands = Object.values(p.bodies).filter((b) => b.id !== state.bodyB && !isDescendant(p, b.id, state.bodyB));
    const n = state.notice; let notice = null;
    if (n?.kind === 'cycle' && p.bodies[n.bodyId]) {
      // 고리(순환) 안내: 고른 곳에서 몸통 쪽으로 올라가면 움직이는 부분이 나온다
      const up = chainUp(p, n.bodyId); const cut = up.indexOf(state.bodyB); const names = (cut >= 0 ? up.slice(0, cut + 1) : up).map((id) => p.bodies[id].name);
      const chain = []; names.forEach((nm, i) => { if (i) chain.push(h('span', { class: 'rigging-arrow' }, '→')); chain.push(h('span', { class: 'rigging-chip' }, nm)); });
      chain.push(h('span', { class: 'rigging-arrow bad' }, '→'), h('span', { class: 'rigging-chip bad' }, names[0]));
      notice = h('div', { class: 'rigging-notice' },
        h('b', null, '여기에는 붙일 수 없어요'),
        h('p', null, `"${names[0]}"은(는) 이미 "${p.bodies[state.bodyB].name}"에 매달려 있어요. 서로 매달리면 빙글빙글 고리가 되어서 로봇이 어디에 붙어 있는지 알 수 없게 돼요.`),
        h('div', { class: 'rigging-chain', 'aria-label': '매달린 순서' }, chain),
        h('div', { class: 'rigging-note' }, '화살표는 "~에 매달려 있어요"라는 뜻이에요. 몸통이나 다른 부분을 골라 주세요.'),
        h('div', { class: 'rigging-row' },
          ui.button('몸통에 붙이기', () => ctl.setParent('base'), { small: true, kind: 'primary' }),
          ui.button('다시 고르기', () => ctl.clearNotice(), { small: true })));
    }
    return [
      notice,
      h('p', { class: 'rigging-note' }, `움직이는 부분: ${p.bodies[state.bodyB]?.name || ''}`),
      ui.selectField({ label: '붙일 곳', value: state.bodyA, options: cands.map((b) => ({ value: b.id, label: b.name })), onChange: (v) => ctl.setParent(v) }),
      h('div', { class: 'rigging-note' }, '작업장에서 붙일 물체를 눌러도 돼요.'),
      toolRow('rig-parent', '작업장에서 고르기 켜기'),
      h('div', { class: 'rigging-row' }, ui.button('다음', () => ctl.setStep(3), { kind: 'primary' })),
    ];
  }
  function step3() {
    const j = jointOf(state.jointId);
    return [h('div', { class: 'rigging-types' }, Object.entries(TYPES).map(([type, t]) => h('button', { class: `rigging-type ${j?.type === type ? 'on' : ''}`, onClick: () => ctl.chooseType(type) },
      h('span', { html: ICONS[type] }), h('b', null, t.label), h('span', null, t.desc), h('span', null, `예: ${t.use}`))))];
  }
  function step4() { const j = jointOf(state.jointId); if (!j) return []; return [...fieldsFor(j, 'panel'), h('div', { class: 'rigging-row' }, ui.button('다음', () => ctl.setStep(5), { kind: 'primary' }))]; }
  function step5() { const j = jointOf(state.jointId); if (!j) return []; return [...motorFields(j, 'panel'), h('div', { class: 'rigging-row' }, ui.button('움직여 보기', () => ctl.setStep(6), { kind: 'primary' }))]; }
  function step6() {
    const p = P(); const js = Object.values(p.joints).filter((j) => j.type !== 'fixed');
    const out = [];
    if (!js.length) out.push(h('p', { class: 'rigging-note' }, '움직이는 관절이 아직 없어요.'));
    for (const j of js) {
      const wheel = j.type === 'wheel'; const min = wheel ? -180 : j.min, max = wheel ? 180 : j.max; const unit = j.type === 'slider' ? 'cm' : '도';
      const val = Math.max(min, Math.min(max, Number(state.values[j.id]) || 0));
      const read = h('span', { class: 'muted' }, `${val}${unit}`);
      const input = h('input', { type: 'range', min, max, step: j.type === 'slider' ? 0.1 : 1, value: val, 'aria-label': `${j.name} 움직여 보기` });
      input.addEventListener('input', () => { const v = parseFloat(input.value); read.textContent = `${v}${unit}`; state.values[j.id] = v; api.preview(state.values); });
      out.push(h('div', { class: 'rigging-slide' },
        h('div', { class: 'rigging-slide-top' }, h('button', { title: '이 관절 고르기', onClick: () => store.select('joint', [j.id]) }, h('i', { class: 'rigging-dot', style: { background: TYPES[j.type].color } }), j.name), read), input));
    }
    out.push(h('div', { class: 'rigging-row' },
      ui.button('처음 자세로', () => { state.values = {}; api.preview({}); render(); }, { small: true }),
      ui.button('관절 하나 더 만들기', () => ctl.restart(), { small: true, kind: 'primary' })));
    return out;
  }
  // ---- 몸체 목록(트리): 몸통 → 매달린 부분들 ----
  function tree() {
    const p = P(); const rows = []; const seen = new Set();
    const row = (id, depth, j) => {
      if (seen.has(id) || !p.bodies[id]) return; seen.add(id);
      const b = p.bodies[id]; const count = bodyPartIds(p, id).length;
      const on = id !== 'base' && (state.bodyB === id || (j && state.jointId === j.id));
      const info = id === 'base' ? '' : j ? `${TYPES[j.type].label}${j.motorComp ? ' · 모터' : ''}` : '관절 없음';
      const el = h('div', { class: `rigging-body${on ? ' on' : ''}`, style: { paddingLeft: `${4 + depth * 14}px` }, 'data-body': id },
        depth ? h('span', { class: 'rigging-branch' }, '└') : null,
        h('i', { class: 'rigging-dot', style: { background: bodyColor(p, id) } }),
        h('span', { class: 'rigging-bname', title: id === 'base' ? `${b.name} · 물체 ${count}개` : `${b.name} · 물체 ${count}개 · 누르면 이 부분의 관절을 골라요`, onClick: () => ctl.pickBody(id) }, b.name),
        h('span', { class: 'rigging-jtype' }, info),
        h('button', { class: 'rigging-mini', title: '이름 바꾸기', 'aria-label': `${b.name} 이름 바꾸기`, onClick: () => ctl.rename(id) }, '이름'),
        id === 'base' ? null : h('button', { class: 'rigging-mini', title: '이 부분을 없애고 물체들을 몸통에 다시 붙여요', 'aria-label': `${b.name} 몸통으로 되돌리기`, onClick: () => ctl.dissolve(id) }, '몸통으로'));
      el.addEventListener('mouseenter', () => ctl.hover(id)); el.addEventListener('mouseleave', () => ctl.hover(null));
      rows.push(el);
      for (const k of Object.values(p.joints)) if (k.bodyA === id) row(k.bodyB, depth + 1, k);
    };
    row('base', 0, null);
    for (const b of Object.values(p.bodies)) if (!seen.has(b.id)) row(b.id, 1, parentJoint(p, b.id));   // 관절이 아직 없는 부분(몸통에 고정된 것으로 본다)
    const many = Object.keys(p.bodies).length > 1;
    return h('div', { class: 'rigging-tree' }, h('h3', null, '로봇의 부분들'), rows,
      h('div', { class: 'rigging-note' }, many ? '이름을 누르면 그 부분의 관절을 골라요. "몸통으로"를 누르면 움직이는 부분을 없애요.' : '아직 움직이는 부분이 없어요. 위 ①에서 물체를 골라 만들어 보세요.'));
  }
  const BODY = [step1, step2, step3, step4, step5, step6];
  function summary(n) {
    const p = P(); const j = jointOf(state.jointId);
    if (n === 1) return p.bodies[state.bodyB]?.name || '';
    if (n === 2) return state.bodyB ? p.bodies[state.bodyA]?.name || '' : '';
    if (n === 3) return j ? TYPES[j.type].label : '';
    if (n === 5) return j ? (j.motorComp ? '모터 있음' : j.type === 'fixed' ? '' : '모터 없음') : '';
    return '';
  }
  function render() {
    const p = P(); const kids = [];
    STEPS.forEach((s, i) => {
      const n = i + 1; const open = state.step === n; const can = ctl.canGo(n);
      const done = !open && ((n === 1 && state.bodyB) || (n <= 3 && state.jointId) || (n === 5 && jointOf(state.jointId)?.motorComp));
      kids.push(h('div', { class: `rigging-step${open ? ' on' : ''}${done ? ' done' : ''}` },
        h('button', { class: 'rigging-step-head', disabled: !can, 'aria-expanded': open ? 'true' : 'false', onClick: () => ctl.setStep(n) }, h('span', { class: 'rigging-num' }, n), h('span', null, s.title), h('span', { class: 'rigging-sum' }, summary(n))),
        open ? h('div', { class: 'rigging-step-body' }, h('p', { class: 'muted' }, s.desc), BODY[i]()) : null));
    });
    kids.push(tree());
    const top = root.scrollTop; root.replaceChildren(...kids.filter(Boolean)); root.scrollTop = top;
  }

  ui.registerInspector('joint', (el, ids) => {
    const js = ids.map(jointOf).filter(Boolean);
    if (js.length !== 1) { el.append(h('div', { class: 'section' }, h('p', { class: 'muted' }, `관절 ${js.length}개를 골랐어요. 하나만 고르면 자세히 고칠 수 있어요.`), ui.button('고른 관절 지우기', () => app.ops.removeSelection(), { kind: 'danger', small: true }))); return; }
    const j = js[0]; const p = P();
    el.append(
      h('div', { class: 'section' }, h('h3', null, `${TYPES[j.type].label} 관절 · ${p.bodies[j.bodyA]?.name || ''} ↔ ${p.bodies[j.bodyB]?.name || ''}`), fieldsFor(j, 'inspector')),
      h('div', { class: 'section' }, h('h3', null, '모터'), motorFields(j, 'inspector')),
      h('div', { class: 'section' }, ui.button('이 관절 지우기', () => { app.ops.removeJoints([j.id]); store.clearSelection(); }, { kind: 'danger', small: true, title: '관절과 달린 모터를 지워요 (Delete)' })));
  });
  return { render, root, tree };
}
