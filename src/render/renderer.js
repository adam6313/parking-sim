import * as THREE from 'three';

export const canvas = document.querySelector('#canvas');
export const isTouch = matchMedia('(pointer: coarse)').matches;
export const EXPOSURE = 5.2;
export const LAYER = { guides: 1, ceiling: 2 };

export const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = EXPOSURE;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.autoClear = false;

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0.004, 0.004, 0.0045);

/** 車庫座標（見 sim/geometry.js）轉成 three.js 座標 */
export const toWorld = (x, y, height = 0) => new THREE.Vector3(x, height, -y);
