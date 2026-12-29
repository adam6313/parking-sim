import * as THREE from 'three';
import { canvasTexture } from '../assets.js';
import { standard } from '../render/materials.js';
import { LAYER, scene, toWorld } from '../render/renderer.js';

const FONT = '"PingFang TC", sans-serif';

export function createLabel(text, { width, height, background, color, glow }) {
  const isVertical = height > width;
  const draw = (c, w, h) => {
    if (background) {
      c.fillStyle = background;
      c.fillRect(0, 0, w, h);
    }
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (!isVertical) {
      c.font = `600 ${h * 0.62}px ${FONT}`;
      c.fillText(text, w / 2, h / 2);
      return;
    }
    c.font = `700 ${w * 0.62}px ${FONT}`;
    [...text].forEach((char, i) =>
      c.fillText(char, w / 2, (h * (i + 0.62)) / (text.length + 0.25)),
    );
  };
  const map = canvasTexture(512, Math.round((512 * height) / width), draw);
  const material = glow
    ? new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(glow) })
    : standard({ map, transparent: !background, roughness: 0.5 });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
}

export function addGarageSigns() {
  const building = createLabel('B棟 B2F', { width: 1.7, height: 0.42, color: '#5d6472' });
  building.position.copy(toWorld(-3, -10.885, 2.5));
  building.rotation.y = Math.PI;

  const exitStyle = { width: 0.72, height: 0.24, background: '#0f8f4a', color: '#fff', glow: 0.55 };
  const northExit = createLabel('← 出口', exitStyle);
  northExit.position.copy(toWorld(-9.4, 9.2, 2.42));
  const southExit = createLabel('出口 →', exitStyle);
  southExit.position.copy(toWorld(-9.4, -3.2, 2.42));
  southExit.rotation.y = Math.PI;
  [northExit, southExit].forEach((exit) => exit.layers.set(LAYER.ceiling));

  const extinguisher = createLabel('滅火器', {
    width: 0.1,
    height: 0.32,
    background: '#ad1c22',
    color: '#fff',
  });
  extinguisher.position.copy(toWorld(2.786, 2.69, 0.7));
  extinguisher.rotation.y = -Math.PI / 2;

  scene.add(building, northExit, southExit, extinguisher);
}
