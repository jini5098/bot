// 실행 중 부품 동작. 규칙은 docs/CONTRACT.md 8장·12장.
import * as THREE from 'three';
import { dimsOf } from './models.js';
import { drawGlyph } from './font.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hexRgb = (hex) => { const c = new THREE.Color(hex || '#000000'); const s = c.getHexString(); return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16) }; };
const rgbHex = ({ r, g, b }) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

// ---- 소리(부저). 사용자가 한 번이라도 누른 뒤에만 만든다. 안 되면 조용히 넘어간다. ----
const audio = { ctx: null, allowed: false, voices: new Set() };
function audioCtx() {
  if (!audio.allowed) return null;
  if (!audio.ctx) { try { const AC = window.AudioContext || window.webkitAudioContext; audio.ctx = AC ? new AC() : null; } catch (e) { audio.ctx = null; audio.allowed = false; } }
  try { if (audio.ctx?.state === 'suspended') audio.ctx.resume()?.catch?.(() => {}); } catch (e) { /* 조용히 */ }
  return audio.ctx;
}
function makeVoice() {
  let osc = null, gain = null, cur = 0;
  const v = {
    set(freq) {
      freq = freq ? clamp(freq, 31, 12000) : 0;
      if (freq === cur) return; cur = freq;
      try {
        const ac = audioCtx(); if (!ac) return;
        if (!freq) { gain?.gain.setTargetAtTime(0, ac.currentTime, 0.01); return; }
        if (!osc) { osc = ac.createOscillator(); osc.type = 'square'; gain = ac.createGain(); gain.gain.value = 0; osc.connect(gain); gain.connect(ac.destination); osc.start(); }
        osc.frequency.setValueAtTime(freq, ac.currentTime); gain.gain.setTargetAtTime(0.025, ac.currentTime, 0.01);
      } catch (e) { /* 소리가 안 나도 실행은 계속 */ }
    },
    mute() { cur = 0; try { if (gain && audio.ctx) gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.01); } catch (e) { /* 조용히 */ } },
    close() { v.mute(); const o = osc; osc = null; try { if (o) setTimeout(() => { try { o.stop(); o.disconnect(); } catch (e) { /* 조용히 */ } }, 80); } catch (e) { /* 조용히 */ } audio.voices.delete(v); },
  };
  audio.voices.add(v); return v;
}

export function registerBehaviors(app) {
  const { runtime, sim, store, bus } = app;
  const allow = () => { audio.allowed = true; };
  window.addEventListener('pointerdown', allow, true); window.addEventListener('keydown', allow, true);
  bus.on('run:pause', () => { for (const v of audio.voices) v.mute(); });
  bus.on('run:stop', () => { for (const v of [...audio.voices]) v.close(); });

  // 한 걸음(같은 시계) 안에서는 한 번만 계산한다. 코드가 센서를 수천 번 읽어도 느려지지 않게.
  const perTick = (fn) => { let t = -1, v; return () => { if (runtime.time !== t) { t = runtime.time; v = fn(); } return v; }; };
  /** 부품의 지금 자세: 가운데, 앞면 가운데(front), 축(x,y,z) */
  function frame(ctx) {
    const p = ctx.pose(); if (!p) return null;
    const q = new THREE.Quaternion().fromArray(p.quat); const pos = new THREE.Vector3().fromArray(p.pos); const d = dimsOf(ctx.type);
    const x = new THREE.Vector3(1, 0, 0).applyQuaternion(q), y = new THREE.Vector3(0, 1, 0).applyQuaternion(q), z = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    return { pos, q, x, y, z, front: pos.clone().addScaledVector(z, d[2] / 2) };
  }
  const nm = (ctx) => ctx.comp.name || ctx.def.label;
  function powerOk(ctx) { if (ctx.powered()) return true; ctx.warn(`${nm(ctx)}에 전원이 없어요. VCC 는 5V 에, GND 는 GND 에 연결해 주세요.`); return false; }
  function i2cOk(ctx) {
    if (!powerOk(ctx)) return false;
    if (ctx.nl.unoPins(ctx.id, 'SDA').includes('A4') && ctx.nl.unoPins(ctx.id, 'SCL').includes('A5')) return true;
    ctx.warn(`${nm(ctx)}의 SDA 는 A4 에, SCL 은 A5 에 연결해 주세요.`); return false;
  }
  function mounted(ctx, f) { if (f) return true; ctx.warn(`${nm(ctx)}를 몸체에 붙여야 주변을 볼 수 있어요. 부품 모드에서 붙여 주세요.`); return false; }
  const ray = (o, d, max, opts) => { try { return sim.raycast(o.toArray(), d.toArray(), max, opts) || null; } catch (e) { console.error('[devices] raycast 오류', e); return null; } };
  /** 센서가 볼 것: 장애물 + 로봇의 다른 몸체(팔 등). 자기가 붙은 몸체는 보지 않는다. */
  const seeOpts = (ctx, ground) => ({ ground: !!ground, robot: true, ignoreBody: ctx.comp.mount?.bodyId || 'base' });
  const hasBattery = (nl) => Object.values(store.project.components).some((c) => c.type === 'battery' && nl.peers(c.id, 'P').length > 0 && nl.peers(c.id, 'N').length > 0);
  /** +Z 가 아래를 볼 때, 보는 바닥 점과 거리 */
  function floorSpot(f) { if (f.z.y > -0.3) return null; const t = Math.max(0, f.front.y) / -f.z.y; return { x: f.front.x + f.z.x * t, z: f.front.z + f.z.z * t, dist: t }; }

  // ---- LED ----
  runtime.registerBehavior('led', (ctx) => {
    const lit = () => { const k = ctx.level('K'), a = ctx.level('A'); return k === 0 && a > 0 ? a : 0; };
    return { view: () => ({ lit: lit(), color: ctx.props.color || ctx.def.props.color }) };
  });

  // ---- 버튼: 눌린 동안 A↔B 가 이어진다 ----
  runtime.registerBehavior('button', (ctx) => ({
    read(pin, depth) { if (!ctx.pressed) return null; return pin === 'A' ? ctx.level('B', depth) : pin === 'B' ? ctx.level('A', depth) : null; },
    view: () => ({ value: ctx.pressed ? '눌림' : '' }),
  }));
  runtime.registerBehavior('touch', (ctx) => ({
    read(pin) { if (pin !== 'OUT') return null; if (!powerOk(ctx)) return null; return ctx.pressed ? 1 : 0; },
    view: () => ({ value: ctx.pressed ? '눌림' : '' }),
  }));

  // ---- 초음파 ----
  const SPREAD = THREE.MathUtils.degToRad(7);
  runtime.registerBehavior('hcsr04', (ctx) => {
    const measure = perTick(() => {
      const f = frame(ctx); if (!f) return { cm: null, f: null };
      const max = clamp(Number(ctx.props.range) || 400, 2, 400);
      const dirs = [f.z.clone()];
      for (const [ax, s] of [[f.y, 1], [f.y, -1], [f.x, 1], [f.x, -1]]) dirs.push(f.z.clone().applyAxisAngle(ax, s * SPREAD));
      let best = null;
      for (const d of dirs) { const hit = ray(f.front, d, max, seeOpts(ctx, false)); if (hit && Number.isFinite(hit.dist) && (!best || hit.dist < best.dist)) best = { dist: hit.dist, point: hit.point || null }; }
      return { cm: best ? clamp(best.dist, 2, max) : null, f, max, point: best?.point || null };
    });
    let used = false;
    return {
      pulse(pin) {
        if (pin !== 'ECHO') return null;
        if (!powerOk(ctx)) return 0;
        if (!ctx.unoPin('TRIG') || !ctx.unoPin('ECHO')) { ctx.warn(`${nm(ctx)}의 TRIG 와 ECHO 를 아두이노 숫자 핀에 연결해 주세요.`); return 0; }
        const m = measure(); used = true;
        if (!mounted(ctx, m.f)) return 23200;
        return m.cm == null ? 23200 : m.cm * 58.3;
      },
      view() { if (!ctx.powered()) return { value: '전원 없음' }; const m = measure(); return { value: !m.f ? '안 붙음' : m.cm == null ? '멀어요' : `${Math.round(m.cm)} cm` }; },
      /** 안내선용: 지금 보는 곳 {origin, dir, dist|null, max} | null */
      probe() { const m = measure(); return m.f ? { origin: m.f.front.toArray(), dir: m.f.z.toArray(), dist: m.cm, max: m.max, point: m.point, used } : null; },
    };
  });

  // ---- IR 장애물: 물체가 있으면 0 ----
  runtime.registerBehavior('ir', (ctx) => {
    const sense = perTick(() => { const f = frame(ctx); if (!f) return { f: null, hit: null }; const max = clamp(Number(ctx.props.range) || 15, 1, 100); const hit = ray(f.front, f.z, max, seeOpts(ctx, false)); return { f, hit, max }; });
    return {
      read(pin) { if (pin !== 'OUT') return null; if (!powerOk(ctx)) return null; const s = sense(); if (!mounted(ctx, s.f)) return 1; return s.hit ? 0 : 1; },
      view() { if (!ctx.powered()) return { value: '전원 없음' }; const s = sense(); return { value: s.hit ? '물체 있음' : '없음' }; },
      probe() { const s = sense(); return s.f ? { origin: s.f.front.toArray(), dir: s.f.z.toArray(), dist: s.hit ? s.hit.dist : null, max: s.max, used: true } : null; },
    };
  });

  // ---- 라인: 바닥이 어두울수록 1 ----
  runtime.registerBehavior('line', (ctx) => {
    const sense = perTick(() => {
      const f = frame(ctx); if (!f) return { f: null, dark: 0 };
      const spot = floorSpot(f);
      if (!spot || f.front.y > 5 || spot.dist > 6) return { f, dark: 0, far: true };
      let fl = null; try { fl = sim.floorAt(spot.x, spot.z); } catch (e) { console.error('[devices] floorAt 오류', e); }
      return { f, dark: clamp(Number(fl?.dark) || 0, 0, 1) };
    });
    return {
      read(pin) { if (pin !== 'OUT') return null; if (!powerOk(ctx)) return null; const s = sense(); if (!mounted(ctx, s.f)) return 0; if (s.far) ctx.warn(`${nm(ctx)}가 바닥에서 너무 멀거나 바닥을 보고 있지 않아요. 로봇 아랫면에 바닥 가까이 붙여 주세요.`); return s.dark; },
      view() { if (!ctx.powered()) return { value: '전원 없음' }; const s = sense(); return { value: s.far ? '바닥이 안 보여요' : s.dark >= 0.5 ? `검정 ${Math.round(s.dark * 1023)}` : `밝음 ${Math.round(s.dark * 1023)}` }; },
    };
  });

  // ---- 조도 ----
  runtime.registerBehavior('ldr', (ctx) => {
    const sense = perTick(() => { const f = frame(ctx); let v = 0.6; try { v = sim.lightAt(f ? f.front.toArray() : [0, 5, 0]); } catch (e) { console.error('[devices] lightAt 오류', e); } return clamp(Number(v) || 0, 0, 1); });
    return {
      read(pin) { if (pin !== 'OUT') return null; if (!powerOk(ctx)) return null; return sense(); },
      view() { return ctx.powered() ? { value: `밝기 ${Math.round(sense() * 1023)}` } : { value: '전원 없음' }; },
    };
  });

  // ---- 모터 드라이버 L298N ----
  const OUTS = { OUT1: ['IN1', 'ENA'], OUT2: ['IN2', 'ENA'], OUT3: ['IN3', 'ENB'], OUT4: ['IN4', 'ENB'] };
  runtime.registerBehavior('l298n', (ctx) => {
    const nl = ctx.nl; const me = ctx.id;
    const batteryOk = Object.values(store.project.components).some((c) => c.type === 'battery' && nl.connected({ comp: me, pin: '12V' }, { comp: c.id, pin: 'P' }) && nl.connected({ comp: me, pin: 'GND' }, { comp: c.id, pin: 'N' }));
    const gndOk = nl.rail(me, 'GND') === 'gnd';
    const powerOkL = () => {
      if (!batteryOk) { ctx.warn(`${nm(ctx)}에 배터리를 연결해 주세요. 12V 는 배터리 +, GND 는 배터리 − 에 이어요.`); return false; }
      if (!gndOk) { ctx.warn(`${nm(ctx)}의 GND 를 아두이노 GND 에도 연결해 주세요.`); return false; }
      return true;
    };
    return {
      powerOk: powerOkL,
      read(pin, depth) {
        const io = OUTS[pin]; if (!io) return null;
        if (!batteryOk || !gndOk) return null;
        const inp = ctx.level(io[0], depth) ?? 0;
        const en = ctx.peers(io[1]).length === 0 ? 1 : (ctx.level(io[1], depth) ?? 0);
        return inp * en;
      },
    };
  });

  // ---- DC 모터 ----
  runtime.registerBehavior('dcmotor', (ctx) => {
    let speed = 0;
    const driverOf = (pin) => { for (const m of ctx.peers(pin)) { const c = store.project.components[m.comp]; if (c?.type === 'l298n' && /^OUT[1-4]$/.test(m.pin)) return m.comp; } return null; };
    const d1 = driverOf('M1'), d2 = driverOf('M2');
    const set = (value) => { speed = value; const j = ctx.comp.jointId; if (j) { try { sim.setMotor(j, { type: 'velocity', value }); } catch (e) { console.error('[devices] setMotor 오류', e); } } };
    return {
      step() {
        if (!ctx.comp.jointId) return;
        if (!d1 || !d2) {
          if (ctx.peers('M1').length || ctx.peers('M2').length) ctx.warn(`${nm(ctx)}는 모터 드라이버를 거쳐야 돌아요. 모터 선 두 개를 드라이버의 OUT 에 연결해 주세요.`);
          return set(0);
        }
        for (const d of new Set([d1, d2])) { const b = runtime.behavior(d); if (!b?.powerOk || !b.powerOk()) return set(0); }
        set(clamp((ctx.level('M1') ?? 0) - (ctx.level('M2') ?? 0), -1, 1));
      },
      view: () => ({ value: speed === 0 ? '멈춤' : `${speed > 0 ? '앞으로' : '뒤로'} ${Math.round(Math.abs(speed) * 100)}%` }),
    };
  });

  // ---- 서보 ----
  runtime.registerBehavior('servo', (ctx) => {
    let angle = null;
    return {
      step() {
        const a = ctx.servoAngle('SIG'); if (a == null) return;
        if (!powerOk(ctx)) return;
        if (!hasBattery(ctx.nl)) { ctx.warn('서보 모터를 움직이려면 배터리가 필요해요. 배터리를 놓고 +, − 를 모두 연결해 주세요.'); return; }
        angle = a; const j = ctx.comp.jointId;
        if (j) { try { sim.setMotor(j, { type: 'position', value: a }); } catch (e) { console.error('[devices] setMotor 오류', e); } }
      },
      view: () => (angle == null ? {} : { angle, value: `${Math.round(angle)}°` }),
    };
  });

  // ---- 부저 ----
  runtime.registerBehavior('buzzer', (ctx) => {
    const voice = makeVoice(); let sound = 0;
    const freq = () => { if (ctx.level('N') !== 0) return 0; const t = ctx.toneFreq('P'); if (t) return t; return (ctx.level('P') ?? 0) >= 0.5 ? 2300 : 0; };
    return {
      step() { sound = freq(); voice.set(runtime.timeScale === 1 ? sound : sound * 1); },
      stop() { voice.close(); },
      view: () => ({ sound, value: sound ? `${Math.round(sound)} Hz` : '' }),
    };
  });

  // ---- LCD 16×2 ----
  runtime.registerBehavior('lcd', (ctx) => {
    const blank = () => [new Array(16).fill(' '), new Array(16).fill(' ')];
    let buf = blank(), col = 0, row = 0, lit = false;
    const ok = () => i2cOk(ctx);
    return {
      api: {
        begin() { if (!ok()) return; buf = blank(); col = 0; row = 0; },
        clear() { if (!ok()) return; buf = blank(); col = 0; row = 0; },
        setCursor(c, r) { if (!ok()) return; col = clamp(Math.trunc(Number(c) || 0), 0, 40); row = clamp(Math.trunc(Number(r) || 0), 0, 1); },
        print(str) { if (!ok()) return; for (const ch of String(str ?? '')) { if (ch === '\n' || ch === '\r') continue; if (col < 16) buf[row][col] = ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) <= 126 ? ch : '?'; col++; } },
        backlight(on) { if (!ok()) return; lit = on !== false && on !== 0; },
      },
      view: () => ({ text: [buf[0].join(''), buf[1].join('')], lit }),
    };
  });

  // ---- OLED 128×64 ----
  runtime.registerBehavior('oled', (ctx) => {
    const W = 128, H = 64; const px = new Uint8Array(W * H);
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const c2 = canvas.getContext('2d');
    c2.fillStyle = '#000'; c2.fillRect(0, 0, W, H);
    let cx = 0, cy = 0, size = 1, color = 1;
    const ok = () => i2cOk(ctx);
    const I = (v) => Math.round(Number(v) || 0);
    const set = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) px[y * W + x] = c ? 1 : 0; };
    const hline = (x0, x1, y, c) => { for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) set(x, y, c); };
    const col = (c) => (c === undefined ? 1 : Number(c) ? 1 : 0);
    function line(x0, y0, x1, y1, c) { const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy; for (let n = 0; n < 1000; n++) { set(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } } }
    function circle(x0, y0, r, c, fill) {
      if (r < 0) return; let x = r, y = 0, err = 1 - r;
      while (x >= y) {
        if (fill) { hline(x0 - x, x0 + x, y0 + y, c); hline(x0 - x, x0 + x, y0 - y, c); hline(x0 - y, x0 + y, y0 + x, c); hline(x0 - y, x0 + y, y0 - x, c); }
        else for (const [a, b] of [[x, y], [y, x], [-x, y], [-y, x], [x, -y], [y, -x], [-x, -y], [-y, -x]]) set(x0 + a, y0 + b, c);
        y++; if (err < 0) err += 2 * y + 1; else { x--; err += 2 * (y - x) + 1; }
      }
    }
    function write(str) {
      for (const ch of String(str ?? '')) {
        if (ch === '\r') continue;
        if (ch === '\n') { cx = 0; cy += 8 * size; continue; }
        if (cx + 6 * size > W) { cx = 0; cy += 8 * size; }
        drawGlyph((x, y) => set(x, y, color), ch, cx, cy, size); cx += 6 * size;
      }
    }
    return {
      api: {
        begin() { if (!ok()) return false; px.fill(0); cx = 0; cy = 0; size = 1; color = 1; return true; },
        clearDisplay() { if (!ok()) return; px.fill(0); },
        display() {
          if (!ok()) return;
          const img = c2.createImageData(W, H); const d = img.data;
          for (let i = 0; i < px.length; i++) { const v = px[i] ? 255 : 0; d[i * 4] = v ? 236 : 0; d[i * 4 + 1] = v ? 244 : 0; d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
          c2.putImageData(img, 0, 0);
        },
        setTextSize(n) { if (!ok()) return; size = clamp(I(n) || 1, 1, 8); },
        setTextColor(c) { if (!ok()) return; color = col(c); },
        setCursor(x, y) { if (!ok()) return; cx = I(x); cy = I(y); },
        print(s) { if (!ok()) return; write(s); },
        println(s) { if (!ok()) return; write(s); write('\n'); },
        drawPixel(x, y, c) { if (!ok()) return; set(I(x), I(y), col(c)); },
        drawLine(x0, y0, x1, y1, c) { if (!ok()) return; line(clamp(I(x0), -300, 400), clamp(I(y0), -300, 400), clamp(I(x1), -300, 400), clamp(I(y1), -300, 400), col(c)); },
        drawRect(x, y, w, h, c) { if (!ok()) return; x = I(x); y = I(y); w = I(w); h = I(h); if (w <= 0 || h <= 0) return; c = col(c); hline(x, x + w - 1, y, c); hline(x, x + w - 1, y + h - 1, c); for (let j = y; j < y + h; j++) { set(x, j, c); set(x + w - 1, j, c); } },
        fillRect(x, y, w, h, c) { if (!ok()) return; x = I(x); y = I(y); w = I(w); h = I(h); c = col(c); for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) for (let i = Math.max(0, x); i < Math.min(W, x + w); i++) px[j * W + i] = c; },
        drawCircle(x, y, r, c) { if (!ok()) return; circle(I(x), I(y), Math.min(I(r), 300), col(c), false); },
        fillCircle(x, y, r, c) { if (!ok()) return; circle(I(x), I(y), Math.min(I(r), 300), col(c), true); },
      },
      view: () => ({ canvas }),
      /** 시험용: 점 버퍼 */
      pixels: px,
    };
  });

  // ---- 컬러 센서 ----
  runtime.registerBehavior('color', (ctx) => {
    let last = { r: 0, g: 0, b: 0 }, seen = false;
    const sense = perTick(() => {
      const f = frame(ctx); if (!f) return null;
      const hit = ray(f.front, f.z, 8, seeOpts(ctx, true));
      if (hit && hit.kind !== 'ground' && hit.color) return hexRgb(hit.color);
      const spot = floorSpot(f);
      if (spot && spot.dist <= 8) { try { const fl = sim.floorAt(spot.x, spot.z); if (fl?.color) return hexRgb(fl.color); } catch (e) { console.error('[devices] floorAt 오류', e); } }
      if (hit?.color) return hexRgb(hit.color);
      return { r: 0, g: 0, b: 0 };
    });
    return {
      api: { read() { if (!i2cOk(ctx)) return { r: 0, g: 0, b: 0 }; const v = sense(); if (!mounted(ctx, v)) return { r: 0, g: 0, b: 0 }; last = v; seen = true; return { ...v }; } },
      view() { if (!ctx.powered()) return { value: '전원 없음' }; const v = sense() || last; return { value: `빨강 ${v.r} 초록 ${v.g} 파랑 ${v.b}`, swatch: rgbHex(v) }; },
    };
  });

  // ---- 기울기 센서 ----
  runtime.registerBehavior('gyro', (ctx) => {
    const zero = () => ({ pitch: 0, roll: 0, yaw: 0, gyro: [0, 0, 0], accel: [0, 1, 0] });
    const sense = perTick(() => { const body = ctx.comp.mount?.bodyId; if (!body) return null; try { return sim.bodyTilt(body) || zero(); } catch (e) { console.error('[devices] bodyTilt 오류', e); return zero(); } });
    return {
      api: { read() { if (!i2cOk(ctx)) return zero(); const v = sense(); if (!mounted(ctx, v)) return zero(); return { ...zero(), ...v }; } },
      view() { if (!ctx.powered()) return { value: '전원 없음' }; const v = sense(); return { value: v ? `앞뒤 ${Math.round(v.pitch)}° 좌우 ${Math.round(v.roll)}°` : '안 붙음' }; },
    };
  });
}
