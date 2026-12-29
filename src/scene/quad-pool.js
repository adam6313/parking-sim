import * as THREE from 'three';

const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/**
 * 固定數量、循環使用的四邊形，一次畫完。attributes 是每個屬性的分量數，
 * 著色器另外會拿到 corner（四角，0 到 1）
 */
export function createQuadPool({ most, attributes, material }) {
  const geometry = new THREE.BufferGeometry();
  const corners = Array.from({ length: most }, () => CORNERS.flat()).flat();
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corners, 2));
  for (const [name, size] of Object.entries(attributes)) {
    geometry.setAttribute(
      name,
      new THREE.BufferAttribute(new Float32Array(most * CORNERS.length * size), size),
    );
  }
  const index = [];
  for (let i = 0; i < most * 4; i += 4) index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  let next = 0;
  let used = 0;

  return {
    mesh,
    /** values：每個屬性四個角各自的值，或四個角共用一個值。回傳寫在第幾格 */
    write(values, slot = next) {
      for (const [name, value] of Object.entries(values)) {
        const attribute = geometry.attributes[name];
        for (let corner = 0; corner < 4; corner++) {
          attribute.array.set(
            value[corner]?.length ? value[corner] : value,
            (slot * 4 + corner) * attribute.itemSize,
          );
        }
        attribute.needsUpdate = true;
      }
      if (slot === next) {
        next = (next + 1) % most;
        used = Math.max(used, slot + 1);
        geometry.setDrawRange(0, used * 6);
      }
      return slot;
    },
    clear() {
      next = 0;
      used = 0;
      geometry.setDrawRange(0, 0);
    },
  };
}
