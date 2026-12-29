import * as THREE from 'three';
import { applyEnvironment, captureEnvironment } from '../render/environment.js';
import { scene, toWorld } from '../render/renderer.js';
import { CAR } from '../sim/geometry.js';
import { MAX_WHEEL_ANGLE, STEERING_LOCK } from '../sim/vehicle.js';
import { mirrors } from './mirrors.js';
import { assemblePlayerCar } from './player-car-model.js';

const { clamp, degToRad } = THREE.MathUtils;
const WHEEL_RADIUS = 0.35;
const STEERING_AXIS = new THREE.Vector3(1, 0, 0);

/** 車身座標：x 往車頭、y 往上、z 往副駕側，原點在後軸中心的地面 */
export const playerCar = new THREE.Group();
export const body = new THREE.Group();
playerCar.add(body);
body.add(...Object.values(mirrors).map(({ camera }) => camera));
scene.add(playerCar);

let car;
let steeringAtRest;

export async function buildPlayerCar() {
  car = await assemblePlayerCar(playerCar, body);
  steeringAtRest = car.steeringWheel.quaternion.clone();
}

const pitch = { angle: 0, velocity: 0 };
const roll = { angle: 0, velocity: 0 };
const doorAngles = { fl: 0, fr: 0, rl: 0, rr: 0 };
let doorTargets = { ...doorAngles };
let previousSpeed = 0;
let wheelRotation = 0;

export const setDoorAngles = (degrees) => (doorTargets = degrees);

export function updatePlayerCar(dt, vehicle, { isReversing, isInside }) {
  const { pose, speed, steering } = vehicle;
  const acceleration = dt ? (speed - previousSpeed) / dt : 0;
  previousSpeed = speed;
  playerCar.position.copy(toWorld(pose.x, pose.y));
  playerCar.rotation.y = pose.th;
  turnWheels(speed * dt, steering);
  swayBody(dt, { speed, acceleration, steering });
  swingDoors(dt);
  updateLamps({ speed, isReversing, isBraking: speed * acceleration < -0.2 });
  car.materials.glass.opacity = isInside ? 0.07 : 0.7;
  car.materials['roof-glass'].opacity = isInside ? 0.55 : 0.96;
}

const wheelAngleOf = (steering) => (steering / STEERING_LOCK) * MAX_WHEEL_ANGLE;

function turnWheels(travelled, steering) {
  wheelRotation += travelled / WHEEL_RADIUS;
  for (const [id, wheel] of Object.entries(car.wheels)) {
    const isFront = id.startsWith('f');
    wheel.rotation.set(0, isFront ? wheelAngleOf(steering) : 0, -wheelRotation);
  }
  const turn = new THREE.Quaternion().setFromAxisAngle(STEERING_AXIS, degToRad(-steering));
  car.steeringWheel.quaternion.copy(steeringAtRest).multiply(turn);
}

function swayBody(dt, { speed, acceleration, steering }) {
  const lateral = (speed * speed * Math.tan(wheelAngleOf(steering))) / CAR.wheelbase;
  stepSpring(pitch, clamp(acceleration, -3, 3) * 0.0052, dt);
  stepSpring(roll, lateral * 0.022, dt);
  body.rotation.set(roll.angle, 0, pitch.angle);
}

function stepSpring(spring, target, dt) {
  const STIFFNESS = 90;
  const DAMPING = 9;
  spring.velocity += ((target - spring.angle) * STIFFNESS - spring.velocity * DAMPING) * dt;
  spring.angle += spring.velocity * dt;
}

function swingDoors(dt) {
  for (const [id, door] of Object.entries(car.doors)) {
    doorAngles[id] += (doorTargets[id] - doorAngles[id]) * Math.min(1, dt * 4);
    const outward = id.endsWith('l') ? -1 : 1;
    door.rotation.y = outward * degToRad(doorAngles[id]);
  }
}

function updateLamps({ speed, isReversing, isBraking }) {
  const { materials, brakeGlow, reverseLight } = car;
  const isBrakeLit = isBraking || Math.abs(speed) < 0.02;
  materials['tail-strip'].emissiveIntensity = isBrakeLit ? 1.6 : 0.8;
  materials['tail-bar'].emissiveIntensity = isBrakeLit ? 0.62 : 0.34;
  materials['tail-led'].emissiveIntensity = isBrakeLit ? 0.95 : 0.4;
  brakeGlow.material.color.setRGB(isBrakeLit ? 0.06 : 0.026, 0, 0);
  materials['reverse-lamp'].emissiveIntensity = isReversing ? 6 : 0;
  reverseLight.intensity = speed < -0.01 ? 1.1 : 0;
}

let environment;
let environmentPose;

export function updateReflections(pose) {
  if (environmentPose && isNear(pose, environmentPose)) return;
  environmentPose = pose;
  const middle = 1.35;
  const x = pose.x + middle * Math.cos(pose.th);
  const y = pose.y + middle * Math.sin(pose.th);
  playerCar.visible = false;
  environment = captureEnvironment(x, y, 1.05, environment);
  playerCar.visible = true;
  applyEnvironment(car.reflectiveMaterials, environment);
}

export function invalidateSurroundings() {
  environmentPose = null;
  shadowState = null;
}

const isNear = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.22 && Math.abs(a.th - b.th) < 0.12;

let shadowState;

export function shadowsAreStale({ x, y, th }) {
  const current = [x, y, th, ...Object.values(doorAngles)].join();
  const isStale = current !== shadowState;
  shadowState = current;
  return isStale;
}
