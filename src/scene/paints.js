import * as THREE from 'three';
import { DATA, TILED, loadTexture } from '../assets.js';
import { withDamage, withDirt } from '../render/shaders.js';

/** 每台車的漆色 */
const PAINTS = {
  player: [0.8, 0.8, 0.785],
  80: [0.17, 0.18, 0.19],
  82: [0.52, 0.53, 0.54],
  83: [0.78, 0.78, 0.77],
  85: [0.27, 0.004, 0.007],
  87: [0.012, 0.013, 0.015],
  n: [0.075, 0.078, 0.082],
  a: [0.012, 0.03, 0.13],
  m: [0.72, 0.72, 0.71],
};

export const paintOf = (id) => new THREE.Color(...PAINTS[id]);

const [dirt, ripple] = await Promise.all([
  loadTexture('textures/car-dirt', { ...DATA, ...TILED }),
  loadTexture('textures/wall-normal', { ...DATA, ...TILED }),
]);

/** 車身材質套上損傷與髒污。amount 0 到 1 是多髒；燈與會透光的玻璃保持乾淨 */
export function dress(material, damage, amount) {
  withDamage(material, damage);
  const staysClean = !material.isMeshStandardMaterial || material.transparent;
  return staysClean ? material : withDirt(material, { dirt, ripple, amount });
}
