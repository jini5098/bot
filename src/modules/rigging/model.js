// 관절 조각의 데이터 부분: 몸체 나누기, 관절 만들기, 모터 달기. 화면과 상관없는 계산만 둔다.
import * as THREE from 'three';

export const TYPES = {
  fixed: { label: '고정', desc: '움직이지 않게 딱 붙여요.', use: '장식, 받침대', color: '#77726a' },
  wheel: { label: '바퀴', desc: '빙글빙글 계속 돌아요.', use: '바퀴, 프로펠러', color: '#3f7fd1' },
  hinge: { label: '경첩', desc: '정해 둔 각도만큼 접혔다 펴져요.', use: '팔, 집게, 고개', color: '#e0862f' },
  slider: { label: '슬라이드', desc: '똑바로 왔다 갔다 해요.', use: '리프트, 서랍', color: '#4f9d69' },
};
export const BODY_COLORS = ['#e07a5f', '#3d9a8b', '#b565a7', '#d9a441', '#5b8def', '#7aa35a', '#c4627a', '#5aa7c9'];
const r2 = (v) => Math.round(v * 100) / 100 + 0;
const r4 = (v) => Math.round(v * 10000) / 10000 + 0;

/** 몸체 색은 id 로 정한다(다른 몸체가 생기거나 지워져도 색이 안 바뀐다) */
export function bodyColor(p, bodyId) {
  if (bodyId === 'base') return '#9a948a';
  let hsh = 0; for (const ch of String(bodyId)) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
  return BODY_COLORS[hsh % BODY_COLORS.length];
}
/** 모터 부품의 방향: 모터 축(로컬 +Z)이 관절 축을 향하게 */
export function motorQuat(axis) {
  const v = new THREE.Vector3(...axis); if (v.lengthSq() < 1e-8) return [0, 0, 0, 1];
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.normalize()).toArray().map(r4);
}
/** bodyId 에서 몸통 쪽으로 올라가는 길: [bodyId, 부모, 부모의 부모, ...] */
export function chainUp(p, bodyId) {
  const out = []; let cur = bodyId; const seen = new Set();
  while (cur && !seen.has(cur) && p.bodies[cur]) { seen.add(cur); out.push(cur); if (cur === 'base') break; const j = parentJoint(p, cur); if (!j) break; cur = j.bodyA; }
  return out;
}
export function bodyPartIds(p, bodyId) { return Object.values(p.parts).filter((x) => (x.bodyId || 'base') === bodyId).map((x) => x.id); }
/** 묶기(group)가 같은 물체를 함께 넣는다 */
export function expandGroups(p, ids) {
  const out = new Set();
  for (const id of ids) { const part = p.parts[id]; if (!part) continue; out.add(id); if (part.group) for (const o of Object.values(p.parts)) if (o.group === part.group) out.add(o.id); }
  return [...out];
}
export function parentJoint(p, bodyId) { return Object.values(p.joints).find((j) => j.bodyB === bodyId) || null; }
/** bodyId 가 ancestorId 의 아래(자손)에 있는가 */
export function isDescendant(p, bodyId, ancestorId) {
  let cur = bodyId; const seen = new Set();
  while (cur && cur !== 'base' && !seen.has(cur)) { seen.add(cur); const j = parentJoint(p, cur); if (!j) return false; if (j.bodyA === ancestorId) return true; cur = j.bodyA; }
  return false;
}
export function boxOf(app, p, partIds) {
  const box = new THREE.Box3(); const v = new THREE.Vector3();
  let ids = partIds.filter((id) => p.parts[id] && !p.parts[id].hole); if (!ids.length) ids = partIds.filter((id) => p.parts[id]);
  for (const id of ids) { const pts = app.geom.partWorldPoints(p.parts[id]); for (let i = 0; i < pts.length; i += 3) box.expandByPoint(v.set(pts[i], pts[i + 1], pts[i + 2])); }
  return box;
}
export function centerOf(app, p, partIds) { const b = boxOf(app, p, partIds); return b.isEmpty() ? [0, 0, 0] : b.getCenter(new THREE.Vector3()).toArray().map(r2); }
/** 두 몸체가 맞닿는 곳(대략): 겹치는 구간은 그 가운데, 떨어진 방향은 움직이는 부분의 가까운 면 */
export function contactPoint(app, p, bodyA, bodyB) {
  const B = boxOf(app, p, bodyPartIds(p, bodyB)); if (B.isEmpty()) return [0, 0, 0];
  const A = boxOf(app, p, bodyPartIds(p, bodyA)); if (A.isEmpty()) return B.getCenter(new THREE.Vector3()).toArray().map(r2);
  const out = [];
  for (const k of ['x', 'y', 'z']) {
    const lo = Math.max(A.min[k], B.min[k]), hi = Math.min(A.max[k], B.max[k]);
    if (lo <= hi) out.push((lo + hi) / 2); else out.push(B.min[k] > A.max[k] ? B.min[k] : B.max[k]);
  }
  return out.map(r2);
}
export function wheelLike(part) { return part?.geom?.type === 'prim' && ['wheel', 'cylinder', 'tube', 'torus'].includes(part.geom.shape); }
/** 바퀴 모양 물체가 도는 축(월드). 모르면 null */
export function spinAxisOfPart(part) {
  const g = part?.geom; let local = null;
  if (g?.type === 'prim') { if (g.shape === 'wheel') local = [1, 0, 0]; else if (['cylinder', 'tube', 'torus', 'cone', 'capsule'].includes(g.shape)) local = [0, 1, 0]; }
  else if (g?.type === 'lathe') local = [0, 1, 0];
  if (!local) return null;
  return new THREE.Vector3(...local).applyQuaternion(new THREE.Quaternion(...part.quat)).toArray();
}
/** 축을 길이 1로 맞추고, 바퀴는 x ≥ 0 이 되게 뒤집는다(약속 12-6) */
export function normAxis(axis, type) {
  const v = new THREE.Vector3(...(Array.isArray(axis) && axis.length === 3 ? axis.map(Number) : [1, 0, 0]));
  if (![v.x, v.y, v.z].every(Number.isFinite) || v.lengthSq() < 1e-8) v.set(type === 'slider' ? 0 : 1, type === 'slider' ? 1 : 0, 0);
  v.normalize();
  if (type === 'wheel' && v.x < -1e-6) v.negate();
  return v.toArray().map(r4);
}
export function defaultAxis(p, type, bodyB) {
  if (type === 'wheel') { for (const id of bodyPartIds(p, bodyB)) { const a = wheelLike(p.parts[id]) && spinAxisOfPart(p.parts[id]); if (a) return normAxis(a, type); } return [1, 0, 0]; }
  if (type === 'slider') return [0, 1, 0];
  return [1, 0, 0];
}
export function defaultAnchor(app, p, type, bodyA, bodyB) {
  if (type === 'hinge' || type === 'fixed') return contactPoint(app, p, bodyA, bodyB);
  return centerOf(app, p, bodyPartIds(p, bodyB));
}
export function defaultRange(type) { return type === 'hinge' ? [-90, 90] : type === 'slider' ? [0, 5] : [0, 0]; }
/** 앞이 +Z, 위가 +Y 이면 왼쪽은 +X (위 × 앞 = Y × Z = +X) */
export function recommendDrive(anchor) { return anchor[0] > 0.05 ? 'left' : anchor[0] < -0.05 ? 'right' : null; }
export function motorTypeOf(type) { return type === 'wheel' ? 'dcmotor' : type === 'hinge' || type === 'slider' ? 'servo' : null; }
export function uniqueName(dict, base, numberFirst = false) {
  const names = new Set(Object.values(dict).map((x) => x.name));
  if (!numberFirst && !names.has(base)) return base;
  let i = numberFirst ? 1 : 2; while (names.has(`${base} ${i}`)) i++; return `${base} ${i}`;
}
/** 고른 물체들이 base 가 아닌 한 몸체의 전부이면 그 몸체 id */
export function wholeBodyOf(p, ids) {
  const bs = new Set(ids.map((id) => p.parts[id]?.bodyId || 'base')); if (bs.size !== 1) return null;
  const b = [...bs][0]; if (b === 'base' || !p.bodies[b]) return null;
  const all = bodyPartIds(p, b); return all.length === ids.length ? b : null;
}

// ---- 검사: 문제가 있으면 쉬운 말 한 문장, 없으면 null ----
export function makeBodyProblem(p, ids) {
  if (!ids.length) return '움직일 물체를 먼저 골라 주세요.';
  if (wholeBodyOf(p, ids)) return null;
  const set = new Set(ids);
  const baseLeft = Object.values(p.parts).some((x) => (x.bodyId || 'base') === 'base' && !set.has(x.id));
  const takesBase = ids.some((id) => (p.parts[id].bodyId || 'base') === 'base');
  if (takesBase && !baseLeft) return '몸통에 물체가 하나는 남아야 해요. 몸통으로 둘 물체는 빼고 골라 주세요.';
  return null;
}
export function jointProblem(p, { type, bodyA, bodyB }) {
  if (!TYPES[type]) return '관절 종류를 골라 주세요.';
  if (!bodyB || bodyB === 'base' || !p.bodies[bodyB]) return '움직이는 부분을 먼저 만들어 주세요. 몸통은 움직이는 부분이 될 수 없어요.';
  if (!p.bodies[bodyA]) return '붙일 곳을 찾지 못했어요. 다시 골라 주세요.';
  if (bodyA === bodyB) return '자기 자신에게는 붙일 수 없어요. 다른 부분을 골라 주세요.';
  if (isDescendant(p, bodyA, bodyB)) return `"${p.bodies[bodyA].name}"은(는) 이미 "${p.bodies[bodyB].name}"에 매달려 있어요. 서로 맞물리면 고리가 되니 다른 곳에 붙여 주세요.`;
  return null;
}

// ---- 같은 store.update 안에서 쓰는 함수들 (p = 프로젝트). 검사는 미리 끝냈다고 본다 ----
export function rawMakeBody(app, p, ids, name) {
  const whole = wholeBodyOf(p, ids);
  if (whole) { if (name) p.bodies[whole].name = name; return whole; }
  const id = app.uid('b');
  p.bodies[id] = { id, name: name || uniqueName(p.bodies, '움직이는 부분', true) };
  const old = new Set(); const set = new Set(ids);
  for (const pid of ids) { old.add(p.parts[pid].bodyId || 'base'); p.parts[pid].bodyId = id; }
  for (const c of Object.values(p.components)) if (c.mount && c.mount.partId && set.has(c.mount.partId)) c.mount.bodyId = id;
  for (const b of old) if (b !== 'base' && p.bodies[b] && !bodyPartIds(p, b).length) app.ops.raw.dissolveBody(p, b);
  return id;
}
export function rawAddJoint(app, p, spec) {
  const type = spec.type; const bodyA = spec.bodyA || 'base'; const bodyB = spec.bodyB;
  const old = parentJoint(p, bodyB); if (old) app.ops.raw.removeJoint(p, old.id);   // 몸체마다 부모 관절은 하나(트리)
  const id = app.uid('j');
  const anchor = Array.isArray(spec.anchor) && spec.anchor.length === 3 && spec.anchor.every(Number.isFinite) ? spec.anchor.map(r2) : defaultAnchor(app, p, type, bodyA, bodyB);
  const axis = spec.axis ? normAxis(spec.axis, type) : defaultAxis(p, type, bodyB);
  const [dmin, dmax] = defaultRange(type);
  let min = Number.isFinite(spec.min) ? spec.min : dmin, max = Number.isFinite(spec.max) ? spec.max : dmax; if (min > max) [min, max] = [max, min];
  p.joints[id] = {
    id, name: spec.name || uniqueName(p.joints, `${p.bodies[bodyB].name} 관절`), type, bodyA, bodyB, anchor, axis, min, max,
    motorComp: null, drive: type === 'wheel' ? (spec.drive !== undefined ? spec.drive : recommendDrive(anchor)) : null, reverse: !!spec.reverse,
  };
  return id;
}
export function rawAttachMotor(app, p, jointId) {
  const j = p.joints[jointId]; const type = motorTypeOf(j.type);
  if (j.motorComp && p.components[j.motorComp]) { if (p.components[j.motorComp].type === type) return j.motorComp; app.ops.raw.removeComponent(p, j.motorComp); }
  const names = new Set(Object.values(p.components).map((c) => c.name));
  const base = `${p.bodies[j.bodyB]?.name || '관절'} 모터`; let name = base, i = 2; while (names.has(name)) name = `${base} ${i++}`;
  return app.ops.raw.addComponent(p, type, { name, jointId, mount: { bodyId: j.bodyA, partId: null, pos: [...j.anchor], quat: motorQuat(j.axis) } });
}
/** 관절 값을 바꾼다. 축·위치·종류에 따라 딸린 값(모터 자리, 범위, 운전 방향)도 맞춘다. → 알릴 말 | null */
export function rawPatchJoint(app, p, id, patch) {
  const j = p.joints[id]; let note = null;
  if (patch.name != null) j.name = String(patch.name).trim() || j.name;
  if (patch.bodyA && patch.bodyA !== j.bodyA) j.bodyA = patch.bodyA;
  if (patch.type && patch.type !== j.type && TYPES[patch.type]) {
    const had = j.motorComp && p.components[j.motorComp];
    j.type = patch.type; [j.min, j.max] = defaultRange(j.type);
    if (!patch.axis) j.axis = defaultAxis(p, j.type, j.bodyB);
    if (!patch.anchor) j.anchor = defaultAnchor(app, p, j.type, j.bodyA, j.bodyB);
    j.drive = j.type === 'wheel' ? recommendDrive(j.anchor) : null;
    if (had && motorTypeOf(j.type) !== p.components[j.motorComp].type) {
      app.ops.raw.removeComponent(p, j.motorComp);
      if (motorTypeOf(j.type)) { rawAttachMotor(app, p, id); note = '관절 종류가 바뀌어서 모터도 맞는 것으로 바꿨어요. 회로 전선은 다시 이어 주세요.'; }
      else note = '고정 관절은 움직이지 않아서 모터를 뗐어요.';
    }
  }
  if (patch.anchor) j.anchor = patch.anchor.map((v) => r2(Number(v) || 0));
  if (patch.axis) j.axis = normAxis(patch.axis, j.type);
  if (patch.min != null && Number.isFinite(patch.min)) j.min = patch.min;
  if (patch.max != null && Number.isFinite(patch.max)) j.max = patch.max;
  if (j.type === 'hinge') { j.min = Math.max(-180, Math.min(180, j.min)); j.max = Math.max(-180, Math.min(180, j.max)); }
  if (j.min > j.max) [j.min, j.max] = [j.max, j.min];
  if (patch.drive !== undefined) j.drive = j.type === 'wheel' && (patch.drive === 'left' || patch.drive === 'right') ? patch.drive : null;
  if (patch.reverse !== undefined) j.reverse = !!patch.reverse;
  const m = j.motorComp && p.components[j.motorComp];
  if (m && m.mount && !m.mount.partId) { m.mount.bodyId = j.bodyA; m.mount.pos = [...j.anchor]; if (patch.axis || patch.type) m.mount.quat = motorQuat(j.axis); }   // 모터는 관절 자리를 따라간다
  return note;
}
/** 바퀴 모양 물체마다: 몸체 나누기 + 바퀴 관절 + 모터. → [{bodyId, jointId, compId}] */
export function rawQuickWheel(app, p, partIds) {
  const out = []; const done = new Set();
  for (const pid of partIds) {
    const part = p.parts[pid]; if (!part || done.has(pid)) continue;
    const cur = part.bodyId || 'base';
    let unit = expandGroups(p, [pid]); let bodyA = cur;
    if (cur !== 'base' && wholeBodyOf(p, unit) === cur) bodyA = parentJoint(p, cur)?.bodyA || 'base';
    unit.forEach((id) => done.add(id));
    if (makeBodyProblem(p, unit)) continue;
    const anchor = centerOf(app, p, unit);
    const side = recommendDrive(anchor);
    const whole = wholeBodyOf(p, unit);
    const base = side === 'left' ? '왼쪽 바퀴' : side === 'right' ? '오른쪽 바퀴' : '바퀴';
    const bodyId = whole || rawMakeBody(app, p, unit, uniqueName(p.bodies, base));
    if (jointProblem(p, { type: 'wheel', bodyA, bodyB: bodyId })) bodyA = 'base';
    const axis = spinAxisOfPart(part) || [1, 0, 0];
    const jointId = rawAddJoint(app, p, { type: 'wheel', bodyA, bodyB: bodyId, anchor, axis });
    const compId = rawAttachMotor(app, p, jointId);
    out.push({ bodyId, jointId, compId });
  }
  return out;
}
