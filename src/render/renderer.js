import * as THREE from 'three';

export const canvas = document.querySelector('#canvas');
export const isTouch = matchMedia('(pointer: coarse)').matches;
export const EXPOSURE = 6;
export const LAYER = { guides: 1, ceiling: 2, cabin: 3, cabinDetail: 4 };

export const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = EXPOSURE;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.autoClear = false;

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0.004, 0.004, 0.0045);
/** 地下室悶著的薄霧，遠處會淡一點 */
scene.fog = new THREE.FogExp2(new THREE.Color(0.012, 0.0125, 0.0115), 0.022);

/** 車庫座標（見 sim/geometry.js）轉成 three.js 座標 */
export const toWorld = (x, y, height = 0) => new THREE.Vector3(x, height, -y);
