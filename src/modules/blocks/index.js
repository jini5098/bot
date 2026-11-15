// blocks 조각: Blockly 로 만드는 블록 코딩. 코딩 모드 큰 창의 "블록" 탭.
import { BLOCK_DEFS, TOOLBOX, DEFAULT_STATE, register, searchIndex } from './defs.js';
import { makeGenerator } from './gen.js';

const CSS = `
.blocks-root{display:flex;flex-direction:column;height:100%}
.blocks-bar{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:2px solid var(--line);background:var(--paper)}
.blocks-bar .muted{flex:1;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.blocks-main{flex:1;display:flex;min-height:0}
.blocks-ws{flex:1;position:relative;min-width:0}
.blocks-host{position:absolute;inset:0}
.blocks-preview{width:300px;display:flex;flex-direction:column;border-left:2px solid var(--line);background:var(--paper-2)}
.blocks-preview[hidden]{display:none}
.blocks-preview h3{margin:0;padding:8px 10px 4px;font-size:13px;color:var(--sub)}
.blocks-code{flex:1;margin:0;padding:4px 10px 12px;overflow:auto;font-family:var(--mono);font-size:12px;line-height:1.5;white-space:pre;user-select:text}
.blocks-code .c{color:var(--sub)}
.blocks-cover{position:absolute;inset:0;background:rgba(248,243,234,.92);display:flex;align-items:center;justify-content:center;z-index:5}
.blocks-cover[hidden],.blocks-lock[hidden],.blocks-search[hidden]{display:none}
.blocks-cover .card{max-width:360px;text-align:center;padding:18px;border-radius:14px 10px 15px 11px}
.blocks-cover h3{margin:0 0 6px}
.blocks-cover .row{display:flex;gap:8px;justify-content:center;margin-top:12px}
.blocks-lock{position:absolute;left:50%;top:8px;transform:translateX(-50%);background:var(--ink);color:#fff;padding:4px 12px;border-radius:var(--radius-s);font-weight:600;font-size:13px;z-index:4}
.blocks-host .blocklyToolbox{border-right:2px solid var(--line);padding-top:46px;min-width:128px}
.blocks-search{position:absolute;left:6px;top:7px;width:116px;z-index:3;display:flex;align-items:center}
.blocks-search input{width:100%;box-sizing:border-box;height:32px;padding:4px 24px 4px 9px;border:2px solid var(--line);border-radius:10px 8px 11px 8px;background:#fff;color:var(--ink);font-family:var(--font);font-size:13px;outline:none}
.blocks-search input:focus{border-color:var(--ink)}
.blocks-search input:disabled{opacity:.5}
.blocks-search button{position:absolute;right:4px;top:5px;width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--sub);font-size:15px;line-height:1;cursor:pointer}
.blocks-search button[hidden]{display:none}
.blocks-host .blocklyToolboxCategory{padding:4px 6px;margin:2px 4px;border-radius:8px;height:auto}
.blocks-host .blocklyToolboxCategoryLabel{font-family:var(--font);font-weight:700;font-size:13px}
.blocklyTooltipDiv{background:var(--paper);border:2px solid var(--ink);border-radius:10px;box-shadow:var(--shadow);color:var(--ink);font-family:var(--font);font-size:13px;padding:6px 9px;opacity:1}
`;

export async function init(app) {
  const { ui, store, bus, h } = app;
  const Blockly = window.Blockly;
  const pane = ui.addOverlayTab('code', 'blocks', '블록');
  if (!Blockly) {
    pane.append(h('div', { class: 'empty' }, '블록 도구를 불러오지 못했어요. 글자 탭에서 코드를 써 주세요.'));
    return { regenerate() {}, loadDefault() {}, generate: () => store.project.code.text, workspace: null };
  }
  document.head.append(h('style', { text: CSS }));
  const { theme } = register(Blockly, app);
  const gen = makeGenerator(app);

  // ---- 화면 ----
  const host = h('div', { class: 'blocks-host' });
  const codeEl = h('pre', { class: 'blocks-code' });
  const preview = h('div', { class: 'blocks-preview' }, h('h3', null, '만들어진 코드'), codeEl);
  const previewBtn = ui.button('만들어진 코드 보기', () => { preview.hidden = !preview.hidden; previewBtn.classList.toggle('on', !preview.hidden); resize(); }, { small: true, title: '블록이 바뀐 아두이노 코드를 옆에 보여 줘요' });
  previewBtn.classList.add('on');
  const toTextBtn = ui.button('글자 코드로 바꾸기', toText, { small: true, title: '블록 대신 글자로 직접 코드를 써요' });
  const cover = h('div', { class: 'blocks-cover', hidden: true }, h('div', { class: 'card' },
    h('h3', null, '지금은 글자 코드를 쓰고 있어요'),
    h('div', { class: 'muted' }, '코드는 "글자" 탭에서 고쳐요. 블록으로 돌아오면 글자로 고친 내용은 사라져요.'),
    h('div', { class: 'row' }, ui.button('글자 탭으로 가기', () => ui.setOverlayTab('code', 'text'), { kind: 'primary' }), ui.button('블록으로 돌아가기', toBlocks))));
  const lockEl = h('div', { class: 'blocks-lock', hidden: true }, '실행 중에는 블록을 볼 수만 있어요');
  const searchInput = h('input', { type: 'search', placeholder: '블록 찾기', title: '찾고 싶은 블록의 이름을 써요. 예) 거리, 소리, 반복', autocomplete: 'off', spellcheck: false });
  const searchClear = h('button', { type: 'button', title: '찾기 지우기', hidden: true, onClick: () => { searchInput.value = ''; search(''); searchInput.focus(); } }, '×');
  const searchEl = h('div', { class: 'blocks-search' }, searchInput, searchClear);
  pane.append(h('div', { class: 'blocks-root' },
    h('div', { class: 'blocks-bar' }, h('span', { class: 'muted' }, '왼쪽에서 블록을 꺼내 "처음에 한 번 하기"나 "계속 반복하기" 안에 끼워요.'), previewBtn, toTextBtn),
    h('div', { class: 'blocks-main' }, h('div', { class: 'blocks-ws' }, host, searchEl, lockEl, cover), preview)));

  const toolbox = JSON.parse(JSON.stringify(TOOLBOX, (k, v) => (k === 'rtKeywords' ? undefined : v)));
  const ws = Blockly.inject(host, {
    toolbox, media: 'vendor/blockly/media/', renderer: 'zelos', theme, trashcan: true, sounds: false, comments: false, collapse: false,
    zoom: { controls: true, wheel: false, startScale: 0.8, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
    move: { scrollbars: true, drag: true, wheel: true },
    grid: { spacing: 28, length: 2, colour: '#e2dacb', snap: false },
  });
  const resize = () => { if (!pane.hidden && ui.mode === 'code') Blockly.svgResize(ws); };
  new ResizeObserver(resize).observe(host);
  bus.on('mode:changed', () => requestAnimationFrame(resize));
  bus.on('overlaytab:changed', () => requestAnimationFrame(resize));

  // ---- 블록 찾기: 도구 상자 위 칸에 쓴 말이 들어 있는 블록을 꺼내기 창에 보여 준다 ----
  const INDEX = searchIndex();
  const clean = (e) => JSON.parse(JSON.stringify(e, (k, v) => (k === 'rtKeywords' ? undefined : v)));
  /** 찾는 말에 맞는 도구 상자 항목들(좋은 순서대로). 여러 낱말은 모두 들어 있어야 한다. */
  function find(query) {
    const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    // 영어·숫자 낱말은 낱말의 첫머리부터 맞아야 한다("led" 로 "oled" 가 나오지 않게). 한글은 어디에 있어도 된다.
    const hit = (text, w) => (/^[a-z0-9]+$/.test(w) ? text.split(/[^a-z0-9가-힣]+/).some((t) => t.startsWith(w)) : text.includes(w));
    return INDEX.map((it, i) => ({ it, i, score: words.every((w) => hit(it.text, w)) ? (words.some((w) => hit(it.title, w)) ? 0 : 1) : -1 }))
      .filter((r) => r.score >= 0).sort((x, y) => x.score - y.score || x.i - y.i).map((r) => r.it);
  }
  let searching = false;
  function search(query) {
    const tb = ws.getToolbox(); const flyout = tb?.getFlyout(); if (!flyout) return 0;
    const q = String(query).trim(); searchClear.hidden = !q;
    if (!q) { if (searching) { searching = false; flyout.hide(); } return 0; }
    const hits = find(q);
    tb.clearSelection(); searching = true;
    flyout.show(hits.length
      ? [{ kind: 'label', text: `"${q}" 찾은 블록 ${hits.length}개` }, ...hits.map((r) => clean(r.entry))]
      : [{ kind: 'label', text: `"${q}" 블록을 못 찾았어요.` }, { kind: 'label', text: '다른 말로 찾아봐요. 예) 거리, 소리, 반복' }]);
    flyout.scrollToStart?.();
    return hits.length;
  }
  searchInput.addEventListener('input', () => search(searchInput.value));
  searchInput.addEventListener('focus', () => { if (searchInput.value.trim()) search(searchInput.value); });
  searchInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { searchInput.value = ''; search(''); searchInput.blur(); }
    else if (e.key === 'Enter') search(searchInput.value);
  });
  for (const type of ['pointerdown', 'mousedown']) searchEl.addEventListener(type, (e) => e.stopPropagation());

  // ---- 블록 ↔ 프로젝트 ----
  let loading = false, timer = null, pending = false, lastJson = '';
  const OWN = new Set(BLOCK_DEFS.map((d) => d.type));
  function ensureHats() {
    for (const [type, y] of [['rt_setup', 30], ['rt_loop', 170]]) {
      const list = ws.getBlocksByType(type, false);
      if (!list.length) Blockly.serialization.blocks.append({ type, x: 30, y, deletable: false }, ws);
      list.slice(1).forEach((b) => b.dispose(false));
      list[0]?.setDeletable(false);
    }
  }
  function load(state) {
    loading = true;
    try { Blockly.serialization.workspaces.load(state || DEFAULT_STATE, ws); }
    catch (e) { console.warn('[blocks] 블록을 불러오지 못해 기본 블록으로 시작해요', e); ws.clear(); Blockly.serialization.workspaces.load(DEFAULT_STATE, ws); ui.toast('블록을 불러오지 못해서 처음 블록으로 시작해요.', 'warn'); }
    try { ensureHats(); refreshFields(); ws.clearUndo(); } finally { loading = false; }
    lastMissing = missingCount();
    lastJson = JSON.stringify(Blockly.serialization.workspaces.save(ws));
  }
  function refreshFields() {
    for (const b of ws.getAllBlocks(false)) b.getField('COMP')?.rtRefresh?.();
    ws.getToolbox()?.refreshSelection?.();
  }
  /** 지워진 부품을 아직 고르고 있는 블록 수 */
  const missingCount = () => ws.getAllBlocks(false).filter((b) => b.getField('COMP')?.rtMissing?.()).length;
  let lastMissing = 0;
  function noticeMissing() {
    const n = missingCount();
    if (n > lastMissing && store.project.code.mode === 'blocks') ui.toast(`지워진 부품을 쓰던 블록이 ${n}개 있어요. 느낌표(!)가 붙은 블록에서 다른 부품을 골라요.`, 'warn');
    lastMissing = n;
  }
  let shownWarn = new Map();
  function build() {
    let r;
    try { r = gen.generate(ws); } catch (e) { console.error('[blocks] 코드를 만들지 못했어요', e); return null; }
    for (const b of ws.getAllBlocks(false)) {
      const msg = r.warnings.get(b.id)?.join('\n') || null;
      if ((shownWarn.get(b.id) || null) !== msg) b.setWarningText(msg);
    }
    shownWarn = new Map([...r.warnings].map(([id, a]) => [id, a.join('\n')]));
    codeEl.replaceChildren(...r.text.split('\n').flatMap((line) => {
      const i = line.indexOf('//');
      return i < 0 ? [line + '\n'] : [line.slice(0, i), h('span', { class: 'c' }, line.slice(i)), '\n'];
    }));
    return r;
  }
  /** 블록에서 코드를 만들어 프로젝트에 넣는다(블록 모드일 때만). */
  function commit() {
    clearTimeout(timer); timer = null;
    const r = build(); if (!r) return;
    const code = store.project.code;
    if (code.mode !== 'blocks') return;
    if (store.locked) { pending = true; return; }
    const state = Blockly.serialization.workspaces.save(ws); const json = JSON.stringify(state);
    if (r.text === code.text && json === lastJson) return;
    lastJson = json;
    store.update('블록', ['code'], (p) => { p.code.text = r.text; p.code.blocks = state; }, { history: false });
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(commit, 200); };
  function modeUi() {
    const text = store.project.code.mode === 'text';
    cover.hidden = !text; toTextBtn.disabled = text || store.locked;
    searchInput.disabled = text || store.locked; searchEl.hidden = text;
    if (searchInput.disabled && searching) { searching = false; ws.getToolbox()?.getFlyout()?.hide(); }
    lockEl.hidden = !store.locked || text;
  }
  async function toText() {
    if (store.locked) return;
    const ok = await ui.confirm({ title: '글자 코드로 바꾸기', message: '지금 블록으로 만든 코드를 글자로 직접 고칠 수 있게 돼요. 나중에 블록으로 돌아오면 글자로 고친 내용은 사라져요. 바꿀까요?', ok: '바꾸기' });
    if (!ok) return;
    commit();
    if (store.update('글자 코드로 바꾸기', ['code'], (p) => { p.code.mode = 'text'; }, { history: false })) ui.setOverlayTab('code', 'text');
  }
  async function toBlocks() {
    if (store.locked) return;
    const ok = await ui.confirm({ title: '블록으로 돌아가기', message: '글자로 고친 내용이 사라져요. 블록으로 돌아갈까요?', ok: '돌아가기', danger: true });
    if (!ok) return;
    store.update('블록으로 돌아가기', ['code'], (p) => { p.code.mode = 'blocks'; }, { history: false });
    regenerate();
  }
  function regenerate() { lastJson = ''; commit(); modeUi(); }

  ws.addChangeListener(Blockly.Events.disableOrphans);
  ws.addChangeListener((e) => {
    if (loading || e.isUiEvent) return;
    if (e.type === Blockly.Events.BLOCK_CREATE && (ws.getBlocksByType('rt_setup', false).length > 1 || ws.getBlocksByType('rt_loop', false).length > 1)) ensureHats();
    schedule();
  });
  bus.on('project:changed', (e) => {
    if (e.source === 'load') { load(store.project.code.blocks); commit(); modeUi(); return; }
    if (e.kinds.some((k) => k === 'components' || k === 'wires' || k === 'joints')) { refreshFields(); if (e.kinds.includes('components')) noticeMissing(); schedule(); }
    if (e.kinds.includes('code')) modeUi();
  });
  bus.on('lock:changed', ({ locked }) => {
    ws.setIsReadOnly?.(locked); modeUi();
    if (!locked && pending) { pending = false; commit(); }
  });

  load(store.project.code.blocks); build(); modeUi();
  bus.on('app:ready', () => { commit(); requestAnimationFrame(resize); });

  return {
    /** 블록에서 코드를 다시 만들어 프로젝트에 넣는다. */
    regenerate,
    /** 작업판을 처음 두 블록으로 되돌린다. */
    loadDefault() { load(null); commit(); },
    /** 지금 블록으로 만든 코드 글자(프로젝트는 바꾸지 않는다). */
    generate() { return gen.generate(ws).text; },
    /** 시험·예제용: Blockly 직렬화 객체로 작업판을 채운다. */
    loadState(state) { load(state); commit(); },
    /** 블록 찾기: 찾는 말을 칸에 넣고 결과를 꺼내기 창에 보여 준다 → 찾은 수 */
    search(query) { searchInput.value = query; return search(query); },
    workspace: ws, OWN,
  };
}
