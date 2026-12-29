import * as THREE from 'three';

/** 每個 mesh 原本的形狀、目前拆開的三角形編號，以及算過的各種缺角樣子 */
const originals = new WeakMap();

/**
 * 從 root 切出整個落在某個範圍的零件，掛到 parent 底下。isInside 收到的是 space 座標裡的頂點。
 * 切好先不拆開（少畫很多次），要動的時候再 setApart(true)
 */
export function cutPart(root, { space, parent, isInside }) {
  root.updateWorldMatrix(true, true);
  const toSpace = space.matrixWorld.clone().invert();
  const toParent = parent.matrixWorld.clone().invert();
  const part = new THREE.Group();
  const meshes = [];
  root.traverse((node) => node.isMesh && meshes.push(node));

  const cuts = [];
  for (const mesh of meshes) {
    if (!originals.has(mesh))
      originals.set(mesh, { whole: mesh.geometry, apart: new Set(), variants: new Map() });
    const { whole } = originals.get(mesh);
    const toSpaceFromMesh = toSpace.clone().multiply(mesh.matrixWorld);
    const triangles = trianglesInside(whole, toSpaceFromMesh, isInside);
    if (!triangles.size) continue;
    const piece = mesh.clone();
    piece.geometry = pickTriangles(whole, (triangle) => triangles.has(triangle));
    toParent
      .clone()
      .multiply(mesh.matrixWorld)
      .decompose(piece.position, piece.quaternion, piece.scale);
    part.add(piece);
    cuts.push({ mesh, triangles });
  }
  parent.add(part);
  part.visible = false;

  return {
    part,
    /** 零件的中心，parent 座標 */
    centre: centreOf(part),
    setApart(isApart) {
      if (part.visible === isApart) return;
      part.visible = isApart;
      for (const { mesh, triangles } of cuts) {
        const { apart } = originals.get(mesh);
        if (isApart) apart.add(triangles);
        else apart.delete(triangles);
        mesh.geometry = withoutParts(originals.get(mesh));
      }
    },
  };
}

function withoutParts({ whole, apart, variants }) {
  if (!apart.size) return whole;
  const gone = [...apart];
  const key = gone
    .map((triangles) => idOf(triangles))
    .sort()
    .join();
  if (!variants.has(key)) {
    const isLeft = (triangle) => !gone.some((triangles) => triangles.has(triangle));
    variants.set(key, pickTriangles(whole, isLeft));
  }
  return variants.get(key);
}

const ids = new WeakMap();
let nextId = 0;
function idOf(triangles) {
  if (!ids.has(triangles)) ids.set(triangles, nextId++);
  return ids.get(triangles);
}

function centreOf(part) {
  const bounds = new THREE.Box3();
  const vertex = new THREE.Vector3();
  for (const piece of part.children) {
    piece.updateMatrix();
    const { index, attributes } = piece.geometry;
    for (const i of index.array) {
      bounds.expandByPoint(
        vertex.fromBufferAttribute(attributes.position, i).applyMatrix4(piece.matrix),
      );
    }
  }
  return bounds.getCenter(new THREE.Vector3());
}

function trianglesInside({ attributes: { position }, index }, toSpace, isInside) {
  const vertex = new THREE.Vector3();
  const isVertexInside = Array.from({ length: position.count }, (_, i) =>
    isInside(vertex.fromBufferAttribute(position, i).applyMatrix4(toSpace)),
  );
  const triangles = new Set();
  for (let i = 0; i < index.count; i += 3) {
    if ([0, 1, 2].every((k) => isVertexInside[index.getX(i + k)])) triangles.add(i / 3);
  }
  return triangles;
}

/** 頂點資料共用，只換掉要畫的三角形 */
function pickTriangles({ attributes, index }, isPicked) {
  const picked = [];
  for (let i = 0; i < index.count; i += 3) {
    if (isPicked(i / 3)) picked.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(attributes))
    geometry.setAttribute(name, attribute);
  return geometry.setIndex(picked);
}
