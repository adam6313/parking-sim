/** 留在車庫裡的痕跡：地上的胎痕、牆與柱子上的刮痕。都是把底下的顏色變暗 */
import * as THREE from 'three';
import { scene, toWorld } from '../render/renderer.js';
import { fromCarToGarage } from '../sim/geometry.js';
import { createQuadPool } from './quad-pool.js';

const MOST_SKIDS = 1600;
const MOST_SCRAPES = 2400;
const TYRE_WIDTH = 0.2;
const ABOVE_FLOOR = 0.004;
const OFF_WALL = 0.004;
const SLIDING = { from: 0.6, full: 3 };
const SHORTEST_SKID = 0.04;
const SCRAPE_SPACING = 0.014;
const FULL_PRESSURE = 6000;
const LEAST_SLIDE = 0.0006;

const darkening = (fragment) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    vertexShader: `
      attribute vec2 corner;
      attribute vec3 place;
      attribute vec2 along; // 沿著痕跡的位置（公尺）、濃度
      varying vec2 vCorner, vAlong;
      void main() {
        vCorner = corner;
        vAlong = along;
        gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vCorner, vAlong;
      float hash(float p) { return fract(sin(p * 127.1) * 43758.5453); }
      float noise(float p) { return mix(hash(floor(p)), hash(floor(p) + 1.0), smoothstep(0.0, 1.0, fract(p))); }
      void main() {
        ${fragment}
        gl_FragColor = vec4(shade, 1.0);
      }`,
  });

const skids = createQuadPool({
  most: MOST_SKIDS,
  attributes: { place: 3, along: 2 },
  material: darkening(`
    float across = vCorner.y;
    float tread = 0.72 + 0.28 * noise(across * 9.0) - 0.35 * smoothstep(0.42, 0.5, abs(fract(across * 4.0) - 0.5));
    float edge = smoothstep(0.0, 0.1, across) * smoothstep(1.0, 0.9, across);
    float skips = 0.75 + 0.25 * noise(vAlong.x * 24.0);
    vec3 shade = vec3(1.0 - 0.82 * vAlong.y * tread * edge * skips);`),
});
const scrapes = createQuadPool({
  most: MOST_SCRAPES,
  attributes: { place: 3, along: 2 },
  material: darkening(`
    float across = 1.0 - pow(2.0 * vCorner.y - 1.0, 2.0);
    float strand = floor(vCorner.y * 5.0) * 3.7;
    float skips = smoothstep(0.25, 0.75, 0.55 * noise(vAlong.x * 9.0 + strand) + 0.45 * noise(vAlong.x * 70.0 - strand));
    vec3 shade = 1.0 - vAlong.y * across * skips * vec3(0.6, 0.62, 0.64);`),
});
for (const { mesh } of [skids, scrapes]) {
  mesh.renderOrder = -1;
  scene.add(mesh);
}

let trails = {};

/** 打滑的輪子在地上留下胎痕 */
export function markSkids({ pose, wheels }) {
  for (const { id, forward, left, steer, sliding } of wheels) {
    const strength = THREE.MathUtils.clamp(
      (sliding - SLIDING.from) / (SLIDING.full - SLIDING.from),
      0,
      1,
    );
    if (!strength) {
      delete trails[id];
      continue;
    }
    const across = [-Math.sin(steer), Math.cos(steer)].map((n) => (n * TYRE_WIDTH) / 2);
    const [inner, outer] = fromCarToGarage(pose, [
      [forward - across[0], left - across[1]],
      [forward + across[0], left + across[1]],
    ]).map(([x, y]) => toWorld(x, y, ABOVE_FLOOR).toArray());
    const last = trails[id];
    if (!last) {
      trails[id] = { inner, outer, strength, travelled: 0 };
      continue;
    }
    const moved = Math.hypot(inner[0] - last.inner[0], inner[2] - last.inner[2]);
    if (moved < SHORTEST_SKID) continue;
    const travelled = last.travelled + moved;
    const [before, now] = [
      [last.travelled, last.strength],
      [travelled, strength],
    ];
    skids.write({
      place: [last.inner, inner, outer, last.outer],
      along: [before, now, now, before],
    });
    trails[id] = { inner, outer, strength, travelled };
  }
}

/** 車身刮過牆或柱子的那一面 */
export function markBuilding({ obstacle, own, region, normal, force, slid, closing }) {
  const hasSlid = slid > LEAST_SLIDE;
  if (!hasSlid && closing < 0.3) return;
  const facesX = Math.abs(normal[0]) > Math.abs(normal[1]);
  const { bounds } = obstacle.solids[0];
  const isHighSide = (facesX ? normal[0] : normal[1]) > 0;
  const [low, high] = facesX ? [bounds.x0, bounds.x1] : [bounds.y0, bounds.y1];
  const wall = isHighSide ? high + OFF_WALL : low - OFF_WALL;
  const [start, end] = facesX ? [bounds.y0, bounds.y1] : [bounds.x0, bounds.x1];
  const touched = region.map((point) => point[facesX ? 1 : 0]);
  const from = Math.max(start, Math.min(...touched) - 0.01);
  const to = Math.min(end, Math.max(...touched) + 0.01);
  if (to <= from) return;

  const pressure = hasSlid ? Math.min(1, force / FULL_PRESSURE) : Math.min(1, closing / 4);
  const at = (along, height) =>
    (facesX ? toWorld(wall, along, height) : toWorld(along, wall, height)).toArray();
  const [bottom, top] = [Math.max(0.02, own.bottom), Math.min(own.top, 1.4)];
  const count = Math.ceil((top - bottom) / SCRAPE_SPACING);
  for (let i = 0; i < count; i++) {
    const random = (k) => THREE.MathUtils.seededRandom(own.bottom * 977 + i * 17 + k);
    if (random(1) < 0.35) continue;
    const height = bottom + (top - bottom) * random(2);
    const width = random(3) < 0.15 ? 0.03 + 0.05 * random(4) : 0.003 + 0.01 * random(5) ** 2;
    const strength = (pressure * (0.2 + 0.6 * random(6)) * 0.01) / Math.max(0.01, width / 3);
    scrapes.write({
      place: [at(from, height), at(to, height), at(to, height + width), at(from, height + width)],
      along: [
        [from + i, strength],
        [to + i, strength],
        [to + i, strength],
        [from + i, strength],
      ],
    });
  }
}

export function cleanSurfaces() {
  trails = {};
  skids.clear();
  scrapes.clear();
}
