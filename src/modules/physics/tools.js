// 바닥 그리기 도구: 검은 선(world-line), 색 칸(world-patch), 전등 놓기(world-light), 지우개(world-erase).
// 자기 도구가 켜졌을 때만 작업장 마우스에 반응한다.
import * as THREE from 'three';
import { ribbonGeometry, flatMaterial } from './scene.js';

export const LINE_WIDTHS = [{ value: '1.5', label: '가늘게' }, { value: '2.5', label: '보통' }, { value: '4', label: '굵게' }];
export const PATCH_COLORS = [['#d9583f', '빨강'], ['#3f9a5b', '초록'], ['#3f7fd1', '파랑'], ['#e7b93c', '노랑'], ['#222222', '검정'], ['#ffffff', '하양']];
const TOOLS = {
  'world-line': { label: '검은 선 그리기', hint: '바닥을 눌러 점을 이어 가요. 끝내려면 Enter 를 누르거나 두 번 눌러요. Shift 를 누르면 반듯하게 그려요.' },
  'world-patch': { label: '색 칸 놓기', hint: '바닥에서 마우스를 누른 채 끌면 네모난 색 칸이 생겨요.' },
  'world-light': { label: '전등 놓기', hint: '전등을 세울 바닥을 눌러요. 빛 센서가 전등 가까이에서 밝게 느껴요.' },
  'world-erase': { label: '지우개', hint: '지우고 싶은 선·색 칸·전등을 눌러요.' },
};
const r1 = (v) => Math.round(v * 2) / 2;   // 0.5cm 칸에 맞춤
const LIMIT = 2000;

export function createFloorTools(app, { query }) {
  const { store, ui, bus, viewport, keys } = app;
  const h = ui.h;
  const state = { width: 2.5, color: PATCH_COLORS[0][0] };
  let pts = [];            // 그리는 중인 선의 점들
  let cursor = null;       // 마우스가 가리키는 바닥 [x,z]
  let rect = null;         // 끄는 중인 색 칸 {pid, a:[x,z], b:[x,z]}
  let lastDown = null;     // 두 번 누르기 확인용
  const preview = new THREE.Group(); preview.name = 'physics-preview'; viewport.helpers.add(preview);

  const mine = () => !!TOOLS[ui.tool] && !store.locked && ui.mode === 'world';
  function clearPreview() { for (const c of [...preview.children]) { preview.remove(c); c.geometry.dispose(); c.material.dispose(); } }
  function ghost(geom, color) { const m = flatMaterial(color, 3); m.transparent = true; m.opacity = 0.6; m.depthWrite = false; const mesh = new THREE.Mesh(geom, m); mesh.raycast = () => {}; mesh.renderOrder = 5; preview.add(mesh); }
  function drawPreview() {
    clearPreview();
    if (ui.tool === 'world-line') {
      const list = cursor ? [...pts, cursor] : pts;
      if (list.length) ghost(ribbonGeometry(list, state.width, 0.06), '#222222');
    } else if (ui.tool === 'world-patch' && rect) {
      const w = Math.abs(rect.b[0] - rect.a[0]), d = Math.abs(rect.b[1] - rect.a[1]);
      if (w > 0.1 && d > 0.1) { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); g.translate((rect.a[0] + rect.b[0]) / 2, 0.06, (rect.a[1] + rect.b[1]) / 2); ghost(g, state.color); }
    }
  }
  function floorXZ(e) {
    const g = viewport.groundPoint(e.clientX, e.clientY); if (!g) return null;
    let x = r1(g.x), z = r1(g.z);
    if (Math.abs(x) > LIMIT || Math.abs(z) > LIMIT) return null;
    if (e.shiftKey && ui.tool === 'world-line' && pts.length) { const l = pts[pts.length - 1]; if (Math.abs(x - l[0]) >= Math.abs(z - l[1])) z = l[1]; else x = l[0]; }
    return [x, z];
  }
  const edit = (label, fn) => store.update(label, ['world'], (p) => { fn(p.world); p.world.map = 'custom'; });

  // ---- 프로젝트 바꾸기 (시험에서도 직접 부를 수 있다) ----
  function addLine(points, width = state.width, color = '#222222') {
    const clean = []; for (const q of points) { const l = clean[clean.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.01) clean.push([q[0], q[1]]); }
    if (clean.length < 2) return null;
    const id = app.uid('l');
    return edit('검은 선 그리기', (w) => { w.floor.lines.push({ id, points: clean, width, color }); }) ? id : null;
  }
  function addPatch(x, z, w, d, color = state.color) {
    if (!(w >= 1 && d >= 1)) return null;
    const id = app.uid('f');
    return edit('색 칸 놓기', (wd) => { wd.floor.patches.push({ id, x, z, w, d, color }); }) ? id : null;
  }
  function addLight(x, z, opts = {}) {
    const id = app.uid('g');
    return edit('전등 놓기', (w) => { w.lights.push({ id, pos: [x, opts.height ?? 20, z], power: opts.power ?? 1 }); }) ? id : null;
  }
  function removeLight(id) { return edit('전등 지우기', (w) => { w.lights = w.lights.filter((L) => L.id !== id); }); }
  function setLight(id, fn) { return edit('전등 바꾸기', (w) => { const L = w.lights.find((x) => x.id === id); if (L) fn(L); }); }
  /** (x,z) 자리의 전등·선·색 칸 하나를 지운다. → 'light'|'line'|'patch'|null */
  function eraseAt(x, z) {
    const w = store.project.world;
    const lamp = (w.lights || []).find((L) => Math.hypot(L.pos[0] - x, L.pos[2] - z) <= 4.5);
    if (lamp) return removeLight(lamp.id) ? 'light' : null;
    const hit = query.floorItemAt(x, z, 1); if (!hit) return null;
    const id = hit.item.id; const item = hit.item;
    const ok = edit(hit.type === 'line' ? '선 지우기' : '색 칸 지우기', (wd) => { const key = hit.type === 'line' ? 'lines' : 'patches'; wd.floor[key] = wd.floor[key].filter((it) => (id ? it.id !== id : JSON.stringify(it) !== JSON.stringify(item))); });
    return ok ? hit.type : null;
  }
  function clearFloor() {
    const f = store.project.world.floor; if (!f.lines.length && !f.patches.length) { ui.toast('지울 바닥 그림이 없어요.', 'info'); return false; }
    return edit('바닥 그림 모두 지우기', (w) => { w.floor = { lines: [], patches: [] }; });
  }

  // ---- 선 그리기 흐름 ----
  function finishLine() {
    const list = pts; pts = []; cursor = null; lastDown = null; drawPreview();
    if (list.length >= 2) return addLine(list);
    if (list.length === 1) ui.toast('점을 두 개 넘게 찍어야 선이 돼요.', 'info');
    return null;
  }
  function setTool(id) {
    if (store.locked) { ui.toast('실행을 멈춘 뒤에 그릴 수 있어요.', 'info'); return; }
    if (ui.tool === id) { ui.setTool('select'); return; }
    if (ui.mode !== 'world') ui.setMode('world');
    ui.setTool(id, { hint: TOOLS[id].hint, cursor: id === 'world-erase' ? 'pointer' : 'crosshair', onCancel: () => { if (pts.length >= 2) finishLine(); pts = []; cursor = null; rect = null; lastDown = null; clearPreview(); } });
  }

  // ---- 마우스 ----
  const dom = viewport.dom;
  dom.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !mine()) return;
    const q = floorXZ(e); if (!q) return;
    const tool = ui.tool;
    if (tool === 'world-line') {
      const now = performance.now();
      const dbl = lastDown && now - lastDown.t < 350 && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 6;
      lastDown = { t: now, x: e.clientX, y: e.clientY };
      if (dbl && pts.length >= 2) { finishLine(); return; }
      const l = pts[pts.length - 1];
      if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.01) pts.push(q);
      cursor = q; drawPreview();
    } else if (tool === 'world-patch') {
      rect = { pid: e.pointerId, a: q, b: q }; drawPreview();
    } else if (tool === 'world-light') {
      addLight(q[0], q[1]);
    } else if (tool === 'world-erase') {
      const g = viewport.groundPoint(e.clientX, e.clientY);
      if (!eraseAt(g.x, g.z)) ui.toast('여기에는 지울 것이 없어요. 선이나 색 칸, 전등을 눌러 주세요.', 'info', 1800);
    }
  });
  window.addEventListener('pointermove', (e) => {
    if (!mine()) return;
    if (ui.tool === 'world-line') { if (e.target !== dom && !pts.length) return; cursor = floorXZ(e) || cursor; drawPreview(); }
    else if (rect && e.pointerId === rect.pid) { rect.b = floorXZ(e) || rect.b; drawPreview(); }
  }, true);
  const endRect = (e, commit) => {
    if (!rect || e.pointerId !== rect.pid) return;
    const r = rect; rect = null; clearPreview();
    if (!commit || !mine()) return;
    const w = Math.abs(r.b[0] - r.a[0]), d = Math.abs(r.b[1] - r.a[1]);
    if (w < 1 || d < 1) { ui.toast('마우스를 누른 채 끌어서 네모를 그려 주세요.', 'info', 1800); return; }
    addPatch((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2, w, d);
  };
  window.addEventListener('pointerup', (e) => endRect(e, true), true);
  window.addEventListener('pointercancel', (e) => endRect(e, false), true);
  for (const k of ['Enter', 'NumpadEnter']) keys.on(k, () => finishLine(), { when: () => ui.tool === 'world-line' && mine() });
  keys.on('Backspace', () => { pts.pop(); drawPreview(); }, { when: () => ui.tool === 'world-line' && mine() && pts.length > 0 });
  bus.on('run:starting', () => { if (TOOLS[ui.tool]) ui.setTool('select'); });
  bus.on('lock:changed', (e) => { if (e.locked && TOOLS[ui.tool]) ui.setTool('select'); });

  // ---- 왼쪽 패널에 넣을 것 ----
  const toolBtns = {};
  const tb = (id) => { toolBtns[id] = h('button', { class: 'card pick physics-tool', title: TOOLS[id].hint, onClick: (e) => { e.currentTarget.blur(); setTool(id); } }, TOOLS[id].label); return toolBtns[id]; };
  const swatches = h('div', { class: 'physics-swatches' }, PATCH_COLORS.map(([c, name]) => h('button', { class: 'physics-swatch', title: `${name} 칸`, 'data-color': c, style: { background: c }, onClick: () => { state.color = c; markSwatch(); if (ui.tool !== 'world-patch') setTool('world-patch'); } })));
  function markSwatch() { for (const b of swatches.children) b.classList.toggle('on', b.dataset.color === state.color); }
  markSwatch();
  const floorSection = h('div', { class: 'section' }, h('h3', null, '바닥 그리기'),
    h('div', { class: 'grid-2' }, tb('world-line'), tb('world-patch'), tb('world-erase'), h('button', { class: 'card pick physics-tool', title: '바닥에 그린 선과 색 칸을 모두 지워요', onClick: clearFloor }, '모두 지우기')),
    ui.selectField({ label: '선 굵기', value: String(state.width), options: LINE_WIDTHS, onChange: (v) => { state.width = Number(v) || 2.5; drawPreview(); } }),
    h('div', { class: 'field' }, h('label', null, '칸 색'), swatches),
    h('p', { class: 'muted physics-note' }, '검은 선은 라인 센서가, 색 칸은 컬러 센서가 알아봐요.'));
  const lightList = h('div', { class: 'physics-list' });
  const lightSection = h('div', { class: 'section' }, h('h3', null, '전등'), h('div', { class: 'grid-2' }, tb('world-light')), lightList,
    h('p', { class: 'muted physics-note' }, '빛 센서는 전등에 가까울수록 밝게 느껴요. 벽 뒤에 숨으면 어두워져요.'));
  const POWERS = [{ value: '0.5', label: '약하게' }, { value: '1', label: '보통' }, { value: '1.5', label: '세게' }];
  const HEIGHTS = [{ value: '8', label: '낮게' }, { value: '20', label: '보통' }, { value: '40', label: '높게' }];
  const near = (opts, v) => opts.reduce((a, o) => (Math.abs(Number(o.value) - v) < Math.abs(Number(a.value) - v) ? o : a), opts[0]).value;
  function refresh() {
    for (const [id, b] of Object.entries(toolBtns)) b.classList.toggle('on', ui.tool === id);
    const lights = store.project.world.lights || [];
    lightList.replaceChildren(...(lights.length ? lights.map((L, i) => h('div', { class: 'physics-lamp' },
      h('div', { class: 'physics-lamp-head' }, h('span', { class: 'physics-dot', style: { background: '#f2c94c' } }), h('b', null, `전등 ${i + 1}`), ui.button('지우기', () => removeLight(L.id), { small: true, kind: 'danger' })),
      ui.selectField({ label: '밝기', value: near(POWERS, L.power ?? 1), options: POWERS, onChange: (v) => setLight(L.id, (x) => { x.power = Number(v); }) }),
      ui.selectField({ label: '높이', value: near(HEIGHTS, L.pos[1]), options: HEIGHTS, onChange: (v) => setLight(L.id, (x) => { x.pos[1] = Number(v); }) }),
    )) : [h('div', { class: 'muted', style: { fontSize: '13px' } }, '아직 전등이 없어요. 없을 때는 어디나 보통 밝기예요.')]));
  }
  bus.on('tool:changed', () => { if (!TOOLS[ui.tool]) { pts = []; cursor = null; rect = null; clearPreview(); } refresh(); });
  bus.on('project:changed', (e) => { if (e.kinds.includes('world')) refresh(); });
  refresh();

  return { floorSection, lightSection, setTool, addLine, addPatch, addLight, removeLight, eraseAt, clearFloor, finishLine, state, get drawing() { return pts.length; } };
}
