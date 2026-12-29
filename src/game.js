import { showRoute, hideRoute } from './scene/guides.js';
import { repairEverything, showImpacts } from './scene/impacts.js';
import { showParkedCars } from './scene/parked-cars.js';
import { invalidateSurroundings, setDoorAngles } from './scene/player-car.js';
import { placeStops } from './scene/stops.js';
import { resetChaseCamera } from './scene/views.js';
import { DOORS, GARAGE, carOutline, doorOpening } from './sim/geometry.js';
import { createRouteDriver, driveWithKeys } from './sim/driver.js';
import { findRoute } from './sim/routes.js';
import { createVehicle } from './sim/vehicle.js';
import { resetView, settings, state } from './state.js';
import { hideResult, showMessage, showResult, syncDemoButton, syncDoorButton } from './ui/hud.js';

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
  startFrom(mode === 'in' ? beforeRoute : GARAGE.parkedPose[layout]);
  showMessage(instructionsFor({ layout, mode }), { duration: 3200 });
}

function startFrom(start) {
  const { layout, occupied } = scenario();
  state.vehicle?.dispose();
  state.vehicle = createVehicle({ layout, occupied, start });
  state.demo = null;
  state.isFinished = false;
  resetView();
  resetChaseCamera();
  placeStops(state.vehicle.stops);
  showParkedCars(occupied);
  repairEverything();
  showImpacts(0, state.vehicle);
  hideRoute();
  invalidateSurroundings();
  closeDoors();
  hideResult();
  syncDemoButton();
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
  const points = findRoute(scenario());
  const { x, y, th } = points[0];
  startFrom({ x, y, th });
  state.demo = createRouteDriver(points);
  showRoute(points);
  syncDemoButton();
  showMessage('示範中：綠線前進，紅線倒車', { duration: 2200 });
}

export function stopDemo() {
  if (!state.demo) return;
  state.demo = null;
  syncDemoButton();
}

function handOver() {
  stopDemo();
  showMessage('換你開');
}

export function tick(dt) {
  const { controls: keys, vehicle } = state;
  const isPlayerDriving = keys.forward || keys.backward || keys.left || keys.right;
  if (state.demo && isPlayerDriving) handOver();
  const controls = state.demo ? state.demo.controls(vehicle, dt) : driveWithKeys(keys, vehicle, dt);
  if (state.areDoorsOpen && controls.throttle) {
    closeDoors();
    showMessage('先關車門', { duration: 900 });
  }
  if (keys.center && (!vehicle.steering || keys.left || keys.right)) keys.center = false;

  vehicle.step(dt, controls);
  showImpacts(dt, vehicle);
  if (vehicle.event) announce(vehicle.event);
  vehicle.event = null;
  if (isLyingStill(vehicle)) showMessage('翻車了，按 R 重來', { warning: true });
  if (settings.mode === 'in') checkParked(controls.throttle);
  else checkDrivenOut();
}

const isLyingStill = ({ chassis }) => chassis.axes.up[2] < 0.5 && !chassis.isMoving();

function announce({ type, name }) {
  if (type === 'stop') showMessage('頂到車檔了');
  else if (name === '邊界') showMessage('再過去影片沒拍到', { warning: true });
  else showMessage(`碰到${name}了`, { warning: true });
}

function checkParked(throttle) {
  const { demo, isFinished, vehicle } = state;
  if (isFinished) {
    if (Math.abs(vehicle.speed) < 0.05) return;
    state.isFinished = false;
    hideResult();
    return;
  }
  const isDemoPlaying = demo && !demo.isFinished();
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
