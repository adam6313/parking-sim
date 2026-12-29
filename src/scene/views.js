import * as THREE from 'three';
import { createSolid, rectangle, solidsOverlap } from '../sim/geometry.js';
import { settings, state } from '../state.js';
import { body } from './player-car.js';
import { LAYER, toWorld } from '../render/renderer.js';

const { clamp, damp } = THREE.MathUtils;

const DRIVER_EYES = new THREE.Vector3(1.28, 1.3, -0.37);
const cabin = new THREE.PerspectiveCamera(64, 1, 0.04, 80);
cabin.position.copy(DRIVER_EYES);
cabin.rotation.order = 'YXZ';
[LAYER.ceiling, LAYER.cabin, LAYER.cabinDetail].forEach((layer) => cabin.layers.enable(layer));
body.add(cabin);

const CHASE_FOV = 50;
const chase = new THREE.PerspectiveCamera(CHASE_FOV, 1, 0.1, 80);
[LAYER.ceiling, LAYER.cabin].forEach((layer) => chase.layers.enable(layer));

const top = new THREE.OrthographicCamera(-8, 8, 8, -8, 0.1, 60);
[LAYER.guides, LAYER.cabin].forEach((layer) => top.layers.enable(layer));
top.up.set(0, 0, -1);

const cameras = { cabin, chase, top };
export const activeCamera = () => cameras[settings.view];

export function resizeViews() {
  const portrait = innerWidth < innerHeight;
  cabin.fov = portrait ? 84 : 64;
  for (const camera of [cabin, chase]) {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
}

const HEAD = { stiffness: 70, damping: 9, perAcceleration: 0.0065, farthest: 0.1 };
const SHAKE = { perImpact: 0.16, fading: 1.7, most: 0.035 };
const RUSH = { from: 2.5, full: 12, widerBy: 12 };

let follow = null;
let head;
let shake;
let previousSpeed;
export function resetChaseCamera() {
  follow = null;
  head = { ahead: 0, right: 0, aheadSpeed: 0, rightSpeed: 0 };
  shake = 0;
  previousSpeed = 0;
}

export function updateViews(dt) {
  const { shock } = state.vehicle;
  const impact = Math.hypot(shock.forward, shock.left);
  shake = Math.min(1, shake + impact * SHAKE.perImpact) * Math.exp(-SHAKE.fading * dt);
  updateCabin(dt);
  updateChase(dt);
  updateTop();
}

const tremble = () => (Math.random() - 0.5) * 2 * SHAKE.most * shake ** 2;

/** 頭會被加速、煞車、轉彎甩動 */
function updateCabin(dt) {
  const { look, vehicle } = state;
  if (dt) {
    const { speed, chassis } = vehicle;
    const [ahead, left] = [(speed - previousSpeed) / dt, speed * chassis.rigidBody.spin];
    previousSpeed = speed;
    swing('ahead', -ahead, dt);
    swing('right', left, dt);
  }
  cabin.position.set(DRIVER_EYES.x + head.ahead, DRIVER_EYES.y, DRIVER_EYES.z + head.right);
  cabin.rotation.set(
    -0.13 - look.pitch + head.ahead * -0.35 + tremble(),
    look.yaw - Math.PI / 2 + tremble(),
    head.right * -0.3 + tremble(),
  );
}

function swing(axis, acceleration, dt) {
  const { stiffness, damping, perAcceleration, farthest } = HEAD;
  const target = clamp(acceleration * perAcceleration, -farthest, farthest);
  const speed = `${axis}Speed`;
  head[speed] += ((target - head[axis]) * stiffness - head[speed] * damping) * dt;
  head[axis] = clamp(head[axis] + head[speed] * dt, -farthest, farthest);
}

function isClear(x, y, height) {
  const r = 0.16;
  const outline = rectangle({ x0: x - r, x1: x + r, y0: y - r, y1: y + r });
  const lens = [createSolid({ bottom: height - r, top: height + r, outline })];
  return !state.vehicle.obstacles.some(({ solids }) => solidsOverlap(lens, solids));
}

function updateChase(dt) {
  const { x, y, th } = state.vehicle.pose;
  const { orbit, zoom } = state;
  const goal = {
    x: x + 1.45 * Math.cos(th),
    y: y + 1.45 * Math.sin(th),
    angle: th + Math.PI - orbit.yaw,
    height: clamp(1.55 + orbit.pitch * 2.4, 0.45, 2.32),
    radius: 2.6,
  };
  const farthest = (innerWidth < innerHeight ? 7.4 : 5.3) * zoom;
  for (let r = goal.radius; r <= farthest; r += 0.12) {
    const cx = goal.x + r * Math.cos(goal.angle);
    const cy = goal.y + r * Math.sin(goal.angle);
    if (!isClear(cx, cy, goal.height)) break;
    goal.radius = r;
  }

  follow ??= { ...goal };
  const turn = goal.angle - follow.angle;
  const shortest = Math.atan2(Math.sin(turn), Math.cos(turn));
  follow.angle += damp(0, shortest, 3.2, dt);
  follow.radius = damp(follow.radius, goal.radius, goal.radius < follow.radius ? 12 : 3, dt);
  follow.height = damp(follow.height, goal.height, 5, dt);
  follow.x = damp(follow.x, goal.x, 14, dt);
  follow.y = damp(follow.y, goal.y, 14, dt);

  chase.position.copy(
    toWorld(
      follow.x + follow.radius * Math.cos(follow.angle),
      follow.y + follow.radius * Math.sin(follow.angle),
      follow.height,
    ),
  );
  chase.lookAt(toWorld(follow.x, follow.y, 0.82));
  chase.rotateX(tremble());
  chase.rotateZ(tremble());
  const rush = clamp((Math.abs(state.vehicle.speed) - RUSH.from) / (RUSH.full - RUSH.from), 0, 1);
  chase.fov = damp(chase.fov, CHASE_FOV + RUSH.widerBy * rush, 4, dt);
  chase.updateProjectionMatrix();
}

function updateTop() {
  const aspect = innerWidth / innerHeight;
  const half = Math.max(8.9, 5.6 / aspect) * state.zoom;
  const x = aspect > 1.2 ? -0.6 : state.vehicle.pose.x * 0.55 + 0.4;
  const y = (settings.layout === 'flip' ? 0.2 : 5.5) + half * 0.11;
  Object.assign(top, { left: -half * aspect, right: half * aspect, top: half, bottom: -half });
  top.updateProjectionMatrix();
  top.position.copy(toWorld(x, y, 18));
  top.lookAt(toWorld(x, y, 0));
}
