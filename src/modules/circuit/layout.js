// 회로 화면에서 부품이 어떻게 생겼는지(크기, 핀 자리)를 정한다. 그림은 index.js 가 그린다.
// comp.circuit.x/y 는 부품 몸체의 한가운데, rot 은 시계 방향 0/90/180/270.
import { CATALOG } from '../../core/catalog.js';

const DIRS = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const cache = new Map();

function unoShape() {
  const w = 384, h = 172; const pins = {};
  for (let i = 0; i <= 13; i++) { const n = 13 - i; pins[`D${n}`] = { x: -156 + i * 24, y: -h / 2, side: 'top', text: ([3, 5, 6, 9, 10, 11].includes(n) ? '~' : '') + n }; }
  const power = [['3V3', '3.3V'], ['5V', '5V'], ['GND', 'GND'], ['GND2', 'GND'], ['VIN', 'VIN']];
  power.forEach(([name, text], i) => { pins[name] = { x: -84 + i * 24, y: h / 2, side: 'bottom', text }; });
  for (let i = 0; i <= 5; i++) pins[`A${i}`] = { x: 48 + i * 24, y: h / 2, side: 'bottom', text: `A${i}` };
  return { w, h, pins, nameAt: [0, -8], nameMax: 200, area: null, noteInside: [0, 16] };
}
function driverShape() {
  const w = 176, h = 132; const pins = {};
  ['12V', 'GND', '5V'].forEach((n, i) => { pins[n] = { x: -26 + i * 26, y: -h / 2, side: 'top', text: n }; });
  ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'].forEach((n, i) => { pins[n] = { x: -60 + i * 24, y: h / 2, side: 'bottom', text: n }; });
  pins.OUT1 = { x: -w / 2, y: -8, side: 'left', text: 'OUT1' }; pins.OUT2 = { x: -w / 2, y: 16, side: 'left', text: 'OUT2' };
  pins.OUT3 = { x: w / 2, y: -8, side: 'right', text: 'OUT3' }; pins.OUT4 = { x: w / 2, y: 16, side: 'right', text: 'OUT4' };
  return { w, h, pins, nameAt: [0, -26], nameMax: 150, area: null, noteInside: [0, 4] };
}
const TWO_SIDED = new Set(['led', 'resistor', 'button']);
function genericShape(def) {
  const w = 152; const pins = {};
  if (TWO_SIDED.has(def.type)) {
    const h = 68;
    pins[def.pins[0].name] = { x: -w / 2, y: 8, side: 'left', text: def.pins[0].name };
    pins[def.pins[1].name] = { x: w / 2, y: 8, side: 'right', text: def.pins[1].name };
    return { w, h, pins, nameAt: [0, -h / 2 + 16], nameMax: w - 16, area: { x: 0, y: 10, w: 84, h: 34 }, noteInside: null };
  }
  const n = def.pins.length; const h = Math.max(74, 40 + n * 22);
  def.pins.forEach((p, i) => { pins[p.name] = { x: -w / 2, y: -h / 2 + 40 + i * 22, side: 'left', text: p.name }; });
  return { w, h, pins, nameAt: [0, -h / 2 + 16], nameMax: w - 16, area: { x: 24, y: 14, w: 92, h: h - 40 }, noteInside: null };
}
/** 부품 종류의 모양: {w, h, pins:{이름:{x,y,side,text}}, nameAt, nameMax, area, noteInside} (몸체 가운데가 0,0) */
export function shapeOf(type) {
  if (cache.has(type)) return cache.get(type);
  const def = CATALOG[type]; if (!def) return null;
  const s = type === 'uno' ? unoShape() : type === 'l298n' ? driverShape() : genericShape(def);
  cache.set(type, s); return s;
}
export function rotOf(comp) { const r = ((Number(comp.circuit?.rot) || 0) % 360 + 360) % 360; return Math.round(r / 90) * 90 % 360; }
function turn(x, y, rot) { return rot === 90 ? [-y, x] : rot === 180 ? [-x, -y] : rot === 270 ? [y, -x] : [x, y]; }
/** 핀의 화면(회로 좌표) 위치와 바깥 방향. 모르는 핀이면 null */
export function pinPos(comp, pin) {
  const s = shapeOf(comp.type); const pd = s?.pins[pin]; if (!pd) return null;
  const rot = rotOf(comp); const [x, y] = turn(pd.x, pd.y, rot); const [dx, dy] = turn(...DIRS[pd.side], rot);
  return { x: (comp.circuit?.x || 0) + x, y: (comp.circuit?.y || 0) + y, dx, dy };
}
/** 부품이 차지하는 네모 {x0,y0,x1,y1} */
export function bbox(comp) {
  const s = shapeOf(comp.type) || { w: 100, h: 60 }; const rot = rotOf(comp);
  const w = rot % 180 ? s.h : s.w, h = rot % 180 ? s.w : s.h; const x = comp.circuit?.x || 0, y = comp.circuit?.y || 0;
  return { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
}
/** 새 부품을 놓을 빈자리(다른 부품과 안 겹치는 곳)를 찾는다. */
export function freeSpot(project, type) {
  const s = shapeOf(type) || { w: 150, h: 100 }; const boxes = Object.values(project.components).filter((c) => CATALOG[c.type]).map(bbox);
  for (let row = 0; row < 40; row++) for (let col = 0; col < 4; col++) {
    const x = 400 + col * 190, y = 60 + row * 160; const m = 14;
    const hit = boxes.some((b) => x - s.w / 2 - m < b.x1 && x + s.w / 2 + m > b.x0 && y - s.h / 2 - m < b.y1 && y + s.h / 2 + m > b.y0);
    if (!hit) return { x, y, rot: 0 };
  }
  return { x: 400, y: 60, rot: 0 };
}
/** 전선을 이루는 곡선 조각들 [[p0,c1,c2,p3],...]. a, b 는 pinPos 결과, via 는 꺾는 점 [[x,y],...] */
export function wireSegs(a, b, via) {
  const pts = [[a.x, a.y], ...(via || []), [b.x, b.y]];
  // 꺾는 점마다 지나가는 방향(앞뒤 점을 잇는 방향)을 정해 매끄럽게 잇는다.
  const dirs = pts.map((p, i) => {
    if (i === 0) return [a.dx, a.dy]; if (i === pts.length - 1) return [-b.dx, -b.dy];
    const u = [pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]]; const l = Math.hypot(u[0], u[1]) || 1; return [u[0] / l, u[1] / l];
  });
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1], dp = dirs[i], dq = [-dirs[i + 1][0], -dirs[i + 1][1]];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]); const k = Math.max(pts.length > 2 ? 8 : 26, Math.min(130, d * 0.45));
    out.push([p, [p[0] + dp[0] * k, p[1] + dp[1] * k], [q[0] + dq[0] * k, q[1] + dq[1] * k], q]);
  }
  return out;
}
/** 부드러운 전선 곡선(SVG path d) */
export function wirePath(a, b, via) {
  const segs = wireSegs(a, b, via);
  return `M${r(a.x)} ${r(a.y)}` + segs.map(([, c1, c2, q]) => `C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(q[0])} ${r(q[1])}`).join('');
}
/** 곡선 조각마다 한가운데 점 [[x,y],...] (꺾는 점 넣기 손잡이·이름표 자리) */
export function wireMids(a, b, via) {
  return wireSegs(a, b, via).map(([p, c1, c2, q]) => [r((p[0] + 3 * c1[0] + 3 * c2[0] + q[0]) / 8), r((p[1] + 3 * c1[1] + 3 * c2[1] + q[1]) / 8)]);
}
const r = (v) => Math.round(v * 10) / 10;
