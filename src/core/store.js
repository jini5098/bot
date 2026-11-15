// 로봇 데이터(프로젝트) 보관소. 모든 변경은 store.update() 로만 한다.
import { bus } from './bus.js';

export const FORMAT = 'robotttukttak';
export const VERSION = 1;
let seq = 0;
export function uid(prefix = 'id') { seq += 1; return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`; }

export function newProject() {
  const now = Date.now();
  return {
    format: FORMAT, version: VERSION,
    meta: { name: '내 로봇', created: now, modified: now },
    parts: {},
    bodies: { base: { id: 'base', name: '몸통' } },
    joints: {},
    components: {
      uno: { id: 'uno', type: 'uno', name: '아두이노 UNO', props: {}, circuit: { x: 80, y: 120, rot: 0 }, mount: null, jointId: null },
    },
    wires: {},
    code: { mode: 'blocks', text: 'void setup() {\n}\n\nvoid loop() {\n}\n', blocks: null },
    world: { physics: true, map: 'empty', obstacles: {}, floor: { lines: [], patches: [] }, lights: [] },
  };
}

// 옛 파일을 지금 형식으로 맞춘다. (버전이 올라가면 여기에 변환을 추가)
export function migrate(p) {
  if (!p || p.format !== FORMAT) throw new Error('로봇뚝딱 파일이 아니에요.');
  const base = newProject();
  for (const k of Object.keys(base)) if (p[k] === undefined) p[k] = base[k];
  if (!p.bodies.base) p.bodies.base = { id: 'base', name: '몸통' };
  if (!p.components.uno) p.components.uno = base.components.uno;
  p.world = Object.assign(base.world, p.world || {});
  p.world.floor = Object.assign({ lines: [], patches: [] }, p.world.floor || {});
  p.code = Object.assign(base.code, p.code || {});
  p.version = VERSION;
  return p;
}

const LIMIT = 80;
let project = newProject();
let undoStack = [];   // {label, snap, key}
let redoStack = [];
let selection = { kind: null, ids: [] };
let locked = false;   // 실행 중에는 편집 잠금

export const store = {
  get project() { return project; },
  get selection() { return selection; },
  get locked() { return locked; },
  setLocked(v) { locked = !!v; bus.emit('lock:changed', { locked }); },
  uid,

  /** 프로젝트를 바꾼다. kinds: 바뀐 부분 이름 배열 ('parts','bodies','joints','components','wires','code','world','meta').
   *  opts.coalesce: 같은 키로 연달아 부르면 되돌리기 한 칸으로 합친다(드래그 중 계속 바뀔 때).
   *  opts.history:false 면 되돌리기에 남기지 않는다. opts.force:true 면 잠금 중에도 바꾼다. */
  update(label, kinds, fn, opts = {}) {
    if (locked && !opts.force) { console.warn('[store] 실행 중에는 편집할 수 없어요:', label); return false; }
    const useHistory = opts.history !== false;
    let snap = null;
    const last = undoStack[undoStack.length - 1];
    const merge = useHistory && opts.coalesce && last && last.key === opts.coalesce;
    if (useHistory && !merge) snap = JSON.stringify(project);
    try { fn(project); } catch (e) {
      console.error('[store] 변경 실패:', label, e);
      if (snap) project = JSON.parse(snap);
      bus.emit('project:changed', { label, kinds: ALL_KINDS, source: 'rollback' });
      return false;
    }
    if (useHistory && !merge) { undoStack.push({ label, snap, key: opts.coalesce || null }); if (undoStack.length > LIMIT) undoStack.shift(); redoStack = []; }
    project.meta.modified = Date.now();
    bus.emit('project:changed', { label, kinds: [...kinds], source: 'update' });
    return true;
  },
  /** 드래그가 끝났을 때 불러서 다음 변경이 합쳐지지 않게 한다. */
  endCoalesce() { const last = undoStack[undoStack.length - 1]; if (last) last.key = null; },
  canUndo() { return undoStack.length > 0; },
  canRedo() { return redoStack.length > 0; },
  undo() {
    if (locked || !undoStack.length) return false;
    const e = undoStack.pop(); redoStack.push({ label: e.label, snap: JSON.stringify(project), key: null });
    const code = project.code; project = JSON.parse(e.snap); project.code = code; pruneSelection();
    bus.emit('project:changed', { label: e.label, kinds: UNDO_KINDS, source: 'undo' }); return true;
  },
  redo() {
    if (locked || !redoStack.length) return false;
    const e = redoStack.pop(); undoStack.push({ label: e.label, snap: JSON.stringify(project), key: null });
    const code = project.code; project = JSON.parse(e.snap); project.code = code; pruneSelection();
    bus.emit('project:changed', { label: e.label, kinds: UNDO_KINDS, source: 'redo' }); return true;
  },
  /** 프로젝트 통째로 바꾸기(불러오기, 새로 만들기). 실행 중(locked)이면 거부하고 false. 성공하면 true. */
  load(p, opts = {}) {
    if (locked && !opts.force) { console.warn('[store] 실행 중에는 불러올 수 없어요.'); return false; }
    project = migrate(typeof p === 'string' ? JSON.parse(p) : JSON.parse(JSON.stringify(p)));
    if (opts.keepHistory !== true) { undoStack = []; redoStack = []; }
    selection = { kind: null, ids: [] };
    bus.emit('project:changed', { label: '불러오기', kinds: ALL_KINDS, source: 'load' });
    bus.emit('selection:changed', selection);
    return true;
  },
  reset() { return this.load(newProject()); },
  serialize(pretty = false) { return JSON.stringify(project, null, pretty ? 2 : 0); },

  /** 선택. kind: 'part'|'joint'|'component'|'obstacle'|null */
  select(kind, ids = [], opts = {}) {
    ids = Array.isArray(ids) ? ids : [ids];
    if (opts.additive && selection.kind === kind) {
      const set = new Set(selection.ids);
      for (const id of ids) { if (opts.toggle && set.has(id)) set.delete(id); else set.add(id); }
      ids = [...set];
    }
    selection = ids.length ? { kind, ids } : { kind: null, ids: [] };
    bus.emit('selection:changed', selection);
  },
  clearSelection() { this.select(null, []); },
};
export const ALL_KINDS = ['parts', 'bodies', 'joints', 'components', 'wires', 'code', 'world', 'meta'];
// 되돌리기/다시 하기는 코드(code)를 건드리지 않는다. 코드는 코드 창이 따로 되돌린다.
export const UNDO_KINDS = ['parts', 'bodies', 'joints', 'components', 'wires', 'world', 'meta'];
const KIND_TABLE = { part: 'parts', joint: 'joints', component: 'components' };
function pruneSelection() {
  if (!selection.kind) return;
  const table = selection.kind === 'obstacle' ? project.world.obstacles : project[KIND_TABLE[selection.kind]];
  const ids = selection.ids.filter((id) => table && table[id]);
  if (ids.length !== selection.ids.length) { selection = ids.length ? { kind: selection.kind, ids } : { kind: null, ids: [] }; bus.emit('selection:changed', selection); }
}
