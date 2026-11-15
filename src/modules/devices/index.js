// devices 조각: 부품 3D 모양, 몸체에 붙이기, 실행 중 동작.
import * as THREE from 'three';
import { model, dimsOf, isFlat, disposeModel, ghostify, modelKey } from './models.js';
import { icon } from './icons.js';
import { registerBehaviors } from './behaviors.js';
import { createGuides } from './guides.js';

const CSS = `
.devices-row{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border:2px solid var(--line);background:var(--paper);border-radius:11px 8px 10px 8px;padding:6px 8px;margin:5px 0;cursor:pointer;box-shadow:var(--shadow-s)}
.devices-row:hover{border-color:var(--accent);background:var(--accent-soft)}
.devices-row.on{border-color:var(--accent);background:var(--accent-soft)}
.devices-row .devices-ico{flex:0 0 24px;height:24px;color:var(--ink)}
.devices-row b{display:block;font-size:13px}
.devices-row span.devices-desc{display:block;font-size:12px;color:var(--sub);line-height:1.3}
.devices-cat{margin:12px 0 2px;font-size:13px;font-weight:700;color:var(--sub)}
.devices-note{font-size:12px;color:var(--sub);background:var(--paper-2);border-radius:8px;padding:6px 8px;margin:5px 0}
.devices-pins{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}
.devices-pins td{padding:2px 4px;border-top:1px solid var(--line);vertical-align:top}
.devices-pins td:first-child{font-weight:700;font-family:var(--mono);white-space:nowrap}
.devices-btns{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.devices-raybtn{position:absolute;left:10px;bottom:10px;box-shadow:var(--shadow-s)}
.devices-raybtn[hidden]{display:none}
`;

export async function init(app) {
  const { store, ui, bus, viewport, runtime, ops, catalog } = app;
  const { CATALOG, CATEGORIES } = catalog; const h = ui.h;
  document.head.append(h('style', { text: CSS }));

  // ================= 3D 모델을 프로젝트에 맞추기 =================
  const models = new Map();   // compId → {obj, key}
  function syncModels() {
    const p = store.project;
    for (const [id, m] of models) { const c = p.components[id]; if (!c || !c.mount || modelKey(c) !== m.key) { m.obj.parent?.remove(m.obj); disposeModel(m.obj); models.delete(id); } }
    for (const c of Object.values(p.components)) {
      if (!c.mount || !CATALOG[c.type]) continue;
      let m = models.get(c.id);
      if (!m) { const obj = model(c.type, c); obj.userData.pick = { kind: 'component', id: c.id }; m = { obj, key: modelKey(c) }; models.set(c.id, m); }
      const g = viewport.bodyGroup(p.bodies[c.mount.bodyId] ? c.mount.bodyId : 'base');
      if (m.obj.parent !== g) g.add(m.obj);
      m.obj.position.fromArray(c.mount.pos); m.obj.quaternion.fromArray(c.mount.quat);
    }
    syncOutline();
  }
  // 선택 표시(테두리 상자)
  const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: '#3f7fd1' }));
  outline.visible = false; viewport.helpers.add(outline);
  function syncOutline() {
    const s = store.selection; const c = s.kind === 'component' && s.ids.length === 1 ? store.project.components[s.ids[0]] : null;
    const pose = c && !store.locked && !app.modules.workspace ? viewport.mountPose(c.id) : null;   // workspace 가 있으면 그쪽이 선택 상자를 그린다
    outline.visible = !!pose; if (!pose) return;
    const d = dimsOf(c.type); outline.position.fromArray(pose.pos); outline.quaternion.fromArray(pose.quat); outline.scale.set(d[0] + 0.3, d[1] + 0.3, d[2] + 0.3);
  }
  bus.on('project:changed', () => { syncModels(); renderList(); });
  bus.on('selection:changed', syncOutline); bus.on('lock:changed', syncOutline);

  // ================= 붙이기 =================
  function mountAt(compId, m) {
    if (!store.project.components[compId] || !m?.pos) return false;
    return store.update('부품 붙이기', ['components'], (p) => { p.components[compId].mount = { bodyId: p.bodies[m.bodyId] ? m.bodyId : 'base', partId: m.partId ?? null, pos: [...m.pos], quat: [...(m.quat || [0, 0, 0, 1])] }; });
  }
  function unmount(compId) {
    if (!store.project.components[compId]?.mount) return false;
    return store.update('부품 떼어 내기', ['components'], (p) => { p.components[compId].mount = null; });
  }
  /** 표면의 점·법선 → 부품 자세. 눕히는 부품은 +Y 가, 나머지는 +Z 가 표면 바깥을 본다. */
  function surfacePose(type, point, normal) {
    const n = normal.clone().normalize(); const d = dimsOf(type); const flat = isFlat(type);
    const hint = Math.abs(flat ? n.z : n.y) > 0.95 ? (flat ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1)) : (flat ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
    const side = hint.clone().addScaledVector(n, -hint.dot(n)).normalize();   // 표면에 누운 방향
    let x, y, z;
    if (flat) { y = n; z = side; x = new THREE.Vector3().crossVectors(y, z); } else { z = n; y = side; x = new THREE.Vector3().crossVectors(y, z); }
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const pos = point.clone().addScaledVector(n, (flat ? d[1] : d[2]) / 2);
    return { pos: pos.toArray().map((v) => Math.round(v * 1000) / 1000), quat: quat.toArray() };
  }
  let pending = null;   // {type, compId|null}
  let ghost = null; let downAt = null;
  function clearGhost() { if (ghost) { viewport.helpers.remove(ghost); disposeModel(ghost); ghost = null; } }
  function startMount(type, compId) {
    if (store.locked) return;
    if (!Object.values(store.project.parts).some((x) => !x.hole)) { ui.toast('먼저 모델링에서 몸체를 만들어요. 그 위에 부품을 붙일 수 있어요.', 'warn'); return; }
    if (ui.tool === 'mount') ui.setTool('select');
    pending = { type, compId: compId || null };
    clearGhost(); ghost = ghostify(model(type, compId ? store.project.components[compId] : null)); ghost.visible = false; viewport.helpers.add(ghost);
    ui.setTool('mount', { hint: `${CATALOG[type].label}: 붙일 곳(몸체 표면)을 눌러요. 그만두려면 Esc 를 눌러요.`, cursor: 'crosshair', onCancel: () => { pending = null; clearGhost(); renderList(); } });
    renderList();
  }
  function hitSurface(e) {
    const hit = viewport.pick(e.clientX, e.clientY, { kinds: ['part'], filter: (info) => !store.project.parts[info.id]?.hole });
    if (!hit) return null;
    let n = hit.normal;
    if (hit.hit?.face) n = hit.hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.hit.object.matrixWorld)).normalize();
    const ray = viewport.rayFrom(e.clientX, e.clientY); if (n.dot(ray.direction) > 0) n = n.clone().negate();
    const part = store.project.parts[hit.id];
    return { ...surfacePose(pending.type, hit.point, n), bodyId: part.bodyId || 'base', partId: hit.id };
  }
  const dom = viewport.dom;
  dom.addEventListener('pointermove', (e) => {
    if (ui.tool !== 'mount' || !pending || !ghost) return;
    const s = hitSurface(e); ghost.visible = !!s;
    if (s) { ghost.position.fromArray(s.pos); ghost.quaternion.fromArray(s.quat); }
  });
  dom.addEventListener('pointerdown', (e) => { if (ui.tool === 'mount' && e.button === 0) downAt = [e.clientX, e.clientY]; });
  dom.addEventListener('pointerup', (e) => {
    if (ui.tool !== 'mount' || !pending || e.button !== 0 || !downAt) return;
    const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]); downAt = null; if (moved > 5) return;
    const s = hitSurface(e);
    if (!s) { ui.toast('몸체 위를 눌러야 붙일 수 있어요.', 'info'); return; }
    const { type } = pending; let id = pending.compId;
    const mount = { bodyId: s.bodyId, partId: s.partId, pos: s.pos, quat: s.quat };
    if (id) mountAt(id, mount); else id = ops.addComponent(type, { mount });
    ui.setTool('select');
    if (!id) return;
    store.select('component', [id]);
    if (CATALOG[type].faces === 'down' && new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion().fromArray(s.quat)).y > -0.7) ui.toast('이 센서는 바닥을 봐야 해요. 로봇 아랫면에 붙여 주세요.', 'warn', 4200);
  });

  // 손잡이로 옮기기·돌리기 (workspace 가 있을 때)
  const transformable = {
    modes: ['translate', 'rotate'],
    read(id) { const m = store.project.components[id]?.mount; return m ? { pos: [...m.pos], quat: [...m.quat], scale: null } : null; },
    write(id, t, o = {}) {
      store.update('부품 옮기기', ['components'], (p) => { const m = p.components[id]?.mount; if (!m) return; if (t.pos) m.pos = [...t.pos]; if (t.quat) m.quat = [...t.quat]; }, { coalesce: `devices-move-${id}` });
      if (o.final) store.endCoalesce();
    },
  };
  try { app.modules.workspace?.registerTransformable?.('component', transformable); } catch (e) { console.error('[devices] 손잡이 등록 실패', e); }

  // ================= 왼쪽 목록 =================
  const listEl = ui.left('parts');
  function row(type, title, desc, onClick, on) {
    return h('button', { class: `devices-row${on ? ' on' : ''}`, onClick }, h('span', { class: 'devices-ico', html: icon(type) }), h('span', null, h('b', null, title), desc ? h('span', { class: 'devices-desc' }, desc) : null));
  }
  function renderList() {
    const p = store.project; const comps = Object.values(p.components).filter((c) => CATALOG[c.type]);
    const out = [h('div', { class: 'devices-note' }, '부품을 고른 다음, 몸체에서 붙일 곳을 눌러요.')];
    const loose = comps.filter((c) => !c.mount);
    if (loose.length) {
      out.push(h('div', { class: 'devices-cat' }, '아직 안 붙인 부품'));
      for (const c of loose) out.push(row(c.type, c.name, '눌러서 몸체에 붙여요', () => startMount(c.type, c.id), pending?.compId === c.id));
    }
    for (const cat of CATEGORIES) {
      const defs = Object.values(CATALOG).filter((d) => d.category === cat && !d.viaJoint && !d.single);
      const via = Object.values(CATALOG).some((d) => d.category === cat && d.viaJoint);
      if (!defs.length && !via) continue;
      out.push(h('div', { class: 'devices-cat' }, cat));
      for (const d of defs) out.push(row(d.type, d.label, d.desc, () => startMount(d.type, null), pending && !pending.compId && pending.type === d.type));
      if (via) out.push(h('div', { class: 'devices-note' }, '모터는 관절 모드에서 달아요. ', ui.button('관절 모드로', () => ui.setMode('rig'), { small: true })));
    }
    const done = comps.filter((c) => c.mount);
    if (done.length) {
      out.push(h('div', { class: 'devices-cat' }, '몸체에 붙인 부품'));
      for (const c of done) out.push(row(c.type, c.name, '', () => { if (!store.locked) store.select('component', [c.id]); }, store.selection.kind === 'component' && store.selection.ids.includes(c.id)));
    }
    listEl.replaceChildren(...out);
  }
  bus.on('selection:changed', renderList);

  // ================= 설정(인스펙터) =================
  const PROPS = {
    led: (c, set) => [ui.colorField({ label: '불빛 색', value: c.props.color, onChange: (v) => set('color', v) })],
    hcsr04: (c, set) => [ui.numberField({ label: '재는 거리', value: c.props.range ?? 400, min: 2, max: 400, unit: 'cm', onChange: (v) => set('range', v) })],
    ir: (c, set) => [ui.numberField({ label: '감지 거리', value: c.props.range ?? 15, min: 1, max: 100, unit: 'cm', onChange: (v) => set('range', v) })],
    resistor: (c, set) => [ui.numberField({ label: '저항 값', value: c.props.ohm ?? 220, min: 1, max: 1000000, unit: 'Ω', onChange: (v) => set('ohm', v) })],
    battery: (c, set) => [ui.numberField({ label: '전압', value: c.props.volts ?? 7.4, min: 1, max: 12, step: 0.1, unit: 'V', onChange: (v) => set('volts', v) })],
    dcmotor: (c, set) => [ui.numberField({ label: '최고 빠르기', value: c.props.maxRpm ?? 150, min: 10, max: 600, step: 10, unit: '바퀴/분', onChange: (v) => set('maxRpm', v) })],
  };
  function whereTo(id, pin) {
    const p = store.project; const peers = app.netlist().peers(id, pin, 'raw');
    if (!peers.length) return '—';
    return peers.slice(0, 3).map((m) => (m.comp === 'uno' ? `아두이노 ${m.pin.replace(/^D/, '')}` : `${p.components[m.comp]?.name || '?'} ${m.pin}`)).join(', ') + (peers.length > 3 ? ' …' : '');
  }
  const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  /** 상자(크기 d, 자세 q)가 방향 n 으로 차지하는 절반 길이 */
  const halfAlong = (d, q, n) => AXES.reduce((sum, a, i) => sum + Math.abs(new THREE.Vector3(...a).applyQuaternion(q).dot(n)) * d[i] / 2, 0);
  const seatRay = new THREE.Raycaster();
  /** 부품이 지금 기대고 있는 표면을 찾는다 → {n(바깥 방향), gap(가운데에서 표면까지)} | null */
  function seatOf(comp) {
    const m = comp.mount; const mesh = m?.partId ? viewport.partMesh(m.partId) : null; if (!mesh) return null;
    mesh.updateWorldMatrix(true, false);
    const c = new THREE.Vector3().fromArray(m.pos), q = new THREE.Quaternion().fromArray(m.quat), d = dimsOf(comp.type); const R = 40;
    const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld); let best = null;
    for (let i = 0; i < 3; i++) for (const sg of [1, -1]) {
      const dir = new THREE.Vector3(...AXES[i]).applyQuaternion(q).multiplyScalar(sg);
      seatRay.set(c.clone().addScaledVector(dir, R), dir.clone().negate()); seatRay.near = 0; seatRay.far = R * 2;
      const hit = seatRay.intersectObject(mesh, false)[0]; if (!hit?.face) continue;
      const fn = hit.face.normal.clone().applyMatrix3(nm).normalize(); if (fn.dot(dir) < 0.7) continue;
      const gap = hit.distance - R; const off = Math.abs(gap - d[i] / 2);   // 잘 붙어 있으면 gap = 그 방향 절반 길이
      if (off < 1.6 && (!best || off < best.off)) best = { n: fn, gap, off };
    }
    return best;
  }
  function spin(id, axis, deg) {
    const c0 = store.project.components[id]; if (!c0?.mount) return;
    const seat = seatOf(c0);
    store.update('부품 돌리기', ['components'], (p) => {
      const c = p.components[id]; const m = c?.mount; if (!m) return;
      const q = new THREE.Quaternion().fromArray(m.quat).multiply(new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg))).normalize();
      m.quat = q.toArray();
      // 돌린 뒤에도 밑면이 표면에 딱 닿도록 표면 바깥 방향으로 밀거나 당긴다(파묻힘·뜸 방지)
      if (seat) m.pos = new THREE.Vector3().fromArray(m.pos).addScaledVector(seat.n, halfAlong(dimsOf(c.type), q, seat.n) - seat.gap).toArray().map((v) => Math.round(v * 1000) / 1000);
    });
  }
  ui.registerInspector('component', (el, ids) => {
    const c = store.project.components[ids[0]]; const def = c && CATALOG[c.type];
    if (!def) { el.append(h('div', { class: 'empty' }, '부품을 찾지 못했어요.')); return; }
    if (ids.length > 1) { el.append(h('div', { class: 'section' }, h('h3', null, `부품 ${ids.length}개를 골랐어요`), ui.button('모두 지우기', () => { ops.removeComponents(ids); store.clearSelection(); }, { kind: 'danger' }))); return; }
    const set = (k, v) => store.update('부품 설정', ['components'], (p) => { p.components[c.id].props[k] = v; });
    const s1 = h('div', { class: 'section' }, h('h3', null, def.label),
      ui.textField({ label: '이름', value: c.name, onChange: (v) => store.update('이름 바꾸기', ['components'], (p) => { p.components[c.id].name = v.trim() || def.label; }) }),
      ...(PROPS[c.type] ? PROPS[c.type](c, set) : []));
    const pins = c.type === 'uno' ? def.pins.filter((pin) => app.netlist().peers(c.id, pin.name, 'raw').length) : def.pins;
    const s2 = h('div', { class: 'section' }, h('h3', null, '설명'), h('div', { class: 'card' }, h('div', { style: { display: 'flex', gap: '8px' } }, h('span', { class: 'devices-ico', html: icon(c.type), style: { flex: '0 0 24px' } }), h('span', null, def.desc)),
      pins.length ? h('table', { class: 'devices-pins' }, h('tr', null, h('td', null, '핀'), h('td', null, '쓰임'), h('td', null, '연결된 곳')), pins.map((pin) => h('tr', null, h('td', null, pin.name), h('td', null, pin.label), h('td', null, whereTo(c.id, pin.name)))))
        : h('div', { class: 'muted', style: { marginTop: '6px', fontSize: '12px' } }, '아직 연결한 전선이 없어요.')));
    const s3 = h('div', { class: 'section' }, h('h3', null, c.mount ? '방향과 자리' : '아직 몸체에 안 붙였어요'));
    const btns = h('div', { class: 'devices-btns' });
    if (c.mount) {
      const flat = isFlat(c.type);
      btns.append(ui.button('빙글 돌리기', () => spin(c.id, flat ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1), 90), { small: true, title: '제자리에서 90도 돌려요' }),
        ui.button('앞뒤로 눕히기', () => spin(c.id, new THREE.Vector3(1, 0, 0), -90), { small: true, title: '앞뒤로 90도 기울여요' }),
        ui.button('옆으로 눕히기', () => spin(c.id, flat ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), 90), { small: true, title: '옆으로 90도 기울여요' }));
      btns.append(ui.button('다시 붙이기', () => startMount(c.type, c.id), { small: true }));
      if (!def.viaJoint) btns.append(ui.button('떼어 내기', () => unmount(c.id), { small: true }));
    } else btns.append(ui.button('몸체에 붙이기', () => { ui.setMode('parts'); startMount(c.type, c.id); }, { small: true, kind: 'primary' }));
    s3.append(btns);
    const s4 = h('div', { class: 'section' }, h('div', { class: 'devices-btns' },
      ui.button('회로에서 보기', () => { ui.setMode('circuit'); app.modules.circuit?.focus?.(c.id); }, { small: true }),
      c.type !== 'uno' ? ui.button('지우기', () => { ops.removeComponents([c.id]); store.clearSelection(); }, { small: true, kind: 'danger' }) : null));
    el.append(s1, s2, s3, s4);
  });

  // ================= 실행 중 =================
  registerBehaviors(app);
  let tickN = 0;
  bus.on('run:tick', () => { if (++tickN % 3) return; for (const [id, m] of models) { const f = m.obj.userData.applyView; if (f) { try { f(runtime.behavior(id)?.view?.() || null); } catch (e) { console.error('[devices] 모델 표시 오류', e); } } } });
  bus.on('run:stop', () => { held = null; for (const m of models.values()) { m.obj.userData.applyView?.(null); m.obj.userData.setPressed?.(false); } });
  bus.on('run:input', ({ compId, value }) => models.get(compId)?.obj.userData.setPressed?.(value));
  // 실행 중 버튼·터치를 3D 에서 누르기
  let held = null;
  dom.addEventListener('pointerdown', (e) => {
    if (runtime.state === 'stopped' || runtime.direct || e.button !== 0) return;
    const hit = viewport.pick(e.clientX, e.clientY); if (!hit || hit.kind !== 'component') return;
    const t = store.project.components[hit.id]?.type; if (t !== 'button' && t !== 'touch') return;
    e.stopImmediatePropagation(); e.preventDefault();
    held = hit.id; runtime.setInput(held, true);
  }, true);
  window.addEventListener('pointerup', () => { if (held) { const id = held; held = null; if (runtime.state !== 'stopped') runtime.setInput(id, false); } }, true);

  const guides = createGuides(app, { mounted: () => models.keys() });
  syncModels(); renderList();
  bus.on('app:ready', () => { syncModels(); syncOutline(); guides.syncGuide(); });
  return { mountAt, unmount, model, icon, dimsOf, surfacePose, spin, showRays: guides.setShow, rays: guides.rays, guide: guides.guide };
}
