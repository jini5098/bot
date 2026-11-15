// 글자 코드 창, 시리얼 모니터, 코드 도움말 (화면 부분).
import { KEYWORDS } from './parser.js';
import { BUILTINS, CONSTS, FCONSTS } from './builtins.js';

const LH = 21;   // 한 줄 높이(px)
const CSS = `
.interpreter-pane{display:flex;flex-direction:column;background:var(--paper);overflow:hidden}
.interpreter-bar{display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:2px solid var(--line);background:var(--paper-2);font-size:13px}
.interpreter-bar .interpreter-note{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--sub)}
.interpreter-bar.blocks .interpreter-note{color:var(--ink);font-weight:600}
.interpreter-edit{flex:1;min-height:0;overflow:auto;display:flex;align-items:flex-start;background:var(--paper);font-family:var(--mono);font-size:14px;line-height:${LH}px}
.interpreter-gutter{position:sticky;left:0;z-index:2;flex:none;min-width:44px;min-height:100%;padding:8px 0;background:var(--paper-2);border-right:2px solid var(--line);color:var(--sub);text-align:right;user-select:none}
.interpreter-gutter div{padding:0 8px 0 6px;height:${LH}px}
.interpreter-gutter div.err{background:var(--error);color:#fff;font-weight:700}
.interpreter-gutter div.run{background:var(--yellow);color:var(--ink);font-weight:700}
.interpreter-code{position:relative;flex:1;min-width:max-content;min-height:100%}
.interpreter-code pre,.interpreter-code textarea{margin:0;padding:8px 24px 40px 10px;border:0;font:inherit;line-height:inherit;white-space:pre;tab-size:2;letter-spacing:0}
.interpreter-code pre{position:relative;min-height:100%;color:var(--ink);pointer-events:none}
.interpreter-code textarea{position:absolute;inset:0;width:100%;height:100%;resize:none;overflow:hidden;background:transparent;color:transparent;caret-color:var(--ink);outline:none;box-sizing:border-box}
.interpreter-code textarea[readonly]{caret-color:transparent;cursor:default}
.interpreter-mark{position:absolute;left:0;right:0;height:${LH}px;pointer-events:none}
.interpreter-mark.err{background:rgba(217,88,63,.14)}
.interpreter-mark.run{background:rgba(242,201,76,.30)}
.interpreter-kw{color:var(--accent);font-weight:600}
.interpreter-num{color:#a9631c}
.interpreter-str{color:var(--ok)}
.interpreter-com{color:var(--sub);font-style:italic}
.interpreter-fn{color:#7a5aa6}
.interpreter-msg{border-top:2px solid var(--line);padding:6px 12px;font-size:13px;min-height:32px;display:flex;align-items:center;gap:8px;background:var(--paper-2)}
.interpreter-msg.ok{color:var(--ok)}
.interpreter-msg.err{color:var(--error);font-weight:600;cursor:pointer}
.interpreter-msg.run{color:var(--sub)}
.interpreter-serial{display:flex;flex-direction:column;gap:6px}
.interpreter-serial pre{margin:0;height:96px;overflow:auto;background:var(--paper-2);border:2px solid var(--line);border-radius:var(--radius-s);padding:6px 8px;font-family:var(--mono);font-size:13px;line-height:18px;white-space:pre-wrap;word-break:break-all}
.interpreter-serial pre:empty::before{content:'Serial.println(값); 으로 내보낸 글자가 여기에 나와요.';color:var(--sub);font-family:var(--font)}
.interpreter-serial .row{display:flex;gap:6px;align-items:center}
.interpreter-serial input{flex:1;min-width:0;border:2px solid var(--line);border-radius:var(--radius-s);padding:4px 8px;font-family:var(--mono);font-size:13px;background:var(--paper)}
.interpreter-serial input:focus{outline:2px solid var(--accent);outline-offset:1px}
.interpreter-help h3{margin:0 0 6px}
.interpreter-pins{font-size:13px;line-height:1.55}
.interpreter-pins b{font-weight:700}
.interpreter-pins .none{color:var(--sub)}
.interpreter-fnlist{display:flex;flex-direction:column;gap:5px}
.interpreter-fnitem{appearance:none;text-align:left;border:2px solid var(--line);background:var(--paper);border-radius:10px 12px 9px 12px;padding:5px 8px;cursor:pointer;box-shadow:var(--shadow-s);font:inherit}
.interpreter-fnitem:hover{border-color:var(--accent);background:var(--accent-soft)}
.interpreter-fnitem code{display:block;font-family:var(--mono);font-size:12.5px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.interpreter-fnitem span{display:block;font-size:12.5px;color:var(--sub);line-height:1.35}
.interpreter-only{font-size:12px;color:var(--sub);margin:0 0 6px}
`;

const esc = (s) => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(#[^\n]*)|\b(0[xX][0-9a-fA-F]+|0[bB][01]+|\d+\.?\d*(?:[eE][-+]?\d+)?[LUfFlu]*)\b|([A-Za-z_$][A-Za-z0-9_$]*)/g;
const WORDS_KW = new Set([...KEYWORDS, 'Servo', 'LiquidCrystal_I2C', 'Adafruit_SSD1306']);
const WORDS_FN = new Set([...Object.keys(BUILTINS), 'Serial', 'setup', 'loop']);
const WORDS_NUM = new Set([...Object.keys(CONSTS), ...Object.keys(FCONSTS)]);
export function highlight(text) {
  let out = '', last = 0, m; TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    out += esc(text.slice(last, m.index)); last = m.index + m[0].length;
    const cls = m[1] ? 'com' : m[2] ? 'str' : m[3] ? 'kw' : m[4] ? 'num' : WORDS_KW.has(m[5]) ? 'kw' : WORDS_FN.has(m[5]) ? 'fn' : WORDS_NUM.has(m[5]) ? 'num' : null;
    out += cls ? `<span class="interpreter-${cls}">${esc(m[0])}</span>` : esc(m[0]);
  }
  return out + esc(text.slice(last)) + '\n';
}

export function buildPanels(app, { check, FUNCTIONS, currentLine }) {
  const { ui, store, bus, h, runtime } = app;
  document.head.append(h('style', { text: CSS }));
  const code = () => store.project.code || {};

  // ================= 글자 코드 창 =================
  const pane = ui.addOverlayTab('code', 'text', '글자');
  pane.classList.add('interpreter-pane');
  const note = h('div', { class: 'interpreter-note' });
  const modeBtn = ui.button('', () => switchMode(), { small: true });
  const serialBtn = ui.button('시리얼 모니터', () => { serial.show(!serial.visible); syncSerialBtn(); }, { small: true, title: 'Serial.println 으로 내보낸 글자를 보는 창을 열고 닫아요' });
  const bar = h('div', { class: 'interpreter-bar' }, note, modeBtn, serialBtn);
  const gutter = h('div', { class: 'interpreter-gutter' });
  const hl = h('pre', { 'aria-hidden': 'true' });
  const ta = h('textarea', { spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', wrap: 'off', 'aria-label': '아두이노 코드' });
  const errMark = h('div', { class: 'interpreter-mark err', hidden: true });
  const runMark = h('div', { class: 'interpreter-mark run', hidden: true });
  const codeBox = h('div', { class: 'interpreter-code' }, errMark, runMark, hl, ta);
  const edit = h('div', { class: 'interpreter-edit' }, gutter, codeBox);
  const msg = h('div', { class: 'interpreter-msg', onClick: () => { if (state.errLines.length) reveal(state.errLines[0]); } });
  pane.append(bar, edit, msg);

  const state = { errLines: [], runErr: null, runLine: null, lineCount: 0, mine: false, shownText: null, shownMode: null };
  let writeTimer = 0, checkTimer = 0;
  const editable = () => code().mode === 'text' && !store.locked;

  function paint() {
    const text = ta.value;
    hl.innerHTML = highlight(text);
    const n = text.split('\n').length;
    if (n !== state.lineCount) { state.lineCount = n; gutter.replaceChildren(...Array.from({ length: n }, (_, i) => h('div', null, String(i + 1)))); paintMarks(); }
  }
  function paintMarks() {
    const rows = gutter.children; const errs = new Set(state.errLines);
    for (let i = 0; i < rows.length; i++) { const c = errs.has(i + 1) ? 'err' : state.runLine === i + 1 ? 'run' : ''; if (rows[i].className !== c) rows[i].className = c; }
    const e = state.errLines[0];
    errMark.hidden = !e; if (e) errMark.style.top = `${8 + (e - 1) * LH}px`;
    runMark.hidden = !state.runLine; if (state.runLine) runMark.style.top = `${8 + (state.runLine - 1) * LH}px`;
  }
  function reveal(line) {
    const y = 8 + (line - 1) * LH;
    if (y < edit.scrollTop + LH) edit.scrollTop = Math.max(0, y - LH * 3);
    else if (y > edit.scrollTop + edit.clientHeight - LH * 2) edit.scrollTop = y - edit.clientHeight + LH * 4;
  }
  function showCheck() {
    clearTimeout(checkTimer); checkTimer = 0;
    let r; try { r = check(ta.value); } catch (e) { console.error('[interpreter] 검사 오류', e); r = { ok: true, errors: [] }; }
    state.runErr = null;
    state.errLines = r.errors.map((e) => e.line).filter((l) => l > 0);
    paintMarks(); showMsg(r.errors);
  }
  function showMsg(errors) {
    if (state.runErr) { msg.className = 'interpreter-msg err'; msg.textContent = `실행하다가 멈췄어요 → ${state.runErr.line ? `${state.runErr.line}번째 줄: ` : ''}${state.runErr.message}`; return; }
    if (errors && errors.length) { const e = errors[0]; msg.className = 'interpreter-msg err'; msg.textContent = `${e.line ? `${e.line}번째 줄: ` : ''}${e.message}${errors.length > 1 ? `  (고칠 곳이 ${errors.length - 1}개 더 있어요)` : ''}`; return; }
    if (store.locked) { msg.className = 'interpreter-msg run'; msg.textContent = '실행 중에는 코드를 볼 수만 있어요. 노란 줄이 지금 실행하고 있는 곳이에요.'; return; }
    if (!ta.value.trim()) { msg.className = 'interpreter-msg run'; msg.textContent = '아직 코드가 없어요. void setup() { } 과 void loop() { } 부터 써 보세요.'; return; }
    msg.className = 'interpreter-msg ok'; msg.textContent = '틀린 곳이 없어요. ▶ 실행을 눌러 보세요.';
  }
  function paintBar() {
    const blocks = code().mode !== 'text';
    bar.classList.toggle('blocks', blocks);
    note.textContent = blocks ? '블록이 만든 코드예요. 여기서는 볼 수만 있어요. 직접 고치려면 →' : '글자로 직접 쓰는 코드예요. 왼쪽 도움말의 명령을 누르면 커서 자리에 들어가요.';
    modeBtn.textContent = blocks ? '글자 코드로 바꾸기' : '블록으로 돌아가기';
    modeBtn.title = blocks ? '블록 대신 글자로 직접 코드를 써요' : '글자로 고친 내용을 버리고 블록으로 돌아가요';
    modeBtn.disabled = !!store.locked;
    ta.readOnly = !editable();
  }
  /** 프로젝트의 코드를 창에 맞춘다. */
  function syncFromStore(force) {
    const text = String(code().text ?? ''), mode = code().mode;
    if (force || text !== ta.value) { clearTimeout(writeTimer); writeTimer = 0; ta.value = text; paint(); showCheck(); }
    if (force || mode !== state.shownMode) { state.shownMode = mode; }
    paintBar();
  }
  function flush() {
    if (!writeTimer) return; clearTimeout(writeTimer); writeTimer = 0;
    if (!editable() || ta.value === String(code().text ?? '')) return;
    const v = ta.value; state.mine = true;
    try { store.update('코드', ['code'], (p) => { p.code.text = v; }, { history: false }); } finally { state.mine = false; }
  }
  function onInput() {
    paint();
    if (state.runErr || state.errLines.length) { /* 고치는 동안에는 예전 표시를 남겨 둔다(곧 다시 검사) */ }
    clearTimeout(writeTimer); writeTimer = setTimeout(flush, 300);
    clearTimeout(checkTimer); checkTimer = setTimeout(showCheck, 500);
    const line = ta.value.slice(0, ta.selectionStart).split('\n').length; reveal(line);
  }
  function insert(text, selStart, selEnd) {
    ta.focus();
    if (selStart !== undefined) ta.setSelectionRange(selStart, selEnd ?? selStart);
    let ok = false; try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
    if (!ok) { ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end'); onInput(); }
  }
  ta.addEventListener('input', onInput);
  ta.addEventListener('blur', flush);
  ta.addEventListener('keydown', (e) => {
    if (ta.readOnly || e.isComposing) return;
    const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (s === en && !e.shiftKey) { insert('  '); return; }
      const ls = v.lastIndexOf('\n', s - 1) + 1; let le = v.indexOf('\n', Math.max(s, en - 1)); if (le < 0) le = v.length;
      const lines = v.slice(ls, le).split('\n').map((l) => (e.shiftKey ? l.replace(/^ {1,2}/, '') : '  ' + l)).join('\n');
      insert(lines, ls, le); ta.setSelectionRange(ls, ls + lines.length);
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const ls = v.lastIndexOf('\n', s - 1) + 1; const before = v.slice(ls, s);
      const ind = /^[ \t]*/.exec(before)[0]; const open = /\{\s*$/.test(before);
      if (open && v[en] === '}') { insert(`\n${ind}  \n${ind}`); const pos = s + 1 + ind.length + 2; ta.setSelectionRange(pos, pos); }
      else insert('\n' + ind + (open ? '  ' : ''));
    } else if (e.key === '}' && s === en) {
      const ls = v.lastIndexOf('\n', s - 1) + 1; const before = v.slice(ls, s);
      if (before.length >= 2 && /^ +$/.test(before)) { e.preventDefault(); insert('}', s - 2, s); }
    }
  });

  async function switchMode() {
    if (store.locked) return;
    if (code().mode === 'text') {
      const ok = await ui.confirm({ title: '블록으로 돌아가기', message: '글자로 고친 내용이 사라져요. 블록으로 만든 코드로 돌아갈까요?', ok: '블록으로 돌아가기', danger: true });
      if (!ok) return;
      clearTimeout(writeTimer); writeTimer = 0;
      if (store.update('블록으로 돌아가기', ['code'], (p) => { p.code.mode = 'blocks'; }, { history: false })) { app.modules.blocks?.regenerate?.(); ui.setOverlayTab('code', 'blocks'); }
    } else {
      const ok = await ui.confirm({ title: '글자 코드로 바꾸기', message: '지금 블록으로 만든 코드를 글자로 직접 고칠 수 있게 돼요. 나중에 블록으로 돌아오면 글자로 고친 내용은 사라져요. 바꿀까요?', ok: '바꾸기' });
      if (!ok) return;
      if (store.update('글자 코드로 바꾸기', ['code'], (p) => { p.code.mode = 'text'; }, { history: false })) ta.focus();
    }
  }

  bus.on('project:changed', () => { if (!state.mine) syncFromStore(false); });
  bus.on('lock:changed', () => { paintBar(); showMsg(state.errLines.length ? check(ta.value).errors : null); });
  bus.on('run:error', (e) => {
    const line = e.line > 0 ? e.line : null;
    if (e.errors?.length) { state.runErr = null; state.errLines = e.errors.map((x) => x.line).filter((l) => l > 0); state.runLine = null; paintMarks(); showMsg(e.errors); if (line) reveal(line); return; }   // 시작 전에 찾은 오류
    state.runErr = { line, message: e.message }; state.errLines = (e.errors?.length ? e.errors.map((x) => x.line) : [line]).filter((l) => l > 0);
    if (line && !state.errLines.includes(line)) state.errLines.unshift(line);
    state.runLine = null; paintMarks(); showMsg(); if (line) reveal(line);
  });
  let tickN = 0;
  const textShown = () => ui.mode === 'code' && ui.overlayTab('code') === 'text';
  bus.on('run:tick', () => {
    if (++tickN % 4 || !textShown()) return;
    const l = currentLine(); if (l === state.runLine) return;
    state.runLine = l > 0 ? l : null; paintMarks(); if (state.runLine) reveal(state.runLine);
  });
  bus.on('run:start', () => { if (state.runErr) { state.runErr = null; state.errLines = []; } state.runLine = null; paintMarks(); showMsg(); });
  bus.on('run:stop', () => { state.runLine = null; paintMarks(); showMsg(state.runErr ? null : check(ta.value).errors); });

  // ================= 시리얼 모니터 =================
  const serial = ui.bottomPanel('serial', '시리얼 모니터');
  const outEl = h('pre', { class: 'interpreter-serial-out' });
  const inEl = h('input', { type: 'text', placeholder: '로봇에게 보낼 글자를 쓰고 Enter', autocomplete: 'off', spellcheck: 'false' });
  const lines = ['']; let dirty = false, opened = false;
  const send = () => {
    const t = inEl.value; if (!t) return;
    if (runtime.state === 'stopped' || runtime.direct) { ui.toast('코드가 실행 중일 때만 글자를 보낼 수 있어요. ▶ 실행을 먼저 눌러요.', 'info'); return; }
    for (const ch of t + '\n') runtime.serialIn.push(ch.charCodeAt(0) & 255);
    inEl.value = '';
  };
  inEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } });
  const clearSerial = () => { lines.length = 0; lines.push(''); renderSerial(); };
  serial.body.append(h('div', { class: 'interpreter-serial' }, outEl,
    h('div', { class: 'row' }, inEl, ui.button('보내기', send, { small: true }), ui.button('지우기', clearSerial, { small: true, title: '나온 글자를 모두 지워요' }), ui.button('닫기', () => { serial.show(false); syncSerialBtn(); }, { small: true }))));
  function renderSerial() { dirty = false; const stick = outEl.scrollTop + outEl.clientHeight >= outEl.scrollHeight - 24; outEl.textContent = lines.join('\n'); if (stick) outEl.scrollTop = outEl.scrollHeight; }
  function syncSerialBtn() { serialBtn.classList.toggle('on', serial.visible); }
  function serialWrite(text) {
    const parts = String(text).replace(/\r/g, '').split('\n');
    lines[lines.length - 1] += parts[0];
    for (let i = 1; i < parts.length; i++) lines.push(parts[i]);
    if (lines[lines.length - 1].length > 2000) lines.push('');
    if (lines.length > 500) lines.splice(0, lines.length - 500);
    if (!opened) { opened = true; serial.show(true); syncSerialBtn(); }
    if (!dirty) { dirty = true; (window.requestAnimationFrame || setTimeout)(renderSerial); }
  }
  bus.on('serial:out', (e) => serialWrite(e.text));
  bus.on('run:start', (e) => { if (e?.direct) return; clearSerial(); opened = serial.visible; });

  // ================= 코드 도움말 =================
  const left = ui.left('code');
  const pinsEl = h('div', { class: 'interpreter-pins' });
  const listEl = h('div', { class: 'section interpreter-help' });
  left.append(h('div', { class: 'section interpreter-help' }, h('h3', null, '지금 연결된 핀'), pinsEl), listEl);
  const pinLabel = (p) => (p[0] === 'D' ? `${p.slice(1)}번` : p);
  function paintPins() {
    const CAT = app.catalog?.CATALOG || app.catalog || {}; const p = store.project; let nl;
    try { nl = app.netlist(); } catch { nl = null; }
    const rows = [];
    for (const c of Object.values(p.components || {})) {
      const def = CAT[c.type]; if (!def || c.type === 'uno' || !nl) continue;
      const sig = (def.pins || []).filter((x) => x.role !== 'vcc' && x.role !== 'gnd');
      const got = sig.map((x) => [x.name, nl.arduinoPin(c.id, x.name)]).filter((x) => x[1]);
      if (!got.length && !sig.some((x) => x.role === 'signal')) continue;   // UNO 에 직접 꽂지 않는 부품(모터, 배터리)
      rows.push(h('div', null, h('b', null, c.name || def.label), ': ', got.length ? got.map(([n, u]) => `${n} → ${pinLabel(u)}`).join(', ') : h('span', { class: 'none' }, '아직 연결 안 됨')));
    }
    pinsEl.replaceChildren(...(rows.length ? rows : [h('div', { class: 'none' }, '회로에 부품이 아직 없어요. 회로 화면에서 부품을 놓고 전선을 이으면 여기에 핀 번호가 나와요.')]));
  }
  function paintList() {
    listEl.replaceChildren(h('h3', null, '쓸 수 있는 명령'), h('p', { class: 'interpreter-only' }, '누르면 글자 코드의 커서 자리에 들어가요.'));
    let group = null, box = null;
    for (const f of FUNCTIONS) {
      if (!f.desc) continue;
      if (f.group !== group) { group = f.group; listEl.append(h('h3', { style: { margin: '10px 0 5px', fontSize: '13px' } }, group)); if (group === '로봇뚝딱 전용') listEl.append(h('p', { class: 'interpreter-only' }, '실제 아두이노에는 없고 로봇뚝딱에서만 쓸 수 있어요.')); box = h('div', { class: 'interpreter-fnlist' }); listEl.append(box); }
      box.append(h('button', { class: 'interpreter-fnitem', title: `예: ${f.example}`, onClick: () => insertExample(f) }, h('code', null, f.usage), h('span', null, f.desc)));
    }
  }
  function insertExample(f) {
    if (store.locked) { ui.toast('실행 중에는 코드를 고칠 수 없어요. ■ 정지를 먼저 눌러요.', 'info'); return; }
    if (code().mode !== 'text') { ui.toast('블록 코드를 쓰고 있어요. 글자 탭에서 "글자 코드로 바꾸기"를 누르면 명령을 넣을 수 있어요.', 'info'); return; }
    if (ui.overlayTab('code') !== 'text') ui.setOverlayTab('code', 'text');
    insert(f.example);
  }
  paintList();
  bus.on('project:changed', (e) => { if (!state.mine && ui.mode === 'code') paintPins(); });
  bus.on('mode:changed', (e) => { if (e.mode === 'code') { paintPins(); syncFromStore(false); } });

  syncFromStore(true); paintPins(); syncSerialBtn();
  return {
    getText: () => ta.value, flush, refresh: () => syncFromStore(true), serialText: () => lines.join('\n'), pane, textarea: ta,
    marks: () => ({ err: [...state.errLines], run: state.runLine, message: msg.textContent, kind: msg.className.replace('interpreter-msg ', '') }),
  };
}
