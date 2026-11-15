// 배선 규칙: 어느 핀을 어디에 이어야 하는지(자동 배선·추천)와 배선 검사. 화면과 상관없는 계산만 한다.
import { CATALOG, PWM_PINS } from '../../core/catalog.js';
import { makeNetlist } from '../../core/netlist.js';

const PLAIN = ['D2', 'D4', 'D7', 'D8', 'D12', 'D13'];
const SPARE = ['A0', 'A1', 'A2', 'A3'];                      // 숫자 핀이 모자라면 아날로그 핀도 숫자 핀처럼 쓴다
const DIGITAL = [...PLAIN, ...PWM_PINS, ...SPARE];           // 보통 신호: 세기 조절 핀은 아껴 둔다
const DIGITAL_PWM = [...PWM_PINS, ...PLAIN, ...SPARE];       // 서보·ENA/ENB: 세기 조절(~) 핀 먼저
const ANALOG_TYPES = new Set(['line', 'ldr']);
const SIDES = [['OUT1', 'OUT2'], ['OUT3', 'OUT4']];

// ---- 말 다듬기 ----
/** 받침에 맞는 조사. josa('모터 1', '은/는') → '은' */
export function josa(word, pair) {
  const [a, b] = pair.split('/'); const ch = String(word).replace(/[\s」)'"]+$/, '').slice(-1);
  let batchim = false;
  if (ch >= '가' && ch <= '힣') batchim = (ch.charCodeAt(0) - 0xac00) % 28 !== 0;
  else if (/\d/.test(ch)) batchim = '013678'.includes(ch);
  else if (/[a-z]/i.test(ch)) batchim = /[lmnr]/i.test(ch);
  if (pair === '으로/로' && ((ch >= '가' && ch <= '힣' && (ch.charCodeAt(0) - 0xac00) % 28 === 8) || ch === '1' || ch === '7' || ch === '8')) return b;   // ㄹ 받침
  return batchim ? a : b;
}
const nm = (p, id) => p.components[id]?.name || '부품';
const Q = (p, id, pair) => `「${nm(p, id)}」${pair ? josa(nm(p, id), pair) : ''}`;
const unoIdOf = (p) => Object.values(p.components).find((c) => c.type === 'uno')?.id || 'uno';
/** 'UNO 의 D7' / '배터리 1 의 P' 처럼 핀을 부르는 말 */
export function pinName(p, comp, pin) {
  const c = p.components[comp]; if (!c) return pin;
  if (c.type === 'uno') return `UNO 의 ${pin === 'GND2' ? 'GND' : pin === '3V3' ? '3.3V' : pin}`;
  return `${c.name} 의 ${pin}`;
}

// ---- 전선 세기 ----
function wireCounts(p) { const m = new Map(); const inc = (k) => m.set(k, (m.get(k) || 0) + 1); for (const w of Object.values(p.wires)) { if (!p.components[w.a.comp] || !p.components[w.b.comp]) continue; inc(`${w.a.comp}:${w.a.pin}`); inc(`${w.b.comp}:${w.b.pin}`); } return m; }
const cnt = (W, comp, pin) => W.get(`${comp}:${pin}`) || 0;
export function hasWireBetween(p, a, b) {
  return Object.values(p.wires).some((w) => (w.a.comp === a.comp && w.a.pin === a.pin && w.b.comp === b.comp && w.b.pin === b.pin) || (w.a.comp === b.comp && w.a.pin === b.pin && w.b.comp === a.comp && w.b.pin === a.pin));
}

// ---- 이 핀은 어디에 이어야 하나 ----
/** 핀 하나가 "바라는 연결" 목록. want = {opts:[{comp,pin}], free(빈 핀이어야 함), say(쉬운 말), via?('resistor'), missing?(없어서 못 하는 까닭)} */
export function wantsFor(p, c, pin) {
  const def = CATALOG[c?.type]; const pd = def?.pins.find((x) => x.name === pin); if (!pd || c.type === 'uno') return [];
  const uno = unoIdOf(p); const U = (...pins) => pins.map((x) => ({ comp: uno, pin: x }));
  const of = (t) => Object.values(p.components).filter((x) => x.type === t);
  const nl = makeNetlist(p); const W = wireCounts(p);
  const V5 = { opts: U('5V'), free: false, say: 'UNO 의 5V' };
  const G = { opts: U('GND', 'GND2'), free: false, say: 'UNO 의 GND' };
  const D = (pwm) => ({ opts: U(...(pwm ? DIGITAL_PWM : DIGITAL)), free: true, say: pwm ? 'UNO 의 물결(~) 표시 숫자 핀 중 빈 곳' : 'UNO 의 숫자 핀(2~13번) 중 빈 곳' });
  const t = c.type;
  if (t === 'resistor') return [];
  if (t === 'battery') {
    const drivers = of('l298n');
    if (!drivers.length) return [pin === 'P' ? { opts: U('VIN'), free: false, say: 'UNO 의 VIN (모터 드라이버가 있으면 드라이버의 12V)' } : G];
    const mine = drivers.find((d) => nl.connected({ comp: c.id, pin: 'P' }, { comp: d.id, pin: '12V' }) || (cnt(W, c.id, 'N') && nl.connected({ comp: c.id, pin: 'N' }, { comp: d.id, pin: 'GND' })))
      || drivers.find((d) => !cnt(W, d.id, '12V')) || drivers[0];
    return [pin === 'P' ? { opts: [{ comp: mine.id, pin: '12V' }], free: false, say: `${mine.name} 의 12V` } : { opts: [{ comp: mine.id, pin: 'GND' }], free: false, say: `${mine.name} 의 GND` }];
  }
  if (t === 'l298n') {
    if (pin === '5V') return [];
    if (pin === '12V' || pin === 'GND') {
      const bats = of('battery'); const bp = pin === '12V' ? 'P' : 'N';
      const bat = bats.find((b) => nl.connected({ comp: c.id, pin: '12V' }, { comp: b.id, pin: 'P' })) || bats.find((b) => !cnt(W, b.id, 'P')) || bats[0];
      const toBat = bat ? { opts: [{ comp: bat.id, pin: bp }], free: false, say: `${bat.name} 의 ${bp === 'P' ? '+ (P)' : '− (N)'}` } : { opts: [], free: false, say: '배터리', missing: '배터리가 없어요. 왼쪽 「전원」에서 배터리를 꺼낸 뒤 다시 눌러 주세요.' };
      return pin === '12V' ? [toBat] : [toBat, G];
    }
    if (/^OUT/.test(pin)) return [];
    return [D(pin === 'ENA' || pin === 'ENB')];
  }
  if (t === 'dcmotor') {
    const drivers = of('l298n');
    if (!drivers.length) return [{ opts: [], free: true, say: '모터 드라이버의 OUT', missing: '모터 드라이버가 없어요. 왼쪽 「움직임」에서 모터 드라이버를 꺼낸 뒤 다시 눌러 주세요.' }];
    const other = pin === 'M1' ? 'M2' : 'M1';
    const at = nl.peers(c.id, other).find((m) => p.components[m.comp]?.type === 'l298n' && /^OUT[1-4]$/.test(m.pin));
    if (at) { const side = SIDES.find((s) => s.includes(at.pin)); const partner = side.find((x) => x !== at.pin); return [{ opts: [{ comp: at.comp, pin: partner }], free: true, say: `${nm(p, at.comp)} 의 ${partner}` }]; }
    const opts = []; for (const d of drivers) for (const s of SIDES) if (!cnt(W, d.id, s[0]) && !cnt(W, d.id, s[1])) opts.push({ comp: d.id, pin: s[pin === 'M1' ? 0 : 1] });
    return [{ opts, free: true, say: '모터 드라이버의 빈 OUT (OUT1·OUT2 또는 OUT3·OUT4)', missing: opts.length ? null : '모터 드라이버에 빈 OUT 자리가 없어요. 드라이버 하나에 모터 두 개까지 달 수 있어요.' }];
  }
  if (t === 'led' && pin === 'A') return [{ ...D(false), via: 'resistor', say: '저항을 거쳐서 UNO 의 숫자 핀' }];
  if (def.i2c && pin === 'SDA') return [{ opts: U('A4'), free: false, say: 'UNO 의 A4' }];
  if (def.i2c && pin === 'SCL') return [{ opts: U('A5'), free: false, say: 'UNO 의 A5' }];
  if (ANALOG_TYPES.has(t) && pd.role === 'signal') {
    const i2c = Object.values(p.components).some((x) => CATALOG[x.type]?.i2c);
    return [{ opts: U('A0', 'A1', 'A2', 'A3', ...(i2c ? [] : ['A4', 'A5']), ...PLAIN, ...PWM_PINS), free: true, say: 'UNO 의 아날로그 핀(A0~A3) 중 빈 곳' }];
  }
  if (pd.role === 'vcc') return [V5];
  if (pd.role === 'gnd') return [G];
  if (t === 'button' && pin === 'B') return [G];
  if (pd.role === 'signal') return [D(t === 'servo')];
  return [];
}
/** 손으로 전선을 이을 때 "여기에 이으면 좋아요" 표시할 핀들 */
export function recommendFor(p, start) {
  const W = wireCounts(p); const out = []; const seen = new Set();
  const push = (o) => { const k = `${o.comp}:${o.pin}`; if (!seen.has(k) && !(o.comp === start.comp && o.pin === start.pin)) { seen.add(k); out.push(o); } };
  const c = p.components[start.comp]; if (!c) return out;
  for (const w of wantsFor(p, c, start.pin)) {
    const opts = w.free ? w.opts.filter((o) => !cnt(W, o.comp, o.pin)) : w.opts;
    if (w.via === 'resistor') Object.values(p.components).filter((x) => x.type === 'resistor' && !cnt(W, x.id, 'A') && !cnt(W, x.id, 'B')).forEach((x) => push({ comp: x.id, pin: 'A' }));
    opts.slice(0, w.free ? 6 : 4).forEach(push);
  }
  if (c.type === 'uno' || c.type === 'l298n' || c.type === 'battery' || c.type === 'resistor') {
    for (const x of Object.values(p.components)) {
      if (x.id === c.id || !CATALOG[x.type]) continue;
      for (const pd of CATALOG[x.type].pins) {
        if (cnt(W, x.id, pd.name)) continue;
        if (c.type === 'resistor') { if (x.type === 'led' && pd.name === 'A') push({ comp: x.id, pin: 'A' }); continue; }
        if (wantsFor(p, x, pd.name).some((w) => w.opts.some((o) => o.comp === start.comp && o.pin === start.pin))) push({ comp: x.id, pin: pd.name });
      }
    }
    if (c.type === 'resistor') for (const o of DIGITAL.slice(0, 6)) if (!cnt(W, unoIdOf(p), o)) push({ comp: unoIdOf(p), pin: o });
  }
  return out;
}
/** 이 두 핀을 이으면 위험한가? 위험하면 까닭(문장), 아니면 null */
export function pairWarning(p, a, b) {
  const nl = makeNetlist(p); const ca = p.components[a.comp], cb = p.components[b.comp]; if (!ca || !cb) return null;
  const railOf = (x) => { const c = p.components[x.comp]; if (c.type === 'uno') return x.pin === 'GND' || x.pin === 'GND2' ? 'gnd' : x.pin === '5V' || x.pin === '3V3' ? 'vcc' : null; return nl.rail(x.comp, x.pin, 'raw'); };
  const ra = railOf(a), rb = railOf(b);
  if (ra && rb && ra !== rb) return '잠깐! 5V 와 GND 가 바로 이어져서 위험해요.';
  const role = (x) => CATALOG[p.components[x.comp].type]?.pins.find((q) => q.name === x.pin)?.role;
  for (const [x, rail] of [[a, rb], [b, ra]]) {
    const c = p.components[x.comp]; if (c.type === 'uno' || c.type === 'l298n' || c.type === 'battery') continue;
    if (role(x) === 'vcc' && rail === 'gnd') return '잠깐! 전원(+) 핀을 GND 에 이으면 거꾸로예요.';
    if (role(x) === 'gnd' && rail === 'vcc') return '잠깐! GND(−) 핀을 5V 에 이으면 거꾸로예요.';
  }
  const isBatP = (x) => p.components[x.comp].type === 'battery' && x.pin === 'P';
  if ((isBatP(a) && rb === 'vcc') || (isBatP(b) && ra === 'vcc')) return '잠깐! 배터리 + 는 5V 가 아니라 모터 드라이버의 12V 에 이어요.';
  return null;
}

// ---- 자동 배선 ----
/** 프로젝트 p 를 직접 고쳐서 ids 부품의 빈 핀을 규칙대로 잇는다. → {count, notes[]}.  h = {uid, addResistor(p, ledComp) → id} */
export function autoWireInto(p, ids, h) {
  let count = 0; const notes = [];
  const note = (s) => { if (s && !notes.includes(s)) notes.push(s); };
  const addWire = (a, b) => { if (hasWireBetween(p, a, b)) return; const id = h.uid('w'); p.wires[id] = { id, a: { ...a }, b: { ...b }, color: null }; count++; };
  const order = (c) => (c.type === 'l298n' ? 0 : c.type === 'battery' ? 1 : c.type === 'dcmotor' ? 2 : 3);
  const list = ids.map((id) => p.components[id]).filter((c) => c && CATALOG[c.type] && c.type !== 'uno').sort((a, b) => order(a) - order(b));
  for (const c of list) {
    for (const pd of CATALOG[c.type].pins) {
      const me = { comp: c.id, pin: pd.name };
      const wants = wantsFor(p, c, pd.name); if (!wants.length) continue;
      const wired = cnt(wireCounts(p), c.id, pd.name) > 0;
      if (wired && wants.length < 2) continue;                       // 이미 연결된 핀은 건드리지 않는다
      for (const w of wants) {
        if (!w.opts.length) { note(w.missing); continue; }
        const nl = makeNetlist(p); const W = wireCounts(p);
        if (w.opts.some((o) => nl.connected(me, o))) continue;         // 벌써 닿아 있다
        const target = w.free ? w.opts.find((o) => !cnt(W, o.comp, o.pin)) : [...w.opts].sort((x, y) => cnt(W, x.comp, x.pin) - cnt(W, y.comp, y.pin))[0];
        if (!target) { note(w.missing || `UNO 에 남은 핀이 없어서 ${Q(p, c.id)}의 ${pd.name} 핀은 잇지 못했어요.`); continue; }
        if (w.via === 'resistor') {
          const spare = Object.values(p.components).find((x) => x.type === 'resistor' && !cnt(W, x.id, 'A') && !cnt(W, x.id, 'B'));
          const rid = spare ? spare.id : h.addResistor(p, c);
          addWire(me, { comp: rid, pin: 'A' }); addWire({ comp: rid, pin: 'B' }, target);
        } else addWire(me, target);
      }
    }
    if (c.type === 'servo' && !Object.values(p.components).some((x) => x.type === 'battery')) note('서보 모터는 배터리가 있어야 움직여요. 왼쪽 「전원」에서 배터리를 꺼내 주세요.');
    if (c.type === 'resistor' && !cnt(wireCounts(p), c.id, 'A') && !cnt(wireCounts(p), c.id, 'B')) note('저항은 LED 를 「자동으로 연결」하면 함께 이어져요.');
  }
  return { count, notes };
}

// ---- 배선 검사 ----
const ORDER = { error: 0, warn: 1, info: 2 };
/** 배선 검사. → [{level:'error'|'warn'|'info', code, message, comps:[id], pins:[{comp,pin}]}] */
export function check(p) {
  const nl = makeNetlist(p); const W = wireCounts(p); const out = [];
  const uno = nl.unoId; const comps = Object.values(p.components).filter((c) => CATALOG[c.type]);
  const of = (t) => comps.filter((c) => c.type === t);
  const has = (c, pin) => cnt(W, c.id || c, pin) > 0;
  const add = (level, code, message, cs, pins) => out.push({ level, code, message, comps: [...new Set(cs)], pins: pins || [] });
  const P = (c, pin) => ({ comp: c.id, pin });
  const bats = of('battery'), drivers = of('l298n'), motors = [...of('dcmotor'), ...of('servo')];

  // 5V 와 GND 가 바로 이어짐
  const shorted = new Set();
  if (uno) for (const v of ['5V', '3V3']) {
    if (!nl.connected({ comp: uno, pin: v }, { comp: uno, pin: 'GND' }, 'raw')) continue;
    const mem = nl.members(uno, v, 'raw'); mem.forEach((m) => shorted.add(`${m.comp}:${m.pin}`));
    add('error', 'short', `${v === '5V' ? '5V' : '3.3V'} 와 GND 가 전선으로 바로 이어져 있어요. 진짜 로봇이라면 아두이노가 고장 나요. 둘을 잇는 전선을 찾아서 지워 주세요.`, mem.map((m) => m.comp), mem.filter((m) => has(m.comp, m.pin)));
  }
  for (const b of bats) {
    if (nl.connected(P(b, 'P'), P(b, 'N'), 'raw')) add('error', 'short', `${Q(p, b.id)}의 + 와 − 가 전선으로 바로 이어져 있어요. 진짜 배터리라면 뜨거워져서 위험해요. 둘을 잇는 전선을 지워 주세요.`, [b.id], [P(b, 'P'), P(b, 'N')]);
    else if (nl.rail(b.id, 'P', 'raw') === 'vcc') add('error', 'bat-5v', `${Q(p, b.id)}의 + 가 UNO 의 5V 에 이어져 있어요. 배터리 + 는 모터 드라이버의 12V 에 이어 주세요.`, [b.id], [P(b, 'P')]);
  }
  const inShort = (c, pin) => shorted.has(`${c.id}:${pin}`);

  // 모터와 배터리
  if (!bats.length && (motors.length || drivers.some((d) => has(d, '12V') || has(d, 'GND') || SIDES.flat().some((o) => has(d, o))))) {
    add('error', 'no-battery', '모터가 있는데 배터리가 없어요. 배터리가 없으면 모터가 돌지 않아요. 왼쪽 「전원」에서 배터리를 꺼내 연결해 주세요.', [...motors, ...drivers].map((c) => c.id));
  } else if (of('servo').length && !bats.some((b) => has(b, 'P') && has(b, 'N'))) {
    add('error', 'servo-battery', '서보 모터는 배터리가 연결돼 있어야 움직여요. 배터리의 + 와 − 를 모두 이어 주세요.', [...of('servo'), ...bats].map((c) => c.id), bats.flatMap((b) => [P(b, 'P'), P(b, 'N')]));
  }

  for (const c of comps) {
    if (c.id === uno) continue;
    const def = CATALOG[c.type]; const me = Q(p, c.id);
    const wiredPins = def.pins.filter((pd) => has(c, pd.name));
    if (!wiredPins.length) {
      const how = c.type === 'resistor' ? 'LED 의 긴 다리(A)와 UNO 의 숫자 핀 사이에 끼워 주세요.' : '부품을 누르고 위쪽의 「자동으로 연결」을 눌러 보세요.';
      add('info', 'unwired', `${Q(p, c.id, '은/는')} 아직 전선이 하나도 없어요. ${how}`, [c.id]); continue;
    }
    if (c.type === 'resistor') { if (wiredPins.length === 1) add('warn', 'resistor-half', `${me}의 한쪽 다리만 이어져 있어요. 반대쪽 다리도 이어야 전기가 지나가요.`, [c.id], [P(c, has(c, 'A') ? 'B' : 'A')]); continue; }

    if (c.type === 'battery') {
      for (const [pin, word, where] of [['P', '+', '모터 드라이버의 12V'], ['N', '−', '모터 드라이버의 GND']]) if (!has(c, pin)) add('error', 'power-open', `${me}의 ${word} (${pin}) 가 아무 데도 이어지지 않았어요. ${where} 에 이어 주세요.`, [c.id], [P(c, pin)]);
      continue;
    }
    if (c.type === 'dcmotor') {
      const direct = ['M1', 'M2'].filter((m) => nl.unoPins(c.id, m).length);
      if (direct.length) { add('error', 'motor-direct', `${Q(p, c.id, '이/가')} UNO 에 바로 이어져 있어요. 아두이노 핀은 힘이 약해서 모터를 못 돌려요. 모터 선은 모터 드라이버의 OUT 에 이어 주세요.`, [c.id], direct.map((m) => P(c, m))); continue; }
      const at = ['M1', 'M2'].map((m) => nl.peers(c.id, m).find((x) => p.components[x.comp]?.type === 'l298n' && /^OUT[1-4]$/.test(x.pin)) || null);
      const open = ['M1', 'M2'].filter((m, i) => !at[i]);
      if (open.length) add('error', 'motor-open', `${me}의 ${open.join(', ')} 선이 모터 드라이버의 OUT 에 닿지 않았어요. 두 선을 OUT1·OUT2 (또는 OUT3·OUT4) 에 하나씩 이어 주세요.`, [c.id], open.map((m) => P(c, m)));
      else if (at[0].comp !== at[1].comp || SIDES.findIndex((s) => s.includes(at[0].pin)) !== SIDES.findIndex((s) => s.includes(at[1].pin)) || at[0].pin === at[1].pin) add('error', 'motor-side', `${me}의 두 선이 서로 다른 쪽에 이어져 있어요. 모터 하나는 OUT1·OUT2 끼리, 또는 OUT3·OUT4 끼리 이어야 돌아요.`, [c.id], [P(c, 'M1'), P(c, 'M2')]);
      continue;
    }
    if (c.type === 'l298n') {
      if (bats.length) {
        if (!bats.some((b) => nl.connected(P(c, '12V'), P(b, 'P')))) add('error', 'driver-battery', `${me}의 12V 가 배터리 + 에 이어지지 않았어요. 배터리의 힘이 들어와야 모터가 돌아요.`, [c.id], [P(c, '12V')]);
        if (!bats.some((b) => nl.connected(P(c, 'GND'), P(b, 'N')))) add('error', 'driver-battery', `${me}의 GND 가 배터리 − 에 이어지지 않았어요. 배터리 − 를 드라이버의 GND 에 이어 주세요.`, [c.id], [P(c, 'GND')]);
      }
      if (nl.rail(c.id, 'GND') !== 'gnd' && !inShort(c, 'GND')) add('error', 'driver-gnd', `${me}의 GND 를 UNO 의 GND 에도 이어 주세요. GND 끼리 이어져야 아두이노의 신호가 드라이버에 통해요.`, [c.id], [P(c, 'GND')]);
      SIDES.forEach((s, i) => {
        if (!s.some((o) => has(c, o))) return;
        const ins = i === 0 ? ['IN1', 'IN2'] : ['IN3', 'IN4'];
        const open = ins.filter((x) => !nl.arduinoPin(c.id, x));
        if (open.length) add('error', 'signal-open', `${me}의 ${open.join(', ')} 핀이 UNO 에 닿지 않아서 모터를 어느 쪽으로 돌릴지 알려 줄 수 없어요. UNO 의 숫자 핀에 이어 주세요.`, [c.id], open.map((x) => P(c, x)));
      });
      continue;
    }
    if (c.type === 'button') {
      const sig = ['A', 'B'].filter((x) => nl.arduinoPin(c.id, x)); const rail = ['A', 'B'].filter((x) => nl.rail(c.id, x));
      if (!sig.length) add('error', 'signal-open', `${me}의 한쪽 다리가 UNO 의 숫자 핀에 닿지 않았어요. 한쪽은 숫자 핀(2~13번)에, 반대쪽은 GND 에 이어 주세요.`, [c.id], [P(c, 'A')]);
      else if (!rail.length) add('error', 'power-open', `${me}의 반대쪽 다리를 UNO 의 GND 에 이어 주세요. (코드에서는 pinMode 를 INPUT_PULLUP 으로 해요.)`, [c.id], [P(c, sig[0] === 'A' ? 'B' : 'A')]);
      continue;
    }
    // 보통 부품: 전원 핀 / 신호 핀
    for (const pd of def.pins) {
      const pin = pd.name; const here = [P(c, pin)]; const rail = nl.rail(c.id, pin);
      if (pd.role === 'vcc') {
        if (!has(c, pin)) add('error', 'power-open', `${me}의 ${pin} 핀이 비어 있어요. UNO 의 5V 에 이어야 부품에 전기가 들어와요.`, [c.id], here);
        else if (rail === 'gnd') { if (!inShort(c, pin)) add('error', 'power-swap', `${me}의 ${pin} 핀이 GND 에 이어져 있어요. 거꾸로예요! UNO 의 5V 로 옮겨 주세요.`, [c.id], here); }
        else if (rail !== 'vcc') add('error', 'power-open', `${me}의 ${pin} 핀이 UNO 의 5V 에 닿지 않았어요. 5V 에 이어 주세요.`, [c.id], here);
      } else if (pd.role === 'gnd') {
        const leg = c.type === 'led' ? '짧은 다리(K)' : c.type === 'buzzer' ? '− 다리(N)' : `${pin} 핀`;
        if (!has(c, pin)) add('error', 'power-open', `${me}의 ${leg}${c.type === 'led' || c.type === 'buzzer' ? '가' : '이'} 비어 있어요. UNO 의 GND 에 이어 주세요.`, [c.id], here);
        else if (rail === 'vcc') { if (!inShort(c, pin)) add('error', 'power-swap', `${me}의 ${leg}${c.type === 'led' || c.type === 'buzzer' ? '가' : '이'} 5V 에 이어져 있어요. 거꾸로예요! UNO 의 GND 로 옮겨 주세요.`, [c.id], here); }
        else if (rail !== 'gnd') add('error', 'power-open', `${me}의 ${leg}${c.type === 'led' || c.type === 'buzzer' ? '가' : '이'} UNO 의 GND 에 닿지 않았어요. GND 에 이어 주세요.`, [c.id], here);
      } else if (pd.role === 'signal') {
        const ap = nl.arduinoPin(c.id, pin);
        if (def.i2c && (pin === 'SDA' || pin === 'SCL')) {
          const need = pin === 'SDA' ? 'A4' : 'A5';
          if (nl.unoPins(c.id, pin).includes(need)) continue;
          if (!has(c, pin)) add('error', 'signal-open', `${me}의 ${pin} 핀이 비어 있어요. UNO 의 ${need} 에 이어 주세요.`, [c.id], here);
          else add('error', 'i2c', `${me}의 ${pin} 핀이 ${ap ? `UNO 의 ${ap}` : '엉뚱한 곳'}에 이어져 있어요. 이 부품은 SDA 는 A4, SCL 은 A5 에 이어야만 통해요.`, [c.id], here);
          continue;
        }
        const what = c.type === 'led' ? '긴 다리(A)가' : c.type === 'buzzer' ? '+ 다리(P)가' : `${pin} 핀(${pd.label})이`;
        if (ap) {
          if (ANALOG_TYPES.has(c.type) && ap[0] === 'D') add('info', 'analog', `${me}의 ${pin} 핀이 숫자 핀 ${ap} 에 있어요. 밝기를 숫자(0~1023)로 읽으려면 A0~A5 중 하나로 옮겨 주세요.`, [c.id], here);
          continue;
        }
        if (rail && !inShort(c, pin)) { if (!(rail === 'vcc' && (c.type === 'led' || c.type === 'buzzer'))) add('error', 'signal-rail', `${me}의 ${what} ${rail === 'vcc' ? '5V' : 'GND'} 에 이어져 있어요. 신호 핀은 UNO 의 숫자 핀에 이어야 코드로 다룰 수 있어요.`, [c.id], here); }
        else if (!rail) add('error', 'signal-open', `${me}의 ${what} UNO 에 닿지 않았어요. ${ANALOG_TYPES.has(c.type) ? 'UNO 의 A0~A3 중 빈 핀' : 'UNO 의 숫자 핀(2~13번) 중 빈 핀'}에 이어 주세요.`, [c.id], here);
      }
    }
    // LED 에 저항 없음
    if (c.type === 'led' && has(c, 'A') && has(c, 'K')) {
      const viaR = ['A', 'K'].some((x) => nl.members(c.id, x, 'raw').some((m) => p.components[m.comp]?.type === 'resistor'));
      if (!viaR && (nl.arduinoPin(c.id, 'A') || nl.rail(c.id, 'A'))) add('warn', 'led-resistor', `${me}에 저항이 없어요. 여기서는 켜지지만 실제로는 LED 가 고장 날 수 있어요. LED 와 UNO 사이에 저항을 끼워 주세요.`, [c.id], [P(c, 'A')]);
    }
  }

  // 한 UNO 핀에 신호 부품 둘 이상, D0·D1
  if (uno) {
    for (const up of CATALOG.uno.pins) {
      if (!/^[DA]\d+$/.test(up.name)) continue;
      const mem = nl.onUnoPin(up.name).filter((m) => { const c = p.components[m.comp]; if (!c || c.type === 'resistor') return false; const pd = CATALOG[c.type]?.pins.find((x) => x.name === m.pin); if (pd?.role !== 'signal') return false; return !((up.name === 'A4' && m.pin === 'SDA') || (up.name === 'A5' && m.pin === 'SCL')); });
      const ids = [...new Set(mem.map((m) => m.comp))];
      if (ids.length >= 2) {
        const outOnly = ids.every((id) => ['led', 'buzzer'].includes(p.components[id].type));
        const names = ids.map((id) => `「${nm(p, id)}」`).join(', ');
        add(outOnly ? 'warn' : 'error', 'pin-shared', `UNO 의 ${up.name} 핀 하나에 ${names}${josa(nm(p, ids[ids.length - 1]), '이/가')} 함께 이어져 있어요. ${outOnly ? '같이 켜지고 같이 꺼져요. 따로 다루려면' : '신호가 섞여서 제대로 읽을 수 없어요.'} 하나를 다른 빈 핀으로 옮겨 주세요.`, ids, [...mem, { comp: uno, pin: up.name }]);
      }
    }
    const serial = ['D0', 'D1'].filter((x) => cnt(W, uno, x));
    if (serial.length) add('warn', 'serial-pins', `UNO 의 ${serial.join('·')} 핀을 쓰고 있어요. 0번과 1번은 컴퓨터와 이야기(시리얼)할 때 쓰는 핀이라, 2~13번으로 옮기는 게 좋아요.`, [uno], serial.map((x) => ({ comp: uno, pin: x })));
  }
  return out.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}
