import * as THREE from 'three';
import { LAYER, scene } from '../render/renderer.js';
import { playerCar } from './player-car.js';

const SAMPLES = 120;

function createRibbon(color, opacity) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(SAMPLES * 2 * 3), 3),
  );
  const index = [];
  for (let i = 0; i < SAMPLES - 1; i++) {
    const a = 2 * i;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ribbon = new THREE.Mesh(geometry, material);
  ribbon.frustumCulled = false;
  return ribbon;
}

function shapeRibbon(ribbon, { width, height, offset = 0, pointAt }) {
  const { position } = ribbon.geometry.attributes;
  for (let i = 0; i < SAMPLES; i++) {
    const { x, y, heading } = pointAt(i / (SAMPLES - 1));
    [-width / 2, width / 2].forEach((edge, side) => {
      const o = offset + edge;
      const px = x - o * Math.sin(heading);
      const py = y + o * Math.cos(heading);
      position.setXYZ(i * 2 + side, px, height, -py);
    });
  }
  position.needsUpdate = true;
}

const reverseGuides = [-0.98, 0.98].map((offset) => {
  const ribbon = createRibbon(0xffb020, 0.95);
  ribbon.layers.set(LAYER.guides);
  playerCar.add(ribbon);
  return { ribbon, offset };
});

export function updateReverseGuides(curvature) {
  const pointAt = (t) => {
    const s = -4.6 + t * 11;
    const heading = curvature * s;
    if (Math.abs(curvature) < 1e-4) return { x: s, y: 0, heading };
    return {
      x: Math.sin(heading) / curvature,
      y: (1 - Math.cos(heading)) / curvature,
      heading,
    };
  };
  for (const { ribbon, offset } of reverseGuides) {
    shapeRibbon(ribbon, { width: 0.06, height: 0.025, offset, pointAt });
  }
}

const route = new THREE.Group();
scene.add(route);

export function hideRoute() {
  route.children.forEach(({ geometry, material }) => {
    geometry.dispose();
    material.dispose();
  });
  route.clear();
}

export function showRoute(points) {
  hideRoute();
  for (const segment of splitByDirection(points)) {
    const color = segment.direction > 0 ? 0x2fbf9f : 0xe0603f;
    const ribbon = createRibbon(color, 0.6);
    const pointAt = (t) => {
      const { x, y, th } = segment.points[Math.round(t * (segment.points.length - 1))];
      return { x, y, heading: th };
    };
    shapeRibbon(ribbon, { width: 0.1, height: 0.02, pointAt });
    route.add(ribbon);
  }
}

function splitByDirection([start, ...rest]) {
  const segments = [{ direction: start.direction, points: [start] }];
  let previous = start;
  for (const point of rest) {
    if (point.direction !== segments.at(-1).direction) {
      segments.push({ direction: point.direction, points: [previous] });
    }
    segments.at(-1).points.push(point);
    previous = point;
  }
  return segments;
}
