// 전선으로 이어진 핀들을 "넷(net)"으로 묶는다. 누가 누구와 연결됐는지는 전부 여기서 묻는다.
import { CATALOG } from './catalog.js';

const key = (comp, pin) => `${comp}:${pin}`;
function build(project, withThrough) {
  const parent = new Map();
  const find = (a) => { let r = a; while (parent.get(r) !== r) r = parent.get(r); let c = a; while (parent.get(c) !== r) { const n = parent.get(c); parent.set(c, r); c = n; } return r; };
  const add = (a) => { if (!parent.has(a)) parent.set(a, a); };
  const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const c of Object.values(project.components)) {
    const def = CATALOG[c.type]; if (!def) continue;
    for (const p of def.pins) add(key(c.id, p.name));
    for (const tie of def.ties || []) for (let i = 1; i < tie.length; i++) union(key(c.id, tie[0]), key(c.id, tie[i]));
    if (withThrough && def.through) union(key(c.id, def.pins[0].name), key(c.id, def.pins[1].name));
  }
  for (const w of Object.values(project.wires)) {
    if (!project.components[w.a.comp] || !project.components[w.b.comp]) continue;
    union(key(w.a.comp, w.a.pin), key(w.b.comp, w.b.pin));
  }
  const groups = new Map();
  for (const k of parent.keys()) { const r = find(k); if (!groups.has(r)) groups.set(r, []); const i = k.indexOf(':'); groups.get(r).push({ comp: k.slice(0, i), pin: k.slice(i + 1) }); }
  return { find: (k) => (parent.has(k) ? find(k) : null), groups };
}

export function makeNetlist(project) {
  const sig = build(project, true);   // 저항을 지나간 것으로 보는 신호용
  const raw = build(project, false);  // 전선 그대로(배선 검사용)
  const unoId = Object.values(project.components).find((c) => c.type === 'uno')?.id;
  const pick = (g) => (g === 'raw' ? raw : sig);
  const nl = {
    /** 넷 번호(문자열). 연결 정보가 없으면 null */
    netOf(comp, pin, g) { return pick(g).find(key(comp, pin)); },
    /** 그 넷에 있는 모든 핀 [{comp,pin}] (자기 자신 포함) */
    members(comp, pin, g) { const G = pick(g); const r = G.find(key(comp, pin)); return r ? G.groups.get(r) : []; },
    /** 자기 자신을 뺀, 같은 넷의 다른 핀들 */
    peers(comp, pin, g) { return nl.members(comp, pin, g).filter((m) => !(m.comp === comp && m.pin === pin)); },
    connected(a, b, g) { const G = pick(g); const ra = G.find(key(a.comp, a.pin)); return !!ra && ra === G.find(key(b.comp, b.pin)); },
    /** 이 핀이 닿아 있는 UNO 핀 이름들. 예: ['D7'] 또는 ['5V'] 또는 [] */
    unoPins(comp, pin, g) { return nl.members(comp, pin, g).filter((m) => m.comp === unoId && !(comp === unoId && m.pin === pin)).map((m) => m.pin === 'GND2' ? 'GND' : m.pin); },
    /** 닿아 있는 UNO의 신호 핀(D0~D13, A0~A5) 하나. 없으면 null */
    arduinoPin(comp, pin, g) { return nl.unoPins(comp, pin, g).find((p) => /^[DA]\d+$/.test(p)) || null; },
    /** 이 핀이 전원에 묶였는지: 'vcc'(5V/3V3), 'gnd', 또는 null */
    rail(comp, pin, g) { const u = nl.unoPins(comp, pin, g); if (u.includes('GND')) return 'gnd'; if (u.includes('5V') || u.includes('3V3')) return 'vcc'; return null; },
    /** UNO 핀 → 거기에 연결된 다른 부품 핀들 */
    onUnoPin(unoPin, g) { return unoId ? nl.peers(unoId, unoPin, g).filter((m) => m.comp !== unoId) : []; },
    unoId,
  };
  return nl;
}
