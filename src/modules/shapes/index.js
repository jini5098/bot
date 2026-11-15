// shapes 조각: 기본 도형(prim)을 만들고, 놓고, 합치고, 깎는다.
//  - geom 'prim' 등록 (CONTRACT 4장의 모든 shape, 원점 중심, cm, 닫힌 입체)
//  - 모델링 모드 왼쪽 '도형' 탭 (도형 카드, 합치기/깎기/구멍 버튼)
//  - part 인스펙터의 '도형 설정' 구역 (치수, 색 견본, 구멍 도형)
//  - 공개 API: SHAPES, COLORS, createPart, union, subtract, setHole, sizeOf, icon
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPreview } from './preview.js';
import { icon } from './icons.js';

/** 추천 색: 차분한 단색 12개 */
export const COLORS = ['#e2725b', '#e9a23b', '#ecc94b', '#8fbf6a', '#4f9d69', '#58b0a8', '#6ea8dc', '#3f7fd1', '#8b7fd0', '#d58bb4', '#a9825f', '#8d9299'];

const F = {
  w: { key: 'w', label: '가로' }, h: { key: 'h', label: '높이' }, d: { key: 'd', label: '깊이' },
  r: { key: 'r', label: '반지름' },
};
/** 도형 종류 목록. params 는 기본 치수(cm), fields 는 설정 창에 보일 칸 */
export const SHAPES = [
  { id: 'box', label: '상자', params: { w: 6, h: 4, d: 6, bevel: 0 }, fields: [F.w, F.h, F.d, { key: 'bevel', label: '둥글기', min: 0, step: 0.1 }] },
  { id: 'cylinder', label: '원통', params: { r: 3, h: 6 }, fields: [F.r, F.h] },
  { id: 'sphere', label: '공', params: { r: 3 }, fields: [F.r] },
  { id: 'cone', label: '원뿔', params: { r: 3, h: 6 }, fields: [F.r, F.h] },
  { id: 'wedge', label: '쐐기', params: { w: 6, h: 4, d: 6 }, fields: [F.w, F.h, F.d] },
  { id: 'pyramid', label: '피라미드', params: { w: 6, h: 5, d: 6 }, fields: [F.w, F.h, F.d] },
  { id: 'torus', label: '도넛', params: { r: 3, tube: 1 }, fields: [F.r, { key: 'tube', label: '굵기' }] },
  { id: 'capsule', label: '알약', params: { r: 2, h: 7 }, fields: [F.r, F.h] },
  { id: 'tube', label: '파이프', params: { r: 3, inner: 2, h: 5 }, fields: [{ key: 'r', label: '바깥 반지름' }, { key: 'inner', label: '안쪽 반지름' }, F.h] },
  { id: 'hemisphere', label: '반구', params: { r: 3 }, fields: [F.r] },
  { id: 'wheel', label: '바퀴', params: { r: 3, w: 2.5 }, fields: [F.r, { key: 'w', label: '폭' }] },
];
const SHAPE_OF = Object.fromEntries(SHAPES.map((s) => [s.id, s]));
const MIN = 0.1, MAX = 300;
const num = (v, d) => (Number.isFinite(+v) ? +v : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r3 = (v) => Math.round(v * 1000) / 1000;

/** 치수를 쓸 수 있는 값으로 다듬는다(빠진 값 채우기, 너무 작거나 서로 안 맞는 값 고치기). */
export function sanitize(shape, params = {}) {
  const def = SHAPE_OF[shape] || SHAPE_OF.box; const out = {};
  for (const k of Object.keys(def.params)) out[k] = r3(clamp(num(params[k], def.params[k]), k === 'bevel' ? 0 : MIN, MAX));
  if (def.id === 'box') out.bevel = r3(clamp(out.bevel, 0, Math.min(out.w, out.h, out.d) / 2));
  if (def.id === 'torus') out.tube = Math.min(out.tube, out.r);
  if (def.id === 'capsule') out.h = Math.max(out.h, r3(out.r * 2));
  if (def.id === 'tube') out.inner = r3(clamp(out.inner, 0.05, out.r - 0.05));
  return out;
}
/** 도형이 차지하는 크기 [가로 x, 높이 y, 깊이 z] (cm, 배율 적용 전) */
export function sizeOf(shape, params) {
  const p = sanitize(shape, params);
  switch (shape) {
    case 'cylinder': case 'cone': case 'capsule': case 'tube': return [p.r * 2, p.h, p.r * 2];
    case 'sphere': return [p.r * 2, p.r * 2, p.r * 2];
    case 'torus': return [(p.r + p.tube) * 2, p.tube * 2, (p.r + p.tube) * 2];
    case 'hemisphere': return [p.r * 2, p.r, p.r * 2];
    case 'wheel': return [p.w, p.r * 2, p.r * 2];
    default: return [p.w, p.h, p.d];
  }
}

// ---------------------------------------------------------------- 모양 만들기
const SEG = 40;   // 원 한 바퀴 분할 수
/** 삼각형 목록(Float 배열 9개씩)의 부호 있는 부피 */
function signedVolume(a) {
  let v = 0;
  for (let i = 0; i < a.length; i += 9) {
    v += a[i] * (a[i + 4] * a[i + 8] - a[i + 5] * a[i + 7]) - a[i + 1] * (a[i + 3] * a[i + 8] - a[i + 5] * a[i + 6]) + a[i + 2] * (a[i + 3] * a[i + 7] - a[i + 4] * a[i + 6]);
  }
  return v / 6;
}
function flipWinding(a) { for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; } }
/** 넓이가 없는 삼각형을 뺀다 */
function dropDegenerate(a, eps = 1e-10) {
  const out = [];
  for (let i = 0; i < a.length; i += 9) {
    const ux = a[i + 3] - a[i], uy = a[i + 4] - a[i + 1], uz = a[i + 5] - a[i + 2], vx = a[i + 6] - a[i], vy = a[i + 7] - a[i + 1], vz = a[i + 8] - a[i + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz > eps) for (let k = 0; k < 9; k++) out.push(a[i + k]);
  }
  return out;
}
/** 삼각형 목록 → 바깥을 보는 닫힌 입체 BufferGeometry. crease: 'flat' 또는 꺾임 각도(도) */
function solid(tris, crease = 40) {
  const a = dropDegenerate(tris);
  if (signedVolume(a) < 0) flipWinding(a);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
  if (crease === 'flat') g.computeVertexNormals(); else g = toCreasedNormals(g, (crease * Math.PI) / 180);
  return g;
}
/** 옆모습 선 [[반지름, y], ...] 을 Y축으로 한 바퀴 돌린 삼각형 목록. 이음매가 정확히 맞아 구멍이 없다. */
function revolve(profile, segs = SEG) {
  const cs = [], sn = []; for (let i = 0; i < segs; i++) { const t = (i / segs) * Math.PI * 2; cs.push(Math.cos(t)); sn.push(Math.sin(t)); }
  const out = [];
  const P = (r, y, i) => [r * cs[i], y, r * sn[i]];
  for (let k = 0; k + 1 < profile.length; k++) {
    const [ra, ya] = profile[k], [rb, yb] = profile[k + 1];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const A = P(ra, ya, i), B = P(rb, yb, i), C = P(rb, yb, j), D = P(ra, ya, j);
      if (rb > 0) out.push(...A, ...B, ...C);
      if (ra > 0) out.push(...A, ...C, ...D);
    }
  }
  return out;
}
/** 볼록한 도형: 면(꼭짓점 배열)들을 삼각형으로. 각 삼각형이 중심 바깥을 보게 맞춘다. */
function convex(faces) {
  const out = []; const o = [0, 0, 0]; let cnt = 0;
  for (const f of faces) for (const v of f) { o[0] += v[0]; o[1] += v[1]; o[2] += v[2]; cnt++; }
  o[0] /= cnt; o[1] /= cnt; o[2] /= cnt;   // 도형 안쪽의 한 점
  for (const f of faces) for (let i = 1; i + 1 < f.length; i++) {
    const a = f[0], b = f[i], c = f[i + 1];
    const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    const m = [(a[0] + b[0] + c[0]) / 3 - o[0], (a[1] + b[1] + c[1]) / 3 - o[1], (a[2] + b[2] + c[2]) / 3 - o[2]];
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] >= 0) out.push(...a, ...b, ...c); else out.push(...a, ...c, ...b);
  }
  return out;
}
function arc(cx, cy, rad, from, to, steps) { const pts = []; for (let i = 0; i <= steps; i++) { const t = from + ((to - from) * i) / steps; pts.push([Math.max(0, cx + rad * Math.cos(t)), cy + rad * Math.sin(t)]); } return pts; }
const H = Math.PI / 2;

function buildPrim(geom) {
  const shape = SHAPE_OF[geom.shape] ? geom.shape : 'box';
  const p = sanitize(shape, geom.params);
  switch (shape) {
    case 'box': {
      const src = p.bevel > 0.01 ? new RoundedBoxGeometry(p.w, p.h, p.d, 5, Math.min(p.bevel, Math.min(p.w, p.h, p.d) / 2 - 0.001)) : new THREE.BoxGeometry(p.w, p.h, p.d);
      const ni = src.toNonIndexed(); const tris = Array.from(ni.attributes.position.array); src.dispose(); ni.dispose();
      return solid(tris, p.bevel > 0.01 ? 40 : 'flat');
    }
    case 'cylinder': return solid(revolve([[0, -p.h / 2], [p.r, -p.h / 2], [p.r, p.h / 2], [0, p.h / 2]]));
    case 'cone': return solid(revolve([[0, -p.h / 2], [p.r, -p.h / 2], [0, p.h / 2]]), 50);
    case 'sphere': { const pr = arc(0, 0, p.r, -H, H, 24); pr[0][0] = 0; pr[24][0] = 0; return solid(revolve(pr), 60); }
    case 'hemisphere': { const pr = arc(0, -p.r / 2, p.r, 0, H, 14); pr[14][0] = 0; return solid(revolve([[0, -p.r / 2], ...pr])); }
    case 'capsule': {
      const y = p.h / 2 - p.r; const lo = arc(0, -y, p.r, -H, 0, 12), hi = arc(0, y, p.r, 0, H, 12); lo[0][0] = 0; hi[12][0] = 0;
      return solid(revolve(y > 1e-4 ? [...lo, ...hi] : [...lo, ...hi.slice(1)]), 60);
    }
    case 'torus': { const pr = arc(p.r, 0, p.tube, 0, Math.PI * 2, 20); pr[20] = pr[0]; return solid(revolve(pr, 48), 60); }
    case 'tube': return solid(revolve([[p.inner, -p.h / 2], [p.r, -p.h / 2], [p.r, p.h / 2], [p.inner, p.h / 2], [p.inner, -p.h / 2]]));
    case 'wheel': {
      // 타이어 모서리를 살짝 깎고, 가운데(휠)는 조금 들어가게. 축은 X.
      const hw = p.w / 2, c = Math.min(p.r * 0.14, hw * 0.45), ins = Math.min(hw * 0.3, p.r * 0.12), r1 = p.r * 0.56, r2 = p.r * 0.64;
      const g = solid(revolve([[0, -hw + ins], [r1, -hw + ins], [r2, -hw], [p.r - c, -hw], [p.r, -hw + c], [p.r, hw - c], [p.r - c, hw], [r2, hw], [r1, hw - ins], [0, hw - ins]]), 25);
      g.rotateZ(-H); return g;
    }
    case 'wedge': {
      const x = p.w / 2, y = p.h / 2, z = p.d / 2;
      const a0 = [-x, -y, -z], b0 = [-x, -y, z], c0 = [-x, y, -z], a1 = [x, -y, -z], b1 = [x, -y, z], c1 = [x, y, -z];
      return solid(convex([[a0, b0, c0], [a1, b1, c1], [a0, a1, b1, b0], [a0, a1, c1, c0], [c0, c1, b1, b0]]), 'flat');
    }
    case 'pyramid': {
      const x = p.w / 2, y = p.h / 2, z = p.d / 2; const t = [0, y, 0];
      const q = [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]];
      return solid(convex([q, [q[0], q[1], t], [q[1], q[2], t], [q[2], q[3], t], [q[3], q[0], t]]), 'flat');
    }
  }
  return null;
}

// ---------------------------------------------------------------- 합치기 · 깎기 계산
let csgLib = null;
async function loadCsg() { if (!csgLib) csgLib = await import('three-bvh-csg'); return csgLib; }
function partMatrix(part) { return new THREE.Matrix4().compose(new THREE.Vector3(...part.pos), new THREE.Quaternion(...part.quat), new THREE.Vector3(...part.scale)); }

export async function init(app) {
  const { store, ui, viewport, bus } = app; const h = ui.h;
  app.geom.registerGeom('prim', { build: buildPrim });

  /** 물체를 월드(조립 자세) 좌표의 삼각형 덩어리로 (position 만) */
  function worldGeometry(part) {
    const src = app.geom.buildGeometry(part.geom);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    if (src.index) g.setIndex(src.index.clone());
    const ni = g.index ? g.toNonIndexed() : g;
    const m = partMatrix(part); ni.applyMatrix4(m);
    const a = ni.attributes.position.array;
    if (signedVolume(a) < 0) flipWinding(a);
    ni.computeBoundingBox();
    return ni;
  }
  const volumeOf = (g) => Math.abs(signedVolume(g.attributes.position.array));
  function boxesTouch(a, b, tol = 0.01) { return a.min.x <= b.max.x + tol && b.min.x <= a.max.x + tol && a.min.y <= b.max.y + tol && b.min.y <= a.max.y + tol && a.min.z <= b.max.z + tol && b.min.z <= a.max.z + tol; }
  function csg(lib, ga, gb, op) {
    const ev = new lib.Evaluator(); ev.attributes = ['position']; ev.useGroups = false;
    const A = new lib.Brush(ga), B = new lib.Brush(gb); A.updateMatrixWorld(); B.updateMatrixWorld();
    const res = ev.evaluate(A, B, op);
    let g = res.geometry; if (g.index) g = g.toNonIndexed();
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(dropDegenerate(Array.from(g.attributes.position.array), 1e-14), 3));
    out.computeBoundingBox();
    return out;
  }
  /** 월드 좌표 삼각형 → {geom:{type:'baked',...}, pos} (중심을 원점으로 옮기고, 꺾인 모서리는 날카롭게 남긴다) */
  function bake(g) {
    g.computeBoundingBox(); const c = new THREE.Vector3(); g.boundingBox.getCenter(c);
    const t = g.clone(); t.translate(-c.x, -c.y, -c.z);
    const merged = mergeVertices(toCreasedNormals(t, (38 * Math.PI) / 180), 1e-4);
    const positions = Array.from(merged.attributes.position.array, (v) => Math.round(v * 1e4) / 1e4);
    return { geom: { type: 'baked', positions, indices: Array.from(merged.index.array) }, pos: [r3(c.x), r3(c.y), r3(c.z)] };
  }
  function applyBaked(part, baked) { part.geom = baked.geom; part.pos = baked.pos; part.quat = [0, 0, 0, 1]; part.scale = [1, 1, 1]; part.hole = false; }
  const KINDS = ['parts', 'bodies', 'joints', 'components', 'wires'];
  const selectedParts = (ids) => (ids || (store.selection.kind === 'part' ? store.selection.ids : [])).map((id) => store.project.parts[id]).filter(Boolean);
  const fail = (msg) => { ui.toast(msg, 'warn', 3600); return null; };
  const lockedMsg = () => fail('실행 중에는 바꿀 수 없어요. 먼저 정지를 눌러 주세요.');
  let busy = false;

  /** 합치기: 고른 물체(구멍 도형 제외)를 하나로. → 결과 partId | null */
  async function union(ids) {
    if (store.locked) return lockedMsg();
    if (busy) return null;
    const parts = selectedParts(ids).filter((p) => !p.hole);
    if (parts.length < 2) return fail('합칠 물체를 두 개 이상 골라 주세요. (Shift 를 누른 채 누르면 여러 개를 고를 수 있어요)');
    busy = true;
    try {
      const lib = await loadCsg();
      const gs = parts.map(worldGeometry);
      // 모두 서로 닿아 이어져 있는지(경계 상자로) 확인
      const seen = new Set([0]); const queue = [0];
      while (queue.length) { const i = queue.pop(); for (let j = 0; j < gs.length; j++) if (!seen.has(j) && boxesTouch(gs[i].boundingBox, gs[j].boundingBox)) { seen.add(j); queue.push(j); } }
      if (seen.size < gs.length) return fail('서로 떨어져 있는 물체가 있어요. 겹치게 놓은 다음 다시 합쳐 주세요.');
      let acc = gs[0];
      for (let i = 1; i < gs.length; i++) acc = csg(lib, acc, gs[i], lib.ADDITION);
      if (acc.attributes.position.count < 12) return fail('합치지 못했어요. 물체를 조금 옮긴 다음 다시 해 보세요.');
      const baked = bake(acc); const keep = parts[0].id; const rest = parts.slice(1).map((p) => p.id);
      const ok = store.update('합치기', KINDS, (p) => {
        const first = p.parts[keep];
        for (const c of Object.values(p.components)) if (c.mount && rest.includes(c.mount.partId)) { c.mount.partId = keep; c.mount.bodyId = first.bodyId; }   // 붙어 있던 부품은 그대로 따라온다
        for (const id of rest) app.ops.raw.removePart(p, id);
        applyBaked(first, baked);
      });
      if (!ok) return null;
      store.select('part', [keep]); ui.toast('하나로 합쳤어요.', 'ok');
      return keep;
    } catch (e) { console.error('[shapes] 합치기 실패', e); return fail('합치지 못했어요. 물체를 조금 옮긴 다음 다시 해 보세요.'); } finally { busy = false; }
  }

  /** 깎기: 고른 것 안의 구멍 도형을 나머지 물체에서 뺀다. → 깎인 partId 배열 | null */
  async function subtract(ids) {
    if (store.locked) return lockedMsg();
    if (busy) return null;
    const all = selectedParts(ids); const holes = all.filter((p) => p.hole), solids = all.filter((p) => !p.hole);
    if (!holes.length) return fail('구멍 도형을 같이 골라 주세요. 깎아 낼 모양을 고르고 "구멍 도형으로"를 누르면 돼요.');
    if (!solids.length) return fail('깎일 물체도 같이 골라 주세요.');
    busy = true;
    try {
      const lib = await loadCsg();
      const hg = holes.map(worldGeometry); const results = []; let vanished = false;
      for (const s of solids) {
        let g = worldGeometry(s); const v0 = volumeOf(g); let cut = false;
        for (const hgeo of hg) { if (!boxesTouch(g.boundingBox, hgeo.boundingBox, 0)) continue; g = csg(lib, g, hgeo, lib.SUBTRACTION); cut = true; if (g.attributes.position.count < 12) break; }
        if (!cut) continue;
        const v1 = g.attributes.position.count < 12 ? 0 : volumeOf(g);
        if (v1 < Math.max(1e-4, v0 * 1e-4)) { vanished = true; continue; }
        if (Math.abs(v1 - v0) < Math.max(1e-5, v0 * 1e-5)) continue;   // 닿기만 하고 깎인 곳이 없다
        results.push({ id: s.id, baked: bake(g) });
      }
      if (!results.length) return fail(vanished ? '구멍 도형이 물체를 전부 덮어서 남는 게 없어요. 구멍 도형을 작게 하거나 옮겨 주세요.' : '구멍 도형이 물체와 겹치지 않아요. 구멍 도형을 물체 안으로 옮겨 주세요.');
      const holeIds = holes.map((p) => p.id);
      const ok = store.update('깎기', KINDS, (p) => {
        for (const r of results) applyBaked(p.parts[r.id], r.baked);
        for (const id of holeIds) app.ops.raw.removePart(p, id);
      });
      if (!ok) return null;
      const out = results.map((r) => r.id);
      store.select('part', out); ui.toast('구멍 도형 모양대로 깎았어요.', 'ok');
      return out;
    } catch (e) { console.error('[shapes] 깎기 실패', e); return fail('깎지 못했어요. 구멍 도형을 조금 옮긴 다음 다시 해 보세요.'); } finally { busy = false; }
  }

  /** 구멍 도형으로 바꾸거나 되돌린다. value 를 안 주면 뒤집는다. */
  function setHole(ids, value) {
    if (store.locked) return lockedMsg();
    const parts = selectedParts(ids); if (!parts.length) return fail('먼저 물체를 골라 주세요.');
    const v = value == null ? !parts.every((p) => p.hole) : !!value; const list = parts.map((p) => p.id);
    const ok = store.update(v ? '구멍 도형으로' : '보통 물체로', ['parts'], (p) => { for (const id of list) p.parts[id].hole = v; });
    return ok ? v : null;
  }

  // ---------------------------------------------------------------- 도형 놓기
  let colorTurn = 0;
  function nextColor() { const c = COLORS[colorTurn % COLORS.length]; colorTurn++; return c; }
  function uniqueName(label) { const names = new Set(Object.values(store.project.parts).map((p) => p.name)); let i = 1; while (names.has(`${label} ${i}`)) i++; return `${label} ${i}`; }
  /** 도형 물체를 만든다. pos 를 안 주면 원점 바닥 위. → partId | null */
  function createPart(shape, opts = {}) {
    const def = SHAPE_OF[shape]; if (!def) { console.warn('[shapes] 모르는 도형:', shape); return null; }
    const params = sanitize(shape, { ...def.params, ...(opts.params || {}) });
    const size = sizeOf(shape, params);
    const id = app.uid('p');
    const bodyId = opts.bodyId && store.project.bodies[opts.bodyId] ? opts.bodyId : 'base';
    const part = {
      id, name: opts.name || uniqueName(def.label), bodyId, geom: { type: 'prim', shape, params },
      pos: opts.pos ? [...opts.pos] : [0, r3(size[1] / 2), 0], quat: opts.quat ? [...opts.quat] : [0, 0, 0, 1], scale: [1, 1, 1],
      color: opts.color || nextColor(), material: opts.material || 'normal', hole: !!opts.hole, group: null, hidden: false,
    };
    const ok = store.update(`${def.label} 놓기`, ['parts'], (p) => { p.parts[id] = part; });
    if (!ok) return null;
    if (opts.select !== false) store.select('part', [id]);
    return id;
  }
  const snap = (v) => Math.round(v * 2) / 2;
  /** 바닥의 (x,z) 에 올려놓는다. 같은 자리에 이미 물체가 있으면 조금 옆으로. */
  function placeOnGround(shape, x, z, baseY = 0, nudge = true) {
    if (store.locked) return lockedMsg();
    const def = SHAPE_OF[shape]; const size = sizeOf(shape, def.params);
    x = snap(clamp(x, -200, 200)); z = snap(clamp(z, -200, 200));
    if (nudge) { const taken = () => Object.values(store.project.parts).some((p) => Math.abs(p.pos[0] - x) < 1 && Math.abs(p.pos[2] - z) < 1); let n = 0; while (taken() && n++ < 30) { x += 3; z += 3; } }
    return createPart(shape, { pos: [x, r3(baseY + size[1] / 2), z] });
  }
  function placeAtCenter(shape) {
    const r = viewport.dom.getBoundingClientRect();
    const g = viewport.groundPoint(r.left + r.width / 2, r.top + r.height / 2);
    const far = !g || Math.hypot(g.x, g.z) > 200;
    return placeOnGround(shape, far ? 0 : g.x, far ? 0 : g.z);
  }

  // ---- 카드를 작업장으로 끌어다 놓기 (도구 'place-shape')
  let drag = null;
  const preview = buildPreview(app, THREE);
  function dropSpot(e) {
    const r = viewport.dom.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return null;
    if (document.elementFromPoint(e.clientX, e.clientY) !== viewport.dom) return null;
    // 물체의 윗면을 가리키면 그 위에, 아니면 바닥에
    const hit = viewport.pick(e.clientX, e.clientY, { kinds: ['part'] });
    if (hit && hit.normal.y > 0.7 && hit.point.y < 150) return { x: snap(hit.point.x), z: snap(hit.point.z), y: r3(hit.point.y) };
    const g = viewport.groundPoint(e.clientX, e.clientY);
    if (!g || Math.hypot(g.x, g.z) > 400) return null;
    return { x: snap(g.x), z: snap(g.z), y: 0 };
  }
  function endDrag() {
    if (!drag) return; const d = drag; drag = null;
    window.removeEventListener('pointermove', onDragMove, true); window.removeEventListener('pointerup', onDragUp, true); window.removeEventListener('pointercancel', onDragCancel, true);
    d.card.classList.remove('shapes-dragging'); document.body.classList.remove('shapes-grabbing'); preview.hide();
    if (d.active && ui.tool === 'place-shape') ui.setTool('select');
  }
  function onDragMove(e) {
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      if (store.locked) { endDrag(); lockedMsg(); return; }
      drag.active = true; drag.card.classList.add('shapes-dragging'); document.body.classList.add('shapes-grabbing');
      ui.setTool('place-shape', { hint: '놓고 싶은 곳에서 마우스를 떼면 도형이 놓여요. 그만두려면 Esc 를 눌러요.', cursor: 'grabbing', onCancel: () => endDrag() });
    }
    const s = dropSpot(e); drag.spot = s;
    if (s) preview.show(drag.shape, SHAPE_OF[drag.shape].params, [s.x, s.y + sizeOf(drag.shape, SHAPE_OF[drag.shape].params)[1] / 2, s.z], COLORS[colorTurn % COLORS.length]); else preview.hide();
  }
  function onDragUp(e) {
    if (!drag) return; const d = drag;
    if (!d.active) { endDrag(); return; }   // 끌지 않았으면 click 이 처리한다
    e.stopPropagation();   // 작업장의 다른 도구가 이 '떼기'를 누르기로 알지 않게
    const s = dropSpot(e); d.suppressClick(); endDrag();
    if (s) placeOnGround(d.shape, s.x, s.z, s.y, false);
  }
  function onDragCancel() { endDrag(); }
  function startDrag(e, shape, card, suppressClick) {
    if (e.button !== 0) return; endDrag();
    drag = { shape, card, x: e.clientX, y: e.clientY, active: false, spot: null, suppressClick };
    window.addEventListener('pointermove', onDragMove, true); window.addEventListener('pointerup', onDragUp, true); window.addEventListener('pointercancel', onDragCancel, true);
  }
  bus.on('lock:changed', ({ locked }) => { if (locked) endDrag(); });

  // ---------------------------------------------------------------- 화면: 왼쪽 '도형' 탭
  injectStyle();
  const tab = ui.addLeftTab('model', 'shapes', '도형');
  const cards = SHAPES.map((s, i) => {
    let skip = false;
    const card = h('button', { class: 'card pick shapes-card', type: 'button', title: `${s.label}: 누르면 가운데에 놓고, 끌면 원하는 곳에 놓아요`, dataset: { shape: s.id } },
      h('span', { class: 'shapes-icon', html: icon(s.id, COLORS[(i * 5 + 6) % COLORS.length]) }), h('span', { class: 'shapes-name' }, s.label));
    card.addEventListener('pointerdown', (e) => startDrag(e, s.id, card, () => { skip = true; setTimeout(() => { skip = false; }, 0); }));
    card.addEventListener('dragstart', (e) => e.preventDefault());
    card.addEventListener('click', () => { if (skip) { skip = false; return; } placeAtCenter(s.id); card.blur(); });
    return card;
  });
  const bUnion = ui.button('합치기', () => union(), { title: '고른 물체들을 하나로 붙여요' });
  const bSub = ui.button('깎기', () => subtract(), { title: '구멍 도형 모양만큼 파내요' });
  const bHole = ui.button('구멍 도형으로', () => setHole(), { title: '고른 물체를 깎는 데 쓰는 구멍 도형으로 바꿔요' });
  const selInfo = h('div', { class: 'muted shapes-selinfo' });
  tab.append(
    h('p', { class: 'muted shapes-lead' }, '도형을 누르면 가운데에 놓여요. 끌어서 원하는 곳에 놓아도 돼요.'),
    h('div', { class: 'shapes-grid' }, cards),
    h('div', { class: 'shapes-tools' },
      h('h3', { class: 'shapes-h' }, '합치기와 깎기'),
      selInfo,
      h('div', { class: 'shapes-btns' }, bUnion, bSub, bHole),
      h('ol', { class: 'shapes-help muted' },
        h('li', null, h('b', null, '합치기'), ': 겹쳐 놓은 물체를 여러 개 고르고 눌러요.'),
        h('li', null, h('b', null, '깎기'), ': 파낼 모양을 고르고 "구멍 도형으로"를 누른 다음, 물체와 함께 골라서 "깎기"를 눌러요.'),
        h('li', null, 'Shift 를 누른 채 물체를 누르면 여러 개를 고를 수 있어요.'))),
  );
  function refreshTools() {
    const parts = selectedParts(); const holes = parts.filter((p) => p.hole).length; const solids = parts.length - holes;
    selInfo.textContent = !parts.length ? '고른 물체가 없어요.' : `고른 물체 ${solids}개${holes ? `, 구멍 도형 ${holes}개` : ''}`;
    bUnion.classList.toggle('primary', solids >= 2 && !holes);
    bSub.classList.toggle('primary', holes >= 1 && solids >= 1);
    bHole.textContent = parts.length && holes === parts.length ? '보통 물체로' : '구멍 도형으로';
  }
  bus.on('selection:changed', refreshTools);
  bus.on('project:changed', (e) => { if (e.kinds.includes('parts')) refreshTools(); });
  refreshTools();

  // ---------------------------------------------------------------- 화면: 설정(인스펙터) 구역
  function renderSection(el, part, ids) {
    const list = (ids && ids.length ? ids : [part?.id]).filter((id) => store.project.parts[id]);
    if (!list.length) return;
    part = part || store.project.parts[list[0]];
    const box = el.classList.contains('section') ? el : el.appendChild(h('div', { class: 'section' }));
    box.classList.add('shapes-insp');
    box.append(h('h3', null, '도형 설정'));
    const parts = list.map((id) => store.project.parts[id]);
    const prim = part.geom?.type === 'prim' && SHAPE_OF[part.geom.shape] ? SHAPE_OF[part.geom.shape] : null;
    const same = prim ? list.filter((id) => { const g = store.project.parts[id].geom; return g?.type === 'prim' && g.shape === prim.id; }) : [];
    if (prim && same.length === list.length) {
      const cur = sanitize(prim.id, part.geom.params);
      box.append(h('div', { class: 'shapes-kind' }, h('span', { class: 'shapes-icon small', html: icon(prim.id, part.color) }), h('b', null, prim.label), list.length > 1 ? h('span', { class: 'muted' }, ` ${list.length}개`) : null));
      for (const f of prim.fields) {
        box.append(ui.numberField({
          label: f.label, value: cur[f.key], step: f.step || 0.5, min: f.min ?? MIN, max: MAX, unit: 'cm',
          onChange: (v) => {
            store.update('도형 크기 바꾸기', ['parts'], (p) => {
              for (const id of same) {
                const t = p.parts[id]; if (!t || t.geom?.type !== 'prim') continue;
                const before = sizeOf(prim.id, t.geom.params)[1];
                const next = sanitize(prim.id, { ...t.geom.params, [f.key]: v });
                t.geom = { type: 'prim', shape: prim.id, params: next };
                // 똑바로 서 있는 도형은 바닥에 닿은 채로 커지게 한다
                const q = t.quat; const upright = Math.abs(q[0]) < 1e-3 && Math.abs(q[2]) < 1e-3;
                if (upright) t.pos = [t.pos[0], r3(t.pos[1] + ((sizeOf(prim.id, next)[1] - before) / 2) * Math.abs(t.scale[1])), t.pos[2]];
              }
            });
            ui.refreshInspector();
          },
        }));
      }
      if (parts.some((t) => t.scale.some((s) => Math.abs(s - 1) > 1e-3))) box.append(h('div', { class: 'muted shapes-note' }, '크기 손잡이로 늘이거나 줄인 만큼은 여기 숫자에 더 곱해져요.'));
    } else if (list.length === 1) {
      box.append(h('div', { class: 'muted shapes-note' }, part.geom?.type === 'baked' ? '합치거나 깎아서 만든 모양이에요. 치수는 크기 손잡이로 바꿔요.' : '도형이 아닌 모양이라 치수 칸이 없어요.'));
    }
    const colorNow = parts.every((t) => t.color === part.color) ? (part.color || '').toLowerCase() : null;
    box.append(h('div', { class: 'shapes-sub' }, '색'), h('div', { class: 'shapes-swatches' }, COLORS.map((c) => h('button', {
      type: 'button', class: `shapes-swatch${c === colorNow ? ' on' : ''}`, title: '이 색으로 칠해요', 'aria-label': `색 ${c}`, style: { background: c },
      onClick: () => { store.update('색 바꾸기', ['parts'], (p) => { for (const id of list) if (p.parts[id]) p.parts[id].color = c; }); ui.refreshInspector(); },
    }))));
    const allHole = parts.every((t) => t.hole);
    box.append(h('div', { class: 'shapes-holerow' },
      h('button', { type: 'button', class: `btn small${allHole ? ' on' : ''}`, 'aria-pressed': allHole ? 'true' : 'false', onClick: () => { setHole(list, !allHole); ui.refreshInspector(); } }, allHole ? '구멍 도형이에요 (누르면 보통 물체로)' : '구멍 도형으로'),
      h('div', { class: 'muted shapes-note' }, allHole ? '물체와 함께 골라 "깎기"를 누르면 이 모양만큼 파여요.' : '구멍 도형은 다른 물체를 깎을 때 써요.')));
  }
  const ws = app.modules.workspace;
  if (ws && typeof ws.addPartSection === 'function') ws.addPartSection(renderSection);
  else {
    // workspace 조각이 없거나 아직 구역 추가를 지원하지 않을 때만: 간단한 설정 창을 대신 보여 준다
    ui.registerInspector('part', (el, ids) => {
      const part = store.project.parts[ids[0]]; if (!part) return;
      el.append(h('div', { class: 'section' }, h('h3', null, ids.length > 1 ? `물체 ${ids.length}개` : '물체'), ids.length === 1 ? ui.textField({ label: '이름', value: part.name, onChange: (v) => store.update('이름 바꾸기', ['parts'], (p) => { p.parts[part.id].name = v || part.name; }) }) : null));
      renderSection(el, part, ids);
    });
  }

  return { SHAPES, COLORS, createPart, union, subtract, setHole, sizeOf, sanitize, icon, placeAtCenter };
}

function injectStyle() {
  if (document.getElementById('shapes-style')) return;
  const css = `
.shapes-lead{margin:2px 0 10px;font-size:13px}
.shapes-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.shapes-card{display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 2px 6px;touch-action:none;user-select:none;font-family:inherit}
.shapes-card:nth-child(3n+1){border-radius:13px 10px 12px 9px}
.shapes-card:nth-child(3n+2){border-radius:10px 13px 9px 12px}
.shapes-card:nth-child(3n){border-radius:11px 9px 13px 11px}
.shapes-card.shapes-dragging{border-color:var(--accent);background:var(--accent-soft)}
.shapes-icon{display:block;width:46px;height:46px;pointer-events:none}
.shapes-icon svg{display:block;width:100%;height:100%}
.shapes-icon.small{width:26px;height:26px}
.shapes-name{font-size:13px;font-weight:700;pointer-events:none}
body.shapes-grabbing, body.shapes-grabbing *{cursor:grabbing !important}
.shapes-tools{margin-top:14px;padding-top:12px;border-top:2px solid var(--line)}
.shapes-h{margin:0 0 6px;font-size:13px;color:var(--sub);font-weight:700}
.shapes-selinfo{font-size:13px;margin-bottom:6px}
.shapes-btns{display:flex;flex-wrap:wrap;gap:6px}
.shapes-help{margin:10px 0 0;padding-left:18px;font-size:12.5px}
.shapes-help li{margin:3px 0}
.shapes-help b{color:var(--ink)}
.shapes-kind{display:flex;align-items:center;gap:6px;margin-bottom:4px}
.shapes-sub{font-size:13px;color:var(--sub);margin:10px 0 5px}
.shapes-swatches{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
.shapes-swatch{appearance:none;height:26px;border:2px solid rgba(43,42,40,.16);border-radius:8px 10px 7px 9px;cursor:pointer;box-shadow:var(--shadow-s);padding:0}
.shapes-swatch:hover{transform:translateY(-1px)}
.shapes-swatch.on{border-color:var(--ink);outline:2px solid var(--paper);outline-offset:-4px}
.shapes-swatch:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.shapes-holerow{margin-top:12px}
.shapes-note{font-size:12.5px;margin-top:5px}
.shapes-insp .field > label{flex-basis:84px}
`;
  document.head.append(Object.assign(document.createElement('style'), { id: 'shapes-style', textContent: css }));
}
