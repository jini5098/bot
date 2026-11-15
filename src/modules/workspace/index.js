// workspace 조각: 3D 작업장을 돌아다니고(카메라), 물체를 고르고(선택), 손잡이로 옮긴다.
// 공개 API 는 맨 아래 return 을 본다(CONTRACT 9장).
import { makeEdit } from './edit.js';
import { makeGround } from './ground.js';
import { makeCamera } from './camera.js';
import { makeSelect } from './select.js';
import { makeGizmo } from './gizmo.js';
import { makeInspector } from './inspector.js';
import { makeList } from './list.js';

const MODE_KIND = { model: 'part', rig: 'joint', parts: 'component', world: 'obstacle' };   // 모드마다 고를 수 있는 것 하나 (CONTRACT 12-10)

export async function init(app) {
  const { store, ui, bus, keys, viewport, h } = app;
  if (!document.querySelector('link[data-workspace-style]')) {
    const link = h('link', { rel: 'stylesheet', href: new URL('./style.css', import.meta.url).href }); link.dataset.workspaceStyle = '1';
    document.head.append(link);
  }

  const env = {
    kind: () => MODE_KIND[ui.mode] || null,
    is3D: () => !!MODE_KIND[ui.mode],
    /** 지금 작업장에서 고르거나 손잡이를 쓸 수 있는가 */
    canSelect: () => !store.locked && ui.tool === 'select' && !!MODE_KIND[ui.mode],
    gizmoHot: () => false, gizmoDragged: () => false, findObject: null, edit: null, select: null, actions: null,
  };
  const edit = env.edit = makeEdit(app);
  makeGround(app);
  const camera = makeCamera(app, env);
  const gizmo = makeGizmo(app, env);          // 손잡이의 마우스 처리가 선택보다 먼저 달려야 한다
  env.gizmoHot = gizmo.hot; env.gizmoDragged = gizmo.dragged;
  const select = env.select = makeSelect(app, env);
  env.findObject = select.findObject;

  // ---- 물체 편집 동작 (버튼·단축키 공통) ----
  const partSel = () => (store.selection.kind === 'part' ? store.selection.ids.filter((id) => store.project.parts[id]) : []);
  const canEditParts = () => !store.locked && ui.mode === 'model';
  const actions = env.actions = {
    duplicate() {
      const ids = partSel(); if (!ids.length || store.locked) return [];
      const made = edit.duplicate(ids); if (made.length) { store.select('part', made); ui.toast(`${made.length}개를 복사했어요.`, 'ok', 1400); } return made;
    },
    mirror() {
      const ids = partSel(); if (!ids.length || store.locked) return [];
      const made = edit.mirror(ids); if (made.length) { store.select('part', made); ui.toast('가운데를 기준으로 반대쪽에 복사했어요.', 'ok', 1600); } return made;
    },
    group() {
      const ids = partSel(); if (store.locked) return null;
      if (edit.expandGroups(ids).length < 2) { ui.toast('두 개 넘게 골라야 묶을 수 있어요. Shift 를 누른 채 눌러 보세요.', 'info'); return null; }
      const g = edit.group(ids); if (g) { store.select('part', edit.expandGroups(ids)); ui.toast('묶었어요. 이제 함께 움직여요.', 'ok', 1400); } return g;
    },
    ungroup() {
      const ids = partSel(); if (!ids.length || store.locked) return false;
      const ok = edit.ungroup(ids); if (ok) ui.toast('묶음을 풀었어요.', 'ok', 1400); return ok;
    },
    dropToFloor() { return gizmo.dropToFloor(); },
    remove() { const ids = partSel(); if (!ids.length || store.locked) return false; const ok = app.ops.removeParts(ids); if (ok) store.clearSelection(); return ok; },
    selectAll() { const ids = Object.values(store.project.parts).filter((p) => !p.hidden).map((p) => p.id); store.select('part', ids); return ids; },
    copy() { const n = edit.copy(partSel()); if (n) ui.toast(`${n}개를 복사해 두었어요. Ctrl+V 로 붙여 넣어요.`, 'info', 1600); return n; },
    paste() { if (store.locked) return []; const made = edit.paste(); if (made.length) store.select('part', made); return made; },
  };
  const inspector = makeInspector(app, env);

  // ---- 단축키 ----
  const when3D = { when: () => env.is3D() && !store.locked };
  keys.on('Digit1', () => gizmo.setMode('translate'), when3D);
  keys.on('Digit2', () => gizmo.setMode('rotate'), when3D);
  keys.on('Digit3', () => gizmo.setMode('scale'), when3D);
  keys.on('KeyF', () => camera.focus(), when3D);
  keys.on('Home', () => camera.resetView(), when3D);
  const whenModel = { when: canEditParts };
  keys.on('Ctrl+KeyD', () => { actions.duplicate(); }, whenModel);
  keys.on('Ctrl+KeyG', () => { actions.group(); }, whenModel);
  keys.on('Ctrl+Shift+KeyG', () => { actions.ungroup(); }, whenModel);
  keys.on('Ctrl+KeyA', () => { if (ui.tool === 'select') actions.selectAll(); }, whenModel);
  keys.on('Ctrl+KeyC', () => { if (String(window.getSelection?.() || '')) return false; return actions.copy() ? undefined : false; }, whenModel);
  keys.on('Ctrl+KeyV', () => (edit.hasClip() ? (actions.paste(), undefined) : false), whenModel);

  // 모드가 바뀌면 그 모드에서 고를 수 없는 선택은 푼다(다른 모드에서 Delete 로 엉뚱한 것이 지워지지 않게)
  bus.on('mode:changed', ({ mode }) => {
    const k = MODE_KIND[mode]; const sel = store.selection;
    if (k && sel.kind && sel.kind !== k) store.clearSelection();
  });

  // ---- 작업장 위 오른쪽: 보기 버튼 ----
  const views = h('div', { class: 'workspace-bar workspace-views' });
  const vb = (label, title, fn) => h('button', { class: 'btn small', title, onClick: (e) => { e.currentTarget.blur(); fn(); } }, label);
  // 로봇 몸통을 따라가는 기본 함수: 실행 중 몸통이 움직인 만큼(조립 자세 → 지금)
  const robotCenter = () => {
    const box = new app.THREE.Box3(); const v = new app.THREE.Vector3();
    for (const part of Object.values(store.project.parts)) if (part.bodyId === 'base' && !part.hole) box.expandByPoint(v.fromArray(part.pos));
    const c = box.isEmpty() ? [0, 0, 0] : box.getCenter(v).toArray();
    return () => viewport.bodyToWorld('base', c).pos;
  };
  const followBtn = vb('따라가기', '로봇이 움직이면 카메라가 따라가요. 다시 누르면 그만해요.', () => { if (camera.following) camera.follow(null); else { camera.follow(robotCenter()); ui.toast('로봇이 움직이면 카메라가 따라가요.', 'info', 1600); } });
  views.append(
    h('span', { class: 'workspace-bar-label' }, '보기'),
    vb('앞', '로봇을 앞에서 봐요', () => camera.view('front')),
    vb('옆', '로봇을 옆에서 봐요', () => camera.view('side')),
    vb('위', '로봇을 위에서 내려다봐요', () => camera.view('top')),
    vb('처음', '처음 보던 곳으로 돌아가요 (Home)', () => camera.resetView()),
    h('span', { class: 'workspace-sep' }),
    followBtn,
  );
  ui.viewportLayer().append(views);
  camera.onFollowChange((on) => { followBtn.classList.toggle('on', on); followBtn.textContent = on ? '따라가는 중' : '따라가기'; });

  // 물체 목록은 다른 조각의 탭(도형·자유) 뒤에 오도록 모두 불린 다음에 만든다
  let list = null;
  bus.on('app:ready', () => { list = makeList(app, env); });

  return {
    // CONTRACT 9장
    registerTransformable: gizmo.registerTransformable,
    addPartSection: inspector.addPartSection,
    focus: (ids) => camera.focus(ids),
    resetView: () => camera.resetView(),
    follow: (fn) => camera.follow(fn),
    setSnap: (o) => gizmo.setSnap(o),
    // 더 만든 것
    view: (name) => camera.view(name),
    setGizmoMode: (m) => gizmo.setMode(m),
    getSnap: () => gizmo.getSnap(),
    duplicate: (ids) => (ids ? edit.duplicate(ids) : actions.duplicate()),
    mirror: (ids) => (ids ? edit.mirror(ids) : actions.mirror()),
    group: (ids) => (ids ? edit.group(ids) : actions.group()),
    ungroup: (ids) => (ids ? edit.ungroup(ids) : actions.ungroup()),
    dropToFloor: (ids) => (ids ? edit.dropToFloor(ids) : actions.dropToFloor()),
    transformParts: (changes, label = '물체 옮기기', opts) => edit.transformParts(label, changes, opts),
    expandGroups: (ids) => edit.expandGroups(ids),
    findObject: (kind, id) => select.findObject(kind, id),
    get following() { return camera.following; },
    get gizmoMode() { return gizmo.mode; },
    _debug: { camera, gizmo, select, edit, get list() { return list; } },
  };
}
