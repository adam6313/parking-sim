import * as THREE from 'three';
import { clearEffects, showEffects } from './effects.js';
import { paintOf } from './paints.js';
import { markParkedCar, moveParkedCars, repairParkedCars } from './parked-cars.js';
import { markPlayerCar, repairPlayerCar } from './player-car.js';

const WALL_PAINT = new THREE.Color(0.5, 0.45, 0.35);

/** 把這一步的撞擊畫出來：雙方的凹痕與刮痕、被推動的車 */
export function showImpacts(dt, vehicle) {
  const { contacts, parkedCars } = vehicle;
  const marksOn = (id) =>
    contacts.flatMap((contact) => {
      if (contact.car.id === id) return onCar(contact);
      return contact.obstacle.id === id ? onObstacle(contact) : [];
    });
  markPlayerCar(marksOn('player'));
  for (const { id } of parkedCars) markParkedCar(id, marksOn(id));
  moveParkedCars(dt, vehicle);
  showEffects(dt, vehicle);
}

export function repairEverything() {
  repairPlayerCar();
  repairParkedCars();
  clearEffects();
}

const colorOf = ({ id }) => (id ? paintOf(id) : WALL_PAINT);

function onCar({ car, obstacle, own, other, normal, sides, ...contact }) {
  return {
    ...{ ...contact, key: keyOf(obstacle, own, other), own },
    ...{ inward: normal, dent: sides[0].depth },
    opponent: { ...other, color: colorOf(obstacle) },
  };
}

function onObstacle({ car, own, other, normal, obstacleFrame, sides, ...contact }) {
  return {
    ...{ ...contact, key: keyOf(car, own, other), frame: obstacleFrame, own: other },
    ...{ inward: normal.map((n) => -n), dent: sides[1].depth },
    opponent: { ...own, color: colorOf(car) },
  };
}

const keyOf = ({ id, name }, own, other) => [id ?? name, own.bottom, other.bottom].join();
