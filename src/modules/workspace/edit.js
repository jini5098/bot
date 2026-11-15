// 물체(part) 고치기 공통 동작: 옮기기(붙은 부품·관절도 함께), 복사, 대칭 복사, 묶기, 바닥에 놓기.
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const MIN_SCALE = 0.02;

export function makeEdit(app) {
  const { THREE, store } = app;
  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const Q = (a) => new THREE.Quaternion(a[0], a[1], a[2], a[3]);
  const matOf = (t) => new THREE.Matrix4().compose(V(t.pos), Q(t.quat), V(t.scale));
  const safeScale = (s) => s.map((v) => (Math.abs(v) < MIN_SCALE ? (v < 0 ? -MIN_SCALE : MIN_SCALE) : r4(v)));

  /** 같은 묶음(group)에 든 물체까지 넓힌 id 목록 */
  function expandGroups(ids) {
    const parts = store.project.parts; const out = new Set();
    const groups = new Set();
    for (const id of ids) { const p = parts[id]; if (!p) continue; out.add(id); if (p.group) groups.add(p.group); }
    if (groups.size) for (const p of Object.values(parts)) if (p.group && groups.has(p.group)) out.add(p.id);
    return [...out];
  }

  /** 이 물체들을 옮기면 같이 바뀌는 종류 */
  function kindsFor(ids) {
    const p = store.project; const set = new Set(ids); const kinds = ['parts'];
    if (Object.values(p.components).some((c) => c.mount && c.mount.partId && set.has(c.mount.partId))) kinds.push('components');
    if (Object.keys(p.joints).length) kinds.push('joints');
    return kinds;
  }

  /** store.update 안에서: changes(Map id → {pos?,quat?,scale?})를 적용하고, 붙은 부품과 관절도 같은 만큼 옮긴다(CONTRACT 12-7). */
  function applyRaw(p, changes) {
    const deltas = new Map();
    for (const [id, t] of changes) {
      const part = p.parts[id]; if (!part) continue;
      const next = { pos: (t.pos || part.pos).map(r4), quat: (t.quat || part.quat).map(r6), scale: safeScale(t.scale || part.scale) };
      const old = matOf(part);
      const D = matOf(next).multiply(old.invert());
      const dq = Q(next.quat).multiply(Q(part.quat).invert());
      part.pos = next.pos; part.quat = next.quat; part.scale = next.scale;
      deltas.set(id, { D, dq });
    }
    if (!deltas.size) return;
    for (const c of Object.values(p.components)) {
      const d = c.mount && c.mount.partId && deltas.get(c.mount.partId); if (!d) continue;
      c.mount.pos = V(c.mount.pos).applyMatrix4(d.D).toArray().map(r4);
      c.mount.quat = d.dq.clone().multiply(Q(c.mount.quat)).normalize().toArray().map(r6);
    }
    const byBody = new Map();
    for (const part of Object.values(p.parts)) { if (!byBody.has(part.bodyId)) byBody.set(part.bodyId, []); byBody.get(part.bodyId).push(part.id); }
    for (const j of Object.values(p.joints)) {
      const list = byBody.get(j.bodyB); if (!list || !list.length || !list.every((id) => deltas.has(id))) continue;
      const d = deltas.get(list[0]);
      j.anchor = V(j.anchor).applyMatrix4(d.D).toArray().map(r4);
      const ax = V(j.axis).applyQuaternion(d.dq); if (ax.lengthSq() > 1e-9) j.axis = ax.normalize().toArray().map(r6);
    }
  }

  /** 물체 여러 개의 자세를 한 번에 바꾼다. changes: Map 또는 {id: {pos,quat,scale}} */
  function transformParts(label, changes, opts = {}) {
    const map = changes instanceof Map ? changes : new Map(Object.entries(changes));
    if (!map.size) return false;
    return store.update(label, kindsFor([...map.keys()]), (p) => applyRaw(p, map), opts);
  }

  function clonePart(src, id) {
    const c = JSON.parse(JSON.stringify(src)); c.id = id; return c;
  }
  function copyName(name) { return /복사$/.test(name || '') ? name : `${name || '물체'} 복사`; }

  /** 복사해서 조금 옆에 놓는다 → 새 id 목록. 붙은 부품은 복사하지 않는다. */
  function duplicate(ids, offset = [2, 0, 2], sourceParts = null, label = '물체 복사') {
    const src = sourceParts || expandGroups(ids).map((id) => store.project.parts[id]).filter(Boolean);
    if (!src.length) return [];
    const made = []; const groupMap = new Map();
    const ok = store.update(label, ['parts'], (p) => {
      for (const s of src) {
        const id = app.uid('p'); const c = clonePart(s, id);
        c.name = copyName(s.name); c.pos = [r4(s.pos[0] + offset[0]), r4(s.pos[1] + offset[1]), r4(s.pos[2] + offset[2])];
        if (!p.bodies[c.bodyId]) c.bodyId = 'base';
        if (s.group) { if (!groupMap.has(s.group)) groupMap.set(s.group, app.uid('g')); c.group = groupMap.get(s.group); }
        c.hidden = false;
        p.parts[id] = c; made.push(id);
      }
    });
    return ok ? made : [];
  }

  // 왼쪽·오른쪽이 같은 모양(뒤집어도 그대로)인지. 그러면 scale 을 뒤집지 않아도 된다.
  function symmetricX(geom) { return geom && (geom.type === 'prim' || geom.type === 'lathe'); }

  /** X=0 면(로봇의 가운데)을 기준으로 거울처럼 복사 → 새 id 목록 */
  function mirror(ids) {
    const src = expandGroups(ids).map((id) => store.project.parts[id]).filter(Boolean);
    if (!src.length) return [];
    const made = []; const groupMap = new Map();
    const ok = store.update('대칭 복사', ['parts'], (p) => {
      for (const s of src) {
        const id = app.uid('p'); const c = clonePart(s, id);
        c.name = /\(대칭\)$/.test(s.name || '') ? s.name : `${s.name || '물체'} (대칭)`;
        c.pos = [r4(-s.pos[0]), s.pos[1], s.pos[2]];
        c.quat = [s.quat[0], -s.quat[1], -s.quat[2], s.quat[3]];
        if (!symmetricX(s.geom)) c.scale = [-s.scale[0], s.scale[1], s.scale[2]];
        if (s.group) { if (!groupMap.has(s.group)) groupMap.set(s.group, app.uid('g')); c.group = groupMap.get(s.group); }
        c.hidden = false;
        p.parts[id] = c; made.push(id);
      }
    });
    return ok ? made : [];
  }

  function group(ids) {
    ids = expandGroups(ids); if (ids.length < 2) return null;
    const g = app.uid('g');
    return store.update('묶기', ['parts'], (p) => { for (const id of ids) if (p.parts[id]) p.parts[id].group = g; }) ? g : null;
  }
  function ungroup(ids) {
    ids = expandGroups(ids).filter((id) => store.project.parts[id]?.group); if (!ids.length) return false;
    return store.update('묶음 풀기', ['parts'], (p) => { for (const id of ids) if (p.parts[id]) p.parts[id].group = null; });
  }

  /** 물체들의 가장 낮은 곳 높이(y) */
  function lowestY(ids) {
    let min = Infinity;
    for (const id of ids) {
      const part = store.project.parts[id]; if (!part) continue;
      const pts = app.geom.partWorldPoints(part);
      for (let i = 1; i < pts.length; i += 3) if (pts[i] < min) min = pts[i];
    }
    return min;
  }
  /** 선택한 물체들의 가장 아래가 바닥(y=0)에 닿게 한다 */
  function dropToFloor(ids) {
    ids = expandGroups(ids); const min = lowestY(ids);
    if (!Number.isFinite(min) || Math.abs(min) < 1e-4) return false;
    const changes = new Map();
    for (const id of ids) { const part = store.project.parts[id]; if (part) changes.set(id, { pos: [part.pos[0], part.pos[1] - min, part.pos[2]] }); }
    return transformParts('바닥에 놓기', changes);
  }

  /** 바닥 밑으로 내려간 물체가 있으면 그만큼 함께 올린다 → 올렸으면 true */
  function liftAboveFloor(ids, opts = {}) {
    ids = ids.filter((id) => store.project.parts[id]); const min = lowestY(ids);
    if (!Number.isFinite(min) || min > -0.005) return false;
    const changes = new Map();
    for (const id of ids) { const part = store.project.parts[id]; changes.set(id, { pos: [part.pos[0], part.pos[1] - min, part.pos[2]] }); }
    return transformParts('바닥 위로 올리기', changes, opts);
  }

  // 복사해 두기 / 붙여넣기
  let clip = null; let pasteCount = 0;
  function copy(ids) {
    const src = expandGroups(ids).map((id) => store.project.parts[id]).filter(Boolean);
    if (!src.length) return 0;
    clip = JSON.parse(JSON.stringify(src)); pasteCount = 0; return clip.length;
  }
  function paste() {
    if (!clip || !clip.length) return [];
    pasteCount += 1; const d = 2 * pasteCount;
    return duplicate([], [d, 0, d], clip, '붙여넣기');
  }
  const hasClip = () => !!(clip && clip.length);

  return { expandGroups, kindsFor, applyRaw, transformParts, duplicate, mirror, group, ungroup, dropToFloor, liftAboveFloor, lowestY, copy, paste, hasClip, matOf };
}
