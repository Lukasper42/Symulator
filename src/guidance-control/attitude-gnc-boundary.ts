import {
  compareTimeInstants,
  createTimeInstant,
  err,
  isValidEpoch,
  ok,
} from "../foundation/index.js";
import type {
  DomainError,
  ModelId,
  NewtonMeters,
  Radians,
  RadiansPerSecond,
  ReferenceFrameId,
  Result,
  TimeInstant,
  VehicleId,
} from "../foundation/index.js";
import type { InertiaTensor, UnitQuaternion, Vector3 } from "../mathematics/index.js";
import { evaluateAttitudeRegulationController } from "./attitude-regulation-controller.js";
import type { AttitudeRegulationControllerSettings } from "./attitude-regulation-controller.js";

/**
 * A fixed attitude target supplied by Guidance for an explicit validity
 * interval. The quaternion actively maps vehicle body components into the
 * declared inertial frame using the repository's scalar-last Hamilton
 * convention.
 */
export interface AttitudeGuidanceReference {
  readonly vehicleId: VehicleId;
  readonly bodyFrame: ReferenceFrameId;
  readonly inertialFrame: ReferenceFrameId;
  readonly guidanceModelId: ModelId;
  readonly guidanceModelVersion: string;
  readonly validFrom: TimeInstant;
  readonly validUntil: TimeInstant;
  readonly desiredAttitudeBodyToInertial: UnitQuaternion;
}

/**
 * Navigation quality is explicit. A degraded or invalid estimate is not
 * silently accepted by the attitude-control boundary.
 */
export type NavigationEstimateQuality =
  | Readonly<{ status: "valid" }>
  | Readonly<{ status: "degraded"; reason: string }>
  | Readonly<{ status: "invalid"; reason: string }>;

/**
 * Externally produced attitude/rate estimate at one simulation instant.
 * Angular velocity is relative to the inertial frame and expressed in body
 * axes. This contract does not claim to implement a navigation estimator.
 */
export interface AttitudeNavigationEstimate {
  readonly vehicleId: VehicleId;
  readonly bodyFrame: ReferenceFrameId;
  readonly inertialFrame: ReferenceFrameId;
  readonly estimatorModelId: ModelId;
  readonly estimatorModelVersion: string;
  readonly at: TimeInstant;
  readonly quality: NavigationEstimateQuality;
  readonly estimatedAttitudeBodyToInertial: UnitQuaternion;
  readonly estimatedAngularVelocityBody: Vector3<RadiansPerSecond>;
}

/** Inputs to one deterministic, time-tagged attitude-control evaluation. */
export interface AttitudeControlRequest {
  readonly guidance: AttitudeGuidanceReference;
  readonly navigation: AttitudeNavigationEstimate;
  readonly inertiaTensorBody: InertiaTensor;
  readonly settings: AttitudeRegulationControllerSettings;
  readonly controllerId: ModelId;
  readonly controllerVersion: string;
}

/**
 * An ideal body-moment request. It is not a nozzle-angle or actuator command.
 * The timestamp and source identities make the control handoff auditable.
 */
export interface AttitudeControlCommand {
  readonly vehicleId: VehicleId;
  readonly bodyFrame: ReferenceFrameId;
  readonly inertialFrame: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly controllerId: ModelId;
  readonly controllerVersion: string;
  readonly guidanceModelId: ModelId;
  readonly guidanceModelVersion: string;
  readonly estimatorModelId: ModelId;
  readonly estimatorModelVersion: string;
  readonly attitudeErrorRotationVectorBody: Vector3<Radians>;
  readonly unconstrainedMomentBody: Vector3<NewtonMeters>;
  readonly commandedMomentBody: Vector3<NewtonMeters>;
  readonly saturatedAxes: Readonly<{ x: boolean; y: boolean; z: boolean }>;
}

function invalid(
  message: string,
  code: "validation.failed" | "coordinate.frame-mismatch" = "validation.failed",
): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function isNonEmptyString(value: string): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function isTimeInstant(value: unknown): value is TimeInstant {
  if (typeof value !== "object" || value === null) return false;
  if (!("epoch" in value) || !("elapsed" in value)) return false;

  const epoch = value.epoch;
  if (
    typeof epoch !== "object" ||
    epoch === null ||
    !("iso8601" in epoch) ||
    !("standard" in epoch)
  ) return false;

  const iso8601 = epoch.iso8601;
  const standard = epoch.standard;
  const elapsed = value.elapsed;
  if (
    typeof iso8601 !== "string" ||
    (standard !== "UTC" && standard !== "TAI" && standard !== "TT" && standard !== "TDB") ||
    typeof elapsed !== "number" ||
    !Number.isFinite(elapsed) ||
    elapsed < 0
  ) return false;

  return isValidEpoch({ iso8601, standard });
}

function isFiniteAngularRate(value: Vector3<RadiansPerSecond>): boolean {
  return value !== null &&
    typeof value === "object" &&
    [value.x, value.y, value.z].every(Number.isFinite);
}

function isNavigationQuality(value: NavigationEstimateQuality): boolean {
  if (value === null || typeof value !== "object") return false;
  if (value.status === "valid") return true;
  if (value.status === "degraded" || value.status === "invalid") {
    return isNonEmptyString(value.reason);
  }
  return false;
}

/**
 * Validate and connect the attitude-specific Guidance, Navigation and Control
 * boundaries. All three roles remain separate: Guidance supplies a fixed
 * target, Navigation supplies a time-tagged estimate, and Control returns an
 * ideal body-frame moment. No estimator, trajectory generator, scheduler or
 * actuator mapping is performed here.
 *
 * The navigation estimate must be valid and sampled inside the guidance
 * validity interval. Vehicle identity, body/inertial frame identity and epoch
 * must match exactly; time standards are never converted implicitly.
 */
function evaluateAttitudeControlRequest(
  input: AttitudeControlRequest,
): Result<AttitudeControlCommand, DomainError> {
  if (
    input === null ||
    typeof input !== "object" ||
    input.guidance === null ||
    typeof input.guidance !== "object" ||
    input.navigation === null ||
    typeof input.navigation !== "object"
  ) {
    return err(invalid("Attitude control requires explicit guidance and navigation inputs."));
  }

  const guidance = input.guidance;
  const navigation = input.navigation;
  if (
    !isNonEmptyString(guidance.vehicleId) ||
    !isNonEmptyString(guidance.bodyFrame) ||
    !isNonEmptyString(guidance.inertialFrame) ||
    !isNonEmptyString(guidance.guidanceModelId) ||
    !isNonEmptyString(guidance.guidanceModelVersion) ||
    !isNonEmptyString(navigation.vehicleId) ||
    !isNonEmptyString(navigation.bodyFrame) ||
    !isNonEmptyString(navigation.inertialFrame) ||
    !isNonEmptyString(navigation.estimatorModelId) ||
    !isNonEmptyString(navigation.estimatorModelVersion) ||
    !isNonEmptyString(input.controllerId) ||
    !isNonEmptyString(input.controllerVersion)
  ) {
    return err(invalid("Attitude GNC identities and model versions must be non-empty strings."));
  }

  if (guidance.vehicleId !== navigation.vehicleId) {
    return err(invalid("Guidance and navigation must refer to the same vehicle."));
  }
  if (
    guidance.bodyFrame !== navigation.bodyFrame ||
    guidance.inertialFrame !== navigation.inertialFrame
  ) {
    return err(invalid(
      "Guidance and navigation body/inertial frame identities must match exactly.",
      "coordinate.frame-mismatch",
    ));
  }

  if (
    !isTimeInstant(guidance.validFrom) ||
    !isTimeInstant(guidance.validUntil) ||
    !isTimeInstant(navigation.at)
  ) {
    return err(invalid("Guidance validity bounds and navigation sample time must be valid TimeInstant values."));
  }

  const intervalOrder = compareTimeInstants(guidance.validFrom, guidance.validUntil);
  if (!intervalOrder.ok) return intervalOrder;
  if (intervalOrder.value > 0) {
    return err(invalid("Guidance validFrom must not be later than validUntil."));
  }

  const sampleAfterStart = compareTimeInstants(guidance.validFrom, navigation.at);
  if (!sampleAfterStart.ok) return sampleAfterStart;
  const sampleBeforeEnd = compareTimeInstants(navigation.at, guidance.validUntil);
  if (!sampleBeforeEnd.ok) return sampleBeforeEnd;
  if (sampleAfterStart.value > 0 || sampleBeforeEnd.value > 0) {
    return err(invalid("Navigation sample time lies outside the guidance validity interval."));
  }

  if (!isNavigationQuality(navigation.quality)) {
    return err(invalid("Navigation estimate quality must be an explicit valid, degraded, or invalid state."));
  }
  if (navigation.quality.status !== "valid") {
    return err(invalid(
      "Attitude control is inhibited because navigation quality is " +
        navigation.quality.status + ": " + navigation.quality.reason,
    ));
  }
  if (!isFiniteAngularRate(navigation.estimatedAngularVelocityBody)) {
    return err(invalid("Navigation body angular velocity must contain finite rad/s components."));
  }

  const regulation = evaluateAttitudeRegulationController({
    currentAttitudeBodyToInertial: navigation.estimatedAttitudeBodyToInertial,
    currentAngularVelocityBody: navigation.estimatedAngularVelocityBody,
    inertiaTensorBody: input.inertiaTensorBody,
    target: {
      desiredAttitudeBodyToInertial: guidance.desiredAttitudeBodyToInertial,
      settings: input.settings,
    },
  });
  if (!regulation.ok) return regulation;

  const sampleTime = createTimeInstant(
    navigation.at.epoch,
    Number(navigation.at.elapsed),
  );
  if (!sampleTime.ok) return sampleTime;

  return ok(Object.freeze({
    vehicleId: guidance.vehicleId,
    bodyFrame: guidance.bodyFrame,
    inertialFrame: guidance.inertialFrame,
    at: sampleTime.value,
    controllerId: input.controllerId,
    controllerVersion: input.controllerVersion,
    guidanceModelId: guidance.guidanceModelId,
    guidanceModelVersion: guidance.guidanceModelVersion,
    estimatorModelId: navigation.estimatorModelId,
    estimatorModelVersion: navigation.estimatorModelVersion,
    attitudeErrorRotationVectorBody: regulation.value.attitudeErrorRotationVectorBody,
    unconstrainedMomentBody: regulation.value.unconstrainedMomentBody,
    commandedMomentBody: regulation.value.commandedMomentBody,
    saturatedAxes: regulation.value.saturatedAxes,
  }));
}


/**
 * Public GNC handoff boundary. JavaScript callers may supply accessors or
 * proxies despite the TypeScript contract; an exception during inspection or
 * evaluation is returned with its original cause instead of escaping the
 * Result-based API.
 */
export function evaluateAttitudeControl(
  input: AttitudeControlRequest,
): Result<AttitudeControlCommand, DomainError> {
  try {
    return evaluateAttitudeControlRequest(input);
  } catch (cause) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Attitude GNC request could not be inspected or evaluated.",
      cause,
    }));
  }
}
