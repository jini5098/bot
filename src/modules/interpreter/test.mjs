// node src/modules/interpreter/test.mjs — 읽기 검사(check) 시험 + 실행 시험(가짜 board).
import { check, createInterpreter } from './interp.js';
let pass = 0, fail = 0;
const t = (name, code, want) => {   // want: null(오류 없음) | [줄, 메시지 일부]
  let r; try { r = check(code); } catch (e) { r = { ok: false, errors: [{ line: -1, message: 'CRASH ' + e.stack }] }; }
  const e = r.errors[0];
  const ok = want === null ? r.ok : !!e && e.line === want[0] && e.message.includes(want[1]);
  if (ok) pass++; else { fail++; console.log(`✗ ${name}\n   기대: ${JSON.stringify(want)}\n   결과: ${JSON.stringify(r.errors.slice(0, 3))}`); }
};
const W = (body) => `void setup() {\n${body}\n}\nvoid loop() {}\n`;
t('blink', '#include <Servo.h>\n#define LED 13\nvoid setup(){ pinMode(LED, OUTPUT); }\nvoid loop(){ digitalWrite(LED, HIGH); delay(1000); digitalWrite(LED, LOW); delay(1000); }', null);
t('제어문', W('int s = 0; for (int i = 0; i < 10; i++) { if (i % 2 == 0) continue; s += i; }\nwhile (s > 0) s--; do { s++; } while (s < 3);\nswitch (s) { case 1: s = 2; break; default: s = 0; }'), null);
t('함수·재귀·배열·String', 'int a[] = {1,2,3}; float f = 7 / 2.0; String s = "a";\nint fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }\nvoid setup() { Serial.begin(9600); s += fact(3); Serial.println(s + a[0]); int n = s.length(); char c = s.charAt(0); n = (int)f + int(f) + map(n, 0, 10, 0, 100); }', null);
t('라이브러리', 'Servo sv; LiquidCrystal_I2C lcd(0x27, 16, 2); Adafruit_SSD1306 display(128, 64, &Wire, -1);\nvoid setup() { sv.attach(9); sv.write(90); lcd.init(); lcd.print("hi"); display.begin(SSD1306_SWITCHCAPVCC, 0x3C); display.drawLine(0,0,5,5,WHITE); }\nvoid loop() { if (keyPressed("UP")) sv.write(0); float d = readDistance(7, 8); int r = colorRed(); float p = tiltPitch(); unsigned long t = millis(); }', null);
t('세미콜론', W('  int x = 5\n  x = 6;'), [2, '세미콜론']);
t('비슷한 이름', 'int distance = 0;\nvoid setup() {\n  ditance = 3;\n}', [3, "혹시 'distance'"]);
t('대소문자', W('  DigitalWrite(13, HIGH);'), [2, "'digitalWrite'"]);
t('serial 소문자', W('  serial.println(1);'), [2, "'Serial'"]);
t('= 과 ==', W('  int x = 1;\n  if (x = 5) { }'), [3, '==']);
t('중괄호 안 닫힘', 'void setup() {\n  int x = 1;\n', [2, '중괄호']);
t('중괄호 빠짐', 'void setup() {\n  int x = 1;\nvoid loop() {\n}', [3, '닫는 중괄호']);
t('괄호 안 닫힘', W('  pinMode(13, OUTPUT;'), [2, '괄호 (']);
t('쉼표 빠짐', W('  pinMode(13 OUTPUT);'), [2, '쉼표']);
t('포인터', W('  int *p;'), [2, '아직 지원하지 않는 문법이에요: 포인터']);
t('struct', 'struct A { int x; };', [1, '아직 지원하지 않는 문법이에요']);
t('2차원 배열', 'int a[2][3];', [1, '2차원 배열']);
t('goto', W('  goto x;'), [2, 'goto']);
t('인터럽트', W('  attachInterrupt(0, setup, 1);'), [2, '인터럽트']);
t('참조', 'void f(int &a) {}', [1, '참조']);
t('인자 수', W('  digitalWrite(13);'), [2, '2개']);
t('모르는 자료형', W('  Int x = 3;'), [2, "'int'"]);
t('모르는 명령', W('  Serial.printx(1);'), [2, "혹시 'print'"]);
t('글자→숫자', W('  int x = "5";'), [2, 'toInt']);
t('const', 'const int A = 1;\nvoid setup() { A = 2; }', [2, 'const']);
t('함수 밖 문장', 'pinMode(13, OUTPUT);', [1, '함수 밖']);
t('다른 범위', 'void setup() { int k = 1; }\nvoid loop() { k = 2; }', [2, '다른 중괄호']);
t('따옴표', W('  Serial.println("abc);'), [2, '큰따옴표']);
t('#define ;', '#define LED 13;\nvoid setup() {}', [1, '#define']);
t('if 뒤 ;', W('  if (1 > 0); { }'), [2, '바로 뒤에 ;']);
t('break 위치', W('  break;'), [2, 'break']);
t('Setup', 'void Setup() {}\nvoid loop() {}', [1, "'setup'"]);
t('빈 코드', '', null);
// ================= 실행 시험 =================
function fakeBoard(env) {
  const log = []; const pins = {}; let it = null;
  const b = {
    log, pins, setIt(x) { it = x; }, now: () => (it ? it.clock : 0),
    pinMode(p, m) { log.push(['pinMode', p, m, b.now()]); },
    digitalWrite(p, v) { pins[p] = v; log.push(['dw', p, v, b.now()]); },
    analogWrite(p, v) { pins[p] = v; log.push(['aw', p, v, b.now()]); },
    digitalRead(p) { return env.din?.[p] ?? 0; },
    analogRead(p) { return env.ain?.[p] ?? 0; },
    pulseIn(p, lv, to) { log.push(['pulseIn', p, lv, to]); return env.pulse ?? 0; },
    tone(p, f, d) { log.push(['tone', p, f, d]); }, noTone(p) { log.push(['noTone', p]); },
    servoAttach(p) { log.push(['sAttach', p]); }, servoWrite(p, d) { pins['s' + p] = d; log.push(['sWrite', p, d]); },
    servoRead(p) { return pins['s' + p] ?? 0; }, servoDetach(p) { log.push(['sDetach', p]); },
    keyPressed(k) { return !!env.keys?.includes(k); },
    devices(type) { return env.devices?.[type] || []; },
  };
  return b;
}
function run(code, ms = 100, env = {}) {
  const out = []; const warns = [];
  const runtime = { serialIn: env.serialIn || [], serialWrite: (x) => out.push(x), warn: (m) => warns.push(m) };
  const board = fakeBoard(env);
  const it = createInterpreter({ board, runtime, seed: 7 }); board.setIt(it);
  const res = { out: '', log: board.log, pins: board.pins, warns, it, err: null, load: null, ticks: 0 };
  try {
    res.load = it.load(code);
    if (res.load.ok) { const H = 1000 / 60; for (let t = H; t <= ms + 1e-6; t += H) { it.tick(t); res.ticks++; env.onTick?.(t, res, it); } }
  } catch (e) { res.err = { line: e.line, message: e.message, crash: e.name !== 'CodeError' ? e.stack : null }; }
  res.out = out.join('');
  return res;
}
const x = (name, fn) => { let r; try { r = fn(); } catch (e) { r = 'CRASH ' + e.stack; } if (r === true) pass++; else { fail++; console.log(`✗ [실행] ${name}\n   ${typeof r === 'string' ? r : JSON.stringify(r)}`); } };
const S = (body, pre = '') => `${pre}\nvoid setup() {\n Serial.begin(9600);\n${body}\n}\nvoid loop() {}\n`;
const outIs = (name, code, want, ms, env) => x(name, () => { const r = run(code, ms, env); return (!r.err && r.load.ok && r.out === want) || { out: r.out, want, err: r.err, load: r.load }; });
const errIs = (name, code, line, part, ms, env) => x(name, () => { const r = run(code, ms, env); return (!!r.err && !r.err.crash && r.err.line === line && r.err.message.includes(part)) || { err: r.err, out: r.out, load: r.load }; });

const BLINK = 'void setup() {\n pinMode(13, OUTPUT);\n}\nvoid loop() {\n digitalWrite(13, HIGH);\n delay(1000);\n digitalWrite(13, LOW);\n delay(1000);\n}';
x('Blink 1초 간격', () => {
  const r = run(BLINK, 4500); const w = r.log.filter((e) => e[0] === 'dw');
  const ok = w.length === 5 && w.every((e, i) => e[2] === (i % 2 ? 0 : 1) && Math.abs(e[3] - i * 1000) < 1) && r.log[0][0] === 'pinMode' && r.log[0][2] === 1;
  return ok || w;
});
x('Blink: 0.5초 때는 켜져 있고 1.5초 때는 꺼져 있음', () => { const a = run(BLINK, 500).pins[13], b = run(BLINK, 1500).pins[13]; return (a === 1 && b === 0) || [a, b]; });
x('delay 중 tick 은 바로 돌아옴', () => {
  const r = run('void setup() {}\nvoid loop() { delay(100000); }', 5000);
  const m = r.it.machine; const c0 = m.count; r.it.tick(6000); return (m.count === c0 && r.it.clock >= 100000 && r.ticks === 300) || [m.count, c0, r.it.clock];
});
x('while(1){} 이 tick 을 멈추지 않음(문장 상한)', () => {
  const r = run('void setup() { while (1) { } }\nvoid loop() {}', 0); const t0 = Date.now(); r.it.tick(1e9);
  return (r.it.machine.count === 20000 && Date.now() - t0 < 1000 && !r.it.done) || [r.it.machine.count, Date.now() - t0];
});
x('for(;;); 와 빈 loop 도 시계만큼만 실행', () => {
  const a = run('void setup() { for (;;); }\nvoid loop() {}', 1000), b = run('void setup() {}\nvoid loop() {}', 1000);
  return (a.it.clock >= 1000 && a.it.clock < 1001 && b.it.clock >= 1000 && b.it.clock < 1001 && a.ticks === 60) || [a.it.clock, b.it.clock];
});
x('millis 와 delay', () => { const r = run(S('unsigned long a = millis(); delay(250); unsigned long b = millis(); Serial.println(b - a); Serial.println(micros() / 1000 >= 250);'), 400); return r.out === '250\n1\n' || r.out; });
x('setup 한 번, loop 반복', () => { const r = run('int n = 0;\nvoid setup() { Serial.begin(9600); Serial.print("S"); }\nvoid loop() { if (n < 3) { Serial.print(n); n++; } delay(10); }', 200); return r.out === 'S012' || r.out; });
x('loop 가 없어도 오류 아님', () => { const r = run('void setup() { Serial.begin(9600); Serial.print("ok"); }', 100); return (r.out === 'ok' && !r.err && r.it.done) || r; });
outIs('정수 나눗셈과 나머지', S('Serial.println(7 / 2); Serial.println(-7 / 2); Serial.println(7 % 3); Serial.println(-7 % 3); Serial.println(7 / 2.0); int a = 10; a /= 4; Serial.println(a);'), '3\n-3\n1\n-1\n3.50\n2\n');
outIs('int 잘림과 float', S('int a = 3.9; float f = 1 / 2; float g = 1.0 / 2; int b = -2.7; Serial.println(a); Serial.println(f); Serial.println(g); Serial.println(b); Serial.println(g, 3); Serial.println(10 / 4 * 2.0);'), '3\n0.00\n0.50\n-2\n0.500\n4.00\n');
outIs('byte·char·bool·unsigned', S('byte b = 250; b += 10; char c = \'A\'; c++; bool t = 5; unsigned int u = 0; u--; Serial.println(b); Serial.println(c); Serial.println(t); Serial.println(u); Serial.println((int)c); Serial.println(!t);'), '4\nB\n1\n4294967295\n66\n0\n');
outIs('연산자: 비트, 삼항, 증감, 논리', S('int a = 5, b = 3; Serial.println(a & b); Serial.println(a | b); Serial.println(a ^ b); Serial.println(~a); Serial.println(a << 2); Serial.println(a >> 1);\n Serial.println(a > b ? 10 : 20); Serial.println(a++ + ++b); Serial.println(a); Serial.println(a-- - --b); Serial.println(a > 1 && b > 100); Serial.println(a > 100 || b == 3); a %= 3; a *= 7; a -= 1; Serial.println(a);'), '1\n7\n6\n-6\n20\n2\n10\n9\n6\n3\n0\n1\n13\n');
outIs('&& || 는 필요한 만큼만 계산', S('int n = 0; if (0 && n++) { } if (1 || n++) { } Serial.println(n);'), '0\n');
outIs('for·continue·break', S('int s = 0; for (int i = 0; i < 10; i++) { if (i % 2 == 0) continue; if (i > 7) break; s += i; } Serial.println(s);'), '16\n');
outIs('while·do-while', S('int n = 0; while (n < 5) n++; do { n += 10; } while (n < 0); Serial.println(n);'), '15\n');
outIs('중첩 반복문과 break', S('int c = 0; for (int i = 0; i < 4; i++) { for (int j = 0; j < 4; j++) { if (j == 2) break; c++; } } Serial.println(c);'), '8\n');
outIs('switch: case·이어 내려가기·default', S('for (int i = 0; i < 5; i++) { switch (i) { case 0: Serial.print("a"); break; case 1: case 2: Serial.print("b"); case 3: Serial.print("c"); break; default: Serial.print("d"); } } Serial.println();'), 'abcbccd\n');
outIs('switch 안의 continue 와 글자 case', S('char k = \'x\'; for (int i = 0; i < 3; i++) { switch (k) { case \'x\': if (i == 1) continue; Serial.print(i); break; } Serial.print("."); }'), '0.2.');
outIs('if / else if / else', S('for (int i = 0; i < 3; i++) { if (i == 0) Serial.print("z"); else if (i == 1) Serial.print("o"); else Serial.print("t"); }'), 'zot');
outIs('함수와 값 돌려주기', S('Serial.println(add(2, 3)); Serial.println(half(5)); hello(); Serial.println(twice(add(1, 1)) + add(1, twice(2)));', 'int add(int a, int b) { return a + b; }\nfloat half(int x) { return x / 2.0; }\nvoid hello() { Serial.println("hi"); return; }\nint twice(int v) { return v * 2; }'), '5\n2.50\nhi\n9\n');
outIs('재귀: 팩토리얼·피보나치', S('Serial.println(fact(10)); Serial.println(fib(15));', 'long fact(int n) { if (n <= 1) return 1; return n * fact(n - 1); }\nint fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }'), '3628800\n610\n');
outIs('값 전달: 함수 안에서 바꿔도 밖은 그대로', S('int v = 1; change(v); Serial.println(v); Serial.println(g);', 'int g = 5;\nvoid change(int a) { a = 99; g++; }'), '1\n6\n');
outIs('전역·지역·블록 범위와 가리기', S('int a = 2; { int a = 3; Serial.print(a); } Serial.print(a); f(); Serial.println(a);', 'int a = 1;\nvoid f() { Serial.print(a); a = 7; }'), '3212\n');
outIs('static 지역 변수', S('for (int i = 0; i < 3; i++) Serial.print(counter());', 'int counter() { static int n = 10; n++; return n; }'), '111213');
outIs('전역 초기화 식과 #define', S('Serial.println(b); Serial.println(c); Serial.println(LED + 1);', '#define LED 13\nint a = 4;\nint b = a * 2 + LED;\nfloat c = sq(3) / 2.0;'), '21\n4.50\n14\n');
outIs('배열: 초기화·읽기·쓰기·합', S('int s = 0; for (int i = 0; i < 4; i++) s += a[i]; b[2] = s; b[0]++; Serial.println(s); Serial.println(b[0] + b[1] + b[2]); Serial.println(sizeof(a) / sizeof(a[0]));', 'int a[] = {1, 2, 3, 4};\nint b[3];'), '10\n11\n4\n');
outIs('배열을 함수에 넘기면 같이 바뀜', S('fill(a, 3); Serial.print(a[0]); Serial.print(a[1]); Serial.println(a[2]);', 'int a[3];\nvoid fill(int arr[], int n) { for (int i = 0; i < n; i++) arr[i] = i + 5; }'), '567\n');
outIs('char 배열과 float 배열', S('char w[] = "abc"; float f[2] = {1.5}; Serial.println(w); Serial.println(w[1]); Serial.println(f[0] + f[1]);'), 'abc\nb\n1.50\n');
outIs('String: 잇기·길이·비교', S('String s = "ab"; s += "cd"; s += 5; s = s + 1.5 + \'x\'; Serial.println(s); Serial.println(s.length()); Serial.println(s == "abcd51.50x"); Serial.println(s != "q");'), 'abcd51.50x\n10\n1\n1\n');
outIs('String: toInt·charAt·indexOf·substring', S('String s = "hello 42"; Serial.println(s.substring(6).toInt() + 1); Serial.println(s.charAt(1)); Serial.println(s.indexOf("llo")); Serial.println(s.substring(1, 3)); Serial.println(s.indexOf("zz")); s.toUpperCase(); Serial.println(s);'), '43\ne\n2\nel\n-1\nHELLO 42\n');
outIs('String(x) + String(y) (블록 생성 코드)', S('int a = 3; float f = 2.5; Serial.println(String(a) + String(f)); Serial.println(String("v=") + a); Serial.println(String(a) + "," + String(7));'), '32.50\nv=3\n3,7\n');
outIs('(float)(식), (int)x % 3, int(x)', S('int a = 7, b = 2; float x = 7.9; Serial.println((float)(a) / b); Serial.println((int)x % 3); Serial.println(int(x) + 1); Serial.println((float)(a + 1) / (b + 2)); Serial.println(float(a) / 2);'), '3.50\n1\n8\n2.00\n3.50\n');
outIs('map·constrain', S('Serial.println(map(512, 0, 1023, 0, 255)); Serial.println(map(5, 0, 10, 100, 0)); Serial.println(constrain(300, 0, 255)); Serial.println(constrain(-5, 0, 255)); Serial.println(constrain(1.5, 0, 1));'), '127\n50\n255\n0\n1.00\n');
outIs('min max abs sq sqrt pow round floor ceil', S('Serial.println(min(3, 8)); Serial.println(max(3, 8)); Serial.println(abs(-4)); Serial.println(sq(5)); Serial.println(sqrt(16)); Serial.println(pow(2, 10)); Serial.println(round(2.5)); Serial.println(floor(2.7)); Serial.println(ceil(2.1)); Serial.println(sin(0) + cos(0)); Serial.println(PI);'), '3\n8\n4\n25\n4.00\n1024.00\n3\n2.00\n3.00\n1.00\n3.14\n');
x('random 범위와 randomSeed', () => {
  const code = S('randomSeed(42); for (int i = 0; i < 50; i++) { int r = random(10); int q = random(5, 8); if (r < 0 || r > 9 || q < 5 || q > 7) Serial.print("X"); } Serial.print("ok"); randomSeed(1); int a = random(1000); randomSeed(1); Serial.print(a == random(1000));');
  const r = run(code); return r.out === 'ok1' || r.out;
});
outIs('Serial.print 진법·자릿수·println()', S('Serial.print(255, HEX); Serial.print(" "); Serial.print(5, BIN); Serial.print(" "); Serial.print(3.14159, 4); Serial.println(); Serial.print(10, DEC); Serial.println(\'c\'); Serial.println(true);'), 'FF 101 3.1416\n10c\n1\n');
x('Serial.available / read', () => { const r = run(S('while (Serial.available() > 0) { char c = Serial.read(); Serial.print(c); } Serial.print(Serial.read());'), 100, { serialIn: [104, 105] }); return r.out === 'hi-1' || r.out; });
x('핀 읽기와 쓰기', () => {
  const r = run(S('pinMode(2, INPUT_PULLUP); pinMode(9, OUTPUT); Serial.println(digitalRead(2)); Serial.println(analogRead(A0)); analogWrite(9, 300); digitalWrite(LED_BUILTIN, digitalRead(2) == HIGH); digitalWrite(9, !digitalRead(3));'), 100, { din: { 2: 1 }, ain: { 14: 700 } });
  const aw = r.log.find((e) => e[0] === 'aw'); const dws = r.log.filter((e) => e[0] === 'dw');
  return (r.out === '1\n700\n' && aw[1] === 9 && aw[2] === 255 && r.log[0][2] === 2 && dws[0][1] === 13 && dws[0][2] === 1 && dws[1][2] === 1) || [r.out, r.log, r.err];
});
x('tone·noTone·pulseIn(시계가 앞당겨짐)', () => {
  const r = run(S('tone(8, 440); tone(8, 880, 200); noTone(8); unsigned long us = pulseIn(7, HIGH); Serial.println(us); Serial.println(millis());'), 100, { pulse: 5830 });
  return (r.out === '5830\n5\n' && r.log.some((e) => e[0] === 'tone' && e[2] === 880 && e[3] === 200) && r.log.some((e) => e[0] === 'noTone')) || [r.out, r.log];
});
x('readDistance: trig 펄스 + pulseIn, 못 재면 400', () => {
  const a = run(S('float d = readDistance(7, 8); Serial.println(d);'), 100, { pulse: 583 }), b = run(S('Serial.println(readDistance(7, 8));'), 100, {});
  const seq = a.log.map((e) => e[0]).join(',');
  return (a.out === '10.00\n' && b.out === '400.00\n' && seq === 'pinMode,dw,dw,pulseIn' && a.log[3][1] === 8 && a.log[3][3] === 30000) || [a.out, b.out, seq];
});
x('keyPressed', () => { const r = run(S('if (keyPressed("UP")) Serial.print("U"); if (!keyPressed("A")) Serial.print("n");'), 100, { keys: ['UP'] }); return r.out === 'Un' || r.out; });
x('Servo: 전역 이름 servo, attach/write/read/detach', () => {
  const r = run('#include <Servo.h>\nServo servo;\nServo arm;\nvoid setup() { Serial.begin(9600); servo.attach(9); arm.attach(10); servo.write(45); arm.write(200); Serial.println(servo.read()); Serial.println(arm.read()); servo.detach(); }\nvoid loop() {}');
  return (r.out === '45\n180\n' && r.pins.s9 === 45 && r.pins.s10 === 180 && r.log.some((e) => e[0] === 'sDetach' && e[1] === 9)) || [r.out, r.log, r.err, r.load];
});
x('LCD: 전역 이름 lcd, n번째 화면에 연결', () => {
  const mk = () => { const c = []; return { c, begin: (a, b) => c.push(`begin${a}x${b}`), clear: () => c.push('clear'), setCursor: (a, b) => c.push(`cur${a},${b}`), print: (s) => c.push(`p:${s}`), backlight: (on) => c.push(`bl${on}`) }; };
  const l0 = mk(), l1 = mk();
  const r = run('#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);\nLiquidCrystal_I2C second(0x26, 20, 4);\nvoid setup() { lcd.init(); lcd.backlight(); lcd.clear(); lcd.setCursor(3, 1); lcd.print("hi"); lcd.print(12); lcd.print(1.5); second.init(); second.print("b"); lcd.noBacklight(); }\nvoid loop() {}', 100, { devices: { lcd: [l0, l1] } });
  return (l0.c.join('|') === 'begin16x2|bltrue|clear|cur3,1|p:hi|p:12|p:1.50|blfalse' && l1.c.join('|') === 'begin20x4|p:b' && !r.err) || [l0.c, l1.c, r.err, r.load];
});
x('OLED: 전역 이름 display, WHITE, 그리기', () => {
  const c = []; const o = new Proxy({}, { get: (_, k) => (...a) => { c.push(`${String(k)}(${a.join(',')})`); } });
  const r = run('#include <Adafruit_SSD1306.h>\nAdafruit_SSD1306 display(128, 64, &Wire, -1);\nvoid setup() { display.begin(SSD1306_SWITCHCAPVCC, 0x3C); display.clearDisplay(); display.setTextSize(2); display.setTextColor(WHITE); display.setCursor(0, 10); display.print("A"); display.println(7); display.drawPixel(1, 2, WHITE); display.drawLine(0, 0, 5, 5, SSD1306_WHITE); display.drawRect(1, 1, 4, 4, WHITE); display.fillRect(0, 0, 2, 2, BLACK); display.drawCircle(9, 9, 3, WHITE); display.fillCircle(9, 9, 2, 1); display.display(); }\nvoid loop() {}', 100, { devices: { oled: [o] } });
  const want = 'begin()|clearDisplay()|setTextSize(2)|setTextColor(1)|setCursor(0,10)|print(A)|println(7)|drawPixel(1,2,1)|drawLine(0,0,5,5,1)|drawRect(1,1,4,4,1)|fillRect(0,0,2,2,0)|drawCircle(9,9,3,1)|fillCircle(9,9,2,1)|display()';
  return (c.join('|') === want && !r.err) || [c.join('|'), r.err, r.load];
});
x('컬러·기울기 센서', () => { const r = run(S('Serial.println(colorRed()); Serial.println(colorGreen() + colorBlue()); Serial.println(tiltPitch()); Serial.println(tiltRoll() + tiltYaw());'), 100, { devices: { color: [{ read: () => ({ r: 200, g: 10, b: 5 }) }], gyro: [{ read: () => ({ pitch: 12.5, roll: 1, yaw: 2 }) }] } }); return r.out === '200\n15\n12.50\n3.00\n' || r.out; });
x('부품이 없으면 멈추지 않고 0 + 경고 한 번', () => { const r = run('LiquidCrystal_I2C lcd(0x27,16,2);\nvoid setup() { Serial.begin(9600); lcd.init(); lcd.print("a"); lcd.print("b"); Serial.println(colorRed()); Serial.println(tiltPitch()); }\nvoid loop() {}'); return (r.out === '0\n0.00\n' && !r.err && r.warns.filter((w) => w.includes('LCD')).length === 1 && r.warns.length === 3) || [r.out, r.warns, r.err]; });
x('함수 안의 delay 도 시간을 지킴', () => {
  const r = run('void blink(int n) { for (int i = 0; i < n; i++) { digitalWrite(13, HIGH); delay(100); digitalWrite(13, LOW); delay(100); } }\nvoid setup() { pinMode(13, OUTPUT); blink(3); Serial.begin(9600); Serial.print(millis()); }\nvoid loop() {}', 1000);
  const w = r.log.filter((e) => e[0] === 'dw'); return (w.length === 6 && w.every((e, i) => Math.abs(e[3] - i * 100) < 1) && r.out === '600') || [w, r.out];
});
x('지금 실행 중인 줄(line)', () => { const r = run(BLINK, 500); const a = r.it.line; r.it.tick(1500); return (a === 6 && r.it.line === 8) || [a, r.it.line]; });
// ---- 실행 오류 ----
errIs('배열 범위 밖(읽기)', S(' int i = 5;\n Serial.println(a[i]);', 'int a[3];'), 5, '0번부터 2번까지');
errIs('배열 범위 밖(쓰기, 음수)', S(' a[-1] = 3;', 'int a[3];'), 4, "'a'");
errIs('0으로 나누기', S(' int z = 0;\n int q = 10 / z;'), 5, '0으로 나눌 수 없어요');
errIs('0으로 나눈 나머지', S(' int z = 0;\n\n int q = 10 % z;'), 6, '나머지');
errIs('끝없는 재귀', 'void f(int n) {\n f(n + 1);\n}\nvoid setup() {\n f(0);\n}\nvoid loop() {}', 2, '너무 깊이');
errIs('없는 핀', S(' int p = 40;\n digitalWrite(p, HIGH);'), 5, '핀은 없어요');
errIs('loop 안 오류의 줄 번호(시간이 지난 뒤)', 'int a[2];\nint i = 0;\nvoid setup() {}\nvoid loop() {\n delay(100);\n a[i] = 1;\n i++;\n}', 6, '2번 칸', 1000);
errIs('map 범위가 같음', S(' int v = map(5, 3, 3, 0, 9);'), 4, 'map');
x('문법 오류는 load 가 돌려줌(실행 안 함)', () => { const r = run('void setup() {\n int x = 5\n}\nvoid loop() {}'); return (!r.load.ok && r.load.errors[0].line === 2 && r.load.errors[0].message.includes('세미콜론') && r.ticks === 0) || r.load; });
x('미지원 문법도 load 에서 안내', () => { const r = run('void setup() {\n int *p;\n}'); return (!r.load.ok && r.load.errors[0].message.includes('아직 지원하지 않는 문법이에요')) || r.load; });
x('Serial.begin 없이 출력하면 경고(출력은 됨)', () => { const r = run('void setup() { Serial.println(1); }\nvoid loop() {}'); return (r.out === '1\n' && r.warns.some((w) => w.includes('Serial.begin'))) || [r.out, r.warns]; });
x('오류 뒤에는 더 실행하지 않음 / stop', () => { const r = run(S(' int z = 0; z = 1 / z;')); r.it.tick(99999); const q = run(BLINK, 100); q.it.stop(); q.it.tick(5000); return (r.it.done && q.log.filter((e) => e[0] === 'dw').length === 1) || [r.it.done, q.log]; });
x('긴 계산(소수 찾기)도 여러 tick 에 걸쳐 끝남', () => { const r = run(S('int c = 0; for (int n = 2; n < 300; n++) { bool p = true; for (int d = 2; d * d <= n; d++) { if (n % d == 0) { p = false; break; } } if (p) c++; } Serial.println(c);'), 3000); return r.out === '62\n' || [r.out, r.it.clock]; });
console.log(`시험 ${pass + fail}개 중 ${pass}개 통과, ${fail}개 실패`);
process.exit(fail ? 1 : 0);
