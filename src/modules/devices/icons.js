// 부품마다 24×24 단색 작은 그림(SVG 문자열). 색은 글자색(currentColor)을 따른다.
const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const F = 'fill="currentColor" stroke="none"';
const ICONS = {
  uno: `<rect x="3" y="6" width="18" height="13" rx="2"/><rect x="5" y="4" width="4" height="4" ${F}/><path d="M12 9.5h7M12 16h7"/><rect x="8" y="11.5" width="7" height="2.4" rx=".6" ${F}/>`,
  hcsr04: `<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="8" cy="12" r="3.2"/><circle cx="16" cy="12" r="3.2"/><circle cx="8" cy="12" r="1" ${F}/><circle cx="16" cy="12" r="1" ${F}/>`,
  ir: `<rect x="3" y="9" width="9" height="6" rx="1.5"/><path d="M12 12h2.5"/><path d="M16.5 8.5c1.6 2 1.6 5 0 7M19.5 6.5c2.6 3.3 2.6 7.700 0 11"/>`,
  line: `<rect x="8" y="3" width="8" height="10" rx="1.5"/><path d="M10.500 13v3M13.500 13v3"/><path d="M3 20h18" stroke-width="3"/>`,
  ldr: `<circle cx="12" cy="12" r="4"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>`,
  color: `<circle cx="9" cy="9.500" r="4.500"/><circle cx="15" cy="9.500" r="4.500"/><circle cx="12" cy="14.500" r="4.500"/>`,
  gyro: `<rect x="7" y="7" width="10" height="10" rx="2" transform="rotate(-15 12 12)"/><path d="M3 20h18"/><path d="M4.500 8.500a8.500 8.500 0 0 1 4-4.200M19.500 15.500a8.500 8.500 0 0 1-4 4.200"/>`,
  touch: `<path d="M9.500 12V5.800a1.600 1.600 0 0 1 3.200 0V11l4 .9c1 .2 1.700 1.100 1.600 2.100l-.5 4.200A2 2 0 0 1 15.800 20h-3.600a2 2 0 0 1-1.600-.8L7 14.500c-.6-.8.4-1.900 1.300-1.300z"/><path d="M6.500 6.500a5 5 0 0 1 2-3.300M15.700 6.500a5 5 0 0 0-2-3.300" stroke-width="1.300"/>`,
  button: `<rect x="4" y="12" width="16" height="7" rx="1.800"/><rect x="8.500" y="6.500" width="7" height="5.500" rx="1.500" ${F}/><path d="M12 2v2"/>`,
  dcmotor: `<rect x="3" y="7" width="12" height="10" rx="2.500"/><path d="M15 12h6"/><path d="M7 7v10M11 7v10" stroke-width="1.200"/>`,
  l298n: `<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="8" y="6.500" width="8" height="5" ${F}/><path d="M6 16.500h3M10.500 16.500h3M15 16.500h3"/>`,
  servo: `<rect x="4" y="9" width="13" height="10" rx="1.800"/><circle cx="9" cy="9" r="2.200" ${F}/><path d="M9 9l9.500-5" stroke-width="2.600"/>`,
  led: `<path d="M8 13V9a4 4 0 0 1 8 0v4z" ${F}/><path d="M6.500 13h11M10 13v8M14 13v6"/>`,
  resistor: `<path d="M2 12h3l1.500-4 3 8 3-8 3 8 1.500-4h5"/>`,
  buzzer: `<circle cx="9.500" cy="12" r="5.500"/><circle cx="9.500" cy="12" r="1.300" ${F}/><path d="M17.500 8.500c1.400 2.100 1.400 4.900 0 7M20.300 6.300c2.300 3.400 2.300 8 0 11.400"/>`,
  lcd: `<rect x="2" y="5.500" width="20" height="13" rx="2"/><rect x="4.500" y="8.500" width="15" height="7" rx=".8"/><path d="M6.500 11h6M6.500 13.500h9" stroke-width="1.300"/>`,
  oled: `<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="6.500" y="6.500" width="11" height="8" rx=".8"/><circle cx="10" cy="10.500" r="1.500" ${F}/><path d="M9 17.500h6"/>`,
  battery: `<rect x="2.500" y="7.500" width="17" height="9" rx="2"/><path d="M21.500 10.500v3" stroke-width="2.400"/><path d="M6 12h3M7.500 10.500v3M13.500 12h3"/>`,
};
/** 부품 종류의 작은 그림. 모르는 종류는 빈 문자열. */
export function icon(type) { return ICONS[type] ? wrap(ICONS[type]) : ''; }
