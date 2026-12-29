import {
  CAR,
  GARAGE,
  carOutline,
  chamferedRectangle,
  convexDistance,
  convexOverlap,
  fromCarToGarage,
  mirrorOutlines,
  rectangle,
} from './geometry.js';

export const STEERING_LOCK = 360;
export const MAX_WHEEL_ANGLE = Math.atan(CAR.wheelbase / CAR.minTurnRadius);

const MAX_FORWARD = 1.7;
const MAX_REVERSE = 1.1;
const ACCELERATION = 0.9;
const COASTING = 2;
const BRAKING = 3.5;
const MAX_SUBSTEP = 0.01;
const CLEAR_OF_CONTACT = 0.05;
const TYRE_REACH = 0.179;
const CAR_HEIGHT = 1.75;

const LINE_TOLERANCE = 0.05;
const MAX_SKEW = (4 * Math.PI) / 180;
const TYRE_TO_STOP = 0.06;

export const steeringToCurvature = (steering) =>
  Math.tan((steering / STEERING_LOCK) * MAX_WHEEL_ANGLE) / CAR.wheelbase;
export const curvatureToSteering = (curvature) =>
  (Math.atan(curvature * CAR.wheelbase) / MAX_WHEEL_ANGLE) * STEERING_LOCK;

const UP = Math.PI / 2;
export const PARKED_CARS = [
  { id: '80', name: '80 號車', x: 4.77, y: 2.775, length: 4.85, width: 1.9, th: UP },
  { id: '82', name: '82 號車', x: -1.19, y: 2.875, length: 4.65, width: 1.9, th: UP },
  { id: '83', name: '83 號車', x: -3.65, y: 2.775, length: 4.85, width: 1.9, th: UP },
  { id: '85', name: '85 號車', x: 8.15, y: 6.86, length: 4.07, width: 1.7, th: Math.PI },
  { id: '87', name: '對面的車', x: 4.43, y: 14.3, length: 4.63, width: 1.8, th: UP },
  { id: 'n', name: '對面的車', x: 5.1, y: -8.0, length: 4.6, width: 1.76, th: UP },
  { id: 'a', name: '對面的車', x: 1.2, y: -8.1, length: 4.5, width: 1.8, th: UP },
  { id: 'm', name: '對面的車', x: 9.85, y: -8.0, length: 4.67, width: 1.9, th: UP },
];

function parkedCarOutline({ x, y, length, width, th }) {
  const [w, h] = th === UP ? [width, length] : [length, width];
  return chamferedRectangle({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });
}

function buildObstacles(occupied) {
  const cars = PARKED_CARS.filter(({ id }) => occupied[id] ?? true);
  return [
    { name: '大柱子', height: Infinity, outline: rectangle(GARAGE.pillar) },
    { name: '消防箱', height: Infinity, outline: rectangle(GARAGE.hydrant) },
    { name: '對面柱子', height: Infinity, outline: rectangle(GARAGE.rearPillar) },
    {
      name: '牆',
      height: Infinity,
      outline: rectangle({ x0: 5.75, x1: 9.2, y0: 10.45, y1: 16.9 }),
    },
    { name: '牆', height: Infinity, outline: rectangle({ x0: 11.2, x1: 13, y0: -12, y1: 18 }) },
    { name: '牆', height: Infinity, outline: rectangle({ x0: -18, x1: 13, y0: 16.9, y1: 18 }) },
    { name: '牆', height: Infinity, outline: rectangle({ x0: -18, x1: 13, y0: -12, y1: -10.9 }) },
    { name: '邊界', height: Infinity, outline: rectangle({ x0: -18, x1: -16.6, y0: -12, y1: 18 }) },
    ...cars.map((c) => ({ name: c.name, height: CAR_HEIGHT, outline: parkedCarOutline(c) })),
  ];
}

function buildStops(layout, occupied) {
  const neighbour = GARAGE.stops.now.map((s) => ({ ...s, x0: s.x0 - 2.43, x1: s.x1 - 2.43 }));
  return [...GARAGE.stops[layout], ...(occupied[82] ? [] : neighbour)];
}

const BOTH_WAYS = 0;

function tyreOutlines(pose, direction) {
  return [0, CAR.wheelbase].flatMap((axle) =>
    [-0.818, 0.818].map((side) => {
      const rear = axle - (direction > 0 ? 0 : TYRE_REACH);
      const front = axle + (direction < 0 ? 0 : TYRE_REACH);
      return fromCarToGarage(pose, [
        [rear, side - 0.127],
        [front, side - 0.127],
        [front, side + 0.127],
        [rear, side + 0.127],
      ]);
    }),
  );
}

const bodyOutlines = (pose) => [carOutline(pose), ...mirrorOutlines(pose)];

export const findCollision = (pose, obstacles) => {
  const body = bodyOutlines(pose);
  return obstacles.find((o) => body.some((part) => convexOverlap(part, o.outline)));
};

export const touchesStop = (pose, stops, direction) =>
  tyreOutlines(pose, direction).some((tyre) =>
    stops.some((s) => convexOverlap(tyre, rectangle(s))),
  );

/** occupied：{ 80: boolean, 82: boolean }，這兩格有沒有停車 */
export function createVehicle({ layout, occupied, start }) {
  const obstacles = buildObstacles(occupied);
  const stops = buildStops(layout, occupied);
  let direction = 0;
  let touching = false;
  let freeDistance = 0;

  const vehicle = {
    pose: { ...start },
    obstacles,
    stops,
    speed: 0,
    steering: 0,
    gearChanges: 0,
    hits: 0,
    travelled: 0,
    event: null,

    /** throttle：1 前進、-1 倒車、0 放開；steeringRate：度／秒 */
    step(dt, throttle, steeringRate = 0, slow = false) {
      vehicle.steering = Math.max(
        -STEERING_LOCK,
        Math.min(STEERING_LOCK, vehicle.steering + steeringRate * dt),
      );
      vehicle.speed = nextSpeed(vehicle.speed, dt, throttle, slow);

      const steps = Math.ceil((Math.abs(vehicle.speed) * dt) / MAX_SUBSTEP);
      const curvature = steeringToCurvature(vehicle.steering);
      for (let i = 0; i < steps; i++) {
        const d = (vehicle.speed * dt) / steps;
        const { x, y, th } = vehicle.pose;
        const heading = th + (curvature * d) / 2;
        const next = {
          x: x + d * Math.cos(heading),
          y: y + d * Math.sin(heading),
          th: th + curvature * d,
        };
        const obstacle = findCollision(next, obstacles);
        if (obstacle || touchesStop(next, stops, Math.sign(d))) {
          if (!touching) {
            if (obstacle) vehicle.hits++;
            vehicle.event = { type: obstacle ? 'hit' : 'stop', name: obstacle?.name ?? '車檔' };
          }
          touching = true;
          freeDistance = 0;
          vehicle.speed = 0;
          return;
        }
        vehicle.pose = next;
        vehicle.travelled += Math.abs(d);
        freeDistance += Math.abs(d);
        if (freeDistance > CLEAR_OF_CONTACT) touching = false;
        if (Math.sign(d) !== direction) {
          if (direction) vehicle.gearChanges++;
          direction = Math.sign(d);
        }
      }
    },

    nearest() {
      const body = bodyOutlines(vehicle.pose);
      return obstacles
        .map((o) => ({
          name: o.name,
          distance: Math.min(...body.map((part) => convexDistance(part, o.outline))),
        }))
        .reduce((a, b) => (b.distance < a.distance ? b : a));
    },

    isParked() {
      const { width, length } = GARAGE.bay;
      const inside = carOutline(vehicle.pose).every(
        ([x, y]) =>
          x > -LINE_TOLERANCE &&
          x < width + LINE_TOLERANCE &&
          y > -LINE_TOLERANCE &&
          y < length + LINE_TOLERANCE,
      );
      const straight = Math.abs(Math.cos(vehicle.pose.th)) < Math.sin(MAX_SKEW);
      if (Math.abs(vehicle.speed) >= 0.01 || !straight || !inside) return false;
      const own = GARAGE.stops[layout].map(rectangle);
      return tyreOutlines(vehicle.pose, BOTH_WAYS).some((tyre) =>
        own.some((s) => convexDistance(tyre, s) < TYRE_TO_STOP),
      );
    },
  };
  return vehicle;
}

function nextSpeed(speed, dt, throttle, slow) {
  if (!throttle) return Math.sign(speed) * Math.max(0, Math.abs(speed) - COASTING * dt);
  const rollingBack = speed * throttle < 0;
  if (rollingBack) return speed + throttle * BRAKING * dt;
  const limit = (throttle > 0 ? MAX_FORWARD : MAX_REVERSE) * (slow ? 0.35 : 1);
  const current = Math.abs(speed);
  return (
    throttle *
    (current > limit
      ? Math.max(limit, current - COASTING * dt)
      : Math.min(limit, current + ACCELERATION * dt))
  );
}
