import * as THREE from 'three';
import { convexOverlap, rectangle } from '../sim/geometry.js';
import { settings, state } from '../state.js';
import { body } from './player-car.js';
import { LAYER, toWorld } from '../render/renderer.js';

const { clamp, damp } = THREE.MathUtils;

const DRIVER_EYES = new THREE.Vector3(1.28, 1.3, -0.37);
const cabin = new THREE.PerspectiveCamera(64, 1, 0.04, 80);
cabin.position.copy(DRIVER_EYES);
cabin.rotation.order = 'YXZ';
cabin.layers.enable(LAYER.ceiling);
body.add(cabin);

const chase = new THREE.PerspectiveCamera(50, 1, 0.1, 80);
chase.layers.enable(LAYER.ceiling);

const top = new THREE.OrthographicCamera(-8, 8, 8, -8, 0.1, 60);
top.layers.enable(LAYER.guides);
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

let follow = null;
export const resetChaseCamera = () => (follow = null);

export function updateViews(dt) {
  const { look } = state;
  cabin.rotation.set(-0.13 - look.pitch, look.yaw - Math.PI / 2, 0);
  updateChase(dt);
  updateTop();
}

function isClear(x, y, height) {
  const r = 0.16;
  const spot = rectangle({ x0: x - r, x1: x + r, y0: y - r, y1: y + r });
  return !state.vehicle.obstacles.some((o) => height < o.height && convexOverlap(spot, o.outline));
}

function updateChase(dt) {
  const { x, y, th } = state.vehicle.pose;
  const { orbit, zoom } = state;
  const goal = {
    x: x + 1.45 * Math.cos(th),
    y: y + 1.45 * Math.sin(th),
    angle: th + Math.PI - orbit.yaw,
    height: clamp(1.72 + orbit.pitch * 2.4, 0.45, 2.32),
    radius: 2.6,
  };
  const farthest = (innerWidth < innerHeight ? 7.4 : 5.9) * zoom;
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
