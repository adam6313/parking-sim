import './styles.css';
import { reset, tick } from './game.js';
import { applyEnvironment, captureEnvironment } from './render/environment.js';
import { scene, toWorld } from './render/renderer.js';
import { buildGarage } from './scene/garage.js';
import { updateReverseGuides } from './scene/guides.js';
import { buildParkedCars, reflectSurroundings } from './scene/parked-cars.js';
import { compileShaders, renderFrame, resize } from './scene/pipeline.js';
import {
  buildPlayerCar,
  playerCar,
  updatePlayerCar,
  updateReflections,
} from './scene/player-car.js';
import { drawTouchscreen } from './scene/touchscreen.js';
import { updateViews } from './scene/views.js';
import { steeringToCurvature } from './sim/vehicle.js';
import { updateSound } from './sound.js';
import { settings, state } from './state.js';
import { bindControls } from './ui/controls.js';
import { hideLoading, showLoadError, showLoading, updateDashboard } from './ui/hud.js';

const LONGEST_STEP = 0.05;
const READOUT_INTERVAL = 0.1;
let previousTime;
let untilReadout = 0;

async function load() {
  await showLoading('載入車庫…', 12);
  const garageMaterials = await buildGarage();
  await showLoading('計算環境反射…', 38);
  const surroundings = captureEnvironment(toWorld(1.2, 7.4, 1.5));
  applyEnvironment(garageMaterials, surroundings);
  scene.environment = surroundings.texture;
  await showLoading('載入車輛…', 52);
  await Promise.all([buildParkedCars(), buildPlayerCar()]);
  await showLoading('計算車漆反射…', 90);
  playerCar.visible = false;
  reflectSurroundings();
  playerCar.visible = true;
}

async function start() {
  await load();
  document.querySelector('#settings').open = innerWidth > 900;
  reset();
  bindControls();
  resize();
  compileShaders();
  hideLoading();
  previousTime = performance.now();
  requestAnimationFrame(loop);
}

function loop(time) {
  const elapsed = Math.max(0, time - previousTime) / 1000;
  const dt = Math.min(LONGEST_STEP, elapsed);
  previousTime = time;
  tick(dt);
  updateScene(dt);
  updateSound(dt, state.vehicle);
  updateReadouts(dt);
  renderFrame(dt);
  requestAnimationFrame(loop);
}

const currentGear = () => {
  const { controls, demo, vehicle } = state;
  if (vehicle.speed > 0.05 || (controls.forward && !demo)) return 'D';
  if (vehicle.speed < -0.05 || (controls.backward && !demo)) return 'R';
  return 'P';
};

function updateScene(dt) {
  const { vehicle } = state;
  updatePlayerCar(dt, vehicle, {
    isReversing: currentGear() === 'R',
    isInside: settings.view === 'cabin',
  });
  updateReverseGuides(steeringToCurvature(vehicle.steering));
  updateViews(dt);
  updateReflections(vehicle);
}

function updateReadouts(dt) {
  untilReadout -= dt;
  if (untilReadout > 0) return;
  untilReadout = READOUT_INTERVAL;
  const { vehicle } = state;
  const readout = { gear: currentGear(), vehicle, nearest: vehicle.nearest() };
  drawTouchscreen(readout);
  updateDashboard(readout);
}

start().catch((error) => {
  console.error(error);
  showLoadError(error);
});
