import * as THREE from 'three';
import { renderer } from './renderer.js';

const LEVELS = 6;
const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const createPass = (fragmentShader, blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({
    uniforms: { image: { value: null }, texel: { value: new THREE.Vector2() } },
    depthTest: false,
    depthWrite: false,
    blending,
    vertexShader,
    fragmentShader: `uniform sampler2D image; uniform vec2 texel; varying vec2 vUv;\n${fragmentShader}`,
  });

/** 縮小一半：取 13 點平均，亮點移動時才不會閃 */
const shrink = createPass(`
  vec3 at(float x, float y) { return min(texture2D(image, vUv + texel * vec2(x, y)).rgb, vec3(60.0)); }
  void main() {
    vec3 middle = at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
    vec3 cross = at(0.0, -2.0) + at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, 2.0);
    vec3 corners = at(-2.0, -2.0) + at(2.0, -2.0) + at(-2.0, 2.0) + at(2.0, 2.0);
    gl_FragColor = vec4(at(0.0, 0.0) * 0.125 + middle * 0.125 + cross * 0.0625 + corners * 0.03125, 1.0);
  }`);
const spread = createPass(
  `
  vec3 at(float x, float y) { return texture2D(image, vUv + texel * vec2(x, y)).rgb; }
  void main() {
    vec3 sum = at(0.0, 0.0) * 4.0 + (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0
      + at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
    gl_FragColor = vec4(sum / 16.0, 1.0);
  }`,
  THREE.AdditiveBlending,
);

const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
const camera = new THREE.Camera();

function draw(material, from, to) {
  material.uniforms.image.value = from;
  material.uniforms.texel.value.set(1 / from.image.width, 1 / from.image.height);
  quad.material = material;
  renderer.setRenderTarget(to);
  renderer.render(quad, camera);
}

let levels = [];

export function resizeBloom(width, height) {
  levels.forEach((level) => level.dispose());
  levels = Array.from({ length: LEVELS }, (_, i) => {
    const scale = 2 ** (i + 1);
    const size = [width, height].map((length) => Math.max(1, Math.round(length / scale)));
    return new THREE.WebGLRenderTarget(...size, { type: THREE.HalfFloatType, depthBuffer: false });
  });
}

/** 鏡頭與空氣把亮光暈開的部分：逐層縮小，再逐層疊回來。回傳半解析度的貼圖 */
export function renderBloom(image) {
  levels.forEach((level, i) => draw(shrink, i ? levels[i - 1].texture : image, level));
  for (let i = LEVELS - 1; i > 0; i--) draw(spread, levels[i].texture, levels[i - 1]);
  return levels[0].texture;
}

/** 疊了幾層，混回畫面時要除掉 */
export const BLOOM_LAYERS = LEVELS;
