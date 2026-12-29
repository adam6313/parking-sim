import * as THREE from 'three';
import { DATA, TILED, flipV, loadModel, loadTexture } from '../assets.js';
import { luminous, standard } from '../render/materials.js';
import { LAYER, scene, toWorld } from '../render/renderer.js';
import { withGrime, withLightmap, withPlanarReflection } from '../render/shaders.js';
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
  const [floorColor, floorRoughness, floorNormal, wallColor, wallNormal, concreteColor, grime] =
    await Promise.all([
      loadTexture('textures/floor-color'),
      loadTexture('textures/floor-roughness', DATA),
      loadTexture('textures/floor-normal', { ...DATA, ...TILED }),
      loadTexture('textures/wall-color', TILED),
      loadTexture('textures/wall-normal', { ...DATA, ...TILED }),
      loadTexture('textures/concrete-color', TILED),
      loadTexture('textures/wall-grime', { wrapS: THREE.RepeatWrapping }),
    ]);
  floorNormal.repeat.setScalar(FLOOR.size / 1.6);
  const plaster = { grime, normalMap: wallNormal, normalScale: new THREE.Vector2(0.3, 0.3) };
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
    concrete: { grime, map: concreteColor, roughness: 0.95 },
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

const TUBE_REACH = 0.75;
const UNLIT_TUBE = [0.05, 0.05, 0.048];

/** 所有燈管是同一個 mesh：照 baked.json 的 litLamps 決定哪幾支亮、什麼顏色 */
function lightTubes(mesh) {
  mesh.updateWorldMatrix(true, false);
  const { position } = mesh.geometry.attributes;
  const vertex = new THREE.Vector3();
  const colors = Array.from({ length: position.count }, (_, i) => {
    vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    const lamp = baked.litLamps.find(
      ({ x, y }) => Math.hypot(vertex.x - x, -vertex.z - y) < TUBE_REACH,
    );
    return lamp?.color ?? UNLIT_TUBE;
  });
  mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors.flat(), 3));
  mesh.material = luminous(1, 1, 1, 1);
  mesh.material.vertexColors = true;
}

function finishGroup(group, textures, lighting) {
  const materials = {};
  const createMaterial = ({ name, color, roughness, metalness }) => {
    const { grime, ...surface } = textures[name] ?? {};
    const material = withLightmap(
      standard({ color, roughness, metalness, ...surface, ...lighting[group.name] }),
    );
    return grime ? withGrime(material, grime) : material;
  };
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { name } = mesh.material;
    if (name === 'lamp-tube') lightTubes(mesh);
    else mesh.material = materials[name] ??= createMaterial(mesh.material);
    mesh.receiveShadow = true;
    mesh.castShadow = SHADOW_CASTERS.includes(group.name);
    if (ABOVE_HEAD.includes(group.name)) mesh.layers.set(LAYER.ceiling);
  });
  return Object.values(materials);
}
