// 블록 → 아두이노 코드. docs/CODE_API.md 범위 안의 코드만 만든다.
// generate(ws) → { text, warnings: Map<blockId, string[]> }

const ATOM = 0, UNARY = 1, MUL = 2, ADD = 3, REL = 4, EQ = 5, AND = 6, OR = 7;
const NOPIN = '0 /* 아직 연결 안 됨 */';
const RESERVED = new Set(('int long float double bool boolean byte char String unsigned const static void if else for while do switch case default break continue return true false ' +
  'HIGH LOW INPUT OUTPUT INPUT_PULLUP LED_BUILTIN A0 A1 A2 A3 A4 A5 PI WHITE BLACK SSD1306_WHITE SSD1306_BLACK DEC HEX BIN setup loop ' +
  'pinMode digitalWrite digitalRead analogRead analogWrite delay delayMicroseconds millis micros pulseIn tone noTone map constrain min max abs sq sqrt pow sin cos tan round floor ceil random randomSeed ' +
  'Serial Servo LiquidCrystal_I2C Adafruit_SSD1306 keyPressed readDistance colorRed colorGreen colorBlue tiltPitch tiltRoll tiltYaw ' +
  'struct class goto new delete this public private template typedef sizeof volatile short signed enum union namespace using auto register extern inline main').split(' '));
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

// 받침이 있으면 '을', 없으면 '를'
function eul(word) {
  const w = String(word).replace(/\s*\(.*\)\s*$/, '').trim(); const ch = w.charCodeAt(w.length - 1);
  if (ch >= 0xac00 && ch <= 0xd7a3) return (ch - 0xac00) % 28 ? '을' : '를';
  if (/[0-9]$/.test(w)) return /[013678]$/.test(w) ? '을' : '를';
  return /[LMNR]$/i.test(w) ? '을' : '를';
}
const pinStr = (name) => (name ? (name[0] === 'D' ? name.slice(1) : name) : NOPIN);
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
const paramsOf = (d) => d.getVars?.() ?? d.arguments_ ?? d.getVarModels?.().map((v) => v.getName()) ?? [];
const ind = (lines) => lines.map((l) => (l ? '  ' + l : l));

export function makeGenerator(app) {
  const CATALOG = app.catalog.CATALOG;
  const PWM = app.catalog.PWM_PINS;

  function generate(ws) {
    const p = app.store.project; const nl = app.netlist();
    const G = {
      includes: [], globals: [], helpers: [], pinModes: new Map(), inits: [], keys: new Set(), warnings: new Map(),
      used: new Set(RESERVED), varIdent: new Map(), fnIdent: new Map(), varType: new Map(), motorFns: new Map(), loopDepth: 0, fnParams: null,
    };
    const once = (key, fn) => { if (G.keys.has(key)) return; G.keys.add(key); fn(); };
    const warn = (b, msg) => { if (!b) return; const a = G.warnings.get(b.id) || []; if (!a.includes(msg)) a.push(msg); G.warnings.set(b.id, a); };
    const fresh = (base) => { let name = base, i = 2; while (G.used.has(name)) name = `${base}${i++}`; G.used.add(name); return name; };
    const pinMode = (name, mode) => { if (name && !G.pinModes.has(name)) G.pinModes.set(name, mode); };
    const compsOf = (type) => Object.values(p.components).filter((c) => c.type === type);

    // ---- 이름 (한글 이름은 코드에서 쓸 수 없어서 var1, func1 처럼 바꾼다) ----
    const allVars = ws.getVariableMap().getAllVariables().map((v) => v.getName());
    for (const name of allVars) if (IDENT.test(name) && !G.used.has(name)) { G.used.add(name); G.varIdent.set(name, name); }
    const defs = ws.getTopBlocks(true).filter((b) => (b.type === 'procedures_defnoreturn' || b.type === 'procedures_defreturn') && b.isEnabled());
    for (const d of defs) { const name = d.getFieldValue('NAME'); if (IDENT.test(name) && !G.used.has(name)) { G.used.add(name); G.fnIdent.set(name, name); } }
    let vi = 1, fi = 1;
    for (const name of allVars) if (!G.varIdent.has(name)) { while (G.used.has(`var${vi}`)) vi++; G.used.add(`var${vi}`); G.varIdent.set(name, `var${vi}`); }
    for (const d of defs) { const name = d.getFieldValue('NAME'); if (!G.fnIdent.has(name)) { while (G.used.has(`func${fi}`)) fi++; G.used.add(`func${fi}`); G.fnIdent.set(name, `func${fi}`); } }
    const varName = (b) => b.getField('VAR')?.getText() ?? '';
    const vid = (name) => { if (!G.varIdent.has(name)) G.varIdent.set(name, fresh('var')); return G.varIdent.get(name); };

    // ---- 변수 종류: 글자만 넣는 변수는 String, 나머지는 float ----
    const isStringBlock = (b) => !!b && (b.type === 'text' || b.type === 'rt_join');
    const setters = new Map();
    for (const b of ws.getAllBlocks(false)) if (b.type === 'variables_set' && b.isEnabled()) { const nm = varName(b); if (!setters.has(nm)) setters.set(nm, []); setters.get(nm).push(b.getInputTargetBlock('VALUE')); }
    for (const [nm, vals] of setters) if (vals.length && vals.every(isStringBlock)) G.varType.set(nm, 'string');
    const paramNames = new Set(); for (const d of defs) for (const v of paramsOf(d)) paramNames.add(v);

    // ---- 부품 찾기 ----
    const comp = (b, type) => {
      const c = p.components[b.getFieldValue('COMP')];
      if (c && c.type === type) return c;
      if (b.getFieldValue('COMP')) { warn(b, '이 블록이 쓰던 부품이 지워졌어요. 목록을 눌러 다른 부품을 골라요.'); return null; }
      const label = CATALOG[type].label.replace(/\s*\(.*\)$/, '');
      warn(b, type === 'dcmotor' || type === 'servo' ? `${label}가 아직 없어요. 관절 모드에서 모터를 달아요.` : `회로에 ${label}${eul(label)} 먼저 추가해요.`);
      return null;
    };
    const pinOf = (b, c, pin) => {
      if (!c) return null;
      const name = nl.arduinoPin(c.id, pin);
      if (!name) warn(b, `${c.name}의 ${pin} 핀을 아두이노 핀에 전선으로 이어요.`);
      return name;
    };
    const needPwm = (b, name, what) => { if (name && !PWM.includes(name)) warn(b, `${what} 세기 조절이 되는 핀(3, 5, 6, 9, 10, 11)에 연결해요.`); };
    const nth = (c) => compsOf(c.type).findIndex((x) => x.id === c.id);

    // ---- 화면·서보 객체 ----
    const servoObj = (c) => {
      const name = compsOf('servo').length === 1 ? 'servo' : `servo${nth(c) + 1}`;
      once(`servo:${c.id}`, () => {
        once('inc:servo', () => G.includes.push('#include <Servo.h>'));
        G.globals.push(`Servo ${name};  // ${c.name}`);
        G.inits.push(`${name}.attach(${pinStr(nl.arduinoPin(c.id, 'SIG'))});`);
      });
      return name;
    };
    const screenName = (type, i) => (type === 'lcd' ? 'lcd' : 'display') + (i ? i + 1 : '');
    // n번째 객체가 n번째 부품에 대응하므로, 쓰는 부품까지 순서대로 모두 선언한다.
    const screenObj = (c) => {
      const list = compsOf(c.type); const idx = list.findIndex((x) => x.id === c.id);
      for (let i = 0; i <= idx; i++) once(`${c.type}:${i}`, () => {
        const nm = screenName(c.type, i);
        if (c.type === 'lcd') {
          once('inc:lcd', () => G.includes.push('#include <LiquidCrystal_I2C.h>'));
          G.globals.push(`LiquidCrystal_I2C ${nm}(0x27, 16, 2);  // ${list[i].name}`);
          G.inits.push(`${nm}.init();`, `${nm}.backlight();`);
        } else {
          once('inc:oled', () => G.includes.push('#include <Adafruit_SSD1306.h>'));
          G.globals.push(`Adafruit_SSD1306 ${nm}(128, 64);  // ${list[i].name}`);
          G.inits.push(`${nm}.begin();`, `${nm}.clearDisplay();`, `${nm}.setTextColor(WHITE);`);
        }
      });
      return screenName(c.type, idx);
    };

    // ---- DC 모터: 연결된 모터 드라이버의 IN/EN 핀을 찾아 도우미 함수를 만든다 ----
    const driveMotors = (side) => Object.values(p.joints).filter((j) => j.drive === side).map((j) => p.components[j.motorComp] || Object.values(p.components).find((c) => c.jointId === j.id)).filter((c) => c && c.type === 'dcmotor');
    const motorFn = (b, c) => {
      if (G.motorFns.has(c.id)) { const m = G.motorFns.get(c.id); for (const w of m.warns) warn(b, w); return m.name; }
      const L = driveMotors('left'), R = driveMotors('right');
      const base = L.length === 1 && L[0].id === c.id && !R.includes(c) ? 'leftMotor' : R.length === 1 && R[0].id === c.id && !L.includes(c) ? 'rightMotor' : `motor${nth(c) + 1}`;
      const name = fresh(base); const warns = [];
      const outOf = (mp) => nl.peers(c.id, mp).find((m) => p.components[m.comp]?.type === 'l298n' && /^OUT[1-4]$/.test(m.pin));
      const o1 = outOf('M1'), o2 = outOf('M2'); const ref = o1 || o2;
      let fwd = null, rev = null, en = null, enFixed = false;
      if (!ref) warns.push(`${c.name}의 선(M1, M2)을 모터 드라이버의 OUT 에 연결해요.`);
      else {
        const chA = Number(ref.pin.slice(3)) <= 2; const ins = chA ? ['IN1', 'IN2'] : ['IN3', 'IN4'];
        const inOf = (o) => 'IN' + o.pin.slice(3);
        let f, r; if (o1) { f = inOf(o1); r = ins.find((x) => x !== f); } else { r = inOf(o2); f = ins.find((x) => x !== r); }
        if (!o1 || !o2 || o1.comp !== o2.comp) warns.push(`${c.name}의 선 두 개(M1, M2)를 같은 모터 드라이버의 OUT 에 모두 연결해요.`);
        fwd = nl.arduinoPin(ref.comp, f); rev = nl.arduinoPin(ref.comp, r);
        const enPin = chA ? 'ENA' : 'ENB'; en = nl.arduinoPin(ref.comp, enPin); enFixed = !en;
        const drv = p.components[ref.comp].name;
        if (!fwd) warns.push(`${drv}의 ${f} 핀을 아두이노 핀에 전선으로 이어요.`);
        if (!rev) warns.push(`${drv}의 ${r} 핀을 아두이노 핀에 전선으로 이어요.`);
        if (en && !PWM.includes(en)) warns.push(`${drv}의 ${enPin} 핀은 세기 조절이 되는 핀(3, 5, 6, 9, 10, 11)에 연결해요.`);
      }
      pinMode(fwd, 'OUTPUT'); pinMode(rev, 'OUTPUT'); pinMode(en, 'OUTPUT');
      const F = pinStr(fwd), Rv = pinStr(rev);
      const lines = [
        `// ${c.name} 돌리기. speed 가 0보다 크면 앞으로, 작으면 뒤로, 0이면 멈춰요. (-255 ~ 255)`,
        `void ${name}(int speed) {`,
        '  if (speed > 0) {',
        `    digitalWrite(${F}, HIGH);`, `    digitalWrite(${Rv}, LOW);`,
        '  } else if (speed < 0) {',
        `    digitalWrite(${F}, LOW);`, `    digitalWrite(${Rv}, HIGH);`,
        '  } else {',
        `    digitalWrite(${F}, LOW);`, `    digitalWrite(${Rv}, LOW);`,
        '  }',
      ];
      if (!ref || !enFixed) lines.push(`  analogWrite(${pinStr(en)}, constrain(abs(speed), 0, 255));`);
      else lines.push('  // 세기 핀(EN)이 아두이노에 연결되지 않아서 항상 가장 세게 돌아요.');
      lines.push('}');
      G.helpers.push(lines);
      G.motorFns.set(c.id, { name, warns });
      for (const w of warns) warn(b, w);
      return name;
    };
    const neg = (e) => (e.lit != null ? String(-e.lit) : `-${wrap(e, UNARY)}`);
    const driveLines = (b, dir, speed) => {
      const L = driveMotors('left'), R = driveMotors('right');
      if (!L.length && !R.length) { warn(b, '바퀴 모터를 못 찾았어요. 관절 모드에서 바퀴에 모터를 달고 "왼쪽 바퀴", "오른쪽 바퀴"를 정해요.'); return ['// 바퀴 모터가 아직 없어서 움직일 수 없어요.']; }
      if (!L.length) warn(b, '왼쪽 바퀴 모터가 없어요. 관절 모드에서 "왼쪽 바퀴"를 정해요.');
      if (!R.length) warn(b, '오른쪽 바퀴 모터가 없어요. 관절 모드에서 "오른쪽 바퀴"를 정해요.');
      const lf = dir === 'F' || dir === 'R', rf = dir === 'F' || dir === 'L';
      const out = [];
      for (const c of L) out.push(`${motorFn(b, c)}(${dir === 'S' ? '0' : lf ? speed.code : neg(speed)});`);
      for (const c of R) out.push(`${motorFn(b, c)}(${dir === 'S' ? '0' : rf ? speed.code : neg(speed)});`);
      return out;
    };

    // ---- 값(식) ----
    const wrap = (e, prec, right = false) => (e.prec > prec || (right && e.prec === prec && prec !== ATOM) ? `(${e.code})` : e.code);
    const atom = (code, type = 'int') => ({ code, prec: ATOM, type });
    const val = (b, name, def = '0', type = 'int') => {
      const t = b.getInputTargetBlock(name);
      if (!t || !t.isEnabled()) return { code: def, prec: ATOM, type, lit: /^-?\d+(\.\d+)?$/.test(def) ? Number(def) : null, empty: true };
      const f = E[t.type];
      if (!f) { warn(t, '이 블록은 아직 코드로 바꿀 수 없어요.'); return atom(def, type); }
      return f(t);
    };
    const arg = (b, name, def, type) => val(b, name, def, type).code;
    const digitalIn = (b, c, pin, level) => {
      const name = pinOf(b, c, pin); pinMode(name, 'INPUT');
      return { code: `digitalRead(${pinStr(name)}) == ${level}`, prec: EQ, type: 'bool' };
    };
    const analogIn = (b, c, pin, what) => {
      const name = pinOf(b, c, pin);
      if (name && name[0] === 'D') { warn(b, `${what} 숫자로 읽으려면 ${c.name}의 ${pin} 핀을 A0~A5 에 연결해요. 지금은 0 아니면 1 만 나와요.`); pinMode(name, 'INPUT'); return atom(`digitalRead(${pinStr(name)})`); }
      return atom(`analogRead(${name || NOPIN})`);
    };

    const E = {
      math_number(b) { const n = Number(b.getFieldValue('NUM')) || 0; return { code: String(n), prec: n < 0 ? UNARY : ATOM, type: Number.isInteger(n) ? 'int' : 'float', lit: n }; },
      text(b) { return atom(`"${esc(b.getFieldValue('TEXT'))}"`, 'string'); },
      rt_note(b) { const n = Number(b.getFieldValue('NOTE')); return { code: String(n), prec: ATOM, type: 'int', lit: n }; },
      rt_bool(b) { return atom(b.getFieldValue('V'), 'bool'); },
      rt_arith(b) {
        const op = b.getFieldValue('OP'); let a = val(b, 'A'); const c = val(b, 'B', op === '/' ? '1' : '0'); const prec = op === '*' || op === '/' ? MUL : ADD;
        let type = a.type === 'float' || c.type === 'float' ? 'float' : 'int';
        if (op === '/' && type === 'int') {   // 7 / 2 가 3 이 되지 않게 실수 나눗셈으로
          a = a.lit != null && a.lit >= 0 ? { ...a, code: `${a.code}.0` } : { code: `(float)${wrap(a, ATOM)}`, prec: UNARY, type: 'float' };
          type = 'float';
        }
        return { code: `${wrap(a, prec)} ${op} ${wrap(c, prec, true)}`, prec, type };
      },
      rt_compare(b) {
        const op = b.getFieldValue('OP'); const prec = op === '==' || op === '!=' ? EQ : REL;
        return { code: `${wrap(val(b, 'A'), prec - 1)} ${op} ${wrap(val(b, 'B'), prec - 1)}`, prec, type: 'bool' };
      },
      rt_logic(b) {
        const op = b.getFieldValue('OP');
        return { code: `${wrap(val(b, 'A', 'false', 'bool'), EQ)} ${op} ${wrap(val(b, 'B', 'false', 'bool'), EQ)}`, prec: op === '&&' ? AND : OR, type: 'bool' };
      },
      rt_not(b) { return { code: `!${wrap(val(b, 'A', 'false', 'bool'), ATOM)}`, prec: UNARY, type: 'bool' }; },
      rt_random(b) { const a = val(b, 'A'), c = val(b, 'B', '10'); return atom(`random(${a.code}, ${c.lit != null ? c.lit + 1 : `${wrap(c, ADD)} + 1`})`); },
      rt_map(b) { return atom(`map(${arg(b, 'X')}, ${arg(b, 'A')}, ${arg(b, 'B', '1023')}, ${arg(b, 'C')}, ${arg(b, 'D', '255')})`); },
      rt_constrain(b) { const x = val(b, 'X'); return atom(`constrain(${x.code}, ${arg(b, 'A')}, ${arg(b, 'B', '255')})`, x.type); },
      rt_mod(b) {
        const f = (e) => (e.type === 'int' ? wrap(e, MUL - 1) : `(int)${wrap(e, ATOM)}`);
        return { code: `${f(val(b, 'A'))} % ${f(val(b, 'B', '1'))}`, prec: MUL, type: 'int' };
      },
      rt_mathfn(b) { const fn = b.getFieldValue('FN'); const x = val(b, 'X'); return atom(`${fn}(${x.code})`, fn === 'abs' ? x.type : fn === 'sqrt' ? 'float' : 'int'); },
      rt_timer() { return { code: 'millis() / 1000.0', prec: MUL, type: 'float' }; },
      rt_join(b) {
        const f = (e) => `String(${e.code})`;
        return { code: `${f(val(b, 'A', '""', 'string'))} + ${f(val(b, 'B', '""', 'string'))}`, prec: ADD, type: 'string' };
      },
      rt_key(b) { return atom(`keyPressed("${b.getFieldValue('KEY')}")`, 'bool'); },
      variables_get(b) { const nm = varName(b); return atom(vid(nm), G.varType.get(nm) === 'string' && !G.fnParams?.has(nm) ? 'string' : 'float'); },
      procedures_callreturn(b) { return atom(callCode(b), 'float'); },
      // 핀
      rt_pin_read(b) { const pin = b.getFieldValue('PIN'); pinMode(app.catalog.normPin(pin), 'INPUT'); return atom(`digitalRead(${pin})`); },
      rt_pin_aread(b) { return atom(`analogRead(${b.getFieldValue('PIN')})`); },
      // 센서
      rt_ultra(b) {
        const c = comp(b, 'hcsr04'); if (!c) return atom('0', 'float');
        return atom(`readDistance(${pinStr(pinOf(b, c, 'TRIG'))}, ${pinStr(pinOf(b, c, 'ECHO'))})`, 'float');
      },
      rt_ir(b) { const c = comp(b, 'ir'); return c ? digitalIn(b, c, 'OUT', 'LOW') : atom('false', 'bool'); },
      rt_touch(b) { const c = comp(b, 'touch'); return c ? digitalIn(b, c, 'OUT', 'HIGH') : atom('false', 'bool'); },
      rt_line_on(b) {
        const c = comp(b, 'line'); if (!c) return atom('false', 'bool');
        const name = pinOf(b, c, 'OUT');
        if (name && name[0] === 'A') return { code: `analogRead(${name}) > 500`, prec: REL, type: 'bool' };
        pinMode(name, 'INPUT'); return { code: `digitalRead(${pinStr(name)}) == HIGH`, prec: EQ, type: 'bool' };
      },
      rt_line_value(b) { const c = comp(b, 'line'); return c ? analogIn(b, c, 'OUT', '바닥 밝기를') : atom('0'); },
      rt_ldr(b) { const c = comp(b, 'ldr'); return c ? analogIn(b, c, 'OUT', '밝기를') : atom('0'); },
      rt_button(b) {
        const c = comp(b, 'button'); if (!c) return atom('false', 'bool');
        let sig = 'A', other = 'B';
        if (!nl.arduinoPin(c.id, 'A') && nl.arduinoPin(c.id, 'B')) { sig = 'B'; other = 'A'; }
        const name = nl.arduinoPin(c.id, sig); const rail = nl.rail(c.id, other);
        if (!name) { warn(b, `${c.name}의 한쪽 다리를 아두이노 핀에, 반대쪽 다리를 GND 에 연결해요.`); return { code: `digitalRead(${NOPIN}) == LOW`, prec: EQ, type: 'bool' }; }
        if (rail === 'vcc') { pinMode(name, 'INPUT'); return { code: `digitalRead(${pinStr(name)}) == HIGH`, prec: EQ, type: 'bool' }; }
        if (rail !== 'gnd') warn(b, `${c.name}의 반대쪽 다리를 GND 에 연결해요.`);
        pinMode(name, 'INPUT_PULLUP'); return { code: `digitalRead(${pinStr(name)}) == LOW`, prec: EQ, type: 'bool' };
      },
      rt_color(b) { if (!compsOf('color').length) warn(b, '회로에 컬러 센서를 먼저 추가해요.'); return atom(`color${b.getFieldValue('CH')}()`); },
      rt_tilt(b) { if (!compsOf('gyro').length) warn(b, '회로에 기울기 센서를 먼저 추가해요.'); return atom(`tilt${b.getFieldValue('AXIS')}()`, 'float'); },
    };

    const callCode = (b) => {
      const name = b.getFieldValue('NAME'); const args = [];
      for (let i = 0; b.getInput(`ARG${i}`); i++) args.push(arg(b, `ARG${i}`));
      if (!G.fnIdent.has(name)) warn(b, '이 함수를 만드는 블록이 없어요.');
      return `${G.fnIdent.get(name) || fresh('func')}(${args.join(', ')})`;
    };
    const inLoop = (b) => { for (let q = b.getSurroundParent(); q; q = q.getSurroundParent()) if (q.type === 'rt_repeat' || q.type === 'rt_while') return true; return false; };
    const body = (b, name) => ind(stack(b.getInputTargetBlock(name)));
    const oled = (b, fn) => { const c = comp(b, 'oled'); return c ? fn(screenObj(c)) : []; };

    // ---- 문장 ----
    const S = {
      rt_wait(b) { const s = val(b, 'SEC', '1'); return [`delay(${s.lit != null ? Math.max(0, Math.round(s.lit * 1000)) : `${wrap(s, MUL)} * 1000`});`]; },
      rt_if(b) { return [`if (${arg(b, 'COND', 'false')}) {`, ...body(b, 'DO'), '}']; },
      rt_ifelse(b) { return [`if (${arg(b, 'COND', 'false')}) {`, ...body(b, 'DO'), '} else {', ...body(b, 'ELSE'), '}']; },
      rt_repeat(b) {
        const names = ['i', 'j', 'k', 'm', 'n'].filter((x) => !G.varIdent.has(x) && ![...G.varIdent.values()].includes(x));
        const v = names[G.loopDepth] || `i${G.loopDepth + 1}`;
        const head = `for (int ${v} = 0; ${v} < ${wrap(val(b, 'TIMES', '10'), ADD)}; ${v}++) {`;
        G.loopDepth++; const inner = body(b, 'DO'); G.loopDepth--;
        return [head, ...inner, '}'];
      },
      rt_while(b) { return [`while (${arg(b, 'COND', 'false')}) {`, ...body(b, 'DO'), '}']; },
      rt_wait_until(b) { const c = val(b, 'COND', 'true'); return [`while (!${wrap(c, ATOM)}) {`, '  delay(10);', '}']; },
      rt_break(b) { if (!inLoop(b)) { warn(b, '"반복 멈추기"는 "번 반복하기"나 "인 동안 반복하기" 안에 넣어요.'); return []; } return ['break;']; },
      rt_pin_write(b) { const pin = b.getFieldValue('PIN'); pinMode(app.catalog.normPin(pin), 'OUTPUT'); return [`digitalWrite(${pin}, ${b.getFieldValue('STATE')});`]; },
      rt_pin_pwm(b) { const pin = b.getFieldValue('PIN'); pinMode(app.catalog.normPin(pin), 'OUTPUT'); return [`analogWrite(${pin}, ${arg(b, 'VALUE')});`]; },
      // 움직임
      rt_drive(b) { return driveLines(b, b.getFieldValue('DIR'), val(b, 'SPEED', '200')); },
      rt_drive_stop(b) { return driveLines(b, 'S', atom('0')); },
      rt_drive_for(b) { const sec = S.rt_wait(b); return [...driveLines(b, b.getFieldValue('DIR'), val(b, 'SPEED', '200')), ...sec, ...driveLines(b, 'S', atom('0'))]; },
      rt_drive_lr(b) {
        const L = driveMotors('left'), R = driveMotors('right');
        if (!L.length && !R.length) return driveLines(b, 'F', atom('0'));
        driveLines(b, 'S', atom('0'));   // 경고만 모은다
        return [...L.map((c) => `${motorFn(b, c)}(${arg(b, 'LEFT')});`), ...R.map((c) => `${motorFn(b, c)}(${arg(b, 'RIGHT')});`)];
      },
      rt_motor(b) { const c = comp(b, 'dcmotor'); if (!c) return []; const s = val(b, 'SPEED', '200'); return [`${motorFn(b, c)}(${b.getFieldValue('DIR') === 'F' ? s.code : neg(s)});`]; },
      rt_motor_stop(b) { const c = comp(b, 'dcmotor'); return c ? [`${motorFn(b, c)}(0);`] : []; },
      rt_servo(b) { const c = comp(b, 'servo'); if (!c) return []; pinOf(b, c, 'SIG'); return [`${servoObj(c)}.write(${arg(b, 'DEG', '90')});`]; },
      // 표시와 소리
      rt_led(b) { const r = led(b); if (!r) return []; const on = b.getFieldValue('STATE') === 'ON'; return [`digitalWrite(${pinStr(r.name)}, ${on !== r.inverted ? 'HIGH' : 'LOW'});`]; },
      rt_led_bright(b) {
        const r = led(b); if (!r) return []; needPwm(b, r.name, `밝기를 바꾸려면 ${r.c.name}${eul(r.c.name)}`);
        const v = val(b, 'VALUE'); return [`analogWrite(${pinStr(r.name)}, ${r.inverted ? `255 - ${wrap(v, ADD, true)}` : v.code});`];
      },
      rt_buzzer(b) {
        const c = comp(b, 'buzzer'); if (!c) return []; const name = buzzerPin(b, c);
        const s = val(b, 'SEC', '0.5'); const ms = s.lit != null ? String(Math.max(0, Math.round(s.lit * 1000))) : `${wrap(s, MUL)} * 1000`;
        return [`tone(${pinStr(name)}, ${arg(b, 'HZ', '262')}, ${ms});`, `delay(${ms});`];
      },
      rt_buzzer_off(b) { const c = comp(b, 'buzzer'); return c ? [`noTone(${pinStr(buzzerPin(b, c))});`] : []; },
      rt_lcd_print(b) {
        const c = comp(b, 'lcd'); if (!c) return []; const o = screenObj(c); const col = val(b, 'COL', '1');
        return [`${o}.setCursor(${col.lit != null ? Math.max(0, col.lit - 1) : `${wrap(col, ADD)} - 1`}, ${Number(b.getFieldValue('ROW')) - 1});`, `${o}.print(${arg(b, 'TEXT', '""')});`];
      },
      rt_lcd_clear(b) { const c = comp(b, 'lcd'); return c ? [`${screenObj(c)}.clear();`] : []; },
      rt_oled_text(b) { return oled(b, (o) => [`${o}.setTextSize(${b.getFieldValue('SIZE')});`, `${o}.setCursor(${arg(b, 'X')}, ${arg(b, 'Y')});`, `${o}.print(${arg(b, 'TEXT', '""')});`]); },
      rt_oled_pixel(b) { return oled(b, (o) => [`${o}.drawPixel(${arg(b, 'X')}, ${arg(b, 'Y')}, WHITE);`]); },
      rt_oled_line(b) { return oled(b, (o) => [`${o}.drawLine(${arg(b, 'X0')}, ${arg(b, 'Y0')}, ${arg(b, 'X1')}, ${arg(b, 'Y1')}, WHITE);`]); },
      rt_oled_rect(b) { return oled(b, (o) => [`${o}.${b.getFieldValue('FILL')}Rect(${arg(b, 'X')}, ${arg(b, 'Y')}, ${arg(b, 'W', '10')}, ${arg(b, 'H', '10')}, WHITE);`]); },
      rt_oled_circle(b) { return oled(b, (o) => [`${o}.${b.getFieldValue('FILL')}Circle(${arg(b, 'X')}, ${arg(b, 'Y')}, ${arg(b, 'R', '10')}, WHITE);`]); },
      rt_oled_clear(b) { return oled(b, (o) => [`${o}.clearDisplay();`]); },
      rt_oled_show(b) { return oled(b, (o) => [`${o}.display();`]); },
      rt_serial_print(b) { once('serial', () => G.inits.unshift('Serial.begin(9600);')); return [`Serial.${b.getFieldValue('NL') === 'ln' ? 'println' : 'print'}(${arg(b, 'TEXT', '""')});`]; },
      // 변수·함수
      variables_set(b) { const nm = varName(b); const str = G.varType.get(nm) === 'string' && !G.fnParams?.has(nm); return [`${vid(nm)} = ${arg(b, 'VALUE', str ? '""' : '0')};`]; },
      math_change(b) { const d = val(b, 'DELTA', '1'); return [d.lit != null && d.lit < 0 ? `${vid(varName(b))} -= ${-d.lit};` : `${vid(varName(b))} += ${d.code};`]; },
      procedures_callnoreturn(b) { return [`${callCode(b)};`]; },
      procedures_ifreturn(b) {
        const hasValue = !!b.getInput('VALUE') && G.fnReturns;
        return [`if (${arg(b, 'CONDITION', 'false')}) {`, hasValue ? `  return ${arg(b, 'VALUE')};` : '  return;', '}'];
      },
    };
    function led(b) {
      const c = comp(b, 'led'); if (!c) return null;
      let name = nl.arduinoPin(c.id, 'A'), inverted = false;
      if (!name && nl.arduinoPin(c.id, 'K') && nl.rail(c.id, 'A') === 'vcc') { name = nl.arduinoPin(c.id, 'K'); inverted = true; }
      if (!name) warn(b, `${c.name}의 긴 다리(A)를 아두이노 핀에 전선으로 이어요.`);
      pinMode(name, 'OUTPUT'); return { c, name, inverted };
    }
    function buzzerPin(b, c) {
      const name = nl.arduinoPin(c.id, 'P') || nl.arduinoPin(c.id, 'N');
      if (!name) warn(b, `${c.name}의 + 다리(P)를 아두이노 핀에 전선으로 이어요.`);
      pinMode(name, 'OUTPUT'); return name;
    }
    function stack(b) {
      const out = [];
      for (; b; b = b.getNextBlock()) {
        if (!b.isEnabled()) continue;
        const f = S[b.type];
        if (!f) { warn(b, '이 블록은 아직 코드로 바꿀 수 없어요.'); continue; }
        out.push(...f(b));
      }
      return out;
    }

    // ---- 조립 ----
    const tops = ws.getTopBlocks(true);
    const setupBlock = tops.find((b) => b.type === 'rt_setup'), loopBlock = tops.find((b) => b.type === 'rt_loop');
    const setupBody = setupBlock ? body(setupBlock, 'DO') : [];
    const loopBody = loopBlock ? body(loopBlock, 'DO') : [];
    const fnLines = [];
    for (const d of defs) {
      const name = d.getFieldValue('NAME'); const id = G.fnIdent.get(name); const params = paramsOf(d);
      const ret = d.type === 'procedures_defreturn';
      G.fnParams = new Set(params); G.fnReturns = ret;
      const inner = ind(stack(d.getInputTargetBlock('STACK')));
      if (ret) inner.push(`  return ${arg(d, 'RETURN')};`);
      G.fnParams = null; G.fnReturns = false;
      fnLines.push([...(id !== name ? [`// 함수: ${name}`] : []), `${ret ? 'float' : 'void'} ${id}(${params.map((v) => `float ${vid(v)}`).join(', ')}) {`, ...inner, '}']);
    }
    // 변수 선언: 직접 만든 변수는 모두, 함수의 재료(매개변수)로만 쓰이는 것은 빼고
    const usedOutside = new Set();
    for (const b of ws.getAllBlocks(false)) {
      if (!['variables_get', 'variables_set', 'math_change'].includes(b.type) || !b.isEnabled()) continue;
      const root = b.getRootBlock(); const nm = varName(b);
      if (!(root.type.startsWith('procedures_def') && paramsOf(root).includes(nm))) usedOutside.add(nm);
    }
    const varLines = [];
    for (const nm of allVars) {
      if (paramNames.has(nm) && !usedOutside.has(nm)) continue;
      const id = vid(nm); const note = id !== nm ? `  // ${nm}` : '';
      varLines.push(G.varType.get(nm) === 'string' ? `String ${id} = "";${note}` : `float ${id} = 0;${note}`);
    }
    const order = { OUTPUT: 0, INPUT: 1, INPUT_PULLUP: 2 };
    const pins = [...G.pinModes].sort((a, b) => order[a[1]] - order[b[1]] || app.catalog.pinNumber(a[0]) - app.catalog.pinNumber(b[0])).map(([name, mode]) => `pinMode(${pinStr(name)}, ${mode});`);

    const out = [];
    const block = (lines) => { if (lines.length) out.push(...lines, ''); };
    block(G.includes);
    block([...G.globals, ...varLines]);
    for (const hlp of G.helpers) block(hlp);
    for (const f of fnLines) block(f);
    out.push('void setup() {', ...ind([...pins, ...G.inits]), ...setupBody, '}', '', 'void loop() {', ...loopBody, '}');
    return { text: out.join('\n') + '\n', warnings: G.warnings };
  }
  return { generate };
}
