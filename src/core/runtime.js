// 실행(시뮬레이션) 뼈대: 시계 하나, 가상 핀 보드, 부품 동작·코드 실행기·물리를 한 박자에 맞춰 돌린다.
import { bus } from './bus.js';
import { store } from './store.js';
import { keys } from './keys.js';
import { CATALOG, normPin, PWM_PINS } from './catalog.js';
import { makeNetlist } from './netlist.js';
import { viewport } from './viewport.js';
import { ui } from './ui.js';

const H = 1 / 60;                 // 한 걸음 = 1/60초 (시뮬레이션 시간)
const behaviorFactories = new Map();
let interpreterFactory = null;
let physics = null;
let interp = null;
let behaviors = new Map();        // compId → behavior
let ctxs = new Map();
let nl = null;
let acc = 0;
let warned = new Set();
const KEYMAP = { UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', SPACE: 'Space', ENTER: 'Enter' };

/** 물리 조각이 채우는 "세계에 묻기" 함수들. 기본값은 아무것도 없는 세계. */
export const sim = {
  /** 광선 쏘기. origin/dir 은 월드 좌표 배열(cm). opts {ground:false, robot:false}: 기본은 장애물만 맞는다.
   *  → {dist(cm), point:[3], kind:'obstacle'|'ground'|'robot', id, color:'#rrggbb'} | null */
  raycast(origin, dir, maxDist, opts) { return null; },
  /** 바닥 (x,z) 의 색. → {color:'#rrggbb', dark:0~1(1이 검정)} */
  floorAt(x, z) { return { color: '#f4efe6', dark: 0 }; },
  /** 그 위치의 밝기 0~1 */
  lightAt(pos) { return 0.6; },
  /** 관절 모터 명령. cmd: {type:'velocity', value:-1~1} (바퀴/DC: 최고 속도의 비율) | {type:'position', value:0~180} (서보 각도) | {type:'off'} */
  setMotor(jointId, cmd) {},
  /** 몸체의 기울기. → {pitch, roll, yaw (도), gyro:[x,y,z](도/초), accel:[x,y,z](g)} */
  bodyTilt(bodyId) { return { pitch: 0, roll: 0, yaw: 0, gyro: [0, 0, 0], accel: [0, 1, 0] }; },
};

function makeBoard() {
  const pins = {};
  for (const p of CATALOG.uno.pins) if (/^[DA]\d+$/.test(p.name)) pins[p.name] = { mode: null, level: 0, pwm: null, servo: null, tone: null };
  const need = (x) => { const n = normPin(x); if (!n) throw new Error(`없는 핀 번호예요: ${x}`); return n; };
  const board = {
    pins,
    get time() { return runtime.time; },
    pinMode(pin, mode) { const s = pins[need(pin)]; s.mode = mode === 1 || mode === 'OUTPUT' ? 'OUTPUT' : mode === 2 || mode === 'INPUT_PULLUP' ? 'INPUT_PULLUP' : 'INPUT'; if (s.mode !== 'OUTPUT') { s.pwm = null; } },
    digitalWrite(pin, v) { const s = pins[need(pin)]; s.level = v ? 1 : 0; s.pwm = null; if (s.mode !== 'OUTPUT') { if (s.mode === 'INPUT' && v) s.mode = 'INPUT_PULLUP'; } },
    analogWrite(pin, v) { const n = need(pin); const s = pins[n]; v = Math.max(0, Math.min(255, Math.round(v))); if (!PWM_PINS.includes(n)) { s.level = v >= 128 ? 1 : 0; s.pwm = null; warn(`${n} 핀은 세기 조절(analogWrite)이 안 되는 핀이에요. 3, 5, 6, 9, 10, 11번을 쓰세요.`); } else { s.pwm = v; s.level = v > 0 ? 1 : 0; } s.mode = 'OUTPUT'; },
    /** 그 UNO 핀이 내보내는 세기 0~1. 출력 핀이 아니면 null */
    outLevel(pin) { const s = pins[normPin(pin)]; if (!s || s.mode !== 'OUTPUT') return null; return s.pwm != null ? s.pwm / 255 : s.level; },
    /** 그 UNO 핀에 들어오는 세기 0~1 (연결된 부품이 내는 값) */
    inLevel(pin) {
      const n = need(pin); const s = pins[n];
      if (s.mode === 'OUTPUT') return s.pwm != null ? s.pwm / 255 : s.level;
      let best = null;
      for (const m of nl.onUnoPin(n)) { const v = deviceOut(m.comp, m.pin, 0); if (v != null && (best == null || v > best)) best = v; }
      if (best != null) return best;
      const rail = nl.rail(nl.unoId, n); if (rail === 'vcc') return 1; if (rail === 'gnd') return 0;
      return s.mode === 'INPUT_PULLUP' ? 1 : 0;
    },
    digitalRead(pin) { return board.inLevel(pin) >= 0.5 ? 1 : 0; },
    analogRead(pin) { return Math.round(Math.max(0, Math.min(1, board.inLevel(pin))) * 1023); },
    /** 펄스 길이(마이크로초). 연결된 부품의 pulse() 에 묻는다. 없으면 0 */
    pulseIn(pin, level = 1, timeoutUs = 1000000) {
      const n = need(pin);
      for (const m of nl.onUnoPin(n)) { const b = behaviors.get(m.comp); if (b?.pulse) { const us = b.pulse(m.pin, level, timeoutUs); if (us != null) return Math.max(0, Math.min(timeoutUs, us)); } }
      return 0;
    },
    tone(pin, freq, durMs) { const s = pins[need(pin)]; s.mode = 'OUTPUT'; s.tone = { freq, until: durMs ? runtime.time + durMs : Infinity }; },
    noTone(pin) { pins[need(pin)].tone = null; },
    servoAttach(pin) { const s = pins[need(pin)]; s.mode = 'OUTPUT'; if (s.servo == null) s.servo = 90; },
    servoWrite(pin, deg) { const s = pins[need(pin)]; s.mode = 'OUTPUT'; s.servo = Math.max(0, Math.min(180, Number(deg) || 0)); },
    servoRead(pin) { return pins[need(pin)].servo ?? 0; },
    servoDetach(pin) { pins[need(pin)].servo = null; },
    /** 라이브러리용: 그 종류 부품들의 api 목록 (회로에 놓인 순서). 예: board.devices('lcd')[0]?.print('hi') */
    devices(type) { const out = []; for (const [id, b] of behaviors) if (store.project.components[id]?.type === type && b.api) out.push(b.api); return out; },
    keyPressed(name) { const k = String(name).toUpperCase(); const code = KEYMAP[k] || (k.length === 1 ? (/[0-9]/.test(k) ? `Digit${k}` : `Key${k}`) : k); return keys.isDown(code); },
  };
  return board;
}
// 부품 comp 의 pin 이 밖으로 내는 세기(0~1) 또는 null
function deviceOut(comp, pin, depth) {
  if (depth > 6) return null;
  const b = behaviors.get(comp); if (!b?.read) return null;
  try { const v = b.read(pin, depth + 1); return v == null ? null : Math.max(0, Math.min(1, Number(v))); } catch (e) { console.error('[runtime] 부품 read 오류', comp, e); return null; }
}
function makeCtx(comp) {
  const def = CATALOG[comp.type];
  const ctx = {
    id: comp.id, type: comp.type, def, get comp() { return store.project.components[comp.id] || comp; }, get props() { return ctx.comp.props; },
    board: runtime.board, sim, viewport, runtime, get nl() { return nl; },
    /** 이 핀이 닿은 UNO 신호 핀 이름('D7') 또는 null */
    unoPin(pin) { return nl.arduinoPin(comp.id, pin); },
    /** 'vcc' | 'gnd' | null */
    rail(pin) { return nl.rail(comp.id, pin); },
    /** 이 핀에 걸린 세기 0~1. 전원(vcc=1, gnd=0), UNO 출력, 또는 다른 부품이 내는 값. 아무것도 없으면 null */
    level(pin, depth = 0) {
      const rail = nl.rail(comp.id, pin); if (rail === 'vcc') return 1; if (rail === 'gnd') return 0;
      let best = null;
      for (const up of nl.unoPins(comp.id, pin)) { const v = runtime.board.outLevel(up); if (v != null && (best == null || v > best)) best = v; }
      if (best != null) return best;
      for (const m of nl.peers(comp.id, pin)) { if (m.comp === nl.unoId) continue; const v = deviceOut(m.comp, m.pin, depth); if (v != null && (best == null || v > best)) best = v; }
      return best;
    },
    /** 이 핀에 걸린 서보 각도(0~180) 또는 null */
    servoAngle(pin) { const up = nl.arduinoPin(comp.id, pin); return up ? runtime.board.pins[up].servo : null; },
    /** 이 핀에 울리는 tone 주파수(Hz) 또는 null */
    toneFreq(pin) { const up = nl.arduinoPin(comp.id, pin); const t = up && runtime.board.pins[up].tone; if (!t) return null; if (runtime.time > t.until) { runtime.board.pins[up].tone = null; return null; } return t.freq; },
    /** 전원 핀(vcc)은 5V/3.3V 에, gnd 핀은 GND 에 연결돼 있는가 */
    powered() { return def.pins.every((p) => (p.role === 'vcc' ? nl.rail(comp.id, p.name) === 'vcc' : p.role === 'gnd' ? nl.rail(comp.id, p.name) === 'gnd' : true)); },
    /** 같은 넷의 다른 핀들 [{comp,pin}] */
    peers(pin) { return nl.peers(comp.id, pin); },
    /** 지금 월드 자세 {pos, quat} 또는 null(몸체에 안 붙음) */
    pose() { return viewport.mountPose(comp.id); },
    /** 실행 중 마우스로 눌렸는가 (버튼, 터치) */
    get pressed() { return !!runtime.inputs[comp.id]; },
    warn,
  };
  return ctx;
}
function warn(msg) { if (warned.has(msg)) return; warned.add(msg); bus.emit('run:warn', { message: msg }); ui.toast(msg, 'warn', 4200); }

function stepOnce() {
  runtime.time += H * 1000;
  if (interp) { try { interp.tick(runtime.time); } catch (e) { runtime.fail({ line: e.line ?? null, message: e.message || String(e) }); return; } }
  if (runtime.state !== 'running') return;
  for (const [id, b] of behaviors) { if (b.step) { try { b.step(H); } catch (e) { console.error('[runtime] 부품 step 오류', id, e); } } }
  if (physics) { try { physics.step(H); } catch (e) { console.error('[runtime] 물리 step 오류', e); } }
  bus.emit('run:tick', { time: runtime.time, dt: H });
}

export const runtime = {
  H,
  state: 'stopped',      // 'stopped' | 'running' | 'paused'
  direct: false,         // true 면 코드 없이 직접 운전
  timeScale: 1,
  time: 0,               // 시뮬레이션 시간(ms). millis(), delay(), 물리가 모두 이 시계를 따른다.
  board: null,
  inputs: {},            // compId → true/false (버튼·터치 누름)
  /** 코드 실행기 등록. factory({board, runtime}) → { load(codeText) → {ok:true} | {ok:false, errors:[{line,message}]}, tick(untilMs), stop() } */
  registerInterpreter(factory) { interpreterFactory = factory; },
  /** 물리 등록. { start({direct}), step(h초), stop() } */
  registerPhysics(obj) { physics = obj; },
  /** 부품 동작 등록. factory(ctx) → { start?(), step?(h), stop?(), read?(pin, depth)→0~1|null, pulse?(pin, level, timeoutUs)→us|null, api?, view?()→{lit,color,text,canvas,angle,sound} } */
  registerBehavior(type, factory) { behaviorFactories.set(type, factory); },
  hasBehavior(type) { return behaviorFactories.has(type); },
  behavior(compId) { return behaviors.get(compId) || null; },
  get netlist() { return nl; },
  setInput(compId, v) { runtime.inputs[compId] = !!v; bus.emit('run:input', { compId, value: !!v }); },
  serialWrite(text) { bus.emit('serial:out', { text: String(text) }); },
  /** 코드 쪽에서 키보드로 들어온 글자(Serial.read 용) 큐 */
  serialIn: [],
  warn,
  /** 실행 중 오류(코드 오류 등)로 멈춘다. */
  fail({ line, message }) { bus.emit('run:error', { line, message }); ui.toast(line ? `${line}번째 줄: ${message}` : message, 'error', 6000); runtime.stop(); },
  start(opts = {}) {
    if (runtime.state !== 'stopped') return false;
    const p = store.project;
    runtime.direct = !!opts.direct; runtime.time = 0; runtime.inputs = {}; runtime.serialIn = []; warned = new Set(); acc = 0;
    nl = makeNetlist(p);
    runtime.board = makeBoard();
    behaviors = new Map(); ctxs = new Map(); interp = null;
    if (!runtime.direct) {
      if (!interpreterFactory) { ui.toast('코드 실행기가 아직 없어요.', 'error'); return false; }
      interp = interpreterFactory({ board: runtime.board, runtime });
      let res; try { res = interp.load(p.code.text || ''); } catch (e) { res = { ok: false, errors: [{ line: e.line ?? null, message: e.message || String(e) }] }; }
      if (!res || !res.ok) { const errs = res?.errors || [{ line: null, message: '코드를 읽지 못했어요.' }]; bus.emit('run:error', { line: errs[0].line, message: errs[0].message, errors: errs }); ui.toast(errs[0].line ? `${errs[0].line}번째 줄: ${errs[0].message}` : errs[0].message, 'error', 6000); interp = null; return false; }
    }
    bus.emit('run:starting', { direct: runtime.direct });   // 이 뒤로는 반드시 run:start → run:stop 이 이어진다
    for (const c of Object.values(p.components)) {
      if (runtime.direct) break;                            // 직접 운전에서는 부품 동작을 만들지 않는다(방향키가 모터를 직접 돌림)
      const f = behaviorFactories.get(c.type); if (!f) continue;
      const ctx = makeCtx(c); ctxs.set(c.id, ctx);
      try { const b = f(ctx) || {}; behaviors.set(c.id, b); } catch (e) { console.error('[runtime] 부품 동작을 만들지 못했어요', c.type, e); }
    }
    store.clearSelection(); store.setLocked(true);
    runtime.state = 'running';
    try { physics?.start({ direct: runtime.direct }); } catch (e) { console.error('[runtime] 물리 시작 오류', e); }
    for (const [id, b] of behaviors) { try { b.start?.(); } catch (e) { console.error('[runtime] 부품 start 오류', id, e); } }
    bus.emit('run:start', { direct: runtime.direct });
    return true;
  },
  pause() { if (runtime.state === 'running') { runtime.state = 'paused'; bus.emit('run:pause', {}); } },
  resume() { if (runtime.state === 'paused') { runtime.state = 'running'; bus.emit('run:resume', {}); } },
  stop() {
    if (runtime.state === 'stopped') return;
    runtime.state = 'stopped';
    try { interp?.stop?.(); } catch (e) { console.error(e); }
    for (const [id, b] of behaviors) { try { b.stop?.(); } catch (e) { console.error('[runtime] 부품 stop 오류', id, e); } }
    try { physics?.stop(); } catch (e) { console.error(e); }
    behaviors = new Map(); ctxs = new Map(); interp = null;
    viewport.resetBodyPoses();
    store.setLocked(false);
    bus.emit('run:stop', {});
  },
  setTimeScale(v) { runtime.timeScale = v; bus.emit('run:timescale', { timeScale: v }); },
  /** 프레임마다 뼈대가 부른다. */
  frame(dt) {
    if (runtime.state !== 'running') return;
    acc += dt * runtime.timeScale; let n = 0;
    while (acc >= H && n < 6 && runtime.state === 'running') { stepOnce(); acc -= H; n++; }
    if (n >= 6) acc = 0;
  },
  /** 시험용: 화면 없이 n걸음 진행 */
  stepN(n) { for (let i = 0; i < n && runtime.state === 'running'; i++) stepOnce(); },
};
