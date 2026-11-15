// 작업장에 보이는 것: 관절 표시, 몸체 색 입히기(어느 부분이 따로 움직이는지), 관절 위치 손잡이.
import { TYPES, bodyColor, bodyPartIds, boxOf } from './model.js';

const HANDLE_AXES = [{ k: 'x', v: [1, 0, 0], color: '#d9583f' }, { k: 'y', v: [0, 1, 0], color: '#4f9d69' }, { k: 'z', v: [0, 0, 1], color: '#3f7fd1' }];

export function createView(app, state) {
  const { THREE } = app; const vp = app.viewport;
  const markers = new Map();   // jointId → Group
  let tints = [];
  const flat = (color, opacity = 0.95) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity, side: THREE.DoubleSide });
  const top = (m) => { m.renderOrder = 20; return m; };
  const Z = new THREE.Vector3(0, 0, 1);

  function frameOf(p, j) {
    const z = new THREE.Vector3(...j.axis).normalize();
    const box = boxOf(app, p, bodyPartIds(p, j.bodyB));
    const size = box.isEmpty() ? 4 : Math.max(...box.getSize(new THREE.Vector3()).toArray());
    const x = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()).sub(new THREE.Vector3(...j.anchor));
    x.addScaledVector(z, -x.dot(z));
    if (x.lengthSq() < 1e-3) { x.set(0, 1, 0); if (Math.abs(z.y) > 0.9) x.set(0, 0, 1); x.addScaledVector(z, -x.dot(z)); }
    x.normalize(); const y = new THREE.Vector3().crossVectors(z, x);
    return { quat: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)), s: Math.max(1.2, Math.min(3.5, size * 0.32)) };
  }
  /** 관절 하나의 표시. 안쪽 좌표: 축 = +Z, 0도 방향 = +X */
  function buildMarker(p, j, selected, dim) {
    const g = new THREE.Group(); g.name = `joint:${j.id}`; g.userData.pick = { kind: 'joint', id: j.id };
    const { quat, s } = frameOf(p, j); const color = TYPES[j.type]?.color || '#77726a';
    g.position.fromArray(j.anchor); g.quaternion.copy(quat);
    const add = (geo, mat, fn) => { const m = top(new THREE.Mesh(geo, mat)); fn?.(m); g.add(m); return m; };
    const rod = (len, r = 0.07 * s) => new THREE.CylinderGeometry(r, r, len, 10).rotateX(Math.PI / 2);   // Z 방향 막대
    const main = flat(color, dim ? 0.3 : 0.95);
    if (j.type === 'fixed') {
      add(new THREE.BoxGeometry(0.75 * s, 0.75 * s, 0.75 * s), main);
    } else if (j.type === 'wheel') {
      add(new THREE.TorusGeometry(s, 0.09 * s, 8, 40), main);
      add(rod(2.2 * s), main);
      add(new THREE.ConeGeometry(0.28 * s, 0.6 * s, 12), main, (m) => m.position.set(s, 0, 0));   // +축 기준 도는 방향
      add(new THREE.SphereGeometry(0.26 * s, 14, 10), main);
    } else if (j.type === 'hinge') {
      const a0 = THREE.MathUtils.degToRad(j.min), a1 = THREE.MathUtils.degToRad(j.max);
      add(new THREE.RingGeometry(0.72 * s, s, 40, 1, a0, Math.max(0.02, a1 - a0)), flat(color, dim ? 0.22 : 0.8));
      add(rod(2.2 * s), main);
      add(new THREE.BoxGeometry(s, 0.1 * s, 0.1 * s), main, (m) => m.position.set(s / 2, 0, 0));   // 지금(0도) 방향
      add(new THREE.SphereGeometry(0.26 * s, 14, 10), main);
    } else if (j.type === 'slider') {
      const len = Math.max(0.5, j.max - j.min);
      add(rod(len, 0.09 * s), main, (m) => m.position.set(0, 0, (j.min + j.max) / 2));
      add(new THREE.ConeGeometry(0.3 * s, 0.7 * s, 12).rotateX(Math.PI / 2), main, (m) => m.position.set(0, 0, j.max));
      add(new THREE.BoxGeometry(0.6 * s, 0.6 * s, 0.14 * s), main, (m) => m.position.set(0, 0, j.min));
      add(new THREE.SphereGeometry(0.26 * s, 14, 10), main);
    }
    if (selected) { const ring = add(new THREE.TorusGeometry(1.25 * s, 0.07 * s, 8, 48), flat('#2b2a28')); ring.renderOrder = 21; g.scale.setScalar(1.12); }
    // 누르기 쉽게 보이지 않는 큰 공을 겹쳐 둔다
    // (물체를 고르는 도구일 때는 표시를 흐리게 하고 집히지 않게 한다 — 물체를 가리지 않도록)
    // 붙을 곳을 고르는 도구(rig-parent)일 때는 표시가 집히지 않는다. 물체 고르기(rig-pick)일 때는 흐리지만 표시를 누르면 그 관절이 골라진다.
    if (dim && app.ui.tool !== 'rig-pick') { delete g.userData.pick; g.traverse((o) => { if (o.isMesh) o.raycast = () => {}; }); return g; }
    const proxy = new THREE.Mesh(new THREE.SphereGeometry(j.type === 'fixed' ? 0.8 * s : 1.05 * s, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    g.add(proxy);
    return g;
  }
  function clearMarkers() {
    for (const g of markers.values()) { g.parent?.remove(g); g.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); }
    markers.clear();
  }
  function rebuildMarkers() {
    clearMarkers();
    if (app.ui.mode !== 'rig') return;
    const p = app.store.project; const sel = app.store.selection.kind === 'joint' ? app.store.selection.ids : [];
    const dim = app.ui.tool === 'rig-pick' || app.ui.tool === 'rig-parent';
    for (const j of Object.values(p.joints)) {
      if (!p.bodies[j.bodyA] || !p.bodies[j.bodyB]) continue;
      const g = buildMarker(p, j, !dim && (sel.includes(j.id) || state.jointId === j.id), dim);
      vp.bodyGroup(j.bodyA).add(g); markers.set(j.id, g);   // 부모 몸체를 따라 움직인다
    }
  }
  /** 몸체 색을 물체 위에 옅게 입힌다(관절 모드에서만). 고른 물체는 파란색으로 진하게. */
  function retint() {
    for (const t of tints) { t.parent?.remove(t); t.material.dispose(); }
    tints = [];
    if (app.ui.mode !== 'rig') return;
    const p = app.store.project;
    for (const part of Object.values(p.parts)) {
      if (part.hidden) continue;
      const b = part.bodyId || 'base'; let color = null, opacity = 0.3;
      if (state.picked.has(part.id)) { color = '#3f7fd1'; opacity = 0.6; }
      else if (state.hoverBody && state.hoverBody === b) { color = bodyColor(p, b); opacity = 0.7; }
      else if (state.step <= 5 && state.bodyB && state.bodyB === b) { color = bodyColor(p, b); opacity = 0.55; }
      else if (b !== 'base') color = bodyColor(p, b);
      const mesh = color && vp.partMesh(part.id); if (!mesh) continue;
      const t = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      t.raycast = () => {}; t.name = 'rigging-tint'; mesh.add(t); tints.push(t);
    }
  }

  // ================= 관절 자리 손잡이 =================
  // 고른 관절 자리에 화살표 셋(좌우·위아래·앞뒤)과 가운데 공을 띄운다. 끌면 관절 자리가 0.5cm 씩 옮겨진다.
  // helpers 묶음에 넣어 viewport.pick 에는 안 걸리고, 여기서 직접 맞았는지 계산한다.
  const handle = new THREE.Group(); handle.name = 'rigging-handle'; handle.visible = false; vp.helpers.add(handle);
  const grips = [];   // 맞았는지 계산할 보이지 않는 덩어리들
  const hmat = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 });
  const hide = () => new THREE.MeshBasicMaterial({ visible: false });
  for (const a of HANDLE_AXES) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...a.v));
    const mk = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.set(0, y, 0).applyQuaternion(q); m.quaternion.copy(q); m.renderOrder = 30; handle.add(m); return m; };
    mk(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), hmat(a.color), 0.55);
    mk(new THREE.ConeGeometry(0.09, 0.24, 12), hmat(a.color), 1.0);
    const grip = mk(new THREE.CylinderGeometry(0.13, 0.13, 0.95, 8), hide(), 0.67); grip.userData.grip = a.k; grips.push(grip);
  }
  { const c = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), hmat('#2b2a28')); c.renderOrder = 31; handle.add(c);
    const grip = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), hide()); grip.userData.grip = 'free'; handle.add(grip); grips.push(grip); }
  const rc = new THREE.Raycaster(); let drag = null; let onMoved = null;
  const snap = (v) => Math.round(v * 2) / 2;
  /** 지금 손잡이를 보여 줄 관절(없으면 null): 관절 모드, 고르기 도구, 움직여 보기 중이 아닐 때 */
  function handleJoint() {
    if (app.ui.mode !== 'rig' || app.store.locked || state.previewing || app.ui.tool !== 'select') return null;
    return app.store.project.joints[state.jointId] || null;
  }
  function placeHandle() {
    const j = handleJoint(); handle.visible = !!j; if (!j) return;
    handle.position.fromArray(j.anchor);
    handle.scale.setScalar(Math.max(1.5, vp.camera.position.distanceTo(handle.position) * 0.12));
    handle.updateMatrixWorld(true);
  }
  vp.onFrame(placeHandle);
  /** 화면 좌표 아래의 손잡이 부분: 'x'|'y'|'z'|'free'|null */
  function handleAt(cx, cy) {
    placeHandle(); if (!handle.visible) return null;
    rc.ray.copy(vp.rayFrom(cx, cy));
    const hits = rc.intersectObjects(grips, false); if (!hits.length) return null;
    return (hits.find((h) => h.object.userData.grip === 'free') || hits[0]).object.userData.grip;
  }
  /** 마우스 광선이 축(또는 화면과 나란한 판)에서 가리키는 곳 */
  function dragPoint(cx, cy) {
    const ray = vp.rayFrom(cx, cy); const o = drag.origin;
    if (drag.grip === 'free') { const pt = new THREE.Vector3(); return ray.intersectPlane(drag.plane, pt) ? pt : null; }
    const d = drag.dir; const w = new THREE.Vector3().subVectors(o, ray.origin);
    const b = d.dot(ray.direction); const den = 1 - b * b; if (den < 1e-4) return null;   // 축을 똑바로 내려다볼 때는 못 잰다
    const t = (b * w.dot(ray.direction) - w.dot(d)) / den;
    return new THREE.Vector3().copy(o).addScaledVector(d, t);
  }
  function startDrag(cx, cy, grip) {
    const j = handleJoint(); if (!j) return false;
    const origin = new THREE.Vector3(...j.anchor);
    drag = { id: j.id, grip, origin, start: [...j.anchor], dir: grip === 'free' ? null : new THREE.Vector3(...HANDLE_AXES.find((a) => a.k === grip).v), plane: null, p0: null, moved: false };
    if (grip === 'free') drag.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(vp.camera.getWorldDirection(new THREE.Vector3()), origin);
    drag.p0 = dragPoint(cx, cy); if (!drag.p0) { drag = null; return false; }
    return true;
  }
  function moveDrag(cx, cy) {
    if (!drag) return; const pt = dragPoint(cx, cy); if (!pt) return;
    const d = pt.sub(drag.p0); const next = [drag.start[0] + snap(d.x), drag.start[1] + snap(d.y), drag.start[2] + snap(d.z)];
    const cur = app.store.project.joints[drag.id]?.anchor; if (!cur) return;
    if (next.every((v, i) => Math.abs(v - cur[i]) < 1e-6)) return;
    drag.moved = true; onMoved?.(drag.id, next);
  }
  function endDrag() { const d = drag; drag = null; if (d?.moved) app.store.endCoalesce(); return d; }
  const dom = vp.dom;
  // 다른 조각(workspace 의 고르기)보다 먼저 받도록 capture 로 단다. 손잡이를 잡았을 때만 가로챈다.
  dom.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    const grip = handleAt(e.clientX, e.clientY); if (!grip || !startDrag(e.clientX, e.clientY, grip)) return;
    e.stopImmediatePropagation(); e.preventDefault(); drag.pid = e.pointerId; dom.style.cursor = 'grabbing';
    const mv = (ev) => { if (drag && ev.pointerId === drag.pid) moveDrag(ev.clientX, ev.clientY); };
    const up = (ev) => {
      if (!drag || ev.pointerId !== drag.pid) return;
      window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true);
      dom.style.cursor = ''; const d = endDrag(); if (d?.moved) app.ui.refreshInspector();
    };
    window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
  }, true);
  dom.addEventListener('pointermove', (e) => { if (drag || e.buttons) return; if (handle.visible) dom.style.cursor = handleAt(e.clientX, e.clientY) ? 'grab' : ''; });

  function refresh() { rebuildMarkers(); retint(); placeHandle(); }
  return { refresh, rebuildMarkers, retint, markers, Z, handle, handleAt, setOnMoved: (fn) => { onMoved = fn; }, buildMarker };
}
