/** Jolt 物理引擎。座標與 geometry.js 相同，z 往上；單位是公尺、公斤、秒 */
const { default: initJolt } = await import('jolt-physics');
export const Jolt = await initJolt();

export const GRAVITY = 9.81;
/** 車身互撞與撞牆會凹，由 impact.js 處理，這裡只碰地面；loose 是撞掉的零件與碎片 */
export const LAYER = { ground: 0, building: 1, car: 2, loose: 3, wheel: 4 };
const LAYER_COUNT = Object.keys(LAYER).length;
const COLLIDING = [
  [LAYER.wheel, LAYER.ground],
  [LAYER.car, LAYER.ground],
  [LAYER.loose, LAYER.ground],
  [LAYER.loose, LAYER.building],
  [LAYER.loose, LAYER.loose],
];
const FLOOR_FRICTION = 0.6;
const FLOOR = { width: 60, depth: 60, thickness: 1 };

const scratch = new Jolt.Vec3();
/** 用完就丟的向量：每次都是同一個，馬上傳給 Jolt，不能存起來，也不能同時用兩個 */
export function vec([x, y, z]) {
  scratch.Set(x, y, z);
  return scratch;
}
export const toArray = (v) => [v.GetX(), v.GetY(), v.GetZ()];

/** 用一個暫時的 Jolt 物件做事，做完就釋放 */
export function using(object, use) {
  const result = use(object);
  Jolt.destroy(object);
  return result;
}

function createJolt() {
  const pairs = new Jolt.ObjectLayerPairFilterTable(LAYER_COUNT);
  COLLIDING.forEach(([a, b]) => pairs.EnableCollision(a, b));
  const broadPhase = new Jolt.BroadPhaseLayerInterfaceTable(LAYER_COUNT, 2);
  const [still, moving] = [0, 1].map((id) => new Jolt.BroadPhaseLayer(id));
  for (const layer of Object.values(LAYER)) {
    const isMoving = layer === LAYER.car || layer === LAYER.loose;
    broadPhase.MapObjectToBroadPhaseLayer(layer, isMoving ? moving : still);
  }
  const settings = Object.assign(new Jolt.JoltSettings(), {
    mMaxBodies: 512,
    mMaxBodyPairs: 2048,
    mMaxContactConstraints: 1024,
    mMaxWorkerThreads: 0,
    mObjectLayerPairFilter: pairs,
    mBroadPhaseLayerInterface: broadPhase,
    mObjectVsBroadPhaseLayerFilter: new Jolt.ObjectVsBroadPhaseLayerFilterTable(
      broadPhase,
      2,
      pairs,
      LAYER_COUNT,
    ),
  });
  [still, moving].forEach((layer) => Jolt.destroy(layer));
  return using(settings, () => new Jolt.JoltInterface(settings));
}

/** 凸多面體，points 是相對於物體原點的頂點 */
export function hull(points) {
  const settings = new Jolt.ConvexHullShapeSettings();
  settings.mMaxConvexRadius = 0.005;
  points.forEach((point) => settings.mPoints.push_back(vec(point)));
  return settings;
}

/** 長方體，size 是長寬高 */
export const box = (size) =>
  new Jolt.BoxShapeSettings(vec(size.map((length) => length / 2)), Math.min(...size) * 0.1);

export const prism = (outline, bottom, top) =>
  outline.flatMap(([x, y]) => [
    [x, y, bottom],
    [x, y, top],
  ]);

export function createWorld() {
  const jolt = createJolt();
  const system = jolt.GetPhysicsSystem();
  system.SetGravity(vec([0, 0, -GRAVITY]));
  const bodies = system.GetBodyInterface();

  const world = {
    system,
    bodies,

    /** shape 是 hull() 之類的設定；configure 可以再調整 BodyCreationSettings */
    addBody(
      shape,
      { layer, position = [0, 0, 0], heading = 0, isResting = false, configure = () => {} },
    ) {
      const isStatic = layer === LAYER.ground || layer === LAYER.building;
      const turn = new Jolt.Quat(0, 0, Math.sin(heading / 2), Math.cos(heading / 2));
      const settings = new Jolt.BodyCreationSettings(
        shape.Create().Get(),
        vec(position),
        turn,
        isStatic ? Jolt.EMotionType_Static : Jolt.EMotionType_Dynamic,
        layer,
      );
      configure(settings);
      const body = bodies.CreateBody(settings);
      bodies.AddBody(
        body.GetID(),
        isStatic || isResting ? Jolt.EActivation_DontActivate : Jolt.EActivation_Activate,
      );
      [turn, settings, shape].forEach((object) => Jolt.destroy(object));
      return body;
    },

    removeBody(body) {
      const id = body.GetID();
      bodies.RemoveBody(id);
      bodies.DestroyBody(id);
    },

    addGround(points) {
      const body = world.addBody(hull(points), { layer: LAYER.ground });
      body.SetFriction(FLOOR_FRICTION);
      return body;
    },

    idOf: (body) => body.GetID().GetIndexAndSequenceNumber(),
    advance: (dt) => jolt.Step(dt, 1),
    dispose: () => Jolt.destroy(jolt),
  };

  const { width, depth, thickness } = FLOOR;
  const corner = [
    [-width / 2, -depth / 2],
    [width / 2, -depth / 2],
    [width / 2, depth / 2],
    [-width / 2, depth / 2],
  ];
  world.addGround(prism(corner, -thickness, 0));
  return world;
}
