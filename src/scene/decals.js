import * as THREE from 'three';
import { canvasTexture, flipV } from '../assets.js';
import { toWorld } from '../render/renderer.js';

const decals = [];
const hidden = new Set();

/** 拍地板倒影時全部先藏起來 */
export function showDecals(visible) {
  for (const decal of decals) decal.visible = visible && !hidden.has(decal);
}

function setShown(decal, isShown) {
  if (isShown) hidden.delete(decal);
  else hidden.add(decal);
  decal.visible = isShown;
}

function createDecal(width, depth, properties) {
  const geometry = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    ...properties,
  });
  const decal = new THREE.Mesh(geometry, material);
  decals.push(decal);
  return decal;
}

export function createShadow(width, depth, map) {
  const shadow = createDecal(width, depth, {
    map,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
  });
  flipV(shadow.geometry);
  shadow.renderOrder = -1;
  return shadow;
}

const FALLEN = { length: 5.2, width: 2.6 };
const softEllipse = canvasTexture(256, 128, (c, w, h) => {
  c.fillStyle = '#fff';
  c.fillRect(0, 0, w, h);
  c.scale(1, h / w);
  const gradient = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  gradient.addColorStop(0, '#0a0a0a');
  gradient.addColorStop(0.45, '#262626');
  gradient.addColorStop(1, '#fff');
  c.fillStyle = gradient;
  c.fillRect(0, 0, w, w);
});

/**
 * 一台車在地上的影子：平常用烘焙好的 baked，翻車時換成車底下柔和的一團。
 * ground 是車子留在地面的 Object3D
 */
export function createGroundShadow(ground, baked) {
  const fallen = createShadow(FALLEN.length, FALLEN.width, softEllipse);
  ground.add(fallen);
  setShown(fallen, false);
  return ({ axes, rigidBody }) => {
    const isFallen = axes.up[2] < 0.9;
    setShown(baked, !isFallen);
    setShown(fallen, isFallen);
    if (isFallen)
      fallen.position.copy(ground.worldToLocal(toWorld(rigidBody.x, rigidBody.y, 0.004)));
  };
}
