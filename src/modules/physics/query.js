// 세계에 묻기: 광선(raycast), 바닥 색(floorAt), 밝기(lightAt). Rapier 없이 직접 계산하므로 물리가 꺼져 있어도 똑같이 동작한다.
import * as THREE from 'three';

export const FLOOR_COLOR = '#f4efe6';
const _q = new THREE.Quaternion(), _o = new THREE.Vector3(), _d = new THREE.Vector3();

export function darkOf(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0;
  const n = parseInt(m[1], 16); const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return Math.max(0, Math.min(1, 1 - (0.299 * r + 0.587 * g + 0.114 * b) / 255));
}

// 볼록한 모양(평면들의 안쪽: n·x ≤ k)과 광선. → 들어가는 거리 t (안에서 출발하면 0) | null
function rayConvex(o, d, planes) {
  let t0 = -Infinity, t1 = Infinity;
  for (const [nx, ny, nz, k] of planes) {
    const den = nx * d.x + ny * d.y + nz * d.z; const dist = nx * o.x + ny * o.y + nz * o.z - k;
    if (Math.abs(den) < 1e-9) { if (dist > 0) return null; continue; }
    const t = -dist / den;
    if (den < 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
    if (t0 > t1) return null;
  }
  if (t1 < 0) return null;
  return Math.max(0, t0);
}
function rayCylinder(o, d, r, hh) {
  let t0 = -Infinity, t1 = Infinity;
  const a = d.x * d.x + d.z * d.z, b = o.x * d.x + o.z * d.z, c = o.x * o.x + o.z * o.z - r * r;
  if (a < 1e-12) { if (c > 0) return null; } else { const disc = b * b - a * c; if (disc < 0) return null; const s = Math.sqrt(disc); t0 = (-b - s) / a; t1 = (-b + s) / a; }
  if (Math.abs(d.y) < 1e-9) { if (Math.abs(o.y) > hh) return null; } else { let ya = (-hh - o.y) / d.y, yb = (hh - o.y) / d.y; if (ya > yb) [ya, yb] = [yb, ya]; t0 = Math.max(t0, ya); t1 = Math.min(t1, yb); }
  if (t0 > t1 || t1 < 0) return null;
  return Math.max(0, t0);
}
/** 장애물 모양의 평면들(로컬 좌표, 중심 원점). ramp: 높은 쪽이 −Z, +Z 쪽으로 내려간다. */
export function obstaclePlanes(type, size) {
  const [w, h, dd] = size; const hx = w / 2, hy = h / 2, hz = dd / 2;
  if (type === 'ramp') { const L = Math.hypot(dd, h) || 1; return [[1, 0, 0, hx], [-1, 0, 0, hx], [0, -1, 0, hy], [0, 0, -1, hz], [0, dd / L, h / L, 0]]; }
  return [[1, 0, 0, hx], [-1, 0, 0, hx], [0, 1, 0, hy], [0, -1, 0, hy], [0, 0, 1, hz], [0, 0, -1, hz]];
}
export function cylRadius(size) { return (Math.abs(size[0]) + Math.abs(size[2])) / 4; }

export function createQuery(app, getObstacles) {
  const { viewport, store } = app;
  const threeRay = new THREE.Raycaster();

  /** 광선 쏘기. → {dist, point, kind, id, color} | null */
  function raycast(origin, dir, maxDist = 400, opts = {}) {
    const dl = Math.hypot(dir[0], dir[1], dir[2]); if (!(dl > 1e-9) || !(maxDist > 0)) return null;
    const D = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
    let best = null;
    for (const ob of getObstacles()) {
      if (opts.ignoreObstacle && opts.ignoreObstacle === ob.id) continue;
      _q.fromArray(ob.quat).invert();
      _o.set(origin[0] - ob.pos[0], origin[1] - ob.pos[1], origin[2] - ob.pos[2]).applyQuaternion(_q);
      _d.set(D[0], D[1], D[2]).applyQuaternion(_q);
      const t = ob.type === 'cylinder' ? rayCylinder(_o, _d, cylRadius(ob.size), ob.size[1] / 2) : rayConvex(_o, _d, obstaclePlanes(ob.type, ob.size));
      if (t != null && t <= maxDist && (!best || t < best.dist)) best = { dist: t, kind: 'obstacle', id: ob.id, color: ob.color || '#b9a58c' };
    }
    if (opts.ground && D[1] < -1e-9 && origin[1] >= 0) {
      const t = -origin[1] / D[1];
      if (t <= maxDist && (!best || t < best.dist)) best = { dist: t, kind: 'ground', id: null, color: null };
    }
    if (opts.robot) {
      viewport.robotRoot.updateMatrixWorld(true);
      threeRay.set(new THREE.Vector3(origin[0], origin[1], origin[2]), new THREE.Vector3(D[0], D[1], D[2])); threeRay.near = 0; threeRay.far = Math.min(maxDist, best ? best.dist : maxDist);
      for (const hit of threeRay.intersectObject(viewport.robotRoot, true)) {
        let o = hit.object, info = null; while (o) { if (o.userData.pick) { info = o.userData.pick; break; } o = o.parent; }
        if (!info || info.kind !== 'part' || hit.object.visible === false || hit.object.name === 'rigging-tint') continue;
        const part = store.project.parts[info.id]; if (!part || part.hole) continue;
        if (opts.ignoreBody && part.bodyId === opts.ignoreBody) continue;
        best = { dist: hit.distance, kind: 'robot', id: info.id, color: part.color || '#8fb7e8' }; break;
      }
    }
    if (!best) return null;
    best.point = [origin[0] + D[0] * best.dist, origin[1] + D[1] * best.dist, origin[2] + D[2] * best.dist];
    if (best.kind === 'ground') best.color = floorAt(best.point[0], best.point[2]).color;
    return best;
  }

  /** 그 자리의 바닥 그림. → {type:'line'|'patch', index, item} | null (위에 그린 것이 먼저) */
  function floorItemAt(x, z, pad = 0) {
    const f = store.project.world.floor || {};
    const lines = f.lines || [], patches = f.patches || [];
    for (let i = lines.length - 1; i >= 0; i--) {
      const L = lines[i]; const pts = L.points || []; const hw = (L.width || 2) / 2 + pad;
      if (pts.length === 1) { if (Math.hypot(x - pts[0][0], z - pts[0][1]) <= hw) return { type: 'line', index: i, item: L }; continue; }
      for (let k = 0; k + 1 < pts.length; k++) {
        const ax = pts[k][0], az = pts[k][1], bx = pts[k + 1][0], bz = pts[k + 1][1];
        const vx = bx - ax, vz = bz - az; const len2 = vx * vx + vz * vz;
        let t = len2 > 1e-12 ? ((x - ax) * vx + (z - az) * vz) / len2 : 0; t = Math.max(0, Math.min(1, t));
        if (Math.hypot(x - (ax + vx * t), z - (az + vz * t)) <= hw) return { type: 'line', index: i, item: L };
      }
    }
    for (let i = patches.length - 1; i >= 0; i--) {
      const P = patches[i];
      if (Math.abs(x - P.x) <= P.w / 2 + pad && Math.abs(z - P.z) <= P.d / 2 + pad) return { type: 'patch', index: i, item: P };
    }
    return null;
  }
  /** 바닥 (x,z) 의 색과 어두움(0 밝음 ~ 1 검정). 아무것도 안 그린 바닥은 밝다(0). */
  function floorAt(x, z) {
    const hit = floorItemAt(x, z);
    if (!hit) return { color: FLOOR_COLOR, dark: 0 };
    const color = hit.item.color || '#222222';
    return { color, dark: darkOf(color) };
  }
  /** 그 위치의 밝기 0~1. 전등이 없으면 0.5. 전등이 가까울수록 밝고, 장애물에 가려지면 그 전등은 빼요. */
  function lightAt(pos) {
    const lights = store.project.world.lights || [];
    if (!lights.length) return 0.5;
    let v = 0.15;
    for (const L of lights) {
      const dx = L.pos[0] - pos[0], dy = L.pos[1] - pos[1], dz = L.pos[2] - pos[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 0.5 && raycast(pos, [dx, dy, dz], dist - 0.25)) continue;
      v += (L.power ?? 1) * 0.85 / (1 + (dist / 60) * (dist / 60));
    }
    return Math.max(0, Math.min(1, v));
  }
  return { raycast, floorAt, floorItemAt, lightAt };
}
