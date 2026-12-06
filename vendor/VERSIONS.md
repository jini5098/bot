# vendor/ — 로봇뚝딱이 쓰는 외부 라이브러리

`index.html`의 import map과 `<script>`가 아래 경로를 그대로 찾습니다. **경로와 파일 이름을 바꾸면 앱이 뜨지 않습니다.**

| 경로 | 패키지·버전 | 출처 | 라이선스 |
|---|---|---|---|
| `blockly/blockly_compressed.js`, `blocks_compressed.js`, `ko.js`, `media/` | blockly 13.5.0 | npm `blockly@13.5.0` (`msg/ko.js`, `media/*`) | Apache-2.0 |
| `three/three.module.js`, `three.core.js` | three 0.180.0 | npm `three@0.180.0` (`build/`) | MIT |
| `three/addons/controls/OrbitControls.js`, `controls/TransformControls.js`, `geometries/RoundedBoxGeometry.js`, `utils/BufferGeometryUtils.js` | three 0.180.0 | 같은 패키지의 `examples/jsm/` | MIT |
| `rapier/rapier.mjs` | @dimforge/rapier3d-compat 0.21.0 | npm (`dist/rapier.mjs`, wasm 내장) | Apache-2.0 |
| `csg/three-mesh-bvh.js` | three-mesh-bvh 0.10.0 | npm `build/index.module.js` | MIT |
| `csg/three-bvh-csg.js` | three-bvh-csg 0.0.19 | npm `build/index.module.js` | MIT |

## 버전을 고른 이유

- **three 0.180.0** — `src/modules/workspace/gizmo.js`가 `TransformControls.getHelper()`(r169+)를 쓰고, `src/core/viewport.js`가 `THREE.PCFSoftShadowMap`을 씁니다. 이 그림자 종류는 r187에서 빠져 경고와 함께 PCF로 대체되므로, 코드가 의도한 부드러운 그림자가 그대로 나오는 마지막 계열인 0.180을 넣었습니다. `three-bvh-csg@0.0.19`가 요구하는 `three >= 0.179`도 만족합니다.
- **blockly 13.5.0** — `Blockly.serialization`, `Blockly.Themes.Classic`, `fieldRegistry`, `zelos` 렌더러를 모두 제공합니다. 한국어 블록 이름은 `msg/ko.js`를 그대로 `blockly/ko.js`로 넣었습니다.
- **three-mesh-bvh 0.10.0 + three-bvh-csg 0.0.19** — 서로 맞는 짝(0.0.19가 `three-mesh-bvh >= 0.9.11` 요구)이고, 둘 다 ESM 빌드(`build/index.module.js`)를 `csg/`에 그대로 둡니다.

> npm 패키지 파일을 그대로 넣었고, 바꾼 것은 파일 끝의 `//# sourceMappingURL=` 주석 한 줄씩(맵 파일을 저장소에 넣지 않으므로)뿐입니다. 기능은 원본과 같습니다.

## 다시 받는 명령

```bash
cd vendor
B=https://cdn.jsdelivr.net/npm/blockly@13.5.0
T=https://cdn.jsdelivr.net/npm/three@0.180.0
R=https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.21.0
curl -fsS -o blockly/blockly_compressed.js "$B/blockly_compressed.js"
curl -fsS -o blockly/blocks_compressed.js "$B/blocks_compressed.js"
curl -fsS -o blockly/ko.js "$B/msg/ko.js"
mkdir -p blockly/media
for f in 1x1.gif click.mp3 delete.mp3 delete-icon.svg disconnect.mp3 drop.mp3 \
         dropdown-arrow.svg foldout-icon.svg handclosed.cur handdelete.cur handopen.cur \
         pilcrow.png quote0.png quote1.png resize-handle.svg sprites.svg; do
  curl -fsS -o "blockly/media/$f" "$B/media/$f"
done
curl -fsS -o three/three.module.js "$T/build/three.module.js"
curl -fsS -o three/three.core.js "$T/build/three.core.js"
mkdir -p three/addons/{controls,geometries,utils}
curl -fsS -o three/addons/controls/OrbitControls.js "$T/examples/jsm/controls/OrbitControls.js"
curl -fsS -o three/addons/controls/TransformControls.js "$T/examples/jsm/controls/TransformControls.js"
curl -fsS -o three/addons/geometries/RoundedBoxGeometry.js "$T/examples/jsm/geometries/RoundedBoxGeometry.js"
curl -fsS -o three/addons/utils/BufferGeometryUtils.js "$T/examples/jsm/utils/BufferGeometryUtils.js"
curl -fsS -o rapier/rapier.mjs "$R/dist/rapier.mjs"
curl -fsS -o csg/three-mesh-bvh.js https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.10.0/build/index.module.js
curl -fsS -o csg/three-bvh-csg.js https://cdn.jsdelivr.net/npm/three-bvh-csg@0.0.19/build/index.module.js
```
