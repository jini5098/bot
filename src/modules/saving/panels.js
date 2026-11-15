// 예제 창, 도움말 창, 환영 창, 단계 표시.
import { EXAMPLES } from './examples.js';

// ---------------------------------------------------------------- 예제 그림(도형을 조합한 단색 그림)
const PICS = {
  avoid: `<svg viewBox="0 0 120 74" aria-hidden="true"><rect x="6" y="60" width="108" height="4" rx="2" fill="#e2dacb"/><rect x="88" y="30" width="20" height="30" rx="3" fill="#d98b4f"/><rect x="22" y="30" width="46" height="18" rx="5" fill="#4f86c6"/><rect x="62" y="34" width="8" height="10" rx="2" fill="#77726a"/><circle cx="34" cy="50" r="11" fill="#3b3a37"/><circle cx="34" cy="50" r="4" fill="#e0a528"/><circle cx="60" cy="56" r="4" fill="#b9b2a5"/><path d="M74 33 q5 6 0 12 M79 30 q8 9 0 18" fill="none" stroke="#77726a" stroke-width="2" stroke-linecap="round"/></svg>`,
  line: `<svg viewBox="0 0 120 74" aria-hidden="true"><ellipse cx="60" cy="40" rx="48" ry="24" fill="none" stroke="#2b2a28" stroke-width="5"/><rect x="48" y="8" width="26" height="16" rx="4" fill="#4f86c6"/><rect x="50" y="4" width="8" height="5" rx="2" fill="#3b3a37"/><rect x="50" y="23" width="8" height="5" rx="2" fill="#3b3a37"/><circle cx="76" cy="13" r="2.4" fill="#e0a528"/><circle cx="76" cy="19" r="2.4" fill="#e0a528"/></svg>`,
  arm: `<svg viewBox="0 0 120 74" aria-hidden="true"><rect x="18" y="58" width="84" height="8" rx="3" fill="#6c8f5a"/><rect x="34" y="44" width="22" height="14" rx="3" fill="#e0a528"/><rect x="41" y="12" width="8" height="36" rx="3" fill="#d9583f" transform="rotate(24 45 46)"/><circle cx="60" cy="14" r="6" fill="#3b3a37"/><circle cx="45" cy="46" r="3" fill="#fffdf8"/><rect x="68" y="50" width="24" height="8" rx="2" fill="#77726a"/></svg>`,
};

export function examplesContent(app, onOpen) {
  const h = app.h;
  const list = (items) => h('ul', null, items.map((t) => h('li', null, t)));
  return h('div', { class: 'saving-examples' }, EXAMPLES.map((ex) => h('div', { class: 'saving-ex' },
    h('div', { class: 'pic', html: PICS[ex.id] || '' }),
    h('span', { class: 'tag' }, ex.level),
    h('h4', null, ex.name),
    h('p', null, ex.summary),
    h('h5', null, '무엇을 배우나요'), list(ex.learn),
    h('h5', null, '이렇게 해 봐요'), list(ex.tryIt),
    h('button', { class: 'btn primary', dataset: { example: ex.id }, onClick: () => onOpen(ex.id) }, '이 로봇 열기'),
  )));
}

// ---------------------------------------------------------------- 도움말
const CONTROLS = [
  ['둘러보기', [
    ['<kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>', '앞, 왼쪽, 뒤, 오른쪽으로 움직여요.'],
    ['<kbd>Q</kbd> <kbd>E</kbd>', '아래로, 위로 움직여요. <kbd>Shift</kbd> 를 같이 누르면 빨라져요.'],
    ['마우스 오른쪽 끌기', '제자리에서 둘러봐요.'],
    ['마우스 가운데 끌기', '옆으로 밀어요.'],
    ['마우스 휠', '가까이, 멀리 가요.'],
    ['<kbd>F</kbd> · <kbd>Home</kbd>', '고른 물체 쪽을 봐요 · 처음 보던 곳으로 돌아가요.'],
  ]],
  ['고르고 옮기기', [
    ['마우스 왼쪽 누르기', '물체를 골라요. <kbd>Shift</kbd> 를 누른 채 누르면 여러 개를 골라요.'],
    ['<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>', '옮기기, 돌리기, 크기 바꾸기 손잡이로 바꿔요.'],
    ['<kbd>Delete</kbd>', '고른 것을 지워요.'],
    ['<kbd>Ctrl</kbd>+<kbd>D</kbd>', '고른 물체를 하나 더 만들어요(복사).'],
    ['<kbd>Ctrl</kbd>+<kbd>Z</kbd> · <kbd>Ctrl</kbd>+<kbd>Y</kbd>', '되돌리기 · 다시 하기.'],
    ['<kbd>Esc</kbd>', '하던 일을 그만두거나 고른 것을 풀어요.'],
  ]],
  ['실행할 때', [
    ['▶ 실행', '코드대로 로봇이 움직여요. ■ 정지를 누르면 처음 자리로 돌아와요.'],
    ['직접 운전', '코드 없이 방향키 <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> 로 바퀴를 굴려요.'],
    ['느리게', '로봇이 천천히 움직여서 자세히 볼 수 있어요.'],
  ]],
];
const WORDS = [
  ['몸체', '로봇에서 한 덩어리로 같이 움직이는 부분이에요. 처음에는 모두 "몸통"이에요.'],
  ['관절', '두 몸체를 이어서 한쪽이 움직일 수 있게 하는 곳이에요. 바퀴(계속 돌기), 경첩(정해진 만큼 꺾기), 슬라이드(곧게 왔다 갔다)가 있어요.'],
  ['아두이노 UNO', '코드를 읽고 부품에게 일을 시키는 작은 컴퓨터예요. 로봇의 두뇌예요.'],
  ['핀', '부품에서 전선을 꽂는 자리예요. UNO 의 핀에는 0~13번(디지털)과 A0~A5(아날로그) 같은 이름이 있어요.'],
  ['5V 와 GND', '5V 는 전기가 나오는 곳(+), GND 는 전기가 돌아가는 곳(−)이에요. 센서는 이 둘이 모두 이어져야 켜져요.'],
  ['전선', '핀과 핀을 잇는 줄이에요. 이어진 핀끼리는 전기와 신호가 오가요.'],
  ['DC 모터', '전기를 주면 계속 도는 모터예요. 바퀴를 굴릴 때 써요.'],
  ['모터 드라이버', 'UNO 의 약한 신호를 받아서 배터리의 센 전기로 모터를 돌려 주는 부품이에요. DC 모터는 꼭 이것을 거쳐야 해요.'],
  ['서보 모터', '0도에서 180도 사이에서 정해 준 각도로 딱 움직이는 모터예요. 팔이나 집게에 써요.'],
  ['배터리', '모터를 움직이는 힘이에요. 배터리가 없으면 모터가 돌지 않아요.'],
  ['센서', '로봇의 눈과 귀예요. 거리, 밝기, 색, 기울기 같은 것을 숫자로 알려 줘요.'],
  ['초음파 센서', '소리를 쏘고 돌아오는 시간을 재서 앞에 있는 물체까지의 거리(cm)를 알려 줘요.'],
  ['저항', '전기가 너무 세게 흐르지 않게 막아 주는 부품이에요. LED 앞에 달아요.'],
  ['디지털과 아날로그', '디지털은 켜짐(1)과 꺼짐(0) 두 가지뿐이고, 아날로그는 0~1023 처럼 여러 단계의 값이에요.'],
  ['setup 과 loop', 'setup 안의 코드는 처음에 한 번만, loop 안의 코드는 끝없이 되풀이해서 실행돼요.'],
  ['시리얼 모니터', '로봇이 보내는 글자(Serial.print)를 보여 주는 창이에요. 센서 값을 확인할 때 좋아요.'],
];
const FAQ = [
  ['로봇이 안 움직여요', ['배터리가 있나요? 모터는 배터리가 있어야 돌아요.', '회로 모드의 "배선 검사"에 빨간 글이 있는지 봐요.', 'DC 모터는 모터 드라이버를 거쳐서 이어야 해요(드라이버의 OUT → 모터).', '코드의 핀 번호와 회로에서 전선을 꽂은 핀 번호가 같은지 봐요.', '관절 모드에서 바퀴에 관절과 모터가 달려 있는지 봐요.']],
  ['로봇이 뒤로 가거나 제자리에서 돌아요', ['한쪽 바퀴가 거꾸로 도는 거예요. 관절 설정에서 "방향 뒤집기"를 눌러요.', '왼쪽, 오른쪽 바퀴가 바뀌었는지도 봐요. 로봇의 앞은 바닥의 화살표 쪽이에요.']],
  ['센서 값이 이상해요', ['센서의 VCC 는 5V 에, GND 는 GND 에 이어졌나요?', '초음파 센서는 앞을, 라인 센서는 바닥을 봐야 해요. 부품 모드에서 방향을 확인해요.', '코드에 Serial.println(값); 을 넣고 시리얼 모니터로 값을 직접 봐요.']],
  ['로봇이 넘어져요', ['바퀴 두 개만 있으면 앞뒤로 넘어져요. 받침 공을 하나 달아 줘요.', '무거운 것은 아래쪽에, 바퀴 사이에 두면 잘 안 넘어져요.', '작업장의 "물리 끄기"를 누르면 넘어지지 않고 움직임만 볼 수 있어요.']],
  ['만든 로봇이 사라졌어요', ['로봇은 이 브라우저에 자동으로 저장돼요. 다른 컴퓨터나 다른 브라우저에서는 안 보여요.', '브라우저 기록을 지우면 같이 사라져요. 중요한 로봇은 "파일로 내보내기"를 해 두세요.', '"저장 지점"을 만들어 두면 언제든 그때로 돌아갈 수 있어요.']],
  ['코드에 빨간 줄이 생겨요', ['줄 끝에 세미콜론(;)을 빠뜨리지 않았는지 봐요.', '괄호 ( ) 와 { } 가 짝이 맞는지 봐요.', '대문자와 소문자가 다르면 다른 이름이에요. digitalWrite 처럼 정확히 적어요.']],
];

export function helpContent(app, startTab = 'controls') {
  const h = app.h;
  const controls = h('div', null, CONTROLS.map(([title, rows]) => [h('h4', null, title), h('table', null, rows.map(([k, v]) => h('tr', null, h('td', { html: k }), h('td', { html: v }))))]));
  const words = h('dl', null, WORDS.map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
  const faq = h('div', null, h('p', { class: 'muted' }, '궁금한 것을 누르면 해 볼 것이 차례로 나와요.'), FAQ.map(([q, a]) => h('details', { class: 'saving-faq' }, h('summary', null, q), h('ol', null, a.map((t) => h('li', null, t))))));
  const panes = { controls, words, faq };
  const tabs = [['controls', '조작법'], ['words', '쉬운 용어 풀이'], ['faq', '자주 묻는 것']];
  const btns = {};
  const show = (id) => { for (const [k, el] of Object.entries(panes)) el.hidden = k !== id; for (const [k, b] of Object.entries(btns)) b.classList.toggle('on', k === id); };
  const tabBar = h('div', { class: 'saving-help-tabs' }, tabs.map(([id, label]) => (btns[id] = h('button', { class: 'tab', dataset: { helptab: id }, onClick: () => show(id) }, label))));
  const root = h('div', { class: 'saving-help' }, tabBar, controls, words, faq);
  show(panes[startTab] ? startTab : 'controls');
  return root;
}

// ---------------------------------------------------------------- 환영 창
/** → Promise<'tutorial' | 'examples' | 'start' | null>, 그리고 다시 보지 않기 여부 */
export function welcome(app) {
  const h = app.h;
  let never = false; let m = null;
  const pick = (v) => m.close(v);
  const content = h('div', { class: 'saving-welcome' },
    h('p', null, '로봇뚝딱에서는 로봇 몸을 만들고, 부품을 달고, 코드를 짜서 움직여 볼 수 있어요. 어떻게 시작할까요?'),
    h('button', { class: 'saving-choice main', dataset: { welcome: 'tutorial' }, onClick: () => pick('tutorial') }, h('b', null, '처음이에요 → 따라 하기'), h('span', null, '안내를 따라 바퀴 두 개 자동차를 처음부터 만들어 봐요.')),
    h('button', { class: 'saving-choice', dataset: { welcome: 'examples' }, onClick: () => pick('examples') }, h('b', null, '예제 로봇 열기'), h('span', null, '다 만들어진 로봇을 열어서 바로 움직여 봐요.')),
    h('button', { class: 'saving-choice', dataset: { welcome: 'start' }, onClick: () => pick('start') }, h('b', null, '그냥 시작하기'), h('span', null, '빈 작업장에서 내 마음대로 만들어요.')),
    h('label', { class: 'saving-check' }, h('input', { type: 'checkbox', onChange: (e) => { never = e.target.checked; } }), '이 창을 다시 보지 않기'),
  );
  m = app.ui.modal({ title: '로봇뚝딱에 온 것을 환영해요!', content, buttons: [] });
  return m.promise.then((choice) => ({ choice, never }));
}

// ---------------------------------------------------------------- 단계 표시
const EMPTY_CODE = 'voidsetup(){}voidloop(){}';
export function codeIsDefault(text) {
  const t = String(text || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');
  return t === '' || t === EMPTY_CODE;
}
/** 프로젝트 상태로 여섯 단계의 완료 여부를 계산한다. */
export function stageStatus(p, ran) {
  const joints = Object.values(p.joints || {});
  const comps = Object.values(p.components || {});
  return {
    body: Object.values(p.parts || {}).some((x) => !x.hole),
    joint: joints.some((j) => j.type === 'wheel' || j.type === 'hinge' || j.type === 'slider'),
    parts: comps.some((c) => c.type !== 'uno'),
    circuit: Object.keys(p.wires || {}).length > 0,
    code: !codeIsDefault(p.code?.text),
    run: !!ran,
  };
}
const STAGES = [
  { id: 'body', label: '몸체', mode: 'model', tip: '도형으로 로봇 몸을 만들어요.' },
  { id: 'joint', label: '관절', mode: 'rig', tip: '바퀴나 팔처럼 움직일 곳에 관절을 달아요.' },
  { id: 'parts', label: '부품', mode: 'parts', tip: '센서와 부품을 몸에 붙여요.' },
  { id: 'circuit', label: '회로', mode: 'circuit', tip: '부품과 아두이노를 전선으로 이어요.' },
  { id: 'code', label: '코드', mode: 'code', tip: '로봇이 할 일을 코드로 적어요.' },
  { id: 'run', label: '실행', mode: 'world', tip: '작업장에서 ▶ 실행을 눌러 움직여 봐요.' },
];
export function createSteps(app, getRan) {
  const h = app.h;
  const chips = STAGES.map((s, i) => {
    const b = h('button', { class: 'saving-step', title: s.tip, dataset: { stage: s.id }, onClick: () => app.ui.setMode(s.mode) }, h('span', { class: 'num' }, String(i + 1)), s.label);
    return b;
  });
  const row = [];
  chips.forEach((c, i) => { if (i) row.push(h('span', { class: 'bar' })); row.push(c); });
  const el = h('div', { class: 'saving-steps', role: 'navigation', 'aria-label': '만드는 순서' }, row);
  app.ui.viewportLayer().append(el);
  const refresh = () => {
    const st = stageStatus(app.store.project, getRan());
    const overlay = !!app.MODES.find((m) => m.id === app.ui.mode)?.overlay;
    el.hidden = overlay;
    let nextMarked = false;
    STAGES.forEach((s, i) => {
      const c = chips[i]; const done = st[s.id];
      c.classList.toggle('done', done);
      c.classList.toggle('here', s.mode === app.ui.mode);
      const isNext = !done && !nextMarked; if (isNext) nextMarked = true;
      c.classList.toggle('next', isNext);
      c.querySelector('.num').textContent = done ? '✔' : String(i + 1);
      c.title = `${s.tip}${done ? ' (했어요)' : isNext ? ' (다음에 할 일)' : ''}`;
    });
  };
  for (const e of ['project:changed', 'mode:changed', 'run:start', 'run:stop']) app.bus.on(e, refresh);
  refresh();
  return { el, refresh };
}
