import { err, isValidEpoch, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  KilogramsPerSecond,
  Meters,
  MetersPerSecond,
  NewtonMeters,
  RadiansPerSecond,
  ReferenceFrameId,
  Result,
  TimeInstant,
} from "../foundation/index.js";
import { crossProduct } from "../mathematics/index.js";
import type { Vector3 } from "../mathematics/index.js";
import {
  AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
} from "./mass-properties.js";
import type { AggregateMassPropertyRates } from "./mass-properties.js";

/** Version of the single-stream exhaust angular-momentum flux approximation. */
export const POINT_STREAM_EXHAUST_ANGULAR_MOMENTUM_FLUX_MODEL_VERSION =
  "point-stream-exhaust-angular-momentum-flux-v1" as const;

/**
 * Inputs for one point-stream outlet, sampled at one explicit instant.
 *
 * The nozzle position and its rate are relative to the same fixed body-frame
 * origin used by aggregateMassPropertyRates. Exhaust velocity is relative to
 * the nozzle exit centroid. Positive mass flow means outward flow.
 */
export interface PointStreamExhaustAngularMomentumFluxRequest {
  readonly aggregateMassPropertyRates: AggregateMassPropertyRates;
  readonly bodyFrame: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly bodyAngularVelocityBody: Vector3<RadiansPerSecond>;
  readonly nozzleExitPositionBodyReference: Vector3<Meters>;
  readonly nozzleExitPositionRateBodyReference: Vector3<MetersPerSecond>;
  readonly exhaustVelocityRelativeToNozzleBody: Vector3<MetersPerSecond>;
  readonly outgoingMassFlowRate: KilogramsPerSecond;
}

/** One-outlet angular-momentum flux and the kinematics used to evaluate it. */
export interface PointStreamExhaustAngularMomentumFlux {
  readonly modelVersion: typeof POINT_STREAM_EXHAUST_ANGULAR_MOMENTUM_FLUX_MODEL_VERSION;
  readonly bodyFrame: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly outgoingMassFlowRate: KilogramsPerSecond;
  readonly nozzleExitPositionFromVehicleCenterOfMassBody: Vector3<Meters>;
  readonly exhaustVelocityRelativeToVehicleCenterOfMassBody: Vector3<MetersPerSecond>;
  /** Outward angular-momentum flux, kg·m²/s² = N·m, expressed in body axes. */
  readonly outgoingAngularMomentumFluxBody: Vector3<NewtonMeters>;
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
    finiteVector(value.centerOfMassRateBody)
  );
}

/**
 * Evaluate the outward angular-momentum flux of one point-stream exhaust
 * outlet about the vehicle's instantaneous aggregate centre of mass.
 *
 * In the fixed body axes, let r = p_exit - R be the nozzle-centroid position
 * relative to the instantaneous vehicle centre of mass, and let
 * rDot = pDot_exit - RDot. The exhaust-centroid velocity relative to that
 * moving centre is
 *
 *   v_rel,O = omega x r + rDot + u_exit/nozzle.
 *
 * For a one-dimensional outlet, the angular-momentum flux is
 *
 *   Phi_H,out = mdot_out * (r x v_rel,O).
 *
 * The body-rotation term and moving-centre term are explicit. The function
 * requires simultaneous, same-frame nozzle and aggregate mass-property data;
 * it never assumes a missing rate is zero.
 *
 * This is a point-stream approximation at the mass-flow centroid. It does
 * not integrate a finite nozzle-exit profile, swirl, pressure moments, inlet
 * flow, internal fluid angular momentum, or the acceleration/transport terms
 * of a rotating and translating control volume. It returns the flux only,
 * not a complete open-system Euler equation or a six-DOF torque.
 */
export function evaluatePointStreamExhaustAngularMomentumFlux(
  input: PointStreamExhaustAngularMomentumFluxRequest,
): Result<PointStreamExhaustAngularMomentumFlux, DomainError> {
  if (
    input === null ||
    typeof input !== "object" ||
    typeof input.bodyFrame !== "string" ||
    input.bodyFrame.trim().length === 0 ||
    !validInstant(input.at) ||
    !validAggregateMassPropertyRates(input.aggregateMassPropertyRates) ||
    !finiteVector(input.bodyAngularVelocityBody) ||
    !finiteVector(input.nozzleExitPositionBodyReference) ||
    !finiteVector(input.nozzleExitPositionRateBodyReference) ||
    !finiteVector(input.exhaustVelocityRelativeToNozzleBody) ||
    !Number.isFinite(input.outgoingMassFlowRate) ||
    input.outgoingMassFlowRate < 0
  ) {
    return err(invalid(
      "Point-stream exhaust flux requires finite SI kinematics, a non-negative outward mass-flow rate, and valid aggregate mass-property rates.",
    ));
  }

  const aggregate = input.aggregateMassPropertyRates;
  if (
    aggregate.bodyFrame !== input.bodyFrame ||
    !sameInstant(aggregate.at, input.at)
  ) {
    return err(invalid(
      "Nozzle kinematics and aggregate mass properties must use exactly the same body frame, epoch, time standard, and instant.",
    ));
  }

  const exitPosition = Object.freeze({
    x: input.nozzleExitPositionBodyReference.x - aggregate.centerOfMass.x,
    y: input.nozzleExitPositionBodyReference.y - aggregate.centerOfMass.y,
    z: input.nozzleExitPositionBodyReference.z - aggregate.centerOfMass.z,
  });
  const exitPositionRate = Object.freeze({
    x: input.nozzleExitPositionRateBodyReference.x - aggregate.centerOfMassRateBody.x,
    y: input.nozzleExitPositionRateBodyReference.y - aggregate.centerOfMassRateBody.y,
    z: input.nozzleExitPositionRateBodyReference.z - aggregate.centerOfMassRateBody.z,
  });
  if (!finiteVector(exitPosition) || !finiteVector(exitPositionRate)) {
    return err(invalid(
      "Nozzle position relative to the moving vehicle centre of mass exceeds the finite Float64 range.",
    ));
  }

  const rotationalVelocityResult = crossProduct(
    input.bodyAngularVelocityBody,
    exitPosition,
  );
  if (!rotationalVelocityResult.ok) return err(rotationalVelocityResult.error);
  const rotationalVelocity = rotationalVelocityResult.value;
  const exhaustVelocityRelativeToCenterOfMass = Object.freeze({
    x: rotationalVelocity.x +
      exitPositionRate.x +
      input.exhaustVelocityRelativeToNozzleBody.x,
    y: rotationalVelocity.y +
      exitPositionRate.y +
      input.exhaustVelocityRelativeToNozzleBody.y,
    z: rotationalVelocity.z +
      exitPositionRate.z +
      input.exhaustVelocityRelativeToNozzleBody.z,
  });
  if (!finiteVector(exhaustVelocityRelativeToCenterOfMass)) {
    return err(invalid(
      "Exhaust velocity relative to the moving vehicle centre of mass is not finite.",
    ));
  }

  const specificAngularMomentumResult = crossProduct(
    exitPosition,
    exhaustVelocityRelativeToCenterOfMass,
  );
  if (!specificAngularMomentumResult.ok) {
    return err(specificAngularMomentumResult.error);
  }
  const specificAngularMomentum = specificAngularMomentumResult.value;
  const flow = input.outgoingMassFlowRate;
  const flux = Object.freeze({
    x: flow * specificAngularMomentum.x,
    y: flow * specificAngularMomentum.y,
    z: flow * specificAngularMomentum.z,
  });
  if (!finiteVector(flux)) {
    return err(invalid(
      "Point-stream angular-momentum flux exceeds the finite Float64 range.",
    ));
  }

  return ok(Object.freeze({
    modelVersion: POINT_STREAM_EXHAUST_ANGULAR_MOMENTUM_FLUX_MODEL_VERSION,
    bodyFrame: input.bodyFrame,
    at: freezeInstant(input.at),
    outgoingMassFlowRate: si.kilogramsPerSecond(flow),
    nozzleExitPositionFromVehicleCenterOfMassBody: Object.freeze({
      x: si.meters(exitPosition.x),
      y: si.meters(exitPosition.y),
      z: si.meters(exitPosition.z),
    }),
    exhaustVelocityRelativeToVehicleCenterOfMassBody: Object.freeze({
      x: si.metersPerSecond(exhaustVelocityRelativeToCenterOfMass.x),
      y: si.metersPerSecond(exhaustVelocityRelativeToCenterOfMass.y),
      z: si.metersPerSecond(exhaustVelocityRelativeToCenterOfMass.z),
    }),
    outgoingAngularMomentumFluxBody: Object.freeze({
      x: si.newtonMeters(flux.x),
      y: si.newtonMeters(flux.y),
      z: si.newtonMeters(flux.z),
    }),
  }));
}
