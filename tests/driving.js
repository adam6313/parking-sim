/** 測試共用：放一台車、按著鍵開幾秒 */
import { driveWithKeys } from '../src/sim/driver.js';
import { createVehicle } from '../src/sim/vehicle.js';

export const FULL = { 80: true, 82: true };
const FRAME = 1 / 60;

export function placeCar(start, { layout = 'now', occupied = FULL } = {}) {
  return createVehicle({ layout, occupied, start });
}

/** keys 見 driver.js 的 driveWithKeys；onFrame 在每一格之後呼叫 */
export function hold(vehicle, keys, seconds, onFrame = () => {}) {
  for (let t = 0; t < seconds; t += FRAME) {
    vehicle.step(FRAME, driveWithKeys(keys, vehicle, FRAME));
    onFrame(vehicle);
  }
  return vehicle;
}
