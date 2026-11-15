// 자유 모양(mesh) 데이터를 고치는 계산들. 모두 새 객체를 돌려주고 원본은 건드리지 않는다.
// mesh = { verts:[[x,y,z]...], faces:[[i,j,k...]...], edges:[[i,j]...], smooth }
import { faceNormal } from './meshgeom.js';

export const ekey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
export function cloneMesh(m) {
  return { verts: m.verts.map((v) => [v[0], v[1], v[2]]), faces: m.faces.map((f) => f.slice()), edges: m.edges.map((e) => [e[0], e[1]]), smooth: m.smooth | 0 };
}
export function faceEdgeKeys(f) { const out = []; for (let i = 0; i < f.length; i++) out.push(ekey(f[i], f[(i + 1) % f.length])); return out; }
/** 모든 선(면의 변 + 따로 그은 선). key → {a, b, faces:[면 번호], loose} */
export function edgeTable(m) {
  const t = new Map();
  m.faces.forEach((f, fi) => {
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length]; const k = ekey(a, b);
      let e = t.get(k); if (!e) { e = { a: Math.min(a, b), b: Math.max(a, b), faces: [], loose: false }; t.set(k, e); }
      e.faces.push(fi);
    }
  });
  for (const [a, b] of m.edges) { const k = ekey(a, b); if (!t.has(k)) t.set(k, { a: Math.min(a, b), b: Math.max(a, b), faces: [], loose: true }); }
  return t;
}
/** 고른 것(점·선·면)에 들어 있는 점 번호 모음 */
export function selectionVerts(m, sel) {
  const s = new Set(sel.verts);
  for (const k of sel.edges) { const [a, b] = k.split('-').map(Number); if (a < m.verts.length && b < m.verts.length) { s.add(a); s.add(b); } }
  for (const fi of sel.faces) for (const v of m.faces[fi] || []) s.add(v);
  return s;
}

export function addVert(m, v) { const n = cloneMesh(m); n.verts.push([v[0], v[1], v[2]]); return { mesh: n, index: n.verts.length - 1 }; }
export function addEdge(m, a, b) {
  if (a === b || edgeTable(m).has(ekey(a, b))) return m;
  const n = cloneMesh(m); n.edges.push([a, b]); return n;
}
/** 면을 만든다. viewDir(보는 방향, 같은 좌표계)를 주면 면이 보는 사람 쪽을 향하게 한다. → {mesh, index} | null */
export function addFace(m, loop, viewDir) {
  if (loop.length < 3 || new Set(loop).size !== loop.length) return null;
  const want = new Set(loop);
  if (m.faces.some((f) => f.length === loop.length && f.every((v) => want.has(v)))) return null;
  const n = cloneMesh(m); let f = loop.slice();
  if (viewDir) { const nor = faceNormal(n.verts, f); if (nor[0] * viewDir[0] + nor[1] * viewDir[1] + nor[2] * viewDir[2] > 0) f.reverse(); }
  n.faces.push(f);
  const keys = new Set(faceEdgeKeys(f));
  n.edges = n.edges.filter(([a, b]) => !keys.has(ekey(a, b)));   // 면의 변이 된 선은 따로 둘 필요가 없다
  return { mesh: n, index: n.faces.length - 1 };
}
/** 면 하나를 법선 방향으로 d 만큼 잡아당긴다. 옆면이 생긴다. 혼자 있는 면이면 원래 자리에 바닥 면을 남겨 닫힌 모양이 되게 한다. */
export function extrudeFace(m, fi, d) {
  const f0 = m.faces[fi]; if (!f0 || !d) return m;
  const n = cloneMesh(m); const nor = faceNormal(n.verts, f0); const table = edgeTable(m);
  const alone = faceEdgeKeys(f0).every((k) => table.get(k).faces.length === 1);
  const base = n.verts.length; const cnt = f0.length;
  for (const vi of f0) { const v = n.verts[vi]; n.verts.push([v[0] + nor[0] * d, v[1] + nor[1] * d, v[2] + nor[2] * d]); }
  n.faces[fi] = f0.map((_, i) => base + i);
  // 혼자 있는 면을 뒤쪽으로 당기면 덩어리가 반대편에 생기므로 면 방향을 모두 뒤집는다.
  // (덩어리의 한 면을 안으로 밀 때는 그대로 두면 오목한 홈이 된다.)
  const flip = alone && d < 0;
  for (let i = 0; i < cnt; i++) {
    const j = (i + 1) % cnt;
    n.faces.push(flip ? [f0[j], f0[i], base + i, base + j] : [f0[i], f0[j], base + j, base + i]);
  }
  if (alone) n.faces.push(flip ? f0.slice() : f0.slice().reverse());
  if (flip) n.faces[fi].reverse();
  return n;
}
export function moveVerts(m, idxs, delta) {
  const n = cloneMesh(m);
  for (const i of idxs) { const v = n.verts[i]; if (v) { v[0] += delta[0]; v[1] += delta[1]; v[2] += delta[2]; } }
  return n;
}
/** 고른 점·선·면을 지운다. 선을 지우면 그 선을 쓰던 면도 사라지고, 면의 나머지 변은 선으로 남는다. */
export function removeSelection(m, sel) {
  const delV = new Set(sel.verts), delE = new Set(sel.edges), delF = new Set(sel.faces);
  const faces = []; let edges = m.edges.map((e) => [e[0], e[1]]);
  const have = new Set(edges.map(([a, b]) => ekey(a, b)));
  const brokenEdges = [];
  m.faces.forEach((f, fi) => {
    if (delF.has(fi) || f.some((v) => delV.has(v))) return;
    const keys = faceEdgeKeys(f);
    if (keys.some((k) => delE.has(k))) { for (let i = 0; i < f.length; i++) brokenEdges.push([f[i], f[(i + 1) % f.length]]); return; }
    faces.push(f.slice());
  });
  const faceKeys = new Set(); for (const f of faces) for (const k of faceEdgeKeys(f)) faceKeys.add(k);
  for (const [a, b] of brokenEdges) { const k = ekey(a, b); if (!have.has(k) && !faceKeys.has(k)) { have.add(k); edges.push([a, b]); } }
  edges = edges.filter(([a, b]) => !delV.has(a) && !delV.has(b) && !delE.has(ekey(a, b)));
  const map = new Map(); const verts = [];
  m.verts.forEach((v, i) => { if (!delV.has(i)) { map.set(i, verts.length); verts.push([v[0], v[1], v[2]]); } });
  return { verts, faces: faces.map((f) => f.map((i) => map.get(i))), edges: edges.map(([a, b]) => [map.get(a), map.get(b)]), smooth: m.smooth | 0 };
}
/** 고른 선(닫힌 고리) 또는 고른 점 3개 이상으로 면을 채운다. → {mesh, index} | {error:'쉬운 말'} */
export function fillFromSelection(m, sel, viewDir) {
  let loop = null;
  const eks = [...sel.edges];
  if (eks.length >= 3) {
    const adj = new Map();
    for (const k of eks) { const [a, b] = k.split('-').map(Number); if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []); adj.get(a).push(b); adj.get(b).push(a); }
    if ([...adj.values()].some((l) => l.length !== 2)) return { error: '선이 한 바퀴로 이어져 있어야 해요. 끊긴 곳이 없는지 봐 주세요.' };
    const first = adj.keys().next().value; loop = [first]; let prev = -1, cur = first;
    for (;;) { const l = adj.get(cur); const nx = l[0] !== prev ? l[0] : l[1]; if (nx === first) break; loop.push(nx); prev = cur; cur = nx; if (loop.length > adj.size) break; }
    if (loop.length !== adj.size) return { error: '고리 하나만 골라 주세요.' };
  } else {
    const vs = [...selectionVerts(m, sel)];
    if (vs.length < 3) return { error: '점을 3개 이상 고르거나, 한 바퀴로 이어진 선을 골라 주세요.' };
    const c = [0, 0, 0]; for (const i of vs) { c[0] += m.verts[i][0] / vs.length; c[1] += m.verts[i][1] / vs.length; c[2] += m.verts[i][2] / vs.length; }
    const rel = vs.map((i) => [m.verts[i][0] - c[0], m.verts[i][1] - c[1], m.verts[i][2] - c[2]]);
    let best = null, bl = 0;
    for (let i = 0; i < rel.length; i++) for (let j = i + 1; j < rel.length; j++) {
      const a = rel[i], b = rel[j]; const x = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const l = Math.hypot(...x);
      if (l > bl) { bl = l; best = [x[0] / l, x[1] / l, x[2] / l]; }
    }
    if (!best) return { error: '점들이 한 줄로 서 있어서 면을 만들 수 없어요.' };
    const u = rel.reduce((p, q) => (Math.hypot(...q) > Math.hypot(...p) ? q : p)); const ul = Math.hypot(...u); const U = [u[0] / ul, u[1] / ul, u[2] / ul];
    const V = [best[1] * U[2] - best[2] * U[1], best[2] * U[0] - best[0] * U[2], best[0] * U[1] - best[1] * U[0]];
    const ang = rel.map((r) => Math.atan2(r[0] * V[0] + r[1] * V[1] + r[2] * V[2], r[0] * U[0] + r[1] * U[1] + r[2] * U[2]));
    loop = vs.map((v, i) => [v, ang[i]]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  }
  const r = addFace(m, loop, viewDir);
  return r || { error: '거기에는 이미 면이 있어요.' };
}
/** 점들의 가운데(경계 상자 중심) */
export function boundsCenter(verts) {
  if (!verts.length) return [0, 0, 0];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of verts) for (let i = 0; i < 3; i++) { if (v[i] < lo[i]) lo[i] = v[i]; if (v[i] > hi[i]) hi[i] = v[i]; }
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}
