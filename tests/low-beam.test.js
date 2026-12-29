import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutoffElevation, lowBeamIntensity } from '../src/scene/low-beam.js';

const LAMP_HEIGHT = 0.64;
const degrees = (radians) => (radians * 180) / Math.PI;

const wallBrightness = ({ distance, height, side = 0 }) => {
  const azimuth = degrees(Math.atan2(side, distance));
  const elevation = degrees(Math.atan2(height - LAMP_HEIGHT, Math.hypot(distance, side)));
  return lowBeamIntensity(azimuth, elevation) / (distance ** 2 + side ** 2);
};
const cutoffHeight = (distance) =>
  LAMP_HEIGHT + distance * Math.tan((cutoffElevation(0) * Math.PI) / 180);

test('越靠近牆，光斑越亮', () => {
  const at = (distance) => wallBrightness({ distance, height: 0.6 });
  assert.ok(at(1) > 3 * at(2));
  assert.ok(at(2) > 3 * at(4));
});

test('越靠近牆，光斑越窄：離燈半公尺處相對變暗', () => {
  const falloff = (distance) =>
    wallBrightness({ distance, height: 0.55, side: 0.5 }) /
    wallBrightness({ distance, height: 0.55 });
  assert.ok(falloff(1) < 0.5 * falloff(3));
});

test('截止線：越靠近牆越接近燈的高度，線上方是暗的', () => {
  assert.ok(cutoffHeight(1) > cutoffHeight(5));
  assert.ok(cutoffHeight(1) < LAMP_HEIGHT);
  const above = wallBrightness({ distance: 3, height: 1.2 });
  const below = wallBrightness({ distance: 3, height: 0.55 });
  assert.ok(below > 8 * above);
});
