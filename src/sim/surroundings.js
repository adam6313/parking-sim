import shapes from './car-shapes.json' with { type: 'json' };
import { createChassis } from './chassis.js';
import {
  GARAGE,
  createSolid,
  isLevel,
  placeSolids,
  placeTilted,
  rectangle,
  solidsOverlap,
} from './geometry.js';
import { createDents } from './impact.js';
import { LAYER, hull, prism } from './physics.js';

const WALL_HEIGHT = 2.6;
const TRACK_RATIO = 0.84;
/** 停著的車：車重、車高，以及前後軸離車子中心多遠（以車長為單位，量自車模） */
const MODELS = {
  'cr-v': { mass: 1650, height: 1.68, rearAxle: -0.291, frontAxle: 0.29 },
  'model-3': { mass: 1760, height: 1.44, rearAxle: -0.299, frontAxle: 0.33 },
  rav4: { mass: 1700, height: 1.68, rearAxle: -0.286, frontAxle: 0.306 },
  civic: { mass: 1150, height: 1.38, rearAxle: -0.336, frontAxle: 0.292 },
};
const PLAYER_HEIGHT = 1.62;
/** 車頂那一塊平的地方，相對於車長與車寬 */
const ROOF = { rear: -0.28, front: 0.1, side: 0.3 };
const NOSE_IN = Math.PI / 2;
/** x、y 是車子中心；pose 是後軸中心，centreAhead 是車子中心在它前方多遠 */
export const PARKED_CARS = [
  { id: '80', model: 'cr-v', name: '80 號車', x: 4.77, y: 2.775, length: 4.85, width: 1.9 },
  { id: '82', model: 'model-3', name: '82 號車', x: -1.19, y: 2.875, length: 4.65, width: 1.9 },
  { id: '83', model: 'rav4', name: '83 號車', x: -3.65, y: 2.775, length: 4.85, width: 1.9 },
  {
    id: '85',
    model: 'civic',
    name: '85 號車',
    x: 8.15,
    y: 6.86,
    length: 4.07,
    width: 1.7,
    th: Math.PI,
  },
  { id: '87', model: 'rav4', name: '對面的車', x: 4.43, y: 14.3, length: 4.63, width: 1.8 },
  { id: 'n', model: 'civic', name: '對面的車', x: 5.1, y: -8.0, length: 4.6, width: 1.76 },
  { id: 'a', model: 'model-3', name: '對面的車', x: 1.2, y: -8.1, length: 4.5, width: 1.8 },
  { id: 'm', model: 'cr-v', name: '對面的車', x: 9.85, y: -8.0, length: 4.67, width: 1.9 },
].map(({ x, y, th = NOSE_IN, model, length, ...car }) => {
  const { rearAxle, frontAxle } = MODELS[model];
  const centreAhead = -rearAxle * length;
  return {
    ...{ ...car, model, length, centreAhead, centre: { x, y } },
    wheelbase: (frontAxle - rearAxle) * length,
    pose: { x: x - centreAhead * Math.cos(th), y: y - centreAhead * Math.sin(th), th },
  };
});

/** 車身外形，車身座標（公尺） */
export function shapeOf({ model, length = 1, width = 1, centreAhead = 0 }) {
  return shapes[model].map((solid) => ({
    ...solid,
    outline: solid.outline.map(([forward, left]) => [forward * length + centreAhead, left * width]),
    mirror: mirrorSide(solid),
  }));
}

function parkCar(world, { id, name, pose, ...car }) {
  const { mass, height } = MODELS[car.model];
  const { width, wheelbase } = car;
  const shape = shapeOf(car);
  const chassis = createChassis(world, {
    ...{ pose, corners: cornersOf(shape, height), mass, wheelbase, track: width * TRACK_RATIO },
    ...{ centreAhead: wheelbase * 0.52, centreHeight: 0.6, isResting: true },
  });
  return createCar({ id, name, chassis, shape });
}

/** 車身加上車頂的頂點；後照鏡不算 */
function cornersOf(shape, height) {
  const body = shape.filter(({ mirror }) => !mirror);
  const points = body.flatMap(({ outline }) => outline);
  const [ahead, aside] = [0, 1].map((k) => points.map((point) => point[k]));
  const [rear, front] = [Math.min(...ahead), Math.max(...ahead)];
  const [centre, length, width] = [(rear + front) / 2, front - rear, 2 * Math.max(...aside)];
  const roof = [ROOF.rear, ROOF.front].flatMap((along) =>
    [-ROOF.side, ROOF.side].map((side) => [centre + along * length, side * width, height]),
  );
  return [...body.flatMap(({ outline, bottom, top }) => prism(outline, bottom, top)), ...roof];
}

/** 會撞、會凹的一台車。solids 是它現在在車庫裡的外形；後照鏡撞到會折起來或斷掉，就不再佔位置 */
function createCar({ id, name, chassis, shape }) {
  const car = {
    ...{ id, name, chassis, dents: createDents() },
    follow() {
      car.pose = chassis.pose;
      car.solids = isLevel(chassis)
        ? placeSolids(shape, chassis.pose)
        : placeTilted(shape, chassis);
    },
    loseMirror(side) {
      shape = shape.filter(({ mirror }) => mirror !== side);
      car.follow();
    },
  };
  car.follow();
  return car;
}

/** 比這個窄的是後照鏡；停著的車以車寬為單位，數字更小 */
const MIRROR_WIDTH = 0.3;
/** 外形裡的這一塊是哪一邊的後照鏡：左 1、右 -1，不是後照鏡就是 0 */
function mirrorSide({ outline }) {
  const sides = outline.map(([, left]) => left);
  if (Math.max(...sides) - Math.min(...sides) > MIRROR_WIDTH) return 0;
  return Math.sign(sides[0]);
}

export const PLAYER = { model: 'model-y' };
/** specs：車重、軸距等，見 createChassis */
export const createPlayer = (world, specs) => {
  const shape = shapeOf(PLAYER);
  const corners = cornersOf(shape, PLAYER_HEIGHT);
  return createCar({ id: 'player', chassis: createChassis(world, { ...specs, corners }), shape });
};

export const findCollision = (pose, obstacles) => {
  const body = placeSolids(shapeOf(PLAYER), pose);
  return obstacles.find(({ solids }) => solidsOverlap(body, solids));
};

const BUILDING = [
  { name: '大柱子', area: GARAGE.pillar },
  { name: '消防箱', area: GARAGE.hydrant },
  { name: '對面柱子', area: GARAGE.rearPillar },
  ...GARAGE.aislePillars.map((area) => ({ name: '車道柱子', area })),
  { name: '鐵門', area: GARAGE.doorFrame },
  { name: '牆', area: { x0: 5.75, x1: 9.2, y0: 10.45, y1: 16.9 } },
  { name: '牆', area: { x0: 11.2, x1: 13, y0: -12, y1: 18 } },
  { name: '牆', area: { x0: -18, x1: 13, y0: 16.9, y1: 18 } },
  { name: '牆', area: { x0: -18, x1: 13, y0: -12, y1: -10.9 } },
  { name: '邊界', area: { x0: -18, x1: -16.6, y0: -12, y1: 18 } },
];

/** 車檔的剖面（y、z），和 scene/stops.js 畫的一樣 */
const STOP_PROFILE = [
  [-0.06, 0],
  [0.06, 0],
  [0.06, 0.03],
  [0.028, 0.1],
  [-0.028, 0.1],
  [-0.06, 0.03],
];
const stopCorners = ({ x0, x1, y0, y1 }) =>
  STOP_PROFILE.flatMap(([offset, z]) => [
    [x0, (y0 + y1) / 2 + offset, z],
    [x1, (y0 + y1) / 2 + offset, z],
  ]);

/** 車子以外的東西：建築、停著的車、車檔。occupied 見 createVehicle */
export function buildSurroundings(world, { layout, occupied }) {
  const building = BUILDING.map(({ name, area }) => {
    const outline = rectangle(area);
    world.addBody(hull(prism(outline, 0, WALL_HEIGHT)), { layer: LAYER.building });
    return { name, solids: [createSolid({ bottom: 0, top: Infinity, outline })] };
  });
  const parkedCars = PARKED_CARS.filter(({ id }) => occupied[id] ?? true).map((car) =>
    parkCar(world, car),
  );
  const nextBay = GARAGE.stops.now.map((s) => ({ ...s, x0: s.x0 - 2.43, x1: s.x1 - 2.43 }));
  const stops = [...GARAGE.stops[layout], ...(occupied[82] ? [] : nextBay)];
  const stopIds = new Set(stops.map((stop) => world.idOf(world.addGround(stopCorners(stop)))));
  return { building, parkedCars, stops, stopIds };
}
