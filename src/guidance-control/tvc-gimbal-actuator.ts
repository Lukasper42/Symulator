import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  Radians,
  RadiansPerSecond,
  Result,
  Seconds,
} from "../foundation/index.js";

/** Two independent gimbal coordinates about vehicle-body pitch and yaw axes. */
export interface TvcGimbalAngles {
  readonly pitch: Radians;
  readonly yaw: Radians;
}

/** Symmetric per-axis limits for the bounded first-order actuator model. */
export interface TvcGimbalActuatorParameters {
  /** Maximum absolute deflection from the neutral nozzle axis, radians. */
  readonly maximumDeflection: Radians;
  /** Maximum absolute angular rate on either gimbal axis, rad/s. */
  readonly maximumRate: RadiansPerSecond;
  /** First-order response time constant, seconds. */
  readonly timeConstant: Seconds;
}

export interface TvcGimbalActuatorInput {
  /** Current actuator position supplied by the integrating vehicle model. */
  readonly actualAngles: TvcGimbalAngles;
  /** Requested actuator position; requests outside mechanical travel are invalid. */
  readonly commandedAngles: TvcGimbalAngles;
  readonly parameters: TvcGimbalActuatorParameters;
}

export interface TvcGimbalActuatorOutput {
  /** Time derivative of pitch gimbal position, rad/s. */
  readonly pitchRate: RadiansPerSecond;
  /** Time derivative of yaw gimbal position, rad/s. */
  readonly yawRate: RadiansPerSecond;
}

function invalid(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message,
  });
}

function isFiniteAngles(angles: TvcGimbalAngles): boolean {
  return angles !== null && typeof angles === "object" &&
    Number.isFinite(Number(angles.pitch)) &&
    Number.isFinite(Number(angles.yaw));
}

function rateForAxis(
  actual: number,
  command: number,
  maximumDeflection: number,
  maximumRate: number,
  timeConstant: number,
): number | null {
  const requestedRate = (command - actual) / timeConstant;
  if (!Number.isFinite(requestedRate)) return null;
  const boundedRate = Math.max(-maximumRate, Math.min(maximumRate, requestedRate));

  if (actual >= maximumDeflection && boundedRate > 0) return 0;
  if (actual <= -maximumDeflection && boundedRate < 0) return 0;
  return boundedRate;
}

/**
 * Evaluate a continuous, rate-limited first-order two-axis TVC actuator model.
 *
 * Each gimbal coordinate obeys:
 *   angleRate = clamp((command - angle) / timeConstant, -maximumRate, +maximumRate)
 *
 * At a mechanical travel stop, outward rate is zero and inward motion remains
 * possible. Current positions and commands must already lie within the stated
 * symmetric travel limits; invalid values are rejected, never silently clamped.
 *
 * Pitch and yaw are independent generalized coordinates. This function does
 * not define a nozzle rotation sequence, thrust-vector mapping, engine mount
 * geometry, actuator allocation, or vehicle-specific actuator parameters.
 * Those are required before coupling the actuator to six-DOF thrust dynamics.
 * Parameter values must come from the modeled vehicle's actuator data.
 */
function evaluateTvcGimbalActuatorRequest(
  input: TvcGimbalActuatorInput,
): Result<TvcGimbalActuatorOutput, DomainError> {
  if (
    input === null || typeof input !== "object" ||
    input.actualAngles === null || typeof input.actualAngles !== "object" ||
    input.commandedAngles === null || typeof input.commandedAngles !== "object" ||
    input.parameters === null || typeof input.parameters !== "object" ||
    !isFiniteAngles(input.actualAngles) ||
    !isFiniteAngles(input.commandedAngles)
  ) {
    return err(invalid("TVC actuator requires finite actual and commanded pitch/yaw angles and explicit parameters."));
  }

  const maximumDeflection = Number(input.parameters.maximumDeflection);
  const maximumRate = Number(input.parameters.maximumRate);
  const timeConstant = Number(input.parameters.timeConstant);
  const actualPitch = Number(input.actualAngles.pitch);
  const actualYaw = Number(input.actualAngles.yaw);
  const commandedPitch = Number(input.commandedAngles.pitch);
  const commandedYaw = Number(input.commandedAngles.yaw);

  if (
    ![maximumDeflection, maximumRate, timeConstant].every(Number.isFinite) ||
    maximumDeflection <= 0 || maximumRate <= 0 || timeConstant <= 0 ||
    Math.abs(actualPitch) > maximumDeflection ||
    Math.abs(actualYaw) > maximumDeflection ||
    Math.abs(commandedPitch) > maximumDeflection ||
    Math.abs(commandedYaw) > maximumDeflection
  ) {
    return err(invalid("TVC travel, rate and time constant must be positive finite SI values; actual and commanded angles must lie within mechanical travel."));
  }

  const pitchRate = rateForAxis(
    actualPitch, commandedPitch, maximumDeflection, maximumRate, timeConstant,
  );
  const yawRate = rateForAxis(
    actualYaw, commandedYaw, maximumDeflection, maximumRate, timeConstant,
  );
  if (pitchRate === null || yawRate === null) {
    return err(invalid("TVC actuator rate calculation exceeded the finite Float64 range."));
  }

  return ok(Object.freeze({
    pitchRate: si.radiansPerSecond(pitchRate),
    yawRate: si.radiansPerSecond(yawRate),
  }));
}


/**
 * Public boundary for the stateless TVC actuator derivative evaluator.
 *
 * Unexpected exceptions from JavaScript accessors or Proxy traps are returned
 * as validation.failed, retaining the original thrown value for diagnosis.
 */
export function evaluateTvcGimbalActuator(
  input: TvcGimbalActuatorInput,
): Result<TvcGimbalActuatorOutput, DomainError> {
  try {
    return evaluateTvcGimbalActuatorRequest(input);
  } catch (cause) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "TVC actuator request could not be inspected or evaluated.",
      cause,
    }));
  }
}
