// 부품 정의표. 부품마다 핀 이름·설명·크기를 한 곳에 둔다. (3D 모양과 동작은 devices 조각이 등록)
// pins[].role: 'vcc' 전원+, 'gnd' 전원-, 'signal' 신호, 'power' 전력선(모터/배터리)
// size3d: [가로x, 높이y, 깊이z] cm.  기준 방향: 부품 앞(감지 방향)은 +Z, 위는 +Y.
const P = (name, label, role = 'signal') => ({ name, label, role });

const unoPins = [];
for (let i = 0; i <= 13; i++) unoPins.push(P(`D${i}`, `디지털 ${i}번${[3, 5, 6, 9, 10, 11].includes(i) ? ' (세기 조절 가능)' : ''}`));
for (let i = 0; i <= 5; i++) unoPins.push(P(`A${i}`, `아날로그 ${i}번${i === 4 ? ' (SDA)' : i === 5 ? ' (SCL)' : ''}`));
unoPins.push(P('5V', '5V 전원', 'vcc'), P('3V3', '3.3V 전원', 'vcc'), P('GND', 'GND(−)', 'gnd'), P('GND2', 'GND(−)', 'gnd'), P('VIN', '배터리 입력', 'power'));

export const CATALOG = {
  uno: { type: 'uno', label: '아두이노 UNO', category: '보드', desc: '코드를 실행하는 로봇의 두뇌예요.', pins: unoPins, ties: [['GND', 'GND2']], size3d: [6.9, 1.5, 5.3], props: {}, single: true },
  hcsr04: { type: 'hcsr04', label: '초음파 센서', category: '센서', desc: '소리를 쏘아서 앞에 있는 물체까지의 거리를 재요.', pins: [P('VCC', '5V에 연결', 'vcc'), P('TRIG', '초음파 쏘기'), P('ECHO', '돌아온 소리 받기'), P('GND', 'GND에 연결', 'gnd')], size3d: [4.5, 2, 1.5], props: { range: 400 } },
  ir: { type: 'ir', label: 'IR 장애물 센서', category: '센서', desc: '가까이에 물체가 있는지 없는지만 알려 줘요. 물체가 있으면 0(LOW)이 나와요.', pins: [P('VCC', '5V에 연결', 'vcc'), P('GND', 'GND에 연결', 'gnd'), P('OUT', '감지 신호')], size3d: [1.5, 1, 3.2], props: { range: 15 } },
  line: { type: 'line', label: '라인 센서', category: '센서', desc: '바닥이 어두운지 밝은지 알려 줘요. 검은 선 위에서는 값이 커져요.', pins: [P('VCC', '5V에 연결', 'vcc'), P('GND', 'GND에 연결', 'gnd'), P('OUT', '바닥 밝기 신호')], size3d: [1.4, 3, 0.8], props: {} , faces: 'down' },
  ldr: { type: 'ldr', label: '조도 센서', category: '센서', desc: '주변이 얼마나 밝은지 알려 줘요. 밝을수록 값이 커져요.', pins: [P('VCC', '5V에 연결', 'vcc'), P('GND', 'GND에 연결', 'gnd'), P('OUT', '밝기 신호')], size3d: [1.4, 1, 3], props: {} },
  color: { type: 'color', label: '컬러 센서', category: '센서', desc: '앞(또는 아래)에 있는 것의 색을 빨강·초록·파랑 값으로 알려 줘요.', pins: [P('VCC', '5V에 연결', 'vcc'), P('GND', 'GND에 연결', 'gnd'), P('SDA', 'A4에 연결'), P('SCL', 'A5에 연결')], size3d: [2, 2, 0.8], props: {}, i2c: 0x29, faces: 'down' },
  gyro: { type: 'gyro', label: '기울기 센서', category: '센서', desc: '로봇이 얼마나 기울었는지 알려 줘요.', pins: [P('VCC', '5V에 연결', 'vcc'), P('GND', 'GND에 연결', 'gnd'), P('SDA', 'A4에 연결'), P('SCL', 'A5에 연결')], size3d: [2, 0.6, 1.6], props: {}, i2c: 0x68 },
  touch: { type: 'touch', label: '터치 센서', category: '센서', desc: '손을 대면 1(HIGH)이 나와요. 실행 중에 마우스로 눌러요.', pins: [P('VCC', '5V에 연결', 'vcc'), P('GND', 'GND에 연결', 'gnd'), P('OUT', '터치 신호')], size3d: [2.4, 0.5, 2.4], props: {} },
  button: { type: 'button', label: '버튼', category: '센서', desc: '누르는 동안 양쪽 다리가 이어져요. 실행 중에 마우스로 눌러요.', pins: [P('A', '한쪽 다리'), P('B', '반대쪽 다리')], size3d: [1.2, 1, 1.2], props: {} },
  dcmotor: { type: 'dcmotor', label: 'DC 모터', category: '움직임', desc: '바퀴를 계속 돌리는 모터예요. 모터 드라이버를 거쳐서 연결해요.', pins: [P('M1', '모터 선 1', 'power'), P('M2', '모터 선 2', 'power')], size3d: [2.2, 2.2, 6.5], props: { maxRpm: 150 }, viaJoint: true },
  l298n: { type: 'l298n', label: '모터 드라이버', category: '움직임', desc: '아두이노의 약한 신호로 힘센 모터를 돌리게 해 주는 부품이에요.', pins: [P('12V', '배터리 +', 'power'), P('GND', '배터리 − 와 아두이노 GND', 'gnd'), P('5V', '5V 나오는 곳', 'vcc'), P('ENA', 'A쪽 세기'), P('IN1', 'A쪽 방향 1'), P('IN2', 'A쪽 방향 2'), P('IN3', 'B쪽 방향 1'), P('IN4', 'B쪽 방향 2'), P('ENB', 'B쪽 세기'), P('OUT1', 'A쪽 모터 선 1', 'power'), P('OUT2', 'A쪽 모터 선 2', 'power'), P('OUT3', 'B쪽 모터 선 1', 'power'), P('OUT4', 'B쪽 모터 선 2', 'power')], size3d: [4.3, 2.7, 4.3], props: {} },
  servo: { type: 'servo', label: '서보 모터', category: '움직임', desc: '정해 준 각도(0~180도)로 움직이는 모터예요. 팔이나 집게에 써요.', pins: [P('GND', 'GND에 연결', 'gnd'), P('VCC', '5V에 연결', 'vcc'), P('SIG', '각도 신호')], size3d: [2.3, 2.9, 1.2], props: {}, viaJoint: true },
  led: { type: 'led', label: 'LED', category: '표시와 소리', desc: '불이 켜지는 작은 전구예요. 긴 다리(+)에 신호, 짧은 다리(−)는 GND에 연결해요.', pins: [P('A', '긴 다리 (+)'), P('K', '짧은 다리 (−)', 'gnd')], size3d: [0.5, 1, 0.5], props: { color: '#d9583f' } },
  resistor: { type: 'resistor', label: '저항', category: '표시와 소리', desc: '전기가 너무 세게 흐르지 않게 막아 주는 부품이에요. LED 앞에 달아요.', pins: [P('A', '한쪽 다리'), P('B', '반대쪽 다리')], size3d: [0.9, 0.3, 0.3], props: { ohm: 220 }, through: true },
  buzzer: { type: 'buzzer', label: '부저', category: '표시와 소리', desc: '삑 소리를 내요. tone() 으로 음 높이를 정해요.', pins: [P('P', '+ 다리'), P('N', '− 다리', 'gnd')], size3d: [1.2, 1, 1.2], props: {} },
  lcd: { type: 'lcd', label: 'LCD 화면 (16×2)', category: '표시와 소리', desc: '글자를 두 줄(한 줄에 16자) 보여 줘요. 영어와 숫자만 돼요.', pins: [P('GND', 'GND에 연결', 'gnd'), P('VCC', '5V에 연결', 'vcc'), P('SDA', 'A4에 연결'), P('SCL', 'A5에 연결')], size3d: [8, 3.6, 1.2], props: {}, i2c: 0x27 },
  oled: { type: 'oled', label: 'OLED 화면', category: '표시와 소리', desc: '작은 그림과 글자를 그릴 수 있는 화면이에요(128×64점).', pins: [P('GND', 'GND에 연결', 'gnd'), P('VCC', '5V에 연결', 'vcc'), P('SCL', 'A5에 연결'), P('SDA', 'A4에 연결')], size3d: [2.7, 2.7, 0.4], props: {}, i2c: 0x3c },
  battery: { type: 'battery', label: '배터리', category: '전원', desc: '모터를 움직이는 힘을 줘요. 배터리가 없으면 모터가 돌지 않아요.', pins: [P('P', '+ (빨간 선)', 'power'), P('N', '− (검은 선)', 'gnd')], size3d: [6, 1.6, 3.2], props: { volts: 7.4 } },
};
export const CATEGORIES = ['보드', '센서', '움직임', '표시와 소리', '전원'];
export function catalogOf(type) { return CATALOG[type] || null; }
export function pinDef(type, pin) { return CATALOG[type]?.pins.find((p) => p.name === pin) || null; }
/** UNO 핀 이름 정규화. 7, '7', 'D7' → 'D7';  14, 'A0' → 'A0'. 모르는 값은 null. */
export function normPin(x) {
  if (typeof x === 'number' && Number.isFinite(x)) { x = Math.trunc(x); if (x >= 0 && x <= 13) return `D${x}`; if (x >= 14 && x <= 19) return `A${x - 14}`; return null; }
  if (typeof x !== 'string') return null;
  const s = x.trim().toUpperCase();
  if (/^\d+$/.test(s)) return normPin(Number(s));
  if (/^D(\d|1[0-3])$/.test(s) || /^A[0-5]$/.test(s)) return s;
  return null;
}
export function pinNumber(name) { const n = normPin(name); if (!n) return -1; return n[0] === 'D' ? Number(n.slice(1)) : 14 + Number(n.slice(1)); }
export const PWM_PINS = ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'];
