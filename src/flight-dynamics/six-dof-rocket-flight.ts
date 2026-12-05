import { compareTimeInstants, err, ok, si } from "../foundation/index.js";
import { evaluateAttitudeRegulationController } from "../guidance-control/index.js";
import type { AttitudeRegulationControllerTarget } from "../guidance-control/index.js";
import type {
  CelestialBodyId,
  DomainError,
  Kilograms,
  Meters,
  MetersPerSecond,
  ModelId,
  NewtonMeters,
  RadiansPerSecond,
  ReferenceFrameId,
  Result,
  TimeInstant,
  VehicleId,
} from "../foundation/index.js";
import type { InertiaTensor, UnitQuaternion, Vector3 } from "../mathematics/index.js";
import {
  sampleUSStandardAtmosphere1976,
} from "../atmospheric-models/index.js";
import {
  conjugateQuaternion,
  crossProduct,
  invertMatrix3,
  normalizeQuaternion,
  normalizeVector,
  rotateVectorByQuaternion,
} from "../mathematics/index.js";
import {
  evaluateAerodynamicDrag,
  evaluateAerodynamicLift,
  evaluateRocketEngine,
} from "../physics-models/index.js";
import type { RocketEngineDefinition } from "../physics-models/index.js";
import {
  integrateDormandPrince54,
  resumeDormandPrince54,
} from "../numerical-integration/index.js";
import type {
  DormandPrince54Checkpoint,
  DormandPrince54Result,
  DormandPrince54Settings,
  Float64DerivativeSystem,
} from "../numerical-integration/index.js";
import type { PointMassGravityModel } from "../orbital-mechanics/index.js";

export const SIX_DOF_ROCKET_STATE_INDEX = Object.freeze({
  positionX: 0,
  positionY: 1,
  positionZ: 2,
  velocityX: 3,
  velocityY: 4,
  velocityZ: 5,
  attitudeX: 6,
  attitudeY: 7,
  attitudeZ: 8,
  attitudeW: 9,
  angularVelocityX: 10,
  angularVelocityY: 11,
  angularVelocityZ: 12,
  propellantMass: 13,
  dimension: 14,
} as const);

export interface SixDofRocketFlightConfiguration {
  readonly id: ModelId;
  readonly version: string;
  readonly vehicleId: VehicleId;
  readonly primaryBody: CelestialBodyId;
  /** Inertial, body-centred propagation frame; z is aligned with body spin axis. */
  readonly inertialFrame: ReferenceFrameId;
  readonly referenceRadius: Meters;
  readonly dryMass: Kilograms;
  readonly payloadMass: Kilograms;
  readonly initialPropellantMass: Kilograms;
  readonly initialPositionInertial: Vector3<Meters>;
  readonly initialVelocityInertial: Vector3<MetersPerSecond>;
  /** Active body-to-inertial Hamilton unit quaternion, scalar last. */
  readonly initialAttitudeBodyToInertial: UnitQuaternion;
  /** Angular velocity of body relative to inertial frame, expressed in body axes. */
  readonly initialAngularVelocityBody: Vector3<RadiansPerSecond>;
  /** Constant body-frame inertia tensor during this burn, in kg·m². */
  readonly inertiaTensorBody: InertiaTensor;
  /** Planet/atmosphere spin vector expressed in the inertial frame. */
  readonly atmosphereAngularVelocityInertial: Vector3<RadiansPerSecond>;
  /** Optional uniform inertial wind added to the rigidly co-rotating atmosphere. */
  readonly windVelocityInertial: Vector3<MetersPerSecond>;
  readonly engine: RocketEngineDefinition;
  /** Unit thrust axis in vehicle body coordinates. */
  readonly thrustDirectionBody: Vector3<number>;
  /** Engine application point relative to centre of mass, in body coordinates. */
  readonly engineMountPositionBody: Vector3<Meters>;
  readonly throttle: number;
  readonly referenceArea: number;
  readonly dragCoefficient: number;
  /** Constant lift coefficient for this bounded reference model. */
  readonly liftCoefficient: number;
  /** Body-frame direction defining positive lift, projected normal to airflow. */
  readonly liftNormalDirectionBody: Vector3<number>;
  /** Aerodynamic centre of pressure relative to centre of mass, body coordinates. */
  readonly aerodynamicCenterOfPressureBody: Vector3<Meters>;
  /** Additional constant external body moment, independent of the optional controller. */
  readonly controlMomentBody: Vector3<NewtonMeters>;
  /** Optional fixed-attitude quaternion PD regulator; its ideal moment is applied directly. */
  readonly attitudeRegulationController?: AttitudeRegulationControllerTarget;
  readonly gravity: PointMassGravityModel;
}

export interface SixDofRocketFlightProblem {
  readonly configuration: SixDofRocketFlightConfiguration;
  readonly startAt: TimeInstant;
  readonly endAt: TimeInstant;
  /** Opt in to retaining the actual accepted ODE states for application telemetry. */
  readonly recordAcceptedStates?: boolean;
  /** Resume from an accepted Dormand–Prince checkpoint for the same complete physical configuration. */
  readonly checkpoint?: DormandPrince54Checkpoint;
}

export interface SixDofRocketFlightRun {
  readonly vehicleId: VehicleId;
  readonly configurationVersion: string;
  readonly initialMass: Kilograms;
  readonly finalMass: Kilograms;
  readonly finalPositionInertial: Vector3<Meters>;
  readonly finalVelocityInertial: Vector3<MetersPerSecond>;
  readonly finalAltitude: Meters;
  readonly finalAttitudeBodyToInertial: UnitQuaternion;
  readonly finalAngularVelocityBody: Vector3<RadiansPerSecond>;
  readonly integration: DormandPrince54Result;
}

function invalid(message: string, code: "validation.failed" | "simulation.invalid-state" = "validation.failed"): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function finiteVector(vector: Vector3<number>): boolean {
  return [vector.x, vector.y, vector.z].every(Number.isFinite);
}

function add3(a: Vector3<number>, b: Vector3<number>): Vector3<number> {
  return Object.freeze({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
}

function subtract3(a: Vector3<number>, b: Vector3<number>): Vector3<number> {
  return Object.freeze({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
}

function scale3(a: Vector3<number>, factor: number): Vector3<number> {
  return Object.freeze({ x: a.x * factor, y: a.y * factor, z: a.z * factor });
}

function isPositiveDefiniteSymmetric(tensor: InertiaTensor): boolean {
  const entries = [
    tensor.m11, tensor.m12, tensor.m13,
    tensor.m21, tensor.m22, tensor.m23,
    tensor.m31, tensor.m32, tensor.m33,
  ];
  if (!entries.every(Number.isFinite)) return false;
  const scale = Math.max(...entries.map(Math.abs));
  if (scale === 0) return false;
  const symmetryTolerance = scale * 1e-12;
  if (
    Math.abs(tensor.m12 - tensor.m21) > symmetryTolerance ||
    Math.abs(tensor.m13 - tensor.m31) > symmetryTolerance ||
    Math.abs(tensor.m23 - tensor.m32) > symmetryTolerance
  ) return false;
  const minor2 = tensor.m11 * tensor.m22 - tensor.m12 * tensor.m21;
  const determinant =
    tensor.m11 * (tensor.m22 * tensor.m33 - tensor.m23 * tensor.m32) -
    tensor.m12 * (tensor.m21 * tensor.m33 - tensor.m23 * tensor.m31) +
    tensor.m13 * (tensor.m21 * tensor.m32 - tensor.m22 * tensor.m31);
  return tensor.m11 > 0 && minor2 > 0 && determinant > 0 && Number.isFinite(determinant);
}

function quaternionDerivative(
  q: UnitQuaternion,
  omega: Vector3<number>,
): readonly [number, number, number, number] {
  return Object.freeze([
    0.5 * (q.w * omega.x + q.y * omega.z - q.z * omega.y),
    0.5 * (q.w * omega.y + q.z * omega.x - q.x * omega.z),
    0.5 * (q.w * omega.z + q.x * omega.y - q.y * omega.x),
    -0.5 * (q.x * omega.x + q.y * omega.y + q.z * omega.z),
  ]);
}


function sixDofConfigurationVersion(
  configuration: SixDofRocketFlightConfiguration,
): Result<string, DomainError> {
  const controller = configuration.attitudeRegulationController;
  const controllerValues = controller === undefined
    ? null
    : [
      [
        controller.desiredAttitudeBodyToInertial.x,
        controller.desiredAttitudeBodyToInertial.y,
        controller.desiredAttitudeBodyToInertial.z,
        controller.desiredAttitudeBodyToInertial.w,
      ],
      [
        controller.settings.proportionalGainPerSecondSquared.x,
        controller.settings.proportionalGainPerSecondSquared.y,
        controller.settings.proportionalGainPerSecondSquared.z,
      ],
      [
        controller.settings.derivativeGainPerSecond.x,
        controller.settings.derivativeGainPerSecond.y,
        controller.settings.derivativeGainPerSecond.z,
      ],
      [
        Number(controller.settings.maximumMomentBody.x),
        Number(controller.settings.maximumMomentBody.y),
        Number(controller.settings.maximumMomentBody.z),
      ],
    ];
  const values = [
    "six-dof-configuration-v2",
    configuration.id,
    configuration.version,
    configuration.vehicleId,
    configuration.primaryBody,
    configuration.inertialFrame,
    Number(configuration.referenceRadius),
    Number(configuration.dryMass),
    Number(configuration.payloadMass),
    Number(configuration.initialPropellantMass),
    [
      Number(configuration.initialPositionInertial.x),
      Number(configuration.initialPositionInertial.y),
      Number(configuration.initialPositionInertial.z),
    ],
    [
      Number(configuration.initialVelocityInertial.x),
      Number(configuration.initialVelocityInertial.y),
      Number(configuration.initialVelocityInertial.z),
    ],
    [
      configuration.initialAttitudeBodyToInertial.x,
      configuration.initialAttitudeBodyToInertial.y,
      configuration.initialAttitudeBodyToInertial.z,
      configuration.initialAttitudeBodyToInertial.w,
    ],
    [
      Number(configuration.initialAngularVelocityBody.x),
      Number(configuration.initialAngularVelocityBody.y),
      Number(configuration.initialAngularVelocityBody.z),
    ],
    [
      Number(configuration.inertiaTensorBody.m11),
      Number(configuration.inertiaTensorBody.m12),
      Number(configuration.inertiaTensorBody.m13),
      Number(configuration.inertiaTensorBody.m21),
      Number(configuration.inertiaTensorBody.m22),
      Number(configuration.inertiaTensorBody.m23),
      Number(configuration.inertiaTensorBody.m31),
      Number(configuration.inertiaTensorBody.m32),
      Number(configuration.inertiaTensorBody.m33),
    ],
    [
      Number(configuration.atmosphereAngularVelocityInertial.x),
      Number(configuration.atmosphereAngularVelocityInertial.y),
      Number(configuration.atmosphereAngularVelocityInertial.z),
    ],
    [
      Number(configuration.windVelocityInertial.x),
      Number(configuration.windVelocityInertial.y),
      Number(configuration.windVelocityInertial.z),
    ],
    [
      configuration.engine.id,
      configuration.engine.version,
      Number(configuration.engine.massFlowRate),
      Number(configuration.engine.exhaustVelocity),
      Number(configuration.engine.nozzleExitArea),
      Number(configuration.engine.nozzleExitPressure),
    ],
    [
      configuration.gravity.id,
      configuration.gravity.version,
      configuration.gravity.primaryBody,
      Number(configuration.gravity.gravitationalParameter),
      Number(configuration.gravity.minimumRadius),
    ],
    [
      Number(configuration.thrustDirectionBody.x),
      Number(configuration.thrustDirectionBody.y),
      Number(configuration.thrustDirectionBody.z),
    ],
    [
      Number(configuration.engineMountPositionBody.x),
      Number(configuration.engineMountPositionBody.y),
      Number(configuration.engineMountPositionBody.z),
    ],
    configuration.throttle,
    configuration.referenceArea,
    configuration.dragCoefficient,
    configuration.liftCoefficient,
    [
      Number(configuration.liftNormalDirectionBody.x),
      Number(configuration.liftNormalDirectionBody.y),
      Number(configuration.liftNormalDirectionBody.z),
    ],
    [
      Number(configuration.aerodynamicCenterOfPressureBody.x),
      Number(configuration.aerodynamicCenterOfPressureBody.y),
      Number(configuration.aerodynamicCenterOfPressureBody.z),
    ],
    [
      Number(configuration.controlMomentBody.x),
      Number(configuration.controlMomentBody.y),
      Number(configuration.controlMomentBody.z),
    ],
    "atmosphere:COESA-1976",
    "inertia:constant-body-tensor-v1",
    controllerValues,
  ];
  try {
    const serialized = JSON.stringify(values);
    if (typeof serialized !== "string") {
      return err(invalid("Six-DOF configuration could not be serialized for restart compatibility."));
    }
    return ok(serialized);
  } catch (cause) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Six-DOF configuration could not be inspected for restart compatibility.",
      cause,
    }));
  }
}

/**
 * Coupled six-degree-of-freedom rigid-body rocket model.
 *
 * State: inertial position (m), inertial velocity (m/s), body-to-inertial
 * attitude quaternion (x,y,z,w), body angular velocity (rad/s), propellant
 * mass (kg). Translation includes point-mass gravity, thrust, drag and lift.
 * Rotation uses Euler's rigid-body equation I*wDot = M - w x (I*w).
 *
 * Atmosphere velocity is body spin cross inertial position plus the configured
 * uniform inertial wind. The engine and aerodynamic forces are rotated using
 * the integrated attitude; their application-point moments are summed in body
 * coordinates. Inertia is constant during one burn. An optional fixed-attitude
 * quaternion PD regulator may supply a saturated ideal body moment; actuator
 * dynamics and automatic staging are not implied.
 */
export async function simulateSixDofRocketFlight(
  problem: SixDofRocketFlightProblem,
  settings: DormandPrince54Settings,
): Promise<Result<SixDofRocketFlightRun, DomainError>> {
  const c = problem.configuration;
  const vectors = [
    c.initialPositionInertial,
    c.initialVelocityInertial,
    c.initialAngularVelocityBody,
    c.atmosphereAngularVelocityInertial,
    c.windVelocityInertial,
    c.thrustDirectionBody,
    c.engineMountPositionBody,
    c.liftNormalDirectionBody,
    c.aerodynamicCenterOfPressureBody,
    c.controlMomentBody,
  ];
  if (
    typeof c.id !== "string" || c.id.length === 0 ||
    typeof c.version !== "string" || c.version.length === 0 ||
    typeof c.vehicleId !== "string" || c.vehicleId.length === 0 ||
    typeof c.primaryBody !== "string" || c.primaryBody.length === 0 ||
    typeof c.inertialFrame !== "string" || c.inertialFrame.length === 0 ||
    !vectors.every(finiteVector) ||
    ![
      Number(c.referenceRadius), Number(c.dryMass), Number(c.payloadMass),
      Number(c.initialPropellantMass), c.throttle, c.referenceArea,
      c.dragCoefficient, c.liftCoefficient,
    ].every(Number.isFinite) ||
    Number(c.referenceRadius) <= 0 ||
    Number(c.dryMass) <= 0 ||
    Number(c.payloadMass) < 0 ||
    Number(c.initialPropellantMass) <= 0 ||
    c.throttle < 0 || c.throttle > 1 ||
    c.referenceArea <= 0 || c.dragCoefficient < 0 ||
    !Number.isFinite(c.liftCoefficient) ||
    c.gravity.primaryBody !== c.primaryBody ||
    (problem.recordAcceptedStates !== undefined && typeof problem.recordAcceptedStates !== "boolean") ||
    !isPositiveDefiniteSymmetric(c.inertiaTensorBody) ||
    typeof c.gravity.version !== "string" ||
    typeof c.engine.version !== "string"
  ) {
    return err(invalid("Six-DOF configuration contains invalid identities, SI quantities, vectors, mass, coefficients, inertia, or an incompatible gravity primary body."));
  }

  const initialRadius = Math.hypot(
    c.initialPositionInertial.x,
    c.initialPositionInertial.y,
    c.initialPositionInertial.z,
  );
  const initialAltitude = initialRadius - Number(c.referenceRadius);
  if (!Number.isFinite(initialRadius) || initialAltitude < 0) {
    return err(invalid("Initial inertial position must be on or above the configured reference-radius surface."));
  }
  const normalizedInitialAttitude = normalizeQuaternion(c.initialAttitudeBodyToInertial);
  if (!normalizedInitialAttitude.ok) return normalizedInitialAttitude;
  const thrustAxis = normalizeVector(c.thrustDirectionBody);
  if (!thrustAxis.ok) return thrustAxis;
  const liftNormal = normalizeVector(c.liftNormalDirectionBody);
  if (!liftNormal.ok) return liftNormal;
  const inverseInertia = invertMatrix3(c.inertiaTensorBody, 1e-14);
  if (!inverseInertia.ok) return inverseInertia;

  const initialMass =
    Number(c.dryMass) + Number(c.payloadMass) + Number(c.initialPropellantMass);
  if (!Number.isFinite(initialMass) || initialMass <= 0) {
    return err(invalid("Initial wet mass must remain finite and positive."));
  }

  const configurationVersion = sixDofConfigurationVersion(c);
  if (!configurationVersion.ok) return configurationVersion;
  const system: Float64DerivativeSystem = Object.freeze({
    id: String(c.id) + ":six-dof",
    version: "six-dof-configuration-v2:" + configurationVersion.value,
    evaluate(at: TimeInstant, state: readonly number[]) {
      if (state.length !== SIX_DOF_ROCKET_STATE_INDEX.dimension || !state.every(Number.isFinite)) {
        return err(invalid("Six-DOF state must contain fourteen finite components.", "simulation.invalid-state"));
      }
      const x = state[0]!;
      const y = state[1]!;
      const z = state[2]!;
      const vx = state[3]!;
      const vy = state[4]!;
      const vz = state[5]!;
      const qRaw = { x: state[6]!, y: state[7]!, z: state[8]!, w: state[9]! };
      const omega = { x: state[10]!, y: state[11]!, z: state[12]! };
      const propellantMass = Math.max(0, state[13]!);
      const position = Object.freeze({
        x: si.meters(x), y: si.meters(y), z: si.meters(z),
      });
      const velocity = Object.freeze({
        x: si.metersPerSecond(vx),
        y: si.metersPerSecond(vy),
        z: si.metersPerSecond(vz),
      });
      const radius = Math.hypot(x, y, z);
      const altitude = radius - Number(c.referenceRadius);
      if (!Number.isFinite(altitude) || radius <= 0) {
        return err(invalid("Six-DOF position is invalid.", "simulation.invalid-state"));
      }
      const atmosphere = sampleUSStandardAtmosphere1976(si.meters(Math.max(0, altitude)));
      if (!atmosphere.ok) return atmosphere;

      const attitude = normalizeQuaternion(qRaw);
      if (!attitude.ok) return attitude;
      const attitudeBodyToInertial = attitude.value;
      const attitudeInertialToBody = conjugateQuaternion(attitudeBodyToInertial);
      let attitudeControllerMomentBody = Object.freeze({
        x: si.newtonMeters(0),
        y: si.newtonMeters(0),
        z: si.newtonMeters(0),
      });
      if (c.attitudeRegulationController) {
        const controller = evaluateAttitudeRegulationController({
          currentAttitudeBodyToInertial: attitudeBodyToInertial,
          currentAngularVelocityBody: Object.freeze({
            x: si.radiansPerSecond(omega.x),
            y: si.radiansPerSecond(omega.y),
            z: si.radiansPerSecond(omega.z),
          }),
          inertiaTensorBody: c.inertiaTensorBody,
          target: c.attitudeRegulationController,
        });
        if (!controller.ok) return controller;
        attitudeControllerMomentBody = controller.value.commandedMomentBody;
      }
      const mass = Number(c.dryMass) + Number(c.payloadMass) + propellantMass;
      if (!Number.isFinite(mass) || mass <= 0) {
        return err(invalid("Six-DOF vehicle mass must remain positive.", "simulation.invalid-state"));
      }

      // Event-root bisection can evaluate a tiny distance below the surface.
      // Keep the point-mass gravity evaluation on the configured body surface
      // for those trial states; the accepted event state is exactly at impact.
      const gravityPosition = altitude < 0 && radius > 0
        ? (() => {
          // Keep a millimetre of numerical clearance above the gravity
          // provider's configured minimum radius to avoid a one-ULP undershoot.
          const eventTrialRadius = Number(c.referenceRadius) + 1e-3;
          const radialScale = eventTrialRadius / radius;
          return Object.freeze({
            x: si.meters(x * radialScale),
            y: si.meters(y * radialScale),
            z: si.meters(z * radialScale),
          });
        })()
        : position;
      const gravity = c.gravity.evaluate({
        at,
        primaryBody: c.primaryBody,
        referenceFrame: c.inertialFrame,
        position: gravityPosition,
      });
      if (!gravity.ok) return gravity;

      // A zero-wind reference atmosphere co-rotates with its primary body.
      const atmosphereRotationVelocity = crossProduct(
        c.atmosphereAngularVelocityInertial,
        position,
      );
      if (!atmosphereRotationVelocity.ok) return atmosphereRotationVelocity;
      const atmosphereVelocity = add3(
        atmosphereRotationVelocity.value,
        c.windVelocityInertial,
      );
      const relativeAirVelocity = subtract3(velocity, atmosphereVelocity);
      const relativeAirVelocitySi = Object.freeze({
        x: si.metersPerSecond(relativeAirVelocity.x),
        y: si.metersPerSecond(relativeAirVelocity.y),
        z: si.metersPerSecond(relativeAirVelocity.z),
      });
      const drag = evaluateAerodynamicDrag({
        modelId: ("six-dof-drag:" + c.id) as ModelId,
        referenceFrame: c.inertialFrame,
        relativeAirVelocity: relativeAirVelocitySi,
        density: atmosphere.value.density,
        dragCoefficient: si.dimensionless(c.dragCoefficient),
        referenceArea: si.squareMeters(c.referenceArea),
        speedOfSound: atmosphere.value.speedOfSound,
      });
      if (!drag.ok) return drag;

      const lift = evaluateAerodynamicLift({
        modelId: ("six-dof-lift:" + c.id) as ModelId,
        referenceFrame: c.inertialFrame,
        relativeAirVelocity: relativeAirVelocitySi,
        liftNormal: liftNormal.value,
        density: atmosphere.value.density,
        liftCoefficient: c.liftCoefficient,
        referenceArea: si.squareMeters(c.referenceArea),
      });
      if (!lift.ok) return lift;
      const liftForceInertial = lift.value.force;

      const throttle = propellantMass > 0 ? c.throttle : 0;
      const engine = evaluateRocketEngine(c.engine, atmosphere.value.pressure, throttle);
      if (!engine.ok) return engine;
      const thrustBody = scale3(thrustAxis.value, Number(engine.value.thrust));
      const thrustInertial = rotateVectorByQuaternion(attitudeBodyToInertial, thrustBody);
      if (!thrustInertial.ok) return thrustInertial;
      const totalAerodynamicForceInertial = add3(drag.value.force, liftForceInertial);
      const aerodynamicForceBody = rotateVectorByQuaternion(
        attitudeInertialToBody,
        totalAerodynamicForceInertial,
      );
      if (!aerodynamicForceBody.ok) return aerodynamicForceBody;

      const thrustMomentBody = crossProduct(
        c.engineMountPositionBody,
        thrustBody,
      );
      if (!thrustMomentBody.ok) return thrustMomentBody;
      const aerodynamicMomentBody = crossProduct(
        c.aerodynamicCenterOfPressureBody,
        aerodynamicForceBody.value,
      );
      if (!aerodynamicMomentBody.ok) return aerodynamicMomentBody;

      const angularMomentum = {
        x: c.inertiaTensorBody.m11 * omega.x + c.inertiaTensorBody.m12 * omega.y + c.inertiaTensorBody.m13 * omega.z,
        y: c.inertiaTensorBody.m21 * omega.x + c.inertiaTensorBody.m22 * omega.y + c.inertiaTensorBody.m23 * omega.z,
        z: c.inertiaTensorBody.m31 * omega.x + c.inertiaTensorBody.m32 * omega.y + c.inertiaTensorBody.m33 * omega.z,
      };
      const gyroscopic = crossProduct(omega, angularMomentum);
      if (!gyroscopic.ok) return gyroscopic;
      const netMoment = {
        x: Number(thrustMomentBody.value.x) + Number(aerodynamicMomentBody.value.x) +
          Number(c.controlMomentBody.x) + Number(attitudeControllerMomentBody.x) - gyroscopic.value.x,
        y: Number(thrustMomentBody.value.y) + Number(aerodynamicMomentBody.value.y) +
          Number(c.controlMomentBody.y) + Number(attitudeControllerMomentBody.y) - gyroscopic.value.y,
        z: Number(thrustMomentBody.value.z) + Number(aerodynamicMomentBody.value.z) +
          Number(c.controlMomentBody.z) + Number(attitudeControllerMomentBody.z) - gyroscopic.value.z,
      };
      const angularAcceleration = {
        x: inverseInertia.value.m11 * netMoment.x + inverseInertia.value.m12 * netMoment.y + inverseInertia.value.m13 * netMoment.z,
        y: inverseInertia.value.m21 * netMoment.x + inverseInertia.value.m22 * netMoment.y + inverseInertia.value.m23 * netMoment.z,
        z: inverseInertia.value.m31 * netMoment.x + inverseInertia.value.m32 * netMoment.y + inverseInertia.value.m33 * netMoment.z,
      };

      const acceleration = {
        x: Number(gravity.value.acceleration.x) +
          (Number(thrustInertial.value.x) + totalAerodynamicForceInertial.x) / mass,
        y: Number(gravity.value.acceleration.y) +
          (Number(thrustInertial.value.y) + totalAerodynamicForceInertial.y) / mass,
        z: Number(gravity.value.acceleration.z) +
          (Number(thrustInertial.value.z) + totalAerodynamicForceInertial.z) / mass,
      };
      const qDot = quaternionDerivative(attitudeBodyToInertial, omega);
      const massRate = -Number(engine.value.propellantMassFlowRate);
      const derivative = [
        vx, vy, vz,
        acceleration.x, acceleration.y, acceleration.z,
        qDot[0], qDot[1], qDot[2], qDot[3],
        angularAcceleration.x, angularAcceleration.y, angularAcceleration.z,
        massRate,
      ];
      if (!derivative.every(Number.isFinite)) {
        return err(invalid("Six-DOF derivative contains non-finite acceleration, angular acceleration, or mass flow.", "simulation.invalid-state"));
      }
      return ok(Object.freeze(derivative));
    },
  });

  const events = Object.freeze([
    Object.freeze({
      id: "ground-impact",
      direction: -1 as const,
      terminal: true,
      evaluate: (_at: TimeInstant, state: readonly number[]) =>
        Math.hypot(state[0] ?? Number.NaN, state[1] ?? Number.NaN, state[2] ?? Number.NaN) -
        Number(c.referenceRadius),
    }),
    Object.freeze({
      id: "propellant-depleted",
      direction: -1 as const,
      terminal: true,
      evaluate: (_at: TimeInstant, state: readonly number[]) => state[13] ?? Number.NaN,
    }),
  ]);

  const q0 = normalizedInitialAttitude.value;
  const initialState = Object.freeze([
    c.initialPositionInertial.x, c.initialPositionInertial.y, c.initialPositionInertial.z,
    c.initialVelocityInertial.x, c.initialVelocityInertial.y, c.initialVelocityInertial.z,
    q0.x, q0.y, q0.z, q0.w,
    c.initialAngularVelocityBody.x, c.initialAngularVelocityBody.y, c.initialAngularVelocityBody.z,
    Number(c.initialPropellantMass),
  ]);
  if (problem.checkpoint !== undefined) {
    const checkpointStart = compareTimeInstants(problem.checkpoint.at, problem.startAt);
    if (!checkpointStart.ok || checkpointStart.value !== 0) {
      return err(invalid("Six-DOF restart start instant must exactly match the checkpoint instant."));
    }
  }
  const integration = problem.checkpoint === undefined
    ? await integrateDormandPrince54({
      initialState,
      startAt: problem.startAt,
      endAt: problem.endAt,
      system,
      events,
      ...(problem.recordAcceptedStates === undefined ? {} : { recordAcceptedStates: problem.recordAcceptedStates }),
    }, settings)
    : await resumeDormandPrince54({
      checkpoint: problem.checkpoint,
      endAt: problem.endAt,
      system,
      events,
      ...(problem.recordAcceptedStates === undefined ? {} : { recordAcceptedStates: problem.recordAcceptedStates }),
    }, settings);
  if (!integration.ok) return integration;

  const finalState = integration.value.finalState;
  const finalPosition = Object.freeze({
    x: si.meters(finalState[0]!),
    y: si.meters(finalState[1]!),
    z: si.meters(finalState[2]!),
  });
  const finalVelocity = Object.freeze({
    x: si.metersPerSecond(finalState[3]!),
    y: si.metersPerSecond(finalState[4]!),
    z: si.metersPerSecond(finalState[5]!),
  });
  const finalAttitude = normalizeQuaternion({
    x: finalState[6]!, y: finalState[7]!, z: finalState[8]!, w: finalState[9]!,
  });
  if (!finalAttitude.ok) return finalAttitude;
  const finalAngularVelocity = Object.freeze({
    x: si.radiansPerSecond(finalState[10]!),
    y: si.radiansPerSecond(finalState[11]!),
    z: si.radiansPerSecond(finalState[12]!),
  });
  const finalMass = Number(c.dryMass) + Number(c.payloadMass) + Math.max(0, finalState[13]!);

  return ok(Object.freeze({
    vehicleId: c.vehicleId,
    configurationVersion: c.version,
    initialMass: si.kilograms(initialMass),
    finalMass: si.kilograms(finalMass),
    finalPositionInertial: finalPosition,
    finalVelocityInertial: finalVelocity,
    finalAltitude: si.meters(
      Math.hypot(finalPosition.x, finalPosition.y, finalPosition.z) -
      Number(c.referenceRadius),
    ),
    finalAttitudeBodyToInertial: finalAttitude.value,
    finalAngularVelocityBody: finalAngularVelocity,
    integration: integration.value,
  }));
}
