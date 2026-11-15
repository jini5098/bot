// 끌어다 놓을 때 보이는 미리보기(반투명 도형 + 바닥에 깔리는 납작한 자리 표시).
export function buildPreview(app, THREE) {
  let group = null, mesh = null, pad = null, key = '';
  function ensure() {
    if (group) return;
    group = new THREE.Group(); group.name = 'shapes-preview'; group.visible = false;
    mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#6ea8dc', roughness: 0.85, metalness: 0, transparent: true, opacity: 0.6, depthWrite: false }));
    pad = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: '#2b2a28', transparent: true, opacity: 0.16, depthWrite: false }));
    pad.rotation.x = -Math.PI / 2;
    group.add(pad, mesh); app.viewport.helpers.add(group);
  }
  return {
    /** pos: 도형 중심 [x,y,z] */
    show(shape, params, pos, color) {
      ensure();
      const k = shape + JSON.stringify(params);
      if (k !== key) { key = k; mesh.geometry = app.geom.buildGeometry({ type: 'prim', shape, params }); }   // 캐시된 모양을 빌려 쓴다(고치지 않음)
      mesh.material.color.set(color);
      const bb = mesh.geometry.boundingBox; const hx = (bb.max.x - bb.min.x) / 2, hy = (bb.max.y - bb.min.y) / 2, hz = (bb.max.z - bb.min.z) / 2;
      mesh.position.set(pos[0], pos[1], pos[2]);
      pad.position.set(pos[0], pos[1] - hy + 0.06, pos[2]); pad.scale.set(hx + 0.6, hz + 0.6, 1);
      group.visible = true;
    },
    hide() { if (group) group.visible = false; },
    get visible() { return !!group && group.visible; },
  };
}
