import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hold, placeCar } from './driving.js';

const EAST_WALL = 11.2;
const FRONT_BUMPER = 3.76;
const intoWall = { x: 4, y: 8.75, th: 0 };
const intoCar85 = { x: 3.2, y: 6.9, th: Math.PI };
const car = (vehicle, id) => vehicle.parkedCars.find((parked) => parked.id === id);

test('撞牆：開得越快凹得越深，車頭不會穿過牆', () => {
  const slow = hold(placeCar(intoWall), { forward: true, slow: true }, 9);
  const calm = hold(placeCar(intoWall), { forward: true }, 6);
  const fast = hold(placeCar({ ...intoWall, x: -6 }), { forward: true, boost: true }, 4);
  const dents = [slow, calm, fast].map((vehicle) => vehicle.dents.deepest());
  assert.ok(dents[0] > 0.003 && dents[0] < 0.5 * dents[1]);
  assert.ok(dents[1] > 0.03 && dents[1] < 0.1);
  assert.ok(dents[2] > 0.2 && dents[2] < 0.6);
  for (const [i, { pose }] of [slow, calm, fast].entries()) {
    assert.ok(pose.x + FRONT_BUMPER < EAST_WALL + dents[i] + 0.02);
  }
  [slow, calm, fast].forEach((vehicle) => vehicle.dispose());
});

test('撞停著的車：對方被推動、兩台都凹，沒撞到的車不動', () => {
  const vehicle = placeCar(intoCar85);
  const [before, untouched] = ['85', '80'].map((id) => car(vehicle, id).pose);
  hold(vehicle, { backward: true }, 5);
  const pushed = car(vehicle, '85').pose.x - before.x;
  assert.ok(pushed > 0.02 && pushed < 0.4);
  assert.ok(car(vehicle, '85').dents.deepest() > 0.005);
  assert.ok(vehicle.dents.deepest() > 0.005);
  assert.deepEqual(car(vehicle, '80').pose, untouched);
  assert.equal(car(vehicle, '80').dents.deepest(), 0);
  vehicle.dispose();
});

test('連環撞：83 號車被撞開，再去推到 82 號車', () => {
  const vehicle = placeCar({ x: -15, y: 4.2, th: 0 });
  const before = car(vehicle, '82').pose.x;
  hold(vehicle, { forward: true, boost: true }, 3);
  assert.ok(car(vehicle, '82').pose.x > before + 0.1);
  assert.ok(car(vehicle, '82').dents.deepest() > 0.01);
  vehicle.dispose();
});

test('小角度貼著柱子：會磨過去而不是卡住，並且被帶歪', () => {
  const start = { x: 1.42, y: 1.5, th: Math.PI / 2 - 0.08 };
  const vehicle = placeCar(start);
  let slid = 0;
  hold(vehicle, { forward: true }, 5, ({ contacts }) => {
    for (const contact of contacts) slid += contact.slid;
  });
  assert.ok(slid > 0.5);
  assert.ok(vehicle.pose.y > start.y + 3);
  assert.ok(vehicle.pose.th > start.th + 0.002);
  vehicle.dispose();
});

test('車道柱子開不過去', () => {
  const vehicle = placeCar({ x: -9.4, y: 8.2, th: 0.86 });
  let hitName = null;
  hold(vehicle, { forward: true }, 6, ({ event }) => (hitName ??= event?.name));
  assert.equal(hitName, '車道柱子');
  assert.ok(vehicle.pose.y < 9.2);
  vehicle.dispose();
});

test('同一個地方再輕輕碰一次，不會越凹越深', () => {
  const vehicle = hold(placeCar(intoWall), { forward: true }, 6);
  const before = vehicle.dents.deepest();
  hold(vehicle, { backward: true }, 1.5);
  hold(vehicle, { forward: true, slow: true }, 6);
  assert.equal(vehicle.hits, 2);
  assert.ok(vehicle.dents.deepest() < before + 0.001);
  vehicle.dispose();
});

const beside = (y) => ({ x: 1.58, y, th: Math.PI / 2 });

test('後照鏡碰到柱子：慢的折起來，快的斷掉，之後就不再卡住', () => {
  const slow = hold(placeCar(beside(1.6)), { forward: true }, 0.1);
  assert.deepEqual(
    slow.lostMirrors.map(({ side, isBroken }) => [side, isBroken]),
    [[-1, false]],
  );
  assert.equal(slow.looseParts.length, 0);

  const fast = hold(placeCar(beside(-2.5)), { forward: true, boost: true }, 4);
  assert.deepEqual(
    fast.lostMirrors.map(({ side, isBroken }) => [side, isBroken]),
    [[-1, true]],
  );
  assert.ok(fast.looseParts.some(({ kind }) => kind === 'mirror'));
  assert.ok(fast.pose.y > 1);
  [slow, fast].forEach((vehicle) => vehicle.dispose());
});

test('高速撞牆會掉碎片，落在地上而不是穿過去', () => {
  const vehicle = hold(placeCar({ ...intoWall, x: -6 }), { forward: true, boost: true }, 4);
  hold(vehicle, {}, 2);
  assert.ok(vehicle.looseParts.length > 5);
  for (const { position } of vehicle.looseParts)
    assert.ok(position[2] > -0.02 && position[2] < 0.3);
  vehicle.dispose();
});

test('翻車：車身撐在地上不會沉下去，躺著的車一樣撞得到', () => {
  const vehicle = placeCar({ x: -14, y: 3.4, th: 0 });
  const fallen = car(vehicle, '83');
  fallen.chassis.push([0, 0, 5000], [-3.65 - 0.9, 2.8, 0.6]);
  hold(vehicle, {}, 4);
  assert.ok(fallen.chassis.axes.up[2] < 0.3);
  const lowest = Math.min(...fallen.solids.map(({ bottom }) => bottom));
  assert.ok(lowest > -0.05 && lowest < 0.15);

  const before = fallen.chassis.pose.x;
  hold(vehicle, { forward: true, boost: true }, 2.5);
  assert.ok(vehicle.hits > 0);
  assert.ok(vehicle.dents.deepest() > 0.02);
  assert.ok(fallen.chassis.pose.x > before + 0.05);
  vehicle.dispose();
});
