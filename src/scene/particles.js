import * as THREE from 'three';
import { LAYER, scene, toWorld } from '../render/renderer.js';
import { createQuadPool } from './quad-pool.js';

const GRAVITY = 9.8;
const MOST_SPARKS = 300;
const MOST_PUFFS = 80;
const SPARK_TRAIL = 0.022;
const SPARK_WIDTH = 0.0035;

const between = (min, max) => min + (max - min) * Math.random();

const sparkQuads = createQuadPool({
  most: MOST_SPARKS,
  attributes: { from: 3, to: 3, heat: 1 },
  material: new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec2 corner;
      attribute vec3 from, to;
      attribute float heat;
      varying vec2 vCorner;
      varying float vHeat;
      void main() {
        vCorner = corner;
        vHeat = heat;
        vec3 at = mix(from, to, corner.x);
        vec3 side = normalize(cross(to - from + 1e-5, cameraPosition - at));
        float width = ${SPARK_WIDTH} * (1.0 + 0.25 * distance(cameraPosition, at));
        gl_Position = projectionMatrix * viewMatrix * vec4(at + side * (corner.y - 0.5) * width, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vCorner;
      varying float vHeat;
      void main() {
        float shape = vCorner.x * (1.0 - pow(abs(2.0 * vCorner.y - 1.0), 2.0));
        vec3 color = mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.72, 0.36), vHeat);
        gl_FragColor = vec4(color * shape * vHeat * 9.0, 1.0);
      }`,
  }),
});

const puffQuads = createQuadPool({
  most: MOST_PUFFS,
  attributes: { center: 3, look: 4, tint: 3 },
  material: new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec2 corner;
      attribute vec3 center, tint;
      attribute vec4 look; // 半徑、不透明度、轉角、亂數
      varying vec2 vCorner;
      varying vec3 vTint;
      varying float vOpacity, vSeed, vHeight;
      void main() {
        vCorner = corner * 2.0 - 1.0;
        vTint = tint;
        vOpacity = look.y;
        vSeed = look.w;
        float c = cos(look.z), s = sin(look.z);
        vec4 position = viewMatrix * vec4(center, 1.0);
        position.xy += mat2(c, s, -s, c) * vCorner * look.x;
        vHeight = (inverse(viewMatrix) * position).y;
        gl_Position = projectionMatrix * position;
      }`,
    fragmentShader: `
      varying vec2 vCorner;
      varying vec3 vTint;
      varying float vOpacity, vSeed, vHeight;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
          mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 p = vCorner * 2.2 + vSeed * 37.0;
        float cloud = 0.6 * noise(p) + 0.4 * noise(p * 2.3);
        float edge = 1.0 - smoothstep(0.15, 1.0, length(vCorner) + 0.45 * (cloud - 0.5));
        float aboveFloor = smoothstep(0.0, 0.16, vHeight);
        gl_FragColor = vec4(vTint, vOpacity * edge * aboveFloor * (0.5 + 0.7 * cloud));
      }`,
  }),
});
puffQuads.mesh.renderOrder = 5;
scene.add(sparkQuads.mesh, puffQuads.mesh);
export const hideParticles = (isHidden) => {
  sparkQuads.mesh.visible = !isHidden;
  puffQuads.mesh.visible = !isHidden;
};

let sparks = [];
let puffs = [];

/** position、velocity 是車庫座標 */
export function addSparks({ position, velocity, count }) {
  const [vx, vy, vz] = velocity;
  const speed = Math.hypot(vx, vy);
  for (let i = 0; i < count && sparks.length < MOST_SPARKS; i++) {
    const share = between(0.25, 1.05);
    const spread = speed * 0.3 + 0.4;
    sparks.push({
      position: toWorld(...position),
      velocity: toWorld(
        vx * share + between(-spread, spread),
        vy * share + between(-spread, spread),
        vz + between(-0.6, 2.2),
      ),
      life: 1,
      fading: 1 / between(0.18, 0.75),
    });
  }
}

/** tint 是顏色與亮度，rise 是往上飄多快（公尺／秒） */
export function addPuff({
  position,
  velocity = [0, 0],
  radius,
  opacity,
  tint,
  seconds,
  rise = 0.15,
}) {
  if (puffs.length >= MOST_PUFFS) puffs.shift();
  puffs.push({
    position: toWorld(...position),
    velocity: toWorld(velocity[0] * 0.4, velocity[1] * 0.4, rise),
    ...{ radius, opacity, tint, life: 1, fading: 1 / seconds },
    ...{ angle: between(0, 6), turning: between(-0.5, 0.5), seed: Math.random() },
  });
}

export function moveParticles(dt) {
  if (sparks.length) moveSparks(dt);
  if (puffs.length) movePuffs(dt);
}

function moveSparks(dt) {
  for (const spark of sparks) {
    spark.life -= spark.fading * dt;
    spark.velocity.y -= GRAVITY * dt;
    spark.position.addScaledVector(spark.velocity, dt);
    if (spark.position.y < 0.01 && spark.velocity.y < 0) {
      spark.position.y = 0.01;
      spark.velocity.multiplyScalar(0.6);
      spark.velocity.y *= -0.6;
    }
  }
  sparks = sparks.filter(({ life }) => life > 0);
  sparkQuads.clear();
  for (const { position, velocity, life } of sparks) {
    const tail = position.clone().addScaledVector(velocity, -SPARK_TRAIL);
    sparkQuads.write({ from: tail.toArray(), to: position.toArray(), heat: [life] });
  }
}

function movePuffs(dt) {
  for (const puff of puffs) {
    puff.life -= puff.fading * dt;
    puff.velocity.multiplyScalar(Math.exp(-2.5 * dt));
    puff.position.addScaledVector(puff.velocity, dt);
    puff.angle += puff.turning * dt;
  }
  puffs = puffs.filter(({ life }) => life > 0);
  puffQuads.clear();
  for (const { position, radius, opacity, tint, life, angle, seed } of puffs) {
    const grown = radius * (1 + 2.2 * (1 - life ** 2));
    const look = [grown, opacity * Math.min(1, (1 - life) * 10) * life ** 1.5, angle, seed];
    puffQuads.write({ center: position.toArray(), look, tint });
  }
}

export function clearParticles() {
  sparks = [];
  puffs = [];
  sparkQuads.clear();
  puffQuads.clear();
}
