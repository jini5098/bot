// 선택: 클릭, Shift+클릭, 네모로 여러 개 고르기, 그리고 선택된 것의 진한 외곽선.
const OUTLINE = '#17408f';

export function makeSelect(app, env) {
  const { THREE, viewport, store, ui, bus, h } = app;
  const dom = viewport.dom;

  // ---- 강조(외곽선) ----
  const hlRoot = new THREE.Group(); hlRoot.name = 'workspace-highlight'; viewport.helpers.add(hlRoot);
  const outlineMat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(OUTLINE) }, px: { value: 3 }, res: { value: new THREE.Vector2(1, 1) } },
    vertexShader: `uniform float px; uniform vec2 res;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        vec3 n = normalMatrix * normal; vec2 o = n.xy; float l = length(o);
        if (l > 1e-5) o /= l;
        gl_Position.xy += o * px * 2.0 / res * gl_Position.w;
      }`,
    fragmentShader: 'uniform vec3 color; void main(){ gl_FragColor = vec4(color, 1.0); }',
    side: THREE.BackSide,
  });
  const edgeMat = new THREE.LineBasicMaterial({ color: OUTLINE });
  const edgeCache = new WeakMap();   // BufferGeometry → EdgesGeometry
  const edgesOf = (geo) => { let e = edgeCache.get(geo); if (!e) { e = new THREE.EdgesGeometry(geo, 35); edgeCache.set(geo, e); } return e; };
  let marks = [];   // {kind, id, target, hull?, edges?, box?, helper?}
  let lookTick = 0;

  /** 집히는 표시(userData.pick)가 달린 3D 객체를 찾는다 */
  function findObject(kind, id) {
    if (kind === 'part') return viewport.partMesh(id);
    let found = null;
    const visit = (o) => { if (found) return; const p = o.userData && o.userData.pick; if (p && p.kind === kind && p.id === id) { found = o; return; } for (const c of o.children) visit(c); };
    visit(viewport.robotRoot); if (!found) visit(viewport.worldRoot);
    return found;
  }
  const attached = (o) => { while (o) { if (o === viewport.scene) return true; o = o.parent; } return false; };

  // 다른 조각이 자기 선택 표시를 그리는 경우(겹쳐 보이지 않게 workspace 는 그리지 않는다):
  // 부품(devices: 하나 골랐을 때만 상자), 장애물(physics), 관절(rigging: 고른 관절 표시를 바꿔 그림)
  const ownsMark = (kind, ids) => (kind === 'component' ? !!app.modules.devices && ids.length === 1
    : kind === 'obstacle' ? !!app.modules.physics : kind === 'joint' ? !!app.modules.rigging : false);
  function clearMarks() { hlRoot.clear(); marks = []; }
  function rebuildMarks() {
    clearMarks();
    const { kind, ids } = store.selection; if (!kind) return;
    for (const id of ids) {
      const m = { kind, id, target: null };
      if (kind === 'part') {
        const mesh = viewport.partMesh(id); if (!mesh) continue;
        m.target = mesh; m.geo = mesh.geometry;
        m.hull = new THREE.Mesh(mesh.geometry, outlineMat); m.hull.matrixAutoUpdate = false; m.hull.frustumCulled = false; m.hull.raycast = () => {};
        m.edges = new THREE.LineSegments(edgesOf(mesh.geometry), edgeMat); m.edges.matrixAutoUpdate = false; m.edges.frustumCulled = false; m.edges.raycast = () => {};
        hlRoot.add(m.hull, m.edges);
      } else {
        if (ownsMark(kind, ids)) continue;   // 그 종류의 조각이 선택 표시를 직접 그린다 → 두 번 그리지 않는다
        m.box = new THREE.Box3(); m.helper = new THREE.Box3Helper(m.box, OUTLINE); m.helper.visible = false; m.helper.raycast = () => {};
        hlRoot.add(m.helper);
      }
      marks.push(m);
    }
  }
  viewport.onFrame(() => {
    if (!marks.length) return;
    outlineMat.uniforms.res.value.set(viewport.container.clientWidth || 1, viewport.container.clientHeight || 1);
    lookTick += 1;
    for (const m of marks) {
      if (m.kind === 'part') {
        const t = m.target;
        if (t.geometry !== m.geo) { m.geo = t.geometry; m.hull.geometry = t.geometry; m.edges.geometry = edgesOf(t.geometry); }
        const vis = t.visible && attached(t);
        m.hull.visible = vis; m.edges.visible = vis; if (!vis) continue;
        t.updateWorldMatrix(true, false);
        m.hull.matrix.copy(t.matrixWorld); m.hull.matrixWorld.copy(t.matrixWorld);
        m.edges.matrix.copy(t.matrixWorld); m.edges.matrixWorld.copy(t.matrixWorld);
      } else {
        if (!m.target || !attached(m.target)) { m.target = lookTick % 12 === 0 || !m.tried ? findObject(m.kind, m.id) : null; m.tried = true; }
        if (!m.target) { m.helper.visible = false; continue; }
        m.box.setFromObject(m.target);
        m.helper.visible = !m.box.isEmpty();
        if (m.helper.visible) m.box.expandByScalar(0.15);
      }
    }
  });
  bus.on('selection:changed', rebuildMarks);
  bus.on('viewport:synced', rebuildMarks);
  bus.on('project:changed', (e) => { if (!e.kinds.includes('parts') && !e.kinds.includes('bodies')) rebuildMarks(); });

  // ---- 마우스로 고르기 ----
  const rect = h('div', { class: 'workspace-boxsel', hidden: true });
  ui.viewportLayer().append(rect);
  let down = null;

  function setSelection(kind, ids, shift) {
    if (kind === 'part') ids = env.edit.expandGroups(ids);
    if (!shift) { store.select(kind, ids); return; }
    const cur = store.selection.kind === kind ? store.selection.ids : [];
    const set = new Set(cur);
    if (ids.every((id) => set.has(id))) ids.forEach((id) => set.delete(id)); else ids.forEach((id) => set.add(id));
    store.select(kind, [...set]);
  }
  function boxSelect(x0, y0, x1, y1, shift) {
    const r = dom.getBoundingClientRect();
    const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
    const v = new THREE.Vector3(); const hit = [];
    for (const part of Object.values(store.project.parts)) {
      const mesh = viewport.partMesh(part.id); if (!mesh || !mesh.visible) continue;
      mesh.updateWorldMatrix(true, false);
      mesh.geometry.boundingBox.getCenter(v).applyMatrix4(mesh.matrixWorld).project(viewport.camera);
      if (v.z < -1 || v.z > 1) continue;
      const sx = r.left + ((v.x + 1) / 2) * r.width, sy = r.top + ((1 - v.y) / 2) * r.height;
      if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) hit.push(part.id);
    }
    let ids = env.edit.expandGroups(hit);
    if (shift && store.selection.kind === 'part') ids = [...new Set([...store.selection.ids, ...ids])];
    store.select('part', ids);
  }
  function drawRect(e) {
    const r = ui.viewportLayer().getBoundingClientRect();
    const x = Math.min(down.x, e.clientX) - r.left, y = Math.min(down.y, e.clientY) - r.top;
    Object.assign(rect.style, { left: `${x}px`, top: `${y}px`, width: `${Math.abs(e.clientX - down.x)}px`, height: `${Math.abs(e.clientY - down.y)}px` });
  }
  function onMove(e) {
    if (!down || e.pointerId !== down.pid) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 5) {
      down.moved = true;
      if (!down.hit && down.kind === 'part' && !down.gizmo) { down.box = true; rect.hidden = false; }
    }
    if (down.box) drawRect(e);
  }
  function finish(e, cancel) {
    window.removeEventListener('pointermove', onMove, true); window.removeEventListener('pointerup', onUp, true); window.removeEventListener('pointercancel', onCancel, true);
    const d = down; down = null; rect.hidden = true;
    if (!d || cancel || !env.canSelect() || env.kind() !== d.kind) return;
    if (d.box) { boxSelect(d.x, d.y, e.clientX, e.clientY, e.shiftKey); return; }
    if (d.moved) return;
    if (d.gizmo) {
      // 손잡이를 끌지 않고 누르기만 했다 → 손잡이 뒤에 있던 것을 고른다(이미 고른 것이면 그대로 둔다. Shift 면 넣고 빼기)
      if (!d.hit || env.gizmoDragged()) return;
      const cur = store.selection.kind === d.kind ? store.selection.ids : [];
      if (e.shiftKey || !cur.includes(d.hit.id)) setSelection(d.kind, [d.hit.id], e.shiftKey);
      return;
    }
    if (d.hit) setSelection(d.kind, [d.hit.id], e.shiftKey);
    else if (!e.shiftKey && store.selection.kind) store.clearSelection();
  }
  function onUp(e) { if (down && e.pointerId === down.pid) finish(e, false); }
  function onCancel(e) { if (down && e.pointerId === down.pid) finish(e, true); }
  dom.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || down || !env.canSelect()) return;
    const kind = env.kind(); if (!kind) return;
    const hit = viewport.pick(e.clientX, e.clientY, { kinds: [kind] });
    down = { pid: e.pointerId, x: e.clientX, y: e.clientY, kind, hit: hit ? { id: hit.id } : null, moved: false, box: false, gizmo: env.gizmoHot() };
    window.addEventListener('pointermove', onMove, true); window.addEventListener('pointerup', onUp, true); window.addEventListener('pointercancel', onCancel, true);
  });
  bus.on('tool:changed', () => { if (down) finish(null, true); });

  return { findObject, setSelection, rebuildMarks };
}
