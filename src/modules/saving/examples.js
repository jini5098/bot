// 예제 로봇. 코드로 프로젝트 객체를 만든다(CONTRACT 3·4·7·8·12장, docs/CODE_API.md 범위만 사용).
// 좌표: 앞 = +Z, 위 = +Y, 왼쪽 = +X. 단위 cm.
const FORMAT = 'robotttukttak';
export const Q0 = [0, 0, 0, 1];

// ---------------------------------------------------------------- 부품 붙이는 자세 (devices 조각의 기준)
//   mount.pos = 부품 상자의 **한가운데**. 눕히는 부품(FLAT)은 +Y 가, 나머지는 +Z(감지 방향)가 표면 바깥을 본다.
//   devices 조각이 있으면 그쪽의 dimsOf/surfacePose 를 그대로 쓰고, 없으면 같은 규칙으로 직접 계산한다.
const SIZE = { uno: [6.9, 1.5, 5.3], l298n: [4.3, 2.7, 4.3], battery: [6, 1.6, 3.2], hcsr04: [4.5, 2, 1.5], line: [1.4, 3, 0.8], color: [2, 2, 0.8] };
const FLAT = new Set(['uno', 'l298n', 'battery', 'gyro', 'resistor', 'led', 'button', 'touch', 'buzzer']);
let appRef = null;
/** index.js 가 한 번 불러 준다(다른 조각의 공개 API 를 쓰기 위해). */
export function useApp(app) { appRef = app; }
/** 부품 3D 상자 크기 [x, y, z] */
export function dims(type) {
  const d = appRef?.modules?.devices?.dimsOf?.(type);
  return Array.isArray(d) && d.length === 3 ? d : (SIZE[type] || appRef?.catalog?.CATALOG?.[type]?.size3d || [1, 1, 1]);
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const r3 = (v) => Math.round(v * 1000) / 1000;
function basisQuat(x, y, z) {   // 세 축(열 벡터) → 쿼터니언
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22; let q;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  return q.map((v) => Math.round(v * 1e6) / 1e6);
}
/** 표면 위의 점(point)과 바깥 방향(normal) → 부품 자세 {pos, quat}. devices.surfacePose 와 같은 규칙. */
export function surfacePose(type, point, normal) {
  const dev = appRef?.modules?.devices; const V = appRef?.viewport?.THREE?.Vector3;
  if (dev?.surfacePose && V) {
    try { const r = dev.surfacePose(type, new V(...point), new V(...normal)); if (r?.pos && r?.quat) return { pos: [...r.pos].map(r3), quat: [...r.quat].map((v) => Math.round(v * 1e6) / 1e6) }; } catch (e) { console.warn('[saving] devices.surfacePose 오류, 직접 계산해요', e); }
  }
  const n = norm(normal); const d = dims(type); const flat = FLAT.has(type);
  const hint = Math.abs(flat ? n[2] : n[1]) > 0.95 ? (flat ? [0, 1, 0] : [0, 0, 1]) : (flat ? [0, 0, 1] : [0, 1, 0]);
  const k = dot(hint, n); const side = norm([hint[0] - n[0] * k, hint[1] - n[1] * k, hint[2] - n[2] * k]);
  const y = flat ? n : side; const z = flat ? side : n; const x = cross(y, z);
  const t = (flat ? d[1] : d[2]) / 2;
  return { pos: [r3(point[0] + n[0] * t), r3(point[1] + n[1] * t), r3(point[2] + n[2] * t)], quat: basisQuat(x, y, z) };
}
/** 물체 partId 의 표면 점에 부품을 붙이는 mount 값 */
export function mountOn(type, bodyId, partId, point, normal) { return { bodyId, partId, ...surfacePose(type, point, normal) }; }

const COLORS = { body: '#4f86c6', wheel: '#3b3a37', hub: '#e0a528', caster: '#b9b2a5', plate: '#6c8f5a', turret: '#e0a528', arm: '#d9583f', hand: '#3b3a37', wall: '#cfc4ae', box1: '#d98b4f', box2: '#6c8f5a', box3: '#8d7bb5', line: '#2b2a28' };

function blank(name) {
  const now = Date.now();
  return {
    format: FORMAT, version: 1,
    meta: { name, created: now, modified: now },
    parts: {}, bodies: { base: { id: 'base', name: '몸통' } }, joints: {},
    components: { uno: { id: 'uno', type: 'uno', name: '아두이노 UNO', props: {}, circuit: { x: 80, y: 120, rot: 0 }, mount: null, jointId: null } },
    wires: {},
    code: { mode: 'text', text: '', blocks: null },
    world: { physics: true, map: 'custom', obstacles: {}, floor: { lines: [], patches: [] }, lights: [] },
  };
}
function part(p, id, name, shape, params, pos, color, opts = {}) {
  p.parts[id] = { id, name, bodyId: opts.bodyId || 'base', geom: { type: 'prim', shape, params }, pos, quat: opts.quat || Q0, scale: [1, 1, 1], color, material: opts.material || 'normal', hole: false, group: opts.group || null, hidden: false };
  return id;
}
function body(p, id, name) { p.bodies[id] = { id, name }; return id; }
function comp(p, id, type, name, props, circuit, mount, jointId = null) {
  p.components[id] = { id, type, name, props: props || {}, circuit: { rot: 0, ...circuit }, mount: mount || null, jointId };
  if (jointId && p.joints[jointId]) p.joints[jointId].motorComp = id;
  return id;
}
let wireSeq = 0;
function wire(p, a, b) {
  const [ac, ap] = a.split('.'); const [bc, bp] = b.split('.');
  wireSeq += 1; const id = `w_ex${wireSeq}`;
  p.wires[id] = { id, a: { comp: ac, pin: ap }, b: { comp: bc, pin: bp }, color: null };
}
function wires(p, list) { wireSeq = 0; for (const [a, b] of list) wire(p, a, b); }
function obstacle(p, id, type, pos, size, color, movable = false) { p.world.obstacles[id] = { id, type, pos, quat: Q0, size, color, movable }; }

// ---------------------------------------------------------------- 자동차 공통
const CAR = { w: 12, h: 4, d: 16, bodyY: 4, wheelR: 3.3, wheelW: 2.6, wheelX: 7.6, wheelZ: 4 };

function carBase(name, opts = {}) {
  const p = blank(name);
  const top = CAR.bodyY + CAR.h / 2; const front = CAR.d / 2;
  part(p, 'p_body', '몸통', 'box', { w: CAR.w, h: CAR.h, d: CAR.d, bevel: 0.4 }, [0, CAR.bodyY, 0], COLORS.body, { material: 'light' });
  part(p, 'p_caster', '받침 공', 'sphere', { r: 1 }, [0, 1, -6.5], COLORS.caster, { material: 'light' });
  body(p, 'b_wl', '왼쪽 바퀴'); body(p, 'b_wr', '오른쪽 바퀴');
  part(p, 'p_wl', '왼쪽 바퀴', 'wheel', { r: CAR.wheelR, w: CAR.wheelW }, [CAR.wheelX, CAR.wheelR, CAR.wheelZ], COLORS.wheel, { bodyId: 'b_wl' });
  part(p, 'p_wr', '오른쪽 바퀴', 'wheel', { r: CAR.wheelR, w: CAR.wheelW }, [-CAR.wheelX, CAR.wheelR, CAR.wheelZ], COLORS.wheel, { bodyId: 'b_wr' });
  // 바퀴 관절: 축은 +X(12-6), anchor.x > 0 이 왼쪽
  p.joints.j_wl = { id: 'j_wl', name: '왼쪽 바퀴 관절', type: 'wheel', bodyA: 'base', bodyB: 'b_wl', anchor: [CAR.wheelX, CAR.wheelR, CAR.wheelZ], axis: [1, 0, 0], min: -90, max: 90, motorComp: null, drive: 'left', reverse: false };
  p.joints.j_wr = { id: 'j_wr', name: '오른쪽 바퀴 관절', type: 'wheel', bodyA: 'base', bodyB: 'b_wr', anchor: [-CAR.wheelX, CAR.wheelR, CAR.wheelZ], axis: [1, 0, 0], min: -90, max: 90, motorComp: null, drive: 'right', reverse: false };

  // 부품. 회로 화면 자리는 왼쪽에 UNO, 가운데 드라이버·배터리, 오른쪽에 모터.
  p.components.uno.circuit = { x: 80, y: 200, rot: 0 };
  p.components.uno.mount = mountOn('uno', 'base', 'p_body', [0, top, 3.2], [0, 1, 0]);
  comp(p, 'c_drv', 'l298n', '모터 드라이버', {}, { x: 560, y: 60 }, mountOn('l298n', 'base', 'p_body', [-3.4, top, -2.8], [0, 1, 0]));
  comp(p, 'c_bat', 'battery', '배터리', { volts: 7.4 }, { x: 560, y: 380 }, mountOn('battery', 'base', 'p_body', [2.6, top, -4], [0, 1, 0]));
  comp(p, 'c_ml', 'dcmotor', '왼쪽 모터', { maxRpm: 150 }, { x: 860, y: 40 }, { bodyId: 'base', partId: null, pos: [...p.joints.j_wl.anchor], quat: Q0 }, 'j_wl');
  comp(p, 'c_mr', 'dcmotor', '오른쪽 모터', { maxRpm: 150 }, { x: 860, y: 200 }, { bodyId: 'base', partId: null, pos: [...p.joints.j_wr.anchor], quat: Q0 }, 'j_wr');
  const list = [
    ['c_bat.P', 'c_drv.12V'], ['c_bat.N', 'c_drv.GND'], ['c_drv.GND', 'uno.GND2'],
    ['c_drv.ENA', 'uno.D5'], ['c_drv.IN1', 'uno.D7'], ['c_drv.IN2', 'uno.D8'],
    ['c_drv.IN3', 'uno.D9'], ['c_drv.IN4', 'uno.D10'], ['c_drv.ENB', 'uno.D6'],
    ['c_drv.OUT1', 'c_ml.M1'], ['c_drv.OUT2', 'c_ml.M2'], ['c_drv.OUT3', 'c_mr.M1'], ['c_drv.OUT4', 'c_mr.M2'],
  ];
  if (opts.sonar) {
    comp(p, 'c_sonar', 'hcsr04', '초음파 센서', { range: 400 }, { x: 330, y: 20 }, mountOn('hcsr04', 'base', 'p_body', [0, CAR.bodyY + 0.3, front], [0, 0, 1]));
    list.push(['c_sonar.VCC', 'uno.5V'], ['c_sonar.GND', 'uno.GND'], ['c_sonar.TRIG', 'uno.D2'], ['c_sonar.ECHO', 'uno.D3']);
  }
  if (opts.line) {
    // 몸통 아랫면 앞쪽에 붙여서 바닥을 보게 한다(+Z 가 아래). 센서 끝이 바닥에서 약 1.2cm.
    const bottom = CAR.bodyY - CAR.h / 2; const lz = front - dims('line')[1] / 2 - 0.3;
    comp(p, 'c_linel', 'line', '왼쪽 라인 센서', {}, { x: 330, y: 20 }, mountOn('line', 'base', 'p_body', [1.4, bottom, lz], [0, -1, 0]));
    comp(p, 'c_liner', 'line', '오른쪽 라인 센서', {}, { x: 330, y: 400 }, mountOn('line', 'base', 'p_body', [-1.4, bottom, lz], [0, -1, 0]));
    list.push(['c_linel.VCC', 'uno.5V'], ['c_linel.GND', 'uno.GND'], ['c_linel.OUT', 'uno.A0'], ['c_liner.VCC', 'uno.5V'], ['c_liner.GND', 'uno.GND'], ['c_liner.OUT', 'uno.A1']);
  }
  wires(p, list);
  return p;
}

/** 바퀴 차 코드의 공통 부분(핀 번호와 움직임 함수). pins: {ena,in1,in2,in3,in4,enb} 숫자 */
export function driveCode(pins = {}) {
  const P = { ena: 5, in1: 7, in2: 8, in3: 9, in4: 10, enb: 6, ...pins };
  return `// 왼쪽 바퀴(A쪽)와 오른쪽 바퀴(B쪽)를 움직이는 핀
const int ENA = ${P.ena};   // 왼쪽 바퀴 세기
const int IN1 = ${P.in1};   // 왼쪽 바퀴 방향
const int IN2 = ${P.in2};
const int IN3 = ${P.in3};   // 오른쪽 바퀴 방향
const int IN4 = ${P.in4};
const int ENB = ${P.enb};   // 오른쪽 바퀴 세기

// 왼쪽, 오른쪽 바퀴를 따로 움직여요. 1 = 앞으로, -1 = 뒤로, 0 = 멈춤
void wheels(int left, int right) {
  digitalWrite(IN1, left > 0);
  digitalWrite(IN2, left < 0);
  digitalWrite(IN3, right > 0);
  digitalWrite(IN4, right < 0);
}

// 바퀴 세기를 정해요 (0 ~ 255)
void speed(int power) {
  analogWrite(ENA, power);
  analogWrite(ENB, power);
}

void motorSetup() {
  pinMode(ENA, OUTPUT);
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  pinMode(IN3, OUTPUT);
  pinMode(IN4, OUTPUT);
  pinMode(ENB, OUTPUT);
}
`;
}

/** 장애물 피하기 코드. pins: {trig, echo, ...driveCode 핀} */
export function avoidCode(pins = {}) {
  const P = { trig: 2, echo: 3, ...pins };
  return `// 장애물 피하는 자동차
// 초음파 센서로 앞을 보다가, 가까이에 뭔가 있으면 뒤로 갔다가 돌아요.

const int TRIG = ${P.trig};  // 초음파 쏘기
const int ECHO = ${P.echo};  // 돌아온 소리 받기

${driveCode(P)}
void setup() {
  motorSetup();
  Serial.begin(9600);
  speed(170);
}

void loop() {
  float cm = readDistance(TRIG, ECHO);   // 앞에 있는 물체까지의 거리(cm)
  Serial.print("거리: ");
  Serial.println(cm);

  if (cm < 20) {
    // 너무 가까워요! 뒤로 갔다가 왼쪽으로 돌아요.
    wheels(-1, -1);
    delay(400);
    wheels(-1, 1);
    delay(350);
  } else {
    // 길이 비어 있어요. 앞으로 가요.
    wheels(1, 1);
  }
  delay(50);
}
`;
}

export function lineCode(pins = {}) {
  return `// 라인 따라가는 자동차
// 바닥을 보는 센서 두 개로 검은 선을 따라가요.
// 센서 값은 0 ~ 1023 이고, 검은 선 위에서 커져요.

const int LEFT_EYE = A0;    // 왼쪽 라인 센서
const int RIGHT_EYE = A1;   // 오른쪽 라인 센서
const int DARK = 500;       // 이 값보다 크면 검은 선이에요

${driveCode(pins)}
void setup() {
  motorSetup();
  Serial.begin(9600);
  speed(110);
}

void loop() {
  int left = analogRead(LEFT_EYE);
  int right = analogRead(RIGHT_EYE);

  if (left > DARK && right <= DARK) {
    // 선이 왼쪽에 있어요. 왼쪽 바퀴를 멈추고 왼쪽으로 돌아요.
    wheels(0, 1);
  } else if (right > DARK && left <= DARK) {
    // 선이 오른쪽에 있어요. 오른쪽으로 돌아요.
    wheels(1, 0);
  } else {
    // 선이 가운데에 있어요. 앞으로 가요.
    wheels(1, 1);
  }
  delay(10);
}
`;
}

const ARM_CODE = `// 로봇 팔
// 방향키로 팔을 움직여요.  ← → : 받침 돌리기,  ↑ ↓ : 팔 숙이기

#include <Servo.h>

Servo turnServo;    // 받침을 돌리는 서보 (9번 핀)
Servo armServo;     // 팔을 숙이는 서보 (10번 핀)

int turnAngle = 90; // 서보 각도는 0 ~ 180, 90 이 가운데예요
int armAngle = 90;

void setup() {
  turnServo.attach(9);
  armServo.attach(10);
  turnServo.write(turnAngle);
  armServo.write(armAngle);
  Serial.begin(9600);
  Serial.println("방향키를 눌러 보세요!");
}

void loop() {
  if (keyPressed("LEFT")) {
    turnAngle = turnAngle + 2;
  }
  if (keyPressed("RIGHT")) {
    turnAngle = turnAngle - 2;
  }
  if (keyPressed("UP")) {
    armAngle = armAngle + 2;
  }
  if (keyPressed("DOWN")) {
    armAngle = armAngle - 2;
  }

  // 너무 많이 돌아가지 않게 막아요
  turnAngle = constrain(turnAngle, 0, 180);
  armAngle = constrain(armAngle, 20, 160);

  turnServo.write(turnAngle);
  armServo.write(armAngle);
  delay(20);
}
`;

// ---------------------------------------------------------------- 예제 3개
function buildAvoid() {
  const p = carBase('장애물 피하는 자동차', { sonar: true });
  p.code.text = avoidCode();
  // 빈 방(200×200cm) + 상자 몇 개
  const R = 100, H = 12, T = 3;
  obstacle(p, 'o_wall_n', 'wall', [0, H / 2, R], [2 * R + T, H, T], COLORS.wall);
  obstacle(p, 'o_wall_s', 'wall', [0, H / 2, -R], [2 * R + T, H, T], COLORS.wall);
  obstacle(p, 'o_wall_e', 'wall', [R, H / 2, 0], [T, H, 2 * R + T], COLORS.wall);
  obstacle(p, 'o_wall_w', 'wall', [-R, H / 2, 0], [T, H, 2 * R + T], COLORS.wall);
  obstacle(p, 'o_box1', 'box', [4, 6, 60], [24, 12, 12], COLORS.box1);
  obstacle(p, 'o_box2', 'box', [62, 6, 10], [18, 12, 18], COLORS.box2);
  obstacle(p, 'o_box3', 'box', [-50, 6, -35], [20, 12, 20], COLORS.box3);
  obstacle(p, 'o_box4', 'box', [-45, 6, 60], [16, 12, 16], COLORS.box1);
  return p;
}

function buildLine() {
  const p = carBase('라인 따라가는 자동차', { line: true });
  p.code.text = lineCode();
  // 타원 검은 선. 로봇(원점, +Z 를 봄)이 선 위에서 출발하도록 타원의 오른쪽 끝이 원점을 지난다.
  const a = 45, b = 65, cx = -a, n = 96; const points = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * Math.PI * 2; points.push([Math.round((cx + a * Math.cos(t)) * 100) / 100, Math.round(b * Math.sin(t) * 100) / 100]); }
  p.world.floor.lines.push({ id: 'l_track', points, width: 2.5, color: COLORS.line });
  return p;
}

function buildArm() {
  const p = blank('로봇 팔');
  p.code.text = ARM_CODE;
  const TX = -5;   // 팔이 서 있는 자리(x)
  part(p, 'p_plate', '받침', 'box', { w: 22, h: 2, d: 14, bevel: 0.3 }, [0, 1, 0], COLORS.plate, { material: 'heavy' });
  body(p, 'b_turret', '돌림판'); body(p, 'b_arm', '팔');
  part(p, 'p_turret', '돌림판', 'cylinder', { r: 3, h: 4 }, [TX, 4, 0], COLORS.turret, { bodyId: 'b_turret', material: 'light' });
  part(p, 'p_arm', '팔', 'box', { w: 2, h: 11, d: 2, bevel: 0.3 }, [TX, 11.5, 0], COLORS.arm, { bodyId: 'b_arm', material: 'light', group: 'g_arm' });
  part(p, 'p_hand', '손', 'sphere', { r: 1.6 }, [TX, 18, 0], COLORS.hand, { bodyId: 'b_arm', material: 'light', group: 'g_arm' });
  p.joints.j_turn = { id: 'j_turn', name: '돌림판 관절', type: 'hinge', bodyA: 'base', bodyB: 'b_turret', anchor: [TX, 2, 0], axis: [0, 1, 0], min: -90, max: 90, motorComp: null, drive: null, reverse: false };
  p.joints.j_arm = { id: 'j_arm', name: '팔 관절', type: 'hinge', bodyA: 'b_turret', bodyB: 'b_arm', anchor: [TX, 6.5, 0], axis: [1, 0, 0], min: -90, max: 90, motorComp: null, drive: null, reverse: false };
  p.components.uno.circuit = { x: 80, y: 200, rot: 0 };
  p.components.uno.mount = mountOn('uno', 'base', 'p_plate', [5.5, 2, 2.2], [0, 1, 0]);
  comp(p, 'c_bat', 'battery', '배터리', { volts: 7.4 }, { x: 560, y: 400 }, mountOn('battery', 'base', 'p_plate', [5.5, 2, -4.4], [0, 1, 0]));
  comp(p, 'c_s1', 'servo', '돌림판 서보', {}, { x: 560, y: 40 }, { bodyId: 'base', partId: null, pos: [...p.joints.j_turn.anchor], quat: Q0 }, 'j_turn');
  comp(p, 'c_s2', 'servo', '팔 서보', {}, { x: 560, y: 220 }, { bodyId: 'b_turret', partId: null, pos: [...p.joints.j_arm.anchor], quat: Q0 }, 'j_arm');
  wires(p, [
    ['c_s1.GND', 'uno.GND'], ['c_s1.VCC', 'uno.5V'], ['c_s1.SIG', 'uno.D9'],
    ['c_s2.GND', 'uno.GND'], ['c_s2.VCC', 'uno.5V'], ['c_s2.SIG', 'uno.D10'],
    ['c_bat.P', 'uno.VIN'], ['c_bat.N', 'uno.GND2'],
  ]);
  return p;
}

export const EXAMPLES = [
  {
    id: 'avoid', name: '장애물 피하는 자동차', level: '쉬움', build: buildAvoid,
    summary: '초음파 센서로 앞을 보고, 벽이나 상자를 만나면 스스로 피해 다녀요.',
    learn: ['초음파 센서로 거리를 재는 법', '모터 드라이버로 바퀴 두 개를 따로 돌리는 법', '"만약 ~라면"(if)으로 로봇이 스스로 정하게 하는 법'],
    tryIt: ['▶ 실행을 누르고 로봇이 상자를 피하는지 지켜봐요.', '코딩에서 20 을 40 으로 바꾸면 더 멀리서 피해요.', '작업장에서 상자를 더 놓아 길을 어렵게 만들어 봐요.'],
  },
  {
    id: 'line', name: '라인 따라가는 자동차', level: '보통', build: buildLine,
    summary: '바닥을 보는 센서 두 개로 검은 선을 따라 한 바퀴 돌아요.',
    learn: ['라인 센서가 검은색과 밝은색을 구별하는 법', '센서 두 개의 값을 견주어 방향을 고치는 법', '아날로그 값(0~1023)을 읽는 법'],
    tryIt: ['▶ 실행을 누르고 선을 따라가는지 봐요.', '코딩에서 speed(110) 의 숫자를 키우면 빨라져요. 너무 빠르면 선을 놓쳐요!', '작업장에서 검은 선을 직접 그려서 새 길을 만들어 봐요.'],
  },
  {
    id: 'arm', name: '로봇 팔', level: '쉬움', build: buildArm,
    summary: '서보 모터 두 개로 움직이는 팔이에요. 방향키로 직접 움직여요.',
    learn: ['서보 모터가 정해 준 각도로 움직이는 법', '경첩 관절로 팔을 만드는 법', '키보드로 로봇을 조종하는 법'],
    tryIt: ['▶ 실행을 누른 다음 방향키 ← → ↑ ↓ 를 눌러요.', '코딩에서 2 를 5 로 바꾸면 팔이 더 빨리 움직여요.', '관절 모드에서 팔을 하나 더 달아 봐요.'],
  },
];

/** 예제 프로젝트 객체를 새로 만든다. 없는 id 면 null */
export function buildExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id); if (!ex) return null;
  return ex.build();
}
