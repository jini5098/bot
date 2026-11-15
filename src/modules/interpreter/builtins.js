// 기본 함수·상수·라이브러리 흉내 (CODE_API 2~6장). I 는 실행기(Machine).
const D2R = Math.PI / 180;
export const CONSTS = {
  HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, LED_BUILTIN: 13,
  A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19,
  WHITE: 1, BLACK: 0, SSD1306_WHITE: 1, SSD1306_BLACK: 0, SSD1306_INVERSE: 2, SSD1306_SWITCHCAPVCC: 2, OLED_RESET: -1,
  DEC: 10, HEX: 16, BIN: 2, OCT: 8,
};
export const FCONSTS = { PI: Math.PI, HALF_PI: Math.PI / 2, TWO_PI: Math.PI * 2, DEG_TO_RAD: D2R, RAD_TO_DEG: 1 / D2R };
export const UNSUPPORTED_FUNCS = { attachInterrupt: '인터럽트', detachInterrupt: '인터럽트', interrupts: '인터럽트', noInterrupts: '인터럽트', malloc: '메모리 직접 다루기', free: '메모리 직접 다루기', sprintf: 'sprintf', shiftOut: 'shiftOut', shiftIn: 'shiftIn' };
export const KEY_NAMES = /^(UP|DOWN|LEFT|RIGHT|SPACE|ENTER|[A-Z]|[0-9])$/;

/** 값을 글자로. t 는 자료형, d 는 소수 자릿수(실수) 또는 진법(정수). */
export function fmt(v, t, d) {
  if (t === 'String') return v;
  if (t === 'float') { if (Number.isNaN(v)) return 'nan'; if (!Number.isFinite(v)) return v < 0 ? '-inf' : 'inf'; return v.toFixed(d === undefined ? 2 : Math.max(0, Math.min(10, d | 0))); }
  if (t === 'char[]') { let s = ''; for (const c of v) { if (!c) break; s += String.fromCharCode(c & 255); } return s; }
  if (t === 'char' && d === undefined) return String.fromCodePoint(v < 0 ? v & 255 : v);
  if (d === 16 || d === 2 || d === 8) return (v >>> 0).toString(d).toUpperCase();
  return String(v);
}
const numT = (ts) => (ts.includes('float') ? 'float' : ts.includes('uint') ? 'uint' : 'int');
const fl = (fn) => ({ a: [fn.length, fn.length], sig: 'n', t: 'float', f: (I, a) => fn(...a) });
const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
const DEV = { lcd: 'LCD 화면이', oled: 'OLED 화면이', color: '컬러 센서가', gyro: '기울기 센서가' };
function dev(I, type, idx = 0) {
  const d = I.board.devices?.(type)?.[idx];
  if (!d) I.warn(`${idx > 0 ? `${idx + 1}번째 ` : ''}${DEV[type]} 회로에 없어서 그 명령은 건너뛰었어요. 회로 화면에서 부품을 놓고 연결해 주세요.`);
  return d || null;
}

export const BUILTINS = {
  pinMode: { a: [2, 2], sig: 'n', t: 'void', hint: 'pinMode(핀, OUTPUT 또는 INPUT)', f: (I, a) => { const p = I.pin(a[0]); I.modes[p] = a[1] === 1 ? 1 : 0; I.board.pinMode(p, a[1]); } },
  digitalWrite: { a: [2, 2], sig: 'n', t: 'void', hint: 'digitalWrite(핀, HIGH 또는 LOW)', f: (I, a) => { const p = I.pin(a[0]); if (!I.modes[p]) I.warn(`${I.pinName(p)} 핀에 digitalWrite 를 쓰려면 setup() 안에서 pinMode(${I.pinName(p)}, OUTPUT); 을 먼저 해 주세요.`); I.board.digitalWrite(p, a[1] ? 1 : 0); } },
  digitalRead: { a: [1, 1], sig: 'n', t: 'int', hint: 'digitalRead(핀)', f: (I, a) => (I.board.digitalRead(I.pin(a[0])) ? 1 : 0) },
  analogRead: { a: [1, 1], sig: 'n', t: 'int', hint: 'analogRead(핀)', f: (I, a) => { let p = I.pin(a[0]); if (p < 6) p += 14; if (p < 14) { I.warn('analogRead 는 A0~A5 핀에서만 쓸 수 있어요.'); return 0; } return Math.max(0, Math.min(1023, Math.round(Number(I.board.analogRead(p)) || 0))); } },
  analogWrite: { a: [2, 2], sig: 'n', t: 'void', hint: 'analogWrite(핀, 0~255)', f: (I, a) => { const p = I.pin(a[0]); I.modes[p] = 1; I.board.analogWrite(p, clamp8(a[1])); } },
  delay: { a: [1, 1], sig: 'n', t: 'void', hint: 'delay(기다릴 시간 ms)', f: (I, a) => { if (a[0] > 0) I.clock += a[0]; } },
  delayMicroseconds: { a: [1, 1], sig: 'n', t: 'void', hint: 'delayMicroseconds(시간 µs)', f: (I, a) => { if (a[0] > 0) I.clock += a[0] / 1000; } },
  millis: { a: [0, 0], t: 'uint', f: (I) => Math.floor(I.clock) >>> 0 },
  micros: { a: [0, 0], t: 'uint', f: (I) => Math.floor(I.clock * 1000) >>> 0 },
  pulseIn: { a: [2, 3], sig: 'n', t: 'uint', hint: 'pulseIn(핀, HIGH)', f: (I, a) => { const us = Math.max(0, Number(I.board.pulseIn(I.pin(a[0]), a[1] ? 1 : 0, a[2] === undefined ? 1000000 : a[2])) || 0); I.clock += us / 1000; return Math.round(us) >>> 0; } },
  tone: { a: [2, 3], sig: 'n', t: 'void', hint: 'tone(핀, 음 높이)', f: (I, a) => { const p = I.pin(a[0]); I.modes[p] = 1; I.board.tone(p, a[1], a[2]); } },
  noTone: { a: [1, 1], sig: 'n', t: 'void', hint: 'noTone(핀)', f: (I, a) => { I.board.noTone(I.pin(a[0])); } },
  map: { a: [5, 5], sig: 'n', t: 'int', hint: 'map(값, 원래 최소, 원래 최대, 바꿀 최소, 바꿀 최대)', f: (I, a) => { const [x, a1, b1, c, d] = a.map(Math.trunc); if (a1 === b1) throw I.rt('map 의 원래 범위(둘째와 셋째 값)가 서로 같아서 계산할 수 없어요.'); return (Math.trunc(((x - a1) * (d - c)) / (b1 - a1)) + c) | 0; } },
  constrain: { a: [3, 3], sig: 'n', t: numT, hint: 'constrain(값, 최소, 최대)', f: (I, a) => (a[0] < a[1] ? a[1] : a[0] > a[2] ? a[2] : a[0]) },
  min: { a: [2, 2], sig: 'n', t: numT, hint: 'min(값1, 값2)', f: (I, a) => Math.min(a[0], a[1]) },
  max: { a: [2, 2], sig: 'n', t: numT, hint: 'max(값1, 값2)', f: (I, a) => Math.max(a[0], a[1]) },
  abs: { a: [1, 1], sig: 'n', t: numT, hint: 'abs(값)', f: (I, a) => Math.abs(a[0]) },
  sq: { a: [1, 1], sig: 'n', t: numT, hint: 'sq(값)', f: (I, a, n) => (n.t === 'float' ? a[0] * a[0] : Math.imul(a[0], a[0])) },
  sqrt: fl((x) => Math.sqrt(x)), pow: fl((x, y) => Math.pow(x, y)), sin: fl((x) => Math.sin(x)), cos: fl((x) => Math.cos(x)), tan: fl((x) => Math.tan(x)),
  atan: fl((x) => Math.atan(x)), atan2: fl((y, x) => Math.atan2(y, x)), asin: fl((x) => Math.asin(x)), acos: fl((x) => Math.acos(x)), log: fl((x) => Math.log(x)), exp: fl((x) => Math.exp(x)),
  fabs: fl((x) => Math.abs(x)), floor: fl((x) => Math.floor(x)), ceil: fl((x) => Math.ceil(x)), fmod: fl((x, y) => x % y), radians: fl((x) => x * D2R), degrees: fl((x) => x / D2R),
  round: { a: [1, 1], sig: 'n', t: 'int', f: (I, a) => (a[0] < 0 ? -Math.floor(-a[0] + 0.5) : Math.floor(a[0] + 0.5)) | 0 },
  random: { a: [1, 2], sig: 'n', t: 'int', hint: 'random(최대) 또는 random(최소, 최대)', f: (I, a) => { const lo = a.length === 2 ? Math.trunc(a[0]) : 0, hi = Math.trunc(a[a.length - 1]); return hi <= lo ? lo : lo + Math.floor(I.rand() * (hi - lo)); } },
  randomSeed: { a: [1, 1], sig: 'n', t: 'void', f: (I, a) => { I.seed(a[0]); } },
  // ---- 로봇뚝딱 전용 ----
  keyPressed: { a: [1, 1], sig: 's', t: 'bool', hint: 'keyPressed("UP")',
    lint: (n, err) => { const a = n.args[0]; if (a && a.k === 'str' && !KEY_NAMES.test(a.v.toUpperCase())) err(n.line, `keyPressed("${a.v}") 는 모르는 키예요. "UP" "DOWN" "LEFT" "RIGHT" "SPACE" "A"~"Z" "0"~"9" 를 쓸 수 있어요.`); },
    f: (I, a, n) => (I.board.keyPressed?.(fmt(a[0], n.args[0].t)) ? 1 : 0) },
  readDistance: { a: [2, 2], sig: 'n', t: 'float', hint: 'readDistance(TRIG 핀, ECHO 핀)', f: (I, a) => {
    const t = I.pin(a[0]), e = I.pin(a[1]); const b = I.board;
    b.pinMode(t, 'OUTPUT'); I.modes[t] = 1; b.digitalWrite(t, 1); b.digitalWrite(t, 0);
    const us = Math.max(0, Number(b.pulseIn(e, 1, 30000)) || 0); I.clock += us / 1000;
    return us ? us / 58.3 : 400;
  } },
  colorRed: { a: [0, 0], t: 'int', f: (I) => clamp8(dev(I, 'color')?.read?.()?.r) },
  colorGreen: { a: [0, 0], t: 'int', f: (I) => clamp8(dev(I, 'color')?.read?.()?.g) },
  colorBlue: { a: [0, 0], t: 'int', f: (I) => clamp8(dev(I, 'color')?.read?.()?.b) },
  tiltPitch: { a: [0, 0], t: 'float', f: (I) => Number(dev(I, 'gyro')?.read?.()?.pitch) || 0 },
  tiltRoll: { a: [0, 0], t: 'float', f: (I) => Number(dev(I, 'gyro')?.read?.()?.roll) || 0 },
  tiltYaw: { a: [0, 0], t: 'float', f: (I) => Number(dev(I, 'gyro')?.read?.()?.yaw) || 0 },
};

const S = (a, n, i) => fmt(a[i], n.args[i].t);               // i번째 인자를 글자로
const P = (a, n) => fmt(a[0], n.args[0].t, a[1]);            // print 용 (둘째 인자: 진법/자릿수)
const sIn = (I) => I.runtime?.serialIn || [];
const noop = { a: [0, 9], t: 'void', f: () => {} };
const lcdCall = (name, a) => ({ a, sig: 'n', t: 'void', f: (I, o, args) => { dev(I, 'lcd', o.index)?.[name]?.(...args.map(Math.trunc)); } });
const oledCall = (name, a) => ({ a, sig: 'n', t: 'void', f: (I, o, args) => { dev(I, 'oled', o.index)?.[name]?.(...args.map(Math.trunc)); } });
const oledLine = (I, o, x0, y0, x1, y1, c) => dev(I, 'oled', o.index)?.drawLine?.(x0 | 0, y0 | 0, x1 | 0, y1 | 0, c | 0);
const serialOut = (I, text) => { if (!I.serialOn) { I.serialOn = true; I.warn('Serial.begin(9600); 을 setup() 안에 넣어야 실제 아두이노에서도 글자가 나와요.'); } I.out(text); };

export const METHODS = {
  Serial: {
    begin: { a: [0, 2], sig: 'n', t: 'void', f: (I) => { I.serialOn = true; } },
    end: noop, flush: noop, setTimeout: noop,
    print: { a: [1, 2], sig: 'pn', t: 'void', f: (I, o, a, n) => serialOut(I, P(a, n)) },
    println: { a: [0, 2], sig: 'pn', t: 'void', f: (I, o, a, n) => serialOut(I, (a.length ? P(a, n) : '') + '\n') },
    write: { a: [1, 1], sig: 'p', t: 'void', f: (I, o, a, n) => serialOut(I, n.args[0].t === 'String' || n.args[0].t === 'char[]' ? S(a, n, 0) : String.fromCharCode(a[0] & 255)) },
    available: { a: [0, 0], t: 'int', f: (I) => sIn(I).length },
    read: { a: [0, 0], t: 'int', f: (I) => { const q = sIn(I); return q.length ? q.shift() : -1; } },
    peek: { a: [0, 0], t: 'int', f: (I) => { const q = sIn(I); return q.length ? q[0] : -1; } },
    parseInt: { a: [0, 0], t: 'int', f: (I) => { const q = sIn(I); const m = /^[^-0-9]*(-?\d+)/.exec(String.fromCharCode(...q)); if (!m) { q.length = 0; return 0; } q.splice(0, m[0].length); return Number(m[1]) | 0; } },
    parseFloat: { a: [0, 0], t: 'float', f: (I) => { const q = sIn(I); const m = /^[^-0-9.]*(-?\d*\.?\d+)/.exec(String.fromCharCode(...q)); if (!m) { q.length = 0; return 0; } q.splice(0, m[0].length); return Number(m[1]); } },
    readString: { a: [0, 0], t: 'String', f: (I) => { const q = sIn(I); return String.fromCharCode(...q.splice(0, q.length)); } },
    readStringUntil: { a: [1, 1], sig: 'n', t: 'String', f: (I, o, a) => { const q = sIn(I); const k = q.indexOf(a[0]); const part = q.splice(0, k < 0 ? q.length : k + 1); if (k >= 0) part.pop(); return String.fromCharCode(...part); } },
  },
  Wire: { begin: noop, setClock: noop, end: noop },
  Servo: {
    attach: { a: [1, 3], sig: 'n', t: 'void', f: (I, o, a) => { o.pin = I.pin(a[0]); I.modes[o.pin] = 1; I.board.servoAttach(o.pin); } },
    write: { a: [1, 1], sig: 'n', t: 'void', f: (I, o, a) => { const v = Math.max(0, Math.min(180, Number(a[0]) || 0)); o.last = v; if (o.pin < 0) { I.warn('서보를 움직이기 전에 attach(핀 번호) 를 먼저 해 주세요. 예: myservo.attach(9);'); return; } I.board.servoWrite(o.pin, v); } },
    writeMicroseconds: { a: [1, 1], sig: 'n', t: 'void', f: (I, o, a) => { METHODS.Servo.write.f(I, o, [((a[0] - 544) * 180) / 1856]); } },
    read: { a: [0, 0], t: 'int', f: (I, o) => Math.round(o.pin < 0 ? o.last ?? 0 : Number(I.board.servoRead(o.pin)) || 0) },
    detach: { a: [0, 0], t: 'void', f: (I, o) => { if (o.pin >= 0) I.board.servoDetach(o.pin); o.pin = -1; } },
    attached: { a: [0, 0], t: 'bool', f: (I, o) => (o.pin >= 0 ? 1 : 0) },
  },
  LiquidCrystal_I2C: {
    init: { a: [0, 0], t: 'void', f: (I, o) => { dev(I, 'lcd', o.index)?.begin?.(o.args[1] ?? 16, o.args[2] ?? 2); } },
    begin: { a: [0, 3], sig: 'n', t: 'void', f: (I, o, a) => { dev(I, 'lcd', o.index)?.begin?.(a[0] ?? o.args[1] ?? 16, a[1] ?? o.args[2] ?? 2); } },
    backlight: { a: [0, 0], t: 'void', f: (I, o) => { dev(I, 'lcd', o.index)?.backlight?.(true); } },
    noBacklight: { a: [0, 0], t: 'void', f: (I, o) => { dev(I, 'lcd', o.index)?.backlight?.(false); } },
    clear: lcdCall('clear', [0, 0]), setCursor: lcdCall('setCursor', [2, 2]),
    home: { a: [0, 0], t: 'void', f: (I, o) => { dev(I, 'lcd', o.index)?.setCursor?.(0, 0); } },
    print: { a: [1, 2], sig: 'pn', t: 'void', f: (I, o, a, n) => { dev(I, 'lcd', o.index)?.print?.(P(a, n)); } },
    write: { a: [1, 1], sig: 'n', t: 'void', f: (I, o, a) => { dev(I, 'lcd', o.index)?.print?.(String.fromCharCode(a[0] & 255)); } },
    display: noop, noDisplay: noop, cursor: noop, noCursor: noop, blink: noop, noBlink: noop,
  },
  Adafruit_SSD1306: {
    begin: { a: [0, 4], sig: 'n', t: 'bool', f: (I, o) => { dev(I, 'oled', o.index)?.begin?.(); return 1; } },
    clearDisplay: oledCall('clearDisplay', [0, 0]), display: oledCall('display', [0, 0]),
    setTextSize: oledCall('setTextSize', [1, 2]), setTextColor: oledCall('setTextColor', [1, 2]), setCursor: oledCall('setCursor', [2, 2]),
    print: { a: [1, 2], sig: 'pn', t: 'void', f: (I, o, a, n) => { dev(I, 'oled', o.index)?.print?.(P(a, n)); } },
    println: { a: [0, 2], sig: 'pn', t: 'void', f: (I, o, a, n) => { dev(I, 'oled', o.index)?.println?.(a.length ? P(a, n) : ''); } },
    drawPixel: oledCall('drawPixel', [3, 3]), drawLine: oledCall('drawLine', [5, 5]), drawRect: oledCall('drawRect', [5, 5]), fillRect: oledCall('fillRect', [5, 5]),
    drawCircle: oledCall('drawCircle', [4, 4]), fillCircle: oledCall('fillCircle', [4, 4]),
    drawFastHLine: { a: [4, 4], sig: 'n', t: 'void', f: (I, o, a) => { oledLine(I, o, a[0], a[1], a[0] + a[2] - 1, a[1], a[3]); } },
    drawFastVLine: { a: [4, 4], sig: 'n', t: 'void', f: (I, o, a) => { oledLine(I, o, a[0], a[1], a[0], a[1] + a[2] - 1, a[3]); } },
    fillScreen: { a: [1, 1], sig: 'n', t: 'void', f: (I, o, a) => { dev(I, 'oled', o.index)?.fillRect?.(0, 0, 128, 64, a[0] | 0); } },
    width: { a: [0, 0], t: 'int', f: () => 128 }, height: { a: [0, 0], t: 'int', f: () => 64 },
    setRotation: noop, invertDisplay: noop, setTextWrap: noop, dim: noop,
  },
  String: {
    length: { a: [0, 0], t: 'int', f: (I, s) => s.length },
    toInt: { a: [0, 0], t: 'int', f: (I, s) => (parseInt(s, 10) || 0) | 0 },
    toFloat: { a: [0, 0], t: 'float', f: (I, s) => parseFloat(s) || 0 },
    charAt: { a: [1, 1], sig: 'n', t: 'char', f: (I, s, a) => (a[0] >= 0 && a[0] < s.length ? s.charCodeAt(a[0]) : 0) },
    indexOf: { a: [1, 2], sig: 'pn', t: 'int', f: (I, s, a, n) => s.indexOf(S(a, n, 0), a[1] ?? 0) },
    lastIndexOf: { a: [1, 1], sig: 'p', t: 'int', f: (I, s, a, n) => s.lastIndexOf(S(a, n, 0)) },
    substring: { a: [1, 2], sig: 'n', t: 'String', f: (I, s, a) => s.substring(a[0], a[1] === undefined ? s.length : a[1]) },
    equals: { a: [1, 1], sig: 'p', t: 'bool', f: (I, s, a, n) => (s === S(a, n, 0) ? 1 : 0) },
    equalsIgnoreCase: { a: [1, 1], sig: 'p', t: 'bool', f: (I, s, a, n) => (s.toLowerCase() === S(a, n, 0).toLowerCase() ? 1 : 0) },
    startsWith: { a: [1, 1], sig: 'p', t: 'bool', f: (I, s, a, n) => (s.startsWith(S(a, n, 0)) ? 1 : 0) },
    endsWith: { a: [1, 1], sig: 'p', t: 'bool', f: (I, s, a, n) => (s.endsWith(S(a, n, 0)) ? 1 : 0) },
    toUpperCase: { a: [0, 0], t: 'void', mut: true, f: (I, s) => s.toUpperCase() },
    toLowerCase: { a: [0, 0], t: 'void', mut: true, f: (I, s) => s.toLowerCase() },
    trim: { a: [0, 0], t: 'void', mut: true, f: (I, s) => s.trim() },
    concat: { a: [1, 1], sig: 'p', t: 'void', mut: true, f: (I, s, a, n) => s + S(a, n, 0) },
    replace: { a: [2, 2], sig: 'pp', t: 'void', mut: true, f: (I, s, a, n) => s.split(S(a, n, 0)).join(S(a, n, 1)) },
  },
};
export const CLASS_LABEL = { Serial: 'Serial', Wire: 'Wire', Servo: '서보(Servo)', LiquidCrystal_I2C: 'LCD 화면', Adafruit_SSD1306: 'OLED 화면', String: 'String(글자)' };
