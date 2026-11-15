// 자유 모양 고치기: 고치는 상태, 작업장 위의 점·선 표시, 마우스·키 처리.
import * as THREE from 'three';
import { faceNormal, triangulateFace, validFaces, smoothFaceCount, MAX_FACES } from './meshgeom.js';
import * as M from './meshops.js';

const SNAP = 0.5;   // 격자 맞추기 (cm)
const snap = (v) => Math.round(v / SNAP) * SNAP;
const INK = '#2b2a28', ACCENT = '#3f7fd1', WARN = '#e0a528', PAPER = '#fffdf8';
const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

export const TOOLS = {
  move: { label: '고르기·옮기기', short: '점·선·면을 고르고 끌어서 옮겨요', hint: '점·선·면을 눌러 고르고, 끌어서 옮겨요. Shift 를 누른 채 누르면 여러 개를 골라요.' },
  point: { label: '점 찍기', short: '누른 자리에 점이 생겨요', hint: '작업장을 누르면 그 자리에 점이 생겨요. 물체 위를 누르면 물체 겉에 붙어요.' },
  line: { label: '선 잇기', short: '점과 점을 선으로 이어요', hint: '점을 차례로 누르면 선으로 이어져요. 빈 곳을 누르면 새 점이 생겨요. Esc 를 누르면 끝나요.' },
  face: { label: '면 만들기', short: '점 3개 이상으로 면을 만들어요', hint: '점을 차례로 3개 이상 누른 다음, 첫 점을 다시 누르거나 Enter 를 누르면 면이 돼요. 빈 곳을 누르면 새 점이 생겨요.' },
  extrude: { label: '잡아당기기', short: '면을 끌어 튀어나오게 해요', hint: '면을 누른 채 끌면 면이 튀어나오면서 옆면이 생겨요. 반대로 끌면 안으로 들어가요.' },
};
export const TOOL_ORDER = ['point', 'line', 'face', 'move', 'extrude'];

export function createEditor(app) {
  const { viewport, store, ui, bus, keys } = app;
  const S = { partId: null, tool: 'move', sel: { verts: new Set(), edges: new Set(), faces: new Set() }, chain: [], planeY: 0, axis: null, drag: null, down: null, hover: null, work: null, self: false, committing: false, cancelIdle: false };
  const listeners = new Set();
  const emit = (type) => { for (const fn of [...listeners]) { try { fn(type); } catch (e) { console.error('[freeform]', e); } } };
  let seq = 0;

  // ---------- 작업장 위 표시 ----------
  const ov = new THREE.Group(); ov.name = 'freeform-overlay'; ov.visible = false;       // 물체 좌표(위치·회전)를 따라간다
  const ovWorld = new THREE.Group(); ovWorld.name = 'freeform-overlay-world'; ovWorld.visible = false;
  const mat = (o) => Object.assign(o, { depthTest: false, depthWrite: false, transparent: true });
  const lineObj = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial(mat({ vertexColors: true, opacity: 0.75 })));
  const fillObj = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(mat({ color: ACCENT, opacity: 0.38, side: THREE.DoubleSide })));
  const ptBack = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial(mat({ color: INK, size: 11, sizeAttenuation: false })));
  const ptFront = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial(mat({ vertexColors: true, size: 7, sizeAttenuation: false })));
  const chainObj = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial(mat({ color: WARN })));
  const ghost = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), new THREE.PointsMaterial(mat({ color: ACCENT, size: 9, sizeAttenuation: false, opacity: 0.8 })));
  const grid = new THREE.GridHelper(40, 40, '#b9ad97', '#cfc5b2'); grid.material.transparent = true; grid.material.opacity = 0.7; grid.material.depthWrite = false;
  fillObj.renderOrder = 996; lineObj.renderOrder = 997; chainObj.renderOrder = 998; ptBack.renderOrder = 999; ptFront.renderOrder = 1000; ghost.renderOrder = 1001;
  for (const o of [lineObj, fillObj, ptBack, ptFront, chainObj, ghost]) o.frustumCulled = false;
  ov.add(fillObj, lineObj, ptBack, ptFront); ovWorld.add(grid, chainObj, ghost);
  viewport.helpers.add(ov, ovWorld);
  const setAttr = (obj, name, arr, n) => obj.geometry.setAttribute(name, new THREE.Float32BufferAttribute(arr, n));
  const cInk = new THREE.Color(INK), cAcc = new THREE.Color(ACCENT), cWarn = new THREE.Color(WARN), cPaper = new THREE.Color(PAPER);

  // ---------- 지금 고치는 모양 읽기 ----------
  /** 크기(scale)를 점에 미리 곱해 둔 작업용 사본. frame(pos, quat) 기준 좌표. */
  function getWork() {
    const part = store.project.parts[S.partId];
    if (!part || part.geom?.type !== 'mesh') return null;
    const sig = `${part.pos}|${part.quat}|${part.scale}`;
    if (S.work && S.work.geom === part.geom && S.work.sig === sig) return S.work;
    const sc = part.scale || [1, 1, 1];
    const verts = (part.geom.verts || []).map((v) => [v[0] * sc[0], v[1] * sc[1], v[2] * sc[2]]);
    const faces = validFaces(verts, part.geom.faces).map((f) => f.slice());
    if (sc[0] * sc[1] * sc[2] < 0) faces.forEach((f) => f.reverse());   // 대칭 복사(뒤집힌 크기)면 면 방향을 바로잡는다
    const edges = (part.geom.edges || []).filter((e) => Array.isArray(e) && e[0] !== e[1] && e[0] >= 0 && e[1] >= 0 && e[0] < verts.length && e[1] < verts.length).map((e) => [e[0], e[1]]);
    const mesh = { verts, faces, edges, smooth: Math.max(0, Math.min(3, Math.round(Number(part.geom.smooth) || 0))) };
    const q = new THREE.Quaternion().fromArray(part.quat || [0, 0, 0, 1]);
    const m4 = new THREE.Matrix4().compose(new THREE.Vector3().fromArray(part.pos), q, new THREE.Vector3(1, 1, 1));
    const tris = [];
    mesh.faces.forEach((f, fi) => { for (const t of triangulateFace(verts, f)) tris.push({ a: t[0], b: t[1], c: t[2], f: fi }); });
    S.work = { geom: part.geom, sig, mesh, pos: part.pos.slice(), q, qInv: q.clone().invert(), mat: m4, inv: m4.clone().invert(), tris, table: M.edgeTable(mesh) };
    return S.work;
  }
  /** 고친 모양을 프로젝트에 적는다. 점들의 가운데가 물체의 중심이 되게 맞춘다(화면에서는 그대로 보인다). */
  function commit(label, mesh, frame, opts) {
    if (!S.partId || store.locked || !store.project.parts[S.partId]) return false;
    const r = (x) => Math.round(x * 1e4) / 1e4;
    const c = M.boundsCenter(mesh.verts);
    const verts = mesh.verts.map((v) => [r(v[0] - c[0]), r(v[1] - c[1]), r(v[2] - c[2])]);
    const off = new THREE.Vector3().fromArray(c).applyQuaternion(frame.q);
    const pos = [r(frame.pos[0] + off.x), r(frame.pos[1] + off.y), r(frame.pos[2] + off.z)];
    const geom = { type: 'mesh', verts, faces: mesh.faces.map((f) => f.slice()), edges: mesh.edges.map((e) => e.slice()), smooth: mesh.smooth | 0 };
    const id = S.partId;
    S.committing = true;
    let ok = false;
    try { ok = store.update(label, ['parts'], (p) => { const part = p.parts[id]; part.geom = geom; part.pos = pos; part.scale = [1, 1, 1]; }, opts || {}); } finally { S.committing = false; }
    return ok;
  }
  const selEmpty = () => !S.sel.verts.size && !S.sel.edges.size && !S.sel.faces.size;
  function clearSel() { S.sel.verts.clear(); S.sel.edges.clear(); S.sel.faces.clear(); }
  function pruneSel() {
    const w = getWork(); if (!w) { clearSel(); return; }
    for (const v of [...S.sel.verts]) if (v >= w.mesh.verts.length) S.sel.verts.delete(v);
    for (const k of [...S.sel.edges]) if (!w.table.has(k)) S.sel.edges.delete(k);
    for (const f of [...S.sel.faces]) if (f >= w.mesh.faces.length) S.sel.faces.delete(f);
    S.chain = S.chain.filter((v) => v < w.mesh.verts.length);
  }
  const toWorld = (w, v) => new THREE.Vector3(v[0], v[1], v[2]).applyMatrix4(w.mat);
  const viewDirLocal = (w) => viewport.camera.getWorldDirection(new THREE.Vector3()).applyQuaternion(w.qInv).toArray();

  function rebuildOverlay() {
    const w = S.partId ? getWork() : null;
    ov.visible = ovWorld.visible = !!w;
    if (!w) return;
    ov.position.fromArray(w.pos); ov.quaternion.copy(w.q);
    const { verts } = w.mesh;
    // 점
    const pp = [], pc = [];
    verts.forEach((v, i) => { pp.push(v[0], v[1], v[2]); const c = S.sel.verts.has(i) ? cAcc : S.chain.includes(i) ? cWarn : cPaper; pc.push(c.r, c.g, c.b); });
    for (const o of [ptBack, ptFront]) { o.geometry.dispose(); o.geometry = new THREE.BufferGeometry(); setAttr(o, 'position', pp, 3); }
    setAttr(ptFront, 'color', pc, 3);
    // 선
    const lp = [], lc = [];
    for (const [k, e] of w.table) { const a = verts[e.a], b = verts[e.b]; lp.push(a[0], a[1], a[2], b[0], b[1], b[2]); const c = S.sel.edges.has(k) ? cAcc : cInk; lc.push(c.r, c.g, c.b, c.r, c.g, c.b); }
    lineObj.geometry.dispose(); lineObj.geometry = new THREE.BufferGeometry(); setAttr(lineObj, 'position', lp, 3); setAttr(lineObj, 'color', lc, 3);
    // 고른 면
    const fp = [];
    for (const t of w.tris) if (S.sel.faces.has(t.f)) for (const i of [t.a, t.b, t.c]) fp.push(verts[i][0], verts[i][1], verts[i][2]);
    fillObj.geometry.dispose(); fillObj.geometry = new THREE.BufferGeometry(); setAttr(fillObj, 'position', fp, 3);
    updateGuides();
  }
  /** 이어 가는 중인 선, 미리 보기 점, 기준 평면 격자 */
  function updateGuides() {
    const w = S.partId ? getWork() : null; if (!w) return;
    const drawing = S.tool === 'point' || S.tool === 'line' || S.tool === 'face';
    grid.visible = drawing && S.planeY !== 0; grid.position.set(0, S.planeY, 0);
    const cp = [];
    for (const i of S.chain) { const v = w.mesh.verts[i]; if (v) { const p = toWorld(w, v); cp.push(p.x, p.y, p.z); } }
    if (cp.length && S.hover && drawing) cp.push(S.hover.x, S.hover.y, S.hover.z);
    chainObj.geometry.dispose(); chainObj.geometry = new THREE.BufferGeometry(); setAttr(chainObj, 'position', cp, 3);
    chainObj.visible = cp.length >= 6;
    ghost.visible = drawing && !!S.hover; if (S.hover) ghost.position.copy(S.hover);
  }

  // ---------- 집기 ----------
  function screenOf(world) {
    const r = viewport.dom.getBoundingClientRect(); const v = world.clone().project(viewport.camera);
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, z: v.z };
  }
  /** 작업장 좌표의 한 점이 이 모양의 면 뒤에 가려져 있는가. skip(면 번호) 가 참인 면은 따지지 않는다. */
  function occluded(w, world, skip) {
    const o = viewport.camera.getWorldPosition(new THREE.Vector3()).applyMatrix4(w.inv);
    const p = world.clone().applyMatrix4(w.inv); const dir = p.sub(o); const len = dir.length(); if (len < 1e-6) return false;
    const ray = new THREE.Ray(o, dir.multiplyScalar(1 / len));
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), hit = new THREE.Vector3();
    for (const t of w.tris) {
      if (skip(t.f)) continue;
      A.fromArray(w.mesh.verts[t.a]); B.fromArray(w.mesh.verts[t.b]); C.fromArray(w.mesh.verts[t.c]);
      if (ray.intersectTriangle(A, B, C, false, hit) && hit.distanceTo(o) < len - 0.02) return true;
    }
    return false;
  }
  /** 후보들 가운데 앞에서 보이는 것을 먼저 고른다. 보이는 것이 없으면 가려진 것(hidden:true)을 돌려준다. */
  function frontFirst(w, cands, skipOf) {
    let best = null, back = null;
    const better = (c, b) => !b || c.d < b.d - 2 || (Math.abs(c.d - b.d) <= 2 && c.z < b.z);
    for (const c of cands) {
      c.hidden = occluded(w, c.world, skipOf(c));
      if (c.hidden) { if (better(c, back)) back = c; } else if (better(c, best)) best = c;
    }
    return best || back;
  }
  function pickVert(x, y, radius = 11) {
    const w = getWork(); if (!w) return null; viewport.camera.updateMatrixWorld();
    const cands = [];
    w.mesh.verts.forEach((v, i) => {
      const world = toWorld(w, v); const s = screenOf(world); if (s.z > 1 || s.z < -1) return;
      const d = Math.hypot(s.x - x, s.y - y); if (d > radius) return;
      cands.push({ type: 'vert', id: i, d, z: s.z, world });
    });
    return frontFirst(w, cands, (c) => (fi) => w.mesh.faces[fi].includes(c.id));
  }
  function pickEdge(x, y, radius = 7) {
    const w = getWork(); if (!w) return null; viewport.camera.updateMatrixWorld();
    const cands = [];
    for (const [k, e] of w.table) {
      const A = toWorld(w, w.mesh.verts[e.a]), B = toWorld(w, w.mesh.verts[e.b]); const a = screenOf(A), b = screenOf(B);
      if (a.z > 1 || b.z > 1 || a.z < -1 || b.z < -1) continue;
      const dx = b.x - a.x, dy = b.y - a.y; const len2 = dx * dx + dy * dy; if (len2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
      const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y); if (d > radius) continue;
      const z = a.z + (b.z - a.z) * t;
      // 화면에서 고른 t 는 원근 때문에 3D 의 t 와 조금 다르지만, 집는 데는 충분하다
      cands.push({ type: 'edge', id: k, d, z, world: A.clone().lerp(B, t), faces: e.faces, ends: [e.a, e.b] });
    }
    return frontFirst(w, cands, (c) => (fi) => c.faces.includes(fi));
  }
  function pickFace(x, y) {
    const w = getWork(); if (!w) return null; viewport.camera.updateMatrixWorld();
    const ray = viewport.rayFrom(x, y).applyMatrix4(w.inv);
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), hit = new THREE.Vector3();
    let best = null;
    for (const t of w.tris) {
      A.fromArray(w.mesh.verts[t.a]); B.fromArray(w.mesh.verts[t.b]); C.fromArray(w.mesh.verts[t.c]);
      if (!ray.intersectTriangle(A, B, C, false, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (!best || d < best.d) best = { type: 'face', id: t.f, d, world: hit.clone().applyMatrix4(w.mat) };
    }
    return best;
  }
  /** 앞에서 보이는 점 → 보이는 선 → 면 → (면이 안 걸릴 때만) 가려진 점·선 */
  function pickAny(x, y) {
    const v = pickVert(x, y); if (v && !v.hidden) return v;
    const e = pickEdge(x, y); if (e && !e.hidden) return e;
    return pickFace(x, y) || v || e;
  }
  /** 점을 찍거나 이을 때 쓸 점: 앞에 면이 가로막고 있으면 뒤쪽 점은 집지 않는다 */
  function pickVertFront(x, y) { const v = pickVert(x, y); return v && v.hidden && pickFace(x, y) ? null : v; }
  /** 누른 자리의 3D 위치: 물체 겉과 기준 평면 중 가까운 쪽. 0.5cm 격자에 맞춘다. */
  function worldPointAt(x, y) {
    viewport.camera.updateMatrixWorld();
    const origin = viewport.rayFrom(x, y).origin;
    const surf = viewport.pick(x, y, { kinds: ['part'] });
    const pl = viewport.groundPoint(x, y, S.planeY);
    const dp = pl ? pl.distanceTo(origin) : Infinity; const ds = surf ? surf.distance : Infinity;
    if (ds === Infinity && (dp === Infinity || dp > 3000)) return null;
    if (ds < dp - 1e-3) return new THREE.Vector3(snap(surf.point.x), snap(surf.point.y), snap(surf.point.z));
    return new THREE.Vector3(snap(pl.x), S.planeY, snap(pl.z));
  }
  /** 광선과 가장 가까운, 직선(P + t·D) 위의 t */
  function lineParam(ray, P, D) {
    const w0 = P.clone().sub(ray.origin); const b = D.dot(ray.direction), d = D.dot(w0), e = ray.direction.dot(w0);
    const den = 1 - b * b; if (den < 1e-5) return null;
    return Math.max(-300, Math.min(300, (b * e - d) / den));
  }

  // ---------- 고르기 ----------
  const setOf = (hit) => (hit.type === 'vert' ? S.sel.verts : hit.type === 'edge' ? S.sel.edges : S.sel.faces);
  function selectOnly(type, id) { clearSel(); setOf({ type }).add(id); rebuildOverlay(); emit('info'); }

  // ---------- 동작 ----------
  function finishFace() {
    const w = getWork(); if (!w) return false;
    if (S.chain.length < 3) { ui.toast('점을 3개 이상 눌러야 면이 돼요.', 'warn'); return false; }
    const r = M.addFace(w.mesh, S.chain, viewDirLocal(w));
    S.chain = [];
    if (!r) { ui.toast('거기에는 이미 면이 있어요.', 'warn'); rebuildOverlay(); return false; }
    if (!commit('면 만들기', r.mesh, w)) return false;
    selectOnly('face', r.index);
    ui.setHint('면이 생겼어요! "잡아당기기"로 면을 끌면 덩어리가 돼요.');
    return true;
  }
  function deleteSelection() {
    const w = getWork(); if (!w) return false;
    if (selEmpty()) { ui.toast('지울 점·선·면을 먼저 골라 주세요.', 'info'); return false; }
    const m = M.removeSelection(w.mesh, S.sel);
    clearSel(); S.chain = [];
    return commit('고른 것 지우기', m, w);
  }
  function fill() {
    const w = getWork(); if (!w) return false;
    const r = M.fillFromSelection(w.mesh, S.sel, viewDirLocal(w));
    if (r.error) { ui.toast(r.error, 'warn'); return false; }
    if (!commit('면 채우기', r.mesh, w)) return false;
    selectOnly('face', r.index); return true;
  }
  function setSmooth(level) {
    const w = getWork(); if (!w) return false;
    level = Math.max(0, Math.min(3, Math.round(level)));
    if (level === w.mesh.smooth) return true;
    if (smoothFaceCount(w.mesh.faces, level) > MAX_FACES) { ui.toast('면이 2만 개를 넘어서 더 부드럽게 할 수 없어요. 단계를 낮춰 주세요.', 'warn'); emit('info'); return false; }
    return commit('부드럽게', { ...w.mesh, smooth: level }, w);
  }
  function applyExtrude(d) {
    const w = getWork(); if (!w) return false;
    const faces = [...S.sel.faces];
    if (!faces.length) { ui.toast('잡아당길 면을 먼저 골라 주세요.', 'info'); return false; }
    if (!Number.isFinite(d) || !d) return false;
    let m = w.mesh; for (const fi of faces) m = M.extrudeFace(m, fi, d);
    return commit('잡아당기기', m, w);
  }
  /** 고른 것의 가운데(작업장 좌표) | null */
  function selectionCenter() {
    const w = getWork(); if (!w) return null;
    const vs = [...M.selectionVerts(w.mesh, S.sel)]; if (!vs.length) return null;
    const c = new THREE.Vector3(); for (const i of vs) c.add(toWorld(w, w.mesh.verts[i]));
    return c.multiplyScalar(1 / vs.length).toArray();
  }
  /** 고른 것을 가운데가 (작업장 좌표) axis=0|1|2 의 value 에 오게 옮긴다 */
  function moveSelectionTo(axis, value) {
    const w = getWork(); const c = selectionCenter(); if (!w || !c || !Number.isFinite(value)) return false;
    const delta = new THREE.Vector3(); delta.setComponent(axis, value - c[axis]);
    if (delta.lengthSq() < 1e-10) return true;
    return commit('옮기기', M.moveVerts(w.mesh, M.selectionVerts(w.mesh, S.sel), delta.applyQuaternion(w.qInv).toArray()), w);
  }
  function counts() { const w = getWork(); return w ? { verts: w.mesh.verts.length, edges: w.table.size, faces: w.mesh.faces.length, smooth: w.mesh.smooth } : { verts: 0, edges: 0, faces: 0, smooth: 0 }; }

  // ---------- 도구 ----------
  function setTool(t) {
    if (!S.partId || !TOOLS[t]) return;
    S.tool = t; S.chain = []; S.hover = null;
    S.self = true;
    try { ui.setTool('freeform-' + t, { hint: TOOLS[t].hint, cursor: t === 'move' ? 'default' : 'crosshair', onCancel }); } finally { S.self = false; }
    viewport.container.style.cursor = t === 'move' ? 'default' : 'crosshair';
    ui.setHint(TOOLS[t].hint);
    rebuildOverlay(); emit('state');
  }
  function onCancel() { if (S.self || !S.partId) return; S.cancelIdle = S.tool === 'move' && selEmpty() && !S.chain.length; }
  bus.on('tool:changed', ({ tool }) => {
    if (!S.partId || S.self || tool.startsWith('freeform-')) return;
    if (tool !== 'select') { stopEdit(); return; }
    const idle = S.cancelIdle;
    // Esc 한 번: 하던 일을 멈추고 '고르기'로. 할 일이 없을 때 한 번 더 누르면 고치기가 끝난다.
    queueMicrotask(() => {
      if (!S.partId || ui.tool !== 'select') return;
      if (idle || ui.mode !== 'model' || store.locked || ui.leftTab('model') !== 'freeform') stopEdit();
      else { clearSel(); setTool('move'); }
    });
  });

  function startEdit(partId) {
    const part = store.project.parts[partId];
    if (!part || part.geom?.type !== 'mesh' || store.locked) return false;
    if (S.partId === partId) return true;
    if (S.partId) stopEdit();
    if (ui.mode !== 'model') ui.setMode('model');
    if (ui.leftTab('model') !== 'freeform') ui.setLeftTab('model', 'freeform');
    S.partId = partId; S.work = null; S.axis = null; S.drag = null; clearSel(); S.chain = [];
    store.clearSelection();
    setTool(validFaces(part.geom.verts || [], part.geom.faces).length ? 'move' : 'point');
    bus.emit('freeform:edit', { partId });
    return true;
  }
  function stopEdit() {
    const id = S.partId; if (!id) return;
    if (S.drag) { S.drag = null; store.endCoalesce(); }
    S.partId = null; S.work = null; S.chain = []; S.hover = null; clearSel();
    ov.visible = ovWorld.visible = false;
    if (ui.tool.startsWith('freeform-')) ui.setTool('select');
    viewport.container.style.cursor = '';
    const part = store.project.parts[id];
    if (part && part.geom?.type === 'mesh' && !store.locked) {
      if (!validFaces(part.geom.verts || [], part.geom.faces).length) {
        if (app.ops.removeParts([id])) ui.toast('면이 하나도 없는 모양은 눈에 보이지 않아서 지웠어요. 되돌리기를 누르면 다시 나와요.', 'info', 4200);
      } else if (ui.mode === 'model') store.select('part', [id]);
    }
    bus.emit('freeform:edit', { partId: null });
    emit('state');
  }

  // ---------- 마우스 ----------
  const usable = () => !!S.partId && !store.locked && ui.tool.startsWith('freeform-') && ui.mode === 'model';
  function onDown(e) {
    S.down = null;
    if (!usable() || e.button !== 0 || e.target !== viewport.dom) return;
    S.down = { x: e.clientX, y: e.clientY };
    const w = getWork(); if (!w) return;
    if (S.tool === 'move') {
      const hit = pickAny(e.clientX, e.clientY); if (!hit) return;
      e.stopPropagation();
      const set = setOf(hit);
      if (e.shiftKey) { if (set.has(hit.id)) set.delete(hit.id); else set.add(hit.id); } else if (!set.has(hit.id)) { clearSel(); set.add(hit.id); }
      S.drag = { type: 'move', base: w, grab: hit.world.clone(), key: `freeform-move-${++seq}`, moved: false, committed: false, last: null, verts: null };
      rebuildOverlay(); emit('info');
    } else if (S.tool === 'extrude') {
      const hit = pickFace(e.clientX, e.clientY); if (!hit) return;
      e.stopPropagation();
      clearSel(); S.sel.faces.add(hit.id);
      const n = new THREE.Vector3().fromArray(faceNormal(w.mesh.verts, w.mesh.faces[hit.id])).applyQuaternion(w.q).normalize();
      S.drag = { type: 'extrude', base: w, face: hit.id, grab: hit.world.clone(), normal: n, key: `freeform-extrude-${++seq}`, moved: false, committed: false, last: null };
      rebuildOverlay(); emit('info');
    }
  }
  function doDrag(e) {
    const d = S.drag; const w = d.base; viewport.camera.updateMatrixWorld();
    const ray = viewport.rayFrom(e.clientX, e.clientY);
    if (d.type === 'move') {
      if (!d.verts) d.verts = [...M.selectionVerts(w.mesh, S.sel)];
      if (!d.verts.length) return;
      const delta = new THREE.Vector3();
      if (S.axis) {
        const t = lineParam(ray, d.grab, AXES[S.axis]); if (t == null) return;
        delta.copy(AXES[S.axis]).multiplyScalar(snap(t));
      } else {
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(viewport.camera.getWorldDirection(new THREE.Vector3()), d.grab);
        const hit = ray.intersectPlane(plane, new THREE.Vector3()); if (!hit) return;
        delta.subVectors(hit, d.grab); delta.set(snap(delta.x), snap(delta.y), snap(delta.z));
      }
      if (d.last && delta.equals(d.last)) return;
      if (!d.committed && delta.lengthSq() === 0) return;
      d.last = delta.clone();
      if (commit('옮기기', M.moveVerts(w.mesh, d.verts, delta.clone().applyQuaternion(w.qInv).toArray()), w, { coalesce: d.key })) d.committed = true;
    } else {
      let t = lineParam(ray, d.grab, d.normal); if (t == null) return;
      t = snap(t);
      if (t === d.last || (!d.committed && t === 0)) return;
      d.last = t;
      if (commit('잡아당기기', t ? M.extrudeFace(w.mesh, d.face, t) : w.mesh, w, { coalesce: d.key })) d.committed = true;
      ui.setHint(`잡아당긴 길이: ${t} cm`);
    }
  }
  function onMove(e) {
    if (S.drag) {
      if (!S.partId || store.locked) { S.drag = null; return; }
      if (!S.drag.moved) { if (Math.hypot(e.clientX - S.down.x, e.clientY - S.down.y) < 4) return; S.drag.moved = true; }
      doDrag(e); return;
    }
    if (!usable()) return;
    const drawing = S.tool === 'point' || S.tool === 'line' || S.tool === 'face';
    if (!drawing) return;
    let hover = null;
    if (e.target === viewport.dom && e.buttons === 0) { const v = pickVertFront(e.clientX, e.clientY); hover = v ? v.world : worldPointAt(e.clientX, e.clientY); }
    S.hover = hover; updateGuides();
  }
  function onUp(e) {
    const down = S.down; S.down = null;
    if (S.drag) {
      const d = S.drag; S.drag = null;
      if (d.committed) store.endCoalesce();
      if (S.partId) { ui.setHint(TOOLS[S.tool].hint); emit('info'); }
      return;
    }
    if (!down || !usable() || e.button !== 0) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 4) return;   // 끌었으면 카메라를 돌린 것
    click(down.x, down.y, e.shiftKey);
  }
  /** 눌린 자리에 이미 있는 점 번호, 없으면 새 점을 넣은 모양을 돌려준다. → {mesh, index, isNew} | null */
  function vertAt(w, x, y) {
    const v = pickVertFront(x, y); if (v) return { mesh: w.mesh, index: v.id, isNew: false };
    const wp = worldPointAt(x, y);
    if (!wp) { ui.toast('거기에는 점을 찍을 수 없어요. 바닥이나 물체 위를 눌러 주세요.', 'info'); return null; }
    const r = M.addVert(w.mesh, wp.applyMatrix4(w.inv).toArray());
    return { mesh: r.mesh, index: r.index, isNew: true };
  }
  function click(x, y, shift) {
    const w = getWork(); if (!w) return;
    if (S.tool === 'move') { if (!shift && !selEmpty()) { clearSel(); rebuildOverlay(); emit('info'); } return; }
    if (S.tool === 'extrude') return;
    const t = vertAt(w, x, y); if (!t) return;
    if (S.tool === 'point') {
      if (t.isNew && !commit('점 찍기', t.mesh, w)) return;
      selectOnly('vert', t.index);
    } else if (S.tool === 'line') {
      let m = t.mesh; const from = S.chain[0];
      if (from !== undefined && from !== t.index) m = M.addEdge(m, from, t.index);
      if (m !== w.mesh && !commit(from !== undefined ? '선 잇기' : '점 찍기', m, w)) return;
      S.chain = [t.index]; selectOnly('vert', t.index);
    } else if (S.tool === 'face') {
      if (!t.isNew && t.index === S.chain[0] && S.chain.length >= 3) { finishFace(); return; }
      if (S.chain.includes(t.index)) { ui.toast(S.chain.length < 3 ? '이미 누른 점이에요. 다른 점을 눌러 주세요.' : '면을 끝내려면 맨 처음 점을 누르거나 Enter 를 눌러요.', 'info'); return; }
      if (t.isNew && !commit('점 찍기', t.mesh, w)) return;
      S.chain.push(t.index); clearSel(); rebuildOverlay(); emit('info');
    }
  }
  viewport.container.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  // ---------- 키 ----------
  const keyOk = () => !!S.partId && !store.locked && ui.mode === 'model';
  keys.on('Enter', () => { finishFace(); }, { when: () => keyOk() && S.tool === 'face' });
  keys.on('NumpadEnter', () => { finishFace(); }, { when: () => keyOk() && S.tool === 'face' });
  keys.on('Delete', () => { deleteSelection(); }, { when: keyOk });
  keys.on('Backspace', () => { deleteSelection(); }, { when: keyOk });
  function setAxis(a) { S.axis = a && S.axis !== a ? a : null; emit('state'); if (S.partId) ui.setHint(S.axis ? `${S.axis.toUpperCase()} 방향으로만 움직여요. 같은 키를 한 번 더 누르면 풀려요.` : TOOLS[S.tool].hint); }
  for (const a of ['x', 'y', 'z']) keys.on('Key' + a.toUpperCase(), () => { setAxis(a); }, { when: () => keyOk() && S.tool === 'move' });

  // ---------- 바깥 변화 따라가기 ----------
  bus.on('project:changed', (e) => {
    if (!S.partId) return;
    const part = store.project.parts[S.partId];
    if (!part || part.geom?.type !== 'mesh') { stopEdit(); return; }
    if (!S.committing) { if (e.source !== 'update') { S.chain = []; S.drag = null; } pruneSel(); }
    rebuildOverlay(); emit('info');
  });
  bus.on('selection:changed', (s) => { if (S.partId && s.kind) stopEdit(); });   // 다른 것을 고르면 고치기를 끝낸다
  bus.on('lock:changed', ({ locked }) => { if (locked && S.partId) stopEdit(); });
  bus.on('mode:changed', ({ mode }) => { if (S.partId && mode !== 'model') stopEdit(); });
  bus.on('lefttab:changed', ({ mode, tab }) => { if (S.partId && mode === 'model' && tab !== 'freeform') stopEdit(); });

  return {
    get partId() { return S.partId; }, get tool() { return S.tool; }, get axis() { return S.axis; }, get planeY() { return S.planeY; }, get chain() { return S.chain.slice(); },
    get selection() { return { verts: [...S.sel.verts], edges: [...S.sel.edges], faces: [...S.sel.faces] }; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    startEdit, stopEdit, setTool, finishFace, pickAt: pickAny, deleteSelection, fill, setSmooth, applyExtrude, selectionCenter, moveSelectionTo, counts, setAxis,
    setPlaneY(v) { S.planeY = Number.isFinite(v) ? Math.max(0, Math.min(200, snap(v))) : 0; updateGuides(); emit('info'); },
    /** 시험·다른 조각용: 번호로 고르기 */
    select(sel, additive) { if (!additive) clearSel(); for (const v of sel.verts || []) S.sel.verts.add(v); for (const k of sel.edges || []) S.sel.edges.add(k); for (const f of sel.faces || []) S.sel.faces.add(f); pruneSel(); rebuildOverlay(); emit('info'); },
    work: getWork,
  };
}
