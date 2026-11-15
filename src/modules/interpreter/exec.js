// 실행기: AST 를 제너레이터로 걸으며 실행한다. 멈췄다가 tick(untilMs) 로 이어 간다. DOM 에 의존하지 않는다.
import { CodeError } from './lexer.js';
import { fmt } from './builtins.js';

const DT = 0.004;            // 문장 하나가 쓰는 시간(ms)
const CAP = 20000;           // tick 한 번에 실행하는 문장 수 상한
const MAX_DEPTH = 200;       // 함수가 함수를 부르는 깊이 상한
const BRK = 1, CNT = 2, RET = 3;

function conv(v, t, ft) {
  switch (t) {
    case 'int': return ft === 'float' ? (Number.isFinite(v) ? Math.trunc(v) | 0 : 0) : v | 0;
    case 'uint': return (ft === 'float' ? (Number.isFinite(v) ? Math.trunc(v) : 0) : v) >>> 0;
    case 'byte': return (ft === 'float' ? Math.trunc(v) || 0 : v) & 255;
    case 'char': return ((ft === 'float' ? Math.trunc(v) || 0 : v) << 24) >> 24;
    case 'bool': return v ? 1 : 0;
    case 'float': return Number(v);
    case 'String': return ft === 'String' ? v : fmt(v, ft);
    default: return v;
  }
}
const zero = (t) => (t === 'String' ? '' : 0);

export class Machine {
  constructor({ board, runtime, seed }) {
    this.board = board; this.runtime = runtime || {};
    this.clock = 0; this.until = 0; this.count = 0; this.cap = CAP;
    this.modes = {}; this.serialOn = false; this.line = null; this.depth = 0; this.done = true;
    this.G = []; this.rv = undefined; this.gen = null; this._a = null; this._i = 0; this.warned = new Set();
    this.seed(seed ?? (Date.now() ^ (Math.random() * 0x7fffffff)));
  }
  // ---- builtins.js 가 쓰는 것 ----
  rt(msg, line) { return new CodeError(msg, line ?? this.line); }
  pin(v) { const p = Math.trunc(Number(v)); if (!(p >= 0 && p <= 19)) throw this.rt(`${Number.isFinite(p) ? p : v}번 핀은 없어요. 0~13번과 A0~A5 핀을 쓸 수 있어요.`); return p; }
  pinName(p) { return p >= 14 ? `A${p - 14}` : String(p); }
  warn(msg) { if (this.warned.has(msg)) return; this.warned.add(msg); this.runtime.warn?.(msg); }
  out(text) { this.runtime.serialWrite?.(text); }
  seed(n) { this.rs = (Number(n) >>> 0) || 1; }
  rand() { let t = (this.rs = (this.rs + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

  // ---- 바깥에서 쓰는 것 ----
  load(prog) { this.prog = prog; this.G = new Array(prog.nG).fill(0); this.gen = this.main(); this.done = false; }
  tick(untilMs) {
    if (this.done || !(this.clock < untilMs)) return;
    this.until = untilMs; this.count = 0;
    try { if (this.gen.next().done) this.done = true; } catch (e) {
      this.done = true;
      if (e instanceof CodeError) { if (e.line == null) e.line = this.line; throw e; }
      if (e instanceof RangeError) throw this.rt('계산이 너무 깊어져서 멈췄어요. 함수가 자기 자신을 끝없이 부르고 있는지 확인해 주세요.');
      const er = this.rt(e && e.message ? e.message : String(e)); er.cause = e; throw er;
    }
  }
  stop() { this.done = true; this.gen = null; }

  *main() {
    const p = this.prog; const F = []; F.fn = null;
    for (const it of p.items) if (it.k === 'decl') { this.line = it.line; yield* this.decl(it, F); }
    if (p.setup) yield* this.call(p.setup, [], p.setup.line);
    if (!p.loop) return;
    for (;;) {
      this.clock += DT; if (++this.count >= this.cap || this.clock >= this.until) yield;
      yield* this.call(p.loop, [], p.loop.line);
    }
  }
  *call(fn, args, line) {
    if (++this.depth > MAX_DEPTH) throw this.rt(`'${fn.name}' 함수가 함수를 너무 깊이(${MAX_DEPTH}번 넘게) 불렀어요. 자기 자신을 끝없이 부르고 있지 않은지 확인해 주세요.`, line);
    const F = new Array(fn.nslots).fill(0); F.fn = fn;
    for (let i = 0; i < args.length; i++) F[fn.params[i].sym.slot] = args[i];
    const r = yield* this.block(fn.body.body, F);
    this.depth--;
    if (r === RET) { const v = this.rv; this.rv = undefined; return v; }
    return fn.rt === 'void' ? undefined : zero(fn.rt);
  }

  // ---- 문장 ----
  *block(body, F) {
    for (let k = 0; k < body.length; k++) {
      const s = body[k];
      this.clock += DT; if (++this.count >= this.cap || this.clock >= this.until) yield;
      this.line = s.line;
      if (s.k === 'expr') { if (s.e.susp) yield* this.evG(s.e, F); else this.ev(s.e, F); continue; }
      const r = yield* this.stmt(s, F);
      if (r) return r;
    }
    return 0;
  }
  *cond(c, F) { return c.susp ? yield* this.evG(c, F) : this.ev(c, F); }
  *stmt(s, F) {
    switch (s.k) {
      case 'expr': if (s.e.susp) yield* this.evG(s.e, F); else this.ev(s.e, F); return 0;
      case 'decl': yield* this.decl(s, F); return 0;
      case 'block': return yield* this.block(s.body, F);
      case 'if': {
        const c = s.c.susp ? yield* this.evG(s.c, F) : this.ev(s.c, F);
        if (c) return yield* this.block(s.a.body, F);
        if (s.b) return yield* this.block(s.b.body, F);
        return 0;
      }
      case 'while':
        for (;;) {
          this.line = s.line;
          if (!(s.c.susp ? yield* this.evG(s.c, F) : this.ev(s.c, F))) return 0;
          const r = yield* this.block(s.body.body, F);
          if (r === BRK) return 0; if (r === RET) return r;
          this.clock += DT; if (++this.count >= this.cap || this.clock >= this.until) yield;
        }
      case 'dowhile':
        for (;;) {
          const r = yield* this.block(s.body.body, F);
          if (r === BRK) return 0; if (r === RET) return r;
          this.line = s.line;
          if (!(s.c.susp ? yield* this.evG(s.c, F) : this.ev(s.c, F))) return 0;
          this.clock += DT; if (++this.count >= this.cap || this.clock >= this.until) yield;
        }
      case 'for': {
        if (s.init) yield* this.stmt(s.init, F);
        for (;;) {
          this.line = s.line;
          if (s.c && !(s.c.susp ? yield* this.evG(s.c, F) : this.ev(s.c, F))) return 0;
          const r = yield* this.block(s.body.body, F);
          if (r === BRK) return 0; if (r === RET) return r;
          this.line = s.line;
          if (s.step) { if (s.step.susp) yield* this.evG(s.step, F); else this.ev(s.step, F); }
          this.clock += DT; if (++this.count >= this.cap || this.clock >= this.until) yield;
        }
      }
      case 'switch': {
        const v = s.e.susp ? yield* this.evG(s.e, F) : this.ev(s.e, F);
        let at = -1, def = -1;
        for (const c of s.cases) { if (!c.v) { def = c.at; continue; } if (this.ev(c.v, F) === v) { at = c.at; break; } }
        if (at < 0) at = def; if (at < 0) return 0;
        const r = yield* this.block(at ? s.body.slice(at) : s.body, F);
        return r === BRK ? 0 : r;
      }
      case 'break': return BRK;
      case 'continue': return CNT;
      case 'return': {
        if (s.e) { const v = s.e.susp ? yield* this.evG(s.e, F) : this.ev(s.e, F); this.rv = F.fn && F.fn.rt !== 'void' ? conv(v, F.fn.rt, s.e.t) : undefined; } else this.rv = F.fn && F.fn.rt !== 'void' ? zero(F.fn.rt) : undefined;
        return RET;
      }
      default: return 0;
    }
  }
  *decl(d, F) {
    for (const v of d.vars) {
      const sym = v.sym; if (!sym) continue;
      const S = sym.g ? this.G : F;
      if (v.flag !== undefined) { if (this.G[v.flag]) continue; this.G[v.flag] = 1; }
      if (v.objIndex !== undefined) {
        const args = [];
        if (v.ctor) for (const a of v.ctor) { let x; if (a) { try { x = this.ev(a, F); } catch { x = undefined; } } args.push(typeof x === 'number' ? x : undefined); }
        S[sym.slot] = { index: v.objIndex, pin: -1, args, last: undefined, name: v.name };
      } else if (v.arr) {
        const et = d.t; let arr;
        if (v.init && v.init.k === 'str') { arr = []; for (const ch of v.init.v) arr.push(ch.charCodeAt(0)); arr.push(0); }
        else if (v.init) { arr = []; for (const e of v.init.items) arr.push(conv(e.susp ? yield* this.evG(e, F) : this.ev(e, F), et, e.t)); }
        else arr = [];
        if (v.size) {
          const n = Math.trunc(v.size.susp ? yield* this.evG(v.size, F) : this.ev(v.size, F));
          if (!(n >= 1 && n <= 10000)) throw this.rt(`배열 '${v.name}' 의 칸 수가 ${n}개예요. 1개부터 10000개까지 만들 수 있어요.`, v.line);
          if (arr.length > n) arr.length = n;
          while (arr.length < n) arr.push(zero(et));
        }
        arr.vname = v.name; S[sym.slot] = arr;
      } else if (v.init) S[sym.slot] = conv(v.init.susp ? yield* this.evG(v.init, F) : this.ev(v.init, F), sym.t, v.init.t);
      else S[sym.slot] = zero(sym.t);
    }
  }

  // ---- 계산 도우미 ----
  arith(op, a, b, t, line) {
    if (t === 'float') {
      switch (op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case '%': return a % b; }
    }
    let r;
    switch (op) {
      case '+': r = a + b; break; case '-': r = a - b; break;
      case '*': r = t === 'uint' ? Number((BigInt(a >>> 0) * BigInt(b >>> 0)) & 0xffffffffn) : Math.imul(a, b); break;
      case '/': if (b === 0) throw this.rt('0으로 나눌 수 없어요. 나누는 값이 0이 되지 않게 if 로 먼저 확인해 주세요.', line); r = Math.trunc(a / b); break;
      case '%': if (b === 0) throw this.rt('0으로 나눈 나머지는 구할 수 없어요. % 뒤의 값이 0이 되지 않게 해 주세요.', line); r = a % b; break;
      case '&': r = a & b; break; case '|': r = a | b; break; case '^': r = a ^ b; break;
      case '<<': r = a << (b & 31); break;
      case '>>': r = t === 'uint' ? a >>> (b & 31) : a >> (b & 31); break;
      default: throw this.rt(`'${op}' 는 계산할 수 없어요.`, line);
    }
    return t === 'uint' ? r >>> 0 : r | 0;
  }
  binop(n, a, b) {
    switch (n.op) {
      case '==': return (n.ct === 'String' ? fmt(a, n.l.t) === fmt(b, n.r.t) : a === b) ? 1 : 0;
      case '!=': return (n.ct === 'String' ? fmt(a, n.l.t) !== fmt(b, n.r.t) : a !== b) ? 1 : 0;
      case '<': case '>': case '<=': case '>=': {
        if (n.ct === 'String') { a = fmt(a, n.l.t); b = fmt(b, n.r.t); }
        return (n.op === '<' ? a < b : n.op === '>' ? a > b : n.op === '<=' ? a <= b : a >= b) ? 1 : 0;
      }
      default:
        if (n.t === 'String') return fmt(a, n.l.t) + fmt(b, n.r.t);
        return this.arith(n.op, a, b, n.t, n.line);
    }
  }
  unop(n, v) {
    switch (n.op) {
      case '!': return v ? 0 : 1;
      case '-': return n.t === 'float' ? -v : n.t === 'uint' ? (-v) >>> 0 : (-v) | 0;
      case '~': return n.t === 'uint' ? (~v) >>> 0 : ~v;
      default: return v;
    }
  }
  at(arr, i, n) {
    i = Math.trunc(i);
    if (!Array.isArray(arr)) throw this.rt('배열이 아직 만들어지지 않았어요.', n.line);
    if (!(i >= 0 && i < arr.length)) throw this.rt(`배열${arr.vname ? ` '${arr.vname}'` : ''} 의 칸은 0번부터 ${arr.length - 1}번까지 있는데 ${Number.isFinite(i) ? i : '이상한'}번 칸을 쓰려고 했어요. [ ] 안의 숫자를 확인해 주세요.`, n.line);
    return i;
  }
  step1(n, cur) { const t = n.e.t; const d = n.op === '++' ? 1 : -1; return t === 'float' ? cur + d : conv(cur + d, t, 'int'); }
  compound(n, cur, r) {
    if (n.op === '=') return conv(r, n.l.t, n.r.t);
    if (n.bt === 'String') return cur + fmt(r, n.r.t);
    return conv(this.arith(n.bop, cur, r, n.bt, n.line), n.l.t, n.bt);
  }
  castv(n, v, extra) { return n.ct === 'String' ? (n.e.t === 'String' ? v : fmt(v, n.e.t, extra)) : conv(v, n.ct, n.e.t); }
  // 왼쪽 값(변수·배열 칸)의 자리를 this._a, this._i 에 둔다.
  lv(n, F) {
    if (n.k === 'var') { this._a = n.g ? this.G : F; this._i = n.slot; return; }
    const arr = this.ev(n.a, F); const i = this.at(arr, this.ev(n.i, F), n); this._a = arr; this._i = i;
  }

  // ---- 식 (멈추지 않는 것) ----
  ev(n, F) {
    switch (n.k) {
      case 'num': case 'str': case 'chr': return n.v;
      case 'var': return n.g ? this.G[n.slot] : F[n.slot];
      case 'obj': return 1;
      case 'bin': {
        if (n.op === '&&') return this.ev(n.l, F) && this.ev(n.r, F) ? 1 : 0;
        if (n.op === '||') return this.ev(n.l, F) || this.ev(n.r, F) ? 1 : 0;
        const a = this.ev(n.l, F); return this.binop(n, a, this.ev(n.r, F));
      }
      case 'un': return this.unop(n, this.ev(n.e, F));
      case 'pre': { this.lv(n.e, F); const a = this._a, i = this._i; return (a[i] = this.step1(n, a[i])); }
      case 'post': { this.lv(n.e, F); const a = this._a, i = this._i; const old = a[i]; a[i] = this.step1(n, old); return old; }
      case 'assign': { this.lv(n.l, F); const a = this._a, i = this._i; const r = this.ev(n.r, F); return (a[i] = this.compound(n, a[i], r)); }
      case 'cond': { const b = this.ev(n.c, F) ? n.a : n.b; return conv(this.ev(b, F), n.t, b.t); }
      case 'bcall': { const args = new Array(n.args.length); for (let k = 0; k < args.length; k++) args[k] = this.ev(n.args[k], F); this.line = n.line; return n.b.f(this, args, n); }
      case 'mcall': {
        const o = this.ev(n.obj, F); const args = new Array(n.args.length); for (let k = 0; k < args.length; k++) args[k] = this.ev(n.args[k], F);
        this.line = n.line; const r = n.m.f(this, o, args, n);
        if (n.m.mut) { (n.obj.g ? this.G : F)[n.obj.slot] = r; return undefined; }
        return r;
      }
      case 'index': {
        const a = this.ev(n.a, F); const i = this.ev(n.i, F);
        if (n.a.t === 'String') { const c = a.charCodeAt(Math.trunc(i)); return Number.isNaN(c) ? 0 : c; }
        return a[this.at(a, i, n)];
      }
      case 'cast': return this.castv(n, this.ev(n.e, F), n.extra ? this.ev(n.extra, F) : undefined);
      case 'sizeof': return this.ev(n.e, F).length * n.es;
      case 'seq': { let v; for (const e of n.list) v = this.ev(e, F); return v; }
      default: throw this.rt('실행할 수 없는 식이에요.', n.line);
    }
  }
  // ---- 식 (내가 만든 함수를 불러서 멈출 수 있는 것) ----
  *evG(n, F) {
    if (!n.susp) return this.ev(n, F);
    switch (n.k) {
      case 'ucall': {
        const fn = n.fn; const args = new Array(n.args.length);
        for (let k = 0; k < args.length; k++) { const a = n.args[k]; args[k] = conv(a.susp ? yield* this.evG(a, F) : this.ev(a, F), fn.params[k].t, a.t); }
        const keep = n.line; const v = yield* this.call(fn, args, n.line); this.line = keep; return v;
      }
      case 'bin': {
        if (n.op === '&&') return (yield* this.evG(n.l, F)) && (yield* this.evG(n.r, F)) ? 1 : 0;
        if (n.op === '||') return (yield* this.evG(n.l, F)) || (yield* this.evG(n.r, F)) ? 1 : 0;
        const a = yield* this.evG(n.l, F); return this.binop(n, a, yield* this.evG(n.r, F));
      }
      case 'un': return this.unop(n, yield* this.evG(n.e, F));
      case 'pre': case 'post': {
        const [a, i] = yield* this.lvG(n.e, F); const old = a[i]; a[i] = this.step1(n, old); return n.k === 'pre' ? a[i] : old;
      }
      case 'assign': { const [a, i] = yield* this.lvG(n.l, F); const r = yield* this.evG(n.r, F); return (a[i] = this.compound(n, a[i], r)); }
      case 'cond': { const b = (yield* this.evG(n.c, F)) ? n.a : n.b; return conv(yield* this.evG(b, F), n.t, b.t); }
      case 'bcall': { const args = new Array(n.args.length); for (let k = 0; k < args.length; k++) args[k] = yield* this.evG(n.args[k], F); this.line = n.line; return n.b.f(this, args, n); }
      case 'mcall': {
        const o = yield* this.evG(n.obj, F); const args = new Array(n.args.length); for (let k = 0; k < args.length; k++) args[k] = yield* this.evG(n.args[k], F);
        this.line = n.line; const r = n.m.f(this, o, args, n);
        if (n.m.mut) { (n.obj.g ? this.G : F)[n.obj.slot] = r; return undefined; }
        return r;
      }
      case 'index': {
        const a = yield* this.evG(n.a, F); const i = yield* this.evG(n.i, F);
        if (n.a.t === 'String') { const c = a.charCodeAt(Math.trunc(i)); return Number.isNaN(c) ? 0 : c; }
        return a[this.at(a, i, n)];
      }
      case 'cast': return this.castv(n, yield* this.evG(n.e, F), n.extra ? yield* this.evG(n.extra, F) : undefined);
      case 'seq': { let v; for (const e of n.list) v = yield* this.evG(e, F); return v; }
      default: return this.ev(n, F);
    }
  }
  *lvG(n, F) {
    if (n.k === 'var') return [n.g ? this.G : F, n.slot];
    const arr = yield* this.evG(n.a, F); const i = this.at(arr, yield* this.evG(n.i, F), n); return [arr, i];
  }
}
