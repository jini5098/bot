// 회전체 만들기 창: 가운데 축 오른쪽에 곡선 점을 찍으면, 그 곡선을 한 바퀴 돌린 모양이 된다.
import { latheCurve } from './meshgeom.js';

const W = 420, H = 440, PX = 13, BASE = H - 24, AX = W / 2;   // 1cm = 13px
export const EXAMPLES = {
  bottle: { label: '병', smooth: true, profile: [[0, 0], [3, 0], [3.5, 1], [3.5, 7], [1.5, 10], [1.2, 13], [1.6, 13.5], [0, 13.5]] },
  wheel: { label: '바퀴', smooth: false, profile: [[0, 0], [3, 0], [4, 0.5], [4, 2.5], [3, 3], [0, 3]] },
  ball: { label: '공', smooth: true, profile: Array.from({ length: 9 }, (_, i) => { const a = -Math.PI / 2 + (i / 8) * Math.PI; return [Math.round(4 * Math.cos(a) * 100) / 100, Math.round((4 + 4 * Math.sin(a)) * 100) / 100]; }) },
};

/** → Promise<{profile, segments, smooth} | null> */
export function openLatheDialog(app, init = {}) {
  const { ui } = app; const h = ui.h;
  const st = { pts: (init.profile || []).map((p) => [p[0], p[1]]), segments: init.segments || 24, smooth: init.smooth !== false, drag: -1 };
  const canvas = h('canvas', { width: W, height: H, class: 'freeform-lathe-canvas' });
  const ctx = canvas.getContext('2d');
  const sx = (r) => AX + r * PX, sy = (y) => BASE - y * PX;
  const snap = (v) => Math.round(v * 2) / 2;
  const fromEvent = (e) => { const b = canvas.getBoundingClientRect(); const x = (e.clientX - b.left) * (W / b.width), y = (e.clientY - b.top) * (H / b.height); return { x, y, r: Math.max(0, Math.min(15, snap(Math.abs(x - AX) / PX))), yy: Math.max(0, Math.min(31, snap((BASE - y) / PX))) }; };
  function draw() {
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, W, H);
    for (let i = -16; i <= 16; i++) { ctx.strokeStyle = i % 5 === 0 ? '#d6ccb9' : '#eee7da'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(sx(i) + 0.5, 0); ctx.lineTo(sx(i) + 0.5, BASE); ctx.stroke(); }
    for (let j = 0; j <= 32; j++) { ctx.strokeStyle = j % 5 === 0 ? '#d6ccb9' : '#eee7da'; ctx.beginPath(); ctx.moveTo(0, sy(j) + 0.5); ctx.lineTo(W, sy(j) + 0.5); ctx.stroke(); }
    const curve = latheCurve(st.pts, st.smooth);
    if (curve.length >= 2) {
      ctx.beginPath(); ctx.moveTo(sx(0), sy(curve[0][1]));
      for (const [r, y] of curve) ctx.lineTo(sx(r), sy(y));
      ctx.lineTo(sx(0), sy(curve[curve.length - 1][1]));
      for (let i = curve.length - 1; i >= 0; i--) ctx.lineTo(sx(-curve[i][0]), sy(curve[i][1]));
      ctx.closePath(); ctx.fillStyle = '#cfe0f5'; ctx.fill();
      ctx.strokeStyle = '#2b2a28'; ctx.lineWidth = 2; ctx.beginPath(); curve.forEach(([r, y], i) => (i ? ctx.lineTo(sx(r), sy(y)) : ctx.moveTo(sx(r), sy(y)))); ctx.stroke();
    }
    ctx.strokeStyle = '#2b2a28'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, BASE + 1); ctx.lineTo(W, BASE + 1); ctx.stroke();
    ctx.strokeStyle = '#3f7fd1'; ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.moveTo(AX, 0); ctx.lineTo(AX, BASE); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#3f7fd1'; ctx.font = '700 12px sans-serif'; ctx.fillText('가운데 축', AX + 6, 14);
    ctx.fillStyle = '#77726a'; ctx.fillText('바닥', 6, BASE + 16); ctx.fillText('이쪽에 점을 찍어요 →', AX + 70, BASE + 16);
    st.pts.forEach(([r, y], i) => { ctx.fillStyle = '#2b2a28'; ctx.fillRect(sx(r) - 5, sy(y) - 5, 10, 10); ctx.fillStyle = i === st.drag ? '#3f7fd1' : '#fffdf8'; ctx.fillRect(sx(r) - 3, sy(y) - 3, 6, 6); });
  }
  const near = (p) => st.pts.findIndex(([r, y]) => Math.hypot(sx(r) - Math.max(p.x, 2 * AX - p.x), sy(y) - p.y) < 9);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    const p = fromEvent(e); const i = near(p);
    if (e.button === 2) { if (i >= 0) st.pts.splice(i, 1); draw(); return; }
    if (i >= 0) st.drag = i; else { st.pts.push([p.r, p.yy]); st.drag = st.pts.length - 1; }
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 없어도 된다 */ } draw();
  });
  canvas.addEventListener('pointermove', (e) => { if (st.drag < 0) return; const p = fromEvent(e); st.pts[st.drag] = [p.r, p.yy]; draw(); });
  canvas.addEventListener('pointerup', () => { st.drag = -1; draw(); });
  const segInput = h('input', { type: 'number', min: 6, max: 48, step: 1, value: st.segments });
  segInput.addEventListener('change', () => { st.segments = Math.max(6, Math.min(48, Math.round(Number(segInput.value) || 24))); segInput.value = st.segments; });
  const smoothInput = h('input', { type: 'checkbox', checked: st.smooth });
  smoothInput.addEventListener('change', () => { st.smooth = smoothInput.checked; draw(); });
  const side = h('div', { class: 'freeform-lathe-side' },
    h('p', { class: 'muted' }, '파란 점선이 가운데 축이에요. 축 오른쪽을 눌러 아래에서 위로 점을 찍으면, 그 선을 한 바퀴 돌린 모양이 돼요.'),
    h('p', { class: 'muted' }, '점을 끌면 옮겨지고, 마우스 오른쪽 버튼으로 누르면 지워져요.'),
    h('div', { class: 'freeform-label' }, '예시로 시작하기'),
    h('div', { class: 'freeform-row' }, Object.values(EXAMPLES).map((ex) => ui.button(ex.label, () => { st.pts = ex.profile.map((p) => p.slice()); st.smooth = ex.smooth; smoothInput.checked = ex.smooth; draw(); }, { small: true }))),
    h('div', { class: 'freeform-row' }, ui.button('마지막 점 지우기', () => { st.pts.pop(); draw(); }, { small: true }), ui.button('모두 지우기', () => { st.pts = []; draw(); }, { small: true })),
    h('div', { class: 'field' }, h('label', null, '둥근 정도'), segInput, h('span', { class: 'muted' }, '각')),
    h('div', { class: 'field' }, h('label', null, '부드럽게'), smoothInput));
  const m = ui.modal({ title: init.title || '회전체 만들기', wide: true, content: h('div', { class: 'freeform-lathe' }, canvas, side), buttons: [{ label: '취소', value: null }, { label: init.okLabel || '만들기', value: 'ok', kind: 'primary' }] });
  draw();
  return m.promise.then((v) => {
    if (v !== 'ok') return null;
    if (latheCurve(st.pts, false).length < 2 || !st.pts.some((p) => p[0] > 0)) { ui.toast('점을 2개 이상, 축에서 떨어진 곳에 찍어야 모양이 돼요.', 'warn'); return null; }
    return { profile: st.pts.map((p) => p.slice()), segments: st.segments, smooth: st.smooth };
  });
}
