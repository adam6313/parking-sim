import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRouteDriver } from '../src/sim/driver.js';
import { DOORS, GARAGE, doorOpening } from '../src/sim/geometry.js';
import { demoRoutes } from '../src/sim/routes.js';
import { findCollision } from '../src/sim/surroundings.js';
import { FULL, hold, placeCar } from './driving.js';

const [driverDoor] = DOORS;
const FRAME = 1 / 60;

const parked = (layout, occupied = FULL) =>
  placeCar(GARAGE.parkedPose[layout], { layout, occupied });
const onOpenRoad = () => placeCar({ x: -15, y: 7.4, th: 0 });

for (const { layout, mode, occupied82, gearChanges, points } of demoRoutes) {
  test(`示範路線 ${layout} ${mode}，82 號${occupied82 ? '有車' : '空著'}：開得到終點、不碰撞`, () => {
    const { x, y, th } = points[0];
    const vehicle = placeCar({ x, y, th }, { layout, occupied: { 80: true, 82: occupied82 } });
    assert.equal(findCollision(vehicle.pose, vehicle.obstacles), undefined);

    const driver = createRouteDriver(points);
    for (let t = 0; t < 60 && !driver.isFinished(); t += FRAME) {
      vehicle.step(FRAME, driver.controls(vehicle, FRAME));
    }
    hold(vehicle, {}, 1.5);

    const goal = points.at(-1);
    assert.equal(vehicle.hits, 0);
    assert.equal(vehicle.gearChanges, gearChanges);
    assert.ok(Math.hypot(vehicle.pose.x - goal.x, vehicle.pose.y - goal.y) < 0.15);
    assert.equal(vehicle.isParked(), mode === 'in');
    vehicle.dispose();
  });
}

for (const layout of ['now', 'flip']) {
  test(`車檔在 ${layout}：停車速度倒車會被擋住、不算碰撞，往前開得走`, () => {
    const { x, y, th } = GARAGE.parkedPose[layout];
    const ahead = Math.sign(Math.sin(th));
    const vehicle = placeCar({ x, y: y + ahead * 1.2, th }, { layout });
    const events = [];
    hold(vehicle, { backward: true }, 6, ({ event }) => event && events.push(event.type));
    hold(vehicle, {}, 1);
    assert.ok(Math.abs(vehicle.pose.y - y) < 0.06);
    assert.ok(events.includes('stop'));
    assert.equal(vehicle.hits, 0);
    assert.equal(vehicle.isParked(), true);

    hold(vehicle, { forward: true }, 1.5);
    assert.ok((vehicle.pose.y - y) * ahead > 0.3);
    vehicle.dispose();
  });
}

test('加速倒車會爬過車檔', () => {
  const vehicle = placeCar({ x: 1.1, y: 5, th: Math.PI / 2 });
  let highest = 0;
  hold(vehicle, { backward: true, boost: true }, 2.5, ({ chassis }) => {
    highest = Math.max(highest, chassis.position[2]);
  });
  assert.ok(vehicle.pose.y < 1);
  assert.ok(highest > 0.05);
  vehicle.dispose();
});

test('一出來就右轉到底：撞到大柱子並停在外面', () => {
  const vehicle = placeCar({ x: 1.1, y: 1.5, th: Math.PI / 2 });
  vehicle.steering = -360;
  hold(vehicle, { forward: true, right: true }, 8);
  assert.equal(vehicle.hits > 0, true);
  assert.ok(Math.abs(vehicle.speed) < 0.05);
  assert.ok(vehicle.pose.y < GARAGE.pillar.y1 - 1.5);
  vehicle.dispose();
});

test('駕駛門：82 號有車時被擋住，空著時能開到底', () => {
  const opening = (vehicle) => doorOpening(vehicle.pose, driverDoor, vehicle.obstacles);
  const blocked = opening(parked('now'));
  assert.equal(blocked.blockedBy, '82 號車');
  assert.ok(blocked.width > 0.3 && blocked.width < 0.45);
  assert.equal(opening(parked('now', { 80: true, 82: false })).blockedBy, null);
});

test('平常維持停車速度，按住加速鍵才會快', () => {
  const calm = hold(onOpenRoad(), { forward: true }, 1.8);
  const fast = hold(onOpenRoad(), { forward: true, boost: true }, 1.8);
  assert.ok(calm.speed < 1.75);
  assert.ok(fast.speed > 8);
  const top = hold(onOpenRoad(), { forward: true, slow: true }, 3);
  assert.ok(top.speed < 0.7);
  [calm, fast, top].forEach((vehicle) => vehicle.dispose());
});

test('放開踏板會自己減速停住', () => {
  const vehicle = hold(onOpenRoad(), { forward: true }, 3);
  assert.ok(vehicle.speed > 1.5);
  hold(vehicle, {}, 2.5);
  assert.equal(vehicle.speed, 0);
  vehicle.dispose();
});

test('反方向踩是煞車：停得比放開踏板快，而且先停住才倒車', () => {
  const stoppingDistance = (keys) => {
    const vehicle = hold(onOpenRoad(), { forward: true }, 3);
    const from = vehicle.pose.x;
    while (vehicle.speed > 0.05) hold(vehicle, keys, FRAME);
    const distance = vehicle.pose.x - from;
    vehicle.dispose();
    return distance;
  };
  assert.ok(stoppingDistance({ backward: true }) < 0.6 * stoppingDistance({}));
});

test('懸吊：全力加速車頭抬起，煞車車頭下沉，轉彎往外傾', () => {
  const vehicle = hold(onOpenRoad(), { forward: true, boost: true }, 0.8);
  assert.ok(vehicle.chassis.axes.forward[2] > 0.01);
  hold(vehicle, { backward: true }, 0.35);
  assert.ok(vehicle.chassis.axes.forward[2] < -0.01);
  const turning = hold(onOpenRoad(), { forward: true, boost: true }, 1.1);
  let lean = 0;
  hold(
    turning,
    { left: true },
    0.7,
    ({ chassis }) => (lean = Math.max(lean, chassis.axes.left[2])),
  );
  assert.ok(lean > 0.005);
  [vehicle, turning].forEach((car) => car.dispose());
});

test('高速拉手煞車打方向盤：後輪打滑甩尾', () => {
  const vehicle = hold(onOpenRoad(), { forward: true, boost: true }, 1.2);
  hold(vehicle, { left: true }, 0.3);
  let slid = 0;
  hold(vehicle, { left: true, handBrake: true }, 1, ({ chassis }) => {
    slid = Math.max(slid, ...chassis.wheels.map(({ sliding }) => sliding));
  });
  assert.ok(slid > 2);
  assert.ok(vehicle.pose.th > 0.3);
  vehicle.dispose();
});

test('左轉時內側（左）前輪轉得比外側多', () => {
  const vehicle = onOpenRoad();
  vehicle.steering = 180;
  hold(vehicle, { left: true }, 0.2);
  const [left, right] = vehicle.chassis.wheels;
  assert.ok(left.steer > right.steer && right.steer > 0);
  vehicle.dispose();
});

test('方向盤：停著不動，開快了放手會自己回正', () => {
  const vehicle = onOpenRoad();
  hold(vehicle, { left: true }, 0.5);
  const turned = vehicle.steering;
  hold(vehicle, {}, 0.5);
  assert.equal(vehicle.steering, turned);
  hold(vehicle, { forward: true, boost: true }, 1);
  assert.ok(vehicle.steering < 0.5 * turned);
  vehicle.dispose();
});

test('車角從鄰車旁邊擦過去：外形沒有碰到就不算碰撞', () => {
  const { obstacles } = parked('now');
  const passingBy = [
    { x: 0.21, y: 6.32, th: 0.27 },
    { x: -2.64, y: 6.28, th: 1.26 },
    { x: -2.0, y: 7.11, th: -0.44 },
  ];
  for (const pose of passingBy) assert.equal(findCollision(pose, obstacles), undefined);
  assert.equal(findCollision({ x: -1.19, y: 5.6, th: 0 }, obstacles).name, '82 號車');
});
