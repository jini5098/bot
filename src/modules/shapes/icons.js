// 도형 카드의 작은 그림. 단색 조각(밝은 면, 보통 면, 어두운 면)을 겹쳐서 만든다.
function mix(hex, to, t) {
  const n = parseInt(hex.slice(1), 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return '#' + c.map((v) => Math.round(v + (to - v) * t).toString(16).padStart(2, '0')).join('');
}
const DRAW = {
  box: (m, l, d) => `<polygon points="24,7 41,15 24,23 7,15" fill="${l}"/><polygon points="7,15 24,23 24,42 7,34" fill="${m}"/><polygon points="41,15 24,23 24,42 41,34" fill="${d}"/>`,
  cylinder: (m, l, d) => `<ellipse cx="24" cy="36" rx="14" ry="5.5" fill="${m}"/><rect x="10" y="13" width="14" height="23" fill="${m}"/><rect x="24" y="13" width="14" height="23" fill="${d}"/><path d="M24 41.5 A14 5.5 0 0 0 38 36 L24 36 Z" fill="${d}"/><ellipse cx="24" cy="13" rx="14" ry="5.5" fill="${l}"/>`,
  sphere: (m, l, d) => `<circle cx="24" cy="24" r="17" fill="${m}"/><path d="M24 41 A17 17 0 0 0 41 24 A22 22 0 0 1 24 41 Z" fill="${d}"/><ellipse cx="17.5" cy="16.5" rx="5" ry="3.6" transform="rotate(-35 17.5 16.5)" fill="${l}"/>`,
  cone: (m, l, d) => `<ellipse cx="24" cy="37" rx="14" ry="5" fill="${m}"/><polygon points="24,5 10,37 24,37" fill="${m}"/><polygon points="24,5 38,37 24,37" fill="${d}"/><path d="M24 42 A14 5 0 0 0 38 37 L24 37 Z" fill="${d}"/><polygon points="24,5 14.5,31 18.5,31.5" fill="${l}"/>`,
  wedge: (m, l, d) => `<polygon points="18,10 42,32 30,40 6,18" fill="${l}"/><polygon points="6,18 30,40 6,40" fill="${m}"/><polygon points="30,40 42,32 42,33.5 30,41.5" fill="${d}"/>`,
  pyramid: (m, l, d) => `<polygon points="24,6 6,33 22,42" fill="${m}"/><polygon points="24,6 42,31 22,42" fill="${d}"/><polygon points="24,6 9.5,31.5 13,33.5" fill="${l}"/>`,
  torus: (m, l, d) => `<ellipse cx="24" cy="26" rx="19" ry="12" fill="${m}"/><path d="M5 26 A19 12 0 0 0 43 26 A19 9 0 0 1 5 26 Z" fill="${d}"/><ellipse cx="24" cy="23.5" rx="8.5" ry="4.2" fill="${d}"/><ellipse cx="24" cy="25" rx="7" ry="2.8" fill="#fffdf8"/><path d="M10 21 A16 9 0 0 1 24 16.5" fill="none" stroke="${l}" stroke-width="2.6" stroke-linecap="round"/>`,
  capsule: (m, l, d) => `<rect x="14" y="4" width="20" height="40" rx="10" fill="${m}"/><path d="M24 4 A10 10 0 0 1 34 14 V34 A10 10 0 0 1 24 44 Z" fill="${d}"/><rect x="17.5" y="11" width="3.4" height="17" rx="1.7" fill="${l}"/>`,
  tube: (m, l, d) => `<ellipse cx="24" cy="35" rx="14" ry="5.5" fill="${m}"/><rect x="10" y="14" width="14" height="21" fill="${m}"/><rect x="24" y="14" width="14" height="21" fill="${d}"/><path d="M24 40.5 A14 5.5 0 0 0 38 35 L24 35 Z" fill="${d}"/><ellipse cx="24" cy="14" rx="14" ry="5.5" fill="${l}"/><ellipse cx="24" cy="14" rx="8.5" ry="3.2" fill="${d}"/><path d="M15.8 14.8 A8.5 3.2 0 0 0 32.2 14.8 A8.5 2.2 0 0 0 15.8 14.8 Z" fill="#fffdf8" opacity=".55"/>`,
  hemisphere: (m, l, d) => `<ellipse cx="24" cy="32" rx="17" ry="5.5" fill="${m}"/><path d="M7 32 A17 17 0 0 1 41 32 Z" fill="${m}"/><path d="M24 15 A17 17 0 0 1 41 32 A17 5.5 0 0 1 24 37.5 Z" fill="${d}"/><ellipse cx="16.5" cy="22.5" rx="4.6" ry="3" transform="rotate(-38 16.5 22.5)" fill="${l}"/>`,
  wheel: (m, l, d) => `<ellipse cx="19" cy="24" rx="11" ry="18" fill="#4a4743"/><rect x="19" y="6" width="9" height="36" fill="#4a4743"/><ellipse cx="28" cy="24" rx="11" ry="18" fill="#6b6761"/><ellipse cx="28" cy="24" rx="6.8" ry="11.5" fill="${m}"/><path d="M28 12.5 A6.8 11.5 0 0 1 28 35.5 A4 11.5 0 0 0 28 12.5 Z" fill="${d}"/><ellipse cx="28" cy="24" rx="2" ry="3.2" fill="${l}"/>`,
};
/** 도형 그림(SVG 글자). color 는 가운데 색 */
export function icon(shape, color = '#6ea8dc') {
  const c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#6ea8dc';
  const fn = DRAW[shape]; if (!fn) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" aria-hidden="true">${fn(c, mix(c, 255, 0.42), mix(c, 0, 0.2))}</svg>`;
}
