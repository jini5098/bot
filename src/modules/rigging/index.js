// rigging 조각: 몸체를 움직이는 부분으로 나누고 관절·모터를 단다. (rig 모드 왼쪽 패널, joint 설정)
import * as M from './model.js';
import { createView } from './view3d.js';
import { createPanel } from './panel.js';
import { CSS } from './style.js';

const ALL = ['parts', 'bodies', 'joints', 'components', 'wires'];

export async function init(app) {
  const { store, ui, bus, viewport, ops } = app;
  if (!document.getElementById('rigging-style')) document.head.append(ui.h('style', { id: 'rigging-style', text: CSS }));
  // 단계 안내가 기억하는 것: 지금 단계, 고른 물체, 움직이는 부분(bodyB), 붙일 곳(bodyA), 만들고 있는 관절
  const state = { step: 1, picked: new Set(), bodyB: null, bodyA: 'base', jointId: null, values: {}, previewing: false, hoverBody: null, softEdit: false, notice: null };
  const P = () => store.project;
  const warn = (msg) => { ui.toast(msg, 'warn', 3800); return null; };
  const LOCKED = '실행 중에는 고칠 수 없어요. 먼저 정지를 눌러 주세요.';

  // ================= 공개 API =================
  /** 물체들을 새 "움직이는 부분"(몸체)으로 묶는다. 같은 묶음(group)은 함께 간다. → bodyId | null */
  function makeBody(partIds, name) {
    if (store.locked) return warn(LOCKED);
    const p = P(); const ids = M.expandGroups(p, (Array.isArray(partIds) ? partIds : [partIds]).filter((id) => p.parts[id]));
    const prob = M.makeBodyProblem(p, ids); if (prob) return warn(prob);
    let id = null;
    return store.update('움직이는 부분 만들기', ALL, (q) => { id = M.rawMakeBody(app, q, ids, name); }) ? id : null;
  }
  /** 관절을 만든다. anchor/axis/min/max 를 안 주면 알맞은 기본값. bodyB 에 이미 관절이 있으면 새것으로 바꾼다. → jointId | null */
  function addJoint(spec = {}) {
    if (store.locked) return warn(LOCKED);
    const s = { ...spec, bodyA: spec.bodyA || 'base' };
    const prob = M.jointProblem(P(), s); if (prob) return warn(prob);
    let id = null;
    return store.update('관절 만들기', ['joints', 'components', 'wires'], (q) => { id = M.rawAddJoint(app, q, s); }) ? id : null;
  }
  /** 관절에 모터를 단다(바퀴 → DC 모터, 경첩·슬라이드 → 서보). 이미 있으면 그 모터. → compId | null */
  function attachMotor(jointId) {
    if (store.locked) return warn(LOCKED);
    const j = P().joints[jointId]; if (!j) return warn('관절을 찾지 못했어요. 관절을 다시 골라 주세요.');
    if (!M.motorTypeOf(j.type)) return warn('고정 관절은 움직이지 않아서 모터를 달 수 없어요. 종류를 바퀴나 경첩으로 바꿔 주세요.');
    if (j.motorComp && P().components[j.motorComp]?.type === M.motorTypeOf(j.type)) return j.motorComp;
    let id = null;
    return store.update('모터 달기', ['joints', 'components', 'wires'], (q) => { id = M.rawAttachMotor(app, q, jointId); }) ? id : null;
  }
  /** 관절의 모터를 뗀다(모터 부품과 그 전선이 지워진다). → 성공 여부 */
  function detachMotor(jointId) { const j = P().joints[jointId]; if (!j?.motorComp) return false; return ops.removeComponents([j.motorComp]); }
  /** 관절 값 바꾸기. patch: {name,type,bodyA,anchor,axis,min,max,drive,reverse}. opts.coalesce 로 끌기 한 칸 묶기 */
  function updateJoint(jointId, patch, opts = {}) {
    if (store.locked) return !!warn(LOCKED);
    const j = P().joints[jointId]; if (!j) return false;
    if (patch.bodyA && patch.bodyA !== j.bodyA) { const prob = M.jointProblem(P(), { type: j.type, bodyA: patch.bodyA, bodyB: j.bodyB }); if (prob) return !!warn(prob); }
    let note = null;
    const ok = store.update('관절 바꾸기', ['joints', 'components', 'wires'], (q) => { note = M.rawPatchJoint(app, q, jointId, patch); }, opts.coalesce ? { coalesce: opts.coalesce } : {});
    if (ok && note) ui.toast(note, 'info', 3800);
    return ok;
  }
  /** 관절을 움직여 본다. values: {jointId: 도|cm}. null 이면 처음 자세로 돌아가고 끝낸다. */
  function preview(values) {
    if (!values) { state.values = {}; const was = state.previewing; state.previewing = false; if (was && !store.locked) viewport.resetBodyPoses(); return true; }
    if (store.locked) return false;
    state.values = { ...values }; state.previewing = true; applyPreview(); return true;
  }
  function applyPreview() {
    const p = P(); const vals = {};
    for (const [id, v] of Object.entries(state.values)) { const j = p.joints[id]; if (!j) continue; const n = Number(v) || 0; vals[id] = j.type === 'wheel' ? n : j.type === 'fixed' ? 0 : Math.max(j.min, Math.min(j.max, n)); }
    viewport.resetBodyPoses();
    for (const [id, t] of app.kinematics.fk(p, vals)) if (p.bodies[id]) viewport.setBodyPose(id, t.pos, t.quat);
  }
  /** 바퀴 모양 물체마다 몸체 나누기 + 바퀴 관절 + DC 모터 + 왼쪽/오른쪽을 한 번에. → [{bodyId, jointId, compId}] */
  function quickWheel(partIds) {
    if (store.locked) { warn(LOCKED); return []; }
    const p = P(); const ids = (Array.isArray(partIds) ? partIds : [partIds]).filter((id) => p.parts[id]);
    if (!ids.length) { warn('바퀴로 쓸 물체를 먼저 골라 주세요.'); return []; }
    let res = [];
    const ok = store.update('바퀴 한 번에 달기', ALL, (q) => { res = M.rawQuickWheel(app, q, ids); });
    if (ok && !res.length) warn('바퀴를 달지 못했어요. 몸통으로 둘 물체는 빼고 바퀴만 골라 주세요.');
    return ok ? res : [];
  }
  function renameBody(bodyId, name) { const n = String(name || '').trim(); if (!n || !P().bodies[bodyId]) return false; return store.update('부분 이름 바꾸기', ['bodies'], (q) => { q.bodies[bodyId].name = n; }); }
  /** 움직이는 부분을 없애고 그 물체들을 몸통으로 되돌린다(관절·모터도 지워진다). */
  function dissolveBody(bodyId) { if (bodyId === 'base' || !P().bodies[bodyId]) return false; return store.update('몸통으로 되돌리기', ALL, (q) => { ops.raw.dissolveBody(q, bodyId); }); }
  const api = { makeBody, addJoint, attachMotor, detachMotor, preview, quickWheel, updateJoint, renameBody, dissolveBody, TYPES: M.TYPES, state };

  // ================= 단계 안내 =================
  const view = createView(app, state);
  api.view = view;   // 시험·다른 조각용(손잡이, 관절 표시)
  const ctl = {
    render: () => panel.render(),
    canGo(n) { const p = P(); if (n === 1) return true; if (n <= 3) return !!p.bodies[state.bodyB]; if (n <= 5) return !!p.joints[state.jointId]; return Object.keys(p.joints).length > 0; },
    setStep(n) {
      if (!ctl.canGo(n)) return;
      state.step = n; state.notice = null;
      if (n === 6) { if (!state.previewing) preview({}); } else if (state.previewing) preview(null);
      ctl.syncTool(true); view.refresh(); panel.render();
    },
    /** 단계에 맞는 작업장 도구를 켠다(①: 물체 고르기, ②: 붙일 곳 고르기) */
    syncTool(force) {
      if (ui.mode !== 'rig' || store.locked) return;
      if (state.step === 1) { if (force || ui.tool !== 'rig-pick') ui.setTool('rig-pick', { hint: '움직이게 할 물체를 눌러요. Shift 를 누른 채 누르면 여러 개를 고를 수 있어요. 동그란 관절 표시를 누르면 그 관절을 고쳐요.', cursor: 'pointer' }); }
      else if (state.step === 2) { if (force || ui.tool !== 'rig-parent') ui.setTool('rig-parent', { hint: '움직이는 부분이 붙을 물체를 눌러요. 그냥 몸통이면 "다음"을 눌러요.', cursor: 'pointer' }); }
      else if (ui.tool.startsWith('rig-')) ui.setTool('select');
    },
    useAsMoving(ids) {
      const p = P(); const whole = M.wholeBodyOf(p, ids);
      const prev = new Set(ids.map((id) => p.parts[id]?.bodyId || 'base'));
      const b = whole || makeBody(ids); if (!b) return;
      state.picked.clear(); state.bodyB = b;
      const pj = M.parentJoint(P(), b);
      // 이미 관절이 달린 부분: 고칠지, 새 관절로 바꿀지 패널에서 묻는다
      if (pj) { state.picked.clear(); state.notice = { kind: 'dup', bodyId: b, jointId: pj.id }; view.retint(); panel.render(); return; }
      const from = [...prev][0];
      state.jointId = null; state.bodyA = !whole && prev.size === 1 && from !== 'base' && P().bodies[from] ? from : 'base';
      if (store.selection.kind) store.clearSelection();
      ctl.setStep(2);
    },
    setParent(bodyId) {
      const p = P();
      // 고리(순환)가 되는 곳: 왜 안 되는지 패널에서 그림으로 알려 준다
      if (bodyId !== state.bodyB && p.bodies[bodyId] && p.bodies[state.bodyB] && M.isDescendant(p, bodyId, state.bodyB)) { state.notice = { kind: 'cycle', bodyId }; panel.render(); return; }
      const prob = M.jointProblem(p, { type: 'fixed', bodyA: bodyId, bodyB: state.bodyB }); if (prob) { warn(prob); panel.render(); return; }
      state.bodyA = bodyId; state.notice = null;
      if (P().joints[state.jointId]) updateJoint(state.jointId, { bodyA: bodyId });
      view.refresh(); panel.render();
    },
    chooseType(type) {
      const j = P().joints[state.jointId];
      if (j) { if (j.type !== type) updateJoint(j.id, { type }); }
      else { const id = addJoint({ type, bodyA: state.bodyA, bodyB: state.bodyB }); if (!id) return; state.jointId = id; }
      ctl.setStep(4);
      if (store.selection.ids[0] !== state.jointId) store.select('joint', [state.jointId]);
    },
    async quick(ids) {
      const p = P();
      const has = ids.some((id) => { const b = p.parts[id]?.bodyId || 'base'; return b !== 'base' && M.parentJoint(p, b); });
      if (has && !(await ui.confirm({ title: '바퀴 다시 달기', message: '이미 관절이 달린 물체가 있어요. 새 바퀴 관절로 바꿀까요? 전에 단 모터와 전선은 지워져요.', ok: '바꾸기' }))) return;
      const res = quickWheel(ids); if (!res.length) return;
      state.picked.clear(); const last = P().joints[res[0].jointId];
      state.jointId = last.id; state.bodyB = last.bodyB; state.bodyA = last.bodyA;
      ui.toast(`바퀴 ${res.length}개에 관절과 모터를 달았어요. 막대를 끌어 돌려 보세요.`, 'ok');
      if (store.selection.kind) store.clearSelection();
      ctl.setStep(6);
    },
    clearNotice() { state.notice = null; panel.render(); },
    /** "이미 관절이 있어요" 안내의 답: 'edit' 그 관절 고치기 / 'replace' 새 관절로 바꾸기 */
    resolveDup(how) {
      const n = state.notice; state.notice = null; const p = P();
      const pj = n && n.kind === 'dup' ? p.joints[n.jointId] : null; if (!pj) { panel.render(); return; }
      state.bodyB = pj.bodyB; state.bodyA = pj.bodyA;
      if (how === 'edit') { state.jointId = pj.id; ctl.setStep(4); if (store.selection.ids[0] !== pj.id) store.select('joint', [pj.id]); return; }
      if (store.selection.kind) store.clearSelection();
      state.jointId = null; state.bodyB = pj.bodyB; state.bodyA = pj.bodyA;   // 종류를 고르면(③) 옛 관절이 새것으로 바뀐다
      ctl.setStep(2);
    },
    // ---- 몸체 트리 ----
    hover(bodyId) { if (state.hoverBody === bodyId) return; state.hoverBody = bodyId; view.retint(); },
    pickBody(bodyId) {
      const pj = M.parentJoint(P(), bodyId);
      if (pj) { if (store.selection.kind !== 'joint' || store.selection.ids[0] !== pj.id) store.select('joint', [pj.id]); else ctl.setStep(4); }
      else if (bodyId !== 'base') ui.toast('이 부분에는 아직 관절이 없어요. 물체를 골라 ①부터 관절을 달아 주세요.', 'info');
    },
    async rename(bodyId) {
      const b = P().bodies[bodyId]; if (!b) return; if (store.locked) { warn(LOCKED); return; }
      const v = await ui.prompt({ title: '부분 이름 바꾸기', label: '새 이름', value: b.name });
      if (v == null) return; if (!String(v).trim()) { warn('이름이 비어 있어요. 한 글자 이상 적어 주세요.'); return; }
      renameBody(bodyId, v);
    },
    async dissolve(bodyId) {
      const p = P(); const b = p.bodies[bodyId]; if (!b || bodyId === 'base') return; if (store.locked) { warn(LOCKED); return; }
      const kids = Object.values(p.joints).filter((j) => j.bodyA === bodyId).length; const pj = M.parentJoint(p, bodyId);
      const msg = `"${b.name}"의 물체들이 다시 몸통에 딱 붙어요.` + (pj ? ` 달려 있던 관절${pj.motorComp ? '과 모터, 전선' : ''}은 지워져요.` : '') + (kids ? ` 여기에 매달린 부분 ${kids}개의 관절도 지워져요.` : '') + ' 되돌리기(Ctrl+Z)로 다시 살릴 수 있어요.';
      if (!(await ui.confirm({ title: '몸통으로 되돌리기', message: msg, ok: '되돌리기' }))) return;
      if (state.hoverBody === bodyId) state.hoverBody = null;
      if (dissolveBody(bodyId)) ui.toast(`"${b.name}"을(를) 몸통으로 되돌렸어요.`, 'ok');
    },
    restart() { state.notice = null; state.picked.clear(); state.bodyB = null; state.bodyA = 'base'; state.jointId = null; if (store.selection.kind) store.clearSelection(); ctl.setStep(1); },
  };
  const panel = createPanel(app, state, api, ctl);

  /** 프로젝트가 바뀐 뒤(되돌리기·불러오기 포함) 기억하던 것이 아직 있는지 확인한다 */
  function normalize() {
    const p = P();
    for (const id of [...state.picked]) if (!p.parts[id]) state.picked.delete(id);
    if (state.jointId && !p.joints[state.jointId]) state.jointId = null;
    const j = p.joints[state.jointId]; if (j) { state.bodyB = j.bodyB; state.bodyA = j.bodyA; }
    if (state.bodyB && !p.bodies[state.bodyB]) { state.bodyB = null; state.jointId = null; }
    if (state.hoverBody && !p.bodies[state.hoverBody]) state.hoverBody = null;
    const n = state.notice; if (n && ((n.kind === 'dup' && !p.joints[n.jointId]) || !p.bodies[n.bodyId] || (n.kind === 'cycle' && !p.bodies[state.bodyB]))) state.notice = null;
    if (!p.bodies[state.bodyA] || state.bodyA === state.bodyB) state.bodyA = 'base';
    for (const id of Object.keys(state.values)) if (!p.joints[id]) delete state.values[id];
    if (!ctl.canGo(state.step)) {
      let n = state.step; while (n > 1 && !ctl.canGo(n)) n--;
      state.step = n; if (state.previewing) preview(null); ctl.syncTool(false);
    }
  }

  // ================= 이벤트 =================
  bus.on('project:changed', () => {
    normalize();
    if (state.previewing && !store.locked) applyPreview();
    view.refresh();
    if (state.softEdit) return;
    panel.render();
  });
  bus.on('viewport:synced', () => view.retint());
  bus.on('selection:changed', ({ kind, ids }) => {
    normalize();   // 되돌리기 때는 이 이벤트가 project:changed 보다 먼저 온다 → 사라진 관절을 가리키지 않게
    const j = kind === 'joint' && ids.length === 1 ? P().joints[ids[0]] : null;
    if (j) {
      const changed = state.jointId !== j.id;
      state.jointId = j.id; state.bodyB = j.bodyB; state.bodyA = j.bodyA; state.picked.clear();
      if (ui.mode === 'rig' && !store.locked && (state.step < 4 || (changed && state.step === 6))) { ctl.setStep(4); return; }
    }
    view.refresh(); panel.render();
  });
  bus.on('mode:changed', ({ mode, prev }) => {
    if (prev === 'rig') { if (state.previewing) preview(null); state.hoverBody = null; }
    if (mode === 'rig') { normalize(); if (state.step === 6 && !store.locked) preview({}); ctl.syncTool(true); }
    view.refresh(); if (mode === 'rig') panel.render();
  });
  bus.on('tool:changed', () => { if (ui.mode === 'rig') { view.refresh(); panel.render(); } });
  bus.on('run:starting', () => { if (state.previewing) preview(null); });
  bus.on('lock:changed', ({ locked }) => { if (locked) { if (state.previewing) preview(null); if (ui.tool.startsWith('rig-')) ui.setTool('select'); } else if (ui.mode === 'rig') { if (state.step === 6) preview({}); ctl.syncTool(false); view.refresh(); panel.render(); } });

  // ---- 작업장 클릭 (관절 모드, 내 도구일 때만) ----
  let down = null;
  viewport.dom.addEventListener('pointerdown', (e) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; });
  viewport.dom.addEventListener('pointerup', (e) => {
    if (!down || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
    if (moved > 5 || ui.mode !== 'rig' || store.locked) return;
    const tool = ui.tool; const p = P();
    if (tool === 'rig-pick') {
      // 관절 표시를 누르면 그 관절을 고르고(→ ④단계), 물체를 누르면 물체 고르기.
      const hj = viewport.pick(e.clientX, e.clientY, { kinds: ['joint'] });
      if (hj && p.joints[hj.id]) { store.select('joint', [hj.id]); return; }
      const hp = viewport.pick(e.clientX, e.clientY, { kinds: ['part'] }); if (!hp || !p.parts[hp.id]) return;
      state.notice = null;
      const b = p.parts[hp.id].bodyId || 'base';
      const unit = b === 'base' ? M.expandGroups(p, [hp.id]) : M.bodyPartIds(p, b);   // 이미 움직이는 부분이면 통째로
      if (e.shiftKey) { const all = unit.every((id) => state.picked.has(id)); unit.forEach((id) => (all ? state.picked.delete(id) : state.picked.add(id))); }
      else { state.picked.clear(); unit.forEach((id) => state.picked.add(id)); }
      view.retint(); panel.render();
    } else if (tool === 'rig-parent') {
      const hp = viewport.pick(e.clientX, e.clientY, { kinds: ['part'] }); if (!hp || !p.parts[hp.id]) return;
      ctl.setParent(p.parts[hp.id].bodyId || 'base');
    } else if (tool === 'select' && !app.modules.workspace?.registerTransformable) {
      // workspace 조각이 없을 때만: 관절 표시를 눌러 고른다(있으면 workspace 가 한다)
      const hj = viewport.pick(e.clientX, e.clientY, { kinds: ['joint'] });
      if (hj && p.joints[hj.id]) store.select('joint', [hj.id]); else if (store.selection.kind) store.clearSelection();
    }
  });

  // 관절 자리 손잡이를 끌면: 한 번의 되돌리기로 묶어서 저장한다
  view.setOnMoved((jointId, anchor) => { updateJoint(jointId, { anchor }, { coalesce: `rig-anchor:${jointId}` }); });

  panel.render(); view.refresh();
  return api;
}
