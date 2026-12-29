import * as THREE from 'three';
import { renderer } from './renderer.js';

const material = new THREE.ShaderMaterial({
  uniforms: {
    image: { value: null },
    pixel: { value: new THREE.Vector2() },
    time: { value: 0 },
    film: { value: 1 },
  },
  depthTest: false,
  depthWrite: false,
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D image;
    uniform vec2 pixel;
    uniform float time, film;
    varying vec2 vUv;

    float noise(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec3 color = texture2D(image, vUv).rgb;
      vec3 around = 0.25 * (
        texture2D(image, vUv + vec2(pixel.x, 0.0)).rgb + texture2D(image, vUv - vec2(pixel.x, 0.0)).rgb +
        texture2D(image, vUv + vec2(0.0, pixel.y)).rgb + texture2D(image, vUv - vec2(0.0, pixel.y)).rgb);
      color = max(color + (color - min(around, color * 2.0 + 0.02)) * 0.22, 0.0);
      vec2 fromCenter = vUv - 0.5;
      color *= 1.0 - film * 0.12 * smoothstep(0.12, 0.62, dot(fromCenter, fromCenter));
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      float luma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      color = max(mix(vec3(luma), gl_FragColor.rgb, 1.1), 0.0);
      gl_FragColor.rgb = pow(color, vec3(1.06)) * vec3(0.985, 1.0, 1.015);
      #include <colorspace_fragment>
      gl_FragColor.rgb += (noise(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.022 * film;
    }`,
});
const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
screen.frustumCulled = false;
const camera = new THREE.Camera();

export function drawGraded(image, { dt, film }) {
  const { uniforms } = material;
  uniforms.image.value = image;
  uniforms.pixel.value.set(1 / image.width, 1 / image.height);
  uniforms.time.value += dt;
  uniforms.film.value = film ? 1 : 0;
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(screen, camera);
}
