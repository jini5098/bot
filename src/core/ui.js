// 화면 틀. 모드, 패널, 큰 창(오버레이), 알림, 대화상자, 작은 입력 부품을 제공한다.
import { bus } from './bus.js';
import { store } from './store.js';

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) { if (c == null || c === false) continue; el.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return el;
}
const $ = (id) => document.getElementById(id);

// ---- 모드 ----
export const MODES = [
  { id: 'model', label: '모델링', hint: '도형을 놓거나 점·선·면으로 몸체를 만들어요.' },
  { id: 'rig', label: '관절', hint: '움직일 부분을 고르고 관절과 모터를 달아요.' },
  { id: 'parts', label: '부품', hint: '센서와 부품을 몸체에 끌어다 붙여요.' },
  { id: 'circuit', label: '회로', hint: '핀을 누르고 다른 핀을 누르면 전선이 생겨요.', overlay: true },
  { id: 'code', label: '코딩', hint: '블록이나 글자로 로봇이 할 일을 적어요.', overlay: true },
  { id: 'world', label: '작업장', hint: '장애물을 놓고 바닥에 선을 그려요.' },
];
let mode = 'model';
const leftPanels = new Map();   // modeId → {root, tabsEl, bodyEl, tabs:Map}
const rightSections = new Map(); // modeId → el
const overlays = new Map();     // modeId → {root, tabsEl, bodyEl, tabs:Map, current}
const inspectors = new Map();   // kind → render fn
let tool = 'select'; let toolInfo = null;

function leftPanel(modeId) {
  let p = leftPanels.get(modeId);
  if (!p) {
    const title = h('div', { class: 'panel-title' }, MODES.find((m) => m.id === modeId)?.label || modeId);
    const tabsEl = h('div', { class: 'panel-tabs', hidden: true });
    const bodyEl = h('div', { class: 'panel-body' });
    const root = h('section', { class: 'panel', dataset: { mode: modeId } }, title, tabsEl, bodyEl);
    $('left').append(root);
    p = { root, tabsEl, bodyEl, tabs: new Map(), current: null };
    leftPanels.set(modeId, p);
    root.classList.toggle('on', mode === modeId);
  }
  return p;
}
function overlayOf(modeId) {
  let o = overlays.get(modeId);
  if (!o) {
    const tabsEl = h('div', { class: 'overlay-tabs', hidden: true });
    const bodyEl = h('div', { class: 'overlay-body' });
    const root = h('div', { class: 'overlay-root', style: { display: 'none', flexDirection: 'column', height: '100%' } }, tabsEl, bodyEl);
    $('overlay').append(root);
    o = { root, tabsEl, bodyEl, tabs: new Map(), current: null };
    overlays.set(modeId, o);
  }
  return o;
}
function showTab(holder, tabId) {
  holder.current = tabId;
  for (const [id, t] of holder.tabs) { t.btn.classList.toggle('on', id === tabId); t.el.hidden = id !== tabId; }
}
function applyMode(prev) {
  for (const [id, p] of leftPanels) p.root.classList.toggle('on', id === mode);
  for (const [id, el] of rightSections) el.hidden = id !== mode;
  const def = MODES.find((m) => m.id === mode);
  const ov = $('overlay'); const has = !!def?.overlay;
  ov.hidden = !has;
  for (const [id, o] of overlays) o.root.style.display = id === mode && has ? 'flex' : 'none';
  for (const b of $('modes').children) { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); }
  ui.setHint(def?.hint || '');
  renderInspector();
  bus.emit('mode:changed', { mode, prev });
}

// ---- 오른쪽 설정(인스펙터) ----
let inspectorEl = null;
function renderInspector() {
  if (!inspectorEl) return;
  const sel = store.selection;
  inspectorEl.replaceChildren();
  const fn = sel.kind && inspectors.get(sel.kind);
  if (!fn) { inspectorEl.append(h('div', { class: 'empty' }, sel.kind ? '이 물체는 바꿀 수 있는 설정이 없어요.' : '물체를 누르면 여기에 설정이 나와요.')); return; }
  try { fn(inspectorEl, sel.ids); } catch (e) { console.error('[ui] 설정 패널 오류', e); inspectorEl.append(h('div', { class: 'empty' }, '설정을 보여 주지 못했어요.')); }
}

// ---- 위쪽 막대가 넘치지 않게: 창이 좁으면 ① 간격을 줄이고(.compact) ② data-more 가 달린 버튼을 "더보기" 메뉴로 옮긴다 ----
let moreWrap = null, moreMenu = null, fitQueued = false, fitObserver = null;
const moved = [];   // {el, parent, next} — 메뉴로 옮긴 버튼과 원래 자리
function fitTopbarSoon() { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitTopbar(); }); }
function fitTopbar() {
  const bar = $('topbar'); if (!bar || !moreWrap) return;
  fitObserver?.disconnect();
  while (moved.length) { const m = moved.pop(); if (m.next && m.next.parentNode === m.parent) m.parent.insertBefore(m.el, m.next); else m.parent.append(m.el); }
  bar.classList.remove('compact'); moreWrap.hidden = true;
  const over = () => bar.scrollWidth > bar.clientWidth + 1;
  if (over()) {
    bar.classList.add('compact');
    if (over()) {
      const cands = [...bar.querySelectorAll('button[data-more]')].filter((b) => !moreMenu.contains(b)).sort((x, y) => Number(x.dataset.more) - Number(y.dataset.more));
      moreWrap.hidden = false;
      for (const b of cands) { if (!over()) break; moved.push({ el: b, parent: b.parentNode, next: b.nextSibling }); moreMenu.append(b); }
      if (!moved.length) moreWrap.hidden = true;
    }
  }
  if (moreWrap.hidden) moreMenu.hidden = true;
  fitObserver?.observe(bar, { childList: true, subtree: true, characterData: true });
}
function setupTopbarFit() {
  const btn = h('button', { class: 'btn', title: '막대에 다 들어가지 않은 버튼이 여기에 있어요', onClick: () => { moreMenu.hidden = !moreMenu.hidden; } }, '더보기 ▾');
  moreMenu = h('div', { class: 'top-more-menu', hidden: true });
  moreWrap = h('span', { class: 'top-more', hidden: true }, btn, moreMenu);
  $('top-run').after(moreWrap);
  document.addEventListener('pointerdown', (e) => { if (!moreMenu.hidden && !moreWrap.contains(e.target)) moreMenu.hidden = true; });
  fitObserver = new MutationObserver(fitTopbarSoon);
  new ResizeObserver(fitTopbarSoon).observe($('topbar'));
  window.addEventListener('resize', fitTopbarSoon);
  fitTopbar();
}

export const ui = {
  h,
  /** 위쪽 막대 버튼을 다시 맞춘다(넘치면 "더보기"로). 버튼을 막대에 직접 넣은 조각이 부른다. */
  fitTopbar: fitTopbarSoon,
  init() {
    setupTopbarFit();
    for (const m of MODES) $('modes').append(h('button', { class: 'tab', role: 'tab', dataset: { mode: m.id }, onClick: () => ui.setMode(m.id) }, m.label));
    inspectorEl = h('div', { id: 'inspector' });
    $('right').append(h('div', { class: 'panel-title' }, '설정'), inspectorEl);
    bus.on('selection:changed', renderInspector);
    bus.on('project:changed', (e) => { if (!inspectorEl.contains(document.activeElement) || e.source !== 'update') renderInspector(); });
    bus.on('lock:changed', ({ locked }) => document.body.classList.toggle('running', locked));
    applyMode(null);
  },
  get mode() { return mode; },
  setMode(id) { if (id === mode || !MODES.some((m) => m.id === id)) return; const prev = mode; mode = id; if (tool !== 'select') ui.setTool('select'); applyMode(prev); },

  /** 왼쪽 패널의 본문 요소. 한 모드를 한 조각만 쓸 때. */
  left(modeId) { return leftPanel(modeId).bodyEl; },
  /** 왼쪽 패널에 탭을 추가하고 그 탭의 본문 요소를 돌려준다. (모델링 모드: '도형' 탭, '자유' 탭) */
  addLeftTab(modeId, tabId, label) {
    const p = leftPanel(modeId);
    const el = h('div', { class: 'panel-tab-body', hidden: true });
    const btn = h('button', { class: 'tab', onClick: () => { showTab(p, tabId); bus.emit('lefttab:changed', { mode: modeId, tab: tabId }); } }, label);
    p.tabsEl.hidden = false; p.tabsEl.append(btn); p.bodyEl.append(el); p.tabs.set(tabId, { btn, el });
    if (!p.current) showTab(p, tabId);
    return el;
  },
  leftTab(modeId) { return leftPanels.get(modeId)?.current || null; },
  setLeftTab(modeId, tabId) { const p = leftPanels.get(modeId); if (p?.tabs.has(tabId)) { showTab(p, tabId); bus.emit('lefttab:changed', { mode: modeId, tab: tabId }); } },
  /** 오른쪽 패널 아래에, 그 모드에서만 보이는 구역을 만든다. */
  rightSection(modeId, title) {
    let el = rightSections.get(modeId);
    if (!el) { el = h('div', { class: 'right-mode', hidden: mode !== modeId }); rightSections.set(modeId, el); $('right').append(el); }
    const sec = h('div', { class: 'section' }, title ? h('h3', null, title) : null);
    el.append(sec); return sec;
  },
  /** 선택된 것의 설정 화면을 그리는 함수 등록. kind: 'part'|'joint'|'component'|'obstacle'. render(el, ids) */
  registerInspector(kind, render) { inspectors.set(kind, render); },
  refreshInspector: renderInspector,
  /** 큰 창(회로, 코딩)의 본문 요소 */
  overlay(modeId) { return overlayOf(modeId).bodyEl; },
  /** 큰 창에 탭을 추가. (코딩: '블록' 탭, '글자' 탭) */
  addOverlayTab(modeId, tabId, label) {
    const o = overlayOf(modeId);
    const el = h('div', { class: 'overlay-pane', hidden: true });
    const btn = h('button', { class: 'tab', onClick: () => ui.setOverlayTab(modeId, tabId) }, label);
    o.tabsEl.hidden = false; o.tabsEl.append(btn); o.bodyEl.append(el); o.tabs.set(tabId, { btn, el });
    if (!o.current) showTab(o, tabId);
    return el;
  },
  overlayTab(modeId) { return overlays.get(modeId)?.current || null; },
  setOverlayTab(modeId, tabId) { const o = overlays.get(modeId); if (o?.tabs.has(tabId) && o.current !== tabId) { const prev = o.current; showTab(o, tabId); bus.emit('overlaytab:changed', { mode: modeId, tab: tabId, prev }); } },
  /** 위쪽 막대에 버튼 추가. group: 'left'|'run'|'right' */
  /*  more: 숫자를 주면 창이 좁을 때 그 버튼을 "더보기" 메뉴로 옮길 수 있다(작은 수부터 옮긴다). 안 주면 늘 막대에 남는다. */
  addTopButton({ label, title, onClick, group = 'right', kind = '', more = null }) {
    const b = h('button', { class: `btn ${kind}`.trim(), title: title || label, onClick }, label);
    if (more != null) b.dataset.more = String(more);
    $(`top-${group}`).append(b); fitTopbarSoon(); return b;
  },
  /** 3D 작업장 위에 떠 있는 UI를 올릴 곳 (position:absolute 로 직접 배치) */
  viewportLayer() { return $('viewport-ui'); },
  /** 아래쪽에 접었다 펴는 패널(시리얼 모니터 등) */
  bottomPanel(id, title) {
    const body = h('div', { class: 'bottom-panel-body' });
    const el = h('div', { class: 'bottom-panel', id: `bottom-${id}`, hidden: true }, h('div', { class: 'section', style: { borderBottom: 'none' } }, h('h3', null, title), body));
    $('bottom-panels').append(el);
    return { el, body, show(v = true) { el.hidden = !v; }, get visible() { return !el.hidden; } };
  },
  setHint(text) { $('hint').textContent = text || ''; },
  toast(msg, type = 'info', ms = 2600) {
    const t = h('div', { class: `toast ${type}` }, msg); $('toasts').append(t);
    setTimeout(() => t.remove(), ms);
  },
  /** 대화상자. content: 요소 또는 글자. buttons: [{label, kind, value}] → Promise<value>. 반환 객체의 close(value) 로 닫는다. */
  modal({ title, content, buttons = [{ label: '닫기', value: null }], wide = false }) {
    let done; const promise = new Promise((r) => { done = r; });
    const body = h('div', { class: 'modal-body' }, typeof content === 'string' ? h('p', null, content) : content);
    const foot = h('div', { class: 'modal-foot' }, buttons.map((b) => h('button', { class: `btn ${b.kind || ''}`.trim(), onClick: () => close(b.value) }, b.label)));
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', style: wide ? { width: 'min(720px,92vw)' } : null }, title ? h('div', { class: 'modal-title' }, title) : null, body, foot);
    const back = h('div', { class: 'modal-back', onMousedown: (e) => { if (e.target === back) close(null); } }, box);
    function onKey(e) { if (e.key !== 'Escape') return; const all = $('modal-root').querySelectorAll('.modal-back'); if (all[all.length - 1] !== back) return;   // 겹친 창은 맨 위 것만 닫는다
      e.stopImmediatePropagation(); e.preventDefault(); close(null); }
    function close(v) { back.remove(); document.removeEventListener('keydown', onKey, true); done(v); }
    document.addEventListener('keydown', onKey, true);
    $('modal-root').append(back);
    foot.querySelector('button')?.focus();
    return { promise, close, body };
  },
  confirm({ title = '확인', message, ok = '확인', cancel = '취소', danger = false }) {
    return ui.modal({ title, content: message, buttons: [{ label: cancel, value: false }, { label: ok, value: true, kind: danger ? 'danger' : 'primary' }] }).promise.then((v) => v === true);
  },
  /** 글자를 묻는 대화상자 → Promise<string|null> */
  prompt({ title, label = '', value = '', ok = '확인' }) {
    const input = h('input', { type: 'text', value });
    const m = ui.modal({ title, content: h('div', { class: 'field' }, h('label', null, label), input), buttons: [{ label: '취소', value: null }, { label: ok, value: '__ok__', kind: 'primary' }] });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') m.close('__ok__'); });
    setTimeout(() => { input.focus(); input.select(); }, 0);
    return m.promise.then((v) => (v === '__ok__' ? input.value : null));
  },

  // ---- 작은 입력 부품 ----
  button(label, onClick, opts = {}) { return h('button', { class: `btn ${opts.kind || ''} ${opts.small ? 'small' : ''}`.trim(), title: opts.title, onClick }, label); },
  numberField({ label, value, step = 1, min, max, unit, onChange }) {
    const input = h('input', { type: 'number', value: round(value), step, min, max });
    input.addEventListener('change', () => { let v = parseFloat(input.value); if (!Number.isFinite(v)) return; if (min != null) v = Math.max(min, v); if (max != null) v = Math.min(max, v); onChange(v); });
    return h('div', { class: 'field' }, h('label', null, label), input, unit ? h('span', { class: 'muted' }, unit) : null);
  },
  textField({ label, value, onChange }) {
    const input = h('input', { type: 'text', value: value ?? '' });
    input.addEventListener('change', () => onChange(input.value));
    return h('div', { class: 'field' }, h('label', null, label), input);
  },
  colorField({ label, value, onChange, onInput }) {
    const input = h('input', { type: 'color', value: value || '#888888' });
    if (onInput) input.addEventListener('input', () => onInput(input.value));
    input.addEventListener('change', () => onChange(input.value));
    return h('div', { class: 'field' }, h('label', null, label), input);
  },
  selectField({ label, value, options, onChange }) {
    const sel = h('select', null, options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
    sel.addEventListener('change', () => onChange(sel.value));
    return h('div', { class: 'field' }, h('label', null, label), sel);
  },
  checkField({ label, value, onChange }) {
    const input = h('input', { type: 'checkbox', checked: !!value });
    input.addEventListener('change', () => onChange(input.checked));
    return h('div', { class: 'field' }, h('label', null, label), input);
  },

  // ---- 도구(작업장에서 마우스가 하는 일) ----
  /** 지금 도구 이름. 기본은 'select'. 작업장 마우스 이벤트를 쓰는 조각은 자기 도구일 때만 반응해야 한다. */
  get tool() { return tool; },
  /** 도구 바꾸기. info: {hint, cursor, onCancel}. Esc 를 누르면 'select' 로 돌아간다. */
  setTool(id, info = {}) {
    if (id === tool) { toolInfo = info; return; }
    const prev = tool; const prevInfo = toolInfo;
    tool = id; toolInfo = info;
    try { prevInfo?.onCancel?.(); } catch (e) { console.error(e); }
    document.getElementById('viewport').style.cursor = info.cursor || '';
    if (info.hint) ui.setHint(info.hint); else if (id === 'select') ui.setHint(MODES.find((m) => m.id === mode)?.hint || '');
    bus.emit('tool:changed', { tool, prev });
  },
};
function round(v) { return typeof v === 'number' ? Math.round(v * 1000) / 1000 : v; }
