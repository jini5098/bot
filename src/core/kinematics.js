// 관절 값으로 각 몸체가 조립 자세에서 얼마나 움직였는지 계산한다(정기구학).
// 관절 미리보기(rigging)와 "물리 끄기" 실행(physics)이 같이 쓴다.
import * as THREE from 'three';

/** values: { [jointId]: 값 }  (wheel/hinge: 도, slider: cm).  rootPose: base 몸체의 {pos,quat} (없으면 제자리)
 *  → Map(bodyId → {pos:[3], quat:[4]})  : viewport.setBodyPose 에 그대로 넣을 수 있는 변환 */
export function fk(project, values = {}, rootPose = null) {
  const out = new Map();
  const mats = new Map();
  const root = new THREE.Matrix4();
  if (rootPose) root.compose(new THREE.Vector3().fromArray(rootPose.pos), new THREE.Quaternion().fromArray(rootPose.quat), new THREE.Vector3(1, 1, 1));
  mats.set('base', root);
  const children = new Map();
  for (const j of Object.values(project.joints)) { if (!children.has(j.bodyA)) children.set(j.bodyA, []); children.get(j.bodyA).push(j); }
  const seen = new Set(['base']);
  const stack = ['base'];
  const T = new THREE.Matrix4(), Ti = new THREE.Matrix4(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), ax = new THREE.Vector3();
  while (stack.length) {
    const b = stack.pop();
    for (const j of children.get(b) || []) {
      if (seen.has(j.bodyB)) continue; seen.add(j.bodyB);
      const v = Number(values[j.id]) || 0;
      ax.fromArray(j.axis).normalize();
      const local = new THREE.Matrix4();
      if (j.type === 'wheel' || j.type === 'hinge') {
        T.makeTranslation(j.anchor[0], j.anchor[1], j.anchor[2]); Ti.makeTranslation(-j.anchor[0], -j.anchor[1], -j.anchor[2]);
        q.setFromAxisAngle(ax, THREE.MathUtils.degToRad(v)); M.makeRotationFromQuaternion(q);
        local.copy(T).multiply(M).multiply(Ti);
      } else if (j.type === 'slider') {
        local.makeTranslation(ax.x * v, ax.y * v, ax.z * v);
      }
      mats.set(j.bodyB, new THREE.Matrix4().copy(mats.get(b)).multiply(local));
      stack.push(j.bodyB);
    }
  }
  for (const id of Object.keys(project.bodies)) if (!mats.has(id)) mats.set(id, root.clone()); // 관절 없는 몸체는 base 를 따라간다
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  for (const [id, m] of mats) { const qq = new THREE.Quaternion(); m.decompose(p, qq, s); out.set(id, { pos: p.toArray(), quat: qq.toArray() }); }
  return out;
}
/** 서보 각도(0~180) → 관절 값. hinge: min~max(도), slider: min~max(cm) */
export function servoToJoint(joint, angle) { const a = Math.max(0, Math.min(180, angle)) / 180; return joint.min + (joint.max - joint.min) * a; }
/** 몸체 트리에서 부모 관절 찾기: bodyId 가 bodyB 인 관절 */
export function parentJoint(project, bodyId) { return Object.values(project.joints).find((j) => j.bodyB === bodyId) || null; }
