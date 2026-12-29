import * as THREE from 'three';
import { CUBE_FACES, applyEnvironment, captureFace, finishCapture } from '../render/environment.js';
import { toWorld } from '../render/renderer.js';
import { withRoomReflection } from '../render/shaders.js';

const PROBE_HEIGHT = 1.05;
const FROM_REAR_AXLE = 1.35;
const REFRESH_WHILE_MOVING = 1.5;
const REFRESH_WHEN_STOPPED = 0.3;

/** 車漆反射：開一段距離才重拍，並把六個面分到不同格畫，避免卡頓 */
export function createPlayerReflections(playerCar, materials) {
  const probePosition = { value: new THREE.Vector3() };
  const reflective = materials.filter((material) => material.isMeshStandardMaterial);
  reflective.forEach((material) => withRoomReflection(material, probePosition));
  let environment;
  let capture = null;
  let isOutdated = true;

  function captureNextFace() {
    playerCar.visible = false;
    captureFace(capture.position, capture.face++);
    playerCar.visible = true;
    if (capture.face < CUBE_FACES) return;
    environment = finishCapture(environment);
    probePosition.value.copy(capture.position);
    applyEnvironment(reflective, environment);
    capture = null;
  }

  return {
    invalidate() {
      isOutdated = true;
    },

    update({ pose, speed }) {
      const position = toWorld(
        pose.x + FROM_REAR_AXLE * Math.cos(pose.th),
        pose.y + FROM_REAR_AXLE * Math.sin(pose.th),
        PROBE_HEIGHT,
      );
      if (isOutdated) {
        isOutdated = false;
        capture = { position, face: 0 };
        while (capture) captureNextFace();
        return;
      }
      const limit = speed ? REFRESH_WHILE_MOVING : REFRESH_WHEN_STOPPED;
      if (!capture && position.distanceTo(probePosition.value) > limit) {
        capture = { position, face: 0 };
      }
      if (capture) captureNextFace();
    },
  };
}
