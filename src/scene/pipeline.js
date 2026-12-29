import * as THREE from 'three';
import { layoutMirrorWindows, renderMirrorWindows, renderNextMirror } from './mirrors.js';
import { shadowsAreStale } from './player-car.js';
import { settings, state } from '../state.js';
import { renderReflection, resizeReflection } from './floor-reflection.js';
import { drawGraded } from '../render/grade.js';
import { EXPOSURE, isTouch, renderer, scene } from '../render/renderer.js';
import { reflection } from '../render/shaders.js';
import { activeCamera, resizeViews } from './views.js';

const MAX_PIXEL_RATIO = Math.min(devicePixelRatio, isTouch ? 1.25 : 1.6);
const MIN_PIXEL_RATIO = 1;
const SLOW_FRAME = 0.026;
const FAST_FRAME = 0.0185;
const MAX_REDUCTIONS = 3;

let pixelRatio = MAX_PIXEL_RATIO;
let slowFrames = 0;
let fastFrames = 0;
let reductions = 0;
let mainTarget;
let isMirrorFrame = false;

export function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  resizeViews();
  layoutMirrorWindows();
  const width = Math.round(innerWidth * pixelRatio);
  const height = Math.round(innerHeight * pixelRatio);
  mainTarget?.dispose();
  mainTarget = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  resizeReflection(width >> 1, height >> 1);
}

function setPixelRatio(value) {
  pixelRatio = THREE.MathUtils.clamp(value, MIN_PIXEL_RATIO, MAX_PIXEL_RATIO);
  slowFrames = 0;
  fastFrames = 0;
  resize();
}

export function adaptResolution(frameTime) {
  if (!document.hasFocus()) {
    slowFrames = 0;
    return;
  }
  slowFrames = frameTime > SLOW_FRAME ? slowFrames + 1 : Math.max(0, slowFrames - 2);
  fastFrames = frameTime < FAST_FRAME ? fastFrames + 1 : 0;
  if (slowFrames > 50 && pixelRatio > MIN_PIXEL_RATIO) {
    reductions++;
    setPixelRatio(pixelRatio * 0.86);
  } else if (fastFrames > 240 && pixelRatio < MAX_PIXEL_RATIO && reductions < MAX_REDUCTIONS) {
    setPixelRatio(pixelRatio * 1.12);
  }
}

export function renderFrame(dt) {
  const isInside = settings.view === 'cabin';
  const isPlan = settings.view === 'top';
  const camera = activeCamera();
  renderer.toneMappingExposure = isInside ? EXPOSURE * 1.12 : EXPOSURE;

  isMirrorFrame = !isMirrorFrame;
  if (isMirrorFrame) {
    if (shadowsAreStale(state.vehicle.pose)) renderer.shadowMap.needsUpdate = true;
    if (isInside || !state.hudHidden) renderNextMirror({ includeCabinMirror: isInside });
  }

  if (!isPlan) renderReflection(camera);
  reflection.enabled.value = !isPlan;
  renderer.setRenderTarget(mainTarget);
  renderer.clear();
  renderer.render(scene, camera);
  reflection.enabled.value = false;

  drawGraded(mainTarget.texture, { dt, film: !isPlan });
  if (!state.hudHidden) renderMirrorWindows();
}
