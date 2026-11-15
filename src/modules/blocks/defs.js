// 블록 모양(정의), 도구 상자, 테마. 코드로 바꾸는 일은 gen.js 가 한다.

// 분류별 색 (단색, 차분하게)
export const COLORS = {
  start: '#c9912a', flow: '#d2743f', pin: '#5b8ba6', sensor: '#3d9a8b', move: '#3f7fd1',
  show: '#9068bd', math: '#5c9a4c', variable: '#cf5f7e', func: '#6f6ac8', key: '#8c7654', text: '#63799a',
};

const NONE = '(부품 없음)';
const GONE = '(지워진 부품)';
const DIGITAL = []; for (let i = 0; i <= 13; i++) DIGITAL.push([`${i}`, `${i}`]);
const DIGITAL_ALL = [...DIGITAL]; for (let i = 0; i <= 5; i++) DIGITAL_ALL.push([`A${i}`, `A${i}`]);
const PWM = [3, 5, 6, 9, 10, 11].map((n) => [`${n}`, `${n}`]);
const ANALOG = []; for (let i = 0; i <= 5; i++) ANALOG.push([`A${i}`, `A${i}`]);
const KEYS = [['↑', 'UP'], ['↓', 'DOWN'], ['←', 'LEFT'], ['→', 'RIGHT'], ['스페이스', 'SPACE']];
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') KEYS.push([c, c]);
export const NOTES = [['도', '262'], ['레', '294'], ['미', '330'], ['파', '349'], ['솔', '392'], ['라', '440'], ['시', '494'], ['높은 도', '523'], ['높은 레', '587'], ['높은 미', '659']];

const num = (name) => ({ type: 'input_value', name, check: 'Number' });
const bool = (name) => ({ type: 'input_value', name, check: 'Boolean' });
const any = (name) => ({ type: 'input_value', name });
const dd = (name, options) => ({ type: 'field_dropdown', name, options });
const comp = (compType) => ({ type: 'rt_comp', name: 'COMP', compType });
const stmt = (name) => ({ type: 'input_statement', name });
const row = { type: 'input_dummy' };

// 문장 블록(위아래로 끼우는 블록)
const S = (type, style, message0, args0, tooltip, extra = {}) => ({ type, style, message0, args0, tooltip, previousStatement: null, nextStatement: null, inputsInline: true, ...extra });
// 값 블록(동그란/뾰족한 블록)
const V = (type, style, output, message0, args0, tooltip, extra = {}) => ({ type, style, message0, args0, tooltip, output, inputsInline: true, ...extra });

export const BLOCK_DEFS = [
  // ---- 시작 ----
  { type: 'rt_setup', style: 'start_blocks', message0: '처음에 한 번 하기 %1 %2', args0: [row, stmt('DO')], tooltip: '실행을 누르면 맨 처음에 딱 한 번만 해요.\n준비할 일을 여기에 넣어요.' },
  { type: 'rt_loop', style: 'start_blocks', message0: '계속 반복하기 %1 %2', args0: [row, stmt('DO')], tooltip: '안에 넣은 블록을 위에서 아래로 하고,\n끝나면 다시 처음부터 계속 반복해요.' },

  // ---- 흐름 ----
  S('rt_wait', 'flow_blocks', '%1 초 기다리기', [num('SEC')], '정한 시간만큼 아무것도 안 하고 기다려요.\n0.5 를 넣으면 반 초예요.'),
  S('rt_if', 'flow_blocks', '만약 %1 라면 %2 %3', [bool('COND'), row, stmt('DO')], '뾰족한 칸에 끼운 말이 맞을 때만 안의 블록을 해요.\n예) 만약 거리 < 10 라면 멈추기'),
  S('rt_ifelse', 'flow_blocks', '만약 %1 라면 %2 %3 아니면 %4 %5', [bool('COND'), row, stmt('DO'), row, stmt('ELSE')], '말이 맞으면 위쪽 블록을, 틀리면 아래쪽 블록을 해요.\n둘 중 하나만 해요.'),
  S('rt_repeat', 'flow_blocks', '%1 번 반복하기 %2 %3', [num('TIMES'), row, stmt('DO')], '안의 블록을 정한 횟수만큼 되풀이해요.\n예) 3 번 반복하면 세 번 하고 다음으로 넘어가요.'),
  S('rt_while', 'flow_blocks', '%1 인 동안 반복하기 %2 %3', [bool('COND'), row, stmt('DO')], '말이 맞는 동안 안의 블록을 계속 되풀이해요.\n말이 틀리게 되면 다음 블록으로 넘어가요.'),
  S('rt_wait_until', 'flow_blocks', '%1 일 때까지 기다리기', [bool('COND')], '말이 맞게 될 때까지 다음 블록으로 가지 않고 기다려요.\n예) 버튼이 눌릴 때까지 기다리기'),
  S('rt_break', 'flow_blocks', '반복 멈추기', [], '지금 돌고 있는 "반복하기" 블록을 바로 빠져나가요.', { nextStatement: undefined }),
  V('rt_timer', 'flow_blocks', 'Number', '시작하고 지난 시간(초)', [], '실행을 누른 뒤로 몇 초가 지났는지 알려 줘요.'),

  // ---- 핀 ----
  S('rt_pin_write', 'pin_blocks', '디지털 핀 %1 을 %2', [dd('PIN', DIGITAL_ALL), dd('STATE', [['켜기', 'HIGH'], ['끄기', 'LOW']])], '아두이노의 핀에 전기를 보내거나(켜기) 끊어요(끄기).\n그 핀에 연결한 LED 같은 부품이 켜지고 꺼져요.'),
  S('rt_pin_pwm', 'pin_blocks', '핀 %1 세기를 %2 (으)로', [dd('PIN', PWM), num('VALUE')], '핀에 보내는 전기의 세기를 0(꺼짐)~255(가장 셈)로 정해요.\n3, 5, 6, 9, 10, 11번 핀만 돼요.'),
  V('rt_pin_read', 'pin_blocks', ['Boolean', 'Number'], '디지털 핀 %1 읽기', [dd('PIN', DIGITAL_ALL)], '핀에 전기가 들어오면 1, 아니면 0 이에요.\n버튼이나 센서가 연결된 핀을 읽을 때 써요.'),
  V('rt_pin_aread', 'pin_blocks', 'Number', '아날로그 핀 %1 읽기', [dd('PIN', ANALOG)], '핀에 들어오는 전기의 세기를 0~1023 숫자로 알려 줘요.'),

  // ---- 센서 ----
  V('rt_ultra', 'sensor_blocks', 'Number', '%1 거리(cm)', [comp('hcsr04')], '앞에 있는 물체까지의 거리를 cm 로 알려 줘요.\n너무 멀어서 못 재면 400 이 나와요.'),
  V('rt_ir', 'sensor_blocks', 'Boolean', '%1 앞에 물체가 있는가?', [comp('ir')], '센서 바로 앞에 물체가 있으면 "맞다"예요.\n가까운 장애물을 알아챌 때 써요.'),
  V('rt_line_on', 'sensor_blocks', 'Boolean', '%1 아래가 검은 선인가?', [comp('line')], '센서가 검은 선 위에 있으면 "맞다"예요.\n선 따라가기 로봇에 써요.'),
  V('rt_line_value', 'sensor_blocks', 'Number', '%1 값', [comp('line')], '바닥이 어두울수록 큰 숫자(0~1023)가 나와요.'),
  V('rt_ldr', 'sensor_blocks', 'Number', '%1 밝기', [comp('ldr')], '주변이 밝을수록 큰 숫자(0~1023)가 나와요.\n어두워지면 불을 켜는 로봇에 써요.'),
  V('rt_button', 'sensor_blocks', 'Boolean', '%1 눌렸는가?', [comp('button')], '버튼을 누르고 있으면 "맞다"예요.\n실행 중에 마우스로 버튼을 눌러요.'),
  V('rt_touch', 'sensor_blocks', 'Boolean', '%1 에 손이 닿았는가?', [comp('touch')], '터치 센서를 만지고 있으면 "맞다"예요.\n실행 중에 마우스로 센서를 눌러요.'),
  V('rt_color', 'sensor_blocks', 'Number', '컬러 센서 %1 값', [dd('CH', [['빨강', 'Red'], ['초록', 'Green'], ['파랑', 'Blue']])], '센서가 본 색에 그 색이 얼마나 들어 있는지 0~255 로 알려 줘요.'),
  V('rt_tilt', 'sensor_blocks', 'Number', '기울기 센서 %1 각도', [dd('AXIS', [['앞뒤 기울기', 'Pitch'], ['좌우 기울기', 'Roll'], ['도는 방향', 'Yaw']])], '로봇이 얼마나 기울었는지 도(°)로 알려 줘요.\n똑바로 서 있으면 0 이에요.'),

  // ---- 움직임 ----
  S('rt_drive', 'move_blocks', '%1 세기 %2', [dd('DIR', [['앞으로 가기', 'F'], ['뒤로 가기', 'B'], ['왼쪽으로 돌기', 'L'], ['오른쪽으로 돌기', 'R']]), num('SPEED')], '왼쪽·오른쪽 바퀴를 함께 돌려서 로봇을 움직여요.\n세기는 0~255 예요. "멈추기"를 만날 때까지 계속 가요.'),
  S('rt_drive_for', 'move_blocks', '%1 를 %2 초 동안 하기  세기 %3', [dd('DIR', [['앞으로 가기', 'F'], ['뒤로 가기', 'B'], ['왼쪽으로 돌기', 'L'], ['오른쪽으로 돌기', 'R']]), num('SEC'), num('SPEED')], '정한 시간만큼 움직인 다음 스스로 멈춰요.'),
  S('rt_drive_lr', 'move_blocks', '왼쪽 바퀴 %1 오른쪽 바퀴 %2 세기로 가기', [num('LEFT'), num('RIGHT')], '두 바퀴의 세기를 따로 정해요(-255~255).\n음수면 뒤로 돌아요. 세기가 다르면 부드럽게 휘어서 가요.'),
  S('rt_drive_stop', 'move_blocks', '멈추기', [], '양쪽 바퀴를 모두 멈춰요.\n"앞으로 가기" 다음에 이 블록이 없으면 계속 가요.'),
  S('rt_motor', 'move_blocks', '%1 을 %2 세기 %3', [comp('dcmotor'), dd('DIR', [['앞으로', 'F'], ['뒤로', 'B']]), num('SPEED')], '모터 하나를 골라서 돌려요. 세기는 0~255 예요.\n"멈추기"를 만날 때까지 계속 돌아요.'),
  S('rt_motor_stop', 'move_blocks', '%1 멈추기', [comp('dcmotor')], '고른 모터를 멈춰요.'),
  S('rt_servo', 'move_blocks', '%1 을 %2 도로', [comp('servo')], '서보 모터를 정한 각도(0~180도)로 움직여요.\n팔이나 집게를 움직일 때 써요.'),

  // ---- 표시와 소리 ----
  S('rt_led', 'show_blocks', '%1 %2', [comp('led'), dd('STATE', [['켜기', 'ON'], ['끄기', 'OFF']])], 'LED 불을 켜거나 꺼요.\n깜빡이게 하려면 사이에 "기다리기"를 넣어요.'),
  S('rt_led_bright', 'show_blocks', '%1 밝기를 %2 (으)로', [comp('led'), num('VALUE')], 'LED 밝기를 0(꺼짐)~255(가장 밝음)로 정해요.\n3, 5, 6, 9, 10, 11번 핀에 연결해야 돼요.'),
  S('rt_buzzer', 'show_blocks', '%1 %2 Hz 소리를 %3 초 내기', [comp('buzzer'), num('HZ'), num('SEC')], '숫자가 클수록 높은 소리가 나요.\n"계이름" 블록을 끼우면 도레미를 낼 수 있어요.'),
  S('rt_buzzer_off', 'show_blocks', '%1 소리 끄기', [comp('buzzer')], '부저에서 나던 소리를 꺼요.'),
  V('rt_note', 'show_blocks', 'Number', '계이름 %1', [dd('NOTE', NOTES)], '도레미파솔라시도의 소리 높이(Hz)예요.\n부저 블록의 Hz 칸에 끼워요.'),
  S('rt_lcd_print', 'show_blocks', '%1 에 %2 쓰기  줄 %3 칸 %4', [comp('lcd'), any('TEXT'), dd('ROW', [['1', '1'], ['2', '2']]), num('COL')], 'LCD 화면의 정한 줄, 정한 칸부터 글자를 써요.\n영어와 숫자만 보여요.'),
  S('rt_lcd_clear', 'show_blocks', '%1 지우기', [comp('lcd')], 'LCD 화면에 쓴 글자를 모두 지워요.'),
  S('rt_oled_text', 'show_blocks', '%1 에 글자 %2 쓰기  x %3 y %4 크기 %5', [comp('oled'), any('TEXT'), num('X'), num('Y'), dd('SIZE', [['1', '1'], ['2', '2'], ['3', '3']])], 'OLED 화면의 (x, y) 자리에 글자를 써요.\n"보여 주기"를 해야 화면에 나와요.'),
  S('rt_oled_pixel', 'show_blocks', '%1 에 점 찍기  x %2 y %3', [comp('oled'), num('X'), num('Y')], '화면에 점 하나를 찍어요. x 는 0~127, y 는 0~63 이에요.'),
  S('rt_oled_line', 'show_blocks', '%1 에 선 긋기  x %2 y %3 에서 x %4 y %5 까지', [comp('oled'), num('X0'), num('Y0'), num('X1'), num('Y1')], '두 점을 잇는 선을 그어요.\n"보여 주기"를 해야 화면에 나와요.'),
  S('rt_oled_rect', 'show_blocks', '%1 에 %2 네모  x %3 y %4 가로 %5 세로 %6', [comp('oled'), dd('FILL', [['빈', 'draw'], ['채운', 'fill']]), num('X'), num('Y'), num('W'), num('H')], '네모를 그려요. (x, y)는 왼쪽 위 꼭짓점이에요.'),
  S('rt_oled_circle', 'show_blocks', '%1 에 %2 동그라미  x %3 y %4 반지름 %5', [comp('oled'), dd('FILL', [['빈', 'draw'], ['채운', 'fill']]), num('X'), num('Y'), num('R')], '동그라미를 그려요. (x, y)는 가운데 점이에요.'),
  S('rt_oled_clear', 'show_blocks', '%1 지우기', [comp('oled')], '화면에 그린 것을 모두 지워요.\n새 그림을 그리기 전에 넣어요.'),
  S('rt_oled_show', 'show_blocks', '%1 에 보여 주기', [comp('oled')], '지금까지 그린 것을 화면에 한꺼번에 내보내요.\n그리기 블록 다음에 꼭 넣어요.'),

  // ---- 계산 ----
  V('rt_arith', 'math_blocks', 'Number', '%1 %2 %3', [num('A'), dd('OP', [['+', '+'], ['−', '-'], ['×', '*'], ['÷', '/']]), num('B')], '두 숫자를 더하고(+), 빼고(−), 곱하고(×), 나눠요(÷).'),
  V('rt_compare', 'math_blocks', 'Boolean', '%1 %2 %3', [any('A'), dd('OP', [['=', '=='], ['≠', '!='], ['<', '<'], ['>', '>'], ['≤', '<='], ['≥', '>=']]), any('B')], '두 값을 비교해서 맞는지 틀리는지 알려 줘요.\n예) 거리 < 10 은 거리가 10보다 작으면 맞아요.'),
  V('rt_logic', 'math_blocks', 'Boolean', '%1 %2 %3', [bool('A'), dd('OP', [['그리고', '&&'], ['또는', '||']]), bool('B')], '"그리고"는 둘 다 맞아야 맞고,\n"또는"은 하나만 맞아도 맞아요.'),
  V('rt_not', 'math_blocks', 'Boolean', '%1 이(가) 아니다', [bool('A')], '맞으면 틀리다로, 틀리면 맞다로 뒤집어요.'),
  V('rt_bool', 'math_blocks', 'Boolean', '%1', [dd('V', [['참', 'true'], ['거짓', 'false']])], '참은 "맞다", 거짓은 "틀리다"예요.'),
  V('rt_random', 'math_blocks', 'Number', '%1 부터 %2 까지 무작위 수', [num('A'), num('B')], '두 숫자 사이에서 아무 숫자나 하나 뽑아요.\n주사위처럼 할 때마다 달라져요.'),
  V('rt_map', 'math_blocks', 'Number', '%1 을(를) %2 ~ %3 에서 %4 ~ %5 (으)로 바꾸기', [num('X'), num('A'), num('B'), num('C'), num('D')], '숫자의 범위를 바꿔요.\n예) 센서 값 0~1023 을 세기 0~255 로'),
  V('rt_constrain', 'math_blocks', 'Number', '%1 을(를) %2 ~ %3 안에 가두기', [num('X'), num('A'), num('B')], '숫자가 범위를 벗어나면 가장 가까운 끝 값으로 바꿔요.\n예) 300 을 0~255 안에 가두면 255'),
  V('rt_mod', 'math_blocks', 'Number', '%1 을(를) %2 (으)로 나눈 나머지', [num('A'), num('B')], '나눗셈을 하고 남은 수예요. 예) 7 을 3 으로 나눈 나머지는 1'),
  V('rt_mathfn', 'math_blocks', 'Number', '%1 의 %2', [num('X'), dd('FN', [['절댓값', 'abs'], ['반올림', 'round'], ['올림', 'ceil'], ['버림', 'floor'], ['제곱근', 'sqrt']])], '숫자를 다듬어요. 절댓값은 부호(−)를 뗀 크기예요.\n예) -3 의 절댓값은 3, 2.7 의 반올림은 3'),

  // ---- 키보드 ----
  V('rt_key', 'key_blocks', 'Boolean', '%1 키가 눌렸는가?', [dd('KEY', KEYS)], '실행 중에 키보드의 그 키를 누르고 있으면 "맞다"예요.\n로봇을 직접 조종할 때 써요.'),

  // ---- 글자와 시리얼 ----
  V('rt_join', 'text_blocks', 'String', '%1 와(과) %2 합치기', [any('A'), any('B')], '글자나 숫자 두 개를 이어 붙여 하나의 글자로 만들어요.\n예) "거리: " 와 12 를 합치면 "거리: 12"'),
  S('rt_serial_print', 'text_blocks', '시리얼에 %1 쓰기 %2', [any('TEXT'), dd('NL', [['줄 바꿈', 'ln'], ['이어서', '']])], '아래쪽 "시리얼 모니터"에 글자나 숫자를 보여 줘요.\n센서 값을 확인할 때 좋아요.'),
];
// rt_servo 의 각도 칸
BLOCK_DEFS.find((d) => d.type === 'rt_servo').args0.push(num('DEG'));

const n = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const t = (v) => ({ shadow: { type: 'text', fields: { TEXT: v } } });
const B = (type, inputs, fields, keywords) => ({ kind: 'block', type, ...(inputs ? { inputs } : {}), ...(fields ? { fields } : {}), ...(keywords ? { rtKeywords: keywords } : {}) });
const cat = (name, style, contents) => ({ kind: 'category', name, categorystyle: style, contents });
const label = (text) => ({ kind: 'label', text });

export const TOOLBOX = {
  kind: 'categoryToolbox',
  contents: [
    cat('흐름', 'flow_category', [
      B('rt_wait', { SEC: n(1) }, null, 'delay 쉬기 멈춤'),
      B('rt_if', null, null, '조건 if'),
      B('rt_ifelse', null, null, '조건 if else'),
      B('rt_repeat', { TIMES: n(10) }, null, 'for 횟수'),
      B('rt_while', null, null, 'while'),
      B('rt_wait_until', null, null, '조건'),
      B('rt_break', null, null, 'break 빠져나가기'),
      B('rt_timer', null, null, 'millis 시계 타이머'),
    ]),
    cat('움직임', 'move_category', [
      label('바퀴로 가기'),
      B('rt_drive', { SPEED: n(200) }, null, '전진 후진 회전 바퀴 모터'),
      B('rt_drive_for', { SEC: n(1), SPEED: n(200) }, null, '전진 후진 회전 바퀴 모터'),
      B('rt_drive_lr', { LEFT: n(200), RIGHT: n(120) }, null, '바퀴 모터 휘어 가기'),
      B('rt_drive_stop', null, null, '정지 바퀴 모터'),
      label('모터 하나씩'),
      B('rt_motor', { SPEED: n(200) }, null, '바퀴'),
      B('rt_motor_stop', null, null, '정지'),
      B('rt_servo', { DEG: n(90) }, null, '각도 팔 집게'),
    ]),
    cat('센서', 'sensor_category', [
      B('rt_ultra', null, null, '초음파 거리'),
      B('rt_ir', null, null, '장애물 적외선'),
      B('rt_line_on', null, null, '라인 선 따라가기'),
      B('rt_line_value', null, null, '라인 바닥'),
      B('rt_ldr', null, null, '조도 빛'),
      B('rt_button', null, null, '스위치'),
      B('rt_touch', null, null, '터치'),
      B('rt_color', null, null, '색깔'),
      B('rt_tilt', null, null, '자이로 기울기'),
    ]),
    cat('표시와 소리', 'show_category', [
      B('rt_led', null, null, '불 전구'),
      B('rt_led_bright', { VALUE: n(128) }, null, '불 전구'),
      B('rt_buzzer', { HZ: { shadow: { type: 'rt_note', fields: { NOTE: '262' } } }, SEC: n(0.5) }, null, '소리 음악 멜로디 tone'),
      B('rt_buzzer_off', null, null, '부저 조용'),
      B('rt_note', null, null, '도레미 음 음악'),
      label('LCD 화면'),
      B('rt_lcd_print', { TEXT: t('Hello'), COL: n(1) }, null, '글자 화면'),
      B('rt_lcd_clear', null, null, '화면'),
      label('OLED 화면'),
      B('rt_oled_text', { TEXT: t('Hi'), X: n(0), Y: n(0) }, null, '화면'),
      B('rt_oled_pixel', { X: n(64), Y: n(32) }, null, '화면 그리기'),
      B('rt_oled_line', { X0: n(0), Y0: n(0), X1: n(127), Y1: n(63) }, null, '화면 그리기'),
      B('rt_oled_rect', { X: n(10), Y: n(10), W: n(40), H: n(20) }, null, '화면 그리기 사각형'),
      B('rt_oled_circle', { X: n(64), Y: n(32), R: n(15) }, null, '화면 그리기 원'),
      B('rt_oled_clear', null, null, '화면'),
      B('rt_oled_show', null, null, '화면 display'),
    ]),
    cat('핀', 'pin_category', [
      B('rt_pin_write', null, { PIN: '13' }, 'digitalWrite'),
      B('rt_pin_pwm', { VALUE: n(128) }, { PIN: '9' }, 'analogWrite'),
      B('rt_pin_read', null, { PIN: '2' }, 'digitalRead'),
      B('rt_pin_aread', null, null, 'analogRead'),
    ]),
    cat('키보드', 'key_category', [
      B('rt_key', null, null, '방향키 조종'),
      B('rt_key', null, { KEY: 'DOWN' }), B('rt_key', null, { KEY: 'LEFT' }), B('rt_key', null, { KEY: 'RIGHT' }), B('rt_key', null, { KEY: 'SPACE' }),
    ]),
    cat('계산', 'math_category', [
      B('math_number', null, { NUM: 0 }, '숫자 수'),
      B('rt_arith', { A: n(1), B: n(1) }, null, '더하기 빼기 곱하기 나누기 사칙연산'),
      B('rt_compare', { A: n(0), B: n(10) }, null, '비교 같다 크다 작다'),
      B('rt_logic', null, null, '그리고 또는 and or'),
      B('rt_not', null, null, '반대 not'),
      B('rt_bool', null, null, '참 거짓 true false'),
      B('rt_random', { A: n(1), B: n(10) }, null, '랜덤 아무'),
      B('rt_map', { X: n(512), A: n(0), B: n(1023), C: n(0), D: n(255) }, null, 'map 범위'),
      B('rt_constrain', { X: n(300), A: n(0), B: n(255) }, null, 'constrain 범위'),
      B('rt_mod', { A: n(7), B: n(3) }, null, '나머지'),
      B('rt_mathfn', { X: n(-3) }, null, '절댓값 반올림 올림 버림 제곱근'),
    ]),
    cat('글자와 시리얼', 'text_category', [
      B('text', null, { TEXT: '안녕' }, '글자 문자'),
      B('rt_join', { A: t('거리: '), B: n(0) }, null, '글자 붙이기'),
      B('rt_serial_print', { TEXT: t('Hello') }, null, 'Serial print 출력'),
    ]),
    { kind: 'category', name: '변수', categorystyle: 'variable_category', custom: 'VARIABLE' },
    { kind: 'category', name: '함수', categorystyle: 'procedure_category', custom: 'PROCEDURE' },
  ],
};

/** 처음 놓이는 두 블록 */
export const DEFAULT_STATE = { blocks: { languageVersion: 0, blocks: [
  { type: 'rt_setup', x: 30, y: 30, deletable: false },
  { type: 'rt_loop', x: 30, y: 170, deletable: false },
] } };

/** 검색용 목록: [{entry(도구 상자 항목), text(찾을 때 보는 모든 말), title(블록에 쓰인 말)}] */
export function searchIndex() {
  const defs = new Map(BLOCK_DEFS.map((d) => [d.type, d]));
  const out = []; const seen = new Set();
  for (const c of TOOLBOX.contents) for (const e of c.contents || []) {
    if (e.kind !== 'block') continue;
    if (seen.has(e.type)) continue; seen.add(e.type);   // 같은 블록은 한 번만
    const d = defs.get(e.type);
    let text = `${e.rtKeywords || ''} `;
    if (d) {
      text += d.message0.replace(/%\d+/g, ' ') + ' ';
      for (const a of d.args0 || []) {
        if (a.type === 'field_dropdown' && a.options.length <= 12) text += a.options.map((o) => o[0]).join(' ') + ' ';
        if (a.type === 'rt_comp') text += (COMP_LABEL[a.compType] || '') + ' ';
      }
    }
    const title = (d ? d.message0.replace(/%\d+/g, ' ') : '') + ' ' + (e.type === 'math_number' ? '숫자' : e.type === 'text' ? '글자' : '');
    out.push({ entry: e, text: text.toLowerCase(), title: title.toLowerCase() });
  }
  return out;
}
const COMP_LABEL = { hcsr04: '초음파 센서', ir: 'IR 센서 적외선', line: '라인 센서', ldr: '조도 센서', button: '버튼', touch: '터치 센서', dcmotor: 'DC 모터', servo: '서보 모터', led: 'LED 엘이디', buzzer: '부저', lcd: 'LCD 엘시디', oled: 'OLED 오엘이디' };

// Blockly 기본 블록(숫자·글자·변수·함수)의 말풍선을 쉬운 말로 바꾼다.
const EASY_MSG = {
  MATH_NUMBER_TOOLTIP: '숫자예요. 눌러서 다른 숫자로 바꿀 수 있어요.',
  TEXT_TEXT_TOOLTIP: '글자예요. 눌러서 다른 글자로 바꿀 수 있어요.',
  VARIABLES_GET_TOOLTIP: '변수(값을 담아 두는 상자)에 들어 있는 값이에요.',
  VARIABLES_SET_TOOLTIP: '변수(값을 담아 두는 상자)에 새 값을 넣어요.\n전에 있던 값은 사라져요.',
  MATH_CHANGE_TOOLTIP: "변수 '%1' 에 들어 있는 숫자를 정한 만큼 키워요.\n음수를 넣으면 줄어들어요. 예) 점수를 1 만큼 바꾸기",
  PROCEDURES_DEFNORETURN_TOOLTIP: '블록 여러 개를 묶어서 이름을 붙여요(함수).\n한 번 만들어 두면 이름만 불러서 여러 번 쓸 수 있어요.',
  PROCEDURES_DEFRETURN_TOOLTIP: '블록을 묶어 이름을 붙이고, 끝나면 값을 하나 돌려주는 함수예요.\n계산한 결과를 다른 블록에 끼워 쓸 때 좋아요.',
  PROCEDURES_CALLNORETURN_TOOLTIP: "만들어 둔 '%1' 함수 안의 블록들을 해요.",
  PROCEDURES_CALLRETURN_TOOLTIP: "만들어 둔 '%1' 함수를 하고, 돌려받은 값을 써요.",
  PROCEDURES_IFRETURN_TOOLTIP: '말이 맞으면 함수를 여기서 바로 끝내요.\n함수 블록 안에서만 쓸 수 있어요.',
  PROCEDURES_IFRETURN_WARNING: '이 블록은 함수 블록 안에서만 쓸 수 있어요.',
};

/** 블록·부품 칸·테마를 Blockly 에 등록한다. 한 번만 부른다. */
export function register(Blockly, app) {
  const options = (compType) => {
    const list = Object.values(app.store.project.components).filter((c) => c.type === compType).map((c) => [c.name || app.catalog.CATALOG[compType].label, c.id]);
    return list.length ? list : [[NONE, '']];
  };
  // 부품 고르기 칸: 프로젝트에 있는 그 종류의 부품이 목록으로 나온다.
  class CompField extends Blockly.FieldDropdown {
    constructor(compType) { super(() => options(compType)); this.compType = compType; }
    static fromJson(o) { return new CompField(o.compType); }
    /** 고른 부품이 지워졌으면 다른 부품으로 몰래 바꾸지 않고 "(지워진 부품)" 으로 남겨 둔다. */
    getOptions() {
      const opts = super.getOptions(false);
      const cur = this.getValue();
      return cur && !opts.some((o) => o[1] === cur) ? [...opts, [GONE, cur]] : opts;
    }
    doClassValidation_(v) { return typeof v === 'string' ? v : null; }
    /** 지금 고른 부품이 프로젝트에 없는가(지워졌는가) */
    rtMissing() { const cur = this.getValue(); return !!cur && app.store.project.components[cur]?.type !== this.compType; }
    /** 부품이 생기거나 지워지거나 이름이 바뀌었을 때 칸을 다시 맞춘다. */
    rtRefresh() {
      const opts = this.getOptions();
      const cur = this.getValue();
      if (!cur && opts[0][1]) { Blockly.Events.disable(); try { this.setValue(opts[0][1]); } finally { Blockly.Events.enable(); } }   // "(부품 없음)" 이던 칸은 새로 생긴 부품을 고른다
      else { const found = opts.find((o) => o[1] === cur); if (found && 'selectedOption' in this) this.selectedOption = found; }
      this.forceRerender();
    }
  }
  try { Blockly.fieldRegistry.unregister('rt_comp'); } catch { /* 처음이면 없음 */ }
  Blockly.fieldRegistry.register('rt_comp', CompField);
  Object.assign(Blockly.Msg, EASY_MSG);
  Blockly.common.defineBlocksWithJsonArray(BLOCK_DEFS);

  const bs = (c) => ({ colourPrimary: c, colourSecondary: shade(c, 0.12), colourTertiary: shade(c, 0.22) });
  const C = COLORS;
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font').trim() || 'sans-serif';
  const theme = Blockly.Theme.defineTheme('robotttukttak', {
    base: Blockly.Themes.Classic,
    blockStyles: {
      start_blocks: { ...bs(C.start), hat: 'cap' }, flow_blocks: bs(C.flow), pin_blocks: bs(C.pin), sensor_blocks: bs(C.sensor), move_blocks: bs(C.move), show_blocks: bs(C.show),
      math_blocks: bs(C.math), logic_blocks: bs(C.math), key_blocks: bs(C.key), text_blocks: bs(C.text),
      variable_blocks: bs(C.variable), variable_dynamic_blocks: bs(C.variable), procedure_blocks: bs(C.func), loop_blocks: bs(C.flow), list_blocks: bs(C.text), colour_blocks: bs(C.show),
    },
    categoryStyles: {
      flow_category: { colour: C.flow }, pin_category: { colour: C.pin }, sensor_category: { colour: C.sensor }, move_category: { colour: C.move }, show_category: { colour: C.show },
      math_category: { colour: C.math }, key_category: { colour: C.key }, text_category: { colour: C.text }, variable_category: { colour: C.variable }, procedure_category: { colour: C.func },
    },
    componentStyles: {
      workspaceBackgroundColour: '#fffdf8', toolboxBackgroundColour: '#f8f3ea', toolboxForegroundColour: '#2b2a28',
      flyoutBackgroundColour: '#efe8da', flyoutForegroundColour: '#2b2a28', flyoutOpacity: 1,
      scrollbarColour: '#cfc5b2', scrollbarOpacity: 0.7, insertionMarkerColour: '#2b2a28', insertionMarkerOpacity: 0.25,
      cursorColour: '#3f7fd1', selectedGlowColour: '#f2c94c', replacementGlowColour: '#f2c94c',
    },
    fontStyle: { family: font, weight: '600', size: 11.5 },
    startHats: false,
  });
  return { theme, CompField };
}
// 색을 조금 어둡게 (블록 테두리용). 단색만 쓴다.
function shade(hex, k) {
  const v = parseInt(hex.slice(1), 16); const f = (x) => Math.max(0, Math.round(x * (1 - k)));
  return '#' + [f(v >> 16 & 255), f(v >> 8 & 255), f(v & 255)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
