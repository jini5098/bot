// circuit 조각: 2D 회로 화면. 부품을 꺼내고, 핀과 핀을 전선으로 잇고, 배선을 검사한다.
import { shapeOf, pinPos, bbox, rotOf, freeSpot, wirePath, wireMids } from './layout.js';
import { check as runCheck, autoWireInto, wantsFor, recommendFor, pairWarning, pinName, hasWireBetween } from './rules.js';
import { CSS } from './style.js';

const PALETTE = ['#3f7fd1', '#4f9d69', '#c98a1b', '#8a63b8', '#d07a3a', '#3a9aa6'];
const RED = '#d9583f', BLACK = '#2b2a28';
const CAT_COLOR = { '보드': ['#2c8a8f', '#1f6a6e', '#ffffff'], '센서': ['#dcebd9', '#9fbf9a', '#2b2a28'], '움직임': ['#f6e3b8', '#d8b565', '#2b2a28'], '표시와 소리': ['#e4dcf2', '#b3a3d6', '#2b2a28'], '전원': ['#f3d2c9', '#d99a88', '#2b2a28'] };
const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
const textW = (s, size) => [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e7f ? size : size * 0.58), 0);
const keyOf = (x) => `${x.comp}|${x.pin}`;
const viaOf = (w) => (Array.isArray(w.via) ? w.via.filter((v) => Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1])) : []);

export async function init(app) {
  const { ui, store, bus, ops, catalog, runtime, keys } = app; const h = ui.h; const CATALOG = catalog.CATALOG;
  document.head.append(h('style', { text: CSS }));

  const S = { view: { x: 40, y: 40, s: 1 }, fitted: false, wiring: null, mouse: { x: 0, y: 0 }, hover: null, selWire: null, hl: null, drag: null, press: null, issues: [], runSig: '', tick: 0 };
  let raf = 0;

  // ---- 화면 틀 ----
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'circuit-svg');
  svg.innerHTML = '<defs><pattern id="circuit-grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#d9d0bf"/></pattern></defs><rect class="circuit-bg" width="100%" height="100%" fill="url(#circuit-grid)"/><g class="circuit-world"></g>';
  const world = svg.querySelector('.circuit-world'); const gridPat = svg.querySelector('pattern');
  const tip = h('div', { class: 'circuit-tip', hidden: true });
  const chip = h('div', { class: 'circuit-chip', hidden: true });
  const btn = {
    fit: ui.button('한눈에 보기', () => { fit(); invalidate(); }, { small: true, title: '모든 부품이 보이게 맞춰요' }),
    rot: ui.button('돌리기', () => rotateSel(), { small: true, title: '고른 부품을 90도 돌려요 (R)' }),
    auto: ui.button('자동으로 연결', () => autoSel(), { small: true, kind: 'primary', title: '고른 부품의 빈 핀을 알맞은 곳에 이어 줘요' }),
    all: ui.button('전부 자동으로 연결', () => api.autoWireAll(), { small: true, title: '모든 부품의 빈 핀을 한꺼번에 이어 줘요' }),
    del: ui.button('지우기', () => removeSel(), { small: true, kind: 'danger', title: '고른 부품이나 전선을 지워요 (Delete)' }),
  };
  const wirebar = h('div', { class: 'circuit-wirebar', hidden: true });
  const bar = h('div', { class: 'circuit-bar' }, btn.fit, h('span', { class: 'circuit-gap' }), btn.rot, btn.auto, btn.all, btn.del, wirebar);
  const main = h('div', { class: 'circuit-main' }, svg, bar, chip, tip);
  const summary = h('div', { class: 'circuit-summary' }); const issuesEl = h('div', { class: 'circuit-issues' });
  const side = h('aside', { class: 'circuit-side' }, h('h3', null, '배선 검사'), summary, issuesEl,
    h('div', { class: 'circuit-help' }, '핀(동그라미)을 누르고 다른 핀을 누르면 전선이 생겨요. 빨간 핀은 +, 검은 핀은 −, 흰 핀은 신호예요.'));
  ui.overlay('circuit').append(h('div', { class: 'circuit-root' }, main, side));

  // ---- 도움 함수 ----
  const NL = () => (store.locked && runtime.netlist ? runtime.netlist : app.netlist());
  const compsOf = (p) => Object.values(p.components).filter((c) => CATALOG[c.type] && c.circuit);
  const selIds = () => (store.selection.kind === 'component' ? store.selection.ids.filter((id) => store.project.components[id]) : []);
  const visible = () => ui.mode === 'circuit';
  function invalidate() { if (!raf) raf = requestAnimationFrame(render); }
  function toWorld(e) { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left - S.view.x) / S.view.s, y: (e.clientY - r.top - S.view.y) / S.view.s }; }
  function pickAt(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY); if (!el || !svg.contains(el)) return null;
    const t = el.closest('[data-pin],[data-via],[data-viaadd],[data-wire],[data-comp]'); if (!t) return null;
    const vv = t.dataset.via || t.dataset.viaadd;
    if (vv) { const i = vv.lastIndexOf('|'); return { kind: t.dataset.via ? 'via' : 'viaadd', id: vv.slice(0, i), index: Number(vv.slice(i + 1)) }; }
    if (t.dataset.pin) { const i = t.dataset.pin.indexOf('|'); return { kind: 'pin', comp: t.dataset.pin.slice(0, i), pin: t.dataset.pin.slice(i + 1) }; }
    if (t.dataset.wire) return { kind: 'wire', id: t.dataset.wire };
    return { kind: 'comp', id: t.dataset.comp };
  }
  function fit() {
    const cs = compsOf(store.project); const r = svg.getBoundingClientRect(); if (!cs.length || r.width < 50) return false;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of cs) { const b = bbox(c); x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
    x0 -= 50; x1 += 50; y0 -= 80; y1 += 50;
    const s = Math.max(0.3, Math.min(1.25, r.width / (x1 - x0), r.height / (y1 - y0)));
    S.view = { s, x: r.width / 2 - ((x0 + x1) / 2) * s, y: r.height / 2 - ((y0 + y1) / 2) * s + 14 }; return true;
  }
  function centerOn(ids) {
    const cs = ids.map((id) => store.project.components[id]).filter((c) => c?.circuit); const r = svg.getBoundingClientRect(); if (!cs.length || r.width < 50) return;
    const b = cs.map(bbox); const x0 = Math.min(...b.map((v) => v.x0)), x1 = Math.max(...b.map((v) => v.x1)), y0 = Math.min(...b.map((v) => v.y0)), y1 = Math.max(...b.map((v) => v.y1));
    const { x, y, s } = S.view; const inside = x0 * s + x > 10 && x1 * s + x < r.width - 10 && y0 * s + y > 50 && y1 * s + y < r.height - 10;
    if (!inside) { S.view.x = r.width / 2 - ((x0 + x1) / 2) * s; S.view.y = r.height / 2 - ((y0 + y1) / 2) * s; }
  }
  function wireColors(p, nl) {
    const map = new Map(); let n = 0; const out = {};
    for (const w of Object.values(p.wires)) {
      const ca = p.components[w.a.comp], cb = p.components[w.b.comp]; if (!ca || !cb) continue;
      if (w.color) { out[w.id] = w.color; continue; }
      const net = nl.netOf(w.a.comp, w.a.pin);
      if (!map.has(net)) {
        const mem = nl.members(w.a.comp, w.a.pin); const rail = nl.rail(w.a.comp, w.a.pin) || (w.a.comp === nl.unoId && /^(5V|3V3)$/.test(w.a.pin) ? 'vcc' : w.a.comp === nl.unoId && /^GND/.test(w.a.pin) ? 'gnd' : null);
        const bat = (pin) => mem.some((m) => p.components[m.comp]?.type === 'battery' && m.pin === pin);
        map.set(net, rail === 'gnd' || bat('N') ? BLACK : rail === 'vcc' || bat('P') ? RED : PALETTE[n++ % PALETTE.length]);
      }
      out[w.id] = map.get(net);
    }
    return out;
  }
  const iconCache = new Map();
  function iconOf(type) {
    if (iconCache.has(type)) return iconCache.get(type);
    let s = ''; try { s = app.modules.devices?.icon?.(type) || ''; } catch (e) { s = ''; }
    if (typeof s !== 'string' || !/^\s*<svg/i.test(s)) s = '';
    else s = s.replace(/^\s*<svg([^>]*)>/i, (m, a) => `<svg${a.replace(/\s(width|height|x|y)="[^"]*"/gi, '')} x="-17" y="-17" width="34" height="34">`);
    if (app.ready) iconCache.set(type, s);
    return s;
  }
  function viewOf(c) { if (!store.locked) return null; try { return runtime.behavior(c.id)?.view?.() || null; } catch (e) { return null; } }

  // ---- 그리기 ----
  function compSvg(c, ctx) {
    const def = CATALOG[c.type]; const s = shapeOf(c.type); const rot = rotOf(c); const flip = rot >= 180;
    const [fill, stroke, ink] = CAT_COLOR[def.category] || CAT_COLOR['센서'];
    const sel = ctx.sel.has(c.id), hl = ctx.hlComps.has(c.id);
    const T = (x, y, str, cls, o = {}) => {
      let anchor = o.anchor || 'middle'; if (flip && anchor !== 'middle') anchor = anchor === 'start' ? 'end' : 'start';
      const fit = o.max && textW(str, o.size || 12) > o.max ? ` textLength="${o.max}" lengthAdjust="spacingAndGlyphs"` : '';
      return `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}" dominant-baseline="central" fill="${o.fill || ink}"${flip ? ` transform="rotate(180 ${x} ${y})"` : ''}${fit}>${esc(str)}</text>`;
    };
    const sh = rot === 90 ? [3, 0] : rot === 180 ? [0, -3] : rot === 270 ? [-3, 0] : [0, 3];
    const x = -s.w / 2, y = -s.h / 2; const press = store.locked && (c.type === 'button' || c.type === 'touch');
    const box = (dx, dy) => `M${x + dx + 12} ${y + dy}h${s.w - 22}q10 0 10 10v${s.h - 23}q0 13 -13 13h${-(s.w - 24)}q-11 0 -11 -11v${-(s.h - 23)}q0 -12 12 -12z`;
    let g = `<g transform="translate(${c.circuit.x} ${c.circuit.y}) rotate(${rot})">`;
    if (c.type === 'uno') g += `<rect x="${x - 12}" y="-58" width="34" height="38" rx="4" fill="#c9c4ba" stroke="#9c968a" stroke-width="1.5" data-comp="${c.id}"/><rect x="${x - 7}" y="14" width="28" height="34" rx="4" fill="#3a3936" data-comp="${c.id}"/>`;
    g += `<path class="circuit-shadow" d="${box(sh[0], sh[1])}"/>`;
    g += `<path class="circuit-body${press ? ' circuit-press' : ''}" data-comp="${c.id}" d="${box(0, 0)}" fill="${fill}" stroke="${sel ? 'var(--accent)' : stroke}" stroke-width="${sel ? 3.5 : 2}"/>`;
    if (hl) g += `<path d="${box(0, 0)}" fill="none" stroke="var(--warn)" stroke-width="4" stroke-dasharray="9 6" pointer-events="none"/>`;
    g += T(s.nameAt[0], s.nameAt[1], c.name, 'circuit-name', { max: s.nameMax, size: 12.5 });
    for (const pd of def.pins) {
      const q = s.pins[pd.name]; if (!q) continue;
      if (q.side === 'left') g += T(q.x + 11, q.y, q.text, 'circuit-pinlabel', { anchor: 'start' });
      else if (q.side === 'right') g += T(q.x - 11, q.y, q.text, 'circuit-pinlabel', { anchor: 'end' });
      else g += T(q.x, q.y + (q.side === 'top' ? 15 : -15), q.text, 'circuit-pinlabel');
    }
    const v = viewOf(c); const pressed = press && runtime.inputs[c.id];
    if (s.area) {
      const a = s.area; let inner = ''; const vals = [];
      if (v?.text) { const lines = v.text.slice(0, 4); const hh = lines.length * 11 + 8; inner += `<rect x="-44" y="${-hh / 2 - 4}" width="88" height="${hh}" rx="3" fill="#cfe0a6" stroke="#8ea36a" stroke-width="1.5"/>` + lines.map((ln, i) => `<text class="circuit-lcd" x="-40" y="${-hh / 2 + 5.5 + i * 11}" dominant-baseline="central">${esc(String(ln).slice(0, 16))}</text>`).join(''); }
      else if (v?.canvas) { let url = ''; try { url = v.canvas.toDataURL(); } catch (e) { url = ''; } if (url) inner += `<rect x="-34" y="-20" width="68" height="36" rx="3" fill="#1d1d1b"/><image href="${url}" x="-32" y="-18" width="64" height="32" style="image-rendering:pixelated"/>`; }
      else if (c.type === 'led') { const lit = v?.lit != null ? Math.max(0, Math.min(1, v.lit)) : store.locked ? 0 : 1; inner += `<circle r="12" cy="-2" fill="#fffdf8" stroke="${BLACK}" stroke-width="1.5"/><circle r="12" cy="-2" fill="${esc(v?.color || c.props?.color || RED)}" opacity="${(0.18 + 0.82 * lit).toFixed(2)}"/>`; }
      else if (c.type === 'resistor') inner += `<path d="M-30 -2h10l4 -7l8 14l8 -14l8 14l4 -7h18" fill="none" stroke="${BLACK}" stroke-width="2" stroke-linejoin="round"/>`;
      else inner += iconOf(c.type);
      if (v?.lit != null && c.type !== 'led' && v.lit > 0.02) inner += `<circle cx="34" cy="-14" r="6" fill="${esc(v.color || '#f2c94c')}" stroke="${BLACK}" stroke-width="1.2"/>`;
      if (v?.swatch) inner += `<rect x="26" y="-22" width="16" height="16" rx="4" fill="${esc(v.swatch)}" stroke="${BLACK}" stroke-width="1.2"/>`;
      if (v?.value != null && v.value !== '') vals.push(String(v.value)); if (v?.angle != null) vals.push(`${Math.round(v.angle)}°`); if (v?.sound) vals.push(`♪ ${Math.round(v.sound)}Hz`); if (pressed && !vals.includes('눌림')) vals.push('눌림');
      const fl = flip ? ' rotate(180)' : '';
      g += `<g transform="translate(${a.x} ${a.y})${fl}" pointer-events="none">${inner}</g>`;
      if (vals.length) g += T(a.x, a.y + (flip ? -1 : 1) * (a.h / 2 - 6), vals.join(' · ').slice(0, 26), 'circuit-value', { fill: 'var(--accent)', max: 124, size: 11 });
    }
    // 딱지: 아직 몸체에 안 붙음 / 연결된 관절
    const notes = []; let warn = false;
    if (!c.mount) { notes.push('아직 몸체에 안 붙음'); warn = true; }
    if (def.viaJoint) { const j = c.jointId && store.project.joints[c.jointId]; notes.push(j ? `관절: ${j.name || '이름 없음'}` : '관절에 안 달림'); }
    let out = '';
    if (notes.length) {
      const str = notes.join(' · '); const w = textW(str, 10) + 14; const cls = warn ? ' warn' : '';
      if (s.noteInside) { const [nx, ny] = s.noteInside; g += `<g${flip ? ` transform="rotate(180 ${nx} ${ny})"` : ''} pointer-events="none"><rect class="circuit-notebox${cls}" x="${nx - w / 2}" y="${ny - 9}" width="${w}" height="18" rx="8"/><text class="circuit-note${cls}" x="${nx}" y="${ny}" text-anchor="middle" dominant-baseline="central">${esc(str)}</text></g>`; }
      else { const b = bbox(c); const nx = c.circuit.x, ny = b.y1 + 16; out = `<g pointer-events="none"><rect class="circuit-notebox${cls}" x="${nx - w / 2}" y="${ny - 9}" width="${w}" height="18" rx="8"/><text class="circuit-note${cls}" x="${nx}" y="${ny}" text-anchor="middle" dominant-baseline="central">${esc(str)}</text></g>`; }
    }
    return g + '</g>' + out;
  }
  function render() {
    raf = 0; if (!visible()) return;
    const p = store.project; const nl = NL(); const cs = compsOf(p);
    const ctx = { sel: new Set(selIds()), hlComps: new Set(S.hl?.comps || []) };
    const hlPins = new Set((S.hl?.pins || []).map(keyOf));
    const hoverNet = S.hover ? nl.netOf(S.hover.comp, S.hover.pin) : null;
    const colors = wireColors(p, nl);
    const recs = new Set(S.wiring && !store.locked ? recommendFor(p, S.wiring).map(keyOf) : []);
    const wired = new Set(); for (const w of Object.values(p.wires)) { wired.add(keyOf(w.a)); wired.add(keyOf(w.b)); }
    let body = '', wires = '', pins = '', handles = '', labels = '';
    for (const c of cs) body += compSvg(c, ctx);
    for (const w of Object.values(p.wires)) {
      const ca = p.components[w.a.comp], cb = p.components[w.b.comp]; if (!ca || !cb) continue;
      const a = pinPos(ca, w.a.pin), b = pinPos(cb, w.b.pin); if (!a || !b) continue;
      const via = viaOf(w); const d = wirePath(a, b, via); const on = S.selWire === w.id; const inNet = hoverNet && nl.netOf(w.a.comp, w.a.pin) === hoverNet;
      const width = on ? 6.5 : inNet ? 5 : 3.2; const dim = hoverNet && !inNet ? ' opacity="0.3"' : '';
      wires += `<path class="circuit-halo" d="${d}" stroke-width="${width + 3}"${dim}/><path class="circuit-wire" d="${d}" stroke="${esc(colors[w.id] || PALETTE[0])}" stroke-width="${width}"${dim}/>${on ? `<path class="circuit-wire" d="${d}" stroke="#fffdf8" stroke-width="1.6" stroke-dasharray="2 7"/>` : ''}<path class="circuit-wirehit" d="${d}" data-wire="${w.id}"/>`;
      const mids = (on && !store.locked) || w.label ? wireMids(a, b, via) : null;
      if (w.label) { const m = mids[Math.floor((mids.length - 1) / 2)]; const str = String(w.label).slice(0, 12); const tw = textW(str, 11) + 12; const ly = m[1] - 15; labels += `<rect class="circuit-wirelabelbox" x="${m[0] - tw / 2}" y="${ly - 9}" width="${tw}" height="18" rx="7"/><text class="circuit-wirelabel" x="${m[0]}" y="${ly}" text-anchor="middle" dominant-baseline="central">${esc(str)}</text>`; }
      if (on && !store.locked) {
        mids.forEach((m, i) => { handles += `<circle class="circuit-viaadd" data-viaadd="${w.id}|${i}" cx="${m[0]}" cy="${m[1]}" r="6"/>`; });
        via.forEach((v, i) => { handles += `<circle class="circuit-via" data-via="${w.id}|${i}" cx="${v[0]}" cy="${v[1]}" r="7"/>`; });
      }
    }
    const board = store.locked ? runtime.board : null;
    for (const c of cs) {
      const def = CATALOG[c.type];
      for (const pd of def.pins) {
        const q = pinPos(c, pd.name); if (!q) continue; const k = `${c.id}|${pd.name}`;
        let fill = pd.role === 'vcc' ? RED : pd.role === 'gnd' ? BLACK : pd.role === 'power' ? '#e0a528' : '#fffdf8';
        if (board && c.type === 'uno' && board.pins[pd.name]) { const o = board.outLevel(pd.name); if (o != null && o > 0) fill = '#f2c94c'; }
        const isHover = S.hover && S.hover.comp === c.id && S.hover.pin === pd.name; const isStart = S.wiring && S.wiring.comp === c.id && S.wiring.pin === pd.name;
        const inNet = hoverNet && nl.netOf(c.id, pd.name) === hoverNet && (wired.has(k) || isHover);
        let ring = '';
        if (recs.has(k)) ring += `<circle cx="${q.x}" cy="${q.y}" r="10.5" fill="none" stroke="var(--ok)" stroke-width="2.5"/>`;
        if (hlPins.has(k)) ring += `<circle cx="${q.x}" cy="${q.y}" r="12" fill="none" stroke="var(--warn)" stroke-width="3" stroke-dasharray="5 3"/>`;
        if (isStart || inNet) ring += `<circle cx="${q.x}" cy="${q.y}" r="9" fill="none" stroke="var(--accent)" stroke-width="2.5"/>`;
        pins += `<g class="circuit-pin" data-pin="${k}">${ring}<circle cx="${q.x}" cy="${q.y}" r="11" fill="transparent"/><circle cx="${q.x}" cy="${q.y}" r="${isHover ? 7 : 5.6}" fill="${fill}" stroke="${BLACK}" stroke-width="1.6"/></g>`;
        if (c.type !== 'uno' && wired.has(k)) {
          const up = nl.unoPins(c.id, pd.name)[0];
          if (up) pins += `<text class="circuit-netlabel" x="${q.x + q.dx * 11 + (q.dy ? 9 : 0)}" y="${q.y + q.dy * 14 + (q.dx ? -9 : 0)}" text-anchor="${q.dx < 0 ? 'end' : 'start'}">${esc(up === '3V3' ? '3.3V' : up)}</text>`;
        }
      }
    }
    let top = '';
    if (S.wiring && !store.locked) { const c = p.components[S.wiring.comp]; const a = c && pinPos(c, S.wiring.pin); if (a) top = `<path class="circuit-rubber" d="${wirePath(a, { x: S.mouse.x, y: S.mouse.y, dx: 0, dy: 0 })}"/>`; }
    world.innerHTML = body + wires + labels + pins + handles + top;
    const { x, y, s } = S.view;
    world.setAttribute('transform', `translate(${x} ${y}) scale(${s})`);
    gridPat.setAttribute('patternTransform', `translate(${x} ${y}) scale(${s})`);
    svg.classList.toggle('wiring', !!S.wiring); svg.classList.toggle('circuit-locked', store.locked);
    updateBar(); updateTip();
  }
  function updateBar() {
    const ids = selIds(); const lock = store.locked;
    btn.rot.disabled = lock || !ids.length; btn.auto.disabled = lock || !ids.length; btn.all.disabled = lock;
    btn.del.disabled = lock || (!S.selWire && !ids.filter((id) => id !== 'uno').length);
    const w = S.selWire && store.project.wires[S.selWire];
    wirebar.hidden = !w || lock;
    if (w && !lock) {
      wirebar.replaceChildren('전선 색', h('button', { class: `circuit-swatch auto${w.color ? '' : ' on'}`, title: '알아서 색을 정해요', onClick: () => setWireColor(null) }, '자동'),
        ...[RED, BLACK, ...PALETTE, '#e7c33a', '#f08db0'].map((col) => h('button', { class: `circuit-swatch${w.color === col ? ' on' : ''}`, style: { background: col }, title: '이 색으로 바꿔요', onClick: () => setWireColor(col) })),
        h('button', { class: 'circuit-mini', title: '전선에 이름표를 붙여요', onClick: () => labelWire() }, w.label ? '이름표 고치기' : '이름표'),
        ...(viaOf(w).length ? [h('button', { class: 'circuit-mini', title: '꺾는 점을 모두 없애요', onClick: () => clearVia() }, '곧게 펴기')] : []));
    }
    let msg = '';
    if (lock) msg = '실행 중이에요. 회로는 볼 수만 있어요. 버튼과 터치 센서는 마우스로 눌러 볼 수 있어요.';
    else if (S.selWire && store.project.wires[S.selWire]) msg = '전선 위 점선 동그라미를 끌면 전선이 꺾여요. 꺾는 점을 두 번 누르면 없어져요.';
    else if (S.wiring) msg = `「${pinName(store.project, S.wiring.comp, S.wiring.pin)}」에서 전선을 시작했어요. 이을 핀을 눌러요. 초록 동그라미가 추천 자리예요. (Esc: 그만두기)`;
    chip.hidden = !msg; chip.textContent = msg; chip.classList.toggle('run', lock);
  }
  function updateTip() {
    const hv = S.hover; const p = store.project; const c = hv && p.components[hv.comp]; const pd = c && catalog.pinDef(c.type, hv.pin);
    if (!pd || S.drag) { tip.hidden = true; return; }
    const nl = NL(); const q = pinPos(c, hv.pin); const lines = [];
    const shown = c.type === 'uno' ? pinName(p, c.id, hv.pin).replace('UNO 의 ', '') : hv.pin;
    lines.push(`<b>${esc(c.name)} · ${esc(shown)}</b> — ${esc(pd.label)}`);
    const wiredTo = []; for (const w of Object.values(p.wires)) { const o = keyOf(w.a) === keyOf(hv) ? w.b : keyOf(w.b) === keyOf(hv) ? w.a : null; if (o && p.components[o.comp]) wiredTo.push(pinName(p, o.comp, o.pin)); }
    const ap = c.type === 'uno' ? (/^[DA]\d+$/.test(hv.pin) ? hv.pin : null) : nl.arduinoPin(c.id, hv.pin);
    if (wiredTo.length) lines.push(`이어진 곳: ${esc(wiredTo.slice(0, 4).join(', '))}${wiredTo.length > 4 ? ' …' : ''}`);
    if (ap && (c.type === 'uno' || pd.role === 'signal')) lines.push(`<span class="sub">코드에서는 ${ap[0] === 'D' ? `${ap.slice(1)}번` : ap} 핀이라고 써요.</span>`);
    if (c.type === 'uno' && /^D[01]$/.test(hv.pin)) lines.push('<span class="sub">컴퓨터와 이야기할 때 쓰는 핀이라 비워 두는 게 좋아요.</span>');
    if (c.type === 'l298n' && hv.pin === '5V') lines.push('<span class="sub">보통은 비워 둬요.</span>');
    if (c.type === 'button') lines.push('<span class="sub">한쪽은 숫자 핀, 반대쪽은 GND 에 이어요. 코드에서는 INPUT_PULLUP 으로 읽어요.</span>');
    if (store.locked) {
      if (c.type === 'uno' && runtime.board?.pins[hv.pin]) { const o = runtime.board.outLevel(hv.pin); lines.push(o == null ? '<span class="sub">지금: 입력으로 쓰는 중</span>' : `지금: ${o >= 1 ? 'HIGH (켜짐)' : o <= 0 ? 'LOW (꺼짐)' : `세기 ${Math.round(o * 255)}`}`); }
    } else if (S.wiring && keyOf(S.wiring) !== keyOf(hv)) {
      const warn = pairWarning(p, S.wiring, hv);
      if (hasWireBetween(p, S.wiring, hv)) lines.push('<span class="sub">이미 전선으로 이어져 있어요.</span>');
      else if (warn) lines.push(`<span class="bad">${esc(warn)}</span>`);
      else lines.push(`<span class="good">누르면 「${esc(pinName(p, S.wiring.comp, S.wiring.pin))}」와 이어져요.</span>`);
    } else if (!S.wiring) {
      if (!wiredTo.length && c.type !== 'uno') { const wants = wantsFor(p, c, hv.pin); if (wants.length) lines.push(`<span class="good">여기에 이어요 → ${esc(wants.map((w) => w.say).join(', 그리고 '))}</span>`); }
      lines.push('<span class="sub">누르면 전선을 시작해요.</span>');
    }
    tip.innerHTML = lines.join('<br>'); tip.hidden = false;
    const r = main.getBoundingClientRect(); const sx = q.x * S.view.s + S.view.x, sy = q.y * S.view.s + S.view.y;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = sx + 16, topY = sy + 16; if (left + tw > r.width - 8) left = sx - tw - 16; if (topY + th > r.height - 8) topY = sy - th - 16;
    tip.style.left = `${Math.max(8, left)}px`; tip.style.top = `${Math.max(8, topY)}px`;
  }
  const TAG = { error: '꼭 고쳐요', warn: '살펴봐요', info: '알아 두기' };
  function renderCheck() {
    S.issues = runCheck(store.project);
    const err = S.issues.filter((i) => i.level === 'error').length, warn = S.issues.filter((i) => i.level === 'warn').length;
    const others = compsOf(store.project).length > 1;
    summary.className = `circuit-summary ${err ? 'error' : warn ? 'warn' : S.issues.length || !others ? '' : 'ok'}`;
    summary.textContent = !others ? '아직 부품이 없어요. 왼쪽에서 부품을 눌러 꺼내 보세요.' : err ? `고칠 곳이 ${err}개 있어요.${warn ? ` 살펴볼 곳도 ${warn}개 있어요.` : ''}` : warn ? `살펴볼 곳이 ${warn}개 있어요.` : S.issues.length ? '아직 연결하지 않은 부품이 있어요.' : '배선이 잘 됐어요!';
    issuesEl.replaceChildren(...S.issues.map((it) => h('button', { class: `circuit-issue ${it.level}${S.hl && S.hl.message === it.message ? ' on' : ''}`, title: '누르면 회로에서 어디인지 보여 줘요', onClick: () => { S.hl = it; centerOn(it.comps); renderCheck(); invalidate(); } }, h('span', { class: 'tag' }, TAG[it.level]), it.message)));
  }

  // ---- 편집 동작 ----
  function connect(a, b) {
    if (store.locked || keyOf(a) === keyOf(b)) return false;
    const p = store.project; if (!p.components[a.comp] || !p.components[b.comp]) return false;
    if (hasWireBetween(p, a, b)) { ui.toast('이 두 핀은 이미 이어져 있어요.', 'info'); return false; }
    const warn = pairWarning(p, a, b); const id = app.uid('w');
    const ok = store.update('전선 잇기', ['wires'], (q) => { q.wires[id] = { id, a: { comp: a.comp, pin: a.pin }, b: { comp: b.comp, pin: b.pin }, color: null }; });
    if (ok && warn) ui.toast(`${warn.replace('잠깐! ', '')} 「배선 검사」를 확인해 주세요.`, 'warn', 4500);
    return ok;
  }
  function setWireColor(col) { const id = S.selWire; if (!id || !store.project.wires[id]) return; store.update('전선 색 바꾸기', ['wires'], (p) => { p.wires[id].color = col; }); }
  async function labelWire() {
    const id = S.selWire; const w = id && store.project.wires[id]; if (!w || store.locked) return;
    const v = await ui.prompt({ title: '전선 이름표', label: '이 전선에 붙일 이름이에요. 비워 두면 이름표가 없어져요. (12글자까지)', value: w.label || '' });
    if (v == null || !store.project.wires[id] || store.locked) return;
    const str = v.trim().slice(0, 12);
    store.update('전선 이름표', ['wires'], (p) => { if (str) p.wires[id].label = str; else delete p.wires[id].label; });
  }
  function clearVia() { const id = S.selWire; if (!id || !store.project.wires[id] || store.locked) return; store.update('전선 곧게 펴기', ['wires'], (p) => { delete p.wires[id].via; }); }
  function removeVia(id, index) { if (store.locked || !store.project.wires[id]) return; store.update('꺾는 점 지우기', ['wires'], (p) => { const v = viaOf(p.wires[id]); v.splice(index, 1); if (v.length) p.wires[id].via = v; else delete p.wires[id].via; }); }
  function rotateSel() { const ids = selIds(); if (!ids.length || store.locked) return; store.update('부품 돌리기', ['components'], (p) => ids.forEach((id) => { const c = p.components[id]; c.circuit.rot = (rotOf(c) + 90) % 360; })); }
  function removeSel() {
    if (store.locked) return;
    if (S.selWire) { const id = S.selWire; S.selWire = null; store.clearSelection(); ops.removeWires([id]); return; }
    const ids = selIds(); if (!ids.length) return;
    const list = ids.filter((id) => store.project.components[id]?.type !== 'uno');
    if (!list.length) { ui.toast('아두이노 UNO 는 지울 수 없어요.', 'info'); return; }
    store.clearSelection(); ops.removeComponents(list);
  }
  function addResistor(p, led) {
    let spot = { x: led.circuit.x - 180, y: led.circuit.y, rot: 0 }; const s = shapeOf('resistor');
    const hit = compsOf(p).some((c) => { const b = bbox(c); return spot.x - s.w / 2 < b.x1 + 8 && spot.x + s.w / 2 > b.x0 - 8 && spot.y - s.h / 2 < b.y1 + 8 && spot.y + s.h / 2 > b.y0 - 8; });
    if (hit) spot = freeSpot(p, 'resistor');
    return ops.raw.addComponent(p, 'resistor', { circuit: spot });
  }
  function doAuto(ids, quiet) {
    if (store.locked) { ui.toast('실행 중에는 회로를 바꿀 수 없어요. 먼저 정지를 눌러 주세요.', 'warn'); return 0; }
    const helper = { uid: app.uid, addResistor };
    const dry = autoWireInto(JSON.parse(JSON.stringify(store.project)), ids, { uid: app.uid, addResistor: (p, led) => ops.raw.addComponent(p, 'resistor', { circuit: { x: 0, y: 0, rot: 0 } }) });
    let res = dry;
    if (dry.count > 0) { const ok = store.update('자동으로 연결', ['components', 'wires'], (p) => { res = autoWireInto(p, ids, helper); }); if (!ok) return 0; }
    if (!quiet) {
      if (res.count > 0) ui.toast(`전선 ${res.count}개를 이었어요.`, 'ok');
      else if (!res.notes.length) ui.toast('더 이을 핀이 없어요. 이미 다 이어져 있어요.', 'info');
      res.notes.slice(0, 2).forEach((n) => ui.toast(n, 'warn', 5200));
    }
    return res.count;
  }
  function autoSel() {
    const ids = selIds().filter((id) => store.project.components[id]?.type !== 'uno');
    if (!ids.length) { ui.toast('아두이노 말고 연결할 부품을 골라 주세요. 한꺼번에 하려면 「전부 자동으로 연결」을 눌러요.', 'info', 4000); return; }
    doAuto(ids);
  }
  function stopWiring() { if (S.wiring) { S.wiring = null; invalidate(); } }

  // ---- 마우스 ----
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    const t = e.button === 0 ? pickAt(e) : null; const w = toWorld(e); S.mouse = w;
    const capture = () => { try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 시험용 가짜 이벤트 */ } };
    if (store.locked) {
      if (t?.kind === 'comp' && ['button', 'touch'].includes(store.project.components[t.id]?.type)) { S.press = t.id; runtime.setInput(t.id, true); capture(); invalidate(); return; }
      S.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: S.view.x, vy: S.view.y, moved: false }; capture(); return;
    }
    if (t?.kind === 'pin') {
      e.preventDefault();
      if (!S.wiring) { S.wiring = { comp: t.comp, pin: t.pin }; S.downPin = keyOf(t); S.selWire = null; }
      else if (keyOf(S.wiring) === keyOf(t)) { S.wiring = null; S.downPin = null; }
      else { connect(S.wiring, t); S.wiring = null; S.downPin = null; }
      invalidate(); return;
    }
    if ((t?.kind === 'via' || t?.kind === 'viaadd') && store.project.wires[t.id]) {
      e.preventDefault(); S.selWire = t.id;
      S.drag = { type: 'via', wire: t.id, index: t.index, insert: t.kind === 'viaadd', moved: false, start: w }; capture(); return;
    }
    if (t?.kind === 'wire') { S.selWire = t.id; S.hl = null; store.clearSelection(); invalidate(); return; }
    if (t?.kind === 'comp') {
      S.selWire = null;
      if (e.shiftKey || e.ctrlKey || e.metaKey) store.select('component', t.id, { additive: true, toggle: true });
      else if (!selIds().includes(t.id)) store.select('component', t.id);
      const ids = selIds().includes(t.id) ? selIds() : [];
      if (ids.length) { S.drag = { type: 'comp', ids, start: w, orig: new Map(ids.map((id) => [id, { ...store.project.components[id].circuit }])), vias: Object.values(store.project.wires).filter((x) => viaOf(x).length && ids.includes(x.a.comp) && ids.includes(x.b.comp)).map((x) => [x.id, viaOf(x).map((v) => [v[0], v[1]])]), moved: false }; capture(); }
      invalidate(); return;
    }
    S.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: S.view.x, vy: S.view.y, moved: false }; capture();
  });
  svg.addEventListener('pointermove', (e) => {
    const w = toWorld(e); S.mouse = w; const d = S.drag;
    if (d?.type === 'pan') {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy; if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true; svg.classList.add('panning'); S.view.x = d.vx + dx; S.view.y = d.vy + dy; invalidate(); return;
    }
    if (d?.type === 'comp') {
      const dx = w.x - d.start.x, dy = w.y - d.start.y; if (!d.moved && Math.hypot(dx, dy) * S.view.s < 4) return;
      d.moved = true;
      const sx = Math.round(dx / 10) * 10, sy = Math.round(dy / 10) * 10;   // 여러 개를 함께 옮겨도 서로의 간격이 그대로다
      store.update(d.ids.length > 1 ? '부품 함께 옮기기' : '부품 옮기기', d.vias.length ? ['components', 'wires'] : ['components'], (p) => {
        for (const id of d.ids) { const c = p.components[id], o = d.orig.get(id); if (c && o) { c.circuit.x = o.x + sx; c.circuit.y = o.y + sy; } }
        for (const [wid, via] of d.vias) if (p.wires[wid]) p.wires[wid].via = via.map((v) => [v[0] + sx, v[1] + sy]);   // 양쪽 부품이 함께 가면 꺾는 점도 따라간다
      }, { coalesce: 'circuit-move' });
      return;
    }
    if (d?.type === 'via') {
      if (!d.moved && Math.hypot(w.x - d.start.x, w.y - d.start.y) * S.view.s < 4) return;
      d.moved = true; const pt = [Math.round(w.x / 5) * 5, Math.round(w.y / 5) * 5]; let done = false;
      const ok = store.update(d.insert ? '전선 꺾기' : '꺾는 점 옮기기', ['wires'], (p) => {
        const wr = p.wires[d.wire]; if (!wr) return; const v = viaOf(wr);
        if (d.insert) v.splice(Math.min(d.index, v.length), 0, pt); else if (d.index < v.length) v[d.index] = pt; else return;
        wr.via = v; done = true;
      }, { coalesce: 'circuit-via' });
      if (ok && done) d.insert = false;
      return;
    }
    const t = pickAt(e); const hv = t?.kind === 'pin' ? { comp: t.comp, pin: t.pin } : null;
    const changed = (hv ? keyOf(hv) : '') !== (S.hover ? keyOf(S.hover) : '');
    S.hover = hv; if (changed || S.wiring) invalidate();
  });
  const endPointer = (e) => {
    const d = S.drag; S.drag = null; svg.classList.remove('panning');
    if (S.press) { runtime.setInput(S.press, false); S.press = null; invalidate(); return; }
    if (d?.type === 'comp' || d?.type === 'via') { if (d.moved) store.endCoalesce(); invalidate(); return; }
    if (d?.type === 'pan') { if (!d.moved && !store.locked && e.type === 'pointerup') { S.wiring = null; S.selWire = null; S.hl = null; store.clearSelection(); renderCheck(); } invalidate(); return; }
    if (S.wiring && S.downPin && e.type === 'pointerup') {   // 핀에서 끌어다 다른 핀에 놓아도 이어진다
      const t = pickAt(e); if (t?.kind === 'pin' && keyOf(t) !== S.downPin) { connect(S.wiring, t); S.wiring = null; invalidate(); }
    }
    S.downPin = null;
  };
  svg.addEventListener('pointerup', endPointer); svg.addEventListener('pointercancel', endPointer);
  svg.addEventListener('dblclick', (e) => { if (store.locked) return; const t = pickAt(e); if (t?.kind === 'via') { e.preventDefault(); removeVia(t.id, t.index); } });
  svg.addEventListener('pointerleave', () => { if (S.hover) { S.hover = null; invalidate(); } });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault(); const r = svg.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
    const s = Math.max(0.25, Math.min(3, S.view.s * Math.exp(-e.deltaY * 0.0015))); const k = s / S.view.s;
    S.view = { s, x: mx - (mx - S.view.x) * k, y: my - (my - S.view.y) * k }; invalidate();
  }, { passive: false });

  // ---- 키 ----
  const inCircuit = () => visible();
  keys.on('Delete', () => removeSel(), { when: inCircuit });
  keys.on('Backspace', () => removeSel(), { when: inCircuit });
  keys.on('Escape', () => { S.wiring = null; S.selWire = null; S.hl = null; renderCheck(); invalidate(); return false; }, { when: inCircuit });
  keys.on('KeyR', () => rotateSel(), { when: () => inCircuit() && !store.locked && selIds().length > 0 });

  // ---- 왼쪽: 부품 꺼내기 ----
  function buildLeft() {
    const left = ui.left('circuit');
    left.append(h('div', { class: 'section' }, h('h3', null, '부품 꺼내기'), h('p', { class: 'circuit-tipbox' }, '부품을 누르면 회로 화면에 놓여요. 그다음 핀과 핀을 눌러 전선으로 이어요.')));
    for (const cat of catalog.CATEGORIES) {
      const defs = Object.values(CATALOG).filter((d) => d.category === cat && !d.single && !d.viaJoint);
      const hasMotor = Object.values(CATALOG).some((d) => d.category === cat && d.viaJoint);
      if (!defs.length && !hasMotor) continue;
      const sec = h('div', { class: 'section' }, h('h3', null, cat), h('div', { class: 'circuit-cards' }, defs.map((d) => h('button', { class: 'circuit-card', title: `${d.label} 꺼내기`, onClick: () => takeOut(d.type) },
        h('b', null, h('span', { class: 'dot', style: { background: (CAT_COLOR[d.category] || CAT_COLOR['센서'])[0] } }), d.label), h('span', { class: 'desc' }, d.desc)))));
      if (hasMotor) sec.append(h('p', { class: 'circuit-tipbox note' }, 'DC 모터와 서보 모터는 「관절」 모드에서 관절에 달아요. 달고 나면 회로 화면에 나타나요.'));
      left.append(sec);
    }
  }
  function takeOut(type) {
    if (store.locked) return;
    const id = ops.addComponent(type, { circuit: freeSpot(store.project, type) });
    if (id) api.focus(id);
  }
  buildLeft();

  // ---- 공개 API ----
  const api = {
    /** 배선 검사 → [{level, code, message, comps, pins}] */
    check() { return runCheck(store.project); },
    /** 부품 하나의 빈 핀을 규칙대로 잇는다 → 만든 전선 수 */
    autoWire(compId) { return doAuto([compId]); },
    /** 모든 부품의 빈 핀을 잇는다 → 만든 전선 수 */
    autoWireAll() { return doAuto(Object.keys(store.project.components)); },
    /** 회로 화면으로 가서 그 부품을 골라 보여 준다 */
    focus(compId) {
      if (!store.project.components[compId]) return false;
      if (ui.mode !== 'circuit' && !store.locked) ui.setMode('circuit');
      if (!store.locked) store.select('component', compId);
      centerOn([compId]); invalidate(); return true;
    },
  };

  // ---- 소식 듣기 ----
  bus.on('project:changed', (e) => {
    const p = store.project;
    if (S.selWire && !p.wires[S.selWire]) S.selWire = null;
    if (S.wiring && !p.components[S.wiring.comp]) S.wiring = null;
    if (S.hover && !p.components[S.hover.comp]) S.hover = null;
    if (S.hl && S.hl.comps.some((id) => !p.components[id])) S.hl = null;
    if (e?.source === 'load') { S.fitted = false; if (visible()) S.fitted = fit(); }
    renderCheck(); invalidate();
  });
  bus.on('selection:changed', () => { if (selIds().length) S.selWire = null; invalidate(); });
  bus.on('mode:changed', ({ mode }) => { if (mode !== 'circuit') { S.wiring = null; S.hover = null; tip.hidden = true; return; } if (!S.fitted) S.fitted = fit(); renderCheck(); invalidate(); });
  bus.on('lock:changed', () => { S.wiring = null; S.selWire = null; S.drag = null; S.runSig = ''; invalidate(); });
  bus.on('app:ready', () => { iconCache.clear(); invalidate(); });
  bus.on('run:starting', (e) => {
    if (e?.direct) return;
    const errs = runCheck(store.project).filter((i) => i.level === 'error'); if (!errs.length) return;
    ui.toast(`배선을 확인해 주세요: ${errs[0].message}${errs.length > 1 ? ` (고칠 곳이 ${errs.length - 1}개 더 있어요. 회로 화면의 「배선 검사」를 보세요.)` : ''}`, 'warn', 6000);
  });
  bus.on('run:tick', () => {
    if (!visible() || ++S.tick % 6) return;
    let sig = ''; let canvas = false;
    for (const c of compsOf(store.project)) { const v = viewOf(c); if (v) { if (v.canvas) canvas = true; sig += `${c.id}:${v.lit ?? ''},${v.color ?? ''},${v.text ? v.text.join('|') : ''},${v.angle != null ? Math.round(v.angle) : ''},${v.sound ?? ''},${v.value ?? ''};`; } }
    const b = runtime.board; if (b) for (const k in b.pins) sig += b.outLevel(k) > 0 ? '1' : '0';
    if (canvas) sig += Math.floor(runtime.time / 200);
    if (sig !== S.runSig) { S.runSig = sig; invalidate(); }
  });
  renderCheck();
  return api;
}
