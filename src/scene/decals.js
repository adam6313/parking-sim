import * as THREE from 'three';
import { flipV } from '../assets.js';

const decals = [];

export const showDecals = (visible) => decals.forEach((decal) => (decal.visible = visible));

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
  shadow.renderOrder = -2;
  return shadow;
}

export function createGlow(width, depth, map) {
  const glow = createDecal(width, depth, { map, blending: THREE.AdditiveBlending });
  glow.renderOrder = -1;
  return glow;
}
