import * as THREE from 'three';
import { standard } from '../render/materials.js';
import { scene, toWorld } from '../render/renderer.js';
import { paintOf } from './paints.js';

const MOST = 96;
const PLASTIC = new THREE.Color(0.02, 0.02, 0.022);
const LAMP_GLASS = new THREE.Color(0.75, 0.78, 0.8);

const shards = new THREE.InstancedMesh(
  new THREE.BoxGeometry(1, 1, 1),
  standard({ color: 0xffffff, roughness: 0.3 }),
  MOST,
);
shards.frustumCulled = false;
shards.count = 0;
// 先建立顏色屬性，第一次撞擊時才不用重新編譯著色器
shards.setColorAt(0, PLASTIC);
scene.add(shards);

/** 物理引擎的 z 朝上，three.js 的 y 朝上 */
export function placeLoosePart(object, { position: [x, y, z], rotation: [rx, ry, rz, rw] }) {
  object.position.copy(toWorld(x, y, z));
  object.quaternion.set(rx, rz, -ry, rw);
}

const placed = new THREE.Object3D();
/** parts 見 sim/loose-parts.js */
export function showShards(parts) {
  const small = parts.filter(({ kind }) => kind !== 'mirror');
  shards.count = small.length;
  small.forEach((part, i) => {
    const [length, width, thickness] = part.size;
    placeLoosePart(placed, part);
    placed.scale.set(length, thickness, width);
    placed.updateMatrix();
    shards.setMatrixAt(i, placed.matrix);
    shards.setColorAt(
      i,
      { paint: paintOf(part.from), plastic: PLASTIC, glass: LAMP_GLASS }[part.kind],
    );
  });
  if (!small.length) return;
  shards.instanceMatrix.needsUpdate = true;
  shards.instanceColor.needsUpdate = true;
}
