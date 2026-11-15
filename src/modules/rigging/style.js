export const CSS = `
.rigging-step{border:2px solid var(--line);border-radius:11px 13px 10px 14px;background:var(--paper);margin:0 0 8px;box-shadow:var(--shadow-s)}
.rigging-step.on{border-color:var(--accent)}
.rigging-step-head{appearance:none;border:0;background:transparent;width:100%;display:flex;align-items:center;gap:8px;padding:7px 9px;font-weight:700;cursor:pointer;text-align:left;border-radius:10px}
.rigging-step-head:disabled{cursor:not-allowed;color:var(--sub);opacity:.6}
.rigging-step.on > .rigging-step-head{background:var(--accent-soft);color:var(--accent);border-radius:9px 11px 0 0}
.rigging-step-head:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.rigging-num{flex:0 0 22px;height:22px;border-radius:50%;background:var(--paper-2);border:2px solid var(--line);display:inline-flex;align-items:center;justify-content:center;font-size:12px}
.rigging-step.on .rigging-num{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.rigging-step.done .rigging-num{background:var(--ok);border-color:var(--ok);color:#fff}
.rigging-sum{margin-left:auto;font-weight:600;font-size:12px;color:var(--sub);max-width:92px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rigging-step-body{padding:8px 10px 10px}
.rigging-step-body p{margin:0 0 8px;font-size:13px}
.rigging-row{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.rigging-row .btn{flex:1 1 auto}
.rigging-chips{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 8px}
.rigging-chip{background:var(--accent-soft);color:var(--accent);border-radius:8px;padding:1px 8px;font-size:12px;font-weight:700}
.rigging-types{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.rigging-type{appearance:none;border:2px solid var(--line);background:var(--paper);border-radius:10px 12px 9px 13px;padding:6px 4px 7px;cursor:pointer;text-align:center;box-shadow:var(--shadow-s)}
.rigging-type:hover{border-color:var(--accent);background:var(--accent-soft)}
.rigging-type.on{border-color:var(--accent);background:var(--accent-soft)}
.rigging-type b{display:block;font-size:13px}
.rigging-type span{display:block;font-size:11.5px;color:var(--sub);line-height:1.3}
.rigging-type svg{display:block;margin:0 auto 2px}
.rigging-label{font-size:12.5px;color:var(--sub);font-weight:700;margin:8px 0 2px}
.rigging-note{font-size:12.5px;color:var(--sub);margin:4px 0}
.rigging-slide{margin:0 0 8px}
.rigging-slide-top{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:13px;font-weight:700}
.rigging-slide-top button{appearance:none;border:0;background:transparent;font-weight:700;cursor:pointer;padding:0;text-align:left;display:flex;align-items:center;gap:6px}
.rigging-slide input[type=range]{width:100%;accent-color:var(--accent);margin:2px 0 0}
.rigging-dot{display:inline-block;flex:0 0 10px;width:10px;height:10px;border-radius:3px 4px 3px 5px}
.rigging-tree{margin-top:12px;border-top:2px solid var(--line);padding-top:10px}
.rigging-tree h3{margin:0 0 6px;font-size:13px;color:var(--sub)}
.rigging-body{display:flex;align-items:center;gap:6px;padding:3px 4px;border-radius:8px;font-size:13px}
.rigging-body:hover{background:var(--paper-2)}
.rigging-body.on{background:var(--accent-soft)}
.rigging-body .rigging-bname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;cursor:pointer}
.rigging-body .rigging-jtype{font-size:11.5px;color:var(--sub);white-space:nowrap}
.rigging-mini{appearance:none;border:0;background:transparent;cursor:pointer;color:var(--sub);font-size:12px;padding:1px 4px;border-radius:6px;font-weight:700}
.rigging-mini:hover{background:var(--line);color:var(--ink)}
.rigging-branch{color:var(--sub);font-size:11px;flex:0 0 auto}
.rigging-notice{border:2px solid var(--warn);background:var(--paper-2);border-radius:10px 12px 9px 13px;padding:8px 9px;margin:0 0 8px;box-shadow:var(--shadow-s)}
.rigging-notice b{display:block;font-size:13px;margin:0 0 4px}
.rigging-notice p{margin:0 0 6px;font-size:12.5px;line-height:1.45}
.rigging-chain{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:4px 0}
.rigging-arrow{font-weight:700;color:var(--sub)}
.rigging-arrow.bad{color:var(--error)}
.rigging-chip.bad{background:transparent;color:var(--error);border:2px dashed var(--error);padding:0 7px}
`;
