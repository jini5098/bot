// 모양(geom) 등록부. 모양 종류마다 "어떻게 그리는지"를 등록해 두면 작업장·물리가 같이 쓴다.
import * as THREE from 'three';
import { bus } from './bus.js';

const builders = new Map();
const cache = new Map();
/** def: { build(geom) → THREE.BufferGeometry } */
let epoch = 0;
export function registerGeom(type, def) { builders.set(type, def); cache.clear(); epoch++; bus.emit('geom:registered', { type }); }
export function hasGeom(type) { return builders.has(type); }

function fallback() { return new THREE.BoxGeometry(2, 2, 2); }

const objCache = new WeakMap();
function finish(g) { if (!g) g = fallback(); if (!g.attributes.normal) g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere(); return g; }
function make(geom) { const def = builders.get(geom?.type); let g = null; try { g = def ? def.build(geom) : builtin(geom); } catch (e) { console.error('[geom] 모양을 만들지 못했어요', geom?.type, e); } return finish(g); }
/** geom 데이터 → BufferGeometry (캐시됨. 돌려받은 것을 직접 고치지 말 것. 고치려면 .clone())
 *  prim 은 내용으로, 그 밖(mesh/lathe/baked)은 **객체 자체**로 캐시한다.
 *  → mesh/lathe/baked 의 내용을 바꿀 때는 반드시 `part.geom = { ...새 객체 }` 로 통째로 바꾼다(제자리에서 고치면 화면이 안 바뀐다). */
export function buildGeometry(geom) {
  if (!geom || typeof geom !== 'object') return finish(null);
  if (geom.type === 'prim') {
    const k = JSON.stringify(geom); let g = cache.get(k);
    if (!g) { g = make(geom); if (cache.size > 400) cache.clear(); cache.set(k, g); }
    return g;
  }
  let e = objCache.get(geom);
  if (!e || e.epoch !== epoch) { e = { g: make(geom), epoch }; objCache.set(geom, e); }
  return e.g;
}
/** 캐시를 버린다(제자리에서 고친 geom 을 다시 만들게 할 때). */
export function invalidateGeom(geom) { if (geom) objCache.delete(geom); }

// 뼈대가 기본으로 아는 모양: 'baked' (삼각형 덩어리. 합치기/깎기 결과)
function builtin(geom) {
  if (geom?.type === 'baked') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(geom.positions, 3));
    if (geom.indices && geom.indices.length) g.setIndex(geom.indices);
    g.computeVertexNormals();
    return g;
  }
  return null;
}

/** 부품의 꼭짓점들을 월드(조립 자세) 좌표로 돌려준다. Float32Array [x,y,z,...]. 물리의 볼록 껍질 등에 쓴다. */
export function partWorldPoints(part) {
  const g = buildGeometry(part.geom);
  const src = g.attributes.position;
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...part.pos), new THREE.Quaternion(...part.quat), new THREE.Vector3(...part.scale));
  const out = new Float32Array(src.count * 3); const v = new THREE.Vector3();
  for (let i = 0; i < src.count; i++) { v.fromBufferAttribute(src, i).applyMatrix4(m); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
  return out;
}
/** 부품의 부피(cm³) 대략값. 닫힌 모양이면 정확, 아니면 경계 상자의 절반. */
export function partVolume(part) {
  const g = buildGeometry(part.geom); const p = g.attributes.position; const idx = g.index;
  const n = idx ? idx.count : p.count; let vol = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); c.fromBufferAttribute(p, i2);
    vol += a.dot(b.clone().cross(c)) / 6;
  }
  const s = Math.abs(part.scale[0] * part.scale[1] * part.scale[2]);
  vol = Math.abs(vol) * s;
  if (!(vol > 1e-6)) { const bb = g.boundingBox; const d = new THREE.Vector3(); bb.getSize(d); vol = Math.max(0.01, d.x * d.y * d.z * s * 0.5); }
  return vol;
}
export const DENSITY = { light: 0.3, normal: 1.0, heavy: 3.0 }; // g/cm³
export function partMass(part) { return partVolume(part) * (DENSITY[part.material] || 1); } // g
