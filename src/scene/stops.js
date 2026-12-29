import * as THREE from 'three';
import { standard } from '../render/materials.js';
import { scene, toWorld } from '../render/renderer.js';
import { createLabel } from './labels.js';

const END_BEVEL = 0.03;
const profile = new THREE.Shape(
  [
    [-0.06, 0],
    [0.06, 0],
    [0.06, 0.03],
    [0.028, 0.1],
    [-0.028, 0.1],
    [-0.06, 0.03],
  ].map(([x, y]) => new THREE.Vector2(x, y)),
);
const material = standard({ color: 0xa3a19f, roughness: 0.7 });
const labelTemplate = createLabel('STOP', {
  width: 0.3,
  height: 0.05,
  background: '#1d5fae',
  color: '#fff',
});
const group = new THREE.Group();
scene.add(group);

export function placeStops(stops) {
  for (const { geometry } of group.children)
    if (geometry !== labelTemplate.geometry) geometry.dispose();
  group.clear();
  group.add(...stops.flatMap((stop) => [createBlock(stop), createStopLabel(stop)]));
}

const centerOf = ({ x0, x1, y0, y1 }) => [(x0 + x1) / 2, (y0 + y1) / 2];

function createBlock(stop) {
  const depth = stop.x1 - stop.x0 - 2 * END_BEVEL;
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth,
    bevelSize: 0.006,
    bevelThickness: END_BEVEL,
  }).translate(0, 0, -depth / 2);
  const block = new THREE.Mesh(geometry, material);
  block.position.copy(toWorld(...centerOf(stop)));
  block.rotation.y = Math.PI / 2;
  block.castShadow = true;
  return block;
}

function createStopLabel(stop) {
  const [x, y] = centerOf(stop);
  const label = labelTemplate.clone();
  label.position.copy(toWorld(x, y + stop.labelFacing * 0.0575, 0.062));
  label.rotation.set(-0.42, stop.labelFacing > 0 ? Math.PI : 0, 0, 'YXZ');
  return label;
}
