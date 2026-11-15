// 로봇뚝딱 시작점. 뼈대를 세우고, 조각(모듈)을 하나씩 불러온다.
import * as THREE from 'three';
import { bus } from './core/bus.js';
import { store, uid, newProject, FORMAT, VERSION } from './core/store.js';
import { ui, h, MODES } from './core/ui.js';
import { keys } from './core/keys.js';
import { viewport } from './core/viewport.js';
import { ops } from './core/ops.js';
import * as catalog from './core/catalog.js';
import * as geom from './core/geom.js';
import { makeNetlist } from './core/netlist.js';
import { runtime, sim } from './core/runtime.js';
import * as kinematics from './core/kinematics.js';

export const MODULES = ['workspace', 'shapes', 'freeform', 'rigging', 'physics', 'circuit', 'devices', 'interpreter', 'blocks', 'saving'];

let nlCache = null;
bus.on('project:changed', () => { nlCache = null; });

export const app = {
  version: '0.1.0', THREE, bus, store, ui, h, keys, viewport, ops, catalog, geom, kinematics, runtime, sim, uid, newProject, FORMAT, VERSION, MODES,
  /** 지금 회로의 연결 정보(netlist). 편집 중에 쓴다. 실행 중에는 runtime.netlist 와 같다. */
  netlist() { return nlCache || (nlCache = makeNetlist(store.project)); },
  modules: {},   // 이름 → 조각이 init 에서 돌려준 공개 API
  ready: false,
};
window.app = app;

function coreUi() {
  const undo = ui.addTopButton({ label: ['↶', ui.h('span', { class: 'top-label' }, ' 되돌리기')], title: '되돌리기 (Ctrl+Z)', group: 'left', onClick: () => store.undo() });
  const redo = ui.addTopButton({ label: ['↷', ui.h('span', { class: 'top-label' }, ' 다시')], title: '다시 하기 (Ctrl+Y)', group: 'left', onClick: () => store.redo() });
  const play = ui.addTopButton({ label: '▶ 실행', title: '코드대로 로봇을 움직여요', group: 'run', kind: 'primary', onClick: () => { if (runtime.state === 'stopped') runtime.start(); else if (runtime.state === 'paused') runtime.resume(); else runtime.pause(); } });
  const stop = ui.addTopButton({ label: '■ 정지', title: '멈추고 처음 위치로', group: 'run', onClick: () => runtime.stop() });
  const slow = ui.addTopButton({ label: '느리게', title: '느리게 보기', group: 'run', more: 2, onClick: () => runtime.setTimeScale(runtime.timeScale === 1 ? 0.25 : 1) });
  const refresh = () => {
    undo.disabled = !store.canUndo() || store.locked; redo.disabled = !store.canRedo() || store.locked;
    play.textContent = runtime.state === 'running' ? '⏸ 일시정지' : runtime.state === 'paused' ? '▶ 계속' : '▶ 실행';
    stop.disabled = runtime.state === 'stopped'; slow.classList.toggle('on', runtime.timeScale !== 1);
  };
  for (const e of ['project:changed', 'lock:changed', 'run:start', 'run:stop', 'run:pause', 'run:resume', 'run:timescale']) bus.on(e, refresh);
  refresh();
  const overlayMode = () => !!MODES.find((m) => m.id === ui.mode)?.overlay;
  // 코딩 창은 자체 되돌리기를 쓰므로 뼈대의 Ctrl+Z 는 코딩 모드에서 꺼진다. Delete 는 큰 창(회로·코딩) 모드에서 꺼진다(그 조각이 직접 처리).
  keys.on('Ctrl+KeyZ', () => { store.undo(); }, { when: () => ui.mode !== 'code' });
  keys.on('Ctrl+KeyY', () => { store.redo(); }, { when: () => ui.mode !== 'code' });
  keys.on('Ctrl+Shift+KeyZ', () => { store.redo(); }, { when: () => ui.mode !== 'code' });
  keys.on('Delete', () => { if (!store.locked) ops.removeSelection(); }, { when: () => !overlayMode() });
  keys.on('Escape', () => { if (ui.tool !== 'select') ui.setTool('select'); else store.clearSelection(); });
  bus.on('mode:changed', ({ mode }) => { if (mode === 'code') store.clearSelection(); });
  // 실행을 시작하면 3D 작업장이 보이게 한다. 실행 중 방향키·스페이스는 화면을 굴리거나 버튼을 누르지 않게 막는다.
  bus.on('run:start', () => { if (overlayMode()) ui.setMode('world'); document.activeElement?.blur?.(); });
  window.addEventListener('keydown', (e) => { if (runtime.state !== 'stopped' && !keys.isTyping() && (e.code.startsWith('Arrow') || e.code === 'Space')) e.preventDefault(); });
  document.getElementById('topbar').addEventListener('click', (e) => { e.target.closest?.('button')?.blur(); });
  viewport.onFrame((dt) => runtime.frame(dt));
}

async function boot() {
  ui.init();
  viewport.init(document.getElementById('viewport'));
  coreUi();
  const q = new URLSearchParams(location.search);
  const only = q.get('only'); const skip = (q.get('skip') || '').split(',').filter(Boolean);
  const list = (only != null ? only.split(',').filter(Boolean) : MODULES).filter((m) => !skip.includes(m));
  for (const name of list) {
    try {
      const mod = await import(`./modules/${name}/index.js`);
      const api = await mod.init(app);
      app.modules[name] = api || {};
    } catch (e) {
      console.error(`[main] "${name}" 조각을 불러오지 못했어요`, e);
      app.modules[name] = null;
    }
  }
  app.ready = true;
  bus.emit('app:ready', {});
}
boot();
