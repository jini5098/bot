// 알림 통로(이벤트 버스). 모든 조각은 여기로만 소식을 주고받는다.
const map = new Map();
export const bus = {
  on(evt, fn) { if (!map.has(evt)) map.set(evt, new Set()); map.get(evt).add(fn); return () => map.get(evt)?.delete(fn); },
  off(evt, fn) { map.get(evt)?.delete(fn); },
  emit(evt, data) {
    const set = map.get(evt); if (!set) return;
    for (const fn of [...set]) { try { fn(data); } catch (e) { console.error(`[bus] "${evt}" 처리 중 오류`, e); } }
  },
};
