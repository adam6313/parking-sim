import * as THREE from 'three';
import { canvasTexture } from '../assets.js';
import { standard } from '../render/materials.js';

const INK = '#14181b';
const GLYPH_STROKES = {
  E: ['1,0 0,0 0,2 1,2', '0,1 .86,1'],
  0: ['.26,0 .74,0 1,.28 1,1.72 .74,2 .26,2 0,1.72 0,.28 .26,0 .74,0'],
};

function drawTaiwaneseEvPlate(c, w, h, letters, digits) {
  c.beginPath();
  c.roundRect(4, 4, w - 8, h - 8, 30);
  c.fillStyle = '#eef1f1';
  c.fill();
  c.lineWidth = 5;
  c.strokeStyle = '#cfd6d9';
  c.stroke();

  c.fillStyle = '#22272b';
  c.font = '600 50px "PingFang TC", "Heiti TC", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  [...'電動車'].forEach((char, i) => c.fillText(char, w / 2 + (i - 1) * 138, 66));

  for (const x of [w * 0.235, w * 0.765]) {
    c.fillStyle = '#15191b';
    c.beginPath();
    c.roundRect(x - 34, 52, 68, 26, 13);
    c.fill();
    const shine = c.createRadialGradient(x - 6, 58, 2, x, 64, 21);
    shine.addColorStop(0, '#fff');
    shine.addColorStop(1, '#7f8587');
    c.fillStyle = shine;
    c.beginPath();
    c.arc(x, 64, 20, 0, Math.PI * 2);
    c.fill();
  }

  const glyph = { width: 96, gap: 48, top: 146, half: 129 };
  const dotGap = 68;
  const count = letters.length + digits.length;
  let x = (w - count * glyph.width - (count - 2) * glyph.gap - dotGap) / 2;
  const drawText = (text) => {
    for (const char of text) {
      for (const stroke of GLYPH_STROKES[char]) {
        c.beginPath();
        for (const point of stroke.split(' ')) {
          const [px, py] = point.split(',').map(Number);
          c.lineTo(x + px * glyph.width, glyph.top + py * glyph.half);
        }
        c.stroke();
      }
      x += glyph.width + glyph.gap;
    }
  };
  c.strokeStyle = INK;
  c.lineWidth = 27;
  c.lineJoin = 'round';
  drawText(letters);
  x -= glyph.gap;
  c.fillStyle = INK;
  c.fillRect(x + dotGap / 2 - 11, 268, 22, 24);
  x += dotGap;
  drawText(digits);
}

export function createPlates({ letters, digits }) {
  const map = canvasTexture(1140, 480, (c, w, h) => drawTaiwaneseEvPlate(c, w, h, letters, digits));
  const face = standard({ map, roughness: 0.42, transparent: true, alphaTest: 0.5 });
  const back = standard({ color: 0xb9bdbf, roughness: 0.4, metalness: 0.6 });
  const mounts = [
    { x: 3.752, y: 0.552, rotation: 0 },
    { x: -1.004, y: 0.525, rotation: Math.PI },
  ];
  const plates = mounts.map(({ x, y, rotation }) => {
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.16), face);
    front.position.x = 0.0032;
    front.rotation.y = Math.PI / 2;
    const plate = new THREE.Group();
    plate.add(new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.152, 0.37), back), front);
    plate.position.set(x, y, 0);
    plate.rotation.y = rotation;
    return plate;
  });
  return { plates, materials: [face, back] };
}
