import { WHEEL_RADIUS } from './chassis.js';
import {
  CAR,
  GARAGE,
  carOutline,
  convexDistance,
  fromCarToGarage,
  rectangle,
  solidsDistance,
} from './geometry.js';
import { createRigidBody, findContacts, press, velocityAt } from './impact.js';
import { createLooseParts } from './loose-parts.js';
import { createWorld } from './physics.js';
import { buildSurroundings, createPlayer } from './surroundings.js';

export const STEERING_LOCK = 360;
const MAX_WHEEL_ANGLE = Math.atan(CAR.wheelbase / CAR.minTurnRadius);

const MASS = 1980;
const CENTRE_OF_MASS = { centreAhead: 1.4, centreHeight: 0.52 };
const BRAKING_AT_FULL = 8;
const PEDAL_BRAKING = 5.5;
const REGENERATION = 1.6;
const DRIVE_WHEN_BLOCKED = 3;
const PEDAL_JERK = 4;
const FULL_THROTTLE_JERK = 25;
const BRAKE_JERK = 40;
const CREEP_TO_LIMIT = 4;
const AT_REST = 0.02;

/** 後照鏡被碰到時，慢的會往後折，快的會斷 */
const MIRROR_BREAKING_SPEED = 1.5;
const MIRROR_HEIGHT = 1.12;
const LONGEST_STEP = 1 / 280;
const CLEAR_OF_CONTACT = { distance: 0.15, seconds: 1 };
/** 輪胎頂住車檔時，胎體變形吸收的力（牛頓／每公尺每秒，每輪） */
const TYRE_AGAINST_STOP = 24000;
const TYRE_CONTACT_HEIGHT = 0.1;
const TYRE_REACH = 0.21;

const LINE_TOLERANCE = 0.05;
const MAX_SKEW = (4 * Math.PI) / 180;
const TYRE_TO_STOP = 0.06;

export const steeringToCurvature = (steering) =>
  Math.tan((steering / STEERING_LOCK) * MAX_WHEEL_ANGLE) / CAR.wheelbase;
export const curvatureToSteering = (curvature) =>
  (Math.atan(curvature * CAR.wheelbase) / MAX_WHEEL_ANGLE) * STEERING_LOCK;

const frameOf = ({ chassis: { position, axes } }) => ({ position, axes });
const IMMOVABLE = createRigidBody({ mass: Infinity, x: 0, y: 0 });

const tyreOutlines = (pose) =>
  [0, CAR.wheelbase].flatMap((axle) =>
    [-CAR.track / 2, CAR.track / 2].map((side) =>
      fromCarToGarage(pose, [
        [axle - TYRE_REACH, side - 0.127],
        [axle + TYRE_REACH, side - 0.127],
        [axle + TYRE_REACH, side + 0.127],
        [axle - TYRE_REACH, side + 0.127],
      ]),
    ),
  );

/** occupied：{ 80: boolean, 82: boolean }，這兩格有沒有停車。不用時要呼叫 dispose */
export function createVehicle({ layout, occupied, start }) {
  const world = createWorld();
  const { building, parkedCars, stops, stopIds } = buildSurroundings(world, { layout, occupied });
  const obstacles = [...building, ...parkedCars];
  const player = createPlayer(world, {
    ...{ pose: start, mass: MASS, ...CENTRE_OF_MASS },
    ...{ wheelbase: CAR.wheelbase, track: CAR.track },
  });
  const { chassis } = player;
  const cars = [player, ...parkedCars];
  const loose = createLooseParts(world);
  let direction = 0;
  /** 離上一次碰到走了多遠、多久。停在車格裡時本來就頂著車檔，不算剛碰到 */
  const sinceTouch = {
    hit: { distance: Infinity, seconds: Infinity },
    stop: { distance: 0, seconds: 0 },
  };
  /** 目前的加速與煞車力道（公尺／秒²） */
  const pedals = { drive: 0, brake: 0 };

  const vehicle = {
    ...{ world, chassis, parkedCars, obstacles, stops, dents: player.dents },
    pose: chassis.pose,
    speed: 0,
    isBraking: true,
    /** 馬達正在給的加速度（公尺／秒²），倒車是負的 */
    drive: 0,
    steering: 0,
    gearChanges: 0,
    hits: 0,
    travelled: 0,
    event: null,
    /** 這一次更新裡每個接觸面的狀況，給畫面畫凹痕與刮痕。car 與 obstacle 是撞在一起的兩邊 */
    contacts: [],
    /** 折起來或斷掉的後照鏡：{ car, side, isBroken } */
    lostMirrors: [],
    /** 掉下來的零件與碎片，見 loose-parts.js */
    looseParts: loose.parts,
    /** 這一次更新裡車身受撞擊的速度變化，車身座標（公尺／秒） */
    shock: { forward: 0, left: 0 },

    /**
     * controls：throttle 1 前進、-1 倒車、0 放開；speedLimit 開到多快為止（公尺／秒）；
     * acceleration 最多加速多快；steering 方向盤角度（度，左正）；handBrake 0 到 1
     */
    step(dt, controls) {
      const steering = controls.steering ?? vehicle.steering;
      vehicle.steering = Math.max(-STEERING_LOCK, Math.min(STEERING_LOCK, steering));
      const isBlocked = vehicle.contacts.length > 0;
      vehicle.contacts = [];
      vehicle.shock = { forward: 0, left: 0 };
      if (!dt) return;
      const steps = Math.ceil(dt / LONGEST_STEP);
      for (let i = 0; i < steps; i++) advance(dt / steps, { ...controls, isBlocked });
      vehicle.contacts.forEach(loose.shatter);
      loose.read();
    },

    nearest() {
      let nearest = { name: null, distance: Infinity };
      for (const { name, solids } of obstacles) {
        const distance = solidsDistance(player.solids, solids, nearest.distance);
        if (distance < nearest.distance) nearest = { name, distance };
      }
      return nearest;
    },

    isParked() {
      const { width, length } = GARAGE.bay;
      const isInside = carOutline(vehicle.pose).every(
        ([x, y]) =>
          x > -LINE_TOLERANCE &&
          x < width + LINE_TOLERANCE &&
          y > -LINE_TOLERANCE &&
          y < length + LINE_TOLERANCE,
      );
      const isStraight = Math.abs(Math.cos(vehicle.pose.th)) < Math.sin(MAX_SKEW);
      if (Math.abs(vehicle.speed) >= AT_REST || !isStraight || !isInside) return false;
      const own = GARAGE.stops[layout].map(rectangle);
      return tyreOutlines(vehicle.pose).some((tyre) =>
        own.some((stop) => convexDistance(tyre, stop) < TYRE_TO_STOP),
      );
    },

    dispose: world.dispose,
  };
  return vehicle;

  function advance(dt, controls) {
    const { torque = 0, ...brakes } = operatePedals(controls, dt);
    vehicle.isBraking = !torque;
    vehicle.drive = torque / (MASS * WHEEL_RADIUS);
    const steer = Math.atan(steeringToCurvature(vehicle.steering) * CAR.wheelbase);
    chassis.drive({ torque, ...brakes, steer }, dt);
    const moving = cars.filter(({ chassis: { isMoving } }) => isMoving());
    for (const car of moving) {
      if (car !== player) car.chassis.drive({ handBrake: 1, brake: 0.2 }, dt);
      crash(car, moving, dt);
    }
    leanOnStops(dt);
    world.advance(dt);
    for (const car of moving) {
      car.chassis.read();
      car.follow();
    }
    updateProgress(dt, controls.throttle);
  }

  /** 踏板力道漸進：放開時動能回收，反方向踩是煞車，停住後才會換方向 */
  function operatePedals({ throttle, speedLimit, isBlocked, handBrake = 0, ...controls }, dt) {
    const speed = chassis.velocity.forward;
    const isBraking = speed * throttle < 0 && Math.abs(speed) > AT_REST;
    if (!throttle || isBraking) {
      pedals.drive = 0;
      const wanted = isBraking ? PEDAL_BRAKING : REGENERATION;
      pedals.brake = Math.min(wanted, pedals.brake + BRAKE_JERK * dt);
      return { brake: pedals.brake / BRAKING_AT_FULL, handBrake };
    }
    pedals.brake = 0;
    const towardLimit = CREEP_TO_LIMIT * (speedLimit - Math.abs(speed));
    const isAtFullThrottle = controls.acceleration > DRIVE_WHEN_BLOCKED;
    const most = isBlocked
      ? Math.max(DRIVE_WHEN_BLOCKED, controls.acceleration)
      : controls.acceleration;
    const wanted = Math.max(-REGENERATION, Math.min(most, towardLimit));
    const maxChange = (isAtFullThrottle ? FULL_THROTTLE_JERK : PEDAL_JERK) * dt;
    pedals.drive += Math.max(-maxChange, Math.min(maxChange, wanted - pedals.drive));
    if (pedals.drive < 0) return { brake: -pedals.drive / BRAKING_AT_FULL, handBrake };
    return { torque: throttle * pedals.drive * MASS * WHEEL_RADIUS, handBrake };
  }

  /** 兩台都在動的車只算一次，由排在前面的那台算 */
  function crash(car, moving, dt) {
    const alreadyDone = moving.slice(0, moving.indexOf(car));
    const others = obstacles.filter((other) => other !== car && !alreadyDone.includes(other));
    for (const contact of findContacts(car, others)) {
      const { obstacle, own, other, point, height } = contact;
      if (own.mirror || other.mirror) {
        hitMirror(own.mirror ? { car, side: own.mirror } : { car: obstacle, side: other.mirror }, {
          ...{ point, between: [car, obstacle] },
        });
        continue;
      }
      const { impulse, force, slip, closing } = press(
        contact,
        car.chassis.rigidBody,
        obstacle.chassis?.rigidBody ?? IMMOVABLE,
        dt,
      );
      car.chassis.push(impulse, [...point, height]);
      obstacle.chassis?.push(
        impulse.map((component) => -component),
        [...point, height],
      );
      const isDeeper = contact.depth > contact.alreadyDented;
      note({ ...contact, car, force, closing, isDeeper, slid: Math.abs(slip) * dt });
      if (car === player) feel(impulse, obstacle);
    }
  }

  function hitMirror({ car, side }, { point, between }) {
    const [a, b] = between.map(({ chassis: c }) => velocityAt(c?.rigidBody ?? IMMOVABLE, point));
    const isBroken = Math.hypot(a[0] - b[0], a[1] - b[1]) > MIRROR_BREAKING_SPEED;
    car.loseMirror(side);
    vehicle.lostMirrors.push({ car, side, isBroken });
    if (isBroken) {
      const [velocity] = [a, b].sort((p, q) => Math.hypot(...q) - Math.hypot(...p));
      loose.breakMirror({ car, side, position: [...point, MIRROR_HEIGHT], velocity });
    }
    if (between.includes(player)) {
      reportTouch({ type: 'hit', name: between.find((c) => c !== player).name });
    }
  }

  function note(contact) {
    const { car, obstacle, own, other } = contact;
    const isSame = (c) =>
      c.car === car &&
      c.obstacle === obstacle &&
      c.own.bottom === own.bottom &&
      c.other.bottom === other.bottom;
    const index = vehicle.contacts.findIndex(isSame);
    const record = {
      ...contact,
      ...{ frame: frameOf(car), obstacleFrame: obstacle.chassis && frameOf(obstacle) },
      slid: contact.slid + (vehicle.contacts[index]?.slid ?? 0),
      closing: Math.max(contact.closing, vehicle.contacts[index]?.closing ?? 0),
      isDeeper: contact.isDeeper || (vehicle.contacts[index]?.isDeeper ?? false),
    };
    if (index < 0) vehicle.contacts.push(record);
    else vehicle.contacts[index] = record;
  }

  function feel([ix, iy], obstacle) {
    const { th } = chassis.pose;
    vehicle.shock.forward += (ix * Math.cos(th) + iy * Math.sin(th)) / MASS;
    vehicle.shock.left += (iy * Math.cos(th) - ix * Math.sin(th)) / MASS;
    reportTouch({ type: 'hit', name: obstacle.name });
  }

  function leanOnStops(dt) {
    const { pose, velocity } = chassis;
    for (const { forward, left } of chassis.wheelsOn(stopIds)) {
      const [[x, y]] = fromCarToGarage(pose, [[forward, left]]);
      const impulse = -TYRE_AGAINST_STOP * velocity.forward * dt;
      const along = [impulse * Math.cos(pose.th), impulse * Math.sin(pose.th), 0];
      chassis.push(along, [x, y, TYRE_CONTACT_HEIGHT]);
      reportTouch({ type: 'stop', name: '車檔' });
    }
  }

  function reportTouch({ type, name }) {
    const { distance, seconds } = sinceTouch[type];
    sinceTouch[type] = { distance: 0, seconds: 0 };
    if (distance < CLEAR_OF_CONTACT.distance || seconds < CLEAR_OF_CONTACT.seconds) return;
    if (type === 'hit') vehicle.hits++;
    vehicle.event = { type, name, speed: chassis.velocity.forward };
  }

  function updateProgress(dt, throttle) {
    const { forward } = chassis.velocity;
    vehicle.pose = chassis.pose;
    vehicle.speed = Math.abs(forward) < AT_REST && !pedals.drive ? 0 : forward;
    const distance = Math.abs(forward) * dt;
    vehicle.travelled += distance;
    for (const since of Object.values(sinceTouch)) {
      since.distance += distance;
      since.seconds += dt;
    }
    if (throttle && throttle !== direction && forward * throttle > AT_REST) {
      if (direction) vehicle.gearChanges++;
      direction = throttle;
    }
  }
}
