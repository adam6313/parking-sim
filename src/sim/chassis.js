/**
 * 一台有懸吊與輪胎的車，由 Jolt 的車輛模型計算。
 * 車身座標：原點在後軸中心的地面，forward 往車頭、left 往駕駛側、z 往上。
 */
import { YAW_RADIUS, createRigidBody, velocityAt } from './impact.js';
import { GRAVITY, Jolt, LAYER, hull, toArray, using, vec } from './physics.js';

export const WHEEL_RADIUS = 0.35;
const WHEEL_WIDTH = 0.25;
const WHEEL_INERTIA = 1.8;
const MOUNT_ABOVE_HUB = 0.32;
const BUMP_TRAVEL = 0.1;
const RIDE_FREQUENCY = 1.5;
const DAMPING_RATIO = 0.32;
const TYRE_GRIP = { peak: 1.2, sliding: 1 };
const SLIP = { alongPeak: 0.06, alongSliding: 0.25, sidewaysPeak: 3, sidewaysSliding: 20 };
const MAX_BRAKE_TORQUE = { front: 1750, rear: 1000 };
/** 後輪分到的馬達扭力比例 */
const REAR_DRIVE = 0.6;
const MAX_HAND_BRAKE_TORQUE = 4500;
const BODY_ON_FLOOR = 0.45;
const GYRATION = { roll: 0.65, pitch: 1.28, yaw: YAW_RADIUS };

/** 每個輪子的位置與靜止時分到的重量（牛頓） */
function layOutWheels({ mass, wheelbase, track, centreAhead }) {
  const onFrontWheel = (mass * GRAVITY * centreAhead) / wheelbase / 2;
  const onRearWheel = (mass * GRAVITY) / 2 - onFrontWheel;
  return ['fl', 'fr', 'rl', 'rr'].map((id) => {
    const isFront = id[0] === 'f';
    return {
      ...{ id, isFront, forward: isFront ? wheelbase : 0 },
      left: ((id[1] === 'l' ? 1 : -1) * track) / 2,
      load: isFront ? onFrontWheel : onRearWheel,
    };
  });
}

function setCurve(curve, atPeak, sliding) {
  curve.Clear();
  curve.AddPoint(0, 0);
  curve.AddPoint(atPeak, TYRE_GRIP.peak);
  curve.AddPoint(sliding, TYRE_GRIP.sliding);
}

function createWheelSettings({ forward, left, load, isFront }) {
  const settings = new Jolt.WheelSettingsWV();
  const carried = load / GRAVITY;
  const angularFrequency = 2 * Math.PI * RIDE_FREQUENCY;
  const stiffness = carried * angularFrequency ** 2;
  settings.mPosition = vec([forward, left, WHEEL_RADIUS + MOUNT_ABOVE_HUB]);
  settings.mSuspensionDirection = vec([0, 0, -1]);
  settings.mSteeringAxis = vec([0, 0, 1]);
  settings.mWheelUp = vec([0, 0, 1]);
  settings.mWheelForward = vec([1, 0, 0]);
  settings.mSuspensionMinLength = MOUNT_ABOVE_HUB - BUMP_TRAVEL;
  settings.mSuspensionMaxLength = MOUNT_ABOVE_HUB + load / stiffness;
  settings.mSuspensionSpring.mMode = Jolt.ESpringMode_StiffnessAndDamping;
  settings.mSuspensionSpring.mStiffness = stiffness;
  settings.mSuspensionSpring.mDamping = 2 * DAMPING_RATIO * carried * angularFrequency;
  settings.mRadius = WHEEL_RADIUS;
  settings.mWidth = WHEEL_WIDTH;
  settings.mInertia = WHEEL_INERTIA;
  settings.mAngularDamping = 0;
  settings.mMaxBrakeTorque = isFront ? MAX_BRAKE_TORQUE.front : MAX_BRAKE_TORQUE.rear;
  settings.mMaxHandBrakeTorque = isFront ? 0 : MAX_HAND_BRAKE_TORQUE;
  setCurve(settings.mLongitudinalFriction, SLIP.alongPeak, SLIP.alongSliding);
  setCurve(settings.mLateralFriction, SLIP.sidewaysPeak, SLIP.sidewaysSliding);
  return settings;
}

function createVehicleSettings(layout) {
  const settings = new Jolt.VehicleConstraintSettings();
  settings.mUp = vec([0, 0, 1]);
  settings.mForward = vec([1, 0, 0]);
  layout.forEach((wheel) => settings.mWheels.push_back(createWheelSettings(wheel)));
  const controller = new Jolt.WheeledVehicleControllerSettings();
  controller.mEngine.mMaxTorque = 0;
  settings.mController = controller;
  return settings;
}

function withCentreOfMass(shape, wanted) {
  const current = toArray(shape.Create().Get().GetCenterOfMass());
  const offset = wanted.map((value, k) => value - current[k]);
  return new Jolt.OffsetCenterOfMassShapeSettings(vec(offset), shape);
}

function setMass(settings, mass) {
  const inertia = [GYRATION.roll, GYRATION.pitch, GYRATION.yaw].map((radius) => mass * radius ** 2);
  settings.mOverrideMassProperties = Jolt.EOverrideMassProperties_MassAndInertiaProvided;
  settings.mMassPropertiesOverride.mMass = mass;
  settings.mMassPropertiesOverride.mInertia = Jolt.Mat44.prototype.sScaleVec3(vec(inertia));
}

/**
 * pose 是後軸中心；corners 是車身外形的頂點，翻車時用來碰地面；
 * centreAhead、centreHeight 是質心在後軸前方多遠、離地多高
 */
export function createChassis(world, { pose, corners, centreHeight, isResting = false, ...car }) {
  const { mass, wheelbase, centreAhead } = car;
  const layout = layOutWheels(car);
  const body = world.addBody(withCentreOfMass(hull(corners), [centreAhead, 0, centreHeight]), {
    layer: LAYER.car,
    position: [pose.x, pose.y, 0],
    heading: pose.th,
    isResting,
    configure(settings) {
      setMass(settings, mass);
      settings.mFriction = BODY_ON_FLOOR;
      settings.mLinearDamping = 0;
      settings.mAngularDamping = 0;
    },
  });
  const constraint = using(
    createVehicleSettings(layout),
    (settings) => new Jolt.VehicleConstraint(body, settings),
  );
  constraint.SetVehicleCollisionTester(
    new Jolt.VehicleCollisionTesterCastCylinder(LAYER.wheel, 0.05),
  );
  world.system.AddConstraint(constraint);
  world.system.AddStepListener(new Jolt.VehicleConstraintStepListener(constraint));
  const controller = Jolt.castObject(constraint.GetController(), Jolt.WheeledVehicleController);
  const wheels = layout.map((wheel, i) => {
    const jolt = Jolt.castObject(constraint.GetWheel(i), Jolt.WheelWV);
    return { ...wheel, jolt, settings: jolt.GetSettings() };
  });

  const chassis = {
    ...{ mass, wheelbase, pose: { ...pose } },
    /** hubHeight 是輪心在車身座標的高度；steer、rotation 是轉向與滾動的角度（弧度）；sliding 是輪胎打滑的速度 */
    wheels,
    /** 車身原點的位置、旋轉（四元數）與三個軸的方向；車子翻了也對 */
    position: [pose.x, pose.y, 0],
    rotation: [0, 0, 0, 1],
    axes: null,
    /** 後軸中心的速度，車身座標 */
    velocity: { forward: 0, left: 0 },
    /** 給 impact.js 算撞擊用 */
    rigidBody: null,
    isMoving: () => body.IsActive(),
    /** 這一步輪子壓在哪些物體上 */
    wheelsOn: (ids) =>
      wheels.filter(
        ({ jolt }) =>
          jolt.HasContact() && ids.has(jolt.GetContactBodyID().GetIndexAndSequenceNumber()),
      ),

    /** torque：四輪合計的馬達扭力；brake、handBrake：0 到 1；steer：前輪平均轉角（左正，弧度） */
    drive({ torque = 0, brake = 0, handBrake = 0, steer = 0 }, dt) {
      if (torque) world.bodies.ActivateBody(body.GetID());
      const turn = Math.tan(steer) / wheelbase;
      for (const wheel of wheels) {
        const { jolt, settings, isFront, left } = wheel;
        // Jolt 只能給左右輪相同的角度，這裡用各輪的最大角度做出內外輪差
        settings.mMaxSteerAngle = isFront ? Math.atan((turn * wheelbase) / (1 - turn * left)) : 0;
        const spin = jolt.GetAngularVelocity();
        const share = (isFront ? 1 - REAR_DRIVE : REAR_DRIVE) / 2;
        jolt.SetAngularVelocity(spin + (torque * share * dt) / WHEEL_INERTIA);
      }
      controller.SetDriverInput(0, -1, brake, handBrake);
    },

    push(impulse, point) {
      world.bodies.ActivateBody(body.GetID());
      const at = new Jolt.RVec3(...point);
      body.AddImpulse(vec(impulse), at);
      Jolt.destroy(at);
    },

    /** 把 Jolt 算完的結果讀回來 */
    read() {
      const turned = body.GetRotation();
      chassis.rotation = [turned.GetX(), turned.GetY(), turned.GetZ(), turned.GetW()];
      const forward = toArray(turned.RotateAxisX());
      const left = toArray(turned.RotateAxisY());
      const up = toArray(turned.RotateAxisZ());
      chassis.axes = { forward, left, up };
      chassis.position = toArray(body.GetPosition());
      const centre = toArray(body.GetCenterOfMassPosition());
      const [vx, vy, vz] = toArray(body.GetLinearVelocity());
      const [wx, wy, spin] = toArray(body.GetAngularVelocity());
      const hub = chassis.position.map((value, k) => value + up[k] * WHEEL_RADIUS);
      const th = pose.th + turnedFrom(pose.th, Math.atan2(forward[1], forward[0]));
      chassis.pose = { x: hub[0], y: hub[1], th };
      chassis.rigidBody = createRigidBody({
        ...{ mass, x: centre[0], y: centre[1], vx, vy, vz, spin, tumble: [wx, wy] },
      });
      const [atHubX, atHubY] = velocityAt(chassis.rigidBody, hub);
      chassis.velocity = {
        forward: atHubX * Math.cos(th) + atHubY * Math.sin(th),
        left: atHubY * Math.cos(th) - atHubX * Math.sin(th),
      };
      for (const wheel of wheels) {
        const { jolt } = wheel;
        wheel.hubHeight = WHEEL_RADIUS + MOUNT_ABOVE_HUB - jolt.GetSuspensionLength();
        wheel.steer = jolt.GetSteerAngle();
        wheel.rotation = jolt.GetRotationAngle();
        wheel.sliding = slidingSpeed(wheel, chassis.velocity, spin);
      }
      pose = chassis.pose;
    },
  };
  chassis.read();
  return chassis;
}

/** 輪胎接地處相對地面滑動多快；velocity 是後軸中心的速度 */
function slidingSpeed({ jolt, forward, left, steer }, velocity, spin) {
  if (!jolt.HasContact()) return 0;
  const along = velocity.forward - spin * left;
  const across = velocity.left + spin * forward;
  const rolling = along * Math.cos(steer) + across * Math.sin(steer);
  const sideways = across * Math.cos(steer) - along * Math.sin(steer);
  return Math.hypot(jolt.GetAngularVelocity() * WHEEL_RADIUS - rolling, sideways);
}

const turnedFrom = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
