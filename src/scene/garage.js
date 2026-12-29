import * as THREE from 'three';
import { DATA, TILED, flipV, loadModel, loadTexture } from '../assets.js';
import { luminous, standard } from '../render/materials.js';
import { LAYER, scene, toWorld } from '../render/renderer.js';
import { withLightmap, withPlanarReflection } from '../render/shaders.js';
import baked from './baked.json' with { type: 'json' };
import { addGarageSigns } from './labels.js';

const FLOOR = { size: 28, x: -16.8, y: -11 };
const ABOVE_HEAD = ['ceiling', 'slab', 'lamps'];
const SHADOW_CASTERS = ['walls', 'props'];

export let floor;

export async function buildGarage() {
  const [lighting, textures, model] = await Promise.all([
    loadLighting(),
    loadSurfaces(),
    loadModel('garage'),
  ]);
  floor = createFloor(textures, lighting.floor);
  const fittings = [...model.children];
  const materials = fittings.flatMap((group) => finishGroup(group, textures, lighting));
  scene.add(floor, ...fittings);
  addGarageSigns();
  return [floor.material, ...materials];
}

async function loadLighting() {
  const entries = Object.entries(baked.lightmapScale).map(async ([name, scale]) => [
    name,
    {
      lightMap: await loadTexture(`lightmaps/${name}`, { channel: 1 }),
      lightMapIntensity: Math.PI * scale,
    },
  ]);
  return Object.fromEntries(await Promise.all(entries));
}

async function loadSurfaces() {
  const [floorColor, floorRoughness, floorNormal, wallColor, wallNormal, concreteColor] =
    await Promise.all([
      loadTexture('textures/floor-color'),
      loadTexture('textures/floor-roughness', DATA),
      loadTexture('textures/floor-normal', { ...DATA, ...TILED }),
      loadTexture('textures/wall-color', TILED),
      loadTexture('textures/wall-normal', { ...DATA, ...TILED }),
      loadTexture('textures/concrete-color', TILED),
    ]);
  floorNormal.repeat.setScalar(FLOOR.size / 1.6);
  const plaster = { normalMap: wallNormal, normalScale: new THREE.Vector2(0.16, 0.16) };
  return {
    floor: {
      map: floorColor,
      roughnessMap: floorRoughness,
      normalMap: floorNormal,
      normalScale: new THREE.Vector2(0.22, 0.22),
    },
    wall: { ...plaster, map: wallColor, roughness: 0.82 },
    beam: { ...plaster, map: wallColor, roughness: 0.9 },
    stripe: { ...plaster, roughness: 0.5 },
    plinth: { ...plaster, roughness: 0.6 },
    concrete: { map: concreteColor, roughness: 0.95 },
  };
}

function createFloor(textures, lighting) {
  const { size, x, y } = FLOOR;
  const geometry = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
  flipV(geometry);
  geometry.setAttribute('uv1', geometry.attributes.uv);
  const mesh = new THREE.Mesh(
    geometry,
    withPlanarReflection(standard({ ...textures.floor, ...lighting })),
  );
  mesh.position.copy(toWorld(x + size / 2, y + size / 2));
  mesh.receiveShadow = true;
  return mesh;
}

function finishGroup(group, textures, lighting) {
  const materials = {};
  const lampTube = luminous(1, 0.985, 0.95, 30);
  const createMaterial = ({ name, color, roughness, metalness }) =>
    withLightmap(
      standard({ color, roughness, metalness, ...textures[name], ...lighting[group.name] }),
    );
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { name } = mesh.material;
    mesh.material =
      name === 'lamp-tube' ? lampTube : (materials[name] ??= createMaterial(mesh.material));
    mesh.receiveShadow = true;
    mesh.castShadow = SHADOW_CASTERS.includes(group.name);
    if (ABOVE_HEAD.includes(group.name)) mesh.layers.set(LAYER.ceiling);
  });
  return Object.values(materials);
}
