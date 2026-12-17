// 키보드. 글자를 입력하는 칸에 커서가 있으면 단축키와 카메라/로봇 키가 모두 꺼진다.
import { bus } from './bus.js';

const down = new Set();
const vdown = new Set();
const binds = [];
export function isTyping() {
  const el = document.activeElement; if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
  return !!el.closest?.('.blocklyWidgetDiv, .blocklyHtmlInput, [data-typing]');
}
function comboOf(e) { const p = []; if (e.ctrlKey || e.metaKey) p.push('Ctrl'); if (e.shiftKey) p.push('Shift'); if (e.altKey) p.push('Alt'); p.push(e.code); return p.join('+'); }

export const keys = {
  /** 지금 눌려 있는가. code 는 KeyboardEvent.code ('KeyW','ArrowUp','Space'...). 입력 중이면 항상 false */
  isDown(code) { return !isTyping() && (down.has(code) || vdown.has(code)); },
  /** 화면 터치 조종 패드 등 가상 키 상태를 바꾼다 */
  setVirtual(code, pressed) {
    if (pressed) {
      if (vdown.has(code)) return;
      vdown.add(code);
      bus.emit('key:down', { code, combo: code, virtual: true });
    } else if (vdown.delete(code)) {
      bus.emit('key:up', { code, virtual: true });
    }
  },
  clearVirtual() {
    for (const code of [...vdown]) {
      vdown.delete(code);
      bus.emit('key:up', { code, virtual: true });
    }
  },
  /** 단축키 등록. combo 예: 'Delete', 'Ctrl+KeyZ', 'Ctrl+Shift+KeyZ', 'KeyG'. 입력 중에는 불리지 않는다. fn 이 false 를 돌려주 않으면 기본 동작을 막는다. */
  on(combo, fn, opts = {}) { const b = { combo, fn, when: opts.when || null }; binds.push(b); return () => { const i = binds.indexOf(b); if (i >= 0) binds.splice(i, 1); }; },
  isTyping,
};
window.addEventListener('keydown', (e) => {
  if (isTyping()) return;
  down.add(e.code);
  const combo = comboOf(e);
  for (const b of [...binds]) {
    if (b.combo !== combo) continue; if (b.when && !b.when()) continue;
    if (b.fn(e) !== false) { e.preventDefault(); }
  }
  bus.emit('key:down', { code: e.code, combo, event: e });
});
window.addEventListener('keyup', (e) => { down.delete(e.code); bus.emit('key:up', { code: e.code }); });
window.addEventListener('blur', () => { down.clear(); keys.clearVirtual(); });
document.addEventListener('focusin', () => { if (isTyping()) down.clear(); });
