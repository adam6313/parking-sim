import { openDoors, reset, stopDemo, toggleDemo, toggleDoors } from '../game.js';
import { canvas } from '../render/renderer.js';
import { resize } from '../scene/pipeline.js';
import { STEERING_LOCK } from '../sim/vehicle.js';
import { startSound, toggleSound } from '../sound.js';
import { resetView, settings, state } from '../state.js';
import { hideResult, syncHud, syncOptions, syncSoundButton } from './hud.js';

const $ = (selector) => document.querySelector(selector);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const HELD_KEYS = {
  ArrowUp: 'forward',
  w: 'forward',
  ArrowDown: 'backward',
  s: 'backward',
  ArrowLeft: 'left',
  a: 'left',
  ArrowRight: 'right',
  d: 'right',
  Shift: 'boost',
  q: 'slow',
  ' ': 'handBrake',
};
const PRESSED_KEYS = {
  1: () => change('view', 'cabin'),
  2: () => change('view', 'chase'),
  3: () => change('view', 'top'),
  c: () => (state.controls.center = true),
  h: toggleHud,
  r: () => reset(),
  m: switchSound,
};

export function bindControls() {
  bindKeyboard();
  bindButtons();
  bindPedals();
  bindSteeringWheel();
  bindCamera();
  addEventListener('resize', resize);
  addEventListener('keydown', startSound);
  addEventListener('pointerdown', startSound);
  syncHud();
  syncOptions();
}

function change(setting, value) {
  settings[setting] = value;
  syncOptions();
  if (setting === 'view') resetView();
  else reset();
}

function switchSound() {
  toggleSound();
  syncSoundButton();
}

function toggleHud() {
  state.hudHidden = !state.hudHidden;
  syncHud();
  resize();
}

function bindKeyboard() {
  const nameOf = ({ key }) => (key.length === 1 ? key.toLowerCase() : key);
  addEventListener('keydown', (event) => {
    const key = nameOf(event);
    const isShortcut = event.metaKey || event.ctrlKey || event.altKey;
    if (HELD_KEYS[key]) {
      state.controls[HELD_KEYS[key]] = true;
      document.activeElement.blur();
      event.preventDefault();
    } else if (!event.repeat && !isShortcut) PRESSED_KEYS[key]?.();
  });
  addEventListener('keyup', (event) => {
    const control = HELD_KEYS[nameOf(event)];
    if (control) state.controls[control] = false;
  });
  addEventListener('blur', () => (state.controls = {}));
}

function bindButtons() {
  document.querySelectorAll('[data-setting]').forEach((group) => {
    group.addEventListener('click', ({ target }) => {
      if (target.dataset.value) change(group.dataset.setting, target.dataset.value);
    });
  });
  const onClick = {
    '#reset': reset,
    '#demo': toggleDemo,
    '#doors': toggleDoors,
    '#toggle-hud': toggleHud,
    '#toggle-sound': switchSound,
    '#center': () => (state.controls.center = true),
    '#park-again': () => change('mode', 'in'),
    '#drive-out': () => change('mode', 'out'),
    '#show-doors': showDoorsFromOutside,
  };
  for (const [selector, action] of Object.entries(onClick)) {
    $(selector).addEventListener('click', () => action());
  }
}

function showDoorsFromOutside() {
  hideResult();
  stopDemo();
  if (settings.view === 'cabin') change('view', 'chase');
  openDoors();
}

function onDrag(element, { start = () => {}, move = () => {}, end = () => {} }) {
  let previous = null;
  const release = () => {
    previous = null;
    end();
  };
  element.addEventListener('pointerdown', (event) => {
    element.setPointerCapture(event.pointerId);
    previous = event;
    start();
  });
  element.addEventListener('pointermove', (event) => {
    if (!previous) return;
    move(event, previous);
    previous = event;
  });
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
}

function bindPedals() {
  for (const control of ['forward', 'backward', 'boost']) {
    const pedal = $(`#pedal-${control}`);
    const press = (isPressed) => {
      state.controls[control] = isPressed;
      pedal.classList.toggle('pressed', isPressed);
    };
    onDrag(pedal, { start: () => press(true), end: () => press(false) });
  }
}

function bindSteeringWheel() {
  const wheel = $('#wheel');
  const angleAt = ({ clientX, clientY }) => {
    const { x, y, width, height } = wheel.getBoundingClientRect();
    return (Math.atan2(clientY - y - height / 2, clientX - x - width / 2) * 180) / Math.PI;
  };
  const shortestTurn = (degrees) => ((degrees + 540) % 360) - 180;
  onDrag(wheel, {
    start() {
      stopDemo();
      state.controls.center = false;
    },
    move(event, previous) {
      const turned = shortestTurn(angleAt(event) - angleAt(previous));
      const { vehicle } = state;
      vehicle.steering = clamp(vehicle.steering - turned, -STEERING_LOCK, STEERING_LOCK);
    },
  });
}

function bindCamera() {
  onDrag(canvas, {
    move(event, previous) {
      const isInside = settings.view === 'cabin';
      const view = isInside ? state.look : state.orbit;
      view.yaw += ((event.clientX - previous.clientX) / innerWidth) * 3.4;
      view.pitch += ((event.clientY - previous.clientY) / innerHeight) * 1.6;
      view.pitch = clamp(view.pitch, -0.7, 0.7);
      if (isInside) view.yaw = clamp(view.yaw, -2.7, 2.7);
    },
  });
  canvas.addEventListener('dblclick', () => {
    resetView();
    state.zoom = 1;
  });
  const zoom = ({ deltaY }) => (state.zoom = clamp(state.zoom * (1 + deltaY * 0.001), 0.45, 1.5));
  canvas.addEventListener('wheel', zoom, { passive: true });
}
