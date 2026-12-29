import * as THREE from 'three';
import { DATA, loadModel, loadTexture } from '../assets.js';
import { applyEnvironment, captureEnvironment } from '../render/environment.js';
import { createCarMaterial } from '../render/materials.js';
import { scene, toWorld } from '../render/renderer.js';
import { PARKED_CARS } from '../sim/vehicle.js';
import baked from './baked.json' with { type: 'json' };
import { createShadow } from './decals.js';

const MODELS = {
  'cr-v': { length: 4.69, width: 1.866 },
  rav4: { length: 4.6, width: 1.855 },
  civic: { length: 4.18, width: 1.695 },
  'model-3': { length: 4.69, width: 1.85 },
};
const LOOKS = {
  80: { model: 'cr-v', paint: [0.17, 0.18, 0.19] },
  82: { model: 'model-3', paint: [0.52, 0.53, 0.54] },
  83: { model: 'rav4', paint: [0.78, 0.78, 0.77] },
  85: { model: 'civic', paint: [0.27, 0.004, 0.007] },
  87: { model: 'rav4', paint: [0.012, 0.013, 0.015] },
  n: { model: 'civic', paint: [0.075, 0.078, 0.082] },
  a: { model: 'model-3', paint: [0.012, 0.03, 0.13] },
  m: { model: 'cr-v', paint: [0.72, 0.72, 0.71] },
};

const parkedCars = new Map();

export async function buildParkedCars() {
  const models = Object.fromEntries(
    await Promise.all(Object.keys(MODELS).map(async (name) => [name, await loadModel(name)])),
  );
  await Promise.all(
    PARKED_CARS.map(async (car) => {
      const { model } = LOOKS[car.id];
      const { body, materials } = createBody(car, models[model].clone());
      const group = new THREE.Group().add(body, await loadShadow(car.id));
      scene.add(group);
      parkedCars.set(car.id, { car, group, materials });
    }),
  );
}

function createBody({ id, x, y, th, length, width }, body) {
  const { model, paint } = LOOKS[id];
  const lengthScale = length / MODELS[model].length;
  const widthScale = width / MODELS[model].width;
  body.scale.set(lengthScale, (lengthScale + widthScale) / 2, widthScale);
  body.position.copy(toWorld(x, y));
  body.rotation.y = th;

  const color = new THREE.Color(...paint);
  const materials = {};
  body.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { name } = mesh.material;
    mesh.material = materials[name] ??= createCarMaterial(mesh.material, color, 'parked');
    mesh.castShadow = true;
  });
  return { body, materials: Object.values(materials) };
}

async function loadShadow(id) {
  const [x0, x1, y0, y1] = baked.shadowBounds[id];
  const shadow = createShadow(x1 - x0, y1 - y0, await loadTexture(`shadows/${id}`, DATA));
  shadow.position.copy(toWorld((x0 + x1) / 2, (y0 + y1) / 2, 0.004));
  return shadow;
}

export function reflectSurroundings() {
  for (const { car, group, materials } of parkedCars.values()) {
    group.visible = false;
    applyEnvironment(materials, captureEnvironment(car.x, car.y, 1));
    group.visible = true;
  }
}

export function showParkedCars(occupied) {
  for (const [id, { group }] of parkedCars) group.visible = occupied[id] ?? true;
}
