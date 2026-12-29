import { showRoute, hideRoute } from './scene/guides.js';
import { showParkedCars } from './scene/parked-cars.js';
import { invalidateSurroundings, setDoorAngles } from './scene/player-car.js';
import { placeStops } from './scene/stops.js';
import { resetChaseCamera } from './scene/views.js';
import { DOORS, GARAGE, carOutline, doorOpening } from './sim/geometry.js';
import { findRoute } from './sim/routes.js';
import { createVehicle, curvatureToSteering } from './sim/vehicle.js';
import { resetView, settings, state } from './state.js';
import { hideResult, showMessage, showResult, syncDemoButton, syncDoorButton } from './ui/hud.js';

const DEMO = { pointsPerSecond: 9, speed: 0.9, steeringRate: 520, gearChangePause: 0.9 };
const STEERING_RATE = 300;
const CENTERING_RATE = 420;
const RUN_UP = 1.2;

const scenario = () => ({
  layout: settings.layout,
  mode: settings.mode,
  occupied: { 80: settings.bay80 === 'occupied', 82: settings.bay82 === 'occupied' },
});

export function reset() {
  const { layout, mode, occupied } = scenario();
  const { x, y, th } = findRoute({ layout, mode, occupied })[0];
  const beforeRoute = { x: x - RUN_UP * Math.cos(th), y: y - RUN_UP * Math.sin(th), th };
  const start = mode === 'in' ? beforeRoute : GARAGE.parkedPose[layout];

  state.vehicle = createVehicle({ layout, occupied, start });
  state.demo = null;
  state.isFinished = false;
  resetView();
  resetChaseCamera();
  placeStops(state.vehicle.stops);
  showParkedCars(occupied);
  hideRoute();
  invalidateSurroundings();
  closeDoors();
  hideResult();
  syncDemoButton();
  showMessage(instructionsFor({ layout, mode }), { duration: 3200 });
}

function instructionsFor({ layout, mode }) {
  if (mode === 'out') return '把車開出來，往左邊離開';
  const approach = layout === 'now' ? '倒車停進' : '從另一條車道倒進';
  return `${approach} 81 號，後輪頂到車檔就停好了`;
}

export function openDoors() {
  const { pose, obstacles } = state.vehicle;
  const angles = DOORS.map((door) => [door.id, doorOpening(pose, door, obstacles).degrees]);
  setDoorAngles(Object.fromEntries(angles));
  state.areDoorsOpen = true;
  syncDoorButton();
}

function closeDoors() {
  setDoorAngles({ fl: 0, fr: 0, rl: 0, rr: 0 });
  state.areDoorsOpen = false;
  syncDoorButton();
}

export function toggleDoors() {
  if (state.areDoorsOpen) closeDoors();
  else if (Math.abs(state.vehicle.speed) < 0.02) openDoors();
  else showMessage('車停下來才能開門', { warning: true });
}

export function toggleDemo() {
  if (state.demo) handOver();
  else startDemo();
}

function startDemo() {
  reset();
  const points = findRoute(scenario());
  const { x, y, th } = points[0];
  state.vehicle.pose = { x, y, th };
  state.demo = { points, position: 0, pause: 0.6 };
  showRoute(points);
  syncDemoButton();
  showMessage('示範中：綠線前進，紅線倒車', { duration: 2200 });
}

export function stopDemo() {
  if (!state.demo) return;
  state.demo = null;
  state.vehicle.speed = 0;
  syncDemoButton();
}

function handOver() {
  stopDemo();
  showMessage('換你開');
}

export function tick(dt) {
  const { controls } = state;
  const throttle = Number(!!controls.forward) - Number(!!controls.backward);
  const turn = Number(!!controls.left) - Number(!!controls.right);
  if (state.demo && (throttle || turn)) handOver();
  if (state.demo) playDemo(dt);
  else drive(dt, throttle, turn);
  if (settings.mode === 'in') checkParked(throttle);
  else checkDrivenOut();
}

function drive(dt, throttle, turn) {
  const { controls, vehicle } = state;
  if (state.areDoorsOpen && throttle) {
    closeDoors();
    showMessage('先關車門', { duration: 900 });
  }
  if (controls.center) {
    const step = Math.min(Math.abs(vehicle.steering), CENTERING_RATE * dt);
    vehicle.steering -= Math.sign(vehicle.steering) * step;
    if (!vehicle.steering || turn) controls.center = false;
  }
  vehicle.step(dt, throttle, turn * STEERING_RATE, controls.slow);
  if (vehicle.event) {
    announce(vehicle.event);
    vehicle.event = null;
  }
}

function announce({ type, name }) {
  if (type === 'stop') showMessage('頂到車檔了');
  else if (name === '邊界') showMessage('再過去影片沒拍到', { warning: true });
  else showMessage(`碰到${name}了`, { warning: true });
}

function playDemo(dt) {
  const { demo, vehicle } = state;
  const { points } = demo;
  const last = points.length - 1;
  const isWaiting = demo.pause > 0;
  vehicle.speed = 0;
  if (isWaiting) demo.pause -= dt;
  else if (demo.position < last) advanceDemo(demo, vehicle, dt);

  const upcoming = points[Math.min(last, Math.floor(demo.position) + 1)];
  const change = curvatureToSteering(upcoming.curvature) - vehicle.steering;
  const maxChange = DEMO.steeringRate * dt;
  vehicle.steering += Math.max(-maxChange, Math.min(maxChange, change));
}

function advanceDemo(demo, vehicle, dt) {
  const { points } = demo;
  const last = points.length - 1;
  const target = Math.min(last, demo.position + dt * DEMO.pointsPerSecond);
  const reached = Math.floor(target);
  const hasReachedNewPoint = reached > Math.floor(demo.position) && reached < last;
  if (hasReachedNewPoint && points[reached + 1].direction !== points[reached].direction) {
    demo.position = reached;
    demo.pause = DEMO.gearChangePause;
    vehicle.gearChanges++;
  } else {
    demo.position = target;
    vehicle.speed = DEMO.speed * points[Math.min(last, reached + 1)].direction;
  }
  const from = points[Math.floor(demo.position)];
  const to = points[Math.min(last, Math.floor(demo.position) + 1)];
  vehicle.pose = interpolatePose(from, to, demo.position % 1);
}

function interpolatePose(from, to, t) {
  const turn = to.th - from.th;
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    th: from.th + Math.atan2(Math.sin(turn), Math.cos(turn)) * t,
  };
}

function checkParked(throttle) {
  const { demo, isFinished, vehicle } = state;
  if (isFinished) {
    if (Math.abs(vehicle.speed) < 0.05) return;
    state.isFinished = false;
    hideResult();
    return;
  }
  const isDemoPlaying = demo && demo.position < demo.points.length - 1;
  if (!throttle && !isDemoPlaying && vehicle.isParked()) finish();
}

function checkDrivenOut() {
  const hasLeftBay = carOutline(state.vehicle.pose).every(([x]) => x < -1);
  if (state.isFinished || !hasLeftBay) return;
  state.isFinished = true;
  showMessage('開出來了', { duration: 2600 });
}

function finish() {
  state.isFinished = true;
  const { pose, obstacles, gearChanges, hits } = state.vehicle;
  const xs = carOutline(pose).map(([x]) => x);
  const inCentimetres = (metres) => `${Math.round(metres * 100)} 公分`;
  const manualTitle = hits ? '停好了，但有碰到' : '停好了';
  showResult(state.demo ? '示範停好了' : manualTitle, [
    ['換檔', `${gearChanges} 次`],
    ['碰撞', `${hits} 次`],
    ['車身到大柱子', inCentimetres(GARAGE.pillar.x0 - Math.max(...xs))],
    ['車身到左邊白線外緣', inCentimetres(Math.min(...xs))],
    ...DOORS.map((door) => {
      const { blockedBy, width } = doorOpening(pose, door, obstacles);
      return [`${door.name}開口`, blockedBy ? inCentimetres(width) : '全開'];
    }),
  ]);
}
