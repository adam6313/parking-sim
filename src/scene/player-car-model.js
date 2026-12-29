import * as THREE from 'three';
import { DATA, TILED, canvasTexture, flipV, loadModel, loadTexture } from '../assets.js';
import {
  CABIN_TEXTURES,
  createCabinMaterial,
  createCarMaterial,
  isCabinPart,
  luminous,
} from '../render/materials.js';
import { cabinLight } from '../render/shaders.js';
import { DOORS } from '../sim/geometry.js';
import baked from './baked.json' with { type: 'json' };
import { createGlow, createShadow } from './decals.js';
import { createPlates } from './license-plate.js';
import { mirrors } from './mirrors.js';
import { createScreenMaterial } from './touchscreen.js';

const WHEELS = ['fl', 'fr', 'rl', 'rr'];
const PEARL_WHITE = new THREE.Color(0.8, 0.8, 0.785);
const STEERING_COLUMN = { position: new THREE.Vector3(1.8, 0.93, -0.37), tilt: -0.42 };
const CASTS_NO_SHADOW = /^cabin|glass|lens|mirror|touchscreen/;

/** 組好車子掛到 chassis（固定在地面）與 body（會隨懸吊晃動），回傳之後要動的零件 */
export async function assemblePlayerCar(chassis, body) {
  const [model, normalMaps, shadowMap] = await Promise.all([
    loadModel('model-y'),
    loadCabinTextures(),
    loadTexture('shadows/player', DATA),
  ]);
  const parts = Object.fromEntries(model.children.map((part) => [part.name, part]));
  const pivots = mountParts(parts, chassis, body);
  const materials = finishParts(parts, normalMaps);
  measureTailBar(parts.body, materials['tail-bar']);
  cabinLight.value = 2 * Math.PI * baked.cabinLightScale;

  const plates = createPlates({ letters: 'EEE', digits: '0000' });
  const lights = createLights();
  body.add(...plates.plates, lights.headlights, lights.headlights.target, lights.reverseLight);

  const shadow = createShadow(7, 4, shadowMap);
  shadow.position.set(1.384, 0.005, 0);
  const brakeGlow = createGlow(3.4, 3, canvasTexture(256, 256, drawBrakeGlow, DATA));
  brakeGlow.position.set(-2.3, 0.012, 0);
  chassis.add(shadow, brakeGlow);

  return {
    ...pivots,
    materials,
    reflectiveMaterials: [...Object.values(materials), ...plates.materials],
    reverseLight: lights.reverseLight,
    brakeGlow,
  };
}

async function loadCabinTextures() {
  const entries = CABIN_TEXTURES.map(async (name) => [
    name,
    await loadTexture(`textures/${name}-normal`, { ...DATA, ...TILED }),
  ]);
  return Object.fromEntries(await Promise.all(entries));
}

function mountParts(parts, chassis, body) {
  for (const [name, part] of Object.entries(parts)) {
    (name.startsWith('wheel_') ? chassis : body).add(part);
  }
  chassis.updateMatrixWorld(true);

  const doors = {};
  for (const { id, side } of DOORS) {
    const hinge = new THREE.Vector3(id.startsWith('f') ? 2.375 : 1.22, 0, -side * 0.93);
    const panels = [parts[`door_${id}`], parts[`door-panel_${id}`], parts[`door-stitching_${id}`]];
    doors[id] = attachToPivot(body, { position: hinge }, panels);
  }
  const wheels = {};
  for (const id of WHEELS) {
    const wheel = parts[`wheel_${id}`];
    const hub = new THREE.Box3().setFromObject(wheel).getCenter(new THREE.Vector3());
    wheels[id] = attachToPivot(chassis, { position: hub }, [wheel]);
    wheels[id].rotation.order = 'YXZ';
  }
  const steeringWheel = attachToPivot(body, STEERING_COLUMN, [
    parts['steering-wheel'],
    parts['steering-wheel-stitching'],
  ]);
  return { doors, wheels, steeringWheel };
}

function attachToPivot(parent, { position, tilt = 0 }, children) {
  const pivot = new THREE.Group();
  pivot.position.copy(position);
  pivot.rotation.z = tilt;
  parent.add(pivot);
  pivot.updateMatrixWorld(true);
  children.forEach((child) => pivot.attach(child));
  return pivot;
}

function finishParts(parts, normalMaps) {
  const materials = {};
  const createMaterial = (source) => {
    const { name } = source;
    if (name === 'cabin-ambient-light') return luminous(1, 0.035, 0.03, 0.55);
    if (name === 'touchscreen') return createScreenMaterial();
    if (isCabinPart(name)) return createCabinMaterial(name, normalMaps);
    return createCarMaterial(source, PEARL_WHITE, 'player');
  };
  for (const part of Object.values(parts)) {
    part.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const { name } = mesh.material;
      mesh.castShadow = !CASTS_NO_SHADOW.test(name);
      mesh.material = name.endsWith('mirror')
        ? createMirrorMaterial(mesh)
        : (materials[name] ??= createMaterial(mesh.material));
    });
  }
  return materials;
}

function createMirrorMaterial(mesh) {
  flipV(mesh.geometry);
  if (mesh.material.name === 'cabin-mirror') {
    const tint = new THREE.Color(0.8, 0.82, 0.82);
    return new THREE.MeshBasicMaterial({ map: mirrors.cabin.texture, color: tint });
  }
  const isLeft = new THREE.Box3().setFromObject(mesh).max.z < 0;
  const tint = new THREE.Color(0.92, 0.95, 0.95);
  const { texture } = isLeft ? mirrors.left : mirrors.right;
  return new THREE.MeshBasicMaterial({ map: texture, color: tint });
}

function measureTailBar(part, tailBarMaterial) {
  const BOTTOM = 1;
  const HEIGHT = 0.115;
  const vertex = new THREE.Vector3();
  part.traverse((mesh) => {
    if (mesh.material !== tailBarMaterial) return;
    const { position } = mesh.geometry.attributes;
    const heights = Float32Array.from({ length: position.count }, (_, i) => {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      return (vertex.y - BOTTOM) / HEIGHT;
    });
    mesh.geometry.setAttribute('glowHeight', new THREE.BufferAttribute(heights, 1));
  });
}

function drawBrakeGlow(c, w, h) {
  const glow = c.createRadialGradient(w * 0.62, h / 2, 2, w * 0.62, h / 2, w * 0.37);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(0.35, '#969696');
  glow.addColorStop(1, '#000');
  c.fillStyle = glow;
  c.fillRect(0, 0, w, h);
}

function createLights() {
  const headlights = new THREE.SpotLight(0xf2f6ff, 16, 24, 0.6, 1, 1.4);
  headlights.position.set(3.35, 0.72, 0);
  headlights.target.position.set(9, 0.35, 0);
  headlights.castShadow = true;
  headlights.shadow.mapSize.set(1024, 1024);
  headlights.shadow.camera.near = 0.5;
  headlights.shadow.bias = -0.0008;
  headlights.shadow.normalBias = 0.03;
  headlights.shadow.radius = 3;
  const reverseLight = new THREE.PointLight(0xffffff, 0, 5, 2);
  reverseLight.position.set(-1.25, 0.6, 0);
  [headlights, reverseLight].forEach((light) => light.layers.enableAll());
  return { headlights, reverseLight };
}
