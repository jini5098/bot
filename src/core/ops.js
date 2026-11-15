// 여러 조각에 걸친 "지우기/추가하기" 공통 동작. 서로 가리키는 데이터가 꼬이지 않게 여기서만 한다.
import { store, uid } from './store.js';
import { CATALOG } from './catalog.js';

function nextCircuitSpot(p) { const n = Object.keys(p.components).length; return { x: 380 + (n % 4) * 190, y: 60 + Math.floor(n / 4) * 170, rot: 0 }; }
function uniqueName(p, base) { const names = new Set(Object.values(p.components).map((c) => c.name)); let i = 1; while (names.has(`${base} ${i}`)) i++; return `${base} ${i}`; }

/** 같은 store.update 안에서 쓰는 저수준 함수들 (p = 프로젝트) */
export const raw = {
  addComponent(p, type, opts = {}) {
    const def = CATALOG[type]; if (!def) throw new Error(`모르는 부품: ${type}`);
    if (def.single && Object.values(p.components).some((c) => c.type === type)) throw new Error(`${def.label}는 하나만 둘 수 있어요.`);
    const id = opts.id || uid('c');
    p.components[id] = { id, type, name: opts.name || uniqueName(p, def.label), props: { ...def.props, ...(opts.props || {}) }, circuit: opts.circuit || nextCircuitSpot(p), mount: opts.mount || null, jointId: opts.jointId || null };
    if (opts.jointId && p.joints[opts.jointId]) p.joints[opts.jointId].motorComp = id;
    return id;
  },
  removeComponent(p, id) {
    const c = p.components[id]; if (!c || c.type === 'uno') return false;
    for (const [wid, w] of Object.entries(p.wires)) if (w.a.comp === id || w.b.comp === id) delete p.wires[wid];
    for (const j of Object.values(p.joints)) if (j.motorComp === id) j.motorComp = null;
    delete p.components[id]; return true;
  },
  removeJoint(p, id) {
    const j = p.joints[id]; if (!j) return false;
    if (j.motorComp) raw.removeComponent(p, j.motorComp);
    delete p.joints[id]; return true;
  },
  /** 몸체(body)를 없애고 그 부품들을 target 몸체로 옮긴다. 관련 관절도 지운다. */
  dissolveBody(p, bodyId, target = 'base') {
    if (bodyId === 'base' || !p.bodies[bodyId]) return false;
    for (const part of Object.values(p.parts)) if (part.bodyId === bodyId) part.bodyId = target;
    for (const c of Object.values(p.components)) if (c.mount && c.mount.bodyId === bodyId) c.mount.bodyId = target;
    for (const j of Object.values(p.joints)) if (j.bodyA === bodyId || j.bodyB === bodyId) raw.removeJoint(p, j.id);
    delete p.bodies[bodyId]; return true;
  },
  removePart(p, id) {
    const part = p.parts[id]; if (!part) return false;
    const bodyId = part.bodyId; delete p.parts[id];
    for (const c of Object.values(p.components)) if (c.mount && c.mount.partId === id) c.mount = null;   // 붙어 있던 부품은 '아직 안 붙음'으로
    if (bodyId !== 'base' && !Object.values(p.parts).some((x) => x.bodyId === bodyId)) raw.dissolveBody(p, bodyId);
    return true;
  },
  removeWire(p, id) { if (!p.wires[id]) return false; delete p.wires[id]; return true; },
  removeObstacle(p, id) { if (!p.world.obstacles[id]) return false; delete p.world.obstacles[id]; return true; },
};

/** 되돌리기에 한 칸으로 남는 고수준 동작들 */
export const ops = {
  raw,
  addComponent(type, opts = {}) { let id = null; const ok = store.update(`${CATALOG[type]?.label || '부품'} 추가`, ['components', 'joints'], (p) => { id = raw.addComponent(p, type, opts); }); return ok ? id : null; },
  removeComponents(ids) { return store.update('부품 지우기', ['components', 'wires', 'joints'], (p) => ids.forEach((id) => raw.removeComponent(p, id))); },
  removeParts(ids) { return store.update('물체 지우기', ['parts', 'bodies', 'joints', 'components', 'wires'], (p) => ids.forEach((id) => raw.removePart(p, id))); },
  removeJoints(ids) { return store.update('관절 지우기', ['joints', 'components', 'wires'], (p) => ids.forEach((id) => raw.removeJoint(p, id))); },
  removeWires(ids) { return store.update('전선 지우기', ['wires'], (p) => ids.forEach((id) => raw.removeWire(p, id))); },
  removeObstacles(ids) { return store.update('장애물 지우기', ['world'], (p) => ids.forEach((id) => raw.removeObstacle(p, id))); },
  /** 지금 선택된 것을 종류에 맞게 지운다 */
  removeSelection() {
    const { kind, ids } = store.selection; if (!kind || !ids.length) return false;
    const fn = { part: ops.removeParts, component: ops.removeComponents, joint: ops.removeJoints, obstacle: ops.removeObstacles }[kind];
    const ok = fn ? fn(ids) : false; if (ok) store.clearSelection(); return ok;
  },
};
