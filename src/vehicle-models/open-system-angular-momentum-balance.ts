import {
  err,
  isValidEpoch,
  ok,
  si,
} from "../foundation/index.js";
import type {
  DomainError,
  KilogramSquareMetersPerSecond,
  ModelId,
  NewtonMeters,
  RadiansPerSecond,
  RadiansPerSecondSquared,
  ReferenceFrameId,
  Result,
  TimeInstant,
} from "../foundation/index.js";
import {
  crossProduct,
  invertMatrix3,
  multiplyMatrix3Vector,
} from "../mathematics/index.js";
import type {
  InertiaTensor,
  Matrix3,
  Vector3,
} from "../mathematics/index.js";
import type { InertiaTensorRate } from "./contracts.js";
import {
  AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
} from "./mass-properties.js";
import type { AggregateMassPropertyRates } from "./mass-properties.js";
import {
  evaluatePointStreamExhaustAngularMomentumFlux,
  POINT_STREAM_EXHAUST_ANGULAR_MOMENTUM_FLUX_MODEL_VERSION,
} from "./exhaust-angular-momentum-flux.js";
import type {
  PointStreamExhaustAngularMomentumFluxRequest,
} from "./exhaust-angular-momentum-flux.js";

/** Version of the bounded single-outlet rocket control-volume balance. */
export const ROCKET_OPEN_SYSTEM_ANGULAR_MOMENTUM_BALANCE_MODEL_VERSION =
  "rocket-open-system-angular-momentum-balance-v1" as const;

/**
 * Angular momentum stored in motion relative to rigid-body co-rotation.
 * The derivative is the time derivative of body-axis components, not an
 * inertial derivative. The source must supply both values at one exact instant.
 */
export interface InternalAngularMomentumSample {
  readonly modelId: ModelId;
  readonly modelVersion: string;
  readonly bodyFrame: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly angularMomentumBody: Vector3<KilogramSquareMetersPerSecond>;
  readonly angularMomentumRateBody: Vector3<NewtonMeters>;
}

/**
 * Resultant non-flux external moment about the instantaneous vehicle centre.
 * Do not include an engine-thrust reaction already represented by the same
 * outgoing stream; nozzle-exit pressure traction is not computed here.
 */
export interface ExternalMomentSample {
  readonly modelId: ModelId;
  readonly modelVersion: string;
  readonly bodyFrame: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly momentExcludingExhaustFluxBody: Vector3<NewtonMeters>;
}

/**
 * Inputs for one rocket control volume with one point-stream outlet.
 *
 * The exhaust request supplies the aggregate inertia/rate, body angular rate,
 * outlet kinematics, mass flow, body frame and exact instant. Internal angular
 * momentum and external moment are separate, versioned, time-tagged sources.
 */
export interface RocketOpenSystemAngularMomentumBalanceRequest {
  readonly exhaust: PointStreamExhaustAngularMomentumFluxRequest;
  readonly internalAngularMomentum: InternalAngularMomentumSample;
  readonly externalMoment: ExternalMomentSample;
  /**
   * Explicit dimensionless threshold applied to det(I / maxAbs(I)).
   * This is a singularity guard, not a condition-number or accuracy estimate.
   */
  readonly relativeDeterminantTolerance: number;
}

/** One-instant body-frame angular-momentum balance and solved angular acceleration. */
export interface RocketOpenSystemAngularMomentumBalance {
  readonly modelVersion: typeof ROCKET_OPEN_SYSTEM_ANGULAR_MOMENTUM_BALANCE_MODEL_VERSION;
  readonly bodyFrame: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly internalAngularMomentumModelId: ModelId;
  readonly internalAngularMomentumModelVersion: string;
  readonly externalMomentModelId: ModelId;
  readonly externalMomentModelVersion: string;
  readonly exhaustFluxModelVersion: typeof POINT_STREAM_EXHAUST_ANGULAR_MOMENTUM_FLUX_MODEL_VERSION;
  /** Total stored angular momentum about the instantaneous centre of mass. */
  readonly angularMomentumBody: Vector3<KilogramSquareMetersPerSecond>;
  /** Inertial-frame transport term omega x H, expressed in body axes. */
  readonly gyroscopicMomentBody: Vector3<NewtonMeters>;
  /** Body-axis derivative of inertia multiplied by angular velocity. */
  readonly inertiaRateMomentBody: Vector3<NewtonMeters>;
  readonly internalAngularMomentumRateBody: Vector3<NewtonMeters>;
  readonly outgoingAngularMomentumFluxBody: Vector3<NewtonMeters>;
  /** External moment after subtracting all non-I*alpha terms. */
  readonly effectiveMomentBody: Vector3<NewtonMeters>;
  readonly angularAccelerationBody: Vector3<RadiansPerSecondSquared>;
}

function invalid(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message,
  });
}

function finiteVector(vector: Vector3<number>): boolean {
  return (
    vector !== null &&
    typeof vector === "object" &&
    [vector.x, vector.y, vector.z].every(Number.isFinite)
  );
}

function validInstant(instant: TimeInstant): boolean {
  return (
    instant !== null &&
    typeof instant === "object" &&
    instant.epoch !== null &&
    typeof instant.epoch === "object" &&
    isValidEpoch(instant.epoch) &&
    Number.isFinite(instant.elapsed) &&
    instant.elapsed >= 0
  );
}

function sameInstant(left: TimeInstant, right: TimeInstant): boolean {
  return (
    left.epoch.iso8601 === right.epoch.iso8601 &&
    left.epoch.standard === right.epoch.standard &&
    left.elapsed === right.elapsed
  );
}

function freezeInstant(instant: TimeInstant): TimeInstant {
  return Object.freeze({
    epoch: Object.freeze({
      iso8601: instant.epoch.iso8601,
      standard: instant.epoch.standard,
    }),
    elapsed: si.seconds(Number(instant.elapsed)),
  });
}

function average(left: number, right: number): number {
  return left / 2 + right / 2;
}

function symmetricPositiveDefiniteInertia(
  tensor: InertiaTensor,
): Matrix3<number> | undefined {
  if (tensor === null || typeof tensor !== "object") return undefined;
  const values = [
    tensor.m11, tensor.m12, tensor.m13,
    tensor.m21, tensor.m22, tensor.m23,
    tensor.m31, tensor.m32, tensor.m33,
  ];
  if (!values.every(Number.isFinite)) return undefined;

  const scale = Math.max(...values.map(Math.abs));
  if (scale === 0) return undefined;
  const symmetryTolerance = scale * 1e-12;
  if (
    Math.abs(tensor.m12 - tensor.m21) > symmetryTolerance ||
    Math.abs(tensor.m13 - tensor.m31) > symmetryTolerance ||
    Math.abs(tensor.m23 - tensor.m32) > symmetryTolerance
  ) return undefined;

  const m12 = average(tensor.m12, tensor.m21);
  const m13 = average(tensor.m13, tensor.m31);
  const m23 = average(tensor.m23, tensor.m32);
  const a = tensor.m11 / scale;
  const b = m12 / scale;
  const c = m13 / scale;
  const d = tensor.m22 / scale;
  const e = m23 / scale;
  const f = tensor.m33 / scale;
  const secondLeadingMinor = a * d - b * b;
  const determinant =
    a * (d * f - e * e) -
    b * (b * f - c * e) +
    c * (b * e - c * d);
  if (!(a > 0 && secondLeadingMinor > 0 && determinant > 0)) {
    return undefined;
  }

  return Object.freeze({
    m11: tensor.m11,
    m12,
    m13,
    m21: m12,
    m22: tensor.m22,
    m23,
    m31: m13,
    m32: m23,
    m33: tensor.m33,
  });
}

function symmetricFiniteTensorRate(
  tensor: InertiaTensorRate,
): Matrix3<number> | undefined {
  if (tensor === null || typeof tensor !== "object") return undefined;
  const values = [
    tensor.m11, tensor.m12, tensor.m13,
    tensor.m21, tensor.m22, tensor.m23,
    tensor.m31, tensor.m32, tensor.m33,
  ];
  if (!values.every(Number.isFinite)) return undefined;
  const scale = Math.max(...values.map(Math.abs));
  const tolerance = scale * 1e-12;
  if (
    Math.abs(tensor.m12 - tensor.m21) > tolerance ||
    Math.abs(tensor.m13 - tensor.m31) > tolerance ||
    Math.abs(tensor.m23 - tensor.m32) > tolerance
  ) return undefined;

  const m12 = average(tensor.m12, tensor.m21);
  const m13 = average(tensor.m13, tensor.m31);
  const m23 = average(tensor.m23, tensor.m32);
  return Object.freeze({
    m11: tensor.m11,
    m12,
    m13,
    m21: m12,
    m22: tensor.m22,
    m23,
    m31: m13,
    m32: m23,
    m33: tensor.m33,
  });
}

function validAggregateMassPropertyRates(
  value: AggregateMassPropertyRates,
): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    value.modelVersion === AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION &&
    typeof value.bodyFrame === "string" &&
    value.bodyFrame.trim().length > 0 &&
    validInstant(value.at) &&
    Number.isFinite(value.mass) &&
    value.mass > 0 &&
    Number.isFinite(value.massRate) &&
    finiteVector(value.centerOfMass) &&
    finiteVector(value.centerOfMassRateBody) &&
    symmetricPositiveDefiniteInertia(value.inertiaTensor) !== undefined &&
    symmetricFiniteTensorRate(value.inertiaTensorRateBody) !== undefined
  );
}

function validModelIdentity(modelId: ModelId, modelVersion: string): boolean {
  return (
    typeof modelId === "string" &&
    modelId.trim().length > 0 &&
    typeof modelVersion === "string" &&
    modelVersion.trim().length > 0
  );
}

/**
 * Solve the single-outlet angular-momentum balance about the vehicle's
 * instantaneous centre of mass:
 *
 *   H_C^B = I_C^B omega^B + H_internal^B
 *   M_C^B = I_C^B alpha^B + dot(I_C^B) omega^B
 *            + dot(H_internal^B) + omega^B x H_C^B + Phi_H,out^B
 *
 * The centre-of-mass origin may accelerate. Its acceleration term vanishes
 * because the first mass moment about the instantaneous centre is zero.
 * Moving-centre outlet kinematics are retained by the point-stream evaluator;
 * rotating-basis transport is the explicit omega x H term above.
 *
 * The internal angular momentum is relative to rigid-body co-rotation.
 * Its value and body-component derivative must come from a versioned model;
 * they cannot be inferred from mass-property rates alone. The external moment
 * excludes momentum transfer represented by the outlet flux. The function is
 * a bounded equation evaluator, not an ODE integrator or a six-DOF coupling.
 */
export function evaluateRocketOpenSystemAngularMomentumBalance(
  input: RocketOpenSystemAngularMomentumBalanceRequest,
): Result<RocketOpenSystemAngularMomentumBalance, DomainError> {
  if (
    input === null ||
    typeof input !== "object" ||
    input.exhaust === null ||
    typeof input.exhaust !== "object" ||
    input.internalAngularMomentum === null ||
    typeof input.internalAngularMomentum !== "object" ||
    input.externalMoment === null ||
    typeof input.externalMoment !== "object" ||
    !Number.isFinite(input.relativeDeterminantTolerance) ||
    input.relativeDeterminantTolerance <= 0 ||
    input.relativeDeterminantTolerance >= 1
  ) {
    return err(invalid(
      "Open-system balance requires an exhaust request, time-tagged internal angular momentum and external moment, and an explicit relative determinant tolerance in (0, 1).",
    ));
  }

  const exhaust = input.exhaust;
  const aggregate = exhaust.aggregateMassPropertyRates;
  const internal = input.internalAngularMomentum;
  const external = input.externalMoment;
  if (
    typeof exhaust.bodyFrame !== "string" ||
    exhaust.bodyFrame.trim().length === 0 ||
    !validInstant(exhaust.at) ||
    !validAggregateMassPropertyRates(aggregate) ||
    !validModelIdentity(internal.modelId, internal.modelVersion) ||
    typeof internal.bodyFrame !== "string" ||
    internal.bodyFrame.trim().length === 0 ||
    !validInstant(internal.at) ||
    !finiteVector(internal.angularMomentumBody) ||
    !finiteVector(internal.angularMomentumRateBody) ||
    !validModelIdentity(external.modelId, external.modelVersion) ||
    typeof external.bodyFrame !== "string" ||
    external.bodyFrame.trim().length === 0 ||
    !validInstant(external.at) ||
    !finiteVector(external.momentExcludingExhaustFluxBody)
  ) {
    return err(invalid(
      "Open-system balance inputs require valid aggregate properties, finite body vectors, and non-empty source identities and versions.",
    ));
  }

  if (
    aggregate.bodyFrame !== exhaust.bodyFrame ||
    !sameInstant(aggregate.at, exhaust.at) ||
    internal.bodyFrame !== exhaust.bodyFrame ||
    external.bodyFrame !== exhaust.bodyFrame ||
    !sameInstant(internal.at, exhaust.at) ||
    !sameInstant(external.at, exhaust.at)
  ) {
    return err(invalid(
      "Aggregate properties, internal angular momentum, external moment and exhaust kinematics must share the exact body frame, epoch, time standard and instant.",
    ));
  }

  const inertia = symmetricPositiveDefiniteInertia(aggregate.inertiaTensor);
  const inertiaRate = symmetricFiniteTensorRate(aggregate.inertiaTensorRateBody);
  if (inertia === undefined || inertiaRate === undefined) {
    return err(invalid(
      "The aggregate inertia must be symmetric positive definite and its body-axis rate must be finite and symmetric.",
    ));
  }

  const exhaustFluxResult = evaluatePointStreamExhaustAngularMomentumFlux(exhaust);
  if (!exhaustFluxResult.ok) return exhaustFluxResult;
  const exhaustFlux = exhaustFluxResult.value;

  const rigidAngularMomentumResult = multiplyMatrix3Vector(
    inertia,
    exhaust.bodyAngularVelocityBody,
  );
  if (!rigidAngularMomentumResult.ok) return rigidAngularMomentumResult;
  const angularMomentum = Object.freeze({
    x: rigidAngularMomentumResult.value.x + internal.angularMomentumBody.x,
    y: rigidAngularMomentumResult.value.y + internal.angularMomentumBody.y,
    z: rigidAngularMomentumResult.value.z + internal.angularMomentumBody.z,
  });
  if (!finiteVector(angularMomentum)) {
    return err(invalid("Stored angular momentum exceeds the finite Float64 range."));
  }

  const gyroscopicResult = crossProduct(
    exhaust.bodyAngularVelocityBody,
    angularMomentum,
  );
  if (!gyroscopicResult.ok) return gyroscopicResult;

  const omega = exhaust.bodyAngularVelocityBody;
  const rateMoment = Object.freeze({
    x: inertiaRate.m11 * omega.x + inertiaRate.m12 * omega.y + inertiaRate.m13 * omega.z,
    y: inertiaRate.m21 * omega.x + inertiaRate.m22 * omega.y + inertiaRate.m23 * omega.z,
    z: inertiaRate.m31 * omega.x + inertiaRate.m32 * omega.y + inertiaRate.m33 * omega.z,
  });
  const effectiveMoment = Object.freeze({
    x: external.momentExcludingExhaustFluxBody.x - rateMoment.x -
      internal.angularMomentumRateBody.x - gyroscopicResult.value.x -
      exhaustFlux.outgoingAngularMomentumFluxBody.x,
    y: external.momentExcludingExhaustFluxBody.y - rateMoment.y -
      internal.angularMomentumRateBody.y - gyroscopicResult.value.y -
      exhaustFlux.outgoingAngularMomentumFluxBody.y,
    z: external.momentExcludingExhaustFluxBody.z - rateMoment.z -
      internal.angularMomentumRateBody.z - gyroscopicResult.value.z -
      exhaustFlux.outgoingAngularMomentumFluxBody.z,
  });
  if (!finiteVector(rateMoment) || !finiteVector(effectiveMoment)) {
    return err(invalid("Open-system angular-momentum balance overflowed the finite Float64 range."));
  }

  const inverseInertiaResult = invertMatrix3(
    inertia,
    input.relativeDeterminantTolerance,
  );
  if (!inverseInertiaResult.ok) return inverseInertiaResult;
  const angularAccelerationResult = multiplyMatrix3Vector(
    inverseInertiaResult.value,
    effectiveMoment,
  );
  if (!angularAccelerationResult.ok) return angularAccelerationResult;
  if (!finiteVector(angularAccelerationResult.value)) {
    return err(invalid("Angular acceleration exceeds the finite Float64 range."));
  }

  return ok(Object.freeze({
    modelVersion: ROCKET_OPEN_SYSTEM_ANGULAR_MOMENTUM_BALANCE_MODEL_VERSION,
    bodyFrame: exhaust.bodyFrame,
    at: freezeInstant(exhaust.at),
    internalAngularMomentumModelId: internal.modelId,
    internalAngularMomentumModelVersion: internal.modelVersion,
    externalMomentModelId: external.modelId,
    externalMomentModelVersion: external.modelVersion,
    exhaustFluxModelVersion: exhaustFlux.modelVersion,
    angularMomentumBody: Object.freeze({
      x: si.kilogramSquareMetersPerSecond(angularMomentum.x),
      y: si.kilogramSquareMetersPerSecond(angularMomentum.y),
      z: si.kilogramSquareMetersPerSecond(angularMomentum.z),
    }),
    gyroscopicMomentBody: Object.freeze({
      x: si.newtonMeters(gyroscopicResult.value.x),
      y: si.newtonMeters(gyroscopicResult.value.y),
      z: si.newtonMeters(gyroscopicResult.value.z),
    }),
    inertiaRateMomentBody: Object.freeze({
      x: si.newtonMeters(rateMoment.x),
      y: si.newtonMeters(rateMoment.y),
      z: si.newtonMeters(rateMoment.z),
    }),
    internalAngularMomentumRateBody: Object.freeze({
      x: si.newtonMeters(internal.angularMomentumRateBody.x),
      y: si.newtonMeters(internal.angularMomentumRateBody.y),
      z: si.newtonMeters(internal.angularMomentumRateBody.z),
    }),
    outgoingAngularMomentumFluxBody: Object.freeze({
      x: si.newtonMeters(exhaustFlux.outgoingAngularMomentumFluxBody.x),
      y: si.newtonMeters(exhaustFlux.outgoingAngularMomentumFluxBody.y),
      z: si.newtonMeters(exhaustFlux.outgoingAngularMomentumFluxBody.z),
    }),
    effectiveMomentBody: Object.freeze({
      x: si.newtonMeters(effectiveMoment.x),
      y: si.newtonMeters(effectiveMoment.y),
      z: si.newtonMeters(effectiveMoment.z),
    }),
    angularAccelerationBody: Object.freeze({
      x: si.radiansPerSecondSquared(angularAccelerationResult.value.x),
      y: si.radiansPerSecondSquared(angularAccelerationResult.value.y),
      z: si.radiansPerSecondSquared(angularAccelerationResult.value.z),
    }),
  }));
}
