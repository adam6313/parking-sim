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
  widthWithMirrors: 2.129,
  wheelbase: 2.89,
  frontOverhang: 0.889,
  rearOverhang: 1.011,
  mirrorOffset: 2.12,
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

export const rectangle = ({ x0, x1, y0, y1 }) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export function chamferedRectangle({ x0, x1, y0, y1 }, c = 0.2) {
  return [
    [x0 + c, y0],
    [x1 - c, y0],
    [x1, y0 + c],
    [x1, y1 - c],
    [x1 - c, y1],
    [x0 + c, y1],
    [x0, y1 - c],
    [x0, y0 + c],
  ];
}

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

export function mirrorOutlines(pose) {
  const rear = CAR.mirrorOffset;
  const front = rear + 0.2;
  const outer = CAR.widthWithMirrors / 2;
  return [1, -1].map((side) =>
    fromCarToGarage(pose, [
      [rear, side * 0.8],
      [front, side * 0.8],
      [front, side * outer],
      [rear, side * outer],
    ]),
  );
}

export function convexOverlap(a, b) {
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const [x1, y1] = polygon[i];
      const [x2, y2] = polygon[(i + 1) % polygon.length];
      const project = ([x, y]) => x * (y2 - y1) + y * (x1 - x2);
      const pa = a.map(project);
      const pb = b.map(project);
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
    }
  }
  return true;
}

export function convexDistance(a, b) {
  if (convexOverlap(a, b)) return 0;
  let min = Infinity;
  for (const [points, edges] of [
    [a, b],
    [b, a],
  ]) {
    for (const [x, y] of points) {
      for (let i = 0; i < edges.length; i++) {
        const [x1, y1] = edges[i];
        const [x2, y2] = edges[(i + 1) % edges.length];
        const dx = x2 - x1;
        const dy = y2 - y1;
        const along = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);
        const t = Math.max(0, Math.min(1, along));
        min = Math.min(min, Math.hypot(x - x1 - t * dx, y - y1 - t * dy));
      }
    }
  }
  return min;
}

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
    const outline = doorOutline(pose, door, degrees);
    const blocker = obstacles.find((o) => convexOverlap(outline, o.outline));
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
