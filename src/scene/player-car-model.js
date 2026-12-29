import * as THREE from 'three';
import { DATA, TILED, flipV, loadModel, loadTexture } from '../assets.js';
import {
  CABIN_TEXTURES,
  createCabinMaterial,
  createCarMaterial,
  isCabinPart,
  luminous,
} from '../render/materials.js';
import { LAYER } from '../render/renderer.js';
import { cabinLight, withDamage } from '../render/shaders.js';
import { CAR, DOORS } from '../sim/geometry.js';
import { PLAYER, shapeOf } from '../sim/surroundings.js';
import baked from './baked.json' with { type: 'json' };
import { createCarLights } from './car-lights.js';
import { createDamage } from './damage.js';
import { createGroundShadow, createShadow } from './decals.js';
import { createPlates } from './license-plate.js';
import { mirrors } from './mirrors.js';
import { dress, paintOf } from './paints.js';
import { createSideMirrors } from './side-mirrors.js';
import { createScreenMaterial } from './touchscreen.js';

const WHEELS = ['fl', 'fr', 'rl', 'rr'];
const STEERING_COLUMN = { position: new THREE.Vector3(1.8, 0.93, -0.37), tilt: -0.42 };
const CASTS_NO_SHADOW = /^cabin|glass|lens|mirror|touchscreen/;
/** 車門內飾板的背面在模型裡比車門鐵皮還突出，要往車內移 */
const DIRTINESS = 0.55;
const DOOR_LINING_INSET = 0.028;
const INSIDE_CABIN = /^cabin|touchscreen/;

/** 組好車子掛到 body（隨懸吊晃動），影子掛到 chassis（留在地面），回傳之後要動的零件 */
export async function assemblePlayerCar(chassis, body) {
  const [model, normalMaps, shadowMap] = await Promise.all([
    loadModel('model-y'),
    loadCabinTextures(),
    loadTexture('shadows/player', DATA),
  ]);
  const parts = Object.fromEntries(model.children.map((part) => [part.name, part]));
  const pivots = mountParts(parts, body);
  const damage = createDamage({
    center: (CAR.wheelbase + CAR.frontOverhang - CAR.rearOverhang) / 2,
    hood: { from: 1.3, to: 2.26, bottom: 0.72 },
  });
  const materials = finishParts(parts, normalMaps, damage.uniforms);
  measureTailBar(parts.body, materials['tail-bar']);
  cabinLight.value = 2 * Math.PI * baked.cabinLightScale;

  const plates = createPlates({ letters: 'EEE', digits: '0000' });
  body.add(...plates.plates);
  plates.materials.forEach((material) => withDamage(material, damage.uniforms));

  const shadow = createShadow(7, 4, shadowMap);
  shadow.position.set(1.384, 0.005, 0);
  chassis.add(shadow);

  const panels = splitPanels(body, pivots.doors);
  const frontDoor = (side) => pivots.doors[side > 0 ? 'fl' : 'fr'];
  return {
    ...pivots,
    materials,
    damage,
    panels,
    castShadow: createGroundShadow(chassis, shadow),
    sideMirrors: createSideMirrors(body, shapeOf(PLAYER), frontDoor),
    reflectiveMaterials: [...Object.values(materials), ...plates.materials],
    lights: createCarLights(body),
  };
}

async function loadCabinTextures() {
  const entries = CABIN_TEXTURES.map(async (name) => [
    name,
    await loadTexture(`textures/${name}-normal`, { ...DATA, ...TILED }),
  ]);
  return Object.fromEntries(await Promise.all(entries));
}

function mountParts(parts, body) {
  body.add(...Object.values(parts));
  body.updateMatrixWorld(true);

  const doors = {};
  for (const { id, side } of DOORS) {
    parts[`door-panel_${id}`].traverse((mesh) => {
      if (mesh.material?.name !== 'cabin-dark') return;
      const scale = mesh.parent.getWorldScale(new THREE.Vector3());
      mesh.position.z += (side * DOOR_LINING_INSET) / scale.z;
    });
    const hinge = new THREE.Vector3(id.startsWith('f') ? 2.375 : 1.22, 0, -side * 0.93);
    const panels = [parts[`door_${id}`], parts[`door-panel_${id}`], parts[`door-stitching_${id}`]];
    doors[id] = attachToPivot(body, { position: hinge }, panels);
  }
  const wheels = {};
  for (const id of WHEELS) {
    const wheel = parts[`wheel_${id}`];
    const hub = new THREE.Box3().setFromObject(wheel).getCenter(new THREE.Vector3());
    wheels[id] = attachToPivot(body, { position: hub }, [wheel]);
    wheels[id].rotation.order = 'YXZ';
  }
  const steeringWheel = attachToPivot(body, STEERING_COLUMN, [
    parts['steering-wheel'],
    parts['steering-wheel-stitching'],
  ]);
  return { doors, wheels, steeringWheel };
}

/** 損傷貼圖分成車身與四片車門，見 shaders.js 的 PANELS */
function splitPanels(body, doors) {
  const panels = [{ frame: body }];
  for (const door of Object.values(doors)) {
    door.updateMatrix();
    const panel = panels.push({ frame: door, closed: door.matrix.clone() }) - 1;
    door.traverse(({ geometry }) => {
      if (!geometry) return;
      const { count } = geometry.attributes.position;
      const values = new Float32Array(count).fill(panel);
      geometry.setAttribute('panel', new THREE.BufferAttribute(values, 1));
    });
  }
  return panels;
}

function attachToPivot(parent, { position, tilt = 0 }, children) {
  const pivot = new THREE.Group();
  pivot.position.copy(position);
  pivot.rotation.z = tilt;
  parent.add(pivot);
  pivot.updateMatrixWorld(true);
  children.forEach((child) => pivot.attach(child));
  return pivot;
}

function finishParts(parts, normalMaps, damage) {
  const materials = {};
  const createMaterial = (source, isWheel) => {
    const { name } = source;
    if (name === 'cabin-ambient-light') return luminous(1, 0.035, 0.03, 0.55);
    if (name === 'touchscreen') return createScreenMaterial();
    if (isCabinPart(name)) return createCabinMaterial(name, normalMaps);
    const material = createCarMaterial(source, paintOf('player'), 'player');
    return isWheel ? material : dress(material, damage, DIRTINESS);
  };
  for (const [partName, part] of Object.entries(parts)) {
    const isWheel = partName.startsWith('wheel_');
    part.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const { name } = mesh.material;
      mesh.castShadow = !CASTS_NO_SHADOW.test(name);
      if (INSIDE_CABIN.test(name)) mesh.layers.set(LAYER.cabin);
      if (name === 'cabin-stitching') mesh.layers.set(LAYER.cabinDetail);
      mesh.material = name.endsWith('mirror')
        ? createMirrorMaterial(mesh)
        : (materials[isWheel ? `wheel-${name}` : name] ??= createMaterial(mesh.material, isWheel));
    });
  }
  return materials;
}

function createMirrorMaterial(mesh) {
  flipV(mesh.geometry);
  if (mesh.material.name === 'cabin-mirror') {
    const tint = new THREE.Color(0.8, 0.82, 0.82);
    return new THREE.MeshBasicMaterial({ map: mirrors.cabin.texture, color: tint });
  }
  const isLeft = new THREE.Box3().setFromObject(mesh).max.z < 0;
  const tint = new THREE.Color(0.92, 0.95, 0.95);
  const { texture } = isLeft ? mirrors.left : mirrors.right;
  return new THREE.MeshBasicMaterial({ map: texture, color: tint });
}

function measureTailBar(part, tailBarMaterial) {
  const BOTTOM = 1;
  const HEIGHT = 0.115;
  const vertex = new THREE.Vector3();
  part.traverse((mesh) => {
    if (mesh.material !== tailBarMaterial) return;
    const { position } = mesh.geometry.attributes;
    const heights = Float32Array.from({ length: position.count }, (_, i) => {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      return (vertex.y - BOTTOM) / HEIGHT;
    });
    mesh.geometry.setAttribute('glowHeight', new THREE.BufferAttribute(heights, 1));
  });
}
