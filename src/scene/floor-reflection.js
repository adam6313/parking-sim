import * as THREE from 'three';
import { showDecals } from './decals.js';
import { floor } from './garage.js';
import { LAYER, renderer, scene } from '../render/renderer.js';
import { reflection } from '../render/shaders.js';

const UP = new THREE.Vector3(0, 1, 0);
const CLIP_TO_TEXTURE = new THREE.Matrix4().set(
  ...[0.5, 0, 0, 0.5],
  ...[0, 0.5, 0, 0.5],
  ...[0, 0, 0.5, 0.5],
  ...[0, 0, 0, 1],
);
const JUST_ABOVE_FLOOR = new THREE.Plane(UP, -0.003);

const mirrored = new THREE.PerspectiveCamera();
mirrored.layers.enable(LAYER.ceiling);
const position = new THREE.Vector3();
const rotation = new THREE.Matrix4();
const target = new THREE.Vector3();
const plane = new THREE.Plane();
const clip = new THREE.Vector4();
const corner = new THREE.Vector4();

let renderTarget;

const RESOLUTION = 0.5;

export function resizeReflection(screenWidth, screenHeight) {
  const width = Math.round(screenWidth * RESOLUTION);
  renderTarget?.dispose();
  renderTarget = new THREE.WebGLRenderTarget(width, Math.round(screenHeight * RESOLUTION), {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  reflection.texture.value = renderTarget.texture;
  reflection.width.value = width;
}

export function renderReflection(camera) {
  mirrorBelowFloor(camera);
  reflection.matrix.value
    .copy(CLIP_TO_TEXTURE)
    .multiply(mirrored.projectionMatrix)
    .multiply(mirrored.matrixWorldInverse);
  clipAtFloor();

  floor.visible = false;
  showDecals(false);
  renderer.setRenderTarget(renderTarget);
  renderer.render(scene, mirrored);
  floor.visible = true;
  showDecals(true);
}

function mirrorBelowFloor(camera) {
  camera.updateMatrixWorld();
  position.setFromMatrixPosition(camera.matrixWorld);
  rotation.extractRotation(camera.matrixWorld);
  target.set(0, 0, -1).applyMatrix4(rotation).add(position);
  mirrored.position.set(position.x, -position.y, position.z);
  mirrored.up.copy(UP).applyMatrix4(rotation);
  mirrored.up.y *= -1;
  mirrored.lookAt(target.x, -target.y, target.z);
  mirrored.updateMatrixWorld();
  mirrored.projectionMatrix.copy(camera.projectionMatrix);
}

/** 斜裁切近平面，推導見 http://www.terathon.com/code/oblique.html */
function clipAtFloor() {
  plane.copy(JUST_ABOVE_FLOOR).applyMatrix4(mirrored.matrixWorldInverse);
  clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const e = mirrored.projectionMatrix.elements;
  corner.set(
    (Math.sign(clip.x) + e[8]) / e[0],
    (Math.sign(clip.y) + e[9]) / e[5],
    -1,
    (1 + e[10]) / e[14],
  );
  clip.multiplyScalar(2 / clip.dot(corner));
  e[2] = clip.x;
  e[6] = clip.y;
  e[10] = clip.z + 1;
  e[14] = clip.w;
}
