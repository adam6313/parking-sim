import * as THREE from 'three';
import { scene, toWorld } from '../render/renderer.js';
import { placeLoosePart } from './loose-parts.js';
import { mirrors } from './mirrors.js';
import { assemblePlayerCar } from './player-car-model.js';
import { createPlayerReflections } from './player-reflections.js';

const { degToRad } = THREE.MathUtils;
const STEERING_AXIS = new THREE.Vector3(1, 0, 0);

/** 車身座標：x 往車頭、y 往上、z 往副駕側，原點在後軸中心的地面 */
export const playerCar = new THREE.Group();
export const body = new THREE.Group();
playerCar.add(body);
body.add(...Object.values(mirrors).map(({ camera }) => camera));
scene.add(playerCar);

let car;
let steeringAtRest;
let reflections;

export async function buildPlayerCar() {
  car = await assemblePlayerCar(playerCar, body);
  steeringAtRest = car.steeringWheel.quaternion.clone();
  reflections = createPlayerReflections(playerCar, car.reflectiveMaterials);
}

const doorAngles = { fl: 0, fr: 0, rl: 0, rr: 0 };
let doorTargets = { ...doorAngles };

export const setDoorAngles = (degrees) => (doorTargets = degrees);

export function updatePlayerCar(dt, vehicle, { isReversing, isInside }) {
  const { pose, chassis, steering, isBraking } = vehicle;
  playerCar.position.copy(toWorld(pose.x, pose.y));
  playerCar.rotation.y = pose.th;
  placeBody(body, chassis);
  turnWheels(chassis.wheels, steering);
  swingDoors(dt);
  foldMirrors(dt, vehicle);
  playerCar.updateMatrixWorld();
  car.castShadow(chassis);
  car.damage.follow(car.panels);
  updateLamps({ isReversing, isBraking });
  car.materials.glass.opacity = isInside ? 0.07 : 0.7;
  car.materials['roof-glass'].opacity = isInside ? 0.55 : 0.96;
}

function foldMirrors(dt, { lostMirrors, looseParts }) {
  const mine = ({ car, from }) => (car?.id ?? from) === 'player';
  car.sideMirrors.update(dt, lostMirrors.filter(mine), looseParts.filter(mine));
}

function turnWheels(wheels, steering) {
  for (const { id, hubHeight, steer, rotation } of wheels) {
    car.wheels[id].position.y = hubHeight;
    car.wheels[id].rotation.set(0, steer, -rotation);
  }
  const turn = new THREE.Quaternion().setFromAxisAngle(STEERING_AXIS, degToRad(-steering));
  car.steeringWheel.quaternion.copy(steeringAtRest).multiply(turn);
}

/** 車身照物理引擎的完整姿態擺；它的 parent 只跟著車子的位置與方向，留在地面 */
export function placeBody(frame, chassis) {
  const { parent } = frame;
  const toGround = parent.quaternion.clone().invert();
  placeLoosePart(frame, chassis);
  frame.position.sub(parent.position).applyQuaternion(toGround);
  frame.quaternion.premultiply(toGround);
}

export const markPlayerCar = (contacts) => car.damage.record(contacts);
export function repairPlayerCar() {
  car.damage.repair();
  car.sideMirrors.repair();
}

function swingDoors(dt) {
  for (const [id, door] of Object.entries(car.doors)) {
    doorAngles[id] += (doorTargets[id] - doorAngles[id]) * Math.min(1, dt * 4);
    const outward = id.endsWith('l') ? -1 : 1;
    door.rotation.y = outward * degToRad(doorAngles[id]);
  }
}

function updateLamps({ isReversing, isBraking }) {
  const { materials, lights } = car;
  materials['tail-strip'].emissiveIntensity = isBraking ? 1.6 : 0.8;
  materials['tail-bar'].emissiveIntensity = isBraking ? 0.62 : 0.34;
  materials['tail-led'].emissiveIntensity = isBraking ? 0.95 : 0.4;
  materials['reverse-lamp'].emissiveIntensity = isReversing ? 6 : 0;
  lights.update({ isBraking, isReversing, isBroken: car.damage.isCrushed });
}

export const updateReflections = (vehicle) => reflections.update(vehicle);

export function invalidateSurroundings() {
  reflections.invalidate();
  car.lights.invalidateShadows();
}

let lastSilhouette;

export function refreshShadows({ x, y, th }) {
  const silhouette = [x, y, th, ...Object.values(doorAngles)].map((n) => n.toFixed(3)).join();
  if (silhouette !== lastSilhouette) car.lights.invalidateShadows();
  lastSilhouette = silhouette;
  car.lights.refreshOneShadow();
}
