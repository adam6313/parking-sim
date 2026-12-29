/** 撞擊與打滑在車子以外看得到的東西：火花、煙塵、胎痕、牆上的刮痕、碎片 */
import { velocityAt } from '../sim/impact.js';
import { showShards } from './loose-parts.js';
import { addPuff, addSparks, clearParticles, moveParticles } from './particles.js';
import { cleanSurfaces, markBuilding, markSkids } from './surface-marks.js';

const SPARKING_SPEED = 1.2;
const SMOKING_SLIDE = 2.2;
const DUST = [0.24, 0.225, 0.2];
const TYRE_SMOKE = [0.24, 0.24, 0.245];

export function showEffects(dt, vehicle) {
  const { chassis, contacts, looseParts } = vehicle;
  for (const contact of contacts) {
    throwSparks(dt, contact);
    if (contact.obstacle.chassis) continue;
    markBuilding(contact);
    raiseDust(contact);
  }
  markSkids(chassis);
  smokeTyres(dt, chassis);
  showShards(looseParts);
  moveParticles(dt);
}

export function clearEffects() {
  clearParticles();
  cleanSurfaces();
}

const placeIn = (region) => region[Math.floor(Math.random() * region.length)];

function throwSparks(dt, { car, own, other, region, slid, closing, isDeeper }) {
  const slip = dt ? slid / dt : 0;
  const bang = isDeeper && closing > 2.5 ? closing * 3 : 0;
  const count = Math.round(slip > SPARKING_SPEED ? slip * 2 + bang : bang);
  if (!count) return;
  const [x, y] = placeIn(region);
  const [vx, vy] = velocityAt(car.chassis.rigidBody, [x, y]);
  const bottom = Math.max(own.bottom, other.bottom);
  const top = Math.min(own.top, other.top, 0.9);
  const height = bottom + Math.max(0, top - bottom) * Math.random();
  addSparks({ position: [x, y, height], velocity: [vx, vy, 0.4], count });
}

function raiseDust({ own, region, normal, closing, isDeeper }) {
  if (!isDeeper || closing < 1.5) return;
  for (let i = 0; i < Math.min(4, closing); i++) {
    const [x, y] = placeIn(region);
    addPuff({
      position: [x, y, own.bottom + 0.3 * Math.random()],
      velocity: normal.map((n) => n * closing * 0.6 + Math.random() - 0.5),
      ...{ radius: 0.18, opacity: Math.min(0.4, closing * 0.05), tint: DUST, seconds: 1.6 },
    });
  }
}

function smokeTyres(dt, { pose, wheels }) {
  for (const { sliding, forward, left } of wheels) {
    if (sliding < SMOKING_SLIDE || Math.random() > dt * 14) continue;
    const [cos, sin] = [Math.cos(pose.th), Math.sin(pose.th)];
    addPuff({
      position: [pose.x + forward * cos - left * sin, pose.y + forward * sin + left * cos, 0.12],
      ...{ radius: 0.16, opacity: Math.min(0.3, sliding * 0.05), tint: TYRE_SMOKE, seconds: 1.5 },
    });
  }
}
