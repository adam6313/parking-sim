import * as THREE from 'three';
import { withTailGlow, withVertexLight, withVertexOcclusion } from './shaders.js';

const rgb = (r, g = r, b = r) => new THREE.Color(r, g, b);
const physical = (options) => new THREE.MeshPhysicalMaterial(options);
export const standard = (options) => new THREE.MeshStandardMaterial(options);
export const luminous = (r, g, b, strength) =>
  new THREE.MeshBasicMaterial({ color: rgb(r * strength, g * strength, b * strength) });

const seeThrough = { transparent: true, depthWrite: false };
const redLamp = (emissiveIntensity) =>
  standard({
    color: rgb(0.35, 0.01, 0.01),
    emissive: rgb(1, 0, 0.002),
    emissiveIntensity,
    roughness: 0.2,
  });

const FINISH = {
  parked: {
    paint: { roughness: 0.38, metalness: 0.25 },
    glass: {},
    common: {},
  },
  player: {
    paint: { roughness: 0.42, metalness: 0 },
    glass: seeThrough,
    common: { side: THREE.DoubleSide },
  },
};

const CAR_PARTS = {
  paint: (finish, color) =>
    physical({ color, clearcoat: 1, clearcoatRoughness: 0.025, ...finish.paint }),
  glass: (finish) =>
    physical({ color: rgb(0.006, 0.007, 0.008), roughness: 0.02, ior: 1.55, ...finish.glass }),
  'roof-glass': () => physical({ color: rgb(0.003), roughness: 0.03, transparent: true, ior: 1.6 }),
  lens: () => physical({ color: rgb(0.6), roughness: 0.03, opacity: 0.14, ...seeThrough }),
  'dark-lens': () => physical({ color: rgb(0.01), roughness: 0.03, opacity: 0.5, ...seeThrough }),
  headlamp: () => luminous(1, 1, 1, 5),
  'tail-strip': () => redLamp(1.2),
  'tail-led': () => redLamp(0.12),
  'tail-bar': () =>
    withTailGlow(
      standard({ color: rgb(0.1, 0.09, 0.09), emissive: rgb(1, 0, 0.002), roughness: 0.35 }),
    ),
  reflector: () => redLamp(0.1),
  'reverse-lamp': () => standard({ color: rgb(0.5), emissive: rgb(1), roughness: 0.2 }),
  gloss: () => standard({ color: rgb(0.007), roughness: 0.1 }),
  trim: () => standard({ color: rgb(0.018), roughness: 0.55 }),
  dark: () => standard({ color: rgb(0.02), roughness: 0.6 }),
  'grey-plastic': () => standard({ color: rgb(0.1), roughness: 0.45, metalness: 0.3 }),
  rubber: () => standard({ color: rgb(0.017), roughness: 0.82 }),
  caliper: () => standard({ color: rgb(0.06), roughness: 0.5, metalness: 0.4 }),
  rim: () => standard({ color: rgb(0.028), roughness: 0.42, metalness: 0.5 }),
  alloy: () => standard({ color: rgb(0.45), roughness: 0.28, metalness: 0.95 }),
  chrome: () => standard({ color: rgb(0.85), roughness: 0.08, metalness: 1 }),
};

const keepOriginal = (source) =>
  standard({
    color: source.color,
    map: source.map,
    normalMap: source.normalMap,
    roughness: THREE.MathUtils.clamp(source.roughness, 0.12, 0.75),
    metalness: Math.min(source.metalness, 0.9),
    transparent: source.transparent,
    opacity: source.opacity,
    alphaTest: source.alphaTest,
  });

export function createCarMaterial(source, color, finishName) {
  const { name } = source;
  const finish = FINISH[finishName];
  const material = CAR_PARTS[name]?.(finish, color) ?? keepOriginal(source);
  material.setValues({ name, ...finish.common });
  const alreadyPatched = Object.hasOwn(material, 'onBeforeCompile');
  if (material.isMeshBasicMaterial || alreadyPatched) return material;
  return withVertexOcclusion(material);
}

const weave = (texture, repeatPerMetre, bump) => ({ texture, repeatPerMetre, bump });
const CABIN_PARTS = {
  'cabin-soft': [{ color: rgb(0.075, 0.077, 0.081), roughness: 0.7 }, weave('leather', 60, 0.35)],
  'cabin-leather': [{ color: rgb(0.08, 0.083, 0.088), roughness: 0.46 }, weave('leather', 30, 0.6)],
  'cabin-wheel-leather': [
    { color: rgb(0.088, 0.092, 0.098), roughness: 0.48 },
    weave('leather', 42, 0.4),
  ],
  'cabin-perforated-leather': [
    { color: rgb(0.07, 0.073, 0.078), roughness: 0.55 },
    weave('perforated', 9, 0.8),
  ],
  'cabin-dash-fabric': [
    { color: rgb(0.17, 0.172, 0.178), roughness: 0.95 },
    weave('fabric', 18, 0.7),
  ],
  'cabin-suede': [{ color: rgb(0.135, 0.137, 0.142), roughness: 1 }, weave('fabric', 26, 0.5)],
  'cabin-headliner': [
    { color: rgb(0.46, 0.46, 0.455), roughness: 0.95 },
    weave('fabric', 14, 0.35),
  ],
  'cabin-carpet': [{ color: rgb(0.022, 0.022, 0.023), roughness: 1 }, weave('fabric', 7, 1)],
  'cabin-speaker-grille': [
    { color: rgb(0.025, 0.025, 0.026), roughness: 0.6 },
    weave('perforated', 14, 1),
  ],
  'cabin-panel': [{ color: rgb(0.31, 0.312, 0.318), roughness: 0.42 }],
  'cabin-gloss': [{ color: rgb(0.006, 0.006, 0.007), roughness: 0.08 }],
  'cabin-dark': [{ color: rgb(0.018, 0.018, 0.019), roughness: 0.8 }],
  'cabin-aluminium': [{ color: rgb(0.55, 0.55, 0.56), roughness: 0.28, metalness: 1 }],
  'cabin-satin-metal': [{ color: rgb(0.5, 0.505, 0.51), roughness: 0.36, metalness: 0.9 }],
  'cabin-stitching': [{ color: rgb(0.3, 0.305, 0.315), roughness: 0.8, envMapIntensity: 0.3 }],
};
export const CABIN_TEXTURES = ['leather', 'perforated', 'fabric'];

export const isCabinPart = (name) => name in CABIN_PARTS;

export function createCabinMaterial(name, normalMaps) {
  const [surface, pattern] = CABIN_PARTS[name];
  const material = standard({ name, envMapIntensity: 0.9, side: THREE.DoubleSide, ...surface });
  if (pattern) {
    material.normalMap = normalMaps[pattern.texture].clone();
    material.normalMap.repeat.setScalar(pattern.repeatPerMetre);
    material.normalScale.setScalar(pattern.bump);
  }
  return withVertexLight(material);
}
