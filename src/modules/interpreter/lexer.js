// 글자 쪼개기(토큰화). 아두이노 코드를 낱말·숫자·기호로 나눈다. DOM 에 의존하지 않는다.
export class CodeError extends Error {
  constructor(message, line) { super(message); this.name = 'CodeError'; this.line = line ?? null; }
}
export const UNSUPPORTED = '아직 지원하지 않는 문법이에요: ';
const P3 = ['<<=', '>>='];
const P2 = ['++', '--', '+=', '-=', '*=', '/=', '%=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '&=', '|=', '^=', '->', '::'];
const P1 = '+-*/%=<>!&|^~?:;,.(){}[]';
const ESC = { n: '\n', t: '\t', r: '\r', 0: '\0', '\\': '\\', '"': '"', "'": "'" };
const WORD_OPS = { and: '&&', or: '||', not: '!' };
const isIdStart = (c) => /[A-Za-z_$]/.test(c) || (c > '\x7f' && /\p{L}/u.test(c));
const isIdChar = (c) => /[A-Za-z0-9_$]/.test(c) || (c > '\x7f' && /[\p{L}\p{N}]/u.test(c));

/** → 토큰 배열 [{t:'num'|'str'|'chr'|'id'|'p'|'eof', v, line, f?(실수), u?(unsigned)}] */
export function tokenize(src, macros = new Map(), baseLine = 1) {
  const toks = []; const n = src.length; let i = 0, line = baseLine, lineStart = true;
  const fail = (m, l = line) => { throw new CodeError(m, l); };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; lineStart = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '﻿' || c === ' ') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const start = line; i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; }
      if (i >= n) fail('주석 /* 이 닫히지 않았어요. 끝에 */ 를 넣어 주세요.', start);
      i += 2; continue;
    }
    if (c === '#') {
      if (!lineStart) fail('# 으로 시작하는 명령은 줄의 맨 앞에 써야 해요.');
      let j = i; while (j < n && src[j] !== '\n') j++;
      const text = src.slice(i + 1, j).trim(); i = j;
      const m = /^(\w+)\s*(.*)$/.exec(text); const dir = m ? m[1] : '';
      if (dir === 'include' || dir === 'pragma') continue;
      if (dir === 'define') {
        const d = /^([A-Za-z_]\w*)(\(?)\s*(.*)$/.exec(m[2]);
        if (!d) fail('#define 뒤에 이름이 없어요. 예: #define LED 13');
        if (d[2]) fail(UNSUPPORTED + '괄호가 있는 #define (함수처럼 쓰는 것)');
        const body = tokenize(d[3], macros, line); body.pop();
        if (body.length && body[body.length - 1].t === 'p' && body[body.length - 1].v === ';') fail('#define 줄 끝에는 세미콜론(;)을 붙이지 않아요. ; 를 지워 주세요.');
        if (body.length && body[0].t === 'p' && body[0].v === '=') fail('#define 에는 = 를 쓰지 않아요. 예: #define LED 13');
        macros.set(d[1], body); continue;
      }
      if (dir === 'undef') { macros.delete(m[2].trim()); continue; }
      if (/^(if|ifdef|ifndef|else|elif|endif)$/.test(dir)) fail(UNSUPPORTED + `#${dir} (조건부 컴파일)`);
      fail(`모르는 # 명령이에요: #${dir}. #include 와 #define 만 쓸 수 있어요.`);
    }
    lineStart = false;
    if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      let j = i, v, f = false, u = false;
      if (c === '0' && /[xX]/.test(src[i + 1] || '')) { j = i + 2; while (/[0-9a-fA-F]/.test(src[j] || '')) j++; if (j === i + 2) fail('0x 뒤에 숫자가 없어요.'); v = parseInt(src.slice(i + 2, j), 16); }
      else if (c === '0' && /[bB]/.test(src[i + 1] || '') && /[01]/.test(src[i + 2] || '')) { j = i + 2; while (/[01]/.test(src[j] || '')) j++; v = parseInt(src.slice(i + 2, j), 2); }
      else {
        while (/[0-9]/.test(src[j] || '')) j++;
        if (src[j] === '.' ) { f = true; j++; while (/[0-9]/.test(src[j] || '')) j++; }
        if (/[eE]/.test(src[j] || '') && /[-+0-9]/.test(src[j + 1] || '')) { f = true; j += 2; while (/[0-9]/.test(src[j] || '')) j++; }
        v = Number(src.slice(i, j));
        if (src[j] === 'f' || src[j] === 'F') { f = true; j++; }
      }
      while (/[uUlL]/.test(src[j] || '')) { if (/[uU]/.test(src[j])) u = true; j++; }
      if (j < n && isIdChar(src[j])) fail(`숫자 바로 뒤에 글자가 붙어 있어요: '${src.slice(i, j + 1)}…'. 이름은 숫자로 시작할 수 없어요.`);
      toks.push({ t: 'num', v, f, u, line }); i = j; continue;
    }
    if (isIdStart(c)) {
      let j = i + 1; while (j < n && isIdChar(src[j])) j++;
      const w = src.slice(i, j); i = j;
      if (macros.has(w)) { for (const t of macros.get(w)) toks.push({ ...t, line }); continue; }
      if (Object.hasOwn(WORD_OPS, w)) { toks.push({ t: 'p', v: WORD_OPS[w], line }); continue; }
      toks.push({ t: 'id', v: w, line }); continue;
    }
    if (c === '"') {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= n || src[j] === '\n') fail('큰따옴표(")가 닫히지 않았어요. 글자 끝에 " 를 넣어 주세요.');
        if (src[j] === '"') break;
        if (src[j] === '\\') { const e = src[j + 1]; s += Object.hasOwn(ESC, e) ? ESC[e] : e; j += 2; } else s += src[j++];
      }
      toks.push({ t: 'str', v: s, line }); i = j + 1; continue;
    }
    if (c === "'") {
      let j = i + 1, s = '';
      while (j < n && src[j] !== "'" && src[j] !== '\n') { if (src[j] === '\\') { const e = src[j + 1]; s += Object.hasOwn(ESC, e) ? ESC[e] : e; j += 2; } else s += src[j++]; }
      if (src[j] !== "'") fail("작은따옴표(')가 닫히지 않았어요.");
      if ([...s].length !== 1) fail("작은따옴표 ' ' 안에는 글자 하나만 넣어요. 여러 글자는 큰따옴표 \" \" 를 써요.");
      toks.push({ t: 'chr', v: s.codePointAt(0), line }); i = j + 1; continue;
    }
    const p3 = src.substr(i, 3), p2 = src.substr(i, 2);
    if (P3.includes(p3)) { toks.push({ t: 'p', v: p3, line }); i += 3; continue; }
    if (P2.includes(p2)) { toks.push({ t: 'p', v: p2, line }); i += 2; continue; }
    if (P1.includes(c)) { toks.push({ t: 'p', v: c, line }); i++; continue; }
    if ('“”‘’'.includes(c)) fail(`둥근 따옴표(${c})는 쓸 수 없어요. 키보드의 곧은 따옴표(" 또는 ')로 바꿔 주세요.`);
    fail(`코드에 쓸 수 없는 글자예요: '${c}'`);
  }
  toks.push({ t: 'eof', v: '', line });
  return toks;
}
