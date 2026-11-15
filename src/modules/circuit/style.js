// 회로 화면의 모양(CSS). 단색 + 옅은 그림자만 쓴다.
export const CSS = `
.circuit-root{position:absolute;inset:0;display:flex;background:var(--paper)}
.circuit-main{flex:1;min-width:0;position:relative;overflow:hidden;background:var(--paper-2)}
.circuit-svg{width:100%;height:100%;display:block;touch-action:none;user-select:none;cursor:grab;font-family:var(--font)}
.circuit-svg.panning{cursor:grabbing}
.circuit-svg.wiring{cursor:crosshair}
.circuit-svg text{pointer-events:none}
.circuit-body{cursor:move}
.circuit-locked .circuit-body{cursor:default}
.circuit-locked .circuit-press{cursor:pointer}
.circuit-shadow{fill:rgba(43,42,40,.16)}
.circuit-name{font-size:12.5px;font-weight:700}
.circuit-pinlabel{font-size:9.5px;font-weight:600}
.circuit-netlabel{font-size:9px;font-weight:700;fill:var(--sub);stroke:var(--paper-2);stroke-width:3px;paint-order:stroke}
.circuit-note{font-size:10px;font-weight:600;fill:var(--sub)}
.circuit-notebox{fill:var(--paper);stroke:var(--line);stroke-width:1.5}
.circuit-note.warn{fill:#9a6b08}
.circuit-notebox.warn{fill:#fbf1d6;stroke:var(--warn)}
.circuit-value{font-size:11px;font-weight:700;fill:var(--accent)}
.circuit-lcd{font-family:var(--mono);font-size:8px;fill:#2b3a1c;white-space:pre}
.circuit-pin{cursor:pointer}
.circuit-locked .circuit-pin{cursor:default}
.circuit-wirehit{fill:none;stroke:transparent;stroke-width:14;cursor:pointer}
.circuit-locked .circuit-wirehit{cursor:default}
.circuit-wire{fill:none;stroke-linecap:round;pointer-events:none}
.circuit-halo{fill:none;stroke:var(--paper-2);stroke-linecap:round;pointer-events:none}
.circuit-rubber{fill:none;stroke:var(--accent);stroke-width:3;stroke-dasharray:7 6;stroke-linecap:round;pointer-events:none}
.circuit-via{fill:var(--paper);stroke:var(--accent);stroke-width:2;cursor:move}
.circuit-viaadd{fill:var(--accent-soft);stroke:var(--accent);stroke-width:1.5;stroke-dasharray:3 2;cursor:copy}
.circuit-wirelabel{font-size:11px;font-weight:700;fill:var(--ink);pointer-events:none}
.circuit-wirelabelbox{fill:var(--paper);stroke:var(--line);stroke-width:1.5;pointer-events:none}
.circuit-wirebar button.circuit-mini{font:inherit;font-size:12px;font-weight:700;color:var(--ink);background:var(--paper);border:2px solid var(--line);border-radius:7px 6px 8px 6px;padding:0 7px;height:20px;cursor:pointer}
.circuit-bar{position:absolute;left:10px;top:10px;right:10px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;pointer-events:none}
.circuit-bar > *{pointer-events:auto}
.circuit-bar .circuit-gap{width:8px;pointer-events:none}
.circuit-wirebar{display:flex;gap:5px;align-items:center;background:var(--paper);border:2px solid var(--line);border-radius:var(--radius-s);padding:3px 8px;box-shadow:var(--shadow-s);font-size:13px;font-weight:600}
.circuit-wirebar[hidden]{display:none}
.circuit-swatch{width:20px;height:20px;border-radius:7px 6px 8px 6px;border:2px solid var(--line);cursor:pointer;padding:0}
.circuit-swatch.on{border-color:var(--ink)}
.circuit-swatch.auto{width:auto;padding:0 7px;background:var(--paper);font-size:12px;font-weight:700;color:var(--ink)}
.circuit-chip{position:absolute;left:10px;bottom:10px;max-width:calc(100% - 20px);background:var(--paper);border:2px solid var(--line);border-radius:var(--radius-s);padding:5px 10px;font-size:13px;font-weight:600;box-shadow:var(--shadow-s)}
.circuit-chip[hidden]{display:none}
.circuit-chip.run{border-color:var(--warn)}
.circuit-tip{position:absolute;z-index:4;max-width:300px;background:var(--ink);color:#fff;border-radius:10px 12px 10px 13px;padding:7px 10px;font-size:12.5px;line-height:1.5;box-shadow:var(--shadow);pointer-events:none}
.circuit-tip[hidden]{display:none}
.circuit-tip b{font-size:13px}
.circuit-tip .sub{color:#d9d3c7}
.circuit-tip .good{color:#a8dcb7;font-weight:700}
.circuit-tip .bad{color:#ffc2b3;font-weight:700}
.circuit-side{width:268px;flex:none;border-left:2px solid var(--line);background:var(--paper);display:flex;flex-direction:column;min-height:0}
.circuit-side h3{margin:0;padding:10px 12px 6px;font-size:14px}
.circuit-summary{margin:0 12px 8px;padding:7px 10px;border-radius:11px 9px 12px 10px;font-size:13px;font-weight:700;border:2px solid var(--line);background:var(--paper-2)}
.circuit-summary.ok{border-color:var(--ok);color:#2f7347;background:#e9f4ec}
.circuit-summary.error{border-color:var(--error);color:#a83a25;background:#fbe9e4}
.circuit-summary.warn{border-color:var(--warn);color:#8a5f06;background:#fbf1d6}
.circuit-issues{flex:1;overflow:auto;padding:0 12px 12px;display:flex;flex-direction:column;gap:7px}
.circuit-issue{display:block;width:100%;text-align:left;font:inherit;font-size:12.5px;line-height:1.5;color:var(--ink);background:var(--paper);border:2px solid var(--line);border-left-width:6px;border-radius:9px 11px 10px 12px;padding:6px 9px;cursor:pointer;box-shadow:var(--shadow-s)}
.circuit-issue:hover{background:var(--paper-2)}
.circuit-issue.on{background:var(--accent-soft)}
.circuit-issue.error{border-left-color:var(--error)}
.circuit-issue.warn{border-left-color:var(--warn)}
.circuit-issue.info{border-left-color:var(--accent)}
.circuit-issue .tag{display:block;font-size:11px;font-weight:700;color:var(--sub)}
.circuit-issue.error .tag{color:var(--error)}
.circuit-issue.warn .tag{color:#9a6b08}
.circuit-help{padding:8px 12px 10px;border-top:2px solid var(--line);font-size:12px;color:var(--sub);line-height:1.55}
.circuit-cards{display:flex;flex-direction:column;gap:6px}
.circuit-card{display:block;width:100%;text-align:left;font:inherit;color:var(--ink);background:var(--paper);border:2px solid var(--line);border-radius:11px 9px 12px 10px;padding:6px 9px;cursor:pointer;box-shadow:var(--shadow-s)}
.circuit-card:hover{border-color:var(--accent);background:var(--accent-soft)}
.circuit-card b{display:flex;align-items:center;gap:6px;font-size:13.5px}
.circuit-card .dot{width:10px;height:10px;border-radius:3px;flex:none;border:1.5px solid rgba(43,42,40,.35)}
.circuit-card span.desc{display:block;font-size:11.5px;color:var(--sub);line-height:1.45;margin-top:2px}
.circuit-tipbox{font-size:12px;color:var(--sub);line-height:1.55;margin:0}
.circuit-tipbox.note{margin-top:6px;padding:6px 8px;border:2px dashed var(--line);border-radius:9px}
`;
