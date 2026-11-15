// 부품의 3D 모양. 기본 도형을 조합한 단색 모델이다.
// 기준: 모델의 한가운데가 원점, 크기는 dimsOf(type) 상자 안, 감지 방향 +Z, 위 +Y.
import * as THREE from 'three';
import { CATALOG } from '../../core/catalog.js';
import { drawGlyph } from './font.js';

// 납작한 판 모양 센서는 감지 방향(+Z)으로 얇아야 로봇 바닥에 붙였을 때 땅을 뚫지 않는다.
const DIM_OVERRIDE = {};   // catalog size3d 와 같아져서 비움
/** 부품 3D 상자 크기 [x, y, z] cm */
export function dimsOf(type) { return DIM_OVERRIDE[type] || CATALOG[type]?.size3d || [1, 1, 1]; }
/** 표면에 눕혀서 붙이는 부품(위 +Y 가 표면 바깥). 나머지는 +Z(감지 방향)가 표면 바깥을 본다. */
const FLAT = new Set(['uno', 'l298n', 'battery', 'gyro', 'resistor', 'led', 'button', 'touch', 'buzzer']);
export function isFlat(type) { return FLAT.has(type); }

const C = { blue: '#3f6fb0', green: '#3d8a6a', red: '#c9523d', purple: '#7a62a8', dark: '#3a3936', black: '#2b2a28', silver: '#c9c7c0', white: '#f4f1ea', yellow: '#f2c94c', cream: '#e8d9b5', sky: '#5d9fe0', leaf: '#4f9d69', gold: '#c9a23a' };
const mat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 });
function add(g, geo, color, x, y, z) { const m = new THREE.Mesh(geo, typeof color === 'string' ? mat(color) : color); m.position.set(x || 0, y || 0, z || 0); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; }
const box = (g, w, h, d, color, x, y, z) => add(g, new THREE.BoxGeometry(w, h, d), color, x, y, z);
function cyl(g, r, len, color, axis, x, y, z, seg = 20) {
  const geo = new THREE.CylinderGeometry(r, r, len, seg);
  if (axis === 'z') geo.rotateX(Math.PI / 2); else if (axis === 'x') geo.rotateZ(Math.PI / 2);
  return add(g, geo, color, x, y, z);
}
const ball = (g, r, color, x, y, z) => add(g, new THREE.SphereGeometry(r, 16, 12), color, x, y, z);

// ---- 화면(LCD, OLED)용 그림판 ----
function screenTexture(w, h) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx: canvas.getContext('2d'), tex };
}
const LCD_DOT = 3;
/** LCD 16×2 글자를 그림판에 그린다(다른 조각도 써도 된다). */
export function drawLcd(ctx, lines, lit) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = lit ? '#bfdc58' : '#7d8a55'; ctx.fillRect(0, 0, w, h);
  const cellBg = lit ? '#b2d04b' : '#74814f'; const ink = lit ? '#27310f' : '#4d5932';
  const put = (x, y) => ctx.fillRect(x, y, LCD_DOT, LCD_DOT);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 16; c++) {
    const x0 = 6 + c * 6 * LCD_DOT, y0 = 6 + r * 9 * LCD_DOT;
    ctx.fillStyle = cellBg; ctx.fillRect(x0, y0, 5 * LCD_DOT, 8 * LCD_DOT);
    const ch = (lines?.[r] || '')[c]; if (!ch || ch === ' ') continue;
    ctx.fillStyle = ink; drawGlyph((px, py) => put(x0 + px * LCD_DOT, y0 + py * LCD_DOT), ch, 0, 0, 1);
  }
}

const BUILD = {
  uno(g) {
    box(g, 6.9, 0.2, 5.3, C.sky, 0, -0.65, 0);
    box(g, 1.2, 1.1, 1.6, C.silver, -1.9, 0, -1.85);        // USB
    box(g, 0.9, 1.0, 1.3, C.black, 1.9, -0.05, -2.0);       // 전원 잭
    box(g, 3.4, 0.35, 0.9, C.black, 0.6, -0.38, 1.0);       // 큰 칩
    box(g, 0.25, 0.8, 4.6, C.black, 3.2, -0.15, 0.2);       // 핀 꽂는 줄
    box(g, 0.25, 0.8, 3.6, C.black, -3.2, -0.15, 0.7);
    box(g, 0.5, 0.3, 0.5, C.silver, -2.6, -0.4, 2.1);       // 리셋 버튼
    cyl(g, 0.4, 0.9, C.silver, 'y', 0.3, -0.1, -1.7);
  },
  hcsr04(g) {
    box(g, 4.5, 2, 0.2, C.blue, 0, 0, -0.65);
    for (const x of [-1.3, 1.3]) { cyl(g, 0.8, 1.2, C.silver, 'z', x, 0, 0.05); cyl(g, 0.6, 0.1, C.dark, 'z', x, 0, 0.7); }
    box(g, 1.0, 0.35, 0.3, C.silver, 0, 0.7, -0.4);
    box(g, 1.1, 0.25, 0.5, C.black, 0, -0.85, -0.35);
  },
  ir(g) {
    box(g, 1.5, 0.2, 3.2, C.blue, 0, -0.4, 0);
    cyl(g, 0.25, 0.7, C.white, 'z', -0.4, -0.02, 1.25); ball(g, 0.25, C.white, -0.4, -0.02, 1.6);
    cyl(g, 0.25, 0.7, C.black, 'z', 0.4, -0.02, 1.25); ball(g, 0.25, C.black, 0.4, -0.02, 1.6);
    box(g, 0.6, 0.5, 0.6, C.sky, 0, -0.05, 0.1);
    box(g, 1.1, 0.4, 0.3, C.black, 0, -0.1, -1.4);
  },
  line(g) {
    box(g, 1.4, 3, 0.2, C.blue, 0, 0, -0.3);
    box(g, 0.7, 1.0, 0.5, C.black, 0, -0.8, 0.05);
    cyl(g, 0.16, 0.12, C.sky, 'z', 0, -1.05, 0.34); cyl(g, 0.16, 0.12, C.white, 'z', 0, -0.55, 0.34);
    box(g, 0.6, 0.6, 0.35, C.sky, 0, 0.4, -0.03);
    box(g, 1.1, 0.3, 0.4, C.black, 0, 1.3, 0);
  },
  ldr(g) {
    box(g, 1.4, 0.2, 3, C.blue, 0, -0.4, 0);
    cyl(g, 0.3, 0.2, C.cream, 'z', 0, 0, 1.4); box(g, 0.4, 0.06, 0.06, C.red, 0, 0.06, 1.5); box(g, 0.4, 0.06, 0.06, C.red, 0, -0.06, 1.5);
    box(g, 0.1, 0.1, 0.9, C.silver, -0.12, 0, 0.9); box(g, 0.1, 0.1, 0.9, C.silver, 0.12, 0, 0.9);
    box(g, 0.6, 0.5, 0.6, C.sky, 0, -0.05, -0.1);
    box(g, 1.1, 0.4, 0.3, C.black, 0, -0.1, -1.3);
  },
  color(g) {
    box(g, 2, 2, 0.2, C.purple, 0, 0, -0.3);
    box(g, 0.55, 0.55, 0.35, C.black, 0, 0, -0.02);
    for (const [x, y] of [[-0.6, 0.6], [0.6, 0.6], [-0.6, -0.6], [0.6, -0.6]]) box(g, 0.3, 0.3, 0.25, C.white, x, y, -0.08);
    box(g, 1.4, 0.25, 0.5, C.black, 0, -0.85, 0.05);
  },
  gyro(g) {
    box(g, 2, 0.15, 1.6, C.blue, 0, -0.225, 0);
    box(g, 0.55, 0.2, 0.55, C.black, 0.2, -0.05, 0);
    box(g, 0.25, 0.45, 1.4, C.black, -0.8, 0.07, 0);
    cyl(g, 0.12, 0.1, C.gold, 'y', 0.75, -0.1, 0.55);
  },
  touch(g) {
    box(g, 2.4, 0.2, 2.4, C.red, 0, -0.15, 0);
    const pad = cyl(g, 0.85, 0.12, C.silver, 'y', 0, 0.01, 0.15, 28); pad.name = 'pad';
    cyl(g, 0.55, 0.06, C.white, 'y', 0, 0.1, 0.15, 28);
    box(g, 1.2, 0.3, 0.3, C.black, 0, 0.1, -1.0);
  },
  button(g) {
    box(g, 1.2, 0.5, 1.2, C.dark, 0, -0.25, 0);
    for (const [x, z] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) cyl(g, 0.08, 0.06, C.silver, 'y', x, 0.02, z, 8);
    const cap = cyl(g, 0.38, 0.5, C.red, 'y', 0, 0.25, 0); cap.name = 'cap';
  },
  dcmotor(g) {
    cyl(g, 1.0, 2.6, C.silver, 'z', 0, 0, -1.95);
    box(g, 2.2, 2.2, 3.4, C.yellow, 0, 0, 1.05);
    cyl(g, 0.3, 0.5, C.white, 'z', 0, 0, 3.0, 12);
    box(g, 0.5, 0.3, 0.3, C.gold, 0, 0.75, -3.1);
    cyl(g, 0.18, 2.3, C.dark, 'x', 0, 0, 1.9, 10);
  },
  l298n(g) {
    box(g, 4.3, 0.2, 4.3, C.red, 0, -1.25, 0);
    box(g, 1.6, 2.3, 1.0, C.black, 0, 0, -1.4);
    for (let i = -2; i <= 2; i++) box(g, 0.12, 2.3, 0.5, C.dark, i * 0.35, 0.05, -2.0);
    box(g, 0.8, 0.9, 1.6, C.sky, -1.7, -0.7, 0.4); box(g, 0.8, 0.9, 1.6, C.sky, 1.7, -0.7, 0.4);
    box(g, 2.2, 0.9, 0.8, C.sky, -0.6, -0.7, 1.7);
    box(g, 0.9, 0.8, 0.5, C.black, 1.4, -0.75, 1.8);
    cyl(g, 0.35, 0.9, C.dark, 'y', 0, -0.7, 0.3);
  },
  servo(g) {
    box(g, 2.3, 2.2, 1.2, C.sky, 0, -0.35, 0);
    box(g, 2.3, 0.2, 1.2, C.blue, 0, 0.2, 0);
    cyl(g, 0.55, 0.3, C.sky, 'y', -0.5, 0.9, 0);
    cyl(g, 0.22, 0.25, C.white, 'y', -0.5, 1.15, 0, 12);
    const horn = new THREE.Group(); horn.name = 'horn'; horn.position.set(-0.5, 1.37, 0); g.add(horn);
    box(horn, 1.9, 0.14, 0.4, C.white, 0.55, 0, 0); cyl(horn, 0.3, 0.14, C.white, 'y', 0, 0, 0, 14);
  },
  led(g, comp) {
    const color = comp?.props?.color || CATALOG.led.props.color;
    const m = mat(color); m.name = 'bulb';
    cyl(g, 0.3, 0.1, m, 'y', 0, -0.3, 0, 18);
    cyl(g, 0.24, 0.5, m, 'y', 0, 0, 0, 18);
    ball(g, 0.24, m, 0, 0.25, 0);
    cyl(g, 0.04, 0.2, C.silver, 'y', -0.1, -0.4, 0, 6); cyl(g, 0.04, 0.2, C.silver, 'y', 0.1, -0.4, 0, 6);
    g.userData.bulb = m; g.userData.bulbColor = color;
  },
  resistor(g) {
    cyl(g, 0.03, 0.9, C.silver, 'x', 0, 0, 0, 6);
    cyl(g, 0.13, 0.55, C.cream, 'x', 0, 0, 0, 14);
    cyl(g, 0.14, 0.07, C.red, 'x', -0.17, 0, 0, 14); cyl(g, 0.14, 0.07, C.red, 'x', -0.04, 0, 0, 14); cyl(g, 0.14, 0.07, '#7a5230', 'x', 0.09, 0, 0, 14);
  },
  buzzer(g) {
    cyl(g, 0.6, 0.85, C.dark, 'y', 0, -0.075, 0, 24);
    cyl(g, 0.45, 0.06, C.black, 'y', 0, 0.37, 0, 24);
    cyl(g, 0.12, 0.08, C.white, 'y', 0, 0.42, 0, 12);
    box(g, 0.25, 0.04, 0.08, C.white, 0.35, 0.37, 0);
  },
  lcd(g) {
    box(g, 8, 3.6, 0.2, C.green, 0, 0, -0.5);
    box(g, 7.1, 2.5, 0.8, C.dark, 0, 0, 0);
    const s = screenTexture(6 * 16 * LCD_DOT + 12, 9 * 2 * LCD_DOT + 12); drawLcd(s.ctx, ['', ''], false);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.47), new THREE.MeshBasicMaterial({ map: s.tex, toneMapped: false })); m.position.set(0, 0, 0.41); g.add(m);
    for (const [x, y] of [[-3.7, 1.5], [3.7, 1.5], [-3.7, -1.5], [3.7, -1.5]]) cyl(g, 0.15, 0.22, C.silver, 'z', x, y, -0.5, 10);
    let last = '';
    g.userData.applyView = (v) => {
      const key = v ? `${v.text?.[0] || ''}\n${v.text?.[1] || ''}\n${v.lit ? 1 : 0}` : '';
      if (key === last) return; last = key;
      drawLcd(s.ctx, v?.text || ['', ''], !!v?.lit); s.tex.needsUpdate = true;
    };
  },
  oled(g) {
    box(g, 2.7, 2.7, 0.15, C.blue, 0, 0, -0.125);
    box(g, 2.6, 1.5, 0.2, C.black, 0, 0.25, 0.05);
    box(g, 1.2, 0.3, 0.25, C.dark, 0, -1.1, 0.05);
    const s = screenTexture(128, 64); s.ctx.fillStyle = '#111'; s.ctx.fillRect(0, 0, 128, 64);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicMaterial({ map: s.tex, toneMapped: false })); m.position.set(0, 0.25, 0.16); g.add(m);
    g.userData.applyView = (v) => {
      s.ctx.fillStyle = '#111'; s.ctx.fillRect(0, 0, 128, 64);
      if (v?.canvas) s.ctx.drawImage(v.canvas, 0, 0);
      s.tex.needsUpdate = true;
    };
  },
  battery(g) {
    box(g, 6, 0.3, 3.2, C.black, 0, -0.65, 0);
    box(g, 0.3, 1.3, 3.2, C.black, -2.85, -0.05, 0); box(g, 0.3, 1.3, 3.2, C.black, 2.85, -0.05, 0);
    for (const z of [-0.8, 0.8]) { cyl(g, 0.65, 4.8, C.leaf, 'x', 0, 0.15, z, 18); cyl(g, 0.25, 0.3, C.silver, 'x', (z < 0 ? 1 : -1) * 2.55, 0.15, z, 10); cyl(g, 0.66, 0.6, C.yellow, 'x', (z < 0 ? 1 : -1) * 1.6, 0.15, z, 18); }
  },
};

// 불빛·각도 등 실행 중 상태를 3D 모델에 보여 준다(v 가 null 이면 처음 모습으로).
const APPLY = {
  led(g) {
    const m = g.userData.bulb; const base = new THREE.Color(g.userData.bulbColor); const off = base.clone().multiplyScalar(0.55);
    m.color.copy(off);   // 꺼진 LED 는 조금 어둡게
    return (v) => { const lit = Math.max(0, Math.min(1, v?.lit || 0)); m.color.copy(off).lerp(base, lit); m.emissive.copy(base).multiplyScalar(lit * 0.9); };
  },
  servo(g) { const horn = g.getObjectByName('horn'); return (v) => { horn.rotation.y = v && v.angle != null ? THREE.MathUtils.degToRad(v.angle - 90) : 0; }; },
  buzzer(g) { return (v) => { const s = v?.sound ? 1.08 : 1; g.children[1].scale.set(s, 1, s); }; },
};

/** 부품 3D 모양을 만든다. comp 는 없어도 된다(미리보기). */
export function model(type, comp) {
  const g = new THREE.Group(); g.name = `comp:${type}`;
  const build = BUILD[type];
  if (build) build(g, comp); else { const d = dimsOf(type); box(g, d[0], d[1], d[2], C.dark, 0, 0, 0); }
  if (APPLY[type]) g.userData.applyView = APPLY[type](g);
  const cap = g.getObjectByName('cap') || g.getObjectByName('pad');
  if (cap) { const y0 = cap.position.y; g.userData.setPressed = (on) => { cap.position.y = y0 - (on ? (type === 'button' ? 0.18 : 0.04) : 0); }; }
  g.userData.type = type;
  return g;
}
/** 모델이 쓰던 것을 버린다. */
export function disposeModel(g) {
  g.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { m.map?.dispose(); m.dispose(); } } });
}
/** 미리보기용: 모델을 반투명하게 만든다. */
export function ghostify(g, ok = true) {
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.material.transparent = true; o.material.opacity = 0.6; o.material.depthWrite = false; } });
  return g;
}
/** 모델 모양에 영향을 주는 설정이 바뀌었는지 비교할 열쇠 */
export function modelKey(comp) { return comp.type === 'led' ? `led:${comp.props?.color}` : comp.type; }
