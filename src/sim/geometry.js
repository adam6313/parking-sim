/**
 * 車庫座標，單位公尺。原點是 81 號車格車尾側的左角外緣，x 往副駕側，y 往車頭方向。
 * pose 是 { x, y, th }：後軸中心的位置與車頭朝向（弧度）。
 * 尺寸由影片重建，比例以 Model Y 軸距 2.890 m 校正。
 */
export const GARAGE = {
  bay: { width: 2.53, length: 5.54 },
  pillar: { x0: 2.61, x1: 3.51, y0: 3.07, y1: 4.46 },
  hydrant: { x0: 2.79, x1: 3.52, y0: 2.56, y1: 3.07 },
  rearPillar: { x0: 2.6, x1: 3.75, y0: -5.3, y1: -3.75 },
  aislePillars: [
    { x0: -6.32, x1: -5.38, y0: -5.22, y1: -3.98 },
    { x0: -15.22, x1: -14.28, y0: -5.22, y1: -3.98 },
    { x0: -6.32, x1: -5.38, y0: 11.68, y1: 12.92 },
    { x0: -15.22, x1: -14.28, y0: 11.68, y1: 12.92 },
  ],
  doorFrame: { x0: -3.8, x1: -2.2, y0: -10.9, y1: -10.84 },
  stops: {
    now: [
      { x0: 0.25, x1: 0.8, y0: 1.1, y1: 1.22, labelFacing: 1 },
      { x0: 1.74, x1: 2.31, y0: 1.07, y1: 1.18, labelFacing: 1 },
    ],
    flip: [
      { x0: 0.25, x1: 0.8, y0: 4.12, y1: 4.24, labelFacing: -1 },
      { x0: 1.74, x1: 2.31, y0: 4.16, y1: 4.27, labelFacing: -1 },
    ],
  },
  parkedPose: {
    now: { x: 1.1, y: 1.4, th: Math.PI / 2 },
    flip: { x: 1.1, y: 3.94, th: -Math.PI / 2 },
  },
};

export const CAR = {
  width: 1.92,
  wheelbase: 2.89,
  track: 1.636,
  frontOverhang: 0.889,
  rearOverhang: 1.011,
  minTurnRadius: 4.4,
};

const DRIVER_SIDE = 1;
const PASSENGER_SIDE = -1;
export const DOORS = [
  { id: 'fl', name: '駕駛門', side: DRIVER_SIDE, hinge: 2.35, length: 1.14 },
  { id: 'rl', name: '左後門', side: DRIVER_SIDE, hinge: 1.21, length: 1.0 },
  { id: 'fr', name: '副駕門', side: PASSENGER_SIDE, hinge: 2.35, length: 1.14 },
  { id: 'rr', name: '右後門', side: PASSENGER_SIDE, hinge: 1.21, length: 1.0 },
];
const ASSUMED_MAX_DOOR_ANGLE = 65;
const DOOR_THICKNESS = 0.1;
const DOOR_HEIGHT = { bottom: 0.3, top: 1.4 };

export const rectangle = ({ x0, x1, y0, y1 }) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export function fromCarToGarage(pose, points) {
  const cos = Math.cos(pose.th);
  const sin = Math.sin(pose.th);
  return points.map(([forward, left]) => [
    pose.x + forward * cos - left * sin,
    pose.y + forward * sin + left * cos,
  ]);
}

export function carOutline(pose) {
  const front = CAR.wheelbase + CAR.frontOverhang;
  const rear = -CAR.rearOverhang;
  const w = CAR.width / 2;
  return fromCarToGarage(pose, [
    [rear, -w + 0.25],
    [rear + 0.12, -w],
    [front - 0.45, -w],
    [front - 0.08, -w + 0.35],
    [front, 0],
    [front - 0.08, w - 0.35],
    [front - 0.45, w],
    [rear + 0.12, w],
    [rear, w - 0.25],
  ]);
}

function hasSeparatingEdge(polygon, a, b) {
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    const nx = y2 - y1;
    const ny = x1 - x2;
    let [minA, maxA, minB, maxB] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of a) {
      const p = x * nx + y * ny;
      if (p < minA) minA = p;
      if (p > maxA) maxA = p;
    }
    for (const [x, y] of b) {
      const p = x * nx + y * ny;
      if (p < minB) minB = p;
      if (p > maxB) maxB = p;
    }
    if (maxA <= minB || maxB <= minA) return true;
  }
  return false;
}

export const convexOverlap = (a, b) => !hasSeparatingEdge(a, a, b) && !hasSeparatingEdge(b, a, b);

export function convexDistance(a, b) {
  if (convexOverlap(a, b)) return 0;
  return Math.sqrt(Math.min(squaredCornerDistance(a, b), squaredCornerDistance(b, a)));
}

function squaredCornerDistance(corners, polygon) {
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSquared = dx * dx + dy * dy;
    for (const [x, y] of corners) {
      const along = ((x - x1) * dx + (y - y1) * dy) / lengthSquared;
      const t = along < 0 ? 0 : along > 1 ? 1 : along;
      const ex = x - x1 - t * dx;
      const ey = y - y1 - t * dy;
      const squared = ex * ex + ey * ey;
      if (squared < min) min = squared;
    }
  }
  return min;
}

/** 重疊的兩個凸多邊形：normal 由 b 指向 a，depth 是分開它們要推的距離，region 是重疊的範圍 */
export function convexContact(a, b) {
  const outOfB = shallowestExit(a, b);
  const outOfA = shallowestExit(b, a);
  const { depth, normal } =
    outOfB.depth < outOfA.depth
      ? outOfB
      : { depth: outOfA.depth, normal: outOfA.normal.map((n) => -n) };
  return { depth, normal, region: clip(a, b) };
}

/** 逆時針凸多邊形 polygon 裡的東西，從哪一條邊推出去最近 */
function shallowestExit(inner, polygon) {
  let depth = Infinity;
  let normal = null;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(x2 - x1, y2 - y1);
    const nx = (y2 - y1) / length;
    const ny = (x1 - x2) / length;
    let deepest = Infinity;
    for (const [x, y] of inner) {
      const outward = (x - x1) * nx + (y - y1) * ny;
      if (outward < deepest) deepest = outward;
    }
    if (-deepest < depth) {
      depth = -deepest;
      normal = [nx, ny];
    }
  }
  return { depth, normal };
}

/** 逆時針凸多邊形的交集 */
function clip(subject, window) {
  let region = subject;
  for (let i = 0; i < window.length && region.length; i++) {
    const [x1, y1] = window[i];
    const [x2, y2] = window[(i + 1) % window.length];
    const inside = ([x, y]) => (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
    region = region.flatMap((point, k) => {
      const next = region[(k + 1) % region.length];
      const [here, there] = [inside(point), inside(next)];
      const kept = here >= 0 ? [point] : [];
      if (here * there >= 0) return kept;
      const t = here / (here - there);
      return [...kept, [point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t]];
    });
  }
  return region;
}

/**
 * 立體形狀是一組柱體：outline 是凸多邊形，bottom 與 top 是離地高度，bounds 是外框。
 * 高度沒有重疊的柱體碰不到彼此；外框分開的柱體不必細算。
 */
export function createSolid({ outline, ...solid }) {
  const bounds = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (const [x, y] of outline) {
    if (x < bounds.x0) bounds.x0 = x;
    if (x > bounds.x1) bounds.x1 = x;
    if (y < bounds.y0) bounds.y0 = y;
    if (y > bounds.y1) bounds.y1 = y;
  }
  return { ...solid, outline, bounds };
}

export const placeSolids = (solids, pose) =>
  solids.map((solid) => createSolid({ ...solid, outline: fromCarToGarage(pose, solid.outline) }));

/** 車身的「上」有多朝上才算平放；再歪，外形與凹痕就要照實際角度算 */
const LEVEL = 0.995;
export const isLevel = ({ axes: { up } }) => up[2] > LEVEL;

/** 車子歪了或翻了：把每一塊的角落轉到車庫座標，由上往下看的外圍就是新的形狀 */
export const placeTilted = (solids, { position, axes: { forward, left, up } }) =>
  solids.map(({ bottom, top, outline, ...solid }) => {
    const corners = outline.flatMap(([ahead, aside]) =>
      [bottom, top].map((height) =>
        position.map((p, k) => p + ahead * forward[k] + aside * left[k] + height * up[k]),
      ),
    );
    const heights = corners.map(([, , z]) => z);
    return createSolid({
      ...solid,
      ...{ bottom: Math.min(...heights), top: Math.max(...heights) },
      outline: convexHull(corners),
    });
  });

/** 包住所有點的逆時針凸多邊形 */
function convexHull(points) {
  const sorted = points.map(([x, y]) => [x, y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (ordered) => {
    const chain = [];
    for (const [x, y] of ordered) {
      while (chain.length > 1) {
        const [[ax, ay], [bx, by]] = chain.slice(-2);
        if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) > 1e-9) break;
        chain.pop();
      }
      chain.push([x, y]);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

const sharesHeight = (a, b) => a.bottom < b.top && b.bottom < a.top;

const gapBetweenBounds = ({ bounds: a }, { bounds: b }) =>
  Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

const solidOverlaps = (p, q) =>
  sharesHeight(p, q) && gapBetweenBounds(p, q) === 0 && convexOverlap(p.outline, q.outline);

export const solidsOverlap = (a, b) => a.some((p) => b.some((q) => solidOverlaps(p, q)));

export const overlappingSolids = (a, b) =>
  a.flatMap((p) => b.filter((q) => solidOverlaps(p, q)).map((q) => [p, q]));

/** 距離不小於 limit 時直接回傳 limit */
export function solidsDistance(a, b, limit = Infinity) {
  let nearest = limit;
  for (const p of a) {
    for (const q of b) {
      if (!sharesHeight(p, q) || gapBetweenBounds(p, q) >= nearest) continue;
      nearest = Math.min(nearest, convexDistance(p.outline, q.outline));
    }
  }
  return nearest;
}

/** 車庫裡的方向轉成車身座標 [往前, 往左, 往上]；車子歪了或翻了也對 */
export const intoCarDirection = ({ axes: { forward, left, up } }, [x, y, z]) =>
  [forward, left, up].map((axis) => axis[0] * x + axis[1] * y + axis[2] * z);

export const intoCar = (frame, point) =>
  intoCarDirection(
    frame,
    point.map((value, k) => value - frame.position[k]),
  );

function doorOutline(pose, door, degrees) {
  const t = (degrees * Math.PI) / 180;
  const corners = [
    [0, 0],
    [-door.length, 0],
    [-door.length, -DOOR_THICKNESS],
    [0, -DOOR_THICKNESS],
  ];
  return fromCarToGarage(
    pose,
    corners.map(([a, b]) => [
      door.hinge + a * Math.cos(t) + b * Math.sin(t),
      door.side * (CAR.width / 2 - a * Math.sin(t) + b * Math.cos(t)),
    ]),
  );
}

export function doorOpening(pose, door, obstacles) {
  const opening = (degrees) => door.length * Math.sin((degrees * Math.PI) / 180);
  for (let degrees = 1; degrees <= ASSUMED_MAX_DOOR_ANGLE; degrees += 0.5) {
    const swung = [createSolid({ ...DOOR_HEIGHT, outline: doorOutline(pose, door, degrees) })];
    const blocker = obstacles.find((o) => solidsOverlap(swung, o.solids));
    if (blocker) {
      const limit = degrees - 0.5;
      return { degrees: limit, blockedBy: blocker.name, width: opening(limit) };
    }
  }
  return {
    degrees: ASSUMED_MAX_DOOR_ANGLE,
    blockedBy: null,
    width: opening(ASSUMED_MAX_DOOR_ANGLE),
  };
}
