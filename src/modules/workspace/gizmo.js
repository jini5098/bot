// 손잡이(이동/회전/크기). three 의 TransformControls 를 "가운데 점(pivot)"에 달고, 움직인 만큼을 선택한 것 모두에 적용한다.
import { TransformControls } from 'three/addons/controls/TransformControls.js';

const DEFAULT_SNAP = { move: 0.5, rotate: 15, scale: 0.1 };
const MODE_LABEL = { translate: '옮기기', rotate: '돌리기', scale: '크기 바꾸기' };

export function makeGizmo(app, env) {
  const { THREE, viewport, store, ui, bus, h } = app;
  const transformables = new Map();   // kind → {read, write, modes}
  const pivot = new THREE.Object3D(); pivot.name = 'workspace-pivot'; viewport.helpers.add(pivot);
  const tc = new TransformControls(viewport.camera, viewport.dom);
  const helper = tc.getHelper(); helper.name = 'workspace-gizmo'; viewport.scene.add(helper);
  tc.setSize(0.85);
  let mode = 'translate';
  let snapOn = true; const snap = { ...DEFAULT_SNAP };
  let items = [];        // [{id, pos, quat, scale}] (드래그 시작 때의 자세)
  let kind = null;
  let drag = null;       // {key, pos, quat, mode}
  let seq = 0;
  let lastChanged = false;   // 방금 끝난 끌기에서 실제로 움직였는가

  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const Q = (a) => new THREE.Quaternion(a[0], a[1], a[2], a[3]);

  function readItem(k, id) {
    if (k === 'part') { const p = store.project.parts[id]; return p && !p.hidden ? { id, pos: [...p.pos], quat: [...p.quat], scale: [...p.scale] } : null; }
    const reg = transformables.get(k); if (!reg) return null;
    let t = null; try { t = reg.read(id); } catch (e) { console.error('[workspace] 손잡이 읽기 오류', e); }
    if (!t || !t.pos) return null;
    return { id, pos: [...t.pos], quat: t.quat ? [...t.quat] : [0, 0, 0, 1], scale: t.scale ? [...t.scale] : null };
  }
  const modesOf = (k) => (k === 'part' ? ['translate', 'rotate', 'scale'] : transformables.get(k)?.modes || ['translate']);
  const effectiveMode = () => (kind && modesOf(kind).includes(mode) ? mode : 'translate');

  function applySnap() {
    tc.setTranslationSnap(snapOn && snap.move > 0 ? snap.move : null);
    tc.setRotationSnap(snapOn && snap.rotate > 0 ? (snap.rotate * Math.PI) / 180 : null);
    tc.setScaleSnap(snapOn && snap.scale > 0 ? snap.scale : null);
  }
  applySnap();

  function refresh() {
    if (drag) return;
    const sel = store.selection;
    kind = null; items = [];
    if (env.canSelect() && sel.kind && sel.kind === env.kind() && (sel.kind === 'part' || transformables.has(sel.kind))) {
      items = sel.ids.map((id) => readItem(sel.kind, id)).filter(Boolean);
      if (items.length) kind = sel.kind;
    }
    if (!kind) { if (tc.object) tc.detach(); helper.visible = false; updateBar(); return; }
    const c = new THREE.Vector3(); for (const it of items) c.add(V(it.pos)); c.multiplyScalar(1 / items.length);
    pivot.position.copy(c);
    if (items.length === 1) pivot.quaternion.copy(Q(items[0].quat)); else pivot.quaternion.identity();
    pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(true);
    const m = effectiveMode();
    tc.setMode(m); tc.setSpace(m === 'scale' ? 'local' : 'world');
    if (tc.object !== pivot) tc.attach(pivot);
    helper.visible = true;
    updateBar();
  }

  function compute(it) {
    const m = drag.mode;
    if (m === 'translate') {
      const d = pivot.position.clone().sub(drag.pos);
      return { pos: V(it.pos).add(d).toArray(), quat: it.quat, scale: it.scale };
    }
    if (m === 'rotate') {
      const dq = pivot.quaternion.clone().multiply(drag.quat.clone().invert());
      const pos = V(it.pos).sub(drag.pos).applyQuaternion(dq).add(drag.pos);
      return { pos: pos.toArray(), quat: dq.clone().multiply(Q(it.quat)).normalize().toArray(), scale: it.scale };
    }
    const s = pivot.scale; const sv = [Math.max(0.02, Math.abs(s.x)), Math.max(0.02, Math.abs(s.y)), Math.max(0.02, Math.abs(s.z))];
    if (!it.scale) return { pos: it.pos, quat: it.quat, scale: null };
    if (items.length === 1) return { pos: it.pos, quat: it.quat, scale: [it.scale[0] * sv[0], it.scale[1] * sv[1], it.scale[2] * sv[2]] };
    // 여러 개: 가운데를 기준으로 벌어지고, 각 물체는 자기 축 방향으로 늘어난 만큼 커진다
    const rel = V(it.pos).sub(drag.pos); rel.set(rel.x * sv[0], rel.y * sv[1], rel.z * sv[2]);
    const q = Q(it.quat); const out = [];
    for (let i = 0; i < 3; i++) { const e = new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0).applyQuaternion(q); out.push(it.scale[i] * Math.hypot(e.x * sv[0], e.y * sv[1], e.z * sv[2])); }
    return { pos: rel.add(drag.pos).toArray(), quat: it.quat, scale: out };
  }
  function write(final) {
    if (!drag || !kind) return;
    if (kind === 'part') {
      if (final) return;
      const changes = new Map(); for (const it of items) changes.set(it.id, compute(it));
      env.edit.transformParts(`물체 ${MODE_LABEL[drag.mode]}`, changes, { coalesce: drag.key });
    } else {
      const reg = transformables.get(kind); if (!reg) return;
      for (const it of items) { try { reg.write(it.id, compute(it), { final }); } catch (e) { console.error('[workspace] 손잡이 쓰기 오류', e); } }
    }
  }
  tc.addEventListener('dragging-changed', (e) => {
    if (e.value) {
      if (!kind || store.locked) return;
      items = items.map((it) => readItem(kind, it.id)).filter(Boolean);
      lastChanged = false;
      drag = { key: `workspace-gizmo-${++seq}`, pos: pivot.position.clone(), quat: pivot.quaternion.clone(), mode: effectiveMode(), changed: false };
    } else if (drag) {
      if (drag.changed) {
        write(true);
        // 바닥 밑으로 들어간 물체는 가려지지 않고 비쳐 보여 헷갈린다 → 놓을 때 바닥 위로 올려 준다(같은 되돌리기 한 칸)
        if (kind === 'part' && env.edit.liftAboveFloor(items.map((it) => it.id), { coalesce: drag.key })) ui.toast('바닥 밑으로는 못 내려가요. 바닥 위에 올려 두었어요.', 'info', 2200);
      }
      lastChanged = drag.changed;
      store.endCoalesce();
      drag = null; refresh();
    }
  });
  tc.addEventListener('objectChange', () => { if (drag) { drag.changed = true; write(false); } });

  // ---- 작업장 위 왼쪽 버튼 ----
  const bar = h('div', { class: 'workspace-bar workspace-tools' });
  const btn = {};
  const mk = (id, label, title, fn) => { btn[id] = h('button', { class: 'btn small', title, onClick: (e) => { e.currentTarget.blur(); fn(); } }, label); return btn[id]; };
  bar.append(
    mk('translate', '옮기기', '물체를 옮겨요 (숫자 1)', () => setMode('translate')),
    mk('rotate', '돌리기', '물체를 돌려요 (숫자 2)', () => setMode('rotate')),
    mk('scale', '크기', '물체의 크기를 바꿔요 (숫자 3)', () => setMode('scale')),
    h('span', { class: 'workspace-sep' }),
    mk('snap', '칸 맞춤', '켜면 0.5cm, 15도씩 딱딱 맞춰서 움직여요', () => setSnapOn(!snapOn)),
    mk('floor', '바닥에 놓기', '고른 것의 가장 아래가 바닥에 닿게 해요', () => dropToFloor()),
  );
  ui.viewportLayer().append(bar);
  function updateBar() {
    const sel = store.selection; const show = env.is3D();
    bar.hidden = !show;
    const k = kind || env.kind(); const allowed = k ? modesOf(k) : ['translate'];
    const eff = effectiveMode();
    for (const m of ['translate', 'rotate', 'scale']) { btn[m].classList.toggle('on', (kind ? eff : mode) === m); btn[m].disabled = store.locked || (!!kind && !allowed.includes(m)); }
    btn.snap.classList.toggle('on', snapOn); btn.snap.disabled = store.locked;
    btn.floor.disabled = store.locked || !sel.ids.length || !(sel.kind === 'part' || transformables.has(sel.kind)) || sel.kind !== env.kind();
  }

  function setMode(m) { if (!MODE_LABEL[m] || store.locked) return; mode = m; refresh(); }
  function setSnapOn(v) { snapOn = !!v; applySnap(); updateBar(); }
  /** setSnap({move: cm, rotate: 도, scale: 배}) — 숫자면 그 간격으로, false/0 이면 그 종류는 끔, true 면 기본값. 인자 없이 false 를 주면 전체 끔. */
  function setSnap(o) {
    if (o === false || o === true) { setSnapOn(o); return getSnap(); }
    if (o && typeof o === 'object') {
      for (const k of ['move', 'rotate', 'scale']) {
        if (!(k in o)) continue;
        const v = o[k]; snap[k] = v === true ? DEFAULT_SNAP[k] : (typeof v === 'number' && v > 0 ? v : 0);
      }
      snapOn = snap.move > 0 || snap.rotate > 0 || snap.scale > 0;
      applySnap(); updateBar();
    }
    return getSnap();
  }
  const getSnap = () => ({ on: snapOn, ...snap });

  function dropToFloor() {
    const sel = store.selection; if (store.locked || !sel.ids.length) return false;
    if (sel.kind === 'part') { const ok = env.edit.dropToFloor(sel.ids); if (!ok) ui.toast('이미 바닥에 닿아 있어요.', 'info'); return ok; }
    const reg = transformables.get(sel.kind); if (!reg) return false;
    const box = new THREE.Box3();
    for (const id of sel.ids) { const o = env.findObject(sel.kind, id); if (o) box.expandByObject(o); }
    if (box.isEmpty() || Math.abs(box.min.y) < 1e-4) return false;
    for (const id of sel.ids) { const t = readItem(sel.kind, id); if (t) reg.write(id, { pos: [t.pos[0], t.pos[1] - box.min.y, t.pos[2]], quat: t.quat, scale: t.scale }, { final: true }); }
    store.endCoalesce(); return true;
  }

  function registerTransformable(k, def) {
    if (!k || k === 'part' || !def || typeof def.read !== 'function' || typeof def.write !== 'function') { console.warn('[workspace] registerTransformable: kind 와 read/write 가 필요해요', k); return () => {}; }
    transformables.set(k, { read: def.read, write: def.write, modes: Array.isArray(def.modes) && def.modes.length ? def.modes : ['translate'] });
    refresh();
    return () => { transformables.delete(k); refresh(); };
  }

  for (const ev of ['selection:changed', 'project:changed', 'mode:changed', 'tool:changed', 'lock:changed', 'app:ready']) bus.on(ev, refresh);
  refresh();

  return {
    registerTransformable, setSnap, getSnap, setMode, dropToFloor, refresh,
    get mode() { return mode; },
    /** 마우스가 손잡이 위에 있거나 끌고 있는 중인가 (그때는 선택 클릭을 하지 않는다) */
    hot: () => !!tc.object && helper.visible && (tc.dragging || tc.axis !== null),
    get dragging() { return !!drag; },
    /** 방금(또는 지금) 손잡이 끌기로 실제로 무언가 바뀌었는가 */
    dragged: () => (drag ? drag.changed : lastChanged),
  };
}
