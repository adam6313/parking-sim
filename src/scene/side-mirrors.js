import * as THREE from 'three';
import { scene } from '../render/renderer.js';
import { placeLoosePart } from './loose-parts.js';
import { cutPart } from './split-model.js';

const FOLDED = 1.15;
const FOLDING_SPEED = 14;
const MARGIN = 0.05;
const INTO_DOOR = 0.07;
const HEIGHT = { from: 0.85, to: 1.42 };

/**
 * 一台車的兩支後照鏡：被碰到會往後折，撞斷會掉下來。
 * car 是車身座標的 Object3D，shape 見 sim/surroundings.js 的 shapeOf，
 * partOf(side) 是後照鏡長在哪個零件上（左 1、右 -1）
 */
export function createSideMirrors(car, shape, partOf) {
  car.updateWorldMatrix(true, true);
  const mirrors = Object.fromEntries([1, -1].map((side) => [side, cutMirror(side)]));

  function cutMirror(side) {
    const corners = shape.filter(({ mirror }) => mirror === side).flatMap(({ outline }) => outline);
    if (!corners.length) return null;
    const ahead = corners.map(([forward]) => forward);
    const [rear, front] = [Math.min(...ahead) - MARGIN, Math.max(...ahead) + MARGIN];
    const inner = Math.min(...corners.map(([, left]) => Math.abs(left)));
    const root = partOf(side);
    const hinge = new THREE.Group();
    root.add(hinge);
    root.updateWorldMatrix(true, true);
    const atHinge = new THREE.Vector3(front - MARGIN, (HEIGHT.from + HEIGHT.to) / 2, -side * inner);
    hinge.position.copy(root.worldToLocal(car.localToWorld(atHinge)));
    hinge.updateWorldMatrix(true, false);
    const cut = cutPart(root, {
      space: car,
      parent: hinge,
      isInside: ({ x, y, z }) =>
        x > rear && x < front && y > HEIGHT.from && y < HEIGHT.to && -z * side > inner - INTO_DOOR,
    });
    return { ...cut, hinge, angle: 0, target: 0 };
  }

  return {
    /** lost：這台車折起來或斷掉的後照鏡；looseParts 是掉在地上的零件 */
    update(dt, lost, looseParts) {
      for (const { side, isBroken } of lost) {
        const mirror = mirrors[side];
        if (!mirror) continue;
        mirror.setApart(true);
        if (!isBroken) mirror.target = side * FOLDED;
        else
          follow(
            mirror,
            looseParts.find((loose) => loose.side === side),
          );
      }
      for (const mirror of Object.values(mirrors)) {
        if (!mirror) continue;
        mirror.angle = THREE.MathUtils.damp(mirror.angle, mirror.target, FOLDING_SPEED, dt);
        mirror.hinge.rotation.y = mirror.angle;
      }
    },

    repair() {
      for (const mirror of Object.values(mirrors)) {
        if (!mirror) continue;
        mirror.setApart(false);
        mirror.hinge.add(mirror.part);
        mirror.part.position.set(0, 0, 0);
        mirror.part.quaternion.identity();
        Object.assign(mirror, { angle: 0, target: 0 });
      }
    },
  };
}

function follow({ part, centre }, loose) {
  if (part.parent !== scene) scene.add(part);
  placeLoosePart(part, loose);
  part.position.sub(centre.clone().applyQuaternion(part.quaternion));
}
