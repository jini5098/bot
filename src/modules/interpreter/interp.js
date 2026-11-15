// 해석기 묶음(DOM 없이 동작): 읽기 검사(check)와 실행기(createInterpreter).
import { CodeError } from './lexer.js';
import { parse } from './parser.js';
import { analyze } from './analyze.js';
import { Machine } from './exec.js';

/** 코드를 읽어 AST 와 오류 목록을 만든다. → {ok, errors:[{line,message}], prog} */
export function compile(text) {
  let ast;
  try { ast = parse(text); } catch (e) {
    if (e instanceof CodeError) return { ok: false, errors: [{ line: e.line, message: e.message }], prog: null };
    throw e;
  }
  const { errors, prog } = analyze(ast);
  return { ok: errors.length === 0, errors, prog: errors.length ? null : prog };
}
/** 읽기만 해서 오류 목록을 돌려준다. */
export function check(text) { const r = compile(text); return { ok: r.ok, errors: r.errors }; }

/** 실행기를 만든다. → { load(text) → {ok:true} | {ok:false, errors}, tick(untilMs), stop(), line(지금 줄), clock(ms), done } */
export function createInterpreter({ board, runtime, seed } = {}) {
  const m = new Machine({ board, runtime, seed });
  return {
    load(text) { const r = compile(text); if (!r.ok) return { ok: false, errors: r.errors }; m.load(r.prog); return { ok: true }; },
    tick(untilMs) { m.tick(untilMs); },
    stop() { m.stop(); },
    get line() { return m.line; }, get clock() { return m.clock; }, get done() { return m.done; }, machine: m,
  };
}
