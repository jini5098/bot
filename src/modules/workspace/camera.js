// 카메라: WASD 로 걸어 다니고, 마우스 오른쪽으로 둘러보고, 가운데 버튼으로 밀고, 휠로 앞뒤로.
// 방향키와 Space 는 쓰지 않는다(로봇 운전·코드용).
const MIN_Y = 1.2;
const PITCH_MAX = (89 * Math.PI) / 180;

export function makeCamera(app, env) {
  const { THREE, viewport, keys, ui, store, bus } = app;
  viewport.disableDefaultControls();
  const cam = viewport.camera; const dom = viewport.dom;
  cam.rotation.order = 'YXZ';
  const HOME = { pos: [38, 32, 46], target: [0, 4, 0] };
  let yaw = 0, pitch = 0;
  let tween = null;       // {t, dur, p0, p1, y0, y1, pi0, pi1}
  let followFn = null; let followPt = null;
  const followListeners = new Set();
  const tmp = new THREE.Vector3();

  const anglesTo = (from, to) => { const d = tmp.copy(to).sub(from); return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.max(-PITCH_MAX, Math.min(PITCH_MAX, Math.atan2(d.y, Math.hypot(d.x, d.z)))) }; };
  const forward = (out = new THREE.Vector3()) => out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  function apply() {
    if (cam.position.y < MIN_Y) cam.position.y = MIN_Y;
    cam.rotation.set(pitch, yaw, 0, 'YXZ');
  }
  function setLook(pos, target) { cam.position.copy(pos); const a = anglesTo(pos, target); yaw = a.yaw; pitch = a.pitch; apply(); }
  setLook(new THREE.Vector3(...HOME.pos), new THREE.Vector3(...HOME.target));

  function flyTo(pos, target, dur = 0.35) {
    const p1 = pos.clone(); if (p1.y < MIN_Y) p1.y = MIN_Y;
    const a = anglesTo(p1, target);
    let dy = a.yaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    tween = { t: 0, dur, p0: cam.position.clone(), p1, y0: yaw, y1: yaw + dy, pi0: pitch, pi1: a.pitch };
  }
  const stopTween = () => { tween = null; };

  // 보려는 것의 가운데와 크기
  function boundsOf(ids) {
    const box = new THREE.Box3(); const sel = store.selection;
    const list = ids && ids.length ? ids : sel.ids;
    for (const id of list) {
      const o = viewport.partMesh(id) || env.findObject?.(sel.kind, id);
      if (o && o.visible !== false) box.expandByObject(o);
    }
    if (box.isEmpty()) for (const part of Object.values(store.project.parts)) { const m = viewport.partMesh(part.id); if (m && m.visible) box.expandByObject(m); }
    if (box.isEmpty()) box.set(new THREE.Vector3(-6, 0, -6), new THREE.Vector3(6, 8, 6));
    const s = box.getBoundingSphere(new THREE.Sphere());
    return { center: s.center, radius: Math.max(2, s.radius) };
  }
  const fitDist = (r) => Math.max(14, (r / Math.sin((cam.fov * Math.PI) / 360)) * 1.25);

  /** 선택한 것(또는 ids, 없으면 로봇 전체) 쪽으로 다가가서 본다 */
  function focus(ids) {
    const b = boundsOf(ids); const f = forward();
    if (f.y > -0.15) { f.y = -0.35; f.normalize(); }     // 너무 낮은 각도면 살짝 위에서 내려다보게
    flyTo(b.center.clone().addScaledVector(f, -fitDist(b.radius)), b.center);
  }
  function resetView() { flyTo(new THREE.Vector3(...HOME.pos), new THREE.Vector3(...HOME.target)); }
  /** 정해진 쪽에서 보기: 'front'(앞) 'side'(옆) 'top'(위) */
  function view(name) {
    const b = boundsOf(null); const d = fitDist(b.radius) * 1.05; const c = b.center;
    const dir = { front: [0, 0.22, 1], side: [1, 0.22, 0], top: [0, 1, 0.012], back: [0, 0.22, -1] }[name] || [0, 0.22, 1];
    flyTo(c.clone().addScaledVector(new THREE.Vector3(...dir).normalize(), d), c);
  }
  /** fn() → [x,y,z] 를 카메라가 부드럽게 따라간다. null 이면 그만. */
  function follow(fn) {
    followFn = typeof fn === 'function' ? fn : null; followPt = null;
    for (const l of followListeners) l(!!followFn);
    bus.emit('workspace:follow', { on: !!followFn });
  }

  const overlayMode = () => !!app.MODES.find((m) => m.id === ui.mode)?.overlay;
  const modalOpen = () => !!document.querySelector('#modal-root .modal-back');
  const speedScale = () => Math.max(1, cam.position.y / 25);

  viewport.onFrame((dt) => {
    // 따라가기: 목표가 움직인 만큼 카메라도 옮긴다(보는 방향과 떨어진 거리는 그대로)
    if (followFn) {
      let pt = null; try { pt = followFn(); } catch (e) { console.error('[workspace] 따라가기 함수 오류', e); followFn = null; }
      if (pt && Number.isFinite(pt[0])) {
        if (!followPt) followPt = new THREE.Vector3(pt[0], pt[1], pt[2]);
        else {
          const k = 1 - Math.exp(-dt * 9);
          const nx = followPt.x + (pt[0] - followPt.x) * k, ny = followPt.y + (pt[1] - followPt.y) * k, nz = followPt.z + (pt[2] - followPt.z) * k;
          const dx = nx - followPt.x, dy = ny - followPt.y, dz = nz - followPt.z;
          cam.position.x += dx; cam.position.y += dy; cam.position.z += dz;
          if (tween) { tween.p0.x += dx; tween.p0.y += dy; tween.p0.z += dz; tween.p1.x += dx; tween.p1.y += dy; tween.p1.z += dz; }
          followPt.set(nx, ny, nz);
        }
      }
    }
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const e = 1 - Math.pow(1 - tween.t, 3);
      cam.position.lerpVectors(tween.p0, tween.p1, e);
      yaw = tween.y0 + (tween.y1 - tween.y0) * e; pitch = tween.pi0 + (tween.pi1 - tween.pi0) * e;
      if (tween.t >= 1) tween = null;
    }
    // 키보드로 걷기
    if (!overlayMode() && !modalOpen() && !keys.isDown('ControlLeft') && !keys.isDown('ControlRight') && !keys.isDown('MetaLeft') && !keys.isDown('MetaRight') && !keys.isDown('AltLeft') && !keys.isDown('AltRight')) {
      const f = (keys.isDown('KeyW') ? 1 : 0) - (keys.isDown('KeyS') ? 1 : 0);
      const r = (keys.isDown('KeyD') ? 1 : 0) - (keys.isDown('KeyA') ? 1 : 0);
      const u = (keys.isDown('KeyE') ? 1 : 0) - (keys.isDown('KeyQ') ? 1 : 0);
      if (f || r || u) {
        stopTween();
        const fast = keys.isDown('ShiftLeft') || keys.isDown('ShiftRight');
        const sp = (fast ? 130 : 45) * speedScale() * dt;
        const len = Math.hypot(f, r) || 1;
        cam.position.x += ((-Math.sin(yaw) * f + Math.cos(yaw) * r) / len) * sp;
        cam.position.z += ((-Math.cos(yaw) * f - Math.sin(yaw) * r) / len) * sp;
        cam.position.y += u * sp * 0.8;
      }
    }
    apply();
  });

  // 마우스: 오른쪽 = 둘러보기, 가운데 = 옆으로 밀기, 휠 = 앞뒤
  let drag = null;
  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  dom.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  dom.addEventListener('pointerdown', (e) => {
    if (keys.isTyping()) document.activeElement?.blur?.();
    if (e.button !== 2 && e.button !== 1) return;
    drag = { id: e.pointerId, button: e.button, x: e.clientX, y: e.clientY };
    try { dom.setPointerCapture(e.pointerId); } catch (_) { /* 괜찮음 */ }
    stopTween(); e.preventDefault();
  });
  dom.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.button === 2) {
      yaw -= dx * 0.0045; pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch - dy * 0.0045));
    } else {
      const k = 0.06 * speedScale();
      cam.position.x -= Math.cos(yaw) * dx * k; cam.position.z += Math.sin(yaw) * dx * k;
      cam.position.y += dy * k;
    }
    apply();
  });
  const endDrag = (e) => { if (drag && e.pointerId === drag.id) { try { dom.releasePointerCapture(e.pointerId); } catch (_) { /* 괜찮음 */ } drag = null; } };
  dom.addEventListener('pointerup', endDrag); dom.addEventListener('pointercancel', endDrag);
  dom.addEventListener('wheel', (e) => {
    e.preventDefault(); stopTween();
    const unit = e.deltaMode === 1 ? 33 : 1;
    const amt = -e.deltaY * unit * 0.05 * speedScale() * (e.shiftKey ? 3 : 1);
    cam.position.addScaledVector(forward(), Math.max(-60, Math.min(60, amt)));
    apply();
  }, { passive: false });

  return {
    focus, resetView, view, follow, flyTo, setLook,
    get following() { return !!followFn; },
    onFollowChange(fn) { followListeners.add(fn); },
    get yaw() { return yaw; }, get pitch() { return pitch; },
  };
}
