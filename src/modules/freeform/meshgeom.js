// 자유 모양(mesh)과 회전체(lathe)를 삼각형으로 바꾸는 계산. 화면·프로젝트를 건드리지 않는 순수 함수만 둔다.
import * as THREE from 'three';

export const MAX_FACES = 20000;   // 부드럽게 한 뒤 면이 이보다 많아지면 막는다

/** 다각형의 법선(Newell). 꼭짓점이 반시계로 보이는 쪽이 바깥. */
export function faceNormal(verts, face) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < face.length; i++) {
    const a = verts[face[i]], b = verts[face[(i + 1) % face.length]];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nx, ny, nz);
  return l > 1e-12 ? [nx / l, ny / l, nz / l] : [0, 1, 0];
}
export function faceCenter(verts, face) {
  const c = [0, 0, 0];
  for (const i of face) { c[0] += verts[i][0]; c[1] += verts[i][1]; c[2] += verts[i][2]; }
  return [c[0] / face.length, c[1] / face.length, c[2] / face.length];
}
/** 쓸 수 있는 면만 남긴다(번호가 범위 안, 서로 다른 점 3개 이상). */
export function validFaces(verts, faces) {
  const out = [];
  for (const f of faces || []) {
    if (!Array.isArray(f) || f.length < 3) continue;
    if (!f.every((i) => Number.isInteger(i) && i >= 0 && i < verts.length)) continue;
    if (new Set(f).size !== f.length) continue;
    out.push(f);
  }
  return out;
}
/** 다각형 하나를 삼각형으로 나눈다(오목해도 됨). → [[a,b,c]...] (꼭짓점 번호) */
export function triangulateFace(verts, face, normal) {
  const n = face.length;
  if (n === 3) return [[face[0], face[1], face[2]]];
  const nor = normal || faceNormal(verts, face);
  // 면의 평면 위 2D 좌표(u, v). u × v = 법선이 되게 잡는다.
  const N = new THREE.Vector3(nor[0], nor[1], nor[2]);
  const U = new THREE.Vector3(); const V = new THREE.Vector3();
  if (Math.abs(N.y) > 0.9) U.set(1, 0, 0); else U.set(0, 1, 0);
  U.sub(N.clone().multiplyScalar(U.dot(N))).normalize(); V.crossVectors(N, U);
  const p0 = verts[face[0]];
  const pts = face.map((i) => { const p = verts[i]; const dx = p[0] - p0[0], dy = p[1] - p0[1], dz = p[2] - p0[2]; return new THREE.Vector2(dx * U.x + dy * U.y + dz * U.z, dx * V.x + dy * V.y + dz * V.z); });
  let tris = null;
  try { tris = THREE.ShapeUtils.triangulateShape(pts.slice(), []); } catch (e) { tris = null; }
  const out = [];
  if (tris && tris.length === n - 2) {
    for (const [a, b, c] of tris) {
      const A = pts[a], B = pts[b], C = pts[c];
      const area = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
      out.push(area >= 0 ? [face[a], face[b], face[c]] : [face[a], face[c], face[b]]);
    }
  } else {
    for (let i = 1; i < n - 1; i++) out.push([face[0], face[i], face[i + 1]]);   // 실패하면 부채꼴로
  }
  return out;
}

/** 부드럽게(level) 했을 때 면이 몇 개가 되는지 */
export function smoothFaceCount(faces, level) {
  if (!level) return faces.length;
  let sides = 0; for (const f of faces) sides += f.length;
  return sides * Math.pow(4, level - 1);
}

/** Catmull-Clark 세분화 한 단계. 열린 가장자리는 가장자리 규칙으로 처리한다. */
export function catmullClark(verts, faces) {
  const nV = verts.length;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const facePts = faces.map((f) => faceCenter(verts, f));
  const edges = new Map();           // key → {a, b, faces:[fi], idx}
  const vFaces = Array.from({ length: nV }, () => []);
  const vEdges = Array.from({ length: nV }, () => []);
  const key = (a, b) => (a < b ? a * nV + b : b * nV + a);
  faces.forEach((f, fi) => {
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length];
      vFaces[a].push(fi);
      const k = key(a, b); let e = edges.get(k);
      if (!e) { e = { a, b, faces: [] }; edges.set(k, e); vEdges[a].push(e); vEdges[b].push(e); }
      e.faces.push(fi);
    }
  });
  const out = [];
  // 원래 점
  for (let i = 0; i < nV; i++) {
    const P = verts[i]; const fs = vFaces[i]; const es = vEdges[i];
    if (!fs.length) { out.push([P[0], P[1], P[2]]); continue; }
    const border = es.filter((e) => e.faces.length !== 2);
    if (border.length) {
      if (border.length === 2) {
        const o0 = border[0].a === i ? border[0].b : border[0].a; const o1 = border[1].a === i ? border[1].b : border[1].a;
        out.push(add(mul(P, 0.75), mul(add(verts[o0], verts[o1]), 0.125)));
      } else out.push([P[0], P[1], P[2]]);
      continue;
    }
    const n = fs.length;
    let F = [0, 0, 0]; for (const fi of fs) F = add(F, facePts[fi]); F = mul(F, 1 / n);
    let R = [0, 0, 0]; for (const e of es) R = add(R, mul(add(verts[e.a], verts[e.b]), 0.5)); R = mul(R, 1 / es.length);
    out.push(mul(add(add(F, mul(R, 2)), mul(P, n - 3)), 1 / n));
  }
  // 면 점
  const fBase = out.length; for (const p of facePts) out.push(p);
  // 선 점
  for (const e of edges.values()) {
    e.idx = out.length;
    const mid = mul(add(verts[e.a], verts[e.b]), 0.5);
    if (e.faces.length === 2) out.push(mul(add(add(verts[e.a], verts[e.b]), add(facePts[e.faces[0]], facePts[e.faces[1]])), 0.25));
    else out.push(mid);
  }
  const newFaces = [];
  faces.forEach((f, fi) => {
    const n = f.length;
    for (let i = 0; i < n; i++) {
      const v = f[i], next = f[(i + 1) % n], prev = f[(i - 1 + n) % n];
      newFaces.push([v, edges.get(key(v, next)).idx, fBase + fi, edges.get(key(prev, v)).idx]);
    }
  });
  return { verts: out, faces: newFaces };
}

function emptyGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
  return g;
}
function zeroUv(g) { g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; }

/** {type:'mesh', verts, faces, edges, smooth} → BufferGeometry. 면이 없으면 빈 모양. */
export function buildMesh(geom) {
  let verts = (geom.verts || []).filter((v) => Array.isArray(v));
  if (verts.length !== (geom.verts || []).length) return emptyGeometry();
  let faces = validFaces(verts, geom.faces);
  if (!faces.length) return emptyGeometry();
  let level = Math.max(0, Math.min(3, Math.round(Number(geom.smooth) || 0)));
  while (level > 0 && smoothFaceCount(faces, level) > MAX_FACES) level--;
  const g = new THREE.BufferGeometry();
  if (level === 0) {
    // 면마다 각진 느낌(면 법선)
    const pos = []; const nor = [];
    for (const f of faces) {
      const n = faceNormal(verts, f);
      for (const t of triangulateFace(verts, f, n)) for (const i of t) { pos.push(verts[i][0], verts[i][1], verts[i][2]); nor.push(n[0], n[1], n[2]); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  } else {
    for (let i = 0; i < level; i++) ({ verts, faces } = catmullClark(verts, faces));
    const map = new Map(); const pos = []; const idx = [];
    const at = (i) => { let k = map.get(i); if (k === undefined) { k = pos.length / 3; map.set(i, k); pos.push(verts[i][0], verts[i][1], verts[i][2]); } return k; };
    for (const f of faces) {
      if (f.length === 4) idx.push(at(f[0]), at(f[1]), at(f[2]), at(f[0]), at(f[2]), at(f[3]));
      else for (const t of triangulateFace(verts, f)) idx.push(at(t[0]), at(t[1]), at(t[2]));
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  g.userData.faceCount = faces.length;
  return zeroUv(g);
}

/** 회전체 곡선을 다듬는다: 반지름은 0 이상, 겹친 점 빼기, smooth 면 점 사이를 둥글게 잇는다. → [[r,y]...] */
export function latheCurve(profile, smooth) {
  let pts = [];
  for (const p of profile || []) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const q = [Math.max(0, p[0]), p[1]]; const last = pts[pts.length - 1];
    if (last && Math.abs(last[0] - q[0]) < 1e-6 && Math.abs(last[1] - q[1]) < 1e-6) continue;
    pts.push(q);
  }
  if (smooth && pts.length > 2) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], 0)), false, 'centripetal');
    const K = 6; const n = (pts.length - 1) * K; const out = [];
    for (let i = 0; i <= n; i++) { const v = curve.getPoint(i / n); out.push([Math.max(0, v.x), v.y]); }
    out[0] = pts[0]; out[n] = pts[pts.length - 1];
    pts = out;
  }
  return pts;
}

/** {type:'lathe', profile:[[r,y]...], segments, smooth} → 닫힌 회전체 BufferGeometry */
export function buildLathe(geom) {
  const smooth = !!geom.smooth;
  const pts = latheCurve(geom.profile, smooth);
  if (pts.length < 2) return emptyGeometry();
  const seg = Math.max(3, Math.min(64, Math.round(Number(geom.segments) || 24)));
  const EPS = 1e-5;
  const pos = []; const idx = [];
  const ring = (j) => {
    const [r, y] = pts[j]; const start = pos.length / 3;
    if (r < EPS) { pos.push(0, y, 0); return { pole: true, start }; }
    for (let k = 0; k < seg; k++) { const t = (k / seg) * Math.PI * 2; pos.push(r * Math.cos(t), y, r * Math.sin(t)); }
    return { pole: false, start };
  };
  const shared = smooth ? pts.map((_, j) => ring(j)) : null;
  for (let j = 0; j < pts.length - 1; j++) {
    const A = shared ? shared[j] : ring(j); const B = shared ? shared[j + 1] : ring(j + 1);
    if (A.pole && B.pole) continue;
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      if (A.pole) idx.push(A.start, B.start + k, B.start + k2);
      else if (B.pole) idx.push(A.start + k, B.start, A.start + k2);
      else idx.push(A.start + k, B.start + k, B.start + k2, A.start + k, B.start + k2, A.start + k2);
    }
  }
  // 열린 끝은 뚜껑으로 덮는다
  const cap = (j, top) => {
    if (pts[j][0] < EPS) return;
    const R = ring(j); const c = pos.length / 3; pos.push(0, pts[j][1], 0);
    for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; if (top) idx.push(c, R.start + k2, R.start + k); else idx.push(c, R.start + k, R.start + k2); }
  };
  cap(0, false); cap(pts.length - 1, true);
  // 곡선을 위에서 아래로 그렸으면 안팎이 뒤집히므로 부피 부호로 바로잡는다
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return zeroUv(g);
}

/** 삼각형 덩어리(BufferGeometry) → {verts, faces}. 같은 자리의 점을 합치고, 한 평면에 놓인 이웃 삼각형을 다각형 하나로 묶는다. */
export function geometryToMesh(g) {
  const p = g.attributes.position; const index = g.index;
  const verts = []; const cells = new Map(); const memo = new Map();
  const TOL = 1e-3;   // 이보다 가까운 점은 한 점으로 합친다(칸 경계에 걸친 점도 이웃 칸까지 찾아 합친다)
  const vid = (i) => {
    let id = memo.get(i); if (id !== undefined) return id;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const cx = Math.floor(x / TOL), cy = Math.floor(y / TOL), cz = Math.floor(z / TOL);
    for (let dx = -1; dx <= 1 && id === undefined; dx++) for (let dy = -1; dy <= 1 && id === undefined; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = cells.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!list) continue;
      for (const j of list) { const v = verts[j]; if (Math.abs(v[0] - x) <= TOL && Math.abs(v[1] - y) <= TOL && Math.abs(v[2] - z) <= TOL) { id = j; break; } }
      if (id !== undefined) break;
    }
    if (id === undefined) { id = verts.length; verts.push([x, y, z]); const k = `${cx},${cy},${cz}`; const l = cells.get(k); if (l) l.push(id); else cells.set(k, [id]); }
    memo.set(i, id); return id;
  };
  const count = index ? index.count : p.count;
  const tris = []; const normals = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const a = vid(index ? index.getX(i) : i), b = vid(index ? index.getX(i + 1) : i + 1), c = vid(index ? index.getX(i + 2) : i + 2);
    if (a === b || b === c || a === c) continue;
    const A = verts[a], B = verts[b], C = verts[c];
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz);
    if (l < 1e-10) continue;
    tris.push([a, b, c]); normals.push([nx / l, ny / l, nz / l]);
  }
  const dir = new Map();   // 'a_b' → 삼각형 번호
  tris.forEach((t, ti) => { for (let i = 0; i < 3; i++) dir.set(`${t[i]}_${t[(i + 1) % 3]}`, ti); });
  const region = new Int32Array(tris.length).fill(-1);
  const faces = [];
  for (let s = 0; s < tris.length; s++) {
    if (region[s] !== -1) continue;
    const seed = normals[s]; const members = [s]; region[s] = s;
    for (let q = 0; q < members.length; q++) {
      const t = tris[members[q]];
      for (let i = 0; i < 3; i++) {
        const o = dir.get(`${t[(i + 1) % 3]}_${t[i]}`);
        if (o === undefined || region[o] !== -1) continue;
        const n = normals[o];
        if (n[0] * seed[0] + n[1] * seed[1] + n[2] * seed[2] < 0.9999) continue;
        region[o] = s; members.push(o);
      }
    }
    let loop = null;
    if (members.length > 1) {
      const next = new Map(); let ok = true; let total = 0;
      for (const m of members) {
        const t = tris[m];
        for (let i = 0; i < 3; i++) {
          const a = t[i], b = t[(i + 1) % 3]; const o = dir.get(`${b}_${a}`);
          if (o !== undefined && region[o] === s) continue;   // 안쪽 선
          if (next.has(a)) ok = false;
          next.set(a, b); total++;
        }
      }
      if (ok && total >= 3) {
        const first = next.keys().next().value; loop = [first]; let cur = next.get(first);
        while (cur !== first && cur !== undefined && loop.length <= total) { loop.push(cur); cur = next.get(cur); }
        if (cur !== first || loop.length !== total) loop = null;
      }
    }
    if (loop) faces.push(loop); else for (const m of members) faces.push(tris[m].slice());
  }
  // 어느 면에도 안 쓰인 점(뚜껑 가운데 점 등)은 뺀다
  const used = new Map(); const outVerts = [];
  const outFaces = faces.map((f) => f.map((i) => { let k = used.get(i); if (k === undefined) { k = outVerts.length; used.set(i, k); outVerts.push(verts[i]); } return k; }));
  return { verts: outVerts, faces: outFaces };
}
