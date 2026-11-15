// freeform 조각: 점·면으로 모양을 직접 만드는 "자유 모델링"과 회전체.
import { buildMesh, buildLathe, geometryToMesh, validFaces, smoothFaceCount, MAX_FACES } from './meshgeom.js';
import { boundsCenter } from './meshops.js';
import { createEditor, TOOLS, TOOL_ORDER } from './editor.js';
import { openLatheDialog } from './lathe.js';

const CSS = `
.freeform-big{display:block;width:100%;margin:6px 0;padding:9px 10px;text-align:left;border-radius:11px 8px 12px 9px}
.freeform-big small{display:block;font-weight:500;color:var(--sub);font-size:12px;white-space:normal}
.freeform-big.on small{color:var(--accent)}
.freeform-label{font-size:13px;font-weight:700;color:var(--sub);margin:12px 0 4px}
.freeform-row{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
.freeform-note{background:var(--paper-2);border:2px solid var(--line);border-radius:10px 12px 9px 12px;padding:8px 10px;font-size:13px;margin:8px 0}
.freeform-head{font-weight:800;margin:2px 0 6px}
.freeform-smooth{display:flex;align-items:center;gap:8px;margin:4px 0}
.freeform-smooth input{flex:1;min-width:0}
.freeform-smooth b{min-width:44px;text-align:right}
.freeform-row .btn.on{border-color:var(--accent);color:var(--accent)}
.freeform-lathe{display:flex;gap:14px;align-items:flex-start}
.freeform-lathe-canvas{border:2px solid var(--line);border-radius:10px;cursor:crosshair;flex:0 0 auto;width:420px;height:440px;touch-action:none}
.freeform-lathe-side{flex:1;min-width:170px}
.freeform-lathe-side p{margin:0 0 8px;font-size:13px}
`;

export async function init(app) {
  const { store, ui, bus, geom } = app; const h = ui.h;
  document.head.append(h('style', { text: CSS }));

  geom.registerGeom('mesh', { build: buildMesh });
  geom.registerGeom('lathe', { build: buildLathe });

  const editor = createEditor(app);
  const color = () => app.modules.shapes?.COLORS?.[0] || '#8fb7e8';
  const nextName = (base) => { const names = new Set(Object.values(store.project.parts).map((p) => p.name)); let i = 1; while (names.has(`${base} ${i}`)) i++; return `${base} ${i}`; };
  const newPart = (o) => ({ id: app.uid('p'), name: o.name, bodyId: 'base', geom: o.geom, pos: o.pos, quat: [0, 0, 0, 1], scale: [1, 1, 1], color: o.color || color(), material: 'normal', hole: false, group: null, hidden: false });
  const r4 = (x) => Math.round(x * 1e4) / 1e4;

  /** 자유 모양 물체를 만든다. verts 는 pos 기준 좌표. 점들의 가운데가 물체 중심이 되게 맞춘다. → partId | null */
  function createMesh({ verts = [], faces = [], edges = [], pos = [0, 0, 0], color: col, name, smooth = 0 } = {}) {
    const c = boundsCenter(verts);
    const part = newPart({ name: name || nextName('자유 모양'), color: col, pos: [pos[0] + c[0], pos[1] + c[1], pos[2] + c[2]], geom: { type: 'mesh', verts: verts.map((v) => [r4(v[0] - c[0]), r4(v[1] - c[1]), r4(v[2] - c[2])]), faces: faces.map((f) => f.slice()), edges: edges.map((e) => e.slice()), smooth } });
    return store.update('자유 모양 만들기', ['parts'], (p) => { p.parts[part.id] = part; }) ? part.id : null;
  }
  /** 회전체를 만든다. profile [[r,y]...] 의 y 가운데가 물체 중심이 된다. pos 를 안 주면 바닥 위에 놓는다. → partId | null */
  function latheGeom({ profile, segments = 24, smooth = true }) {
    const ys = profile.map((p) => p[1]); const lo = Math.min(...ys), hi = Math.max(...ys); const mid = (lo + hi) / 2;
    return { geom: { type: 'lathe', profile: profile.map(([r, y]) => [r4(Math.max(0, r)), r4(y - mid)]), segments, smooth: !!smooth }, half: (hi - lo) / 2 };
  }
  function createLathe({ profile = [], segments = 24, smooth = true, pos, color: col, name } = {}) {
    if (profile.length < 2) return null;
    const { geom: g, half } = latheGeom({ profile, segments, smooth });
    const part = newPart({ name: name || nextName('회전체'), color: col, pos: pos ? pos.slice() : [0, half, 0], geom: g });
    return store.update('회전체 만들기', ['parts'], (p) => { p.parts[part.id] = part; }) ? part.id : null;
  }
  /** 도형·합친 모양·회전체를 자유 모양(mesh)으로 바꾼다. → partId | null */
  function toMesh(partId) {
    const part = store.project.parts[partId]; if (!part) return null;
    if (part.geom?.type === 'mesh') return partId;
    const m = geometryToMesh(geom.buildGeometry(part.geom));
    if (!m.faces.length) return null;
    const g = { type: 'mesh', verts: m.verts.map((v) => [r4(v[0]), r4(v[1]), r4(v[2])]), faces: m.faces, edges: [], smooth: 0 };
    return store.update('자유 모양으로 바꾸기', ['parts'], (p) => { p.parts[partId].geom = g; }) ? partId : null;
  }

  /** 부드럽게 단계(0~3)를 바꾼다. 면이 2만 개를 넘으면 알리고 막는다. → 됐는가 */
  function setSmooth(partId, level) {
    const part = store.project.parts[partId]; if (!part || part.geom?.type !== 'mesh') return false;
    level = Math.max(0, Math.min(3, Math.round(Number(level) || 0)));
    if (editor.partId === partId) return editor.setSmooth(level);
    if (smoothFaceCount(validFaces(part.geom.verts, part.geom.faces), level) > MAX_FACES) { ui.toast('면이 2만 개를 넘어서 더 부드럽게 할 수 없어요. 단계를 낮춰 주세요.', 'warn'); ui.refreshInspector?.(); return false; }
    return store.update('부드럽게', ['parts'], (p) => { const q = p.parts[partId]; q.geom = { ...q.geom, smooth: level }; });
  }

  // ---------- 왼쪽 "자유" 탭 ----------
  const tab = ui.addLeftTab('model', 'freeform', '자유');
  const blur = (fn) => (e) => { e?.currentTarget?.blur?.(); fn(); };
  const big = (label, desc, onClick, on) => h('button', { class: `btn freeform-big${on ? ' on' : ''}`, onClick: blur(onClick) }, label, h('small', null, desc));
  let infoEl = null, coordEl = null, smoothEl = null;
  const SMOOTH_NAMES = ['각지게', '1단계', '2단계', '3단계'];
  /** 고른 것의 위치(가운데)를 숫자로 보여 주고 고친다 */
  function renderCoords() {
    if (!coordEl || coordEl.contains(document.activeElement)) return;
    coordEl.replaceChildren();
    const c = editor.selectionCenter();
    if (!c) { coordEl.append(h('div', { class: 'muted', style: { fontSize: '12px' } }, '점·선·면을 고르면 여기에서 위치를 숫자로 바꿀 수 있어요.')); return; }
    const names = ['왼쪽·오른쪽 (X)', '높이 (Y)', '앞·뒤 (Z)'];
    names.forEach((label, i) => coordEl.append(ui.numberField({ label, value: r4(c[i]), step: 0.5, min: -500, max: 500, unit: 'cm', onChange: (v) => editor.moveSelectionTo(i, v) })));
  }
  function syncSmooth() {
    if (!smoothEl) return; const lv = editor.counts().smooth;
    smoothEl.querySelector('input').value = lv; smoothEl.querySelector('b').textContent = SMOOTH_NAMES[lv];
  }
  const selectedPart = () => (store.selection.kind === 'part' && store.selection.ids.length === 1 ? store.project.parts[store.selection.ids[0]] : null);

  async function makeLathe(part) {
    const cur = part?.geom?.type === 'lathe' ? part.geom : null;
    const lo = cur ? Math.min(...cur.profile.map((p) => p[1])) : 0;
    const res = await openLatheDialog(app, cur ? { profile: cur.profile.map(([r, y]) => [r, y - lo]), segments: cur.segments, smooth: cur.smooth, title: '회전체 곡선 고치기', okLabel: '바꾸기' } : {});
    if (!res || store.locked) return;
    if (cur && store.project.parts[part.id]) {
      const { geom: g } = latheGeom(res);
      store.update('회전체 고치기', ['parts'], (p) => { p.parts[part.id].geom = g; });
    } else { const id = createLathe(res); if (id) { store.select('part', [id]); ui.toast('회전체가 생겼어요.', 'ok'); } }
  }
  function infoText() {
    const c = editor.counts(); const s = editor.selection; const n = s.verts.length + s.edges.length + s.faces.length;
    const chain = editor.chain.length;
    const shown = c.smooth ? smoothFaceCount(editor.work()?.mesh.faces || [], c.smooth) : 0;
    return `점 ${c.verts}개 · 면 ${c.faces}개` + (shown ? ` (부드럽게 하면 ${shown}개)` : '') + (n ? ` · 고른 것 ${n}개` : '') + (editor.tool === 'face' && chain ? ` · 누른 점 ${chain}개` : '');
  }
  function render() {
    tab.replaceChildren(); infoEl = null; coordEl = null; smoothEl = null;
    const id = editor.partId;
    if (id) {
      const part = store.project.parts[id];
      tab.append(h('div', { class: 'freeform-head' }, `"${part?.name || '모양'}" 고치는 중`));
      for (const t of TOOL_ORDER) tab.append(big(TOOLS[t].label, TOOLS[t].short, () => editor.setTool(t), editor.tool === t));
      if (editor.tool === 'point' || editor.tool === 'face') {
        tab.append(ui.numberField({ label: '점 찍는 높이', value: editor.planeY, step: 0.5, min: 0, max: 200, unit: 'cm', onChange: (v) => editor.setPlaneY(v) }));
        tab.append(h('div', { class: 'muted', style: { fontSize: '12px' } }, '높이를 올리면 바닥에서 떠 있는 곳에 점을 찍을 수 있어요.'));
      }
      if (editor.tool === 'face') tab.append(h('div', { class: 'freeform-row' }, ui.button('면 완성하기 (Enter)', blur(() => editor.finishFace()), { small: true })));
      if (editor.tool === 'move') {
        const ax = (a, label, title) => h('button', { class: `btn small${editor.axis === a ? ' on' : ''}`, title, onClick: blur(() => { if (editor.axis !== a) editor.setAxis(a || editor.axis); }) }, label);
        tab.append(h('div', { class: 'freeform-label' }, '끌 때 움직이는 방향'),
          h('div', { class: 'freeform-row' }, ax(null, '자유롭게', '보는 화면과 나란히 움직여요'), ax('x', '좌우 X', 'X 키'), ax('y', '위아래 Y', 'Y 키'), ax('z', '앞뒤 Z', 'Z 키')),
          h('div', { class: 'freeform-label' }, '고른 것의 위치'));
        coordEl = h('div'); tab.append(coordEl); renderCoords();
        tab.append(h('div', { class: 'freeform-row' }, ui.button('면 채우기', blur(() => editor.fill()), { small: true, title: '한 바퀴로 이어진 선(또는 점 3개 이상)을 고르고 누르면 그 안이 면으로 채워져요' })),
          h('div', { class: 'muted', style: { fontSize: '12px' } }, '면 채우기: Shift 를 누른 채 한 바퀴로 이어진 선을 모두 고른 다음 눌러요.'));
      }
      if (editor.tool === 'extrude') {
        let len = 2;
        tab.append(ui.numberField({ label: '잡아당길 길이', value: len, step: 0.5, min: -200, max: 200, unit: 'cm', onChange: (v) => { len = v; } }),
          h('div', { class: 'freeform-row' }, ui.button('이만큼 잡아당기기', blur(() => editor.applyExtrude(len)), { small: true, title: '고른 면을 적힌 길이만큼 잡아당겨요. 0보다 작으면 안으로 들어가요.' })));
      }
      const range = h('input', { type: 'range', min: 0, max: 3, step: 1, value: editor.counts().smooth });
      range.addEventListener('change', () => { editor.setSmooth(Number(range.value)); syncSmooth(); range.blur(); });
      range.addEventListener('input', () => { smoothEl.querySelector('b').textContent = SMOOTH_NAMES[Number(range.value)] || ''; });
      smoothEl = h('div', { class: 'freeform-smooth' }, range, h('b', null, SMOOTH_NAMES[editor.counts().smooth]));
      tab.append(h('div', { class: 'freeform-label' }, '부드럽게'), smoothEl);
      infoEl = h('div', { class: 'freeform-note' }, infoText());
      tab.append(infoEl,
        h('div', { class: 'freeform-row' }, ui.button('고른 것 지우기', blur(() => editor.deleteSelection()), { small: true, kind: 'danger', title: 'Delete 키' }), ui.button('고치기 끝', blur(() => editor.stopEdit()), { kind: 'primary', small: true, title: 'Esc 를 두 번 눌러도 돼요' })),
        h('div', { class: 'muted', style: { fontSize: '12px' } }, '마우스로 끌면 시점이 움직여요. Ctrl+Z 로 되돌릴 수 있어요.'));
      return;
    }
    tab.append(big('새 모양 만들기', '점을 찍고 면을 만들어 나만의 모양을 만들어요', () => { const nid = createMesh({}); if (nid) editor.startEdit(nid); }),
      big('회전체 만들기', '선을 그리면 한 바퀴 돌려서 병·바퀴 같은 모양이 돼요', () => makeLathe(null)));
    const part = selectedPart();
    tab.append(h('div', { class: 'freeform-label' }, '고른 물체'));
    if (!part) tab.append(h('div', { class: 'muted', style: { fontSize: '13px' } }, '물체를 하나 고르면 여기에서 모양을 고칠 수 있어요.'));
    else if (part.geom?.type === 'mesh') tab.append(big('모양 고치기', `"${part.name}"의 점과 면을 고쳐요`, () => editor.startEdit(part.id)));
    else {
      if (part.geom?.type === 'lathe') tab.append(big('곡선 고치기', '회전체의 선을 다시 그려요', () => makeLathe(part)));
      tab.append(big('자유 모양으로 바꾸기', '점과 면을 직접 고칠 수 있게 바꿔요', () => { if (toMesh(part.id)) editor.startEdit(part.id); else ui.toast('이 물체는 자유 모양으로 바꿀 수 없어요.', 'warn'); }));
    }
    tab.append(h('div', { class: 'freeform-note' }, '만드는 순서: 점 찍기 → 면 만들기 → 잡아당기기. 네모 면을 하나 만들고 잡아당기면 상자가 돼요.'));
  }
  editor.on((type) => { if (type === 'state') render(); else if (infoEl) { infoEl.textContent = infoText(); renderCoords(); syncSmooth(); } });
  bus.on('selection:changed', () => { if (!editor.partId) render(); });
  bus.on('project:changed', (e) => { if (!editor.partId && e.kinds.includes('parts')) render(); });
  render();

  // 오른쪽 설정(part)에 구역 추가
  bus.on('app:ready', () => {
    app.modules.workspace?.addPartSection?.((el, part, ids) => {
      if (!part || (ids && ids.length > 1)) return;
      const t = part.geom?.type; if (t !== 'mesh' && t !== 'lathe') return;
      el.append(h('div', { class: 'freeform-label' }, t === 'mesh' ? '자유 모양' : '회전체'));
      if (t === 'mesh') el.append(h('div', { class: 'muted' }, `점 ${part.geom.verts.length}개 · 면 ${validFaces(part.geom.verts, part.geom.faces).length}개`),
        ui.selectField({ label: '부드럽게', value: String(Math.max(0, Math.min(3, Math.round(Number(part.geom.smooth) || 0)))), options: SMOOTH_NAMES.map((label, i) => ({ value: String(i), label })), onChange: (v) => setSmooth(part.id, Number(v)) }),
        h('div', { class: 'freeform-row' }, ui.button('모양 고치기', () => editor.startEdit(part.id), { small: true })));
      else el.append(ui.numberField({ label: '둥근 정도', value: part.geom.segments || 24, step: 1, min: 6, max: 48, unit: '각', onChange: (v) => store.update('회전체 고치기', ['parts'], (p) => { const q = p.parts[part.id]; q.geom = { ...q.geom, segments: Math.round(v) }; }) }),
        h('div', { class: 'freeform-row' }, ui.button('곡선 고치기', () => makeLathe(part), { small: true })));
    });
  });

  return {
    createMesh, toMesh, createLathe, setSmooth,
    get editing() { return editor.partId; },
    startEdit: (id) => editor.startEdit(id), stopEdit: () => editor.stopEdit(),
    editor,   // 시험용(약속된 API 아님)
  };
}
