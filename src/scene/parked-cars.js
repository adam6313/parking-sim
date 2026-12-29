import * as THREE from 'three';
import { DATA, loadModel, loadTexture } from '../assets.js';
import { applyEnvironment, captureEnvironment } from '../render/environment.js';
import { createCarMaterial } from '../render/materials.js';
import { scene, toWorld } from '../render/renderer.js';
import { WHEEL_RADIUS } from '../sim/chassis.js';
import { PARKED_CARS, shapeOf } from '../sim/surroundings.js';
import baked from './baked.json' with { type: 'json' };
import { createDamage } from './damage.js';
import { createGroundShadow, createShadow } from './decals.js';
import { dress, paintOf } from './paints.js';
import { placeBody } from './player-car.js';
import { createSideMirrors } from './side-mirrors.js';
import { cutPart } from './split-model.js';

const MODELS = {
  'cr-v': { length: 4.69, width: 1.866, hoodHeight: 0.88 },
  rav4: { length: 4.6, width: 1.855, hoodHeight: 0.88 },
  civic: { length: 4.18, width: 1.695, hoodHeight: 0.68 },
  'model-3': { length: 4.69, width: 1.85, hoodHeight: 0.68 },
};

/** 引擎蓋的範圍，以車長為單位，從車子中心算起 */
const HOOD = { from: 0.23, to: 0.47 };
/** 每台車多髒，0 到 1 */
const DIRTINESS = { 80: 0.75, 82: 0.6, 83: 0.95, 85: 0.7, 87: 0.85, n: 1, a: 0.5, m: 0.8 };
const WHEEL_FROM_CENTRE = 0.5;
/** 順序和 sim/chassis.js 的輪子一樣 */
const CORNERS = [
  { isFront: true, side: 1 },
  { isFront: true, side: -1 },
  { isFront: false, side: 1 },
  { isFront: false, side: -1 },
];

const parkedCars = new Map();

export async function buildParkedCars() {
  const models = Object.fromEntries(
    await Promise.all(Object.keys(MODELS).map(async (name) => [name, await loadModel(name)])),
  );
  await Promise.all(PARKED_CARS.map((car) => buildParkedCar(car, models[car.model].clone())));
}

/** group 留在地面，sprung 隨懸吊晃動；兩者的原點都是後軸中心 */
async function buildParkedCar(car, body) {
  const { id, wheelbase, centreAhead } = car;
  const group = new THREE.Group();
  const sprung = new THREE.Group();
  placeAt(group, car.pose);
  group.add(sprung);
  sprung.add(body);
  body.position.x = centreAhead;
  body.scale.copy(scaleOf(car));
  group.updateMatrixWorld();
  const wheels = CORNERS.map(({ isFront, side }) =>
    cutWheel(body, sprung, { ...car, isFront, side }),
  );
  const damage = createDamage({ center: centreAhead, hood: hoodOf(car) });
  const materials = [
    ...wheels.flatMap(({ part }) => finish(part, id)),
    ...finish(body, id, (material) => dress(material, damage.uniforms, DIRTINESS[id])),
  ];
  const shape = shapeOf(car);
  const sideMirrors = createSideMirrors(sprung, shape, () => body);
  const shadow = await loadShadow(id);
  group.attach(shadow);
  const castShadow = createGroundShadow(group, shadow);
  scene.add(group);
  parkedCars.set(id, { car, group, sprung, castShadow, wheels, sideMirrors, materials, damage });
}

/** 切出一個輪子。它跟著車身，但會隨懸吊上下 */
function cutWheel(body, sprung, { isFront, side, wheelbase }) {
  const axle = isFront ? wheelbase : 0;
  return cutPart(body, {
    ...{ space: sprung, parent: sprung },
    isInside: ({ x, y, z }) =>
      -z * side > WHEEL_FROM_CENTRE &&
      Math.hypot(x - axle, y - WHEEL_RADIUS) < WHEEL_RADIUS + 0.035,
  });
}

function placeAt(group, { x, y, th }) {
  group.position.copy(toWorld(x, y));
  group.rotation.y = th;
}

function scaleOf({ model, length, width }) {
  const lengthScale = length / MODELS[model].length;
  const widthScale = width / MODELS[model].width;
  return new THREE.Vector3(lengthScale, (lengthScale + widthScale) / 2, widthScale);
}

const hoodOf = ({ model, length }) => ({
  from: HOOD.from * length,
  to: HOOD.to * length,
  bottom: MODELS[model].hoodHeight,
});

function finish(part, id, patch = (material) => material) {
  const materials = {};
  part.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { name } = mesh.material;
    mesh.material = materials[name] ??= patch(
      createCarMaterial(mesh.material, paintOf(id), 'parked'),
    );
    mesh.castShadow = true;
  });
  return Object.values(materials);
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
    applyEnvironment(materials, captureEnvironment(toWorld(car.centre.x, car.centre.y, 1)));
    group.visible = true;
  }
}

/** 照物理引擎的結果擺好每台停著的車 */
export function moveParkedCars(dt, { parkedCars: cars, lostMirrors, looseParts }) {
  for (const { id, chassis } of cars) {
    const { group, sprung, castShadow, wheels, sideMirrors, damage } = parkedCars.get(id);
    if (chassis.isMoving()) wheels.forEach((wheel) => wheel.setApart(true));
    sideMirrors.update(
      dt,
      lostMirrors.filter(({ car }) => car.id === id),
      looseParts.filter(({ from }) => from === id),
    );
    placeAt(group, chassis.pose);
    placeBody(sprung, chassis);
    chassis.wheels.forEach(({ hubHeight }, i) => {
      wheels[i].part.position.y = hubHeight - WHEEL_RADIUS;
    });
    group.updateMatrixWorld();
    castShadow(chassis);
    damage.follow([{ frame: sprung }]);
  }
}

export const markParkedCar = (id, contacts) => parkedCars.get(id).damage.record(contacts);

export function repairParkedCars() {
  for (const { damage, wheels, sideMirrors } of parkedCars.values()) {
    damage.repair();
    wheels.forEach((wheel) => wheel.setApart(false));
    sideMirrors.repair();
  }
}

export function showParkedCars(occupied) {
  for (const [id, { group }] of parkedCars) group.visible = occupied[id] ?? true;
}
