import * as THREE from 'three';
import { LAYER, renderer, scene, toWorld } from './renderer.js';

const pmrem = new THREE.PMREMGenerator(renderer);
const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
const camera = new THREE.CubeCamera(0.15, 60, target);
camera.children.forEach((face) => face.layers.enable(LAYER.ceiling));

export function captureEnvironment(x, y, height, reusedTarget) {
  camera.position.copy(toWorld(x, y, height));
  camera.update(renderer, scene);
  return pmrem.fromCubemap(target.texture, reusedTarget);
}

export function applyEnvironment(materials, environment) {
  for (const material of materials) {
    if (material.isMeshStandardMaterial) material.envMap = environment.texture;
  }
}
