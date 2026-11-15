// 3D 작업장의 뼈대: 장면, 카메라, 그리기 반복, 프로젝트의 물체를 화면에 맞추기, 집기(pick).
// 좌표: Y가 위, 1단위 = 1cm, 바닥은 y=0. 로봇의 앞은 +Z.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bus } from './bus.js';
import { store } from './store.js';
import { buildGeometry } from './geom.js';

let renderer, scene, camera, container, defaultControls;
const robotRoot = new THREE.Group(); robotRoot.name = 'robot';
const worldRoot = new THREE.Group(); worldRoot.name = 'world';     // 장애물·바닥 그림 (physics 조각이 채움)
const helpers = new THREE.Group(); helpers.name = 'helpers';       // 손잡이·안내선 등 (집기 대상 아님)
const bodyGroups = new Map();   // bodyId → Group
const partMeshes = new Map();   // partId → Mesh
const frameFns = new Set();
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let lastT = 0;

function bodyGroup(bodyId) {
  let g = bodyGroups.get(bodyId);
  if (!g) { g = new THREE.Group(); g.name = `body:${bodyId}`; g.userData.bodyId = bodyId; bodyGroups.set(bodyId, g); robotRoot.add(g); }
  return g;
}
function makeMaterial(part) {
  return new THREE.MeshStandardMaterial({ color: part.color || '#8fb7e8', roughness: 0.85, metalness: 0, flatShading: false, side: THREE.DoubleSide, transparent: !!part.hole, opacity: part.hole ? 0.45 : 1 });
}
function syncParts() {
  const p = store.project;
  for (const [id, mesh] of partMeshes) if (!p.parts[id]) { mesh.parent?.remove(mesh); mesh.material.dispose(); partMeshes.delete(id); }
  for (const part of Object.values(p.parts)) {
    let mesh = partMeshes.get(part.id);
    const geo = buildGeometry(part.geom);
    if (!mesh) { mesh = new THREE.Mesh(geo, makeMaterial(part)); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.pick = { kind: 'part', id: part.id }; partMeshes.set(part.id, mesh); }
    if (mesh.geometry !== geo) mesh.geometry = geo;
    mesh.material.color.set(part.color || '#8fb7e8'); mesh.material.transparent = !!part.hole; mesh.material.opacity = part.hole ? 0.45 : 1;
    mesh.position.fromArray(part.pos); mesh.quaternion.fromArray(part.quat); mesh.scale.fromArray(part.scale);
    mesh.visible = part.hidden !== true;
    const g = bodyGroup(part.bodyId || 'base'); if (mesh.parent !== g) g.add(mesh);
  }
  for (const [id, g] of bodyGroups) if (!p.bodies[id] && id !== 'base' && g.children.length === 0) { robotRoot.remove(g); bodyGroups.delete(id); }
  bus.emit('viewport:synced', {});
}
function resize() {
  const w = container.clientWidth || 1, hgt = container.clientHeight || 1;
  renderer.setSize(w, hgt, false); camera.aspect = w / hgt; camera.updateProjectionMatrix();
}
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (t - lastT) / 1000 || 0); lastT = t;
  for (const fn of [...frameFns]) { try { fn(dt); } catch (e) { console.error('[viewport] 프레임 함수 오류', e); } }
  defaultControls?.update();
  renderer.render(scene, camera);
}

export const viewport = {
  THREE,
  init(el) {
    container = el;
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.append(renderer.domElement); renderer.domElement.tabIndex = 0;
    scene = new THREE.Scene(); scene.background = new THREE.Color('#e9e3d6');
    camera = new THREE.PerspectiveCamera(50, 1, 0.5, 5000); camera.position.set(38, 32, 46); camera.lookAt(0, 4, 0);
    scene.add(new THREE.HemisphereLight('#ffffff', '#cdbfa6', 1.1));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(60, 120, 40); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -150; sc.right = 150; sc.top = 150; sc.bottom = -150; sc.near = 1; sc.far = 400;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.12;   // 그림자가 물체 겉에 줄무늬로 얼룩지지 않게
    scene.add(sun);
    scene.add(worldRoot, robotRoot, helpers);
    bodyGroup('base');
    defaultControls = new OrbitControls(camera, renderer.domElement); defaultControls.target.set(0, 4, 0);
    new ResizeObserver(resize).observe(container); resize();
    bus.on('project:changed', (e) => { if (e.kinds.includes('parts') || e.kinds.includes('bodies')) syncParts(); });
    bus.on('geom:registered', () => syncParts());
    syncParts();
    requestAnimationFrame(loop);
  },
  get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; },
  get dom() { return renderer.domElement; }, get container() { return container; },
  robotRoot, worldRoot, helpers,
  /** 기본 카메라 조작(OrbitControls)을 끈다. workspace 조각이 자기 조작으로 바꿀 때 부른다. */
  disableDefaultControls() { if (defaultControls) { defaultControls.dispose(); defaultControls = null; } },
  /** 몸체 묶음. 편집 중에는 제자리(단위 변환). 실행 중에는 물리가 setBodyPose 로 움직인다. 부품 3D 모델도 여기에 넣는다. */
  bodyGroup,
  partMesh(id) { return partMeshes.get(id) || null; },
  /** 실행 중: 몸체가 조립 자세에서 얼마나 움직였는지(월드 변환)를 적용한다. */
  setBodyPose(bodyId, pos, quat) { const g = bodyGroup(bodyId); g.position.fromArray(pos); g.quaternion.fromArray(quat); },
  resetBodyPoses() { for (const g of bodyGroups.values()) { g.position.set(0, 0, 0); g.quaternion.identity(); } },
  /** 조립 자세 좌표의 점/방향을 지금(실행 중) 월드 좌표로 바꾼다. */
  bodyToWorld(bodyId, pos, quat) {
    const g = bodyGroup(bodyId); g.updateMatrixWorld(true);
    const out = { pos: new THREE.Vector3().fromArray(pos).applyMatrix4(g.matrixWorld).toArray() };
    if (quat) out.quat = new THREE.Quaternion().setFromRotationMatrix(g.matrixWorld).multiply(new THREE.Quaternion().fromArray(quat)).toArray();
    return out;
  },
  /** 부품(component)이 지금 있는 월드 자세. 몸체에 안 붙었으면 null. {pos:[3], quat:[4]} */
  mountPose(compId) { const c = store.project.components[compId]; if (!c?.mount) return null; return viewport.bodyToWorld(c.mount.bodyId, c.mount.pos, c.mount.quat); },
  /** 매 프레임 부를 함수 등록. fn(dt초) → 해제 함수 */
  onFrame(fn) { frameFns.add(fn); return () => frameFns.delete(fn); },
  /** 화면 좌표(clientX, clientY) → 광선 */
  rayFrom(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera); return raycaster.ray.clone();
  },
  /** 화면 좌표 아래의 물체를 집는다. userData.pick = {kind,id} 가 달린 것만. opts.kinds 로 종류 제한.
   *  → {kind, id, point:Vector3, normal:Vector3(월드), object, distance} | null */
  pick(clientX, clientY, opts = {}) {
    viewport.rayFrom(clientX, clientY);
    const hits = raycaster.intersectObjects([robotRoot, worldRoot], true);
    for (const hit of hits) {
      let o = hit.object; let info = null;
      while (o) { if (o.userData.pick) { info = o.userData.pick; break; } o = o.parent; }
      if (!info || o.visible === false) continue;
      if (opts.kinds && !opts.kinds.includes(info.kind)) continue;
      if (opts.filter && !opts.filter(info, hit)) continue;
      const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      return { kind: info.kind, id: info.id, point: hit.point.clone(), normal, object: o, distance: hit.distance, hit };
    }
    return null;
  },
  /** 화면 좌표가 바닥(y=0)과 만나는 점 Vector3 | null */
  groundPoint(clientX, clientY, y = 0) {
    const ray = viewport.rayFrom(clientX, clientY); const pl = y === 0 ? ground : new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    const out = new THREE.Vector3(); return ray.intersectPlane(pl, out) ? out : null;
  },
  sync: syncParts,
};
