// interpreter 조각: 아두이노 코드 실행기 + 글자 코드 창 + 시리얼 모니터 + 코드 도움말.
import { check, compile, createInterpreter } from './interp.js';
import { BUILTINS } from './builtins.js';
import { buildPanels } from './panel.js';

// [묶음, 이름, 쓰는 모양, 한 줄 설명, 예시(누르면 들어가는 글)]
const HELP = [
  ['핀', 'pinMode', 'pinMode(핀, OUTPUT)', '핀을 내보내기(OUTPUT)나 읽기(INPUT)로 정해요. setup 안에서 써요.', 'pinMode(13, OUTPUT);'],
  ['핀', 'digitalWrite', 'digitalWrite(핀, HIGH)', '핀을 켜요(HIGH) 또는 꺼요(LOW).', 'digitalWrite(13, HIGH);'],
  ['핀', 'digitalRead', 'digitalRead(핀)', '핀이 켜져 있으면 1, 꺼져 있으면 0 을 알려 줘요.', 'digitalRead(2)'],
  ['핀', 'analogRead', 'analogRead(A0)', 'A0~A5 핀의 세기를 0~1023 으로 읽어요.', 'analogRead(A0)'],
  ['핀', 'analogWrite', 'analogWrite(핀, 0~255)', '핀의 세기를 0~255 로 조절해요. 3, 5, 6, 9, 10, 11번만 돼요.', 'analogWrite(9, 128);'],
  ['시간', 'delay', 'delay(시간)', '잠깐 기다려요. 1000 이 1초예요.', 'delay(1000);'],
  ['시간', 'millis', 'millis()', '실행을 시작한 뒤 지난 시간(1000 = 1초)을 알려 줘요.', 'millis()'],
  ['시간', 'delayMicroseconds', 'delayMicroseconds(시간)', '아주 잠깐 기다려요. 1000 이 0.001초예요.', 'delayMicroseconds(10);'],
  ['시간', 'micros', 'micros()', '지난 시간을 아주 잘게(100만 = 1초) 알려 줘요.', 'micros()'],
  ['소리·펄스', 'tone', 'tone(핀, 음 높이)', '부저로 소리를 내요. 음 높이 262 가 도, 294 레, 330 미예요.', 'tone(8, 262, 300);'],
  ['소리·펄스', 'noTone', 'noTone(핀)', '부저 소리를 꺼요.', 'noTone(8);'],
  ['소리·펄스', 'pulseIn', 'pulseIn(핀, HIGH)', '핀이 켜져 있던 시간을 재요(초음파 센서에 써요).', 'pulseIn(8, HIGH)'],
  ['계산', 'map', 'map(값, 0, 1023, 0, 255)', '값의 범위를 다른 범위로 바꿔요.', 'map(analogRead(A0), 0, 1023, 0, 255)'],
  ['계산', 'constrain', 'constrain(값, 최소, 최대)', '값이 최소와 최대 사이를 벗어나지 않게 해요.', 'constrain(x, 0, 255)'],
  ['계산', 'random', 'random(최소, 최대)', '최소부터 최대 바로 앞까지에서 아무 수나 하나 골라요.', 'random(1, 7)'],
  ['계산', 'min', 'min(값1, 값2)', '둘 중 작은 값이에요.', 'min(a, b)'],
  ['계산', 'max', 'max(값1, 값2)', '둘 중 큰 값이에요.', 'max(a, b)'],
  ['계산', 'abs', 'abs(값)', '음수를 양수로 바꿔요(절댓값).', 'abs(x)'],
  ['계산', 'sqrt', 'sqrt(값)', '제곱근을 구해요.', 'sqrt(16)'],
  ['계산', 'pow', 'pow(값, 몇 번)', '값을 여러 번 곱해요. pow(2, 3) 은 8 이에요.', 'pow(2, 3)'],
  ['계산', 'round', 'round(값)', '소수를 가까운 정수로 바꿔요(반올림).', 'round(2.6)'],
  ['시리얼', 'Serial.begin', 'Serial.begin(9600)', '시리얼 모니터를 쓰기 시작해요. setup 안에 한 번 써요.', 'Serial.begin(9600);'],
  ['시리얼', 'Serial.println', 'Serial.println(값)', '값을 시리얼 모니터에 쓰고 줄을 바꿔요.', 'Serial.println("안녕");'],
  ['시리얼', 'Serial.print', 'Serial.print(값)', '값을 시리얼 모니터에 써요(줄은 안 바꿔요).', 'Serial.print(x);'],
  ['시리얼', 'Serial.available', 'Serial.available()', '시리얼 모니터에서 보낸 글자가 몇 개 남았는지 알려 줘요.', 'Serial.available()'],
  ['시리얼', 'Serial.read', 'Serial.read()', '시리얼 모니터에서 보낸 글자를 하나 꺼내요.', 'Serial.read()'],
  ['서보 모터', 'Servo', 'Servo myservo;', '서보 모터를 쓸 준비를 해요. 코드 맨 위(함수 밖)에 써요.', 'Servo myservo;'],
  ['서보 모터', 'attach', 'myservo.attach(핀)', '서보 모터가 꽂힌 핀을 알려 줘요. setup 안에서 써요.', 'myservo.attach(9);'],
  ['서보 모터', 'write', 'myservo.write(각도)', '서보 모터를 0~180 도로 돌려요.', 'myservo.write(90);'],
  ['서보 모터', 'read', 'myservo.read()', '서보 모터가 지금 몇 도인지 알려 줘요.', 'myservo.read()'],
  ['LCD 화면', 'LiquidCrystal_I2C', 'LiquidCrystal_I2C lcd(0x27, 16, 2);', 'LCD 화면을 쓸 준비를 해요. 코드 맨 위(함수 밖)에 써요.', 'LiquidCrystal_I2C lcd(0x27, 16, 2);'],
  ['LCD 화면', 'lcd.init', 'lcd.init(); lcd.backlight();', '화면을 켜고 불을 밝혀요. setup 안에서 써요.', 'lcd.init();\n  lcd.backlight();'],
  ['LCD 화면', 'lcd.setCursor', 'lcd.setCursor(칸, 줄)', '글자를 쓸 자리를 정해요. 첫 칸, 첫 줄이 0 이에요.', 'lcd.setCursor(0, 0);'],
  ['LCD 화면', 'lcd.print', 'lcd.print(값)', '화면에 글자나 숫자를 써요.', 'lcd.print("Hello");'],
  ['LCD 화면', 'lcd.clear', 'lcd.clear()', '화면의 글자를 모두 지워요.', 'lcd.clear();'],
  ['OLED 화면', 'Adafruit_SSD1306', 'Adafruit_SSD1306 display(128, 64);', 'OLED 화면을 쓸 준비를 해요. 코드 맨 위(함수 밖)에 써요.', 'Adafruit_SSD1306 display(128, 64);'],
  ['OLED 화면', 'display.begin', 'display.begin()', '화면을 켜요. setup 안에서 써요.', 'display.begin();'],
  ['OLED 화면', 'display.clearDisplay', 'display.clearDisplay()', '그린 것을 모두 지워요.', 'display.clearDisplay();'],
  ['OLED 화면', 'display.display', 'display.display()', '지금까지 그린 것을 화면에 보여 줘요. 그린 뒤에 꼭 써요.', 'display.display();'],
  ['OLED 화면', 'display.print', 'display.setCursor(x, y); display.print(값)', '자리를 정하고 글자를 써요.', 'display.setTextColor(WHITE);\n  display.setCursor(0, 0);\n  display.print("Hello");'],
  ['OLED 화면', 'display.drawLine', 'display.drawLine(x0, y0, x1, y1, WHITE)', '두 점을 잇는 선을 그려요.', 'display.drawLine(0, 0, 127, 63, WHITE);'],
  ['OLED 화면', 'display.drawRect', 'display.drawRect(x, y, 너비, 높이, WHITE)', '네모를 그려요. fillRect 는 속을 채워요.', 'display.drawRect(10, 10, 40, 20, WHITE);'],
  ['OLED 화면', 'display.drawCircle', 'display.drawCircle(x, y, 반지름, WHITE)', '동그라미를 그려요. fillCircle 은 속을 채워요.', 'display.drawCircle(64, 32, 10, WHITE);'],
  ['OLED 화면', 'display.drawPixel', 'display.drawPixel(x, y, WHITE)', '점 하나를 찍어요.', 'display.drawPixel(10, 10, WHITE);'],
  ['글자(String)', 'String', 'String s = "글자";', '글자를 담는 변수를 만들어요. + 로 이어 붙일 수 있어요.', 'String s = "abc";'],
  ['글자(String)', 'length', 's.length()', '글자가 몇 개인지 알려 줘요.', 's.length()'],
  ['글자(String)', 'toInt', 's.toInt()', '글자 "123" 을 숫자 123 으로 바꿔요.', 's.toInt()'],
  ['글자(String)', 'substring', 's.substring(시작, 끝)', '글자의 한 부분만 잘라 내요.', 's.substring(0, 2)'],
  ['글자(String)', 'indexOf', 's.indexOf("찾을 글자")', '찾는 글자가 몇 번째에 있는지 알려 줘요. 없으면 -1 이에요.', 's.indexOf("a")'],
  ['글자(String)', 'charAt', 's.charAt(번호)', '그 자리의 글자 하나를 꺼내요. 첫 글자가 0번이에요.', 's.charAt(0)'],
  ['로봇뚝딱 전용', 'keyPressed', 'keyPressed("UP")', '키보드의 키가 눌려 있으면 참이에요. "UP" "DOWN" "LEFT" "RIGHT" "SPACE" "A"~"Z" "0"~"9"', 'keyPressed("UP")'],
  ['로봇뚝딱 전용', 'readDistance', 'readDistance(TRIG 핀, ECHO 핀)', '초음파 센서로 앞에 있는 물체까지의 거리(cm)를 재요.', 'readDistance(7, 8)'],
  ['로봇뚝딱 전용', 'colorRed', 'colorRed()', '컬러 센서가 본 빨강의 세기(0~255)예요. colorGreen(), colorBlue() 도 있어요.', 'colorRed()'],
  ['로봇뚝딱 전용', 'tiltPitch', 'tiltPitch()', '로봇이 앞뒤로 기운 각도예요. tiltRoll() 은 좌우, tiltYaw() 는 도는 방향이에요.', 'tiltPitch()'],
];
/** 함수 설명 목록: {name, usage, desc, example, group}. 설명이 있는 것(도움말에 나오는 것) 뒤에 나머지 기본 함수가 이름·모양만 붙는다. */
export const FUNCTIONS = [
  ...HELP.map(([group, name, usage, desc, example]) => ({ name, usage, desc, example, group })),
  ...Object.entries(BUILTINS).filter(([name]) => !HELP.some((x) => x[1] === name)).map(([name, b]) => ({ name, usage: b.hint || `${name}()`, desc: '', example: `${name}()`, group: '그 밖' })),
];
export { check, compile, createInterpreter };

export async function init(app) {
  let current = null;   // 지금 실행 중인 실행기
  app.runtime.registerInterpreter(({ board, runtime }) => {
    const it = createInterpreter({ board, runtime });
    return {
      load(text) { const r = it.load(text); if (r.ok) current = it; return r; },
      tick(untilMs) { it.tick(untilMs); },
      stop() { it.stop(); if (current === it) current = null; },
    };
  });
  let panels = null;
  try { panels = buildPanels(app, { check, FUNCTIONS, currentLine: () => (current && !current.done ? current.line : null) }); }
  catch (e) { console.error('[interpreter] 코드 창을 만들지 못했어요', e); }
  return {
    check, compile, createInterpreter, FUNCTIONS,
    /** 지금 글자 창에 보이는 코드(아직 저장 전인 입력 포함) */
    getText() { return panels ? panels.getText() : app.store.project.code.text || ''; },
    /** 코드를 통째로 바꾼다(실행 중에는 실패 → false). */
    setText(text) { return app.store.update('코드', ['code'], (p) => { p.code.text = String(text ?? ''); }, { history: false }); },
    /** 지금 실행 중인 줄 번호(없으면 null) */
    currentLine() { return current && !current.done ? current.line : null; },
    panels,
  };
}
