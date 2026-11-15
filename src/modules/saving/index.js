// saving 조각: 자동 저장, 저장 지점, 파일, 로봇 이름·새 로봇, 예제 로봇, 단계 표시, 환영 창, 도움말.
import { openStorage, flags } from './storage.js';
import { EXAMPLES, buildExample, useApp } from './examples.js';
import { createTutorial, TUTORIAL_STEPS } from './tutorial.js';
import { examplesContent, helpContent, welcome, createSteps, codeIsDefault } from './panels.js';

const MAX_POINTS = 30;

export async function init(app) {
  const { store, ui, bus, h } = app;
  const q = new URLSearchParams(location.search);
  useApp(app);
  document.head.append(h('link', { rel: 'stylesheet', href: new URL('./style.css', import.meta.url).href }));
  let storage = await openStorage({ force: q.get('storage') });

  // ------------------------------------------------------------ 위쪽 막대
  const top = document.getElementById('top-right');
  const nameBtn = h('button', { class: 'saving-name', title: '로봇 이름을 바꿔요', onClick: () => rename() });
  const statusEl = h('span', { class: 'saving-status', 'aria-live': 'polite' });
  top.append(nameBtn, statusEl);
  ui.addTopButton({ label: '저장', title: '지금 모습을 저장 지점으로 남겨요', group: 'right', onClick: () => save() });
  const menuBtn = ui.addTopButton({ label: '파일 ▾', title: '저장 지점, 파일, 새 로봇', group: 'right', onClick: () => { menu.hidden = !menu.hidden; } });
  const item = (label, sub, fn) => h('button', { onClick: () => { menu.hidden = true; fn(); } }, label, sub ? h('small', null, sub) : null);
  const menu = h('div', { class: 'saving-menu', hidden: true },
    item('저장 지점 보기', '저장해 둔 때로 돌아가요', () => openPoints()),
    h('hr'),
    item('파일로 내보내기', '내 컴퓨터에 파일로 남겨요', () => exportFile()),
    item('파일 불러오기', '내보낸 파일을 다시 열어요', () => importFile()),
    h('hr'),
    item('새 로봇', '빈 작업장에서 새로 시작해요', () => newRobot()),
  );
  const wrap = h('span', { class: 'saving-menu-wrap' }); menuBtn.replaceWith(wrap); wrap.append(menuBtn, menu);
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !wrap.contains(e.target)) menu.hidden = true; });
  ui.addTopButton({ label: '예제', title: '다 만들어진 예제 로봇을 열어요', group: 'right', more: 4, onClick: () => openExamples() });
  ui.addTopButton({ label: '?', title: '도움말', group: 'right', onClick: () => openHelp() });

  const setStatus = (kind) => {
    statusEl.className = `saving-status ${kind === 'busy' ? 'busy' : kind === 'bad' ? 'bad' : ''}`.trim();
    statusEl.textContent = kind === 'busy' ? '저장 중…' : kind === 'bad' ? '저장 안 됨' : '저장됨';
    statusEl.title = kind === 'bad' ? '자동 저장을 하지 못했어요. "파일 → 파일로 내보내기"로 로봇을 지켜 주세요.' : '로봇은 이 브라우저에 자동으로 저장돼요.';
  };
  const refreshName = () => { nameBtn.textContent = store.project.meta?.name || '내 로봇'; };

  // ------------------------------------------------------------ 자동 저장
  let dirty = false; let timer = null; let restoring = false; let warnedBad = false;
  function bad(e) {
    console.warn('[saving] 자동 저장 실패', e?.message || e); setStatus('bad');
    if (!warnedBad) { warnedBad = true; ui.toast('자동 저장을 하지 못했어요. "파일 → 파일로 내보내기"로 로봇을 지켜 주세요.', 'warn', 6000); }
  }
  async function flush() {
    clearTimeout(timer); timer = null;
    if (!dirty) return true;
    dirty = false;
    if (storage.kind === 'memory') { setStatus('bad'); return false; }
    try { await storage.setAuto({ time: Date.now(), json: store.serialize() }); flags.remove('last'); if (!dirty) setStatus('ok'); return true; } catch (e) { bad(e); return false; }
  }
  bus.on('project:changed', (e) => {
    refreshName();
    if (restoring) return;
    if (e.source === 'load') ran = flags.get('ran') === String(store.project.meta.created);
    dirty = true; setStatus('busy'); clearTimeout(timer); timer = setTimeout(flush, 1000);
  });
  // 창을 닫는 순간에는 IndexedDB 가 끝까지 못 쓸 수 있어서 작은 로봇은 localStorage 에도 남긴다.
  window.addEventListener('pagehide', () => { if (!dirty) return; try { const json = store.serialize(); if (json.length < 2000000) window.localStorage.setItem('robotttukttak:last', JSON.stringify({ time: Date.now(), json })); } catch { /* 무시 */ } });
  /** 자동 저장본을 불러온다. 있으면 true */
  async function restore() {
    let rec = null;
    try { rec = await storage.getAuto(); } catch (e) { console.warn('[saving] 자동 저장본을 읽지 못했어요', e); }
    try { const b = JSON.parse(flags.get('last') || 'null'); if (b?.json && (!rec || b.time > rec.time)) rec = b; } catch { /* 무시 */ }
    if (!rec?.json) return false;
    restoring = true;
    try { store.load(rec.json); } catch (e) { console.warn('[saving] 자동 저장본이 망가졌어요', e); ui.toast('자동 저장된 로봇을 읽지 못해서 새 로봇으로 시작해요.', 'warn'); return false; } finally { restoring = false; }
    ran = flags.get('ran') === String(store.project.meta.created);
    setStatus('ok'); return true;
  }

  // ------------------------------------------------------------ 바꿔치기 전 확인
  const isEmpty = () => { const p = store.project; return !Object.keys(p.parts).length && Object.keys(p.components).length <= 1 && !Object.keys(p.wires).length && codeIsDefault(p.code.text) && !Object.keys(p.world.obstacles).length; };
  const running = () => { if (store.locked) { ui.toast('실행을 멈춘 뒤에 해 주세요.', 'warn'); return true; } return false; };
  /** 지금 로봇이 사라지는 일을 하기 전에 묻는다. → 계속해도 되면 true */
  async function okToReplace(what) {
    if (running()) return false;
    if (isEmpty()) return true;
    const v = await ui.modal({ title: what, content: '지금 만들던 로봇은 화면에서 사라져요. 저장 지점을 만들어 두면 나중에 다시 돌아올 수 있어요.', buttons: [{ label: '취소', value: null }, { label: '그냥 열기', value: 'go' }, { label: '저장하고 열기', value: 'save', kind: 'primary' }] }).promise;
    if (!v) return false;
    if (v === 'save') await save(`${timeName()} (자동)`, { silent: true });
    return true;
  }

  // ------------------------------------------------------------ 저장 지점
  function timeName(t = Date.now()) { const d = new Date(t); const hh = d.getHours(); return `${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} 저장`; }
  function dateText(t) { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${timeName(t).replace(' 저장', '')}`; }
  async function listPoints() { try { return (await storage.listPoints()).sort((a, b) => b.time - a.time); } catch (e) { console.warn(e); return []; } }
  /** 저장 지점 만들기. name 을 안 주면 물어본다. → 저장 지점 id | null */
  async function save(name, opts = {}) {
    if (name == null) { name = await ui.prompt({ title: '저장 지점 만들기', label: '이름', value: timeName(), ok: '저장' }); if (name == null) return null; }
    name = String(name).trim() || timeName();
    const list = await listPoints();
    if (list.length >= MAX_POINTS) {
      const oldest = list[list.length - 1];
      if (!opts.silent && !(await ui.confirm({ title: '저장 지점이 꽉 찼어요', message: `저장 지점은 ${MAX_POINTS}개까지 만들 수 있어요. 가장 오래된 "${oldest.name}" 을(를) 지우고 저장할까요?`, ok: '지우고 저장', danger: true }))) return null;
      for (const old of list.slice(MAX_POINTS - 1)) await storage.deletePoint(old.id);
    }
    const p = store.project;
    const rec = { id: app.uid('s'), name, time: Date.now(), parts: Object.keys(p.parts).length, comps: Object.keys(p.components).length - 1, json: store.serialize() };
    try { await storage.putPoint(rec); } catch (e) { console.warn(e); ui.toast('저장하지 못했어요. 저장할 자리가 모자랄 수 있어요. 파일로 내보내 주세요.', 'error', 5000); return null; }
    if (!opts.silent) ui.toast(`"${name}" 저장 지점을 만들었어요.`, 'ok');
    if (!flags.get('exportTip')) {
      flags.set('exportTip', '1');
      if (!opts.silent) ui.modal({ title: '알아 두세요', content: '브라우저 기록을 지우면 자동 저장이 사라져요. 중요한 로봇은 파일로 내보내 두세요.', buttons: [{ label: '알겠어요', value: null }, { label: '지금 파일로 내보내기', value: 'x', kind: 'primary' }] }).promise.then((v) => { if (v) exportFile(); });
    }
    return rec.id;
  }
  async function loadPoint(id, opts = {}) {
    const rec = (await listPoints()).find((x) => x.id === id); if (!rec) return false;
    if (opts.silent ? running() : !(await okToReplace(`"${rec.name}" 불러오기`))) return false;
    try { store.load(rec.json); } catch (e) { ui.toast('이 저장 지점은 망가져서 열 수 없어요.', 'error'); return false; }
    ui.toast(`"${rec.name}" 때로 돌아왔어요.`, 'ok'); return true;
  }
  async function openPoints() {
    const listEl = h('div', { class: 'saving-points' });
    const m = ui.modal({ title: '저장 지점', content: h('div', null, listEl, h('div', { class: 'saving-note' }, '저장 지점은 이 브라우저에만 있어요. 다른 컴퓨터로 가져가려면 "파일로 내보내기"를 써요.')), buttons: [{ label: '닫기', value: null }, { label: '지금 저장하기', value: 'save', kind: 'primary' }], wide: true });
    m.promise.then((v) => { if (v === 'save') save().then(() => openPoints()); });
    const draw = async () => {
      const list = await listPoints();
      listEl.replaceChildren();
      if (!list.length) listEl.append(h('div', { class: 'empty' }, '아직 저장 지점이 없어요. 위쪽의 "저장"을 누르면 지금 모습을 남길 수 있어요.'));
      for (const rec of list) {
        listEl.append(h('div', { class: 'saving-point', dataset: { point: rec.id } },
          h('div', { class: 'info' }, h('b', null, rec.name), h('span', null, `${dateText(rec.time)} · 물체 ${rec.parts}개 · 부품 ${rec.comps}개`)),
          h('div', { class: 'acts' },
            ui.button('불러오기', async () => { m.close(null); await loadPoint(rec.id); }, { small: true, kind: 'primary' }),
            ui.button('이름 바꾸기', async () => { const n = await ui.prompt({ title: '저장 지점 이름 바꾸기', label: '이름', value: rec.name }); if (n && n.trim()) { await storage.putPoint({ ...rec, name: n.trim() }); draw(); } }, { small: true }),
            ui.button('지우기', async () => { if (await ui.confirm({ title: '저장 지점 지우기', message: `"${rec.name}" 을(를) 지울까요? 지우면 되돌릴 수 없어요.`, ok: '지우기', danger: true })) { await storage.deletePoint(rec.id); draw(); } }, { small: true, kind: 'danger' }),
          )));
      }
    };
    draw();
  }

  // ------------------------------------------------------------ 파일
  function exportFile() {
    const name = `${(store.project.meta.name || '내 로봇').replace(/[\\/:*?"<>|]/g, '_').trim() || '내 로봇'}.robot.json`;
    const json = store.serialize(true);
    try {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = h('a', { href: url, download: name, style: { display: 'none' } }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      flags.set('exportTip', '1'); ui.toast(`"${name}" 파일로 내보냈어요.`, 'ok');
    } catch (e) { console.warn(e); ui.toast('파일을 만들지 못했어요.', 'error'); }
    return { name, json };
  }
  /** 글자(JSON)나 객체가 로봇뚝딱 파일인지 확인한다. → {ok:true, project} | {ok:false, message} */
  function parseProject(src) {
    let p = src;
    if (typeof src === 'string') { try { p = JSON.parse(src); } catch { return { ok: false, message: '로봇뚝딱 파일이 아니에요. 이름이 ".robot.json" 으로 끝나는 파일을 골라 주세요.' }; } }
    if (!p || typeof p !== 'object' || p.format !== app.FORMAT) return { ok: false, message: '로봇뚝딱 파일이 아니에요. 이름이 ".robot.json" 으로 끝나는 파일을 골라 주세요.' };
    if (Number(p.version) > app.VERSION) return { ok: false, message: '더 새로운 로봇뚝딱에서 만든 파일이라 여기서는 열 수 없어요.' };
    for (const k of ['parts', 'bodies', 'joints', 'components', 'wires']) if (p[k] != null && (typeof p[k] !== 'object' || Array.isArray(p[k]))) return { ok: false, message: '파일 내용이 망가져서 열 수 없어요. 다시 내보낸 파일로 해 보세요.' };
    return { ok: true, project: p };
  }
  function pickFile() {
    return new Promise((done) => {
      const input = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
      input.addEventListener('change', () => { done(input.files[0] || null); input.remove(); });
      input.addEventListener('cancel', () => { done(null); input.remove(); });
      document.body.append(input); input.click();
    });
  }
  /** 파일 불러오기. src 없음 = 파일 고르기 창, File/글자/객체 = 바로 불러오기. → Promise<boolean> */
  async function importFile(src, opts = {}) {
    if (running()) return false;
    if (src == null) { src = await pickFile(); if (!src) return false; }
    if (typeof Blob !== 'undefined' && src instanceof Blob) { try { src = await src.text(); } catch { ui.toast('파일을 읽지 못했어요.', 'error'); return false; } }
    const res = parseProject(src);
    if (!res.ok) { ui.toast(res.message, 'error', 5000); return false; }
    if (!opts.silent && !(await okToReplace('파일 불러오기'))) return false;
    try { store.load(res.project); } catch (e) { ui.toast('파일 내용이 망가져서 열 수 없어요.', 'error'); return false; }
    ui.toast(`"${store.project.meta.name}" 로봇을 불러왔어요.`, 'ok'); return true;
  }
  // 창에 파일을 끌어다 놓기
  const drop = h('div', { class: 'saving-drop', hidden: true }, h('div', null, '여기에 놓으면 로봇 파일을 불러와요'));
  document.body.append(drop);
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); drop.hidden = false; });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.hidden = true; });
  window.addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); drop.hidden = true; const f = e.dataTransfer.files[0]; if (f) importFile(f); });

  // ------------------------------------------------------------ 이름·새 로봇
  async function rename() {
    if (running()) return;
    const n = await ui.prompt({ title: '로봇 이름', label: '이름', value: store.project.meta.name || '' });
    if (n == null || !n.trim()) return;
    store.update('로봇 이름 바꾸기', ['meta'], (p) => { p.meta.name = n.trim().slice(0, 40); });
  }
  async function newRobot() {
    if (!(await okToReplace('새 로봇 만들기'))) return false;
    store.reset(); ui.setMode('model'); ui.toast('새 로봇을 시작해요.', 'ok'); return true;
  }

  // ------------------------------------------------------------ 예제·도움말
  async function loadExample(id, opts = {}) {
    const ex = EXAMPLES.find((e) => e.id === id); if (!ex) { ui.toast('그런 예제가 없어요.', 'error'); return false; }
    if (opts.silent ? running() : !(await okToReplace(`"${ex.name}" 예제 열기`))) return false;
    store.load(ex.build());
    ui.setMode('world'); app.modules.workspace?.resetView?.();
    ui.toast(`"${ex.name}" 예제를 열었어요. ▶ 실행을 눌러 보세요.`, 'ok', 4000);
    return true;
  }
  function openExamples() {
    const m = ui.modal({ title: '예제 로봇', content: examplesContent(app, async (id) => { m.close(null); await loadExample(id); }), buttons: [{ label: '닫기', value: null }], wide: true });
    m.body.parentElement.style.width = 'auto'; m.body.parentElement.style.maxWidth = '94vw';
    return m;
  }
  function openHelp(tab) { return ui.modal({ title: '도움말', content: helpContent(app, tab), buttons: [{ label: '닫기', value: null }], wide: true }); }
  // ------------------------------------------------------------ 따라 하기
  const tutorial = createTutorial(app, { flags });
  /** 따라 하기 "바퀴 두 개 자동차 만들기"를 시작한다. opts.fresh: true = 새 로봇에서, false = 지금 로봇에서, 없음 = 물어봄. → Promise<boolean> */
  async function startTutorial(opts = {}) {
    if (running()) return false;
    let fresh = opts.fresh;
    if (fresh == null && !isEmpty()) {
      const v = await ui.modal({ title: '따라 하기: 바퀴 두 개 자동차 만들기', content: '지금 만들던 로봇이 있어요. 어디에서 시작할까요?', buttons: [{ label: '취소', value: null }, { label: '지금 로봇에서 이어 하기', value: 'keep' }, { label: '저장하고 새 로봇으로', value: 'new', kind: 'primary' }] }).promise;
      if (!v) return false;
      fresh = v === 'new';
      if (fresh) await save(`${timeName()} (자동)`, { silent: true });
    }
    if (fresh && !isEmpty()) store.reset();
    return tutorial.start();
  }

  // ------------------------------------------------------------ 단계 표시
  let ran = false;
  bus.on('run:start', () => { ran = true; flags.set('ran', String(store.project.meta.created)); });
  const steps = createSteps(app, () => ran);

  // ------------------------------------------------------------ 시작
  let restored = false;
  if (!q.has('fresh')) restored = await restore();
  refreshName(); setStatus(storage.kind === 'memory' ? 'bad' : 'ok'); steps.refresh();
  if (storage.kind === 'memory') setTimeout(() => ui.toast('이 브라우저에서는 자동 저장을 쓸 수 없어요. 로봇을 지키려면 "파일 → 파일로 내보내기"를 해 주세요.', 'warn', 6000), 600);
  bus.on('app:ready', async () => {
    const auto = !q.has('nowelcome') && navigator.webdriver !== true && !flags.get('welcomed') && !restored && isEmpty();
    if (!q.has('welcome') && !auto) { if (flags.get('tutorial') && navigator.webdriver !== true && !q.has('nowelcome')) tutorial.start(); return; }
    const { choice, never } = await welcome(app);
    if (never) flags.set('welcomed', '1');
    if (choice === 'tutorial') startTutorial(); else if (choice === 'examples') openExamples();
  });

  return {
    save, exportFile, importFile, EXAMPLES, loadExample, startTutorial, buildExample,
    // 그 밖(시험·다른 조각용)
    tutorial, TUTORIAL_STEPS, stopTutorial: () => tutorial.stop(),
    restore, flush, listPoints, loadPoint, openPoints, openExamples, openHelp, newRobot, parseProject,
    get storageKind() { return storage.kind; },
  };
}
