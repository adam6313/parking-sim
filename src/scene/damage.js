import * as THREE from 'three';
import { DAMAGE_MAP, MOST_CRACKS, PANELS } from '../render/shaders.js';
import { renderer } from '../render/renderer.js';
import { intoCar, intoCarDirection, isLevel } from '../sim/geometry.js';

const { clamp, seededRandom } = THREE.MathUtils;
const { length: LENGTH, bottom: BOTTOM, height: HEIGHT, rows: ROWS } = DAMAGE_MAP;

const DENT_PIXEL = 0.01;
const DENT_COLUMNS = Math.round(LENGTH / DENT_PIXEL);
const DENT_ROWS = Math.round(HEIGHT / DENT_PIXEL);
/** 被壓到的範圍以外，鐵皮跟著斜斜凹下去的坡度與寬度 */
const SHOULDER_SLOPE = 0.3;
const SHOULDER_WIDTH = 0.4;
/** 鈑金的皺褶：淺凹是細紋，深凹是大片摺痕，最多起伏這麼多公尺 */
const FINE_CREASE = { ofDent: 0.9, most: 0.014 };
const FOLD = { ofDent: 0.5, most: 0.075 };

const SCRATCH_PIXEL = 0.0025;
const SCRATCH_SPACING = 0.011;
const FULL_PRESSURE = 3000;
const LEAST_SLIDE = 0.0004;
/** 只壓不滑時，凹這麼深漆面就全部受損 */
const PAINT_CRUSH_DEPTH = 0.05;
const BREAKING_DEPTH = 0.03;
/** 撞擊方向有多朝向車頂或車底，就不畫在側面與前後 */
const ROOF_OR_FLOOR = 0.75;
/** 撞擊速度超過這個（公尺／秒），車窗或前後擋風玻璃會裂 */
const CRACKING_SPEED = { window: 2, windscreen: 5 };
const WINDOW = { bottom: 0.98, fromCentre: 0.85 };
/** 前後擋風玻璃的中心離車子中心多遠 */
const WINDSCREEN = { front: 0.95, rear: 1.5 };
const PRIMER = new THREE.Color(0.1, 0.1, 0.105);

const FACES = {
  left: { row: 0, outward: 1, plane: DAMAGE_MAP.sidePlane },
  right: { row: 1, outward: -1, plane: DAMAGE_MAP.sidePlane },
  front: { row: 2, outward: 1, plane: DAMAGE_MAP.endPlane },
  rear: { row: 2, outward: -1, plane: DAMAGE_MAP.endPlane },
};
const isSide = (face) => face === 'left' || face === 'right';

const untouched = new THREE.DataTexture(new Uint8Array(4), 1, 1);
untouched.needsUpdate = true;

/**
 * 一台車身上的凹痕與刮痕。center 是車子中心在 pose 原點前方多遠，
 * hood 是引擎蓋：從中心前方 from 到 to，最低 bottom（公尺）
 */
export function createDamage({ center, hood: { from, to, bottom } }) {
  const uniforms = {
    hood: { value: new THREE.Vector3(from, to, bottom) },
    isDamaged: { value: false },
    toBody: { value: Array.from({ length: PANELS }, () => new THREE.Matrix4()) },
    dents: { value: untouched },
    scratches: { value: untouched },
    cracks: { value: Array.from({ length: MOST_CRACKS }, () => new THREE.Vector4()) },
  };
  const toCentre = new THREE.Matrix4().makeTranslation(-center, 0, 0);
  let maps = null;
  let trails = new Map();

  function begin() {
    maps = { dents: createDentMap(), scratches: createScratchMap() };
    uniforms.dents.value = maps.dents.texture;
    uniforms.scratches.value = maps.scratches.texture;
    uniforms.isDamaged.value = true;
  }

  let crackCount = 0;

  /** 撞得夠重，附近的玻璃會裂 */
  function crackGlass(face, extent, { top, closing }) {
    const isAtWindow = isSide(face) && top > WINDOW.bottom;
    if (closing < (isAtWindow ? CRACKING_SPEED.window : CRACKING_SPEED.windscreen)) return;
    if (isSide(face) && !isAtWindow) return;
    const { outward } = FACES[face];
    const along = (extent.from + extent.to) / 2;
    const [forward, across] = isSide(face)
      ? [along, -outward * WINDOW.fromCentre]
      : [outward * WINDSCREEN[face], clamp(along, -0.45, 0.45)];
    const radius = Math.min(0.9, 0.3 + 0.07 * closing);
    const slot = crackCount++ % MOST_CRACKS;
    uniforms.cracks.value[slot].set(forward, isSide(face) ? 1.2 : 1.18, across, radius);
  }

  /** 接觸的範圍展開到車身的某一面；車子翻了，被撞到的高度與方向都照車身座標算 */
  function unfold({ frame, inward, region, own, opponent }) {
    const direction = intoCarDirection(frame, [...inward, 0]);
    if (Math.abs(direction[2]) > ROOF_OR_FLOOR) return null;
    const face = faceHitFrom(direction);
    const [bottom, top] = [Math.max(own.bottom, opponent.bottom), Math.min(own.top, opponent.top)];
    const lay = (points, height) =>
      points.map((point) => {
        const [forward, left, up] = intoCar(frame, [...point, height]);
        return { ...onFace(face, [forward - center, left]), height: up };
      });
    const touched = [bottom, top].flatMap((height) => lay(region, height));
    const rangeOf = (key) => {
      const values = touched.map((point) => point[key]);
      return [Math.min(...values), Math.max(...values)];
    };
    const [from, to] = rangeOf('along');
    const common = { face, direction, extent: { from, to } };
    if (isLevel(frame)) {
      const outline = lay(opponent.outline, (bottom + top) / 2);
      return { ...common, outline, press: opponent, bottom, top };
    }
    const [lowest, highest] = rangeOf('height');
    const [deepest] = rangeOf('out');
    const outline = [
      { along: from, out: deepest },
      { along: to, out: deepest },
      { along: to, out: deepest + 2 },
      { along: from, out: deepest + 2 },
    ];
    const press = { bottom: lowest, top: highest };
    return { ...common, outline, press, bottom: lowest, top: highest };
  }

  function mark(contact, key) {
    const unfolded = unfold(contact);
    if (!unfolded) return null;
    const { face, direction, extent, outline, press, bottom, top } = unfolded;
    const { opponent, depth, dent, force, slid, closing } = contact;
    const last = trails.get(key);
    const previous = last?.face === face ? last : null;
    const hasSlid = slid > LEAST_SLIDE;

    const isDeeper = dent > (previous?.dent ?? 0);
    if (!last) crackGlass(face, extent, { top, closing });
    if (dent > 0 && (hasSlid || isDeeper)) {
      const squareness = Math.max(0.5, Math.abs(direction[isSide(face) ? 1 : 0]));
      const springback = (depth - dent) / squareness;
      maps.dents.press(face, {
        ...{ outline, extent, dent },
        opponent: press,
        springback,
      });
    }
    if (hasSlid || isDeeper) {
      maps.scratches.add(face, {
        from: Math.min(extent.from, previous?.extent.from ?? Infinity),
        to: Math.max(extent.to, previous?.extent.to ?? -Infinity),
        ...{ bottom, top },
        pressure: hasSlid
          ? clamp(force / FULL_PRESSURE, 0.25, 1)
          : Math.min(1, dent / PAINT_CRUSH_DEPTH),
        colors: [opponent.color, PRIMER],
        seed: hash(key),
      });
    }
    return { face, extent, dent };
  }

  return {
    uniforms,
    /** panels：每一塊的 frame，以及車門關上時相對車身的位置 closed */
    follow(panels) {
      panels.forEach(({ frame, closed }, i) => {
        const matrix = uniforms.toBody.value[i].copy(frame.matrixWorld).invert();
        if (closed) matrix.premultiply(closed);
        matrix.premultiply(toCentre);
      });
    },
    /**
     * 這一格畫面裡的所有接觸：frame 是車身的位置與三個軸，region 是重疊範圍，inward 是壓進車身的方向（車庫座標），
     * dent 是這台車凹下去的深度，opponent 是撞上的那一塊 { outline, bottom, top, color }
     */
    record(contacts) {
      if (contacts.length && !maps) begin();
      trails = new Map(contacts.map((contact) => [contact.key, mark(contact, contact.key)]));
      maps?.scratches.draw();
    },
    /** 車身座標的這一點（前、左、高）是不是已經被撞到凹進去了 */
    isCrushed([forward, left, height]) {
      if (!maps) return false;
      const x = forward - center;
      return Object.keys(FACES).some((face) => {
        const { along, out } = onFace(face, [x, left]);
        return out > 0 && out - maps.dents.surfaceAt(face, along, height) > BREAKING_DEPTH;
      });
    },
    repair() {
      if (!maps) return;
      maps.dents.texture.dispose();
      maps.scratches.dispose();
      maps = null;
      trails.clear();
      crackCount = 0;
      uniforms.cracks.value.forEach((crack) => crack.setScalar(0));
      uniforms.isDamaged.value = false;
      uniforms.dents.value = untouched;
      uniforms.scratches.value = untouched;
    },
  };
}

const hash = (text) => [...text].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 99991, 7);

/** inward：撞擊方向（指向車內），車身座標 [往前, 往左] */
function faceHitFrom([forward, left]) {
  if (Math.abs(left) > Math.abs(forward)) return left < 0 ? 'left' : 'right';
  return forward < 0 ? 'front' : 'rear';
}

/** 展開到某一面上：along 是貼圖橫向位置，out 是離車子中心多遠 */
function onFace(face, [forward, left]) {
  const { outward } = FACES[face];
  return isSide(face)
    ? { along: forward, out: left * outward }
    : { along: -left, out: forward * outward };
}

function columnOf(face, along) {
  const start = { front: 0.25, rear: 0.75 }[face] ?? 0.5;
  return along / LENGTH + start;
}

function createDentMap() {
  const size = DENT_COLUMNS * DENT_ROWS * ROWS;
  const depths = new Float32Array(size);
  const data = new Uint16Array(size);
  const texture = new THREE.DataTexture(
    data,
    DENT_COLUMNS,
    DENT_ROWS * ROWS,
    THREE.RedFormat,
    THREE.HalfFloatType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  return {
    texture,
    /** 凹痕的底離車子中心多遠 */
    surfaceAt(face, along, height) {
      const { row, plane } = FACES[face];
      const column = Math.floor(columnOf(face, along) * DENT_COLUMNS);
      const r = clamp(Math.floor((height - BOTTOM) / DENT_PIXEL), 0, DENT_ROWS - 1);
      return (
        plane - depths[(row * DENT_ROWS + r) * DENT_COLUMNS + clamp(column, 0, DENT_COLUMNS - 1)]
      );
    },
    /** 對方的外形壓到哪裡，那裡的車身就凹到哪裡，再彈回 springback */
    press(face, { outline, extent, opponent, dent, springback }) {
      const { row, plane } = FACES[face];
      const first = Math.floor(columnOf(face, extent.from - SHOULDER_WIDTH) * DENT_COLUMNS);
      const last = Math.ceil(columnOf(face, extent.to + SHOULDER_WIDTH) * DENT_COLUMNS);
      const start = columnOf(face, 0) * DENT_COLUMNS;
      const surface = [];
      for (let column = first; column <= last; column++) {
        surface.push(innermostAt(outline, (column + 0.5 - start) * DENT_PIXEL) + springback);
      }
      spreadShoulders(surface);
      const crease = Math.min(FINE_CREASE.ofDent * dent, FINE_CREASE.most);
      const fold = Math.min(FOLD.ofDent * dent, FOLD.most);

      for (let r = 0; r < DENT_ROWS; r++) {
        const height = BOTTOM + (r + 0.5) * DENT_PIXEL;
        const beyond = Math.max(0, opponent.bottom - height, height - opponent.top);
        if (beyond > SHOULDER_WIDTH) continue;
        for (
          let column = Math.max(0, first);
          column <= Math.min(DENT_COLUMNS - 1, last);
          column++
        ) {
          const cell = r * DENT_COLUMNS + column;
          const creases = crease * finePattern[cell] + fold * foldPattern[cell];
          const out = surface[column - first] + SHOULDER_SLOPE * beyond - creases;
          const index = (row * DENT_ROWS + r) * DENT_COLUMNS + column;
          if (plane - out <= depths[index]) continue;
          depths[index] = plane - out;
          data[index] = THREE.DataUtils.toHalfFloat(depths[index]);
          texture.needsUpdate = true;
        }
      }
    },
  };
}

/** 對方外形在某個橫向位置上，最靠近車子中心的那一點 */
function innermostAt(outline, along) {
  let innermost = Infinity;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    if (a.along > along === b.along > along) return;
    const t = (along - a.along) / (b.along - a.along);
    innermost = Math.min(innermost, a.out + (b.out - a.out) * t);
  });
  return innermost;
}

function spreadShoulders(surface) {
  const step = SHOULDER_SLOPE * DENT_PIXEL;
  for (let i = 1; i < surface.length; i++) {
    surface[i] = Math.min(surface[i], surface[i - 1] + step);
  }
  for (let i = surface.length - 2; i >= 0; i--) {
    surface[i] = Math.min(surface[i], surface[i + 1] + step);
  }
}

const latticeNoise = (x, y) => seededRandom(Math.abs(x * 7919 + y * 104729) + 1);

function smoothNoise(x, y) {
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const ease = (t) => t * t * (3 - 2 * t);
  const [tx, ty] = [ease(x - x0), ease(y - y0)];
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(
    mix(latticeNoise(x0, y0), latticeNoise(x0 + 1, y0), tx),
    mix(latticeNoise(x0, y0 + 1), latticeNoise(x0 + 1, y0 + 1), tx),
    ty,
  );
}

/** 每一格的起伏，平均是 0；shape 收到公尺為單位的位置 */
const createPattern = (shape) =>
  Float32Array.from({ length: DENT_COLUMNS * DENT_ROWS }, (_, i) =>
    shape((i % DENT_COLUMNS) * DENT_PIXEL, Math.floor(i / DENT_COLUMNS) * DENT_PIXEL),
  );
const finePattern = createPattern(
  (x, y) => 0.65 * smoothNoise(x / 0.09, y / 0.07) + 0.35 * smoothNoise(x / 0.045, y / 0.04) - 0.5,
);
/** 摺起來的鈑金：平坦的面之間有銳利的稜線 */
const foldPattern = createPattern((x, y) => {
  const bend = 0.12 * smoothNoise(x / 0.3, y / 0.2);
  return Math.abs(2 * smoothNoise((x + bend) / 0.26, (y + 0.4 * x) / 0.17) - 1) - 0.4;
});

const brush = {
  scene: new THREE.Scene(),
  camera: new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1),
  geometry: new THREE.BufferGeometry(),
};
brush.scene.add(
  Object.assign(
    new THREE.Mesh(
      brush.geometry,
      new THREE.ShaderMaterial({
        depthTest: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        vertexColors: true,
        vertexShader: `
          attribute vec4 stroke;
          varying vec4 vStroke;
          varying vec3 vInk;
          void main() {
            vStroke = stroke;
            vInk = color;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          varying vec4 vStroke;
          varying vec3 vInk;
          float noise(float x) {
            vec2 cell = floor(x) + vec2(0.0, 1.0);
            vec2 value = fract(sin(cell * 91.17 + vStroke.w * 47.3) * 43758.5);
            return mix(value.x, value.y, smoothstep(0.0, 1.0, fract(x)));
          }
          void main() {
            float across = 1.0 - vStroke.y * vStroke.y;
            float skips = smoothstep(0.15, 0.6, 0.6 * noise(vStroke.x * 28.0) + 0.4 * noise(vStroke.x * 190.0));
            float alpha = vStroke.z * across * skips;
            gl_FragColor = vec4(vInk * alpha, alpha);
          }`,
      }),
    ),
    { frustumCulled: false },
  ),
);

function createScratchMap() {
  const target = new THREE.WebGLRenderTarget(
    Math.round(LENGTH / SCRATCH_PIXEL),
    Math.round((HEIGHT * ROWS) / SCRATCH_PIXEL),
    { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter },
  );
  target.texture.anisotropy = 8;

  let [positions, strokes, inks] = [[], [], []];
  return {
    texture: target.texture,
    dispose: () => target.dispose(),
    /** 一組高低不同的刮痕，從 from 畫到 to；同一個 seed 每次都落在相同高度 */
    add(face, { from, to, bottom, top, pressure, colors, seed }) {
      const [left, right] = [columnOf(face, from), columnOf(face, to)];
      const count = Math.ceil((top - bottom) / SCRATCH_SPACING);
      for (let i = 0; i < count; i++) {
        const random = (k) => seededRandom(seed * 131 + i * 17 + k);
        const height = bottom + (top - bottom) * random(1);
        const isScuff = random(2) < 0.12;
        const width = isScuff ? 0.02 + 0.05 * random(3) : 0.0025 + 0.007 * random(3) ** 3;
        const opacity = pressure * (isScuff ? 0.35 : 0.35 + 0.65 * random(4));
        const color = random(5) < 0.55 ? colors[0] : colors[1];
        const rowOf = (h) => (FACES[face].row + clamp((h - BOTTOM) / HEIGHT, 0, 1)) / ROWS;
        const [low, high] = [rowOf(height - width / 2), rowOf(height + width / 2)];
        for (const [end, edge] of [
          [0, -1],
          [1, -1],
          [1, 1],
          [0, -1],
          [1, 1],
          [0, 1],
        ]) {
          positions.push(end ? right : left, edge < 0 ? low : high, 0);
          strokes.push(end ? to : from, edge, opacity, random(6) * 10);
          inks.push(color.r, color.g, color.b);
        }
      }
    },
    /** 這一格畫面的刮痕合併成一次畫 */
    draw() {
      if (!positions.length) return;
      const { geometry, scene, camera } = brush;
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('stroke', new THREE.Float32BufferAttribute(strokes, 4));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(inks, 3));
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      [positions, strokes, inks] = [[], [], []];
    },
  };
}

/** 先畫一筆看不見的刮痕，讓著色器編譯好 */
export function prepareScratches() {
  const map = createScratchMap();
  const nowhere = { from: 0, to: 0, bottom: BOTTOM, top: BOTTOM + SCRATCH_SPACING };
  map.add('left', { ...nowhere, pressure: 0, colors: [PRIMER, PRIMER], seed: 1 });
  map.draw();
  map.dispose();
}
