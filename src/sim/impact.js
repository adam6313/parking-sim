/**
 * 會壓潰的車身：算出接觸力，交給 physics.js 的引擎去推車。單位是公尺、公斤、秒、牛頓。
 * 車身被壓時像彈簧，超過彈性範圍的部分永久凹下去，之後不再彈回。
 */
import { convexContact, intoCar, overlappingSolids } from './geometry.js';

const STIFFNESS_PER_METRE = 2e6;
const SPRINGBACK = 0.04;
const ELASTIC_LIMIT = 0.004;
const DAMPING_RATIO = 0.3;
const BODY_FRICTION = 0.35;
export const YAW_RADIUS = 1.3;
/** 接觸點離質心有距離，上下推比整台車抬起來容易幾倍 */
const VERTICAL_LEVER = 2;
const DENT_RADIUS = 0.4;
const SAME_DENT = 0.08;

/**
 * 由上往下看的剛體，質心在 (x, y)；mass 是 Infinity 時不會動。
 * vz 是上升速度，tumble 是繞 x、y 軸翻滾的角速度
 */
export const createRigidBody = ({
  mass,
  x,
  y,
  vx = 0,
  vy = 0,
  vz = 0,
  spin = 0,
  tumble = [0, 0],
}) => ({
  ...{ x, y, vx, vy, vz, spin, tumble, mass },
  inverseMass: 1 / mass,
  inverseInertia: 1 / (mass * YAW_RADIUS ** 2),
});

export const velocityAt = (body, [x, y]) => [
  body.vx - body.spin * (y - body.y),
  body.vy + body.spin * (x - body.x),
];

const risingAt = ({ vz, tumble: [wx, wy], ...body }, [x, y]) =>
  vz + wx * (y - body.y) - wy * (x - body.x);

function push(body, [x, y], [ix, iy]) {
  body.vx += ix * body.inverseMass;
  body.vy += iy * body.inverseMass;
  body.spin += ((x - body.x) * iy - (y - body.y) * ix) * body.inverseInertia;
}

/** 在某一點往某方向推，每單位衝量會改變多少速度 */
function mobility(body, [x, y], [nx, ny]) {
  const lever = (x - body.x) * ny - (y - body.y) * nx;
  return body.inverseMass + lever * lever * body.inverseInertia;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/** 一台車身上的凹痕，位置以車身座標記錄 */
export function createDents() {
  const dents = [];
  const distanceTo = (dent, [forward, left]) =>
    Math.hypot(dent.forward - forward, dent.left - left);
  return {
    depthAt: (point) =>
      dents.reduce(
        (deepest, dent) =>
          Math.max(deepest, dent.depth * (1 - distanceTo(dent, point) / DENT_RADIUS)),
        0,
      ),
    deepen(point, depth) {
      const existing = dents.find((dent) => distanceTo(dent, point) < SAME_DENT);
      if (existing) existing.depth = Math.max(existing.depth, depth);
      else dents.push({ forward: point[0], left: point[1], depth });
    },
    deepest: () => dents.reduce((deepest, { depth }) => Math.max(deepest, depth), 0),
  };
}

const NEVER_DENTS = { depthAt: () => 0, deepen() {}, deepest: () => 0 };

/** 擠壓中的接觸點。壓在舊凹痕裡、還沒碰到底的不算 */
export function findContacts(car, obstacles) {
  return obstacles.flatMap((obstacle) =>
    overlappingSolids(car.solids, obstacle.solids).flatMap(([own, other]) => {
      const { depth, normal, region } = convexContact(own.outline, other.outline);
      if (!region.length) return [];
      const point = [0, 1].map((k) => region.reduce((sum, p) => sum + p[k], 0) / region.length);
      const height = (Math.max(own.bottom, other.bottom) + Math.min(own.top, other.top)) / 2;
      const sides = [car, obstacle].map(({ chassis, dents = NEVER_DENTS }) => {
        const place = chassis ? intoCar(chassis, [...point, height]) : null;
        return { dents, place, depth: dents.depthAt(place) };
      });
      const alreadyDented = sides[0].depth + sides[1].depth;
      if (depth <= alreadyDented) return [];
      return [{ obstacle, own, other, depth, normal, region, point, height, sides, alreadyDented }];
    }),
  );
}

/** 接觸力：推開兩邊、加深凹痕、磨擦。回傳給 carBody 的衝量、法向力、滑動與靠近的速度 */
export function press(contact, carBody, obstacleBody, dt) {
  const { own, other, depth, normal, point, sides } = contact;
  const height = Math.min(own.top, other.top) - Math.max(own.bottom, other.bottom);
  const softSides = sides.filter(({ dents }) => dents !== NEVER_DENTS);
  const stiffness = (STIFFNESS_PER_METRE * height) / softSides.length;

  const crushed = (depth - ELASTIC_LIMIT * softSides.length) * (1 - SPRINGBACK);
  const dented = Math.max(contact.alreadyDented, crushed);
  if (dented > contact.alreadyDented) {
    const deeper = (dented - contact.alreadyDented) / softSides.length;
    for (const side of softSides) {
      side.depth += deeper;
      side.dents.deepen(side.place, side.depth);
    }
  }

  const velocity = velocityAt(carBody, point);
  const obstacleVelocity = velocityAt(obstacleBody, point);
  const relative = [velocity[0] - obstacleVelocity[0], velocity[1] - obstacleVelocity[1]];
  const separating = dot(relative, normal);
  const normalMobility = mobility(carBody, point, normal) + mobility(obstacleBody, point, normal);
  const damping = 2 * DAMPING_RATIO * Math.sqrt(stiffness / normalMobility);
  const spring = Math.min(stiffness * depth, (stiffness / SPRINGBACK) * (depth - dented));
  const force = Math.max(0, spring - damping * separating);

  const tangent = [-normal[1], normal[0]];
  const slip = dot(relative, tangent);
  const slipMobility = mobility(carBody, point, tangent) + mobility(obstacleBody, point, tangent);
  const rising = risingAt(carBody, point) - risingAt(obstacleBody, point);
  const riseMobility = VERTICAL_LEVER * (carBody.inverseMass + obstacleBody.inverseMass);
  const wanted = [-slip / slipMobility, -rising / riseMobility];
  const grip = Math.min(1, (BODY_FRICTION * force * dt) / (Math.hypot(...wanted) || 1));
  const [friction, lift] = wanted.map((impulse) => impulse * grip);
  const impulse = [0, 1].map((k) => normal[k] * force * dt + tangent[k] * friction);
  push(carBody, point, impulse);
  push(obstacleBody, point, [-impulse[0], -impulse[1]]);
  return { impulse: [...impulse, lift], force, slip, closing: Math.max(0, -separating) };
}
