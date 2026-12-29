/** 駕駛：把按鍵，或示範路線，變成每一步的踏板與方向盤（格式見 vehicle.js 的 controls） */
import { STEERING_LOCK, curvatureToSteering } from './vehicle.js';

const PARKING = { forward: 1.7, reverse: 1.1, acceleration: 1 };
const CAREFUL = 0.35;
const FULL_THROTTLE = { forward: 14, reverse: 5, acceleration: 6.5 };
const STEERING_RATE = 300;
const CENTERING_RATE = 420;
/** 車子動起來以後，放開的方向盤會自己轉回來，越快轉得越快 */
const SELF_CENTERING = { from: 0.5, perSpeed: 150 };

const approach = (value, target, maxChange) =>
  value + Math.max(-maxChange, Math.min(maxChange, target - value));

/** keys：{ forward, backward, left, right, center, slow, boost, handBrake } */
export function driveWithKeys(keys, vehicle, dt) {
  const throttle = Number(!!keys.forward) - Number(!!keys.backward);
  const turn = Number(!!keys.left) - Number(!!keys.right);
  const style = keys.boost ? FULL_THROTTLE : PARKING;
  const topSpeed = throttle < 0 ? style.reverse : style.forward;
  return {
    throttle,
    speedLimit: topSpeed * (keys.slow ? CAREFUL : 1),
    acceleration: style.acceleration,
    handBrake: Number(!!keys.handBrake),
    steering: turnWheel({ turn, isCentering: keys.center }, vehicle, dt),
  };
}

function turnWheel({ turn, isCentering }, { steering, speed }, dt) {
  if (turn) return approach(steering, turn * STEERING_LOCK, STEERING_RATE * dt);
  const { from, perSpeed } = SELF_CENTERING;
  const byItself = Math.max(0, Math.abs(speed) - from) * perSpeed;
  const rate = isCentering ? CENTERING_RATE : Math.min(CENTERING_RATE, byItself);
  return approach(steering, 0, rate * dt);
}

const ROUTE = {
  ...{ speed: 0.95, acceleration: 0.6, throughCorner: 0.15, steeringRate: 520 },
  ...{ gearChangePause: 0.9, arrived: 0.006, onAngle: 6 },
};
/** 偏離路線時，大約走幾公尺修回來 */
const CORRECTION_DISTANCE = 0.8;

/** 同方向、同樣方向盤角度的一段路 */
function splitLegs(points) {
  const legs = [];
  points.slice(1).forEach((point, i) => {
    const { curvature, direction } = point;
    const last = legs.at(-1);
    if (last?.direction === direction && last.curvature === curvature) last.points.push(point);
    else legs.push({ direction, curvature, points: [points[i], point] });
  });
  return legs;
}

/** 照著路線開：每一段開到底、轉好方向盤，再開下一段 */
export function createRouteDriver(points) {
  const legs = splitLegs(points);
  let pause = 0.6;
  let index = 0;

  return {
    isFinished: () => index >= legs.length,

    controls(vehicle, dt) {
      const leg = legs[Math.min(index, legs.length - 1)];
      const { direction } = leg;
      const { remaining, sideways, skew } = deviationFrom(leg, vehicle.pose);
      const next = legs[index + 1];
      const isPassingThrough = next?.direction === direction;
      const curvature =
        leg.curvature -
        sideways / CORRECTION_DISTANCE ** 2 -
        (2 * direction * skew) / CORRECTION_DISTANCE;
      const wanted = Math.max(
        -STEERING_LOCK,
        Math.min(STEERING_LOCK, curvatureToSteering(curvature)),
      );
      const steering = approach(vehicle.steering, wanted, ROUTE.steeringRate * dt);

      if (index < legs.length && remaining < ROUTE.arrived) {
        index++;
        if (next && !isPassingThrough) pause = ROUTE.gearChangePause;
      }
      const isTurningWheel = Math.abs(wanted - steering) > ROUTE.onAngle;
      if (pause > 0) pause -= dt;
      const mustWait = pause > 0 || index >= legs.length;
      const atEnd = isPassingThrough ? ROUTE.throughCorner : 0;
      const whileTurning = isTurningWheel ? ROUTE.throughCorner : ROUTE.speed;
      const braking = Math.sqrt(atEnd ** 2 + 2 * ROUTE.acceleration * Math.max(0, remaining));
      return {
        throttle: mustWait ? 0 : direction,
        speedLimit: Math.min(whileTurning, braking),
        ...{ acceleration: ROUTE.acceleration, handBrake: 0, steering },
      };
    },
  };
}

/** 離這一段終點還有多遠，以及偏左多少、車頭偏左多少 */
function deviationFrom({ points, direction }, { x, y, th }) {
  const nearest = points.reduce((a, b) =>
    Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a,
  );
  const along = (point) => (point.x - x) * Math.cos(point.th) + (point.y - y) * Math.sin(point.th);
  const end = points.at(-1);
  return {
    remaining: along(end) * direction,
    sideways: (x - nearest.x) * -Math.sin(nearest.th) + (y - nearest.y) * Math.cos(nearest.th),
    skew: Math.atan2(Math.sin(th - nearest.th), Math.cos(th - nearest.th)),
  };
}
