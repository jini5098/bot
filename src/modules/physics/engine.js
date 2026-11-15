// 실행 엔진: Rapier 로 로봇을 굴리거나(물리 켜짐), 간단한 계산으로 움직인다(물리 꺼짐).
// 내부 단위는 m·kg·초. 화면·프로젝트 단위는 cm·g.
import * as THREE from 'three';
import { buildModel, wheelSign, driveWheels } from './model.js';
import { cylRadius } from './query.js';

const CM = 0.01;            // cm → m
const SUB = 4;              // 한 걸음(1/60초)을 몇 번에 나눠 계산하나
const RSIGN = 1;            // Rapier 회전 관절 각도의 부호(+ = 축 기준 자식이 + 방향으로 돎). 시험으로 확인함
const ACCEL_TIME = 0.2;     // 바퀴가 최고 속도에 닿는 시간(초)
const SERVO_DPS = 300;      // 서보 속도(도/초, 서보 각도 0~180 기준)
const GROUP_WORLD = (0x0001 << 16) | 0xffff;
const GROUP_ROBOT = (0x0002 << 16) | 0xfffd;   // 로봇끼리는 부딪히지 않는다(조립이 겹쳐도 터지지 않게)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createEngine(app, hooks = {}) {
  const { store, viewport, kinematics, keys, ui } = app;
  let RAPIER = null;
  let run = null;
  const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _e = new THREE.Euler();

  function maxRpmOf(p, j) { const c = j.motorComp && p.components[j.motorComp]; const v = Number(c?.props?.maxRpm); return v > 0 ? v : 150; }
  function isServo(p, j) { const c = j.motorComp && p.components[j.motorComp]; return !!c && c.type === 'servo'; }

  // ---- 관절마다의 모터 상태 (두 방식이 같이 쓴다) ----
  function makeMotors(p, model) {
    const motors = new Map();
    for (const mj of model.joints) {
      const j = mj.joint;
      const lo = j.type === 'wheel' ? -Infinity : Number.isFinite(j.min) ? j.min : (j.type === 'hinge' ? -90 : 0);
      const hi = j.type === 'wheel' ? Infinity : Number.isFinite(j.max) ? j.max : (j.type === 'hinge' ? 90 : 5);
      motors.set(j.id, {
        mj, j, type: j.type, cmd: null,
        sign: wheelSign(j),                               // 속도 명령 +1 이 관절 축 기준 어느 방향인가
        maxVel: maxRpmOf(p, j) * Math.PI * 2 / 60,        // rad/s (슬라이더는 아래에서 따로)
        cur: 0,                                           // 지금 속도 명령(부드럽게 따라감) −1~1
        lo: Math.min(lo, hi), hi: Math.max(lo, hi),
        servo: isServo(p, j),
        pos: clamp(0, Math.min(lo, hi), Math.max(lo, hi)),   // 위치 목표(관절 값: 도 또는 cm)
        value: 0,                                         // (물리 끄기) 지금 관절 값
      });
    }
    return motors;
  }
  // 명령을 한 걸음만큼 따라가게 한다. → 'vel' | 'pos' | 'free'
  function advanceMotor(m, h) {
    const c = m.cmd;
    if (c && c.type === 'velocity') {
      const t = clamp(Number(c.value) || 0, -1, 1);
      m.cur += clamp(t - m.cur, -h / ACCEL_TIME, h / ACCEL_TIME);
      return 'vel';
    }
    m.cur = 0;
    if (m.type === 'wheel') return 'free';
    if (c && c.type === 'position') {
      const a = clamp(Number(c.value) || 0, 0, 180);
      const goal = clamp(kinematics.servoToJoint({ min: m.lo, max: m.hi }, m.j.reverse ? 180 - a : a), m.lo, m.hi);
      const rate = Math.abs(m.hi - m.lo) / 180 * SERVO_DPS * h;
      m.pos += clamp(goal - m.pos, -rate, rate);
      return 'pos';
    }
    if (c && c.type === 'off') return 'free';
    return m.servo ? 'pos' : 'free';     // 명령이 없는 서보는 처음 자리를 지킨다
  }

  // ================= Rapier 방식 =================
  function vec(a, s = CM) { return { x: a[0] * s, y: a[1] * s, z: a[2] * s }; }
  function quat(a) { return { x: a[0], y: a[1], z: a[2], w: a[3] }; }
  function colliderOf(sh) {
    let d = null;
    if (sh.kind === 'box') d = RAPIER.ColliderDesc.cuboid(sh.half[0] * CM, sh.half[1] * CM, sh.half[2] * CM);
    else if (sh.kind === 'ball') d = RAPIER.ColliderDesc.ball(sh.r * CM);
    else if (sh.kind === 'cyl') d = RAPIER.ColliderDesc.cylinder(sh.hh * CM, sh.r * CM);
    else if (sh.kind === 'capsule') d = RAPIER.ColliderDesc.capsule(sh.hh * CM, sh.r * CM);
    else {
      const f = new Float32Array(sh.pts.length * 3); sh.pts.forEach((p, i) => { f[i * 3] = p[0] * CM; f[i * 3 + 1] = p[1] * CM; f[i * 3 + 2] = p[2] * CM; });
      try { d = RAPIER.ColliderDesc.convexHull(f); } catch (e) { d = null; }
      if (!d) {   // 납작하거나 점이 모자란 모양: 감싸는 상자로
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const p of sh.pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
        d = RAPIER.ColliderDesc.cuboid(Math.max(0.1, (hi[0] - lo[0]) / 2) * CM, Math.max(0.1, (hi[1] - lo[1]) / 2) * CM, Math.max(0.1, (hi[2] - lo[2]) / 2) * CM)
          .setTranslation((lo[0] + hi[0]) / 2 * CM, (lo[1] + hi[1]) / 2 * CM, (lo[2] + hi[2]) / 2 * CM);
        return d;
      }
      return d;
    }
    return d.setTranslation(sh.pos[0] * CM, sh.pos[1] * CM, sh.pos[2] * CM).setRotation(quat(sh.quat));
  }
  function obstacleCollider(ob) {
    const [w, h, d] = ob.size.map((x) => Math.max(0.2, Math.abs(x)));
    if (ob.type === 'cylinder') return RAPIER.ColliderDesc.cylinder(h / 2 * CM, cylRadius(ob.size) * CM);
    if (ob.type === 'ramp') {
      const hx = w / 2 * CM, hy = h / 2 * CM, hz = d / 2 * CM;
      const pts = new Float32Array([-hx, -hy, -hz, hx, -hy, -hz, -hx, -hy, hz, hx, -hy, hz, -hx, hy, -hz, hx, hy, -hz]);
      const c = RAPIER.ColliderDesc.convexHull(pts); if (c) return c;
    }
    return RAPIER.ColliderDesc.cuboid(w / 2 * CM, h / 2 * CM, d / 2 * CM);
  }
  function obstacleVolume(ob) { const [w, h, d] = ob.size.map(Math.abs); return ob.type === 'ramp' ? w * h * d / 2 : ob.type === 'cylinder' ? Math.PI * cylRadius(ob.size) ** 2 * h : w * h * d; }

  function startRapier(p, model, r) {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = app.runtime.H / SUB;
    world.lengthUnit = 0.1;            // 물체가 10cm 안팎이라서 허용 오차도 그만큼 작게
    world.numSolverIterations = 8;
    r.world = world;
    const Rule = RAPIER.CoefficientCombineRule;
    // 바닥
    const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0).setFriction(1.0).setRestitution(0).setCollisionGroups(GROUP_WORLD), ground);
    // 장애물
    r.obstacleBodies = [];
    for (const ob of Object.values(p.world.obstacles || {})) {
      const desc = (ob.movable ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed()).setTranslation(ob.pos[0] * CM, ob.pos[1] * CM, ob.pos[2] * CM).setRotation(quat(ob.quat || [0, 0, 0, 1]));
      const body = world.createRigidBody(desc);
      const col = obstacleCollider(ob).setFriction(ob.type === 'ramp' ? 1.0 : 0.2)   /* 상자·벽은 미끄럽게: 바퀴가 옆면을 타고 올라가 뒤집히지 않게. 경사로만 잘 붙는다 */.setRestitution(0).setCollisionGroups(GROUP_WORLD);
      if (ob.movable) { col.setMass(Math.max(0.01, obstacleVolume(ob) * 0.15 / 1000)); body.setLinearDamping(0.2); body.setAngularDamping(0.4); }
      world.createCollider(col, body);
      if (ob.movable) r.obstacleBodies.push({ id: ob.id, body });
    }
    // 로봇
    const wheelBodies = new Set(model.wheelJoints.map((w) => w.joint.bodyB));
    r.bodies = new Map();   // group → RigidBody
    for (const g of model.groups) {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, r.dy * CM, 0).setCanSleep(false).setAngularDamping(0.05));
      for (const sh of g.shapes) {
        const col = colliderOf(sh).setMass(sh.mass / 1000).setRestitution(0).setCollisionGroups(GROUP_ROBOT);
        if (wheelBodies.has(sh.bodyId)) col.setFriction(1.2).setFrictionCombineRule(Rule.Multiply);   // 바닥(1.0)·경사로와는 1.2, 상자·벽(0.2)과는 0.24
        else col.setFriction(sh.kind === 'ball' || sh.kind === 'capsule' ? 0.02 : 0.25).setFrictionCombineRule(Rule.Min);     // 몸통이 바닥에 끌려도 잘 미끄러지게, 받침 공은 거의 안 걸리게
        world.createCollider(col, body);
      }
      if (!g.shapes.length) {   // 물체가 없는 몸체: 관절 자리에 아주 작은 공
        const mj = model.joints.find((x) => x.b === g || x.a === g); const a = mj ? mj.anchor : [0, 1, 0];
        world.createCollider(RAPIER.ColliderDesc.ball(0.003).setTranslation(a[0] * CM, a[1] * CM, a[2] * CM).setMass(0.005).setCollisionGroups(GROUP_ROBOT), body);
      }
      r.bodies.set(g, body);
    }
    const nDrive = Math.max(1, model.wheelJoints.filter((w) => w.joint.motorComp || w.joint.drive).length || model.wheelJoints.length);
    const totalKg = Math.max(0.02, model.totalMass / 1000);
    for (const m of r.motors.values()) {
      const mj = m.mj; const A = vec(mj.anchor); const X = { x: mj.axis[0], y: mj.axis[1], z: mj.axis[2] };
      const data = m.type === 'slider' ? RAPIER.JointData.prismatic(A, A, X) : RAPIER.JointData.revolute(A, A, X);
      const joint = world.createImpulseJoint(data, r.bodies.get(mj.a), r.bodies.get(mj.b), true);
      joint.setContactsEnabled(false);
      if (m.type === 'hinge') joint.setLimits(...[m.lo, m.hi].map((d) => RSIGN * THREE.MathUtils.degToRad(d)).sort((a, b) => a - b));
      if (m.type === 'slider') joint.setLimits(m.lo * CM, m.hi * CM);
      m.rj = joint;
      // 바퀴 모터의 힘: 로봇 전체를 6 m/s² 로 밀 수 있을 만큼 (가벼운 로봇은 약하게, 무거운 로봇은 세게)
      m.tauMax = totalKg * 6 * (mj.radius * CM) / nDrive;
    }
  }
  function applyMotorRapier(m, kind) {
    const jt = m.rj; if (!jt) return;
    if (kind === 'vel') {
      if (m.type === 'slider') { jt.configureMotorVelocity(m.cur * (m.j.reverse ? -1 : 1) * 0.1, 1e4); jt.setMotorMaxForce(50); }
      else { jt.configureMotorVelocity(RSIGN * m.sign * m.cur * m.maxVel, 1e4); jt.setMotorMaxForce(m.type === 'wheel' ? m.tauMax : 5); }
    } else if (kind === 'pos') {
      jt.configureMotorPosition(m.type === 'slider' ? m.pos * CM : RSIGN * THREE.MathUtils.degToRad(m.pos), 40000, 400);
      jt.setMotorMaxForce(1e6);
    } else {   // 자유롭게 돈다(아주 약한 마찰만)
      jt.configureMotorVelocity(0, 1e4); jt.setMotorMaxForce(m.type === 'wheel' ? m.tauMax * 0.01 : 1e-5);
    }
  }
  function stepRapier(r, h) {
    for (const m of r.motors.values()) applyMotorRapier(m, advanceMotor(m, h));
    for (let i = 0; i < SUB; i++) r.world.step();
    const baseBody = r.bodies.get(r.model.baseGroup);
    const bt = baseBody.translation();
    if (!Number.isFinite(bt.x + bt.y + bt.z) || Math.abs(bt.x) + Math.abs(bt.y) + Math.abs(bt.z) > 500) {   // 계산이 터졌다
      r.dead = true; hooks.onBroken?.(); return;
    }
    for (const [g, body] of r.bodies) {
      const t = body.translation(), q = body.rotation();
      const pos = [t.x / CM, t.y / CM, t.z / CM], qq = [q.x, q.y, q.z, q.w];
      for (const id of g.bodies) viewport.setBodyPose(id, pos, qq);
      g.pose = { pos, quat: qq };
    }
    for (const ob of r.obstacleBodies) {
      const t = ob.body.translation(), q = ob.body.rotation();
      const pose = { pos: [t.x / CM, t.y / CM, t.z / CM], quat: [q.x, q.y, q.z, q.w] };
      r.obstaclePose.set(ob.id, pose); hooks.onObstaclePose?.(ob.id, pose.pos, pose.quat);
    }
    for (const [g, body] of r.bodies) { const lv = body.linvel(), av = body.angvel(); updateTilt(r, g, [lv.x, lv.y, lv.z], [av.x, av.y, av.z], h); }
  }

  // ================= 물리 끄기(간단한 계산) =================
  function startKinematic(p, model, r) {
    r.yaw = 0; r.p0 = null;
    const ws = model.wheelJoints.filter((w) => Math.abs(w.axis[0]) > 0.5);
    r.driveSet = ws;
    let xc = 0, zc = 0; for (const w of ws) { xc += w.center[0]; zc += w.center[2]; }
    if (ws.length) { xc /= ws.length; zc /= ws.length; }
    r.ref = [xc, 0, zc];              // 로봇 좌표에서 "바퀴 축의 가운데" (여기를 중심으로 돈다)
    r.refWorld = [xc, 0, zc];
    r.values = {};
    applyKinematic(r);
  }
  function applyKinematic(r) {
    _q.setFromAxisAngle(_v.set(0, 1, 0), r.yaw);
    const off = new THREE.Vector3(r.ref[0], 0, r.ref[2]).applyQuaternion(_q);
    const root = { pos: [r.refWorld[0] - off.x, r.dy, r.refWorld[2] - off.z], quat: _q.toArray() };
    const poses = kinematics.fk(store.project, r.values, root);
    for (const [id, pose] of poses) viewport.setBodyPose(id, pose.pos, pose.quat);
    for (const g of r.model.groups) g.pose = poses.get(g.bodies[0]) || root;
  }
  function stepKinematic(r, h) {
    const powered = [];
    for (const m of r.motors.values()) {
      const kind = advanceMotor(m, h);
      if (m.type === 'wheel') { m.kind = kind; if (kind === 'vel' && r.driveSet.includes(m.mj)) powered.push(m); }
      else if (kind === 'pos') m.value = m.pos;
      else if (kind === 'vel') m.value = clamp(m.value + m.cur * (m.j.reverse ? -1 : 1) * (m.type === 'slider' ? 10 : THREE.MathUtils.radToDeg(m.maxVel)) * h, m.lo, m.hi);
      if (m.type !== 'wheel') r.values[m.j.id] = m.value;
    }
    // 바퀴 속도 → 몸통의 앞으로 가는 속도 v(cm/s)와 도는 속도 w(rad/s).  v_i = v − w·(x_i − x가운데)
    let v = 0, w = 0;
    if (powered.length) {
      const sp = powered.map((m) => (m.j.reverse ? -1 : 1) * m.cur * m.maxVel * m.mj.radius);
      v = sp.reduce((a, b) => a + b, 0) / sp.length;
      let suv = 0, suu = 0, um = 0; for (const m of powered) um += m.mj.center[0]; um /= powered.length;
      powered.forEach((m, i) => { const u = m.mj.center[0] - um; suv += u * (sp[i] - v); suu += u * u; });
      if (suu > 1e-6) w = -suv / suu;
      v += w * (um - r.ref[0]);   // 기준점(r.ref)에서의 속도로 옮김
    }
    r.yaw += w * h;
    const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
    r.refWorld[0] += fx * v * h; r.refWorld[2] += fz * v * h;
    for (const m of r.motors.values()) {
      if (m.type !== 'wheel') continue;
      const sx = m.mj.axis[0] < 0 ? -1 : 1;
      let omega;   // 관절 축 기준 각속도(rad/s)
      if (m.kind === 'vel') omega = m.sign * m.cur * m.maxVel;
      else omega = r.driveSet.includes(m.mj) ? sx * (v - w * (m.mj.center[0] - r.ref[0])) / m.mj.radius : 0;   // 힘이 없는 바퀴는 따라서 굴러간다
      m.value += THREE.MathUtils.radToDeg(omega * h);
      r.values[m.j.id] = m.value;
    }
    applyKinematic(r);
    for (const g of r.model.groups) updateTilt(r, g, [fx * v * CM, 0, fz * v * CM], [0, w, 0], h);
  }

  // ---- 기울기 ----
  function updateTilt(r, g, linvel, angvel, h) {
    const t = g.tilt || (g.tilt = { lin: linvel, acc: [0, 9.81, 0], ang: [0, 0, 0] });
    const a = [(linvel[0] - t.lin[0]) / h, (linvel[1] - t.lin[1]) / h + 9.81, (linvel[2] - t.lin[2]) / h];
    for (let k = 0; k < 3; k++) t.acc[k] += (a[k] - t.acc[k]) * 0.3;   // 살짝 부드럽게
    t.lin = linvel; t.ang = angvel;
  }
  function bodyTilt(bodyId) {
    const flat = { pitch: 0, roll: 0, yaw: 0, gyro: [0, 0, 0], accel: [0, 1, 0] };
    if (!run) return flat;
    const g = run.model.groupOf[bodyId] || run.model.baseGroup; if (!g?.pose) return flat;
    const q = _q.fromArray(g.pose.quat);
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q), l = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const inv = q.clone().invert();
    const t = g.tilt || { acc: [0, 9.81, 0], ang: [0, 0, 0] };
    const gy = new THREE.Vector3().fromArray(t.ang).applyQuaternion(inv), ac = new THREE.Vector3().fromArray(t.acc).applyQuaternion(inv);
    const deg = THREE.MathUtils.radToDeg, r3 = (x) => Math.round(x * 1000) / 1000;
    return {
      pitch: r3(deg(Math.asin(clamp(f.y, -1, 1)))),                 // 앞이 들리면 +
      roll: r3(deg(Math.asin(clamp(l.y, -1, 1)))),                  // 왼쪽이 들리면 +
      yaw: r3(deg(Math.atan2(f.x, f.z))),                           // 왼쪽으로 돌면 +
      gyro: [r3(deg(gy.x)), r3(deg(gy.y)), r3(deg(gy.z))],
      accel: [r3(ac.x / 9.81), r3(ac.y / 9.81), r3(ac.z / 9.81)],
    };
  }

  // ---- 직접 운전 ----
  function directKeys(r) {
    const f = (keys.isDown('ArrowUp') ? 1 : 0) - (keys.isDown('ArrowDown') ? 1 : 0);
    const t = (keys.isDown('ArrowLeft') ? 1 : 0) - (keys.isDown('ArrowRight') ? 1 : 0);
    const L = clamp(f - t, -1, 1), R = clamp(f + t, -1, 1);
    for (const id of r.drive.left) setMotor(id, { type: 'velocity', value: L });
    for (const id of r.drive.right) setMotor(id, { type: 'velocity', value: R });
  }

  function setMotor(jointId, cmd) {
    if (!run) return;
    const m = run.motors.get(jointId); if (!m || !cmd) return;
    m.cmd = { type: cmd.type, value: cmd.value };
  }

  return {
    setRapier(R) { RAPIER = R; },
    get running() { return !!run; },
    isKinematic() { return run ? run.mode === 'kin' : !(RAPIER && store.project.world.physics !== false); },
    start({ direct } = {}) {
      const p = store.project;
      const model = buildModel(app, p);
      const r = { direct: !!direct, model, motors: makeMotors(p, model), dy: -model.minY, obstaclePose: new Map(), drive: driveWheels(p), fallT: 0, fallen: false, dead: false, time: 0 };
      const wantPhysics = p.world.physics !== false;
      r.mode = wantPhysics && RAPIER ? 'rapier' : 'kin';
      r.waiting = wantPhysics && !RAPIER;
      run = r;
      try {
        if (r.mode === 'rapier') startRapier(p, model, r); else startKinematic(p, model, r);
      } catch (e) {
        console.error('[physics] 물리 세계를 만들지 못해서 간단한 방식으로 움직여요', e);
        try { r.world?.free(); } catch (_) { /* 무시 */ }
        r.world = null; r.mode = 'kin'; startKinematic(p, model, r);
      }
      if (r.mode === 'rapier') for (const [g, body] of r.bodies) { for (const id of g.bodies) viewport.setBodyPose(id, [0, r.dy, 0], [0, 0, 0, 1]); g.pose = { pos: [0, r.dy, 0], quat: [0, 0, 0, 1] }; }
      return r;
    },
    step(h) {
      const r = run; if (!r || r.dead) return;
      r.time += h;
      if (r.direct) directKeys(r);
      if (r.mode === 'rapier') stepRapier(r, h); else stepKinematic(r, h);
      // 넘어짐 확인
      const bp = r.model.baseGroup.pose;
      if (bp && !r.fallen && r.model.baseGroup.shapes.length) {
        const up = _v.set(0, 1, 0).applyQuaternion(_q.fromArray(bp.quat)).y;
        r.fallT = up < 0.35 ? r.fallT + h : 0;
        if (r.fallT > 0.6) { r.fallen = true; hooks.onFallen?.(); }
      }
    },
    stop() {
      const r = run; run = null; if (!r) return;
      try { r.world?.free(); } catch (e) { console.error(e); }
      hooks.onStop?.();
    },
    setMotor, bodyTilt,
    /** 실행 중 움직인 장애물의 자세 (없으면 null) */
    obstaclePose(id) { return run?.obstaclePose.get(id) || null; },
    /** 지금 로봇(몸통)의 자세 {pos, quat} — 조립 자세에서 움직인 양 */
    basePose() { return run?.model.baseGroup.pose || null; },
    /** 시험·디버그용 */
    debug() { return run; },
  };
}
