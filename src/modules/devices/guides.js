// 센서가 보는 방향 안내선(부품을 골랐을 때)과 실행 중 센서 광선 표시.
import * as THREE from 'three';
import { dimsOf } from './models.js';

const BLUE = '#3f7fd1', RED = '#e2725b';
const SPREAD = THREE.MathUtils.degToRad(7);   // behaviors.js 의 초음파 퍼짐과 같다
/** 안내선이 있는 센서와 그 길이(cm). 초음파는 너무 길어서 앞부분만 그린다. */
export function guideLength(type, props) {
  if (type === 'hcsr04') return Math.min(Math.max(Number(props?.range) || 400, 2), 60);
  if (type === 'ir') return Math.min(Math.max(Number(props?.range) || 15, 1), 100);
  if (type === 'line') return 5;
  if (type === 'color') return 8;
  return 0;
}
const lineMat = (color, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: false });
const fillMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
function segs(points, mat) { const g = new THREE.BufferGeometry().setFromPoints(points); const l = new THREE.LineSegments(g, mat); l.raycast = () => {}; l.renderOrder = 5; return l; }
function dispose(o) { o.traverse((x) => { x.geometry?.dispose(); x.material?.dispose?.(); }); }

/** 부품 기준 좌표(가운데 원점, +Z 가 보는 방향)로 그린 안내선 묶음 | null */
export function buildGuide(type, props) {
  const len = guideLength(type, props); if (!len) return null;
  const g = new THREE.Group(); g.name = 'devices-guide';
  const z0 = dimsOf(type)[2] / 2; const V = (x, y, z) => new THREE.Vector3(x, y, z);
  if (type === 'hcsr04') {
    // 부채꼴 두 장(가로·세로)으로 소리가 퍼지는 모양을 보여 준다
    const N = 8; const w = Math.tan(SPREAD) * len;
    for (const flat of [true, false]) {
      const pos = [0, 0, z0]; const idx = [];
      for (let i = 0; i <= N; i++) { const a = -SPREAD + (2 * SPREAD * i) / N; const s = Math.sin(a) * len, c = Math.cos(a) * len; pos.push(flat ? s : 0, flat ? 0 : s, z0 + c); if (i) idx.push(0, i, i + 1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, fillMat(BLUE, 0.2)); m.raycast = () => {}; m.renderOrder = 4; g.add(m);
    }
    g.add(segs([V(0, 0, z0), V(w, 0, z0 + len), V(0, 0, z0), V(-w, 0, z0 + len), V(0, 0, z0), V(0, w, z0 + len), V(0, 0, z0), V(0, -w, z0 + len), V(-w, 0, z0 + len), V(w, 0, z0 + len), V(0, -w, z0 + len), V(0, w, z0 + len)], lineMat(BLUE, 0.9)));
  } else {
    const t = Math.max(0.4, len * 0.06);
    g.add(segs([V(0, 0, z0), V(0, 0, z0 + len), V(-t, 0, z0 + len), V(t, 0, z0 + len), V(0, -t, z0 + len), V(0, t, z0 + len)], lineMat(BLUE, 0.95)));
  }
  return g;
}

export function createGuides(app, { mounted }) {
  const { store, viewport, runtime, bus, ui } = app;
  const h = ui.h;
  // ---------- 고른 부품의 안내선 (편집 중) ----------
  let guide = null, guideKey = '';
  function syncGuide() {
    const s = store.selection; const c = s.kind === 'component' && s.ids.length === 1 ? store.project.components[s.ids[0]] : null;
    const pose = c && !store.locked ? viewport.mountPose(c.id) : null;
    const key = pose ? `${c.type}:${guideLength(c.type, c.props)}` : '';
    if (key !== guideKey) { if (guide) { viewport.helpers.remove(guide); dispose(guide); guide = null; } guideKey = key; if (pose) { guide = buildGuide(c.type, c.props); if (guide) viewport.helpers.add(guide); } }
    if (guide && pose) { guide.position.fromArray(pose.pos); guide.quaternion.fromArray(pose.quat); }
  }
  bus.on('selection:changed', syncGuide); bus.on('lock:changed', syncGuide); bus.on('project:changed', syncGuide);

  // ---------- 실행 중 센서 광선 ----------
  let show = true; try { show = localStorage.getItem('robot.devices.rays') !== '0'; } catch (e) { /* 저장소를 못 써도 괜찮다 */ }
  const rays = new Map();   // compId → {line, dot}
  const rayRoot = new THREE.Group(); rayRoot.name = 'devices-rays'; viewport.helpers.add(rayRoot);
  function clearRays() { for (const r of rays.values()) { rayRoot.remove(r.line, r.dot); dispose(r.line); dispose(r.dot); } rays.clear(); }
  function rayOf(id) {
    let r = rays.get(id);
    if (!r) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]), lineMat(BLUE, 0.6)); line.raycast = () => {}; line.frustumCulled = false; line.renderOrder = 5;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshBasicMaterial({ color: RED, depthTest: false })); dot.raycast = () => {}; dot.renderOrder = 6;
      r = { line, dot }; rays.set(id, r); rayRoot.add(line, dot);
    }
    return r;
  }
  /** 지금 그려진 광선 정보(시험·다른 조각용) → [{id, from, to, hit}] */
  const rayInfo = [];
  function updateRays() {
    rayInfo.length = 0;
    const on = show && runtime.state !== 'stopped' && !runtime.direct;
    rayRoot.visible = on; if (!on) { if (rays.size) clearRays(); return; }
    const seen = new Set();
    for (const id of mounted()) {
      const b = runtime.behavior(id); if (!b?.probe) continue;
      let p = null; try { p = b.probe(); } catch (e) { p = null; }
      if (!p) continue;
      const hit = p.dist != null;
      const from = p.origin; const far = hit ? p.dist : Math.min(p.max || 100, 400);
      const to = hit && p.point ? p.point : [from[0] + p.dir[0] * far, from[1] + p.dir[1] * far, from[2] + p.dir[2] * far];
      const r = rayOf(id); seen.add(id);
      const a = r.line.geometry.attributes.position; a.setXYZ(0, from[0], from[1], from[2]); a.setXYZ(1, to[0], to[1], to[2]); a.needsUpdate = true;
      r.line.material.color.set(hit ? RED : BLUE); r.line.material.opacity = hit ? 0.95 : 0.45;
      r.dot.visible = hit; if (hit) r.dot.position.set(to[0], to[1], to[2]);
      rayInfo.push({ id, from: [...from], to: [...to], hit });
    }
    for (const [id, r] of rays) if (!seen.has(id)) { rayRoot.remove(r.line, r.dot); dispose(r.line); dispose(r.dot); rays.delete(id); }
  }
  viewport.onFrame(updateRays);
  bus.on('run:stop', () => { clearRays(); rayRoot.visible = false; syncBtn(); });

  // 켜고 끄는 단추: 실행 중이고, 광선을 보여 줄 센서(초음파·적외선)가 붙어 있을 때만 보인다
  const btn = h('button', { class: 'btn small devices-raybtn', title: '초음파·적외선 센서가 어디를 보는지 선으로 보여 줘요', onClick: () => setShow(!show) });
  btn.hidden = true; ui.viewportLayer().append(btn);
  const hasRaySensor = () => { for (const id of mounted()) { const t = store.project.components[id]?.type; if (t === 'hcsr04' || t === 'ir') return true; } return false; };
  function syncBtn() {
    btn.hidden = runtime.state === 'stopped' || runtime.direct || !hasRaySensor();
    btn.textContent = show ? '센서 선 숨기기' : '센서 선 보기'; btn.classList.toggle('on', show);
  }
  function setShow(v) { show = !!v; try { localStorage.setItem('robot.devices.rays', show ? '1' : '0'); } catch (e) { /* 괜찮다 */ } syncBtn(); updateRays(); }
  bus.on('run:start', syncBtn); bus.on('project:changed', syncBtn);
  syncGuide(); syncBtn();
  return { syncGuide, setShow, get show() { return show; }, rays: () => { updateRays(); return rayInfo.map((r) => ({ ...r })); }, guide: () => guide };
}
