// 바닥, 격자(1cm 가는 선·10cm 굵은 선: 바닥 재질이 그림), 원점 표시, 로봇의 "앞" 화살표. 모두 helpers 안이라 집히지 않는다.
export function makeGround(app) {
  const { THREE, viewport } = app;
  const root = new THREE.Group(); root.name = 'workspace-ground';
  viewport.helpers.add(root);

  // 바닥: 단색, 그림자를 받는다. (격자·바닥 그림과 겹쳐 깜빡이지 않게 아주 조금 아래)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: '#f1ebdf', roughness: 1, metalness: 0, depthWrite: false }));
  floor.renderOrder = -10;   // 가장 먼저 그리고 깊이를 남기지 않는다 → 격자·바닥 그림이 바닥과 겹쳐 깜빡이지 않는다
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.03; floor.receiveShadow = true; floor.name = 'floor';
  root.add(floor);

  // 격자는 바닥 재질 안에서 그린다(1cm 가는 선, 10cm 굵은 선). 멀어져서 칸이 너무 촘촘해지면 저절로 옅어져 사라진다.
  floor.material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wsWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nwsWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 wsWp;
      float wsGrid(vec2 p, float st, float w){ vec2 c = p / st; vec2 g = abs(fract(c - 0.5) - 0.5) / (fwidth(c) * w); return 1.0 - min(min(g.x, g.y), 1.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float wsD = max(fwidth(wsWp.x), fwidth(wsWp.z));
      float wsF = wsGrid(wsWp.xz, 1.0, 1.0) * (1.0 - smoothstep(0.12, 0.4, wsD));
      float wsB = wsGrid(wsWp.xz, 10.0, 1.4) * (1.0 - smoothstep(1.6, 5.0, wsD));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.33, 0.27), max(wsF * 0.22, wsB * 0.5));`);
  };
  // 원점: 가운데 십자와 작은 동그라미
  const mark = new THREE.Group(); mark.position.y = 0.012; root.add(mark);
  const flat = (geo, color) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color })); m.rotation.x = -Math.PI / 2; return m; };
  const ring = flat(new THREE.RingGeometry(0.75, 1.05, 28), '#6b655b'); mark.add(ring);
  const armX = flat(new THREE.PlaneGeometry(5, 0.22), '#c9624c'); mark.add(armX);
  const armZ = flat(new THREE.PlaneGeometry(0.22, 5), '#3f7fd1'); mark.add(armZ);

  // 앞(+Z) 화살표: 막대 + 세모 + 글자판. 로봇에 가리지 않게 조금 떨어뜨려 둔다.
  const arrow = new THREE.Group(); arrow.position.set(0, 0.014, 0); root.add(arrow);
  const shaft = flat(new THREE.PlaneGeometry(1.1, 5), '#3f7fd1'); shaft.position.z = 16.5; arrow.add(shaft);
  const headShape = new THREE.Shape(); headShape.moveTo(-1.9, 0); headShape.lineTo(1.9, 0); headShape.lineTo(0, -3.2); headShape.closePath();   // 눕히면 -y 가 +Z 쪽
  const head = flat(new THREE.ShapeGeometry(headShape), '#3f7fd1'); head.position.z = 19; arrow.add(head);
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const c2 = cv.getContext('2d');
  c2.fillStyle = '#fffdf8'; c2.strokeStyle = '#3f7fd1'; c2.lineWidth = 8;
  const rr = (x, y, w, h, r) => { c2.beginPath(); c2.moveTo(x + r, y); c2.lineTo(x + w - r, y); c2.quadraticCurveTo(x + w, y, x + w, y + r); c2.lineTo(x + w, y + h - r); c2.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c2.lineTo(x + r, y + h); c2.quadraticCurveTo(x, y + h, x, y + h - r); c2.lineTo(x, y + r); c2.quadraticCurveTo(x, y, x + r, y); c2.closePath(); };
  rr(8, 8, 240, 112, 30); c2.fill(); c2.stroke();
  c2.fillStyle = '#2b2a28'; c2.font = '800 64px "Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR","Noto Sans CJK KR",sans-serif'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
  c2.fillText('앞', 128, 68);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  label.rotation.x = -Math.PI / 2; label.position.set(0, 0.004, 24.6); arrow.add(label);
  for (const o of [ring, armX, armZ, shaft, head, label]) o.renderOrder = 3;

  // 바닥은 카메라를 따라다닌다 → 어디를 가도 바닥과 격자가 보인다.
  viewport.onFrame(() => {
    const cam = viewport.camera;
    floor.position.x = Math.round(cam.position.x / 100) * 100; floor.position.z = Math.round(cam.position.z / 100) * 100;
    // 글자판이 카메라 쪽에서 바로 읽히게 돌린다
    label.rotation.z = cam.rotation.y;
  });
  return { root, floor };
}
