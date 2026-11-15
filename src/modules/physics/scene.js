// 작업장에 보이는 것들: 장애물, 바닥 그림(선·색 칸), 전등. viewport.worldRoot 아래에 단색 메시로 만든다.
import * as THREE from 'three';
import { cylRadius } from './query.js';

const ACCENT = '#3f7fd1';
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
const unitRamp = (() => {   // 높은 쪽이 −Z, +Z 쪽으로 내려가는 쐐기 (크기 1×1×1, 가운데가 원점)
  const a = [-0.5, -0.5, -0.5], b = [0.5, -0.5, -0.5], c = [-0.5, -0.5, 0.5], d = [0.5, -0.5, 0.5], e = [-0.5, 0.5, -0.5], f = [0.5, 0.5, -0.5];
  const tris = [a, b, d, a, d, c, /*바닥*/ b, a, e, b, e, f, /*뒤*/ e, c, d, e, d, f, /*경사*/ a, c, e, /*옆*/ b, f, d];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3)); g.computeVertexNormals(); return g;
})();
const geoOf = (type) => (type === 'cylinder' ? unitCyl : type === 'ramp' ? unitRamp : unitBox);
const edgeCache = new Map();
const edgesOf = (type) => { let g = edgeCache.get(type); if (!g) { g = new THREE.EdgesGeometry(geoOf(type), 30); edgeCache.set(type, g); } return g; };
const noRay = () => {};

/** 선(점들을 이은 굵은 띠)의 납작한 모양. 모서리와 끝은 둥글게. */
export function ribbonGeometry(points, width, y) {
  const pos = []; const hw = width / 2;
  const tri = (a, b, c) => pos.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1]);
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1]; const dx = bx - ax, dz = bz - az; const L = Math.hypot(dx, dz); if (L < 1e-6) continue;
    const nx = -dz / L * hw, nz = dx / L * hw;
    const p1 = [ax + nx, az + nz], p2 = [ax - nx, az - nz], p3 = [bx + nx, bz + nz], p4 = [bx - nx, bz - nz];
    tri(p1, p3, p2); tri(p2, p3, p4); tri(p1, p2, p3); tri(p2, p4, p3);   // 양면
  }
  const N = 14;
  for (const [cx, cz] of points) for (let k = 0; k < N; k++) {
    const t0 = (k / N) * Math.PI * 2, t1 = ((k + 1) / N) * Math.PI * 2;
    tri([cx, cz], [cx + Math.sin(t0) * hw, cz + Math.cos(t0) * hw], [cx + Math.sin(t1) * hw, cz + Math.cos(t1) * hw]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nor = new Float32Array(pos.length); for (let i = 1; i < nor.length; i += 3) nor[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}
export function flatMaterial(color, order = 1) {
  return new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 * order, polygonOffsetUnits: -2 * order });
}

export function createScene(app) {
  const { viewport, store, bus } = app;
  const obGroup = new THREE.Group(); obGroup.name = 'obstacles';
  const floorGroup = new THREE.Group(); floorGroup.name = 'floor-art';
  const lightGroup = new THREE.Group(); lightGroup.name = 'lamps';
  viewport.worldRoot.add(floorGroup, obGroup, lightGroup);
  const meshes = new Map();   // id → Mesh

  function disposeGroup(g) { for (const c of [...g.children]) { g.remove(c); c.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); o.material?.dispose?.(); }); } }

  function applyObstacle(mesh, ob, pose) {
    const p = pose?.pos || ob.pos, q = pose?.quat || ob.quat || [0, 0, 0, 1];
    mesh.position.fromArray(p); mesh.quaternion.fromArray(q);
    const s = ob.size.map((x) => Math.max(0.2, Math.abs(x)));
    if (ob.type === 'cylinder') { const d = cylRadius(ob.size) * 2; mesh.scale.set(d, s[1], d); } else mesh.scale.fromArray(s);
  }
  function syncObstacles() {
    const obs = store.project.world.obstacles || {};
    for (const [id, m] of meshes) if (!obs[id] || m.userData.type !== obs[id].type) { obGroup.remove(m); m.material.dispose(); m.children[0]?.material.dispose(); meshes.delete(id); }
    for (const ob of Object.values(obs)) {
      let m = meshes.get(ob.id);
      if (!m) {
        m = new THREE.Mesh(geoOf(ob.type), new THREE.MeshStandardMaterial({ color: ob.color, roughness: 0.9, metalness: 0, flatShading: ob.type !== 'cylinder' }));
        m.castShadow = true; m.receiveShadow = true; m.userData.pick = { kind: 'obstacle', id: ob.id }; m.userData.type = ob.type;
        const line = new THREE.LineSegments(edgesOf(ob.type), new THREE.LineBasicMaterial({ color: ACCENT })); line.raycast = noRay; line.visible = false; line.scale.setScalar(1.01); m.add(line);
        meshes.set(ob.id, m); obGroup.add(m);
      }
      m.material.color.set(ob.color || '#b9a58c');
      applyObstacle(m, ob, null);
    }
    showSelection();
  }
  function syncFloor() {
    disposeGroup(floorGroup);
    const f = store.project.world.floor || {};
    (f.patches || []).forEach((P, i) => {
      const g = new THREE.PlaneGeometry(Math.max(0.1, P.w), Math.max(0.1, P.d)); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, flatMaterial(P.color || '#d9583f', 1)); m.position.set(P.x, 0.02 + i * 0.0005, P.z); m.receiveShadow = true; m.renderOrder = 1; floorGroup.add(m);
    });
    (f.lines || []).forEach((L, i) => {
      if (!L.points?.length) return;
      const m = new THREE.Mesh(ribbonGeometry(L.points, L.width || 2, 0.03 + i * 0.0005), flatMaterial(L.color || '#222222', 2)); m.receiveShadow = true; m.renderOrder = 2; floorGroup.add(m);
    });
  }
  function syncLights() {
    disposeGroup(lightGroup);
    for (const L of store.project.world.lights || []) {
      const g = new THREE.Group(); g.userData.lightId = L.id;
      const h = Math.max(4, L.pos[1]);
      const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0 });
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.4, 0.8, 20), mat('#77726a')); foot.position.y = 0.4;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, h, 10), mat('#77726a')); pole.position.y = h / 2;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(2.4, 18, 12), new THREE.MeshStandardMaterial({ color: '#f2c94c', emissive: '#f2c94c', emissiveIntensity: 0.25 + 0.45 * (L.power ?? 1), roughness: 1 })); bulb.position.y = h;
      const shade = new THREE.Mesh(new THREE.ConeGeometry(4.2, 3, 20, 1, true), mat('#d9583f')); shade.material.side = THREE.DoubleSide; shade.position.y = h + 2.2;
      for (const o of [foot, pole, bulb, shade]) { o.castShadow = true; g.add(o); }
      g.position.set(L.pos[0], 0, L.pos[2]); lightGroup.add(g);
    }
  }
  function showSelection() {
    const sel = store.selection; const on = new Set(sel.kind === 'obstacle' && !store.locked ? sel.ids : []);
    for (const [id, m] of meshes) if (m.children[0]) m.children[0].visible = on.has(id);
  }
  function sync() { syncObstacles(); syncFloor(); syncLights(); }

  bus.on('project:changed', (e) => { if (e.kinds.includes('world')) sync(); });
  bus.on('selection:changed', showSelection);
  bus.on('lock:changed', showSelection);
  sync();

  return {
    sync,
    /** 실행 중 움직이는 장애물의 자세를 화면에 반영 */
    setObstaclePose(id, pos, quat) { const m = meshes.get(id); const ob = store.project.world.obstacles[id]; if (m && ob) applyObstacle(m, ob, { pos, quat }); },
    resetPoses: syncObstacles,
    mesh(id) { return meshes.get(id) || null; },
  };
}
