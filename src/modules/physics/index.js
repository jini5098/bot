// physics 조각: Rapier 로 로봇을 굴리고, 작업장(장애물·맵)을 꾸민다.
import * as THREE from 'three';
import { createEngine } from './engine.js';
import { createQuery } from './query.js';
import { createScene } from './scene.js';
import { driveWheels } from './model.js';
import { createFloorTools } from './tools.js';

const WALL = '#b9a58c';
const OB_DEFAULTS = {
  box: { label: '상자', size: [10, 10, 10], color: '#e0a528' },
  wall: { label: '벽', size: [40, 12, 3], color: WALL },
  ramp: { label: '경사로', size: [20, 6, 30], color: '#8fb7a0' },
  cylinder: { label: '기둥', size: [8, 14, 8], color: '#d9583f' },
};

export async function init(app) {
  const { store, ui, bus, runtime, viewport, ops, keys } = app;
  const h = ui.h;

  // ---- 엔진과 세계에 묻기 ----
  let scene = null;
  const engine = createEngine(app, {
    onObstaclePose: (id, pos, quat) => scene?.setObstaclePose(id, pos, quat),
    onStop: () => scene?.resetPoses(),
    onFallen: () => ui.toast('로봇이 넘어졌어요. 정지를 누르면 처음 자리로 돌아가요.', 'warn', 4000),
    onBroken: () => ui.toast('물리 계산이 잘못됐어요. 정지하고 로봇 모양을 확인해 주세요.', 'error', 5000),
  });
  const query = createQuery(app, () => Object.values(store.project.world.obstacles || {}).map((ob) => { const p = engine.obstaclePose(ob.id); return p ? { ...ob, pos: p.pos, quat: p.quat } : { ...ob, quat: ob.quat || [0, 0, 0, 1] }; }));
  scene = createScene(app);
  const tools = createFloorTools(app, { query });

  const ready = import('@dimforge/rapier3d-compat').then(async (m) => { const R = m.default || m; await R.init(); engine.setRapier(R); return R; })
    .catch((e) => { console.warn('[physics] Rapier 를 불러오지 못해서 간단한 방식으로만 움직여요', e); return null; });

  runtime.registerPhysics({
    start(opts) {
      const r = engine.start(opts);
      if (r.waiting) ui.toast('물리 준비가 덜 돼서 이번에는 간단한 방식으로 움직여요.', 'info', 3500);
    },
    step: (hh) => engine.step(hh),
    stop: () => engine.stop(),
  });
  Object.assign(app.sim, { raycast: query.raycast, floorAt: query.floorAt, lightAt: query.lightAt, setMotor: engine.setMotor, bodyTilt: engine.bodyTilt });

  // ---- 장애물 ----
  function robotFrontZ() { let z = 0; for (const part of Object.values(store.project.parts)) z = Math.max(z, part.pos[2] + 6); return z; }
  function addObstacle(type, opts = {}) {
    const def = OB_DEFAULTS[type]; if (!def) return null;
    const size = opts.size ? [...opts.size] : [...def.size];
    let pos = opts.pos ? [...opts.pos] : null;
    if (!pos) {
      pos = [0, size[1] / 2, robotFrontZ() + 20 + size[2] / 2];
      // 이미 놓인 것과 겹치면 옆으로 비켜 놓는다 (왼쪽, 오른쪽 번갈아)
      const taken = () => Object.values(store.project.world.obstacles).some((o) => Math.abs(o.pos[0] - pos[0]) < (o.size[0] + size[0]) / 2 + 1 && Math.abs(o.pos[2] - pos[2]) < (o.size[2] + size[2]) / 2 + 1);
      for (let i = 1; i < 60 && taken(); i++) pos[0] = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 6;
    }
    const id = app.uid('o');
    const ok = store.update(`${def.label} 놓기`, ['world'], (p) => {
      p.world.obstacles[id] = { id, type, pos, quat: opts.quat ? [...opts.quat] : type === 'ramp' ? [0, 1, 0, 0] : [0, 0, 0, 1], size, color: opts.color || def.color, movable: !!opts.movable };
      p.world.map = 'custom';
    });
    if (!ok) return null;
    if (opts.select !== false) store.select('obstacle', [id]);
    return id;
  }
  function editObstacle(id, fn, coalesce) {
    return store.update('장애물 바꾸기', ['world'], (p) => { const o = p.world.obstacles[id]; if (o) { fn(o); p.world.map = 'custom'; } }, coalesce ? { coalesce } : {});
  }
  // 손잡이를 끄는 동안: 끌기 시작했을 때의 크기와 밑바닥 높이를 기억한다
  const scaleBase = new Map();
  bus.on('selection:changed', () => scaleBase.clear());
  app.modules.workspace?.registerTransformable?.('obstacle', {
    modes: ['translate', 'rotate', 'scale'],
    read(id) { const o = store.project.world.obstacles[id]; return o ? { pos: [...o.pos], quat: [...(o.quat || [0, 0, 0, 1])], scale: [...o.size] } : null; },
    write(id, t, { final } = {}) {
      editObstacle(id, (o) => {
        let b = scaleBase.get(id);
        if (!b) { b = { size: [...o.size], bottom: o.pos[1] - o.size[1] / 2 }; scaleBase.set(id, b); }
        if (t.pos) o.pos = [...t.pos]; if (t.quat) o.quat = [...t.quat];
        if (t.scale) {
          o.size = t.scale.map((x) => Math.max(0.5, Math.abs(x)));
          if (o.type === 'cylinder') { const d = Math.abs(o.size[0] - b.size[0]) >= Math.abs(o.size[2] - b.size[2]) ? o.size[0] : o.size[2]; o.size[0] = d; o.size[2] = d; }
          // 높이를 바꿔도 밑바닥은 제자리에 (똑바로 서 있는 장애물만)
          const q = o.quat || [0, 0, 0, 1];
          if (Math.abs(o.size[1] - b.size[1]) > 1e-6 && Math.abs(q[0]) < 1e-3 && Math.abs(q[2]) < 1e-3) o.pos[1] = b.bottom + o.size[1] / 2;
        }
      }, 'physics-obstacle-move');
      if (final) { store.endCoalesce(); scaleBase.clear(); }
    },
  });

  // ---- 준비된 맵 ----
  const wallOb = (x, z, w, d) => { const id = app.uid('o'); return { id, type: 'wall', pos: [x, 7.5, z], quat: [0, 0, 0, 1], size: [w, 15, d], color: WALL, movable: false }; };
  const MAPS = [
    { id: 'empty', name: '빈 방', desc: '벽 네 개로 둘러싸인 넓은 방 (200×200cm)',
      build() { const obs = {}; for (const o of [wallOb(0, 100, 204, 4), wallOb(0, -100, 204, 4), wallOb(100, 0, 4, 196), wallOb(-100, 0, 4, 196)]) obs[o.id] = o; return { obstacles: obs, floor: { lines: [], patches: [] }, lights: [] }; } },
    { id: 'track', name: '라인 트랙', desc: '검은 선을 따라가는 길',
      build() { const pts = []; const a = 60, b = 90; for (let i = 0; i <= 72; i++) { const t = (i / 72) * Math.PI * 2; pts.push([Math.round((-a + a * Math.cos(t)) * 100) / 100, Math.round(b * Math.sin(t) * 100) / 100]); } return { obstacles: {}, floor: { lines: [{ id: app.uid('l'), points: pts, width: 2.5, color: '#222222' }], patches: [] }, lights: [] }; } },
    { id: 'maze', name: '미로', desc: '가운데에서 출발해 초록 칸까지 길을 찾아요', build: buildMaze },
  ];
  /** 미로: 40cm 칸 5×5, 가운데 칸에서 출발(앞쪽이 뚫려 있음), 가장 먼 칸에 초록 칸. 늘 같은 모양이 나온다. */
  function buildMaze() {
    const N = 5, C = 40, H = N * C / 2, T = 3;
    let seed = 20261; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const key = (i, j) => i + j * N; const open = new Set(); const seen = new Set([key(2, 2)]);
    const link = (a, b) => open.add(a < b ? `${a}-${b}` : `${b}-${a}`); const linked = (a, b) => open.has(a < b ? `${a}-${b}` : `${b}-${a}`);
    const stack = [[2, 2]]; let first = true;
    while (stack.length) {
      const [i, j] = stack[stack.length - 1];
      let nb = [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !seen.has(key(a, b)));
      if (!nb.length) { stack.pop(); continue; }
      const n = first ? [2, 3] : nb[Math.floor(rnd() * nb.length)]; first = false;
      link(key(i, j), key(n[0], n[1])); seen.add(key(n[0], n[1])); stack.push(n);
    }
    // 출발 칸에서 가장 먼 칸
    const dist = new Map([[key(2, 2), 0]]); const queue = [[2, 2]]; let far = [2, 2];
    while (queue.length) {
      const [i, j] = queue.shift(); const d = dist.get(key(i, j));
      if (d > dist.get(key(far[0], far[1]))) far = [i, j];
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a >= 0 && b >= 0 && a < N && b < N && !dist.has(key(a, b)) && linked(key(i, j), key(a, b))) { dist.set(key(a, b), d + 1); queue.push([a, b]); }
    }
    const obs = {}; const put = (o) => { obs[o.id] = o; };
    for (const o of [wallOb(0, H, 2 * H + 4, 4), wallOb(0, -H, 2 * H + 4, 4), wallOb(H, 0, 4, 2 * H - 4), wallOb(-H, 0, 4, 2 * H - 4)]) put(o);
    const cx = (i) => -H + C / 2 + i * C;
    // 칸 사이 벽: 이어진 것끼리 한 장으로 합친다
    for (let k = 1; k < N; k++) {
      for (const vertical of [true, false]) {   // vertical: x = 일정한 벽(칸 (k-1,m) 과 (k,m) 사이)
        let run = null;
        for (let m = 0; m <= N; m++) {
          const wall = m < N && !(vertical ? linked(key(k - 1, m), key(k, m)) : linked(key(m, k - 1), key(m, k)));
          if (wall) { if (run == null) run = m; continue; }
          if (run != null) {
            const len = (m - run) * C + T, mid = -H + (run + m) / 2 * C, at = -H + k * C;
            put(vertical ? wallOb(at, mid, T, len) : wallOb(mid, at, len, T)); run = null;
          }
        }
      }
    }
    for (const o of Object.values(obs)) { o.size[1] = 12; o.pos[1] = 6; }
    return { obstacles: obs, floor: { lines: [], patches: [{ id: app.uid('f'), x: cx(far[0]), z: cx(far[1]), w: C - 8, d: C - 8, color: '#3f9a5b' }] }, lights: [] };
  }
  /** 맵 내용만 만들어 돌려준다 → {obstacles, floor, lights} */
  function mapData(id) { return MAPS.find((m) => m.id === id)?.build() || null; }
  /** 작업장을 준비된 맵으로 바꾼다. 지금 놓인 것이 있으면 먼저 물어본다(opts.ask:false 면 안 물음). → Promise<boolean> */
  async function applyMap(id, opts = {}) {
    const map = MAPS.find((m) => m.id === id); if (!map || store.locked) return false;
    const w = store.project.world;
    const hasStuff = Object.keys(w.obstacles).length || w.floor.lines.length || w.floor.patches.length || w.lights.length;
    if (hasStuff && opts.ask !== false) {
      const ok = await ui.confirm({ title: '맵 바꾸기', message: `지금 작업장에 놓은 장애물과 바닥 그림이 "${map.name}" 맵으로 바뀌어요. (되돌리기로 돌아올 수 있어요)`, ok: '바꾸기' });
      if (!ok) return false;
    }
    const data = map.build();
    store.clearSelection();
    return store.update(`${map.name} 맵`, ['world'], (p) => { p.world.obstacles = data.obstacles; p.world.floor = data.floor; p.world.lights = data.lights; p.world.map = id; });
  }

  // ---- 위쪽 버튼: 직접 운전, 물리 ----
  function startDirect() {
    if (runtime.state !== 'stopped') { if (runtime.direct) runtime.stop(); return; }
    const d = driveWheels(store.project);
    if (!d.count) { ui.toast('바퀴 관절이 없어요. 관절 모드에서 바퀴를 달아 주세요.', 'warn', 3500); return; }
    if (!d.left.length && !d.right.length) { ui.toast('왼쪽·오른쪽 바퀴를 알 수 없어요. 관절 설정에서 바퀴 쪽을 골라 주세요.', 'warn', 3500); return; }
    if (runtime.start({ direct: true })) ui.setHint('방향키로 운전해요. ↑ 앞으로, ↓ 뒤로, ← → 제자리 돌기');
  }
  const directBtn = ui.addTopButton({ label: '직접 운전', title: '코드 없이 방향키로 로봇을 움직여요', group: 'run', more: 3, onClick: startDirect });
  const physBtn = ui.addTopButton({ label: '물리 켜짐', title: '켜면 무게·부딪힘을 계산하고, 끄면 간단하게 움직여요', group: 'run', more: 1, onClick: togglePhysics });
  function togglePhysics() {
    if (store.locked) { ui.toast('실행을 멈춘 뒤에 바꿀 수 있어요.', 'info'); return; }
    store.update('물리 켜기/끄기', ['world'], (p) => { p.world.physics = p.world.physics === false; });
  }

  // ---- 작업장 왼쪽 패널 ----
  const left = ui.left('world');
  const physSwitch = ui.button('', togglePhysics);
  const obList = h('div', { class: 'physics-list' });
  left.append(
    h('div', { class: 'section' }, h('h3', null, '물리'), physSwitch, h('p', { class: 'muted physics-note' }, '켜면 로봇이 무게와 부딪힘대로 움직여요. 끄면 넘어지지 않고 간단하게 움직여요.')),
    h('div', { class: 'section' }, h('h3', null, '준비된 맵'), h('div', { class: 'grid-2' }, MAPS.map((m) => h('button', { class: 'card pick', title: m.desc, onClick: () => applyMap(m.id) }, m.name)))),
    h('div', { class: 'section' }, h('h3', null, '장애물 놓기'), h('div', { class: 'grid-2' }, ['box', 'wall', 'ramp', 'cylinder'].map((t) => h('button', { class: 'card pick', title: '로봇 앞쪽 바닥에 놓아요', onClick: () => addObstacle(t) }, OB_DEFAULTS[t].label))),
      h('p', { class: 'muted physics-note' }, '놓은 장애물을 누르면 오른쪽에서 위치와 크기를 바꿀 수 있어요.')),
    h('div', { class: 'section' }, h('h3', null, '놓은 장애물'), obList),
    tools.floorSection, tools.lightSection,
  );
  // 따라가는 카메라 (workspace 가 있을 때만)
  const ws = app.modules.workspace;
  let followBtn = null;
  function followPoint() {
    const box = new THREE.Box3(); const v = new THREE.Vector3();
    for (const part of Object.values(store.project.parts)) if (!part.hole && (part.bodyId === 'base' || !store.project.bodies[part.bodyId])) box.expandByPoint(v.fromArray(part.pos));
    const c = box.isEmpty() ? [0, 0, 0] : box.getCenter(v).toArray();
    return () => viewport.bodyToWorld('base', c).pos;
  }
  function setFollow(on) { if (!ws?.follow) return false; ws.follow(on ? followPoint() : null); return true; }
  if (ws?.follow) {
    followBtn = ui.button('', () => setFollow(!ws.following));
    const paint = () => { const on = !!ws.following; followBtn.textContent = on ? '카메라가 따라가는 중 (누르면 꺼요)' : '카메라가 로봇 따라가기'; followBtn.classList.toggle('on', on); };
    bus.on('workspace:follow', paint); paint();
    left.insertBefore(h('div', { class: 'section' }, h('h3', null, '카메라'), followBtn, h('p', { class: 'muted physics-note' }, '켜 두면 로봇이 멀리 가도 화면이 따라가요.')), left.children[1]);
  }
  document.head.append(h('style', null, `.physics-note{font-size:12.5px;margin:8px 0 0}.physics-list{display:flex;flex-direction:column;gap:4px}.physics-item{display:flex;align-items:center;gap:8px;padding:5px 8px;border:2px solid var(--line);border-radius:9px 11px 8px 12px;background:var(--paper);cursor:pointer;font-weight:600;font-size:13px;text-align:left}.physics-item:hover{background:var(--paper-2)}.physics-item.on{border-color:var(--accent);background:var(--accent-soft)}.physics-tool.on{border-color:var(--accent);background:var(--accent-soft);color:var(--accent)}.physics-swatches{display:flex;gap:5px;flex-wrap:wrap}.physics-swatch{appearance:none;width:24px;height:24px;padding:0;border:2px solid rgba(43,42,40,.2);border-radius:7px 9px 6px 8px;cursor:pointer;box-shadow:var(--shadow-s)}.physics-swatch.on{border-color:var(--accent);outline:2px solid var(--accent);outline-offset:1px}.physics-lamp{border:2px solid var(--line);border-radius:9px 11px 8px 12px;background:var(--paper);padding:6px 8px;margin-top:6px}.physics-lamp-head{display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:4px}.physics-lamp-head b{flex:1}.physics-dot{width:12px;height:12px;border-radius:4px;border:1px solid rgba(0,0,0,.15);flex:none}`));

  function refresh() {
    const on = store.project.world.physics !== false;
    physBtn.textContent = on ? '물리 켜짐' : '물리 꺼짐'; physBtn.classList.toggle('on', on);
    physSwitch.textContent = on ? '물리 켜짐 (누르면 꺼요)' : '물리 꺼짐 (누르면 켜요)'; physSwitch.classList.toggle('on', on);
    directBtn.classList.toggle('on', runtime.state !== 'stopped' && runtime.direct);
    directBtn.disabled = runtime.state !== 'stopped' && !runtime.direct;
    const obs = Object.values(store.project.world.obstacles || {}); const sel = store.selection.kind === 'obstacle' ? store.selection.ids : [];
    obList.replaceChildren(...(obs.length ? obs.map((o, i) => h('button', { class: `physics-item${sel.includes(o.id) ? ' on' : ''}`, onClick: () => store.select('obstacle', [o.id]) }, h('span', { class: 'physics-dot', style: { background: o.color } }), `${OB_DEFAULTS[o.type]?.label || '장애물'} ${i + 1}`)) : [h('div', { class: 'muted', style: { fontSize: '13px' } }, '아직 놓은 장애물이 없어요.')]));
  }
  bus.on('project:changed', (e) => { if (e.kinds.includes('world')) refresh(); });
  for (const e of ['selection:changed', 'run:start', 'run:stop']) bus.on(e, refresh);
  bus.on('run:stop', () => {
    keys?.clearVirtual?.();
    ui.setHint(app.MODES.find((m) => m.id === ui.mode)?.hint || '');
  });
  refresh();

  // ---- 모바일/터치 조종 패드 (직접 운전 · keyPressed 블록/코드 실행 시) ----
  const padToggle = h('button', { class: 'btn small touch-pad-toggle', type: 'button', hidden: true, title: '화면 방향키 패드 열기/닫기' }, '🎮 조종');
  const padWrap = h('div', { class: 'touch-pad', hidden: true, role: 'group', 'aria-label': '로봇 조종 패드' });
  const makePadBtn = (label, code, cls = '') => {
    const b = h('button', { type: 'button', class: `touch-pad-btn ${cls}`.trim(), 'data-code': code }, label);
    const down = (e) => { e.preventDefault(); b.classList.add('on'); keys?.setVirtual?.(code, true); };
    const up = (e) => { e.preventDefault(); b.classList.remove('on'); keys?.setVirtual?.(code, false); };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    return b;
  };
  const dpad = h('div', { class: 'touch-dpad' },
    h('span', { class: 'touch-pad-sp' }),
    makePadBtn('▲', 'ArrowUp', 'up'),
    h('span', { class: 'touch-pad-sp' }),
    makePadBtn('◀', 'ArrowLeft', 'left'),
    makePadBtn('▼', 'ArrowDown', 'down'),
    makePadBtn('▶', 'ArrowRight', 'right'),
  );
  const spaceBtn = makePadBtn('SPACE', 'Space', 'space');
  padWrap.append(dpad, spaceBtn);
  ui.viewportLayer().append(padToggle, padWrap);

  let padOpen = false;
  function syncPad(autoOpen = false) {
    const running = runtime.state !== 'stopped';
    padToggle.hidden = !running;
    if (!running) {
      padOpen = false;
      padWrap.hidden = true;
      padToggle.classList.remove('on');
      return;
    }
    if (autoOpen) padOpen = true;
    padWrap.hidden = !padOpen;
    padToggle.classList.toggle('on', padOpen);
    padToggle.textContent = padOpen ? '✕ 패드' : '🎮 조종';
  }
  padToggle.addEventListener('click', () => {
    padOpen = !padOpen;
    syncPad(false);
  });
  bus.on('run:start', (e) => {
    const codeText = store.project.code?.text || '';
    const usesKeys = /keyPressed\s*\(/i.test(codeText);
    const isNarrowOrTouch = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 860;
    syncPad(!!(e?.direct || (usesKeys && isNarrowOrTouch)));
  });
  bus.on('run:stop', () => syncPad(false));

  // ---- 장애물 설정(인스펙터) ----
  ui.registerInspector('obstacle', (el, ids) => {
    const obs = ids.map((id) => store.project.world.obstacles[id]).filter(Boolean);
    if (!obs.length) { el.append(h('div', { class: 'empty' }, '장애물을 누르면 여기에 설정이 나와요.')); return; }
    const del = ui.button('지우기', () => { ops.removeObstacles(ids); store.clearSelection(); }, { kind: 'danger' });
    if (obs.length > 1) { el.append(h('div', { class: 'section' }, h('h3', null, `장애물 ${obs.length}개`), del)); return; }
    const o = obs[0]; const id = o.id;
    const yaw = THREE.MathUtils.radToDeg(new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(o.quat || [0, 0, 0, 1]), 'YXZ').y);
    const posF = (label, k) => ui.numberField({ label, value: o.pos[k], step: 1, unit: 'cm', onChange: (v) => editObstacle(id, (x) => { x.pos[k] = v; }) });
    const sizeF = (label, k) => ui.numberField({ label, value: o.size[k], step: 1, min: 0.5, unit: 'cm', onChange: (v) => editObstacle(id, (x) => { const bottom = x.pos[1] - x.size[1] / 2; x.size[k] = v; if (x.type === 'cylinder' && k !== 1) { x.size[0] = v; x.size[2] = v; } if (k === 1) x.pos[1] = bottom + v / 2; }) });
    el.append(
      h('div', { class: 'section' }, h('h3', null, OB_DEFAULTS[o.type]?.label || '장애물'),
        ui.colorField({ label: '색', value: o.color, onChange: (v) => editObstacle(id, (x) => { x.color = v; }) }),
        ui.checkField({ label: '밀면 움직임', value: o.movable, onChange: (v) => editObstacle(id, (x) => { x.movable = v; }) })),
      h('div', { class: 'section' }, h('h3', null, '위치'), posF('왼쪽·오른쪽', 0), posF('높이', 1), posF('앞·뒤', 2),
        ui.numberField({ label: '돌리기', value: Math.round(yaw * 10) / 10, step: 15, unit: '도', onChange: (v) => editObstacle(id, (x) => { x.quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(v)).toArray(); }) })),
      h('div', { class: 'section' }, h('h3', null, '크기'), sizeF('가로', 0), sizeF('높이', 1), sizeF('세로', 2)),
      h('div', { class: 'section' }, del),
    );
  });

  return { ready, MAPS, mapData, applyMap, addObstacle, setFollow, setFloorTool: tools.setTool, addLine: tools.addLine, addPatch: tools.addPatch, addLight: tools.addLight, removeLight: tools.removeLight, eraseAt: tools.eraseAt, clearFloor: tools.clearFloor, isKinematic: () => engine.isKinematic(), basePose: () => engine.basePose(), debug: () => engine.debug() };
}
