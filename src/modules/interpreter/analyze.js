// 뜻 분석: 이름 찾기, 자료형 계산, 흔한 실수 안내. AST 에 실행에 쓸 정보(t, slot, susp…)를 적어 넣는다.
import { UNSUPPORTED } from './lexer.js';
import { suggest, TYPE_ALIAS, CLASSES } from './parser.js';
import { BUILTINS, METHODS, CONSTS, FCONSTS, UNSUPPORTED_FUNCS, CLASS_LABEL } from './builtins.js';

const NUM = new Set(['int', 'uint', 'byte', 'char', 'float', 'bool']);
const OBJ = new Set(['Serial', 'Wire', 'Servo', 'LiquidCrystal_I2C', 'Adafruit_SSD1306']);
const isArr = (t) => t.endsWith('[]');
const printable = (t) => NUM.has(t) || t === 'String' || t === 'char[]';
const arithT = (a, b) => (a === 'float' || b === 'float' ? 'float' : a === 'uint' || b === 'uint' ? 'uint' : 'int');
const TNAME = { int: '정수(int)', uint: '정수(unsigned)', byte: 'byte', char: '글자 하나(char)', float: '실수(float)', bool: 'bool', String: '글자(String)', void: 'void' };
const tn = (t) => (isArr(t) ? `${t.slice(0, -2)} 배열` : TNAME[t] || t);

class Scope {
  constructor(parent) { this.parent = parent; this.map = new Map(); }
  lookup(name) { for (let s = this; s; s = s.parent) { const v = s.map.get(name); if (v) return v; } return null; }
  names() { const out = []; for (let s = this; s; s = s.parent) out.push(...s.map.keys()); return out; }
}

/** → { errors:[{line,message}], prog } */
export function analyze(ast) {
  const errors = []; const seen = new Set(); const unknown = new Set();
  const err = (line, message) => { const k = `${line}|${message}`; if (errors.length >= 20 || seen.has(k)) return; seen.add(k); errors.push({ line, message }); };
  const funcs = new Map(); const G = new Scope(null); let nG = 0; const objCount = {}; const watch = [];
  const laterGlobals = new Map(); const localNames = new Set();
  let ctx = null;   // {fn, n(슬롯 수), loop, sw}

  // 0) 미리 훑기: 함수 목록, 이름들
  for (const it of ast.items) {
    if (it.k === 'func') {
      if (funcs.has(it.name)) err(it.line, `'${it.name}' 함수를 두 번 만들었어요. 하나는 지우거나 이름을 바꿔 주세요.`);
      else funcs.set(it.name, it);
    } else if (it.k === 'decl') for (const v of it.vars) if (!laterGlobals.has(v.name)) laterGlobals.set(v.name, v.line);
  }
  (function walk(n) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(walk); return; } if (n.k === 'decl' && n !== undefined) for (const v of n.vars) localNames.add(v.name); if (n.params) for (const p of n.params) localNames.add(p.name); for (const key of ['body', 'a', 'b', 'init']) walk(n[key]); })(ast.items.filter((x) => x.k === 'func'));
  for (const want of ['setup', 'loop']) {
    if (funcs.has(want)) { if (funcs.get(want).params.length) err(funcs.get(want).line, `${want}() 의 괄호 안에는 아무것도 넣지 않아요.`); continue; }
    for (const [name, f] of funcs) if (name.toLowerCase() === want) err(f.line, `'${name}' 이 아니라 '${want}' 으로 써야 해요(모두 소문자).`);
  }
  if (ast.items.length && !funcs.has('setup') && !funcs.has('loop') && !errors.length) err(1, 'setup() 과 loop() 함수가 없어요. void setup() { } 과 void loop() { } 를 만들어 주세요.');

  function unknownName(name, line, isFunc, sc) {
    if (unknown.has(name)) return; unknown.add(name);
    const cands = [...sc.names(), ...funcs.keys(), ...Object.keys(BUILTINS), ...Object.keys(CONSTS), ...Object.keys(FCONSTS), 'Serial', 'true', 'false', ...Object.keys(TYPE_ALIAS), ...Object.keys(CLASSES)];
    const s = suggest(name, cands); const what = isFunc ? '함수' : '이름'; const eul = isFunc ? '를' : '을', eun = isFunc ? '는' : '은';
    if (s && s.caseOnly) return err(line, `'${name}' 라는 ${what}${eun} 없어요. 대소문자를 확인해요: '${s.name}' 로 써야 해요.`);
    if (s) return err(line, `'${name}' 라는 ${what}${eul} 찾을 수 없어요. 혹시 '${s.name}' 인가요?`);
    if (!isFunc && laterGlobals.has(name) && laterGlobals.get(name) > line) return err(line, `'${name}' 는 더 아래(${laterGlobals.get(name)}번째 줄)에서 만들었어요. 쓰는 곳보다 위에서 먼저 만들어 주세요.`);
    if (!isFunc && localNames.has(name)) return err(line, `'${name}' 는 다른 중괄호 { } 안에서 만든 변수라서 여기서는 쓸 수 없어요. 코드 맨 위(함수 밖)에서 만들면 어디서나 쓸 수 있어요.`);
    err(line, isFunc ? `'${name}' 라는 함수를 찾을 수 없어요. 이름이 맞는지, 함수를 만들었는지 확인해 주세요.` : `'${name}' 라는 이름을 찾을 수 없어요. 변수라면 먼저 만들어 주세요. 예: int ${name} = 0;`);
  }
  const condOk = (n, t, word) => { if (t === 'err' || NUM.has(t) || OBJ.has(t)) return; err(n.line, `${word}에는 참/거짓이나 숫자가 와야 하는데 ${tn(t)} 가 왔어요.${t === 'String' ? ' 글자는 == 로 비교해요. 예: s == "abc"' : ''}`); };
  const assignable = (target, src) => target === 'err' || src === 'err' || (NUM.has(target) ? NUM.has(src) : target === 'String' ? printable(src) : target === src);
  function checkArgs(n, name, sig, min, max, hint) {
    const c = n.args.length;
    if (c < min || c > max) { const need = min === max ? `${min}개` : `${min}~${max}개`; err(n.line, min === 0 && max === 0 ? `${name}() 의 괄호 안에는 아무것도 넣지 않아요.` : `${name} 에는 값이 ${need} 필요한데 ${c}개를 넣었어요.${hint ? ` 이렇게 써요: ${hint}` : ''}`); return; }
    n.args.forEach((a, i) => {
      const k = sig ? sig[Math.min(i, sig.length - 1)] : 'n'; const t = a.t; if (t === 'err') return;
      if (t === 'void') return err(a.line, `${name} 의 ${i + 1}번째 값이 비어 있어요(값을 돌려주지 않는 함수예요).`);
      if (k === 'n' && !NUM.has(t)) err(a.line, `${name} 의 ${i + 1}번째 값은 숫자여야 하는데 ${tn(t)} 가 왔어요.${t === 'String' ? ' 따옴표를 빼거나 .toInt() 를 써 보세요.' : ''}`);
      else if (k === 'p' && !printable(t)) err(a.line, isArr(t) ? '배열은 한꺼번에 쓸 수 없어요. 칸 하나씩 꺼내서 써요. 예: a[0]' : `${name} 에는 숫자나 글자를 넣어요.`);
      else if (k === 's' && !(t === 'String' || t === 'char' || t === 'char[]')) err(a.line, `${name} 의 ${i + 1}번째 값은 따옴표로 감싼 글자여야 해요. 예: "UP"`);
    });
  }
  function lvalue(l, what) {
    if (l.t === 'err') return false;
    if (l.k === 'var') {
      if (l.sym.isConst) { err(l.line, `'${l.name}' 는 const(바뀌지 않는 값)로 만들어서 값을 바꿀 수 없어요. const 를 지우면 바꿀 수 있어요.`); return false; }
      if (isArr(l.t)) { err(l.line, `배열 '${l.name}' 는 통째로 바꿀 수 없어요. 칸 하나씩 바꿔요. 예: ${l.name}[0] = 1;`); return false; }
      if (OBJ.has(l.t)) { err(l.line, `'${l.name}' 는 ${CLASS_LABEL[l.t]} 라서 = 로 값을 넣을 수 없어요.`); return false; }
      return true;
    }
    if (l.k === 'index') { if (l.a.t === 'String') { err(l.line, 'String 안의 글자 하나는 [ ] 로 바꿀 수 없어요.'); return false; } return true; }
    if (l.k === 'num' && l.cname) { err(l.line, `'${l.cname}' 는 정해진 값이라 바꿀 수 없어요.`); return false; }
    err(l.line, `${what} 왼쪽에는 변수 이름이 와야 해요.`); return false;
  }

  function ex(n, sc) {
    n.susp = false;
    switch (n.k) {
      case 'num': case 'str': case 'chr': return n.t;
      case 'id': {
        const s = sc.lookup(n.name);
        if (s) { n.k = 'var'; n.g = s.g; n.slot = s.slot; n.sym = s; return (n.t = s.t); }
        if (Object.hasOwn(CONSTS, n.name)) { n.k = 'num'; n.v = CONSTS[n.name]; n.cname = n.name; return (n.t = 'int'); }
        if (Object.hasOwn(FCONSTS, n.name)) { n.k = 'num'; n.v = FCONSTS[n.name]; n.cname = n.name; return (n.t = 'float'); }
        if (n.name === 'Serial' || n.name === 'Wire') { n.k = 'obj'; return (n.t = n.name); }
        if (funcs.has(n.name) || Object.hasOwn(BUILTINS, n.name)) err(n.line, `'${n.name}' 는 함수예요. 쓰려면 뒤에 괄호를 붙여요: ${n.name}()`);
        else unknownName(n.name, n.line, false, sc);
        return (n.t = 'err');
      }
      case 'seq': { let t = 'void'; for (const e of n.list) { t = ex(e, sc); n.susp ||= e.susp; } return (n.t = t); }
      case 'bin': {
        const lt = ex(n.l, sc), rt = ex(n.r, sc); n.susp = n.l.susp || n.r.susp; const op = n.op;
        if (lt === 'err' || rt === 'err') return (n.t = 'err');
        if (lt === 'void' || rt === 'void') { err(n.line, `'${op}' 옆에 값이 없어요. 값을 돌려주지 않는(void) 함수는 계산에 쓸 수 없어요.`); return (n.t = 'err'); }
        const strish = (t) => t === 'String' || t === 'char[]';
        if (op === '+' && (strish(lt) || strish(rt))) { if (!printable(lt) || !printable(rt)) { err(n.line, '글자에는 숫자나 글자만 이어 붙일 수 있어요.'); return (n.t = 'err'); } return (n.t = 'String'); }
        if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
          if (NUM.has(lt) && NUM.has(rt)) n.ct = 'num';
          else if ((strish(lt) || lt === 'char') && (strish(rt) || rt === 'char')) n.ct = 'String';
          else { err(n.line, `${tn(lt)} 와 ${tn(rt)} 는 서로 비교할 수 없어요.${strish(lt) !== strish(rt) ? ' 글자를 숫자로 바꾸려면 .toInt() 를 써요.' : ''}`); return (n.t = 'err'); }
          return (n.t = 'bool');
        }
        if (op === '&&' || op === '||') { condOk(n.l, lt, `'${op}' 왼쪽`); condOk(n.r, rt, `'${op}' 오른쪽`); return (n.t = 'bool'); }
        if (!NUM.has(lt) || !NUM.has(rt)) { err(n.line, `'${op}' 계산은 숫자끼리만 할 수 있어요. (${tn(lt)} ${op} ${tn(rt)})`); return (n.t = 'err'); }
        if (['&', '|', '^', '<<', '>>'].includes(op)) { if (lt === 'float' || rt === 'float') { err(n.line, `'${op}' 는 정수끼리만 쓸 수 있어요. 혹시 '${op === '&' ? '&&' : op === '|' ? '||' : op}' 를 쓰려던 건가요?`); return (n.t = 'err'); } return (n.t = op === '<<' || op === '>>' ? (lt === 'uint' ? 'uint' : 'int') : arithT(lt, rt)); }
        return (n.t = arithT(lt, rt));
      }
      case 'un': {
        const t = ex(n.e, sc); n.susp = n.e.susp; if (t === 'err') return (n.t = 'err');
        if (n.op === '!') { condOk(n.e, t, "'!' 뒤"); return (n.t = 'bool'); }
        if (!NUM.has(t)) { err(n.line, `'${n.op}' 는 숫자 앞에만 붙일 수 있어요.`); return (n.t = 'err'); }
        if (n.op === '~' && t === 'float') { err(n.line, "'~' 는 정수에만 쓸 수 있어요."); return (n.t = 'err'); }
        return (n.t = t === 'float' ? 'float' : t === 'uint' ? 'uint' : 'int');
      }
      case 'pre': case 'post': {
        const t = ex(n.e, sc); n.susp = n.e.susp; if (!lvalue(n.e, `'${n.op}'`)) return (n.t = 'err');
        if (!NUM.has(t)) { err(n.line, `'${n.op}' 는 숫자 변수에만 쓸 수 있어요.`); return (n.t = 'err'); }
        return (n.t = t);
      }
      case 'assign': {
        const lt = ex(n.l, sc), rt = ex(n.r, sc); n.susp = n.l.susp || n.r.susp;
        if (!lvalue(n.l, `'${n.op}'`) || rt === 'err') return (n.t = 'err');
        if (rt === 'void') { err(n.line, '오른쪽 함수는 값을 돌려주지 않아서(void) 변수에 넣을 수 없어요.'); return (n.t = 'err'); }
        if (n.op === '=') {
          if (!assignable(lt, rt)) { err(n.line, `${tn(lt)} 변수에 ${tn(rt)} 값을 넣을 수 없어요.${rt === 'String' ? ' 글자를 숫자로 바꾸려면 .toInt() 를 써요.' : ''}`); return (n.t = 'err'); }
        } else {
          n.bop = n.op.slice(0, -1);
          if (lt === 'String') { if (n.bop !== '+' || !printable(rt)) { err(n.line, `글자(String)에는 += 로 이어 붙이기만 할 수 있어요.`); return (n.t = 'err'); } n.bt = 'String'; }
          else if (!NUM.has(lt) || !NUM.has(rt)) { err(n.line, `'${n.op}' 는 숫자끼리만 쓸 수 있어요.`); return (n.t = 'err'); }
          else n.bt = ['&', '|', '^', '<<', '>>'].includes(n.bop) ? (lt === 'uint' ? 'uint' : 'int') : arithT(lt, rt);
        }
        return (n.t = lt);
      }
      case 'cond': {
        const ct = ex(n.c, sc), a = ex(n.a, sc), b = ex(n.b, sc); n.susp = n.c.susp || n.a.susp || n.b.susp; condOk(n.c, ct, "'?' 앞");
        if (a === 'err' || b === 'err') return (n.t = 'err');
        if (NUM.has(a) && NUM.has(b)) return (n.t = a === b ? a : arithT(a, b));
        if (printable(a) && printable(b)) return (n.t = 'String');
        err(n.line, "'? :' 의 두 값은 같은 종류여야 해요."); return (n.t = 'err');
      }
      case 'call': {
        if (!funcs.has(n.name) && Object.hasOwn(UNSUPPORTED_FUNCS, n.name)) { err(n.line, UNSUPPORTED + `${UNSUPPORTED_FUNCS[n.name]} (${n.name})`); return (n.t = 'err'); }
        for (const a of n.args) { ex(a, sc); n.susp ||= a.susp; }
        const v = sc.lookup(n.name);
        if (v) { err(n.line, `'${n.name}' 는 변수라서 ( ) 를 붙여 부를 수 없어요.`); return (n.t = 'err'); }
        const f = funcs.get(n.name);
        if (f) {
          n.k = 'ucall'; n.fn = f; n.susp = true;
          if (n.args.length !== f.params.length) err(n.line, `'${n.name}' 함수에는 값이 ${f.params.length}개 필요한데 ${n.args.length}개를 넣었어요.`);
          else n.args.forEach((a, i) => { if (a.t === 'void' || !assignable(f.params[i].t, a.t)) err(a.line, `'${n.name}' 함수의 ${i + 1}번째 값은 ${tn(f.params[i].t)} 여야 하는데 ${tn(a.t)} 가 왔어요.`); });
          return (n.t = f.rt);
        }
        const b = Object.hasOwn(BUILTINS, n.name) ? BUILTINS[n.name] : null;
        if (b) {
          n.k = 'bcall'; n.b = b; checkArgs(n, n.name, b.sig, b.a[0], b.a[1], b.hint); b.lint?.(n, err);
          return (n.t = typeof b.t === 'function' ? b.t(n.args.map((a) => a.t)) : b.t);
        }
        if (Object.hasOwn(UNSUPPORTED_FUNCS, n.name)) err(n.line, UNSUPPORTED + `${UNSUPPORTED_FUNCS[n.name]} (${n.name})`);
        else unknownName(n.name, n.line, true, sc);
        return (n.t = 'err');
      }
      case 'mcall': {
        const ot = ex(n.obj, sc); n.susp = n.obj.susp;
        for (const a of n.args) { ex(a, sc); n.susp ||= a.susp; }
        if (ot === 'err') return (n.t = 'err');
        const tbl = Object.hasOwn(METHODS, ot) ? METHODS[ot] : null;
        if (!tbl) { err(n.line, `'.${n.name}' 은 쓸 수 없어요. 점(.)은 Serial, 서보, 화면, String 변수 뒤에만 붙여요.`); return (n.t = 'err'); }
        const m = Object.hasOwn(tbl, n.name) ? tbl[n.name] : null;
        if (!m) { const s = suggest(n.name, Object.keys(tbl)); err(n.line, `${CLASS_LABEL[ot]} 에는 '${n.name}' 이라는 명령이 없어요.${s ? ` 혹시 '${s.name}' 인가요?${s.caseOnly ? ' (대소문자를 확인해요)' : ''}` : ''}`); return (n.t = 'err'); }
        n.m = m; const label = `${n.obj.k === 'var' || n.obj.k === 'obj' ? n.obj.name : 'String'}.${n.name}`;
        checkArgs(n, label, m.sig, m.a[0], m.a[1], null);
        if (m.mut && !(n.obj.k === 'var' && !n.obj.sym.isConst)) err(n.line, `${label}() 는 바꿀 수 있는 String 변수에만 쓸 수 있어요.`);
        return (n.t = m.t);
      }
      case 'index': {
        const at = ex(n.a, sc), it = ex(n.i, sc); n.susp = n.a.susp || n.i.susp;
        if (at === 'err' || it === 'err') return (n.t = 'err');
        if (!NUM.has(it)) { err(n.line, '[ ] 안에는 몇 번째 칸인지 숫자를 넣어요.'); return (n.t = 'err'); }
        if (at === 'String') return (n.t = 'char');
        if (!isArr(at)) { err(n.line, `${n.a.k === 'var' ? `'${n.a.name}' 는` : '이 값은'} 배열이 아니라서 [ ] 를 쓸 수 없어요.`); return (n.t = 'err'); }
        return (n.t = at.slice(0, -2));
      }
      case 'cast': {
        const t = ex(n.e, sc); n.susp = n.e.susp; if (n.extra) { ex(n.extra, sc); n.susp ||= n.extra.susp; }
        if (t === 'err') return (n.t = 'err');
        if (n.ct === 'String' ? !printable(t) : !NUM.has(t)) { err(n.line, t === 'String' || t === 'char[]' ? '글자를 숫자로 바꾸려면 .toInt() 나 .toFloat() 를 써요. 예: s.toInt()' : `${tn(t)} 는 ${tn(n.ct)} 로 바꿀 수 없어요.`); return (n.t = 'err'); }
        return (n.t = n.ct);
      }
      case 'sizeof': {
        const SZ = { int: 2, uint: 2, byte: 1, char: 1, bool: 1, float: 4, String: 6 };
        if (n.ty) { n.k = 'num'; n.v = SZ[n.ty] || 2; return (n.t = 'int'); }
        const t = ex(n.e, sc); if (t === 'err') return (n.t = 'err');
        if (isArr(t)) { n.es = SZ[t.slice(0, -2)] || 2; return (n.t = 'int'); }
        n.k = 'num'; n.v = SZ[t] || 2; return (n.t = 'int');
      }
      case 'list': err(n.line, '중괄호 { } 로 값을 묶는 것은 배열을 만들 때만 쓸 수 있어요.'); return (n.t = 'err');
      default: err(n.line, '이해하지 못한 식이에요.'); return (n.t = 'err');
    }
  }

  function declare(d, sc) {
    d.susp = false;
    for (const v of d.vars) {
      const isObj = Object.hasOwn(METHODS, d.t) && d.t !== 'String';
      let t = d.t;
      if (t === 'void') { err(v.line, 'void 는 변수의 자료형으로 쓸 수 없어요. int 나 float 같은 것을 써요.'); t = 'err'; }
      if (isObj) {
        if (v.arr) err(v.line, UNSUPPORTED + `${d.t} 배열. 하나씩 따로 만들어 주세요.`);
        if (v.init) err(v.line, `${d.t} 는 = 로 값을 넣지 않아요. 예: ${d.t} ${v.name};`);
        v.objIndex = objCount[d.t] = (objCount[d.t] ?? -1) + 1;
        if (v.ctor) for (const a of v.ctor) if (a) { const before = errors.length; const u = new Set(unknown); ex(a, sc); if (errors.length > before || a.susp) { errors.length = before; unknown.clear(); u.forEach((x) => unknown.add(x)); v.ctor[v.ctor.indexOf(a)] = null; } }
      } else if (v.arr) {
        const et = t; t = et + '[]';
        if (v.size) { const st = ex(v.size, sc); d.susp ||= v.size.susp; if (st !== 'err' && !NUM.has(st)) err(v.line, '배열의 칸 수는 숫자여야 해요. 예: int a[5];'); }
        if (v.init && v.init.k === 'list') {
          for (const e of v.init.items) { const it = ex(e, sc); d.susp ||= e.susp; if (!assignable(et, it) || it === 'void') err(e.line, `${tn(et)} 배열에 ${tn(it)} 값을 넣을 수 없어요.`); }
          if (v.size && v.size.k === 'num' && v.init.items.length > v.size.v) err(v.line, `배열 '${v.name}' 의 칸은 ${v.size.v}개인데 값을 ${v.init.items.length}개 넣었어요.`);
        } else if (v.init && v.init.k === 'str' && et === 'char') { /* char s[] = "글자" */ }
        else if (v.init) err(v.line, `배열에 값을 넣을 때는 중괄호를 써요. 예: int ${v.name}[] = {1, 2, 3};`);
        else if (!v.size) err(v.line, `배열 '${v.name}' 의 칸 수를 적어 주세요. 예: int ${v.name}[5];`);
      } else if (v.init) {
        if (v.init.k === 'list') err(v.line, `중괄호 { } 로 값을 여러 개 넣으려면 배열로 만들어요. 예: int ${v.name}[] = {1, 2, 3};`);
        else { const it = ex(v.init, sc); d.susp ||= v.init.susp; if (it === 'void') err(v.line, '오른쪽 함수는 값을 돌려주지 않아서(void) 변수에 넣을 수 없어요.'); else if (!assignable(t, it)) err(v.line, `${tn(t)} 변수에 ${tn(it)} 값을 넣을 수 없어요.${it === 'String' ? ' 글자를 숫자로 바꾸려면 .toInt() 를 써요.' : ''}`); }
      } else if (d.isConst && !isObj) err(v.line, `const 변수 '${v.name}' 는 만들 때 값을 넣어야 해요. 예: const int ${v.name} = 13;`);
      const old = sc.map.get(v.name);
      if (old) { err(v.line, `'${v.name}' 라는 이름을 이미 ${old.line}번째 줄에서 만들었어요. 다른 이름을 쓰거나, 값만 바꾸려면 앞의 자료형을 지워요.`); continue; }
      if (!ctx && funcs.has(v.name)) err(v.line, `'${v.name}' 는 함수 이름으로 이미 쓰고 있어요. 다른 이름을 써 주세요.`);
      const g = !ctx || d.isStatic;
      const sym = { name: v.name, t, g, slot: g ? nG++ : ctx.n++, isConst: d.isConst, line: v.line };
      if (ctx && d.isStatic) v.flag = nG++;
      if (!ctx) watch.push(sym);
      v.sym = sym; v.t = t; sc.map.set(v.name, sym);
    }
  }
  const noAssignCond = (c, word) => { if (c.k === 'assign' && c.op === '=' && !c.paren) err(c.line, `${word} 의 괄호 안에서 = 를 한 개만 썼어요. = 는 값을 넣는 기호예요. 같은지 물어보려면 == (두 개)를 써요.`); };
  function block(b, sc) { const inner = new Scope(sc); for (const s of b.body) st(s, inner); }
  function st(s, sc) {
    switch (s.k) {
      case 'block': block(s, sc); break;
      case 'decl': declare(s, sc); break;
      case 'expr': {
        const t = ex(s.e, sc);
        if (s.e.k === 'bin' && (s.e.op === '==' ) && t !== 'err') err(s.line, '== 는 같은지 물어보는 기호예요. 값을 넣으려면 = 를 한 개만 써요.');
        break;
      }
      case 'if': noAssignCond(s.c, 'if'); condOk(s.c, ex(s.c, sc), 'if 의 조건'); block(s.a, sc); if (s.b) block(s.b, sc); break;
      case 'while': case 'dowhile': noAssignCond(s.c, 'while'); ctx.loop++; if (s.k === 'dowhile') block(s.body, sc); condOk(s.c, ex(s.c, sc), 'while 의 조건'); if (s.k === 'while') block(s.body, sc); ctx.loop--; break;
      case 'for': { const inner = new Scope(sc); if (s.init) st(s.init, inner); if (s.c) condOk(s.c, ex(s.c, inner), 'for 의 조건'); if (s.step) ex(s.step, inner); ctx.loop++; block(s.body, inner); ctx.loop--; break; }
      case 'switch': {
        const t = ex(s.e, sc); if (t !== 'err' && (!NUM.has(t) || t === 'float')) err(s.line, "switch 는 정수나 글자 하나('a')로만 고를 수 있어요. 다른 값은 if 로 비교해요.");
        const inner = new Scope(sc); const vals = new Set(); let defs = 0;
        for (const c of s.cases) {
          if (!c.v) { if (++defs > 1) err(c.line, 'default 는 한 번만 쓸 수 있어요.'); continue; }
          const ct = ex(c.v, inner); if (ct === 'err') continue;
          if (c.v.susp || !NUM.has(ct)) { err(c.line, 'case 뒤에는 정해진 숫자나 글자 하나가 와야 해요. 예: case 1:'); continue; }
          if (c.v.k === 'num' || c.v.k === 'chr') { if (vals.has(c.v.v)) err(c.line, `case ${c.v.v} 가 두 번 나왔어요.`); vals.add(c.v.v); }
        }
        ctx.sw++; for (const b of s.body) st(b, inner); ctx.sw--; break;
      }
      case 'break': if (!ctx.loop && !ctx.sw) err(s.line, 'break 는 반복문(for, while)이나 switch 안에서만 쓸 수 있어요.'); break;
      case 'continue': if (!ctx.loop) err(s.line, 'continue 는 반복문(for, while) 안에서만 쓸 수 있어요.'); break;
      case 'return': {
        const rt = ctx.fn.rt;
        if (s.e) { const t = ex(s.e, sc); if (rt === 'void') err(s.line, `'${ctx.fn.name}' 는 void 함수라서 값을 돌려줄 수 없어요. return; 만 쓰거나 void 를 int 같은 자료형으로 바꿔요.`); else if (t === 'void' || !assignable(rt, t)) err(s.line, `'${ctx.fn.name}' 함수는 ${tn(rt)} 를 돌려줘야 하는데 ${tn(t)} 를 돌려주려고 했어요.`); }
        break;
      }
      default: break;
    }
  }

  // 1) 위에서 아래로: 전역 변수와 함수 내용
  for (const it of ast.items) {
    if (it.k === 'decl') { ctx = null; declare(it, G); }
    else if (it.k === 'func') {
      if (Object.hasOwn(METHODS, it.rt) && it.rt !== 'String') err(it.line, `함수는 ${it.rt} 를 돌려줄 수 없어요.`);
      if (G.map.has(it.name)) err(it.line, `'${it.name}' 는 변수 이름으로 이미 쓰고 있어요. 함수에는 다른 이름을 써 주세요.`);
      ctx = { fn: it, n: 0, loop: 0, sw: 0 };
      const sc = new Scope(G);
      for (const p of it.params) { if (sc.map.has(p.name)) err(p.line, `'${p.name}' 라는 이름을 두 번 썼어요.`); const sym = { name: p.name, t: p.t, g: false, slot: ctx.n++, isConst: false, line: p.line }; p.sym = sym; sc.map.set(p.name, sym); }
      for (const s of it.body.body) st(s, sc);
      it.nslots = ctx.n; ctx = null;
    }
  }
  errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return { errors, prog: { items: ast.items, funcs, nG, setup: funcs.get('setup') || null, loop: funcs.get('loop') || null, watch } };
}
