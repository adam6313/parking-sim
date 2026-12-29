import { isTouch } from './render/renderer.js';

/** 每個值對應 index.html 裡 data-setting 按鈕的 data-value */
export const settings = {
  layout: 'now',
  mode: 'in',
  bay80: 'occupied',
  bay82: 'occupied',
  view: 'chase',
};

export const state = {
  vehicle: null,
  demo: null,
  isFinished: false,
  areDoorsOpen: false,
  hudHidden: !isTouch,
  isMuted: false,
  controls: {},
  look: { yaw: 0, pitch: 0 },
  orbit: { yaw: 0, pitch: 0 },
  zoom: 1,
};

export function resetView() {
  state.look = { yaw: 0, pitch: 0 };
  state.orbit = { yaw: 0, pitch: 0 };
}
