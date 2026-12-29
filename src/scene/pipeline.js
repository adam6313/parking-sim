import * as THREE from 'three';
import { prepareScratches } from './damage.js';
import { layoutMirrorWindows, renderMirrorWindows, renderNextMirror } from './mirrors.js';
import { refreshShadows } from './player-car.js';
import { settings, state } from '../state.js';
import { renderReflection, resizeReflection } from './floor-reflection.js';
import { resizeBloom } from '../render/bloom.js';
import { drawGraded } from '../render/grade.js';
import { EXPOSURE, isTouch, renderer, scene } from '../render/renderer.js';
import { reflection } from '../render/shaders.js';
import { activeCamera, resizeViews } from './views.js';

const pixelRatio = Math.min(devicePixelRatio, isTouch ? 1.25 : 1.6);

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
  resizeReflection(width, height);
  resizeBloom(width, height);
}

/** 先把所有著色器編譯好，包括撞擊時才會出現的零件，開車途中才不會卡一下 */
export function compileShaders() {
  const hidden = [];
  scene.traverse((node) => {
    if (!node.visible) hidden.push(node);
    node.visible = true;
  });
  renderer.setRenderTarget(mainTarget);
  renderer.compile(scene, activeCamera());
  renderer.setRenderTarget(null);
  for (const node of hidden) node.visible = false;
  prepareScratches();
}

export function renderFrame(dt) {
  const isInside = settings.view === 'cabin';
  const isPlan = settings.view === 'top';
  const camera = activeCamera();
  renderer.toneMappingExposure = isInside ? EXPOSURE * 1.12 : EXPOSURE;

  refreshShadows(state.vehicle.pose);
  isMirrorFrame = !isMirrorFrame;
  if (isMirrorFrame && (isInside || !state.hudHidden)) {
    renderNextMirror({ includeCabinMirror: isInside });
  }

  if (!isPlan) renderReflection(camera);
  reflection.enabled.value = !isPlan;
  renderer.setRenderTarget(mainTarget);
  renderer.render(scene, camera);
  reflection.enabled.value = false;

  drawGraded(mainTarget.texture, { dt, film: !isPlan });
  if (!state.hudHidden) renderMirrorWindows();
}
