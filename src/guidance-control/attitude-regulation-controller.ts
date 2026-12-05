import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  NewtonMeters,
  Radians,
  RadiansPerSecond,
  Result,
} from "../foundation/index.js";
import type {
  InertiaTensor,
  UnitQuaternion,
  Vector3,
} from "../mathematics/index.js";
import {
  conjugateQuaternion,
  multiplyQuaternions,
  normalizeQuaternion,
} from "../mathematics/index.js";

/** Diagonal attitude-loop gains; radians are dimensionless in SI. */
export interface AttitudeRegulationControllerSettings {
  /** Proportional angular-acceleration gain in s⁻², expressed per body axis. */
  readonly proportionalGainPerSecondSquared: Vector3<number>;
  /** Derivative angular-rate gain in s⁻¹, expressed per body axis. */
  readonly derivativeGainPerSecond: Vector3<number>;
  /** Absolute body-axis control-moment limits in N·m. */
  readonly maximumMomentBody: Vector3<NewtonMeters>;
}

/** A fixed body-to-inertial attitude reference for the regulation baseline. */
export interface AttitudeRegulationControllerTarget {
  readonly desiredAttitudeBodyToInertial: UnitQuaternion;
  readonly settings: AttitudeRegulationControllerSettings;
}

export interface AttitudeRegulationControllerInput {
  /** Active Hamilton quaternion mapping body components into the inertial frame. */
  readonly currentAttitudeBodyToInertial: UnitQuaternion;
  /** Current body angular velocity relative to inertial, expressed in body axes. */
  readonly currentAngularVelocityBody: Vector3<RadiansPerSecond>;
  /** Constant body-frame inertia tensor about the current centre of mass, kg·m². */
  readonly inertiaTensorBody: InertiaTensor;
  readonly target: AttitudeRegulationControllerTarget;
}

export interface AttitudeRegulationControllerOutput {
  /** Shortest-arc attitude error rotation vector, expressed in current body axes. */
  readonly attitudeErrorRotationVectorBody: Vector3<Radians>;
  /** Computed body moment before per-axis command saturation, N·m. */
  readonly unconstrainedMomentBody: Vector3<NewtonMeters>;
  /** Body moment command after independent per-axis saturation, N·m. */
  readonly commandedMomentBody: Vector3<NewtonMeters>;
  readonly saturatedAxes: Readonly<{ x: boolean; y: boolean; z: boolean }>;
}

function invalid(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message,
  });
}

function finiteVector(value: Vector3<number>): boolean {
  return value !== null && typeof value === "object" &&
    [value.x, value.y, value.z].every(Number.isFinite);
}

/** Scaled Sylvester criterion for a finite symmetric positive-definite tensor. */
function isPositiveDefiniteInertia(tensor: InertiaTensor): boolean {
  if (tensor === null || typeof tensor !== "object") return false;
  const values = [
    tensor.m11, tensor.m12, tensor.m13,
    tensor.m21, tensor.m22, tensor.m23,
    tensor.m31, tensor.m32, tensor.m33,
  ];
  if (!values.every(Number.isFinite)) return false;
  const scale = Math.max(...values.map(Math.abs));
  if (scale === 0) return false;
  const symmetryTolerance = scale * 1e-12;
  if (
    Math.abs(tensor.m12 - tensor.m21) > symmetryTolerance ||
    Math.abs(tensor.m13 - tensor.m31) > symmetryTolerance ||
    Math.abs(tensor.m23 - tensor.m32) > symmetryTolerance
  ) return false;

  const a = tensor.m11 / scale;
  const b = (tensor.m12 / scale + tensor.m21 / scale) / 2;
  const c = (tensor.m13 / scale + tensor.m31 / scale) / 2;
  const d = tensor.m22 / scale;
  const e = (tensor.m23 / scale + tensor.m32 / scale) / 2;
  const f = tensor.m33 / scale;
  const leadingMinor2 = a * d - b * b;
  const determinant =
    a * (d * f - e * e) -
    b * (b * f - c * e) +
    c * (b * e - c * d);
  return a > 0 && leadingMinor2 > 0 &&
    Number.isFinite(determinant) && determinant > 0;
}

function shortestArcQuaternion(
  quaternion: UnitQuaternion,
): Result<UnitQuaternion, DomainError> {
  const firstNonzero = quaternion.x !== 0
    ? quaternion.x
    : quaternion.y !== 0
      ? quaternion.y
      : quaternion.z;
  const flip = quaternion.w < 0 ||
    (quaternion.w === 0 && firstNonzero < 0);
  return normalizeQuaternion(flip
    ? {
      x: -quaternion.x,
      y: -quaternion.y,
      z: -quaternion.z,
      w: -quaternion.w,
    }
    : quaternion);
}

function rotationVectorFromQuaternion(
  quaternion: UnitQuaternion,
): Vector3<Radians> {
  const vectorMagnitude = Math.hypot(
    quaternion.x,
    quaternion.y,
    quaternion.z,
  );
  if (vectorMagnitude === 0) {
    return Object.freeze({
      x: si.radians(0),
      y: si.radians(0),
      z: si.radians(0),
    });
  }
  const angle = 2 * Math.atan2(vectorMagnitude, Math.max(0, quaternion.w));
  const scale = angle / vectorMagnitude;
  return Object.freeze({
    x: si.radians(quaternion.x * scale),
    y: si.radians(quaternion.y * scale),
    z: si.radians(quaternion.z * scale),
  });
}

/**
 * Bounded quaternion PD attitude regulation with rigid-body gyroscopic
 * compensation. The reference attitude is fixed (zero desired angular rate).
 *
 * q_error = conjugate(q_body_to_inertial) ⊗ q_desired maps desired-body
 * components into current-body components. Its logarithmic rotation vector is
 * the shortest-arc attitude error in current body axes. The controller forms
 * alpha_cmd = Kp * attitudeError - Kd * bodyRate and applies
 * tau = I * alpha_cmd + omega × (I * omega). For an ideal rigid body with
 * constant inertia and no other moments, the gyroscopic term in Euler's
 * equation is cancelled before per-axis command saturation.
 *
 * This returns an ideal body-moment command. It does not model TVC geometry,
 * actuator dynamics, sensor errors, flexible modes, delays, or a stability
 * guarantee for the complete rocket under disturbances and saturation.
 */
function evaluateAttitudeRegulationControllerRequest(
  input: AttitudeRegulationControllerInput,
): Result<AttitudeRegulationControllerOutput, DomainError> {
  if (
    input === null || typeof input !== "object" ||
    input.target === null || typeof input.target !== "object" ||
    input.target.settings === null || typeof input.target.settings !== "object" ||
    input.currentAttitudeBodyToInertial === null ||
    typeof input.currentAttitudeBodyToInertial !== "object" ||
    input.target.desiredAttitudeBodyToInertial === null ||
    typeof input.target.desiredAttitudeBodyToInertial !== "object" ||
    !finiteVector(input.currentAngularVelocityBody) ||
    !finiteVector(input.target.settings.proportionalGainPerSecondSquared) ||
    !finiteVector(input.target.settings.derivativeGainPerSecond) ||
    !finiteVector(input.target.settings.maximumMomentBody) ||
    !isPositiveDefiniteInertia(input.inertiaTensorBody)
  ) {
    return err(invalid(
      "Attitude controller requires valid attitudes, finite body rates, non-negative finite gains, positive finite moment limits, and a symmetric positive-definite body inertia tensor.",
    ));
  }

  const settings = input.target.settings;
  const proportional = settings.proportionalGainPerSecondSquared;
  const derivative = settings.derivativeGainPerSecond;
  const maximum = settings.maximumMomentBody;
  if (
    proportional.x < 0 || proportional.y < 0 || proportional.z < 0 ||
    derivative.x < 0 || derivative.y < 0 || derivative.z < 0 ||
    maximum.x <= 0 || maximum.y <= 0 || maximum.z <= 0
  ) {
    return err(invalid(
      "Attitude controller gains must be non-negative and each body-axis moment limit must be positive.",
    ));
  }

  const current = normalizeQuaternion(input.currentAttitudeBodyToInertial);
  if (!current.ok) return current;
  const desired = normalizeQuaternion(
    input.target.desiredAttitudeBodyToInertial,
  );
  if (!desired.ok) return desired;

  const errorResult = multiplyQuaternions(
    conjugateQuaternion(current.value),
    desired.value,
  );
  if (!errorResult.ok) return errorResult;
  const shortestArc = shortestArcQuaternion(errorResult.value);
  if (!shortestArc.ok) return shortestArc;
  const attitudeError = rotationVectorFromQuaternion(shortestArc.value);
  const omega = input.currentAngularVelocityBody;
  const inertia = input.inertiaTensorBody;

  const angularMomentum = Object.freeze({
    x: inertia.m11 * omega.x + inertia.m12 * omega.y + inertia.m13 * omega.z,
    y: inertia.m21 * omega.x + inertia.m22 * omega.y + inertia.m23 * omega.z,
    z: inertia.m31 * omega.x + inertia.m32 * omega.y + inertia.m33 * omega.z,
  });
  const gyroscopicMoment = Object.freeze({
    x: omega.y * angularMomentum.z - omega.z * angularMomentum.y,
    y: omega.z * angularMomentum.x - omega.x * angularMomentum.z,
    z: omega.x * angularMomentum.y - omega.y * angularMomentum.x,
  });
  const commandedAngularAcceleration = Object.freeze({
    x: proportional.x * attitudeError.x - derivative.x * omega.x,
    y: proportional.y * attitudeError.y - derivative.y * omega.y,
    z: proportional.z * attitudeError.z - derivative.z * omega.z,
  });
  const inertiaMoment = Object.freeze({
    x: inertia.m11 * commandedAngularAcceleration.x +
      inertia.m12 * commandedAngularAcceleration.y +
      inertia.m13 * commandedAngularAcceleration.z,
    y: inertia.m21 * commandedAngularAcceleration.x +
      inertia.m22 * commandedAngularAcceleration.y +
      inertia.m23 * commandedAngularAcceleration.z,
    z: inertia.m31 * commandedAngularAcceleration.x +
      inertia.m32 * commandedAngularAcceleration.y +
      inertia.m33 * commandedAngularAcceleration.z,
  });
  const raw = Object.freeze({
    x: inertiaMoment.x + gyroscopicMoment.x,
    y: inertiaMoment.y + gyroscopicMoment.y,
    z: inertiaMoment.z + gyroscopicMoment.z,
  });
  if (![raw.x, raw.y, raw.z].every(Number.isFinite)) {
    return err(invalid(
      "Attitude controller arithmetic exceeded the finite Float64 range.",
    ));
  }

  const clamp = (value: number, limit: number): number =>
    Math.max(-limit, Math.min(limit, value));
  const commanded = Object.freeze({
    x: clamp(raw.x, maximum.x),
    y: clamp(raw.y, maximum.y),
    z: clamp(raw.z, maximum.z),
  });
  return ok(Object.freeze({
    attitudeErrorRotationVectorBody: attitudeError,
    unconstrainedMomentBody: Object.freeze({
      x: si.newtonMeters(raw.x),
      y: si.newtonMeters(raw.y),
      z: si.newtonMeters(raw.z),
    }),
    commandedMomentBody: Object.freeze({
      x: si.newtonMeters(commanded.x),
      y: si.newtonMeters(commanded.y),
      z: si.newtonMeters(commanded.z),
    }),
    saturatedAxes: Object.freeze({
      x: commanded.x !== raw.x,
      y: commanded.y !== raw.y,
      z: commanded.z !== raw.z,
    }),
  }));
}


/**
 * Public boundary for fixed-attitude regulation.
 *
 * Unexpected exceptions from JavaScript accessors or Proxy traps are returned
 * as validation.failed, retaining the original thrown value for diagnosis.
 */
export function evaluateAttitudeRegulationController(
  input: AttitudeRegulationControllerInput,
): Result<AttitudeRegulationControllerOutput, DomainError> {
  try {
    return evaluateAttitudeRegulationControllerRequest(input);
  } catch (cause) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Attitude controller request could not be inspected or evaluated.",
      cause,
    }));
  }
}
