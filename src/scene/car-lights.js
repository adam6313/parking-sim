import * as THREE from 'three';
import { renderer } from '../render/renderer.js';
import { lowBeamIntensity } from './low-beam.js';

/** 以車庫地面約 100 lux 換算：1 燭光等於多少場景光強 */
const CANDELA = 0.0027;
const RED_LUMINANCE = 0.2126;
const HEADLIGHT_PEAK = 5000 * CANDELA;
const TAIL_LAMP = (6 * CANDELA) / RED_LUMINANCE;
const BRAKE_LAMP = (120 * CANDELA) / RED_LUMINANCE;
const REVERSE_LAMP = 300 * CANDELA;

const HEADLIGHT_CONE = 40;
/** 光型圖比光錐寬一點，光錐邊緣才不會取到圖外 */
const LOW_BEAM_MAP_SCALE = 1.1;
const SIDES = [-1, 1];
const PHYSICAL_DECAY = 2;
const { degToRad, radToDeg } = THREE.MathUtils;

/** 車身座標見 player-car.js。燈的位置取自模型的燈組 */
export function createCarLights(body) {
  const lowBeam = createLowBeamTexture();
  const headlights = SIDES.map((side) =>
    addLamp(body, {
      position: [3.66, 0.64, side * 0.76],
      aim: [1, 0, 0],
      color: 0xf2f6ff,
      intensity: HEADLIGHT_PEAK,
      range: 30,
      coneAngle: HEADLIGHT_CONE,
      map: lowBeam,
    }),
  );
  headlights.forEach(castShadows);
  const tailLamps = SIDES.map((side) =>
    addLamp(body, {
      position: [-1.02, 0.98, side * 0.66],
      aim: [-1, -0.05, 0],
      color: 0xff0300,
      range: 6,
      coneAngle: 78,
    }),
  );
  const reverseLamps = SIDES.map((side) =>
    addLamp(body, {
      position: [-1.02, 0.52, side * 0.61],
      aim: [-1, -0.08, 0],
      color: 0xf4f7ff,
      range: 8,
      coneAngle: 72,
    }),
  );

  const staleShadows = [];
  return {
    /** isBroken(position) 說這個位置的燈是不是撞壞了 */
    update({ isBraking, isReversing, isBroken }) {
      const shine = (lamps, intensity) => {
        for (const lamp of lamps) {
          const { x, y, z } = lamp.position;
          lamp.intensity = isBroken([x, -z, y]) ? 0 : intensity;
        }
      };
      shine(headlights, HEADLIGHT_PEAK);
      shine(tailLamps, isBraking ? BRAKE_LAMP : TAIL_LAMP);
      shine(reverseLamps, isReversing ? REVERSE_LAMP : 0);
    },
    invalidateShadows() {
      staleShadows.push(...headlights.filter((lamp) => !staleShadows.includes(lamp)));
    },
    refreshOneShadow() {
      const lamp = staleShadows.shift();
      if (!lamp) return;
      lamp.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
    },
  };
}

function addLamp(body, { position, aim, color, intensity = 0, range, coneAngle, map = null }) {
  const lamp = new THREE.SpotLight(color, intensity, range, degToRad(coneAngle));
  lamp.decay = PHYSICAL_DECAY;
  lamp.penumbra = 1;
  lamp.map = map;
  lamp.position.set(...position);
  lamp.target.position.set(...aim).add(lamp.position);
  lamp.layers.enableAll();
  body.add(lamp, lamp.target);
  return lamp;
}

function castShadows(lamp) {
  lamp.castShadow = true;
  lamp.shadow.autoUpdate = false;
  lamp.shadow.focus = LOW_BEAM_MAP_SCALE;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.camera.near = 0.2;
  lamp.shadow.bias = -0.0008;
  lamp.shadow.normalBias = 0.03;
  lamp.shadow.radius = 2;
}

/** 光型投影在一個正對前方的平面上 */
function createLowBeamTexture() {
  const size = 512;
  const edge = Math.tan(degToRad(HEADLIGHT_CONE * LOW_BEAM_MAP_SCALE));
  const angleAt = (pixel) => radToDeg(Math.atan((((pixel + 0.5) / size) * 2 - 1) * edge));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = Math.round(255 * lowBeamIntensity(angleAt(x), angleAt(y)));
      data.fill(value, (y * size + x) * 4, (y * size + x + 1) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
