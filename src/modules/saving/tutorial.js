// 따라 하기: "바퀴 두 개 자동차 만들기".
// 단계 완료는 프로젝트 상태만 보고 판단한다. "대신 해 주기"는 다른 조각의 공개 API 와 뼈대(store, ops)만 쓴다.
// 다른 조각의 화면 구조에는 기대지 않는다(모드 탭 `#modes [data-mode]` 만 강조).
import { avoidCode, surfacePose } from './examples.js';
import { codeIsDefault } from './panels.js';

const BODY = { w: 12, h: 4, d: 16 }; const WHEEL = { r: 3.3, w: 2.6 };

// ---------------------------------------------------------------- 프로젝트 읽기
const parts = (p) => Object.values(p.parts || {});
const prims = (p, shape) => parts(p).filter((x) => !x.hole && x.geom?.type === 'prim' && x.geom.shape === shape);
const comps = (p, type) => Object.values(p.components || {}).filter((c) => c.type === type);
const wheelJoints = (p) => Object.values(p.joints || {}).filter((j) => j.type === 'wheel');
/** 몸통으로 쓸 상자(가장 큰 것)와 그 크기 */
function bodyBox(p) {
  let best = null;
  for (const x of prims(p, 'box')) {
    const P = x.geom.params || {}; const s = x.scale || [1, 1, 1];
    const size = [(P.w || 6) * Math.abs(s[0]), (P.h || 4) * Math.abs(s[1]), (P.d || 6) * Math.abs(s[2])];
    const vol = size[0] * size[1] * size[2];
    if (!best || vol > best.vol) best = { part: x, size, vol };
  }
  return best;
}

/** 따라 하기 단계 목록. done(p, t) → 끝났는지, auto(app) → 대신 해 주기(없으면 버튼 없음) */
export const TUTORIAL_STEPS = [
  {
    id: 'body', mode: 'model', title: '몸통 만들기',
    text: ['왼쪽 "도형"에서 <b>상자</b>를 하나 꺼내 작업장에 놓아요.', '이 상자가 자동차의 몸통이 돼요.'],
    done: (p) => prims(p, 'box').length >= 1,
    can: (app) => !!app.modules.shapes?.createPart,
    auto(app) { return !!app.modules.shapes.createPart('box', { params: { ...BODY, bevel: 0.4 }, pos: [0, BODY.h, 0], name: '몸통' }); },
  },
  {
    id: 'wheels', mode: 'model', title: '바퀴 두 개 놓기',
    text: ['<b>바퀴</b> 도형을 두 개 꺼내서 몸통의 <b>왼쪽과 오른쪽</b>에 하나씩 놓아요.', '바퀴 아래가 바닥에 닿게 맞춰 주세요.'],
    done: (p) => prims(p, 'wheel').length >= 2,
    can: (app) => !!app.modules.shapes?.createPart,
    auto(app) {
      const p = app.store.project; const b = bodyBox(p); const c = b ? b.part.pos : [0, BODY.h, 0]; const half = (b ? b.size[0] : BODY.w) / 2; const dz = (b ? b.size[2] : BODY.d) / 4;
      const have = prims(p, 'wheel'); let n = 0;
      for (const side of [1, -1]) {
        if (have.length + n >= 2) break;
        if (have.some((w) => Math.sign(w.pos[0] - c[0]) === side)) continue;
        if (app.modules.shapes.createPart('wheel', { params: { ...WHEEL }, pos: [c[0] + side * (half + WHEEL.w / 2 + 0.3), WHEEL.r, c[2] + dz], name: side > 0 ? '왼쪽 바퀴' : '오른쪽 바퀴', color: '#3b3a37', select: false })) n++;
      }
      return n > 0;
    },
  },
  {
    id: 'caster', mode: 'model', title: '받침 공 달기',
    text: ['바퀴가 두 개뿐이면 자동차가 앞뒤로 넘어져요.', '작은 <b>공</b>을 하나 꺼내 몸통 <b>뒤쪽 아래</b>에 놓아요. 바닥에 닿아서 몸통을 받쳐 줘요.'],
    done: (p) => prims(p, 'sphere').length >= 1,
    can: (app) => !!app.modules.shapes?.createPart,
    auto(app) {
      const b = bodyBox(app.store.project); const c = b ? b.part.pos : [0, BODY.h, 0]; const d = b ? b.size[2] : BODY.d;
      const bottom = b ? c[1] - b.size[1] / 2 : 2; const r = Math.max(0.5, Math.min(3, bottom / 2));
      return !!app.modules.shapes.createPart('sphere', { params: { r }, pos: [c[0], r, c[2] - d / 2 + r + 0.5], name: '받침 공', color: '#b9b2a5', material: 'light', select: false });
    },
  },
  {
    id: 'joints', mode: 'rig', title: '바퀴가 돌게 하기',
    text: ['<b>관절</b> 모드에서 바퀴를 누르고 <b>바퀴 관절</b>을 달아요. 두 바퀴 모두요.', '관절을 달면 모터도 함께 달려요.'],
    done: (p) => wheelJoints(p).length >= 2,
    can: (app) => !!app.modules.rigging?.quickWheel,
    auto(app) {
      const p = app.store.project; const moving = new Set(wheelJoints(p).map((j) => j.bodyB));
      const ids = prims(p, 'wheel').filter((w) => !moving.has(w.bodyId)).map((w) => w.id);
      if (!ids.length) return false;
      return (app.modules.rigging.quickWheel(ids) || []).length > 0;
    },
  },
  {
    id: 'sonar', mode: 'parts', title: '초음파 센서 붙이기',
    text: ['<b>부품</b> 모드에서 <b>초음파 센서</b>를 골라 몸통 <b>앞면</b>에 붙여요.', '앞은 바닥의 화살표가 가리키는 쪽이에요. 센서의 두 눈이 앞을 봐야 해요.'],
    done: (p) => comps(p, 'hcsr04').some((c) => c.mount),
    can: (app) => !!bodyBox(app.store.project),
    auto(app) {
      const b = bodyBox(app.store.project); const c = b.part.pos;
      return placeComp(app, 'hcsr04', '초음파 센서', b.part, [c[0], c[1], c[2] + b.size[2] / 2], [0, 0, 1]);
    },
  },
  {
    id: 'power', mode: 'parts', title: '모터 드라이버와 배터리 달기',
    text: ['모터는 힘이 세서 <b>배터리</b>와 <b>모터 드라이버</b>가 있어야 돌아요.', '둘을 골라 몸통 <b>윗면</b>에 붙여요.'],
    done: (p) => comps(p, 'l298n').length >= 1 && comps(p, 'battery').length >= 1,
    can: (app) => !!bodyBox(app.store.project),
    auto(app) {
      const p = app.store.project; const b = bodyBox(p); const c = b.part.pos; const top = c[1] + b.size[1] / 2; const [sx, , sz] = b.size; let ok = false;
      if (!comps(p, 'l298n').length) ok = placeComp(app, 'l298n', '모터 드라이버', b.part, [c[0] - sx * 0.28, top, c[2] - sz * 0.18], [0, 1, 0]) || ok;
      if (!comps(p, 'battery').length) ok = placeComp(app, 'battery', '배터리', b.part, [c[0] + sx * 0.22, top, c[2] - sz * 0.25], [0, 1, 0]) || ok;
      const uno = comps(app.store.project, 'uno')[0];
      if (uno && !uno.mount) setMount(app, uno.id, { bodyId: b.part.bodyId || 'base', partId: b.part.id, ...surfacePose('uno', [c[0], top, c[2] + sz * 0.2], [0, 1, 0]) });
      return ok;
    },
  },
  {
    id: 'wires', mode: 'circuit', title: '전선 잇기',
    text: ['<b>회로</b> 모드에서 핀을 누르고 다른 핀을 누르면 전선이 생겨요.', '어려우면 <b>"전부 자동으로 연결"</b>을 눌러요. 오른쪽 "배선 검사"에 빨간 글이 없으면 잘 이은 거예요.'],
    done: (p) => Object.keys(p.wires || {}).length >= 4,
    can: (app) => !!app.modules.circuit?.autoWireAll,
    auto(app) { return app.modules.circuit.autoWireAll() > 0; },
  },
  {
    id: 'code', mode: 'code', title: '코드 넣기',
    text: ['<b>코딩</b> 모드에서 로봇이 할 일을 적어요.', '"앞에 뭔가 있으면 뒤로 갔다가 돌고, 없으면 앞으로 가기" 예제 코드를 넣어 볼 수 있어요.'],
    done: (p) => !codeIsDefault(p.code?.text),
    can: () => true, autoLabel: '예제 코드 넣기',
    auto(app) {
      const text = avoidCode(carPins(app));
      return app.store.update('예제 코드 넣기', ['code'], (p) => { p.code.mode = 'text'; p.code.text = text; }, { history: false });
    },
  },
  {
    id: 'run', mode: 'world', title: '움직여 보기',
    text: ['<b>작업장</b> 모드에서 위쪽의 <b>▶ 실행</b>을 눌러요.', '<b>직접 운전</b>을 누르면 코드 없이 방향키로 자동차를 몰 수 있어요.'],
    done: (p, t) => !!t.ran,
  },
];

// ---------------------------------------------------------------- 대신 해 주기에 쓰는 것
function setMount(app, compId, mount) {
  const dev = app.modules.devices;
  if (dev?.mountAt) return dev.mountAt(compId, mount);
  return app.store.update('부품 붙이기', ['components'], (p) => { p.components[compId].mount = mount; });
}
/** type 부품을 (없으면 만들어서) 물체 part 의 표면 점에 붙인다. */
function placeComp(app, type, name, part, point, normal) {
  const mount = { bodyId: part.bodyId || 'base', partId: part.id, ...surfacePose(type, point, normal) };
  const exist = comps(app.store.project, type).find((c) => !c.mount);
  if (exist) return !!setMount(app, exist.id, mount);
  return !!app.ops.addComponent(type, { name, mount });
}
/** 지금 회로에서 예제 코드에 넣을 핀 번호를 찾는다(못 찾은 것은 기본값). */
export function carPins(app) {
  const p = app.store.project; const nl = app.netlist(); const out = {};
  const num = (comp, pin) => { const n = nl.arduinoPin(comp, pin); const v = n ? app.catalog.pinNumber(n) : -1; return v >= 0 ? v : null; };
  const set = (k, v) => { if (v != null) out[k] = v; };
  const sonar = comps(p, 'hcsr04')[0];
  if (sonar) { set('trig', num(sonar.id, 'TRIG')); set('echo', num(sonar.id, 'ECHO')); }
  const drv = comps(p, 'l298n')[0]; if (!drv) return out;
  const motorOf = (side) => { const js = wheelJoints(p); const j = js.find((x) => x.drive === side) || js.find((x) => (side === 'left' ? x.anchor[0] > 0 : x.anchor[0] < 0)); return j?.motorComp || null; };
  const chan = (motor) => {   // 모터의 M1, M2 가 드라이버의 어느 OUT 에 이어졌는지
    const find = (m) => [1, 2, 3, 4].find((k) => nl.connected({ comp: drv.id, pin: `OUT${k}` }, { comp: motor, pin: m }));
    const a = find('M1'), b = find('M2'); if (!a || !b) return null;
    return { fwd: num(drv.id, `IN${a}`), back: num(drv.id, `IN${b}`), en: num(drv.id, a <= 2 ? 'ENA' : 'ENB') };
  };
  const L = motorOf('left') && chan(motorOf('left')); const R = motorOf('right') && chan(motorOf('right'));
  if (L) { set('in1', L.fwd); set('in2', L.back); set('ena', L.en); }
  if (R) { set('in3', R.fwd); set('in4', R.back); set('enb', R.en); }
  return out;
}

// ---------------------------------------------------------------- 안내 카드
export function createTutorial(app, { flags, onEnd } = {}) {
  const { h, ui, bus, store } = app;
  const t = { active: false, ran: false, index: 0 };
  let card = null; let lastDone = -1;
  const tabs = () => [...document.querySelectorAll('#modes [data-mode]')];
  const glow = (mode) => { for (const b of tabs()) b.classList.toggle('saving-tut-glow', !!mode && b.dataset.mode === mode && ui.mode !== mode); };
  /** 지금 해야 할 단계(앞에서부터 처음으로 안 끝난 것). 다 끝났으면 단계 수 */
  const current = () => { const p = store.project; const i = TUTORIAL_STEPS.findIndex((s) => !s.done(p, t)); return i < 0 ? TUTORIAL_STEPS.length : i; };

  function render() {
    if (!t.active || !card) return;
    const n = TUTORIAL_STEPS.length; const i = current(); t.index = i;
    if (i > lastDone && lastDone >= 0 && i < n) ui.toast(`잘했어요! 다음은 "${TUTORIAL_STEPS[i].title}"예요.`, 'ok');
    lastDone = i;
    const close = h('button', { class: 'x', title: '따라 하기를 그만둬요', 'aria-label': '따라 하기 그만하기', onClick: () => stop() }, '×');
    const dots = h('div', { class: 'dots' }, TUTORIAL_STEPS.map((s, k) => h('i', { class: k < i ? 'done' : k === i ? 'now' : '' })));
    if (i >= n) {
      glow(null);
      card.replaceChildren(close, h('div', { class: 'head' }, '따라 하기 · 끝!'), dots, h('h4', null, '자동차를 다 만들었어요!'),
        h('p', null, '이제 마음대로 고쳐 봐요. 몸통 색을 바꾸거나, 코드의 숫자를 바꾸거나, 작업장에 상자를 놓아 길을 만들어도 좋아요.'),
        h('div', { class: 'acts' }, h('button', { class: 'btn primary', dataset: { tut: 'finish' }, onClick: () => stop() }, '끝내기')));
      return;
    }
    const s = TUTORIAL_STEPS[i]; const label = app.MODES.find((m) => m.id === s.mode)?.label || s.mode;
    const acts = h('div', { class: 'acts' });
    if (ui.mode !== s.mode) acts.append(h('button', { class: 'btn primary', dataset: { tut: 'go' }, onClick: () => ui.setMode(s.mode) }, `${label} 모드로 가기`));
    if (s.auto && (!s.can || s.can(app))) {
      const b = h('button', { class: 'btn', dataset: { tut: 'auto' }, title: '이 단계를 대신 해 줘요', onClick: () => doAuto() }, s.autoLabel || '대신 해 주기');
      b.disabled = !!store.locked; acts.append(b);
    }
    card.replaceChildren(close, h('div', { class: 'head' }, `따라 하기 · ${i + 1} / ${n}`), dots, h('h4', null, s.title),
      s.text.map((x) => h('p', { html: x })),
      store.locked && s.id !== 'run' ? h('p', { class: 'warn' }, '실행 중에는 고칠 수 없어요. ■ 정지를 누른 뒤 이어서 해요.') : null, acts);
    glow(s.mode);
  }
  /** 지금 단계를 대신 해 준다. → 됐으면 true */
  function doAuto() {
    if (!t.active) return false;
    if (store.locked) { ui.toast('실행을 멈춘 뒤에 해 주세요.', 'warn'); return false; }
    const s = TUTORIAL_STEPS[current()]; if (!s?.auto || (s.can && !s.can(app))) return false;
    let ok = false;
    try { ok = !!s.auto(app); } catch (e) { console.warn('[saving] 대신 해 주기 실패', e); }
    if (!ok) ui.toast('대신 해 주지 못했어요. 안내대로 직접 해 봐요.', 'warn');
    else if (ui.mode !== s.mode && s.mode !== 'code' && s.mode !== 'circuit') ui.setMode(s.mode);
    render(); return ok;
  }
  function start() {
    if (!card) { card = h('aside', { class: 'saving-tut', role: 'complementary', 'aria-label': '따라 하기' }); document.body.append(card); }
    t.active = true; t.ran = false; lastDone = -1; card.hidden = false; flags?.set('tutorial', '1');
    const s = TUTORIAL_STEPS[current()]; if (s && !store.locked && ui.mode !== s.mode && current() === 0) ui.setMode(s.mode);
    render(); return true;
  }
  function stop() {
    if (!t.active) return;
    t.active = false; glow(null); if (card) card.hidden = true; flags?.remove('tutorial'); onEnd?.();
  }
  bus.on('project:changed', render); bus.on('mode:changed', render); bus.on('lock:changed', render);
  bus.on('run:start', () => { if (t.active) { t.ran = true; render(); } });
  return { start, stop, doAuto, render, get active() { return t.active; }, get step() { return t.active ? current() : -1; }, state: t };
}
