/** 撞掉的零件與碎片：各自是一個剛體，會飛、會彈、會躺在地上 */
import { LAYER, box, toArray, vec } from './physics.js';

const MOST_SHARDS = 70;
const MOST_PER_HIT = 14;
const LEAST_CLOSING_SPEED = 1.2;
/** 車燈的高度範圍，這裡撞碎的是燈殼 */
const LAMP_HEIGHT = { from: 0.55, to: 1 };
const MIRROR_SIZE = [0.12, 0.2, 0.15];
const FRICTION = 0.55;
const BOUNCE = 0.25;

const between = (min, max) => min + (max - min) * Math.random();
const pick = (choices) => choices[Math.floor(Math.random() * choices.length)];

export function createLooseParts(world) {
  const parts = [];

  /** position、velocity 是車庫座標（公尺、公尺／秒）；size 是長寬高 */
  function throwOff({ size, position, velocity, heading = 0, ...part }) {
    const body = world.addBody(box(size), {
      layer: LAYER.loose,
      ...{ position, heading },
      configure(settings) {
        settings.mFriction = FRICTION;
        settings.mRestitution = BOUNCE;
        settings.mAngularDamping = 0.6;
      },
    });
    body.SetLinearVelocity(vec(velocity));
    body.SetAngularVelocity(vec([between(-9, 9), between(-9, 9), between(-9, 9)]));
    const loose = { ...part, size, body };
    read(loose);
    parts.push(loose);
  }

  function read(part) {
    const rotation = part.body.GetRotation();
    part.rotation = [rotation.GetX(), rotation.GetY(), rotation.GetZ(), rotation.GetW()];
    part.position = toArray(part.body.GetPosition());
  }

  function removeOldestShards() {
    const shards = parts.filter(({ kind }) => kind !== 'mirror');
    for (const shard of shards.slice(0, Math.max(0, shards.length - MOST_SHARDS))) {
      parts.splice(parts.indexOf(shard), 1);
      world.removeBody(shard.body);
    }
  }

  return {
    parts,

    /** 撞擊夠快時，接觸面兩邊的車各掉一些碎片 */
    shatter({ car, obstacle, own, other, region, normal, closing, isDeeper }) {
      if (!isDeeper || closing < LEAST_CLOSING_SPEED) return;
      const [bottom, top] = [Math.max(own.bottom, other.bottom), Math.min(own.top, other.top)];
      const count = Math.min(MOST_PER_HIT, Math.ceil(closing * 1.5));
      for (let i = 0; i < count; i++) {
        const from = pick(obstacle.chassis ? [car, obstacle] : [car]);
        const outward = from === car ? 1 : -1;
        const height = between(bottom, top);
        const isLamp = height > LAMP_HEIGHT.from && height < LAMP_HEIGHT.to;
        const [x, y] = pick(region);
        const speed = closing * between(0.1, 0.5);
        const sideways = closing * between(-0.45, 0.45);
        throwOff({
          kind: isLamp && Math.random() < 0.5 ? 'glass' : pick(['paint', 'plastic']),
          from: from.id,
          size: [between(0.012, 0.075), between(0.01, 0.045), between(0.003, 0.009)],
          position: [x, y, Math.max(0.05, height)],
          velocity: [
            normal[0] * speed * outward - normal[1] * sideways,
            normal[1] * speed * outward + normal[0] * sideways,
            between(0.2, 0.35 * closing + 0.6),
          ],
        });
      }
      removeOldestShards();
    },

    /** 斷掉的後照鏡，沿著 car 原本的方向飛出去 */
    breakMirror({ car, side, position, velocity }) {
      throwOff({
        ...{ kind: 'mirror', from: car.id, side, size: MIRROR_SIZE, position },
        ...{ velocity: [...velocity, 1.2], heading: car.pose.th },
      });
    },

    read: () => parts.filter(({ body }) => body.IsActive()).forEach(read),
  };
}
