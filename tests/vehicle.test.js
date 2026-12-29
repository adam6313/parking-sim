import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOORS, GARAGE, doorOpening } from '../src/sim/geometry.js';
import { demoRoutes } from '../src/sim/routes.js';
import { createVehicle, curvatureToSteering, findCollision } from '../src/sim/vehicle.js';

const FULL = { 80: true, 82: true };
const [driverDoor] = DOORS;

const parked = (layout, occupied = FULL) =>
  createVehicle({ layout, occupied, start: GARAGE.parkedPose[layout] });

function drive(vehicle, { throttle, seconds }) {
  for (let t = 0; t < seconds; t += 0.02) vehicle.step(0.02, throttle);
}

function follow(vehicle, points) {
  for (const { x, y, curvature, direction } of points.slice(1)) {
    const steering = curvatureToSteering(curvature);
    if (Math.abs(steering - vehicle.steering) > 0.5) Object.assign(vehicle, { speed: 0, steering });
    const remaining = () => {
      const { pose } = vehicle;
      const ahead = (x - pose.x) * Math.cos(pose.th) + (y - pose.y) * Math.sin(pose.th);
      return ahead * direction;
    };
    while (remaining() > 0.012 && !vehicle.event) vehicle.step(0.02, direction, 0, true);
  }
  vehicle.speed = 0;
}

for (const { layout, mode, occupied82, gearChanges, points } of demoRoutes) {
  test(`示範路線 ${layout} ${mode}，82 號${occupied82 ? '有車' : '空著'}：開得到終點、不碰撞`, () => {
    const occupied = { 80: true, 82: occupied82 };
    const { x, y, th } = points[0];
    const vehicle = createVehicle({ layout, occupied, start: { x, y, th } });
    assert.equal(findCollision(vehicle.pose, vehicle.obstacles), undefined);

    follow(vehicle, points);

    const goal = points.at(-1);
    assert.equal(vehicle.hits, 0);
    assert.equal(vehicle.gearChanges, gearChanges);
    assert.ok(Math.hypot(vehicle.pose.x - goal.x, vehicle.pose.y - goal.y) < 0.15);
    assert.equal(vehicle.isParked(), mode === 'in');
  });
}

for (const layout of ['now', 'flip']) {
  test(`車檔在 ${layout}：倒車會被擋住但不算碰撞，往前開得走`, () => {
    const vehicle = parked(layout);
    const { y } = vehicle.pose;

    drive(vehicle, { throttle: -1, seconds: 4 });
    assert.ok(Math.abs(vehicle.pose.y - y) < 0.03);
    assert.equal(vehicle.event.type, 'stop');
    assert.equal(vehicle.hits, 0);

    drive(vehicle, { throttle: 1, seconds: 1.2 });
    assert.ok(Math.abs(vehicle.pose.y - y) > 0.3);
  });
}

test('一出來就右轉到底：撞到大柱子並停在外面', () => {
  const vehicle = parked('now');
  vehicle.steering = -360;
  drive(vehicle, { throttle: 1, seconds: 8 });
  assert.equal(vehicle.event.name, '大柱子');
  assert.equal(vehicle.hits, 1);
  assert.equal(vehicle.speed, 0);
  assert.equal(findCollision(vehicle.pose, vehicle.obstacles), undefined);
});

test('駕駛門：82 號有車時被擋住，空著時能開到底', () => {
  const opening = (vehicle) => doorOpening(vehicle.pose, driverDoor, vehicle.obstacles);
  const blocked = opening(parked('now'));
  assert.equal(blocked.blockedBy, '82 號車');
  assert.ok(blocked.width > 0.3 && blocked.width < 0.45);
  assert.equal(opening(parked('now', { 80: true, 82: false })).blockedBy, null);
});
