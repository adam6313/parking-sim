import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { isTouch, renderer } from './render/renderer.js';

const ROOT = `${import.meta.env.BASE_URL}assets/`;
const MAX_TEXTURE_SIZE = Math.min(renderer.capabilities.maxTextureSize, isTouch ? 4096 : 8192);
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export const DATA = { colorSpace: THREE.NoColorSpace };
export const TILED = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };

export async function loadModel(name) {
  return (await gltfLoader.loadAsync(`${ROOT}models/${name}.glb`)).scene;
}

export async function loadTexture(path, properties) {
  const texture = new THREE.Texture(await loadBitmap(`${ROOT}${path}.webp`));
  Object.assign(texture, {
    flipY: false,
    colorSpace: THREE.SRGBColorSpace,
    anisotropy: 16,
    needsUpdate: true,
    ...properties,
  });
  return texture;
}

async function loadBitmap(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}（${response.status}）`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  if (bitmap.width <= MAX_TEXTURE_SIZE) return bitmap;
  return createImageBitmap(bitmap, {
    resizeWidth: MAX_TEXTURE_SIZE,
    resizeHeight: Math.round((bitmap.height * MAX_TEXTURE_SIZE) / bitmap.width),
    resizeQuality: 'high',
  });
}

export function canvasTexture(width, height, draw, properties) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  return Object.assign(texture, {
    colorSpace: THREE.SRGBColorSpace,
    anisotropy: 8,
    ...properties,
  });
}

/** glTF 的 v 軸朝下，three.js 的平面與即時畫面朝上 */
export function flipV({ attributes: { uv } }) {
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
}
