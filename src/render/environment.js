import * as THREE from 'three';
import { LAYER, renderer, scene } from './renderer.js';

export const CUBE_FACES = 6;

const pmrem = new THREE.PMREMGenerator(renderer);
const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
const camera = new THREE.CubeCamera(0.15, 60, target);
camera.coordinateSystem = renderer.coordinateSystem;
camera.updateCoordinateSystem();
camera.children.forEach((face) => face.layers.enable(LAYER.ceiling));

export function captureFace(position, face) {
  camera.position.copy(position);
  camera.updateMatrixWorld();
  renderer.setRenderTarget(target, face);
  renderer.render(scene, camera.children[face]);
}

export const finishCapture = (reusedTarget) => pmrem.fromCubemap(target.texture, reusedTarget);

export function captureEnvironment(position) {
  for (let face = 0; face < CUBE_FACES; face++) captureFace(position, face);
  return finishCapture();
}

export function applyEnvironment(materials, environment) {
  for (const material of materials) {
    if (material.isMeshStandardMaterial) material.envMap = environment.texture;
  }
}
