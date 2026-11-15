// 프로젝트 데이터에서 "물리가 알아야 할 로봇 모양"을 뽑아낸다. (Rapier 없이도 쓸 수 있는 순수 계산)
// 좌표는 모두 cm, 조립 자세 월드 좌표.
import * as THREE from 'three';

const near = (a, b) => Math.abs(a - b) <= 0.01 * Math.max(Math.abs(a), Math.abs(b), 1e-6);
const num = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const _q = new THREE.Quaternion(), _v = new THREE.Vector3();
const ROT_Y_TO_X = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);   // 원통 축 Y → X

/** 물체 하나의 충돌 모양. → {kind:'box'|'ball'|'cyl'|'capsule'|'hull', pos, quat, ..., minY, pts:[[x,y,z]...], mass(g)} */
export function partShape(app, part) {
  const g = part.geom || {}; const s = part.scale.map((x) => Math.abs(x) || 1);
  const pos = [...part.pos]; const quat = [...part.quat];
  let info = null;
  if (g.type === 'prim' && g.params) {
    const P = g.params;
    if (g.shape === 'box' && num(P.w) && num(P.h) && num(P.d)) info = { kind: 'box', half: [P.w * s[0] / 2, P.h * s[1] / 2, P.d * s[2] / 2], pos, quat };
    else if (g.shape === 'sphere' && num(P.r) && near(s[0], s[1]) && near(s[1], s[2])) info = { kind: 'ball', r: P.r * s[0], pos, quat };
    else if (g.shape === 'cylinder' && num(P.r) && num(P.h) && near(s[0], s[2])) info = { kind: 'cyl', r: P.r * s[0], hh: P.h * s[1] / 2, pos, quat };
    else if (g.shape === 'capsule' && num(P.r) && num(P.h) && near(s[0], s[1]) && near(s[1], s[2])) {
      const r = P.r * s[0], hh = (P.h / 2 - P.r) * s[0];
      info = hh > 1e-3 ? { kind: 'capsule', r, hh, pos, quat } : { kind: 'ball', r, pos, quat };
    } else if (g.shape === 'wheel' && num(P.r) && num(P.w) && near(s[1], s[2])) {
      _q.fromArray(part.quat).multiply(ROT_Y_TO_X);
      info = { kind: 'cyl', r: P.r * s[1], hh: P.w * s[0] / 2, pos, quat: _q.toArray() };
    }
  }
  if (!info) {
    let pts = app.geom.partWorldPoints(part);
    const n = pts.length / 3; const stride = n > 1500 ? Math.ceil(n / 1500) : 1;
    const arr = [];
    for (let i = 0; i < n; i += stride) arr.push([pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]);
    info = { kind: 'hull', pts: arr, pos: [0, 0, 0], quat: [0, 0, 0, 1] };
  }
  finishShape(info);
  info.partId = part.id; info.bodyId = part.bodyId;
  info.mass = Math.max(2, app.geom.partMass(part) || 0);   // g (너무 가벼우면 계산이 불안해서 2g 이상)
  return info;
}

/** minY(가장 낮은 높이)와 대표 점들을 채운다. */
export function finishShape(info) {
  const q = _q.fromArray(info.quat); const c = info.pos;
  const ax = (x, y, z) => _v.set(x, y, z).applyQuaternion(q).toArray();
  const add = (list) => list.map((p) => { const w = ax(p[0], p[1], p[2]); return [w[0] + c[0], w[1] + c[1], w[2] + c[2]]; });
  if (info.kind === 'box') {
    const [hx, hy, hz] = info.half; const X = ax(1, 0, 0), Y = ax(0, 1, 0), Z = ax(0, 0, 1);
    info.minY = c[1] - (Math.abs(X[1]) * hx + Math.abs(Y[1]) * hy + Math.abs(Z[1]) * hz);
    const loc = []; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) loc.push([sx * hx, sy * hy, sz * hz]);
    info.pts = add(loc);
  } else if (info.kind === 'ball') {
    info.minY = c[1] - info.r; const r = info.r;
    info.pts = add([[r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r]]);
  } else if (info.kind === 'cyl' || info.kind === 'capsule') {
    const a = ax(0, 1, 0); const side = Math.sqrt(Math.max(0, 1 - a[1] * a[1]));
    info.minY = c[1] - (info.kind === 'cyl' ? info.hh * Math.abs(a[1]) + info.r * side : info.hh * Math.abs(a[1]) + info.r);
    const loc = [];
    for (let i = 0; i < 16; i++) { const t = (i / 16) * Math.PI * 2; for (const y of [-info.hh, info.hh]) loc.push([Math.cos(t) * info.r, y, Math.sin(t) * info.r]); }
    if (info.kind === 'capsule') loc.push([0, info.hh + info.r, 0], [0, -info.hh - info.r, 0]);
    info.pts = add(loc);
  } else {
    let m = Infinity; for (const p of info.pts) if (p[1] < m) m = p[1];
    info.minY = info.pts.length ? m : 0;
  }
  return info;
}

/** 로봇 전체 구조. fixed 로 이어진 몸체는 한 덩어리(group)로 합친다.
 *  → { groups:[{id, bodies:[bodyId], shapes:[...], mass(g)}], groupOf:{bodyId→group}, joints:[{joint, a:group, b:group, radius}], minY, totalMass(g), wheelJoints:[...] } */
export function buildModel(app, project) {
  const p = project;
  const bodyIds = Object.keys(p.bodies); if (!bodyIds.includes('base')) bodyIds.unshift('base');
  const parent = {}; for (const id of bodyIds) parent[id] = id;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a, b) => { a = find(a); b = find(b); if (a === b) return; if (b === 'base') parent[a] = b; else parent[b] = a; };
  const joints = Object.values(p.joints).filter((j) => parent[j.bodyA] !== undefined && parent[j.bodyB] !== undefined && j.bodyA !== j.bodyB);
  for (const j of joints) if (j.type === 'fixed') union(j.bodyA, j.bodyB);
  // base 에서 관절로 닿지 않는 몸체는 base 에 붙은 것으로 본다
  const adj = {}; for (const j of joints) { (adj[j.bodyA] ||= []).push(j.bodyB); (adj[j.bodyB] ||= []).push(j.bodyA); }
  const seen = new Set(['base']); const stack = ['base'];
  while (stack.length) { const b = stack.pop(); for (const o of adj[b] || []) if (!seen.has(o)) { seen.add(o); stack.push(o); } }
  for (const id of bodyIds) if (!seen.has(id)) union('base', id);

  const groups = new Map(); const groupOf = {};
  for (const id of bodyIds) { const r = find(id); let g = groups.get(r); if (!g) { g = { id: r, bodies: [], shapes: [], mass: 0 }; groups.set(r, g); } g.bodies.push(id); groupOf[id] = g; }
  const baseGroup = groupOf.base;
  let minY = Infinity; let totalMass = 0;
  const shapesOfBody = {};
  for (const part of Object.values(p.parts)) {
    if (part.hole) continue;
    const g = groupOf[part.bodyId] || baseGroup;
    let sh; try { sh = partShape(app, part); } catch (e) { console.error('[physics] 모양을 읽지 못했어요', part.id, e); continue; }
    if (!sh.pts.length || !Number.isFinite(sh.minY)) continue;
    g.shapes.push(sh); g.mass += sh.mass; totalMass += sh.mass; if (sh.minY < minY) minY = sh.minY;
    (shapesOfBody[part.bodyId] ||= []).push(sh);
  }
  if (!Number.isFinite(minY)) minY = 0;

  const out = []; const usedPair = new Set();
  const A = new THREE.Vector3(), X = new THREE.Vector3(), P = new THREE.Vector3();
  for (const j of joints) {
    if (j.type === 'fixed') continue;
    const a = groupOf[j.bodyA], b = groupOf[j.bodyB]; if (a === b) continue;
    const key = [a.id, b.id].sort().join('|'); if (usedPair.has(key)) continue; usedPair.add(key);   // 두 덩어리 사이에는 관절 하나만
    X.fromArray(j.axis); if (X.lengthSq() < 1e-8) X.set(1, 0, 0); X.normalize();
    A.fromArray(j.anchor);
    // 바퀴 반지름: 자식 몸체의 점들이 축에서 가장 멀리 떨어진 거리
    let radius = 0;
    for (const sh of shapesOfBody[j.bodyB] || []) {
      if (sh.kind === 'cyl' || sh.kind === 'ball') {   // 축과 나란한 원통/공이면 정확한 값
        const ca = new THREE.Vector3(0, 1, 0).applyQuaternion(_q.fromArray(sh.quat));
        P.fromArray(sh.pos).sub(A); const off = P.sub(X.clone().multiplyScalar(P.dot(X))).length();
        if (sh.kind === 'ball' || Math.abs(ca.dot(X)) > 0.999) { radius = Math.max(radius, off + sh.r); continue; }
      }
      for (const pt of sh.pts) { P.fromArray(pt).sub(A); const d = P.sub(X.clone().multiplyScalar(P.dot(X))).length(); if (d > radius) radius = d; }
    }
    // 자식 몸체의 가운데(바퀴가 바닥에 닿는 자리의 x, z 로 쓴다)
    const center = [0, 0, 0]; let cn = 0;
    for (const sh of shapesOfBody[j.bodyB] || []) for (const pt of sh.pts) { center[0] += pt[0]; center[1] += pt[1]; center[2] += pt[2]; cn++; }
    if (cn) { center[0] /= cn; center[1] /= cn; center[2] /= cn; } else center.splice(0, 3, ...j.anchor);
    out.push({ joint: j, id: j.id, type: j.type, a, b, axis: X.toArray(), anchor: [...j.anchor], radius: radius || 1, center });
  }
  return { groups: [...groups.values()], groupOf, baseGroup, joints: out, minY, totalMass, wheelJoints: out.filter((x) => x.type === 'wheel') };
}

/** +값이 "앞으로 구르는 방향"이 되게 하는 부호 (12-6). 축이 −X 쪽이면 뒤집고, reverse 면 한 번 더 뒤집는다. */
export function wheelSign(j) { return (j.axis[0] < 0 ? -1 : 1) * (j.reverse ? -1 : 1); }

/** 직접 운전에 쓸 왼쪽/오른쪽 바퀴 관절 id. drive 가 하나도 없으면 x 위치로 나눈다(왼쪽 = +X). */
export function driveWheels(project) {
  const wheels = Object.values(project.joints).filter((j) => j.type === 'wheel');
  let left = wheels.filter((j) => j.drive === 'left'), right = wheels.filter((j) => j.drive === 'right');
  if (!left.length && !right.length) { left = wheels.filter((j) => j.anchor[0] > 0.01); right = wheels.filter((j) => j.anchor[0] < -0.01); }
  return { left: left.map((j) => j.id), right: right.map((j) => j.id), count: wheels.length };
}
