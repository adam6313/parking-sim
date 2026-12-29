import * as THREE from 'three';
import { LAYER, renderer, scene } from '../render/renderer.js';

const FACING_BACKWARD = Math.PI / 2;
const createMirror = ({ position, yaw = 0, pitch, fov, size = [560, 350] }) => {
  const camera = new THREE.PerspectiveCamera(fov, size[0] / size[1], 0.06, 60);
  camera.position.set(...position);
  camera.rotation.set(pitch, FACING_BACKWARD + yaw, 0, 'YXZ');
  camera.layers.enable(LAYER.ceiling);
  const target = new THREE.WebGLRenderTarget(...size, { type: THREE.HalfFloatType, samples: 4 });
  return { camera, target, texture: target.texture };
};

export const mirrors = {
  left: createMirror({ position: [1.93, 1.16, -1], yaw: -0.15, pitch: -0.15, fov: 42 }),
  rear: createMirror({ position: [-1.04, 0.93, 0], pitch: -0.5, fov: 96 }),
  right: createMirror({ position: [1.93, 1.16, 1], yaw: 0.15, pitch: -0.15, fov: 42 }),
  cabin: createMirror({ position: [1.62, 1.3, 0], pitch: -0.03, fov: 11.5, size: [752, 160] }),
};
mirrors.rear.camera.layers.enable(LAYER.guides);
for (const { camera } of [mirrors.left, mirrors.right, mirrors.cabin]) {
  camera.layers.enable(LAYER.cabin);
}

const overlay = new THREE.Scene();
const overlayCamera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
const WINDOWS = [mirrors.left, mirrors.rear, mirrors.right];
const quads = WINDOWS.map(({ texture }) => {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.DoubleSide,
    depthTest: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  overlay.add(quad);
  return quad;
});

export function layoutMirrorWindows() {
  overlayCamera.right = innerWidth;
  overlayCamera.top = innerHeight;
  overlayCamera.updateProjectionMatrix();
  document.querySelectorAll('#mirrors .mirror').forEach((element, i) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    quads[i].position.set(x + width / 2, innerHeight - y - height / 2, 0);
    const border = 2;
    const mirroredWidth = border - width;
    quads[i].scale.set(mirroredWidth, height - border, 1);
  });
}

export function renderMirrorWindows() {
  renderer.clearDepth();
  renderer.render(overlay, overlayCamera);
}

let lastRendered = 0;

export function renderNextMirror({ includeCabinMirror }) {
  const visible = includeCabinMirror ? [...WINDOWS, mirrors.cabin] : WINDOWS;
  lastRendered = (lastRendered + 1) % visible.length;
  const { camera, target } = visible[lastRendered];
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
}
