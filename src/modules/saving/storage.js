// 저장 창고. IndexedDB → (막혀 있으면) localStorage → (그것도 안 되면) 메모리 순서로 쓴다.
//   autosave: { id:'current', time, json }
//   points  : { id, name, time, parts, comps, json }
const DB = 'robotttukttak';
const LS_AUTO = 'robotttukttak:autosave';
const LS_POINTS = 'robotttukttak:points';

function req(r) { return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error || new Error('저장소 오류')); }); }
function withTimeout(promise, ms) { return Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('시간 초과')), ms))]); }

async function openIdb() {
  if (typeof indexedDB === 'undefined' || !indexedDB) throw new Error('IndexedDB 없음');
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains('autosave')) db.createObjectStore('autosave', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('points')) db.createObjectStore('points', { keyPath: 'id' });
  };
  const db = await withTimeout(new Promise((ok, no) => { open.onsuccess = () => ok(open.result); open.onerror = () => no(open.error); open.onblocked = () => no(new Error('막힘')); }), 2500);
  const tx = (name, mode) => db.transaction(name, mode).objectStore(name);
  const done = (store) => new Promise((ok, no) => { store.transaction.oncomplete = () => ok(true); store.transaction.onerror = () => no(store.transaction.error); store.transaction.onabort = () => no(store.transaction.error || new Error('저장이 취소됐어요')); });
  await req(tx('autosave', 'readonly').get('current'));   // 실제로 읽을 수 있는지 한 번 확인
  return {
    kind: 'idb',
    async getAuto() { return (await req(tx('autosave', 'readonly').get('current'))) || null; },
    async setAuto(rec) { const s = tx('autosave', 'readwrite'); s.put({ ...rec, id: 'current' }); return done(s); },
    async listPoints() { return (await req(tx('points', 'readonly').getAll())) || []; },
    async putPoint(rec) { const s = tx('points', 'readwrite'); s.put(rec); return done(s); },
    async deletePoint(id) { const s = tx('points', 'readwrite'); s.delete(id); return done(s); },
  };
}

function openLocal() {
  const ls = window.localStorage;
  const probe = 'robotttukttak:probe'; ls.setItem(probe, '1'); ls.removeItem(probe);   // 막혀 있으면 여기서 오류
  const readPoints = () => { try { return JSON.parse(ls.getItem(LS_POINTS) || '[]') || []; } catch { return []; } };
  return {
    kind: 'local',
    async getAuto() { try { return JSON.parse(ls.getItem(LS_AUTO) || 'null'); } catch { return null; } },
    async setAuto(rec) { ls.setItem(LS_AUTO, JSON.stringify({ ...rec, id: 'current' })); return true; },
    async listPoints() { return readPoints(); },
    async putPoint(rec) { const list = readPoints().filter((p) => p.id !== rec.id); list.push(rec); ls.setItem(LS_POINTS, JSON.stringify(list)); return true; },
    async deletePoint(id) { ls.setItem(LS_POINTS, JSON.stringify(readPoints().filter((p) => p.id !== id))); return true; },
  };
}

function openMemory() {
  let auto = null; const points = new Map();
  return {
    kind: 'memory',
    async getAuto() { return auto; },
    async setAuto(rec) { auto = { ...rec, id: 'current' }; return true; },
    async listPoints() { return [...points.values()]; },
    async putPoint(rec) { points.set(rec.id, rec); return true; },
    async deletePoint(id) { points.delete(id); return true; },
  };
}

/** 쓸 수 있는 가장 좋은 창고를 연다. opts.force: 'local' | 'memory' (시험용) */
export async function openStorage(opts = {}) {
  if (opts.force === 'memory') return openMemory();
  if (opts.force !== 'local') { try { return await openIdb(); } catch (e) { console.warn('[saving] IndexedDB 를 쓸 수 없어서 다른 방법으로 저장해요.', e?.message || e); } }
  try { return openLocal(); } catch (e) { console.warn('[saving] localStorage 도 쓸 수 없어요.', e?.message || e); }
  return openMemory();
}

/** 작은 설정값(다시 보지 않기 등). 막혀 있으면 조용히 메모리로. */
const memFlags = new Map();
export const flags = {
  get(key) { try { const v = window.localStorage.getItem(`robotttukttak:${key}`); return v == null ? (memFlags.get(key) ?? null) : v; } catch { return memFlags.get(key) ?? null; } },
  set(key, value) { memFlags.set(key, String(value)); try { window.localStorage.setItem(`robotttukttak:${key}`, String(value)); } catch { /* 막혀 있으면 이번 방문 동안만 기억 */ } },
  remove(key) { memFlags.delete(key); try { window.localStorage.removeItem(`robotttukttak:${key}`); } catch { /* 무시 */ } },
};
