import * as THREE from 'three';
import { mirrors } from './mirrors.js';

const WIDTH = 1536;
const HEIGHT = 960;
const CAR_COLUMN_X = WIDTH * 0.17;
const canvas = document.createElement('canvas');
canvas.width = WIDTH;
canvas.height = HEIGHT;
const c = canvas.getContext('2d');
const texture = new THREE.CanvasTexture(canvas);
texture.colorSpace = THREE.SRGBColorSpace;
texture.anisotropy = 16;

export const createScreenMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: {
      ui: { value: texture },
      rear: { value: mirrors.rear.texture },
      left: { value: mirrors.left.texture },
      right: { value: mirrors.right.texture },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D ui, rear, left, right;
      varying vec2 vUv;
      const vec2 ASPECT = vec2(1.6, 1.0);
      const float RADIUS = 0.018;

      vec3 insetCamera(vec3 base, sampler2D camera, vec2 p, vec4 area) {
        vec2 size = area.zw * ASPECT;
        vec2 d = abs((p - area.xy) * ASPECT - size * 0.5) - size * 0.5 + RADIUS;
        float edge = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - RADIUS;
        vec2 uv = (p - area.xy) / area.zw;
        vec3 view = texture2D(camera, vec2(1.0 - uv.x, uv.y)).rgb * 0.62;
        return mix(view, base, smoothstep(-0.0015, 0.0015, edge));
      }

      void main() {
        vec2 p = vec2(vUv.x, 1.0 - vUv.y);
        vec3 color = vec3(0.0075, 0.008, 0.0085);
        color = insetCamera(color, rear, p, vec4(0.355, 0.395, 0.632, 0.585));
        color = insetCamera(color, left, p, vec4(0.355, 0.115, 0.305, 0.262));
        color = insetCamera(color, right, p, vec4(0.682, 0.115, 0.305, 0.262));
        vec4 overlay = texture2D(ui, p);
        gl_FragColor = vec4(mix(color, overlay.rgb * 0.22, overlay.a), 1.0);
      }`,
  });

function text(content, x, y, { size, weight = 500, color = '#8b9396', align = 'center' }) {
  c.font = `${weight} ${size}px -apple-system, "PingFang TC", sans-serif`;
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(content, x, y);
}

function fill(color, build) {
  c.fillStyle = color;
  c.beginPath();
  build();
  c.fill();
}

const warningColor = (distance, normal) =>
  distance < 0.3 ? '#ff5a44' : distance < 0.7 ? '#f0b23c' : normal;

export function drawTouchscreen({ gear, vehicle, nearest }) {
  c.clearRect(0, 0, WIDTH, HEIGHT);
  [...'PRND'].forEach((g, i) =>
    text(g, 44 + i * 50, 70, {
      size: 36,
      weight: 700,
      color: g === gear ? '#fff' : '#565d61',
      align: 'left',
    }),
  );
  text('78%', 506, 66, { size: 28, color: '#c9cfd0', align: 'right' });
  c.strokeStyle = '#8b9396';
  c.lineWidth = 3;
  c.strokeRect(402, 44, 42, 22);
  c.fillStyle = '#7fd18b';
  c.fillRect(405, 47, 29, 16);
  text((Math.abs(vehicle.speed) * 3.6).toFixed(0), CAR_COLUMN_X, 206, { size: 128, color: '#fff' });
  text('km/h', CAR_COLUMN_X, 246, { size: 26 });

  c.save();
  c.translate(CAR_COLUMN_X, 520);
  c.scale(0.92, 0.92);
  drawCarFromAbove();
  if (nearest.distance < 1.6) drawProximity(warningColor(nearest.distance, '#7f898d'));
  c.restore();
  if (nearest.distance < 2) {
    text(`${Math.round(nearest.distance * 100)} 公分`, CAR_COLUMN_X, 812, {
      size: 34,
      weight: 600,
      color: warningColor(nearest.distance, '#9aa3a6'),
    });
    text(nearest.name, CAR_COLUMN_X, 848, { size: 24 });
  }

  c.fillStyle = '#121415';
  c.fillRect(0, HEIGHT * 0.908, WIDTH, HEIGHT * 0.092);
  for (const x of [120, WIDTH - 120]) text('22.0°', x, 928, { size: 36, color: '#dfe3e3' });
  ['#3a6fd8', '#2f9e5b', '#c9cfd0', '#d8493f', '#8b9396', '#e0a92e'].forEach((color, i) =>
    fill(color, () => c.roundRect(502 + i * 94, 890, 50, 50, 13)),
  );
  texture.needsUpdate = true;
}

function drawCarFromAbove() {
  for (const side of [-1, 1]) {
    fill('#c4c8c9', () => c.ellipse(side * 88, -72, 17, 10, side * 0.25, 0, Math.PI * 2));
  }
  const body = c.createLinearGradient(-74, 0, 74, 0);
  for (const [stop, color] of [
    [0, '#aeb3b5'],
    [0.18, '#e9ebeb'],
    [0.5, '#fbfbfb'],
    [0.82, '#e9ebeb'],
    [1, '#aeb3b5'],
  ]) {
    body.addColorStop(stop, color);
  }
  fill(body, () => {
    c.moveTo(-46, -186);
    c.quadraticCurveTo(0, -208, 46, -186);
    c.bezierCurveTo(76, -166, 76, -120, 76, -70);
    c.lineTo(76, 120);
    c.bezierCurveTo(76, 160, 66, 184, 44, 190);
    c.quadraticCurveTo(0, 200, -44, 190);
    c.bezierCurveTo(-66, 184, -76, 160, -76, 120);
    c.lineTo(-76, -70);
    c.bezierCurveTo(-76, -120, -76, -166, -46, -186);
  });
  const glass = '#14181a';
  fill(glass, () => {
    c.moveTo(-60, -78);
    c.quadraticCurveTo(0, -112, 60, -78);
    c.lineTo(50, -26);
    c.quadraticCurveTo(0, -40, -50, -26);
  });
  fill('#1d2224', () => c.roundRect(-50, -20, 100, 112, 12));
  fill(glass, () => {
    c.moveTo(-50, 98);
    c.lineTo(50, 98);
    c.lineTo(56, 142);
    c.quadraticCurveTo(0, 162, -56, 142);
  });
  for (const side of [-1, 1]) {
    fill(glass, () => {
      c.moveTo(side * 66, -66);
      c.lineTo(side * 56, -18);
      c.lineTo(side * 56, 92);
      c.lineTo(side * 64, 128);
    });
  }
  c.fillStyle = '#e0302a';
  c.fillRect(-62, 176, 124, 6);
}

function drawProximity(color) {
  c.strokeStyle = color;
  c.lineWidth = 8;
  c.lineCap = 'round';
  for (const [radius, alpha] of [
    [222, 1],
    [244, 0.55],
  ]) {
    c.globalAlpha = alpha;
    for (const direction of [0.5, -0.5]) {
      c.beginPath();
      c.arc(0, 0, radius, Math.PI * (direction - 0.13), Math.PI * (direction + 0.13));
      c.stroke();
    }
  }
}
