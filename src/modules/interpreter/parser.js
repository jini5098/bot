// 구문 분석: 토큰 → AST. 모든 노드에 line(줄 번호)이 있다.
import { CodeError, UNSUPPORTED, tokenize } from './lexer.js';

export const TYPE_ALIAS = { int: 'int', long: 'int', short: 'int', float: 'float', double: 'float', bool: 'bool', boolean: 'bool', byte: 'byte', char: 'char', String: 'String', void: 'void', word: 'uint', size_t: 'uint', uint8_t: 'byte', int8_t: 'char', int16_t: 'int', uint16_t: 'uint', int32_t: 'int', uint32_t: 'uint' };
export const CLASSES = { Servo: 'Servo', LiquidCrystal_I2C: 'LiquidCrystal_I2C', LiquidCrystal: 'LiquidCrystal_I2C', Adafruit_SSD1306: 'Adafruit_SSD1306' };
const QUAL = new Set(['const', 'static', 'volatile', 'unsigned', 'signed', 'extern', 'register']);
export const KEYWORDS = new Set(['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto', 'sizeof', 'struct', 'class', 'template', 'typedef', 'enum', 'union', 'namespace', 'using', 'new', 'delete', 'true', 'false', ...QUAL, ...Object.keys(TYPE_ALIAS)]);
const BAD_TOP = { struct: 'struct(구조체)', class: 'class(클래스) 만들기', template: '템플릿', typedef: 'typedef', enum: 'enum', union: 'union', namespace: 'namespace', using: 'using' };
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
const PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };

export function lev(a, b) {
  const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
/** 비슷한 이름 찾기. → {name, caseOnly} | null */
export function suggest(name, cands) {
  const low = name.toLowerCase(); let best = null, bd = 99;
  for (const c of cands) {
    if (c === name) continue;
    if (c.toLowerCase() === low) return { name: c, caseOnly: true };
    const d = lev(low, c.toLowerCase());
    if (d < bd) { bd = d; best = c; }
  }
  const lim = name.length <= 3 ? 1 : name.length <= 6 ? 2 : 3;
  return best && bd <= lim && bd < name.length ? { name: best, caseOnly: false } : null;
}
const desc = (t) => (t.t === 'eof' ? '코드의 끝' : t.t === 'str' ? `"${t.v}"` : t.t === 'chr' ? `'${String.fromCodePoint(t.v)}'` : `'${t.v}'`);

class Parser {
  constructor(toks) { this.toks = toks; this.i = 0; this.opens = []; }
  get tok() { return this.toks[this.i]; }
  peek(k = 1) { return this.toks[Math.min(this.i + k, this.toks.length - 1)]; }
  isP(v) { const t = this.tok; return t.t === 'p' && t.v === v; }
  isId(v) { const t = this.tok; return t.t === 'id' && t.v === v; }
  eatP(v) { if (this.isP(v)) { this.i++; return true; } return false; }
  prevLine() { return this.i > 0 ? this.toks[this.i - 1].line : 1; }
  fail(msg, line) { throw new CodeError(msg, line ?? this.tok.line); }
  semi() {
    if (this.eatP(';')) return;
    const t = this.tok, pl = this.prevLine();
    if (t.t === 'eof' || t.line > pl || this.isP('}')) this.fail('세미콜론(;)이 빠졌어요. 이 줄 끝에 ; 를 붙여 주세요.', pl);
    if (this.isP(')')) this.fail('닫는 괄호 ) 가 하나 더 많아요. 여는 괄호와 짝이 맞는지 세어 보세요.');
    if (this.isP(']')) this.fail('닫는 대괄호 ] 가 하나 더 많아요.');
    this.fail(`${desc(t)} 앞에 세미콜론(;)이나 기호(+, -, , 등)가 빠진 것 같아요.`);
  }
  close(ch, openLine) {
    if (this.eatP(ch)) return;
    const name = ch === ')' ? '괄호 (' : ch === ']' ? '대괄호 [' : '중괄호 {';
    this.fail(`${name} 가 닫히지 않았어요. 짝이 되는 ${ch} 를 넣어 주세요.`, this.tok.line > openLine ? openLine : this.tok.line);
  }
  atType() {
    const t = this.tok; if (t.t !== 'id') return false;
    if (QUAL.has(t.v)) return true;
    if (!Object.hasOwn(TYPE_ALIAS, t.v) && !Object.hasOwn(CLASSES, t.v)) return false;
    const nx = this.peek(); return !(nx.t === 'p' && (nx.v === '(' || nx.v === '.'));
  }
  type() {
    let uns = false, isConst = false, isStatic = false, base = null, any = false; const line = this.tok.line;
    while (this.tok.t === 'id' && QUAL.has(this.tok.v)) { const q = this.tok.v; if (q === 'unsigned') uns = true; if (q === 'const') isConst = true; if (q === 'static') isStatic = true; any = true; this.i++; }
    const t = this.tok;
    if (t.t === 'id' && Object.hasOwn(TYPE_ALIAS, t.v)) { base = TYPE_ALIAS[t.v]; this.i++; while (this.tok.t === 'id' && ['long', 'int', 'double'].includes(this.tok.v) && ['long', 'short', 'int'].includes(t.v)) this.i++; }
    else if (t.t === 'id' && Object.hasOwn(CLASSES, t.v)) { base = CLASSES[t.v]; this.i++; }
    else if (uns) base = 'int';
    else if (any) this.fail(`'${this.toks[this.i - 1].v}' 뒤에 자료형(int, float 같은 것)이 와야 해요.`);
    else return null;
    if (uns) base = base === 'int' ? 'uint' : base === 'char' ? 'byte' : base;
    if (this.isId('const')) { isConst = true; this.i++; }
    if (this.isP('*')) { if (base !== 'char') this.fail(UNSUPPORTED + '포인터(*)'); this.i++; base = 'String'; if (this.isP('*')) this.fail(UNSUPPORTED + '포인터(*)'); }
    if (this.isP('<')) this.fail(UNSUPPORTED + '템플릿(< >)');
    return { t: base, isConst, isStatic, line };
  }
  unknownType() {
    const t = this.tok; const s = suggest(t.v, [...Object.keys(TYPE_ALIAS), ...Object.keys(CLASSES)]);
    this.fail(s ? `'${t.v}' 는 모르는 자료형이에요. 혹시 '${s.name}' 인가요?${s.caseOnly ? ' (대소문자를 확인해요)' : ''}` : `'${t.v}' 는 모르는 자료형이에요. int, float, bool, char, String 같은 것을 쓸 수 있어요.`);
  }
  program() {
    const items = [];
    while (this.tok.t !== 'eof') {
      const t = this.tok;
      if (this.eatP(';')) continue;
      if (this.isP('}')) this.fail('닫는 중괄호 } 가 하나 더 많아요. 짝이 맞는지 세어 보세요.');
      if (t.t === 'id' && Object.hasOwn(BAD_TOP, t.v)) this.fail(UNSUPPORTED + BAD_TOP[t.v]);
      if (t.t === 'id' && t.v === 'ISR') this.fail(UNSUPPORTED + '인터럽트(ISR)');
      if (!this.atType()) {
        if (t.t === 'id' && this.peek().t === 'id' && !KEYWORDS.has(t.v)) this.unknownType();
        if (t.t === 'id' && !KEYWORDS.has(t.v) && this.peek().t === 'p' && this.peek().v === '(') {
          let j = this.i + 1, d = 0; for (; j < this.toks.length; j++) { const x = this.toks[j]; if (x.t === 'p' && x.v === '(') d++; else if (x.t === 'p' && x.v === ')' && --d === 0) break; }
          const after = this.toks[j + 1];
          if (after && after.t === 'p' && after.v === '{') this.fail(`함수 이름 앞에 자료형이 빠졌어요. 예: void ${t.v}() {`);
        }
        this.fail('이 문장은 함수 밖에 있어요. setup() 이나 loop() 의 중괄호 { } 안으로 옮겨 주세요.');
      }
      const ty = this.type();
      const nx = this.peek();
      if (this.tok.t === 'id' && !KEYWORDS.has(this.tok.v) && !Object.hasOwn(CLASSES, ty.t) && nx.t === 'p' && (nx.v === '(' || nx.v === '{')) { items.push(this.func(ty)); continue; }
      items.push(this.declRest(ty));
    }
    return { items };
  }
  func(ty) {
    const name = this.tok.v, line = this.tok.line; this.i++;
    if (!this.eatP('(')) this.fail(`함수 이름 뒤에 괄호 ( ) 가 빠졌어요. 예: void ${name}() {`);
    const params = [];
    if (this.isId('void') && this.peek().t === 'p' && this.peek().v === ')') this.i++;
    while (!this.isP(')')) {
      const pt = this.type();
      if (!pt) this.fail("함수의 괄호 안에는 '자료형 이름' 을 적어요. 예: void go(int speed)");
      if (pt.t === 'void') this.fail('void 는 받는 값의 자료형으로 쓸 수 없어요.');
      if (Object.hasOwn(CLASSES, pt.t)) this.fail(UNSUPPORTED + '서보·화면 같은 객체를 함수에 넘기기');
      if (this.isP('&')) { if (!pt.isConst) this.fail(UNSUPPORTED + '참조(&)'); this.i++; }
      let pname = null, pline = this.tok.line;
      if (this.tok.t === 'id' && !KEYWORDS.has(this.tok.v)) { pname = this.tok.v; this.i++; }
      let arr = false;
      if (this.eatP('[')) { arr = true; while (!this.isP(']') && this.tok.t !== 'eof') this.i++; this.close(']', pline); if (this.isP('[')) this.fail(UNSUPPORTED + '2차원 배열'); }
      if (this.isP('=')) this.fail(UNSUPPORTED + '받는 값의 기본값(=)');
      params.push({ name: pname, t: arr ? pt.t + '[]' : pt.t, line: pline });
      if (!this.eatP(',')) break;
    }
    this.close(')', line);
    if (this.eatP(';')) return { k: 'proto', name, line };
    if (!this.isP('{')) this.fail(`함수 내용은 중괄호 { 로 시작해야 해요. 예: void ${name}() {`);
    for (const p of params) if (!p.name) this.fail('함수가 받는 값에 이름이 없어요. 예: int speed', p.line);
    return { k: 'func', name, rt: ty.t, params, body: this.block(), line };
  }
  declRest(ty) {
    const d = { k: 'decl', t: ty.t, isConst: ty.isConst, isStatic: ty.isStatic, vars: [], line: ty.line };
    do {
      if (this.isP('&')) this.fail(UNSUPPORTED + '참조(&)');
      if (this.isP('*')) this.fail(UNSUPPORTED + '포인터(*)');
      const t = this.tok;
      if (t.t !== 'id') this.fail(`자료형 뒤에 변수 이름이 와야 하는데 ${desc(t)} 가 나왔어요.`);
      if (KEYWORDS.has(t.v)) this.fail(`'${t.v}' 는 이미 쓰임새가 있는 낱말이라 이름으로 쓸 수 없어요.`);
      this.i++;
      const v = { name: t.v, line: t.line, size: null, arr: false, init: null, ctor: null };
      if (this.eatP('[')) { v.arr = true; if (!this.isP(']')) v.size = this.expr(); this.close(']', t.line); if (this.isP('[')) this.fail(UNSUPPORTED + '2차원 배열'); }
      if (this.eatP('=')) {
        if (this.isP('{')) v.init = this.list(); else v.init = this.assign();
      } else if (this.isP('(')) {
        if (!Object.hasOwn(CLASSES, d.t) ) this.fail('함수 안에서는 새 함수를 만들 수 없어요. 바로 위 함수의 닫는 중괄호 } 가 빠졌는지 확인해 주세요.');
        v.ctor = this.rawArgs();
      } else if (this.isP('{')) this.fail(UNSUPPORTED + '중괄호로 값 넣기. = 를 써 주세요.');
      d.vars.push(v);
    } while (this.eatP(','));
    this.semi();
    return d;
  }
  // 라이브러리 객체의 ( ) 안: 받기만 한다. 식으로 읽히는 것만 식으로 남긴다.
  rawArgs() {
    const open = this.tok.line; this.i++; const out = []; let cur = [], d = 0;
    for (;;) {
      const t = this.tok; if (t.t === 'eof') this.close(')', open);
      if (t.t === 'p' && (t.v === '(' || t.v === '[')) d++;
      if (t.t === 'p' && (t.v === ')' || t.v === ']')) { if (d === 0) break; d--; }
      if (t.t === 'p' && t.v === ',' && d === 0) { out.push(cur); cur = []; this.i++; continue; }
      cur.push(t); this.i++;
    }
    this.i++; if (cur.length || out.length) out.push(cur);
    return out.map((ts) => { try { const p = new Parser([...ts, { t: 'eof', v: '', line: open }]); const e = p.assign(); return p.tok.t === 'eof' ? e : null; } catch { return null; } });
  }
  list() {
    const line = this.tok.line; this.i++; const items = [];
    while (!this.isP('}')) { if (this.isP('{')) this.fail(UNSUPPORTED + '2차원 배열'); items.push(this.assign()); if (!this.eatP(',')) break; }
    this.close('}', line);
    return { k: 'list', items, line };
  }
  block() {
    const line = this.tok.line; this.i++; const body = []; this.opens.push(line);
    for (;;) {
      if (this.tok.t === 'eof') this.fail(`코드가 끝났는데 ${this.opens[this.opens.length - 1]}번째 줄에서 연 중괄호 { 가 아직 닫히지 않았어요. 닫는 } 를 넣어 주세요.`, this.prevLine());
      if (this.eatP('}')) break;
      body.push(this.stmt());
    }
    this.opens.pop();
    return { k: 'block', body, line };
  }
  body() { const s = this.stmt(); return s.k === 'block' ? s : { k: 'block', body: [s], line: s.line }; }
  cond(word) {
    const line = this.tok.line;
    if (!this.eatP('(')) this.fail(`${word} 뒤에는 괄호 ( ) 안에 조건을 적어요. 예: ${word} (x > 5)`);
    if (this.isP(')')) this.fail(`${word} 의 괄호 ( ) 안이 비어 있어요. 조건을 적어 주세요. 예: ${word} (x > 5)`);
    const c = this.expr(); this.close(')', line);
    return c;
  }
  stmt() {
    const t = this.tok, line = t.line;
    if (t.t === 'p') {
      if (t.v === '{') return this.block();
      if (t.v === ';') { this.i++; return { k: 'empty', line }; }
    }
    if (t.t === 'id') {
      switch (t.v) {
        case 'if': {
          this.i++; const c = this.cond('if');
          if (this.isP(';') && this.peek().t === 'p' && this.peek().v === '{') this.fail('if ( ) 바로 뒤에 ; 가 있어요. 이 ; 를 지워야 { } 안이 조건에 맞을 때만 실행돼요.');
          const a = this.body(); let b = null;
          if (this.isId('else')) { this.i++; b = this.body(); }
          return { k: 'if', c, a, b, line };
        }
        case 'else': this.fail('else 는 if 의 { } 바로 뒤에만 쓸 수 있어요. 짝이 되는 if 가 있는지 확인해 주세요.'); break;
        case 'while': {
          this.i++; const c = this.cond('while');
          if (this.isP(';') && this.peek().t === 'p' && this.peek().v === '{') this.fail('while ( ) 바로 뒤에 ; 가 있어요. 이 ; 를 지워야 { } 안이 반복돼요.');
          return { k: 'while', c, body: this.body(), line };
        }
        case 'do': {
          this.i++; const body = this.body();
          if (!this.isId('while')) this.fail('do { } 뒤에는 while (조건); 이 와야 해요.');
          this.i++; const c = this.cond('while'); this.semi();
          return { k: 'dowhile', c, body, line };
        }
        case 'for': {
          this.i++;
          const forMsg = 'for 의 괄호 안은 ; 두 개로 세 부분을 나눠요. 예: for (int i = 0; i < 10; i++)';
          if (!this.eatP('(')) this.fail('for 뒤에는 괄호 ( ) 가 와야 해요. 예: for (int i = 0; i < 10; i++)');
          let init = null, c = null, step = null;
          if (!this.eatP(';')) {
            if (this.atType()) { const ty = this.type(); if (this.peek().t === 'p' && this.peek().v === ':') this.fail(UNSUPPORTED + 'for (값 : 배열) 모양'); init = this.declRest(ty); }
            else { init = { k: 'expr', e: this.seq(), line }; if (!this.eatP(';')) this.fail(forMsg); }
          }
          if (!this.eatP(';')) { c = this.expr(); if (!this.eatP(';')) this.fail(forMsg); }
          if (!this.isP(')')) step = this.seq();
          this.close(')', line);
          if (this.isP(';') && this.peek().t === 'p' && this.peek().v === '{') this.fail('for ( ) 바로 뒤에 ; 가 있어요. 이 ; 를 지워야 { } 안이 반복돼요.');
          return { k: 'for', init, c, step, body: this.body(), line };
        }
        case 'switch': {
          this.i++; const e = this.cond('switch');
          if (!this.isP('{')) this.fail('switch ( ) 뒤에는 중괄호 { 가 와야 해요.');
          this.i++; const body = [], cases = []; this.opens.push(line);
          for (;;) {
            if (this.tok.t === 'eof') this.fail(`코드가 끝났는데 ${line}번째 줄 switch 의 중괄호 { 가 닫히지 않았어요.`, this.prevLine());
            if (this.eatP('}')) break;
            if (this.isId('case') || this.isId('default')) {
              const isCase = this.tok.v === 'case'; const cl = this.tok.line; this.i++;
              const v = isCase ? this.ternary() : null;
              if (!this.eatP(':')) this.fail(`${isCase ? 'case 값' : 'default'} 뒤에는 쌍점(:)을 붙여요. 예: case 1:`, cl);
              cases.push({ v, at: body.length, line: cl }); continue;
            }
            if (!cases.length) this.fail('switch 의 { } 안은 case 값: 으로 시작해야 해요.');
            body.push(this.stmt());
          }
          this.opens.pop();
          return { k: 'switch', e, body, cases, line };
        }
        case 'case': case 'default': this.fail(`${t.v} 는 switch 의 { } 안에서만 쓸 수 있어요.`); break;
        case 'break': this.i++; this.semi(); return { k: 'break', line };
        case 'continue': this.i++; this.semi(); return { k: 'continue', line };
        case 'return': { this.i++; let e = null; if (!this.isP(';')) e = this.expr(); this.semi(); return { k: 'return', e, line }; }
        case 'goto': this.fail(UNSUPPORTED + 'goto'); break;
        default:
          if (Object.hasOwn(BAD_TOP, t.v)) this.fail(UNSUPPORTED + BAD_TOP[t.v]);
      }
      if (this.atType()) {
        const ty = this.type();
        if (Object.hasOwn(CLASSES, ty.t)) this.fail(`${ty.t} 는 함수 밖(코드 맨 위)에서 만들어야 해요. 이 줄을 setup() 위로 옮겨 주세요.`, line);
        return this.declRest(ty);
      }
      if (this.peek().t === 'id' && !KEYWORDS.has(t.v)) this.unknownType();
    }
    const e = this.seq(); this.semi();
    return { k: 'expr', e, line };
  }
  seq() { const first = this.expr(); if (!this.isP(',')) return first; const list = [first]; while (this.eatP(',')) list.push(this.expr()); return { k: 'seq', list, line: first.line }; }
  expr() { return this.assign(); }
  assign() {
    const l = this.ternary(); const t = this.tok;
    if (t.t === 'p' && ASSIGN.has(t.v)) {
      this.i++;
      if (t.v === '=' && this.tok.t === 'p' && (this.tok.v === '>' || this.tok.v === '<')) this.fail(`'=${this.tok.v}' 가 아니라 '${this.tok.v}=' 로 써야 해요.`);
      return { k: 'assign', op: t.v, l, r: this.assign(), line: t.line };
    }
    return l;
  }
  ternary() {
    const c = this.binary(1);
    if (this.isP('?')) { const line = this.tok.line; this.i++; const a = this.assign(); if (!this.eatP(':')) this.fail('? 뒤에는 "참일 때 값 : 거짓일 때 값" 처럼 쌍점(:)이 있어야 해요.'); const b = this.assign(); return { k: 'cond', c, a, b, line }; }
    return c;
  }
  binary(min) {
    let l = this.unary();
    for (;;) {
      const t = this.tok; const p = t.t === 'p' ? PREC[t.v] : undefined;
      if (p === undefined || p < min) break;
      this.i++; l = { k: 'bin', op: t.v, l, r: this.binary(p + 1), line: t.line };
    }
    return l;
  }
  isCast() {
    let j = this.i + 1, any = false;
    for (; ; j++) { const x = this.toks[j]; if (x.t === 'id' && (QUAL.has(x.v) || Object.hasOwn(TYPE_ALIAS, x.v))) any = true; else break; }
    const x = this.toks[j]; return any && x.t === 'p' && (x.v === ')' || x.v === '*');
  }
  unary() {
    const t = this.tok, line = t.line;
    if (t.t === 'p') {
      if (t.v === '!' || t.v === '~' || t.v === '-' || t.v === '+') { this.i++; return { k: 'un', op: t.v, e: this.unary(), line }; }
      if (t.v === '++' || t.v === '--') { this.i++; return { k: 'pre', op: t.v, e: this.unary(), line }; }
      if (t.v === '*' || t.v === '&') this.fail(UNSUPPORTED + (t.v === '*' ? '포인터(*)' : '주소(&)'));
      if (t.v === '(' && this.isCast()) { this.i++; const ty = this.type(); this.close(')', line); if (ty.t === 'void') this.fail('(void) 로는 바꿀 수 없어요.'); return { k: 'cast', ct: ty.t, e: this.unary(), line }; }
    }
    if (t.t === 'id' && t.v === 'sizeof') {
      this.i++; if (!this.eatP('(')) this.fail('sizeof 뒤에는 괄호 ( ) 가 와야 해요.');
      let n; if (this.atType() || (this.tok.t === 'id' && Object.hasOwn(TYPE_ALIAS, this.tok.v))) n = { k: 'sizeof', ty: this.type().t, line }; else n = { k: 'sizeof', e: this.expr(), line };
      this.close(')', line); return n;
    }
    if (t.t === 'id' && (t.v === 'new' || t.v === 'delete')) this.fail(UNSUPPORTED + `${t.v} (메모리 직접 다루기)`);
    return this.postfix();
  }
  args(line) {
    this.i++; const out = [];
    if (this.eatP(')')) return out;
    for (;;) {
      out.push(this.assign());
      if (this.eatP(',')) { if (this.isP(')')) this.fail('쉼표(,) 뒤에 값이 빠졌어요.'); continue; }
      if (this.eatP(')')) break;
      const t = this.tok;
      if ((t.t === 'num' || t.t === 'id' || t.t === 'str' || t.t === 'chr') && t.line === this.prevLine()) this.fail(`${desc(t)} 앞에 쉼표(,)가 빠졌어요. 값과 값 사이에는 , 를 넣어요.`);
      this.close(')', line);
    }
    return out;
  }
  postfix() {
    let e = this.primary();
    for (;;) {
      const t = this.tok; if (t.t !== 'p') break;
      if (t.v === '(') { if (e.k !== 'id') this.fail('괄호 ( ) 는 함수 이름 바로 뒤에만 붙일 수 있어요.'); e = { k: 'call', name: e.name, args: this.args(t.line), line: e.line }; }
      else if (t.v === '[') { this.i++; if (this.isP(']')) this.fail('대괄호 [ ] 안에 몇 번째 칸인지 적어 주세요. 예: a[0]'); const i = this.expr(); this.close(']', t.line); if (this.isP('[')) this.fail(UNSUPPORTED + '2차원 배열'); e = { k: 'index', a: e, i, line: t.line }; }
      else if (t.v === '.') {
        this.i++; const m = this.tok; if (m.t !== 'id') this.fail(`점(.) 뒤에 이름이 와야 하는데 ${desc(m)} 가 나왔어요.`);
        this.i++; if (!this.isP('(')) this.fail(`'.${m.v}' 뒤에 괄호 ( ) 가 빠졌어요. 예: ${e.k === 'id' ? e.name : '이름'}.${m.v}()`, m.line);
        e = { k: 'mcall', obj: e, name: m.v, args: this.args(m.line), line: m.line };
      } else if (t.v === '++' || t.v === '--') { this.i++; e = { k: 'post', op: t.v, e, line: t.line }; }
      else if (t.v === '->') this.fail(UNSUPPORTED + '포인터(->)');
      else if (t.v === '::') this.fail(UNSUPPORTED + '::');
      else break;
    }
    return e;
  }
  primary() {
    const t = this.tok, line = t.line;
    if (t.t === 'num') { this.i++; return { k: 'num', v: t.v, t: t.f ? 'float' : t.u || t.v > 2147483647 ? 'uint' : 'int', line }; }
    if (t.t === 'str') { let v = ''; while (this.tok.t === 'str') { v += this.tok.v; this.i++; } return { k: 'str', v, t: 'String', line }; }
    if (t.t === 'chr') { this.i++; return { k: 'chr', v: t.v, t: 'char', line }; }
    if (t.t === 'id') {
      if (Object.hasOwn(TYPE_ALIAS, t.v) && this.peek().t === 'p' && this.peek().v === '(') {
        this.i++; const a = this.args(line); const ct = TYPE_ALIAS[t.v];
        if (ct === 'void') this.fail('void( ) 는 쓸 수 없어요.');
        if (ct === 'String' && a.length === 0) return { k: 'str', v: '', t: 'String', line };
        if (a.length < 1 || a.length > (ct === 'String' ? 2 : 1)) this.fail(`${t.v}( ) 안에는 값을 하나 넣어요. 예: ${t.v}(x)`);
        return { k: 'cast', ct, e: a[0], extra: a[1] || null, line };
      }
      if (t.v === 'true' || t.v === 'false') { this.i++; return { k: 'num', v: t.v === 'true' ? 1 : 0, t: 'bool', line }; }
      if (KEYWORDS.has(t.v)) this.fail(`여기에는 값이 와야 하는데 '${t.v}' 가 나왔어요.`);
      this.i++; return { k: 'id', name: t.v, line };
    }
    if (this.isP('(')) { this.i++; if (this.isP(')')) this.fail('괄호 ( ) 안이 비어 있어요.'); const e = this.seq(); this.close(')', line); e.paren = true; return e; }
    const pv = this.i > 0 ? this.toks[this.i - 1] : null;
    if (pv && pv.t === 'p' && (PREC[pv.v] || ASSIGN.has(pv.v) || pv.v === ',')) this.fail(`'${pv.v}' 뒤에 값이 빠졌어요.`, pv.line);
    this.fail(`여기에는 값(숫자, 변수, 계산식)이 와야 하는데 ${desc(t)} 가 나왔어요.`);
  }
}

/** 코드 글자 → AST. 문법 오류는 CodeError(line 포함)로 던진다. */
export function parse(src) { return new Parser(tokenize(String(src ?? ''))).program(); }
