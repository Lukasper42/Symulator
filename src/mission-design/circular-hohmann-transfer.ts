import { err, ok, si } from "../foundation/index.js";
import type {
  CubicMetersPerSecondSquared,
  DomainError,
  Meters,
  MetersPerSecond,
  Result,
  Seconds,
  CelestialBodyId,
  ReferenceFrameId,
} from "../foundation/index.js";

export const CIRCULAR_HOHMANN_TRANSFER_MODEL_VERSION: "circular-hohmann-v1" = "circular-hohmann-v1";

export interface MissionDesignDataSourceReference {
  readonly id: string;
  readonly version: string;
  readonly uri: string;
}

export interface CircularHohmannTransferRequest {
  readonly primaryBody: CelestialBodyId;
  /** Caller-declared inertial frame in which both circular orbits are defined. */
  readonly inertialFrame: ReferenceFrameId;
  readonly gravitationalParameter: CubicMetersPerSecondSquared;
  readonly gravitationalParameterSource: MissionDesignDataSourceReference;
  /** Initial circular-orbit radius from the primary-body centre, metres. */
  readonly initialCircularOrbitRadius: Meters;
  /** Target circular-orbit radius from the same primary-body centre, metres. */
  readonly targetCircularOrbitRadius: Meters;
}

export type CircularHohmannTransferDirection = "outward" | "inward";

/**
 * Analytical two-impulse reference transfer between coplanar circular orbits.
 * Delta-v values are signed along the local prograde direction at each burn.
 */
export interface CircularHohmannTransfer {
  readonly modelVersion: typeof CIRCULAR_HOHMANN_TRANSFER_MODEL_VERSION;
  readonly primaryBody: CelestialBodyId;
  readonly inertialFrame: ReferenceFrameId;
  readonly gravitationalParameter: CubicMetersPerSecondSquared;
  readonly gravitationalParameterSource: MissionDesignDataSourceReference;
  readonly initialCircularOrbitRadius: Meters;
  readonly targetCircularOrbitRadius: Meters;
  readonly transferSemiMajorAxis: Meters;
  readonly initialCircularSpeed: MetersPerSecond;
  readonly departureTransferSpeed: MetersPerSecond;
  readonly targetCircularSpeed: MetersPerSecond;
  readonly arrivalTransferSpeed: MetersPerSecond;
  /** Signed tangential impulse at departure; positive is prograde. */
  readonly departureDeltaV: MetersPerSecond;
  /** Signed tangential impulse at arrival; positive is prograde. */
  readonly arrivalDeltaV: MetersPerSecond;
  readonly departureDeltaVMagnitude: MetersPerSecond;
  readonly arrivalDeltaVMagnitude: MetersPerSecond;
  readonly totalDeltaVMagnitude: MetersPerSecond;
  readonly transferTime: Seconds;
  readonly direction: CircularHohmannTransferDirection;
  readonly assumptions: {
    readonly orbitGeometry: "coplanar-circular";
    readonly gravity: "single-primary-point-mass";
    readonly maneuver: "two-instantaneous-tangential-impulses";
    readonly perturbations: "excluded";
    readonly uncertainty: "not-propagated";
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function invalid(message: string): DomainError {
  return Object.freeze({ name: "DomainError", code: "validation.failed", message });
}

function propertyAccessFailure(cause: unknown): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message: "Request and provenance properties must be readable without throwing.",
    cause,
  });
}

/**
 * Compute an ideal Hohmann transfer from one circular radius to another.
 *
 * The caller is responsible for ensuring that the gravitational-parameter
 * source belongs to primaryBody and that inertialFrame is physically inertial.
 * This function does not propagate a Cartesian trajectory or infer a launch
 * epoch, orbit phase, vehicle capability, or uncertainty.
 */
export function computeCircularHohmannTransfer(
  request: CircularHohmannTransferRequest,
): Result<CircularHohmannTransfer, DomainError> {
  const candidate: unknown = request;
  let captured: {
    readonly primaryBody: CelestialBodyId;
    readonly inertialFrame: ReferenceFrameId;
    readonly gravitationalParameter: unknown;
    readonly sourceRecord: Record<string, unknown> | undefined;
    readonly sourceId: unknown;
    readonly sourceVersion: unknown;
    readonly sourceUri: unknown;
    readonly initialRadius: unknown;
    readonly targetRadius: unknown;
  };

  try {
    if (!isRecord(candidate)) {
      return err(invalid("A Hohmann transfer request must be a non-null object."));
    }

    const primaryBody = request.primaryBody;
    const inertialFrame = request.inertialFrame;
    const gravitationalParameter = candidate["gravitationalParameter"];
    const sourceCandidate = candidate["gravitationalParameterSource"];
    const sourceRecord = isRecord(sourceCandidate) ? sourceCandidate : undefined;
    const initialRadius = candidate["initialCircularOrbitRadius"];
    const targetRadius = candidate["targetCircularOrbitRadius"];

    captured = {
      primaryBody,
      inertialFrame,
      gravitationalParameter,
      sourceRecord,
      sourceId: sourceRecord?.["id"],
      sourceVersion: sourceRecord?.["version"],
      sourceUri: sourceRecord?.["uri"],
      initialRadius,
      targetRadius,
    };
  } catch (cause) {
    return err(propertyAccessFailure(cause));
  }

  const {
    primaryBody,
    inertialFrame,
    gravitationalParameter,
    sourceRecord,
    sourceId,
    sourceVersion,
    sourceUri,
    initialRadius,
    targetRadius,
  } = captured;

  if (
    !isNonEmptyString(primaryBody) ||
    !isNonEmptyString(inertialFrame) ||
    typeof gravitationalParameter !== "number" ||
    !Number.isFinite(gravitationalParameter) ||
    gravitationalParameter <= 0 ||
    sourceRecord === undefined ||
    typeof initialRadius !== "number" ||
    !Number.isFinite(initialRadius) ||
    initialRadius <= 0 ||
    typeof targetRadius !== "number" ||
    !Number.isFinite(targetRadius) ||
    targetRadius <= 0
  ) {
    return err(invalid(
      "The request requires primary-body and inertial-frame IDs, a positive finite gravitational parameter, and positive finite SI orbit radii.",
    ));
  }

  if (
    !isNonEmptyString(sourceId) ||
    !isNonEmptyString(sourceVersion) ||
    !isNonEmptyString(sourceUri)
  ) {
    return err(invalid(
      "The gravitational-parameter source requires non-empty ID, version, and URI fields.",
    ));
  }

  if (initialRadius === targetRadius) {
    return err(invalid("Initial and target circular radii are equal; no transfer is required."));
  }

  // Halving before addition avoids overflow for two large, finite radii.
  const semiMajorAxis = initialRadius / 2 + targetRadius / 2;
  if (
    !Number.isFinite(semiMajorAxis) ||
    semiMajorAxis <= 0 ||
    semiMajorAxis <= Math.min(initialRadius, targetRadius) ||
    semiMajorAxis >= Math.max(initialRadius, targetRadius)
  ) {
    return err(invalid("The transfer semi-major axis is not representable at Float64 precision for these radii."));
  }

  // Taking square roots before division avoids underflow in mu / r when
  // the resulting circular speed is still representable as a Float64 value.
  const squareRootMu = Math.sqrt(gravitationalParameter);
  const initialCircularSpeed = squareRootMu / Math.sqrt(initialRadius);
  const targetCircularSpeed = squareRootMu / Math.sqrt(targetRadius);
  if (
    !Number.isFinite(initialCircularSpeed) ||
    initialCircularSpeed <= 0 ||
    !Number.isFinite(targetCircularSpeed) ||
    targetCircularSpeed <= 0
  ) {
    return err(invalid("Circular-orbit speed is outside the positive finite Float64 range."));
  }

  // At each transfer apsis, vis-viva reduces to the opposite circular
  // radius divided by the transfer semi-major axis. This avoids cancellation
  // in the equivalent expression 2 - r / a for nearly equal orbit radii.
  const departureFactor = targetRadius / semiMajorAxis;
  const arrivalFactor = initialRadius / semiMajorAxis;
  if (
    !Number.isFinite(departureFactor) ||
    departureFactor <= 0 ||
    !Number.isFinite(arrivalFactor) ||
    arrivalFactor <= 0
  ) {
    return err(invalid("The transfer ellipse is not representable for the supplied orbit radii."));
  }

  const departureTransferSpeed = initialCircularSpeed * Math.sqrt(departureFactor);
  const arrivalTransferSpeed = targetCircularSpeed * Math.sqrt(arrivalFactor);

  // Rationalize sqrt(x) - 1 as (x - 1) / (sqrt(x) + 1). The direct
  // transfer-speed subtraction can round a small, representable impulse to 0.
  const signedRelativeRadiusDifference =
    (targetRadius - initialRadius) / semiMajorAxis / 2;
  const departureDeltaV =
    initialCircularSpeed * signedRelativeRadiusDifference /
    (Math.sqrt(departureFactor) + 1);
  const arrivalDeltaV =
    targetCircularSpeed * signedRelativeRadiusDifference /
    (Math.sqrt(arrivalFactor) + 1);
  const direction: CircularHohmannTransferDirection =
    targetRadius > initialRadius ? "outward" : "inward";
  const directionSign = direction === "outward" ? 1 : -1;

  if (
    ![
      initialCircularSpeed,
      targetCircularSpeed,
      departureTransferSpeed,
      arrivalTransferSpeed,
      departureDeltaV,
      arrivalDeltaV,
    ].every(Number.isFinite) ||
    departureTransferSpeed <= 0 ||
    arrivalTransferSpeed <= 0 ||
    departureDeltaV * directionSign <= 0 ||
    arrivalDeltaV * directionSign <= 0
  ) {
    return err(invalid(
      "The transfer speeds or impulse differences are not resolvable as finite Float64 values for these inputs.",
    ));
  }

  const departureDeltaVMagnitude = Math.abs(departureDeltaV);
  const arrivalDeltaVMagnitude = Math.abs(arrivalDeltaV);
  const totalDeltaVMagnitude = departureDeltaVMagnitude + arrivalDeltaVMagnitude;
  const semiMajorAxisRoot = Math.sqrt(semiMajorAxis);
  // Evaluate pi * a^(3/2) / sqrt(mu) without forming a / mu. For a >= 1 m,
  // both remaining factors are >= 1, so overflow in a / sqrt(mu) is final.
  // For a < 1 m, multiply pi * a first; this avoids overflowing the ratio
  // while retaining a representable result when the direct ratio underflows.
  const transferTimeSeconds = semiMajorAxis >= 1
    ? (semiMajorAxis / squareRootMu) * semiMajorAxisRoot * Math.PI
    : (Math.PI * semiMajorAxis / squareRootMu) * semiMajorAxisRoot;
  if (
    !Number.isFinite(totalDeltaVMagnitude) ||
    totalDeltaVMagnitude <= 0 ||
    !Number.isFinite(transferTimeSeconds) ||
    transferTimeSeconds <= 0
  ) {
    return err(invalid("Total delta-v or transfer time is outside the positive finite Float64 range."));
  }

  const source: MissionDesignDataSourceReference = Object.freeze({
    id: sourceId,
    version: sourceVersion,
    uri: sourceUri,
  });
  const assumptions: CircularHohmannTransfer["assumptions"] = Object.freeze({
    orbitGeometry: "coplanar-circular",
    gravity: "single-primary-point-mass",
    maneuver: "two-instantaneous-tangential-impulses",
    perturbations: "excluded",
    uncertainty: "not-propagated",
  });

  return ok(Object.freeze({
    modelVersion: CIRCULAR_HOHMANN_TRANSFER_MODEL_VERSION,
    primaryBody,
    inertialFrame,
    gravitationalParameter: si.cubicMetersPerSecondSquared(gravitationalParameter),
    gravitationalParameterSource: source,
    initialCircularOrbitRadius: si.meters(initialRadius),
    targetCircularOrbitRadius: si.meters(targetRadius),
    transferSemiMajorAxis: si.meters(semiMajorAxis),
    initialCircularSpeed: si.metersPerSecond(initialCircularSpeed),
    departureTransferSpeed: si.metersPerSecond(departureTransferSpeed),
    targetCircularSpeed: si.metersPerSecond(targetCircularSpeed),
    arrivalTransferSpeed: si.metersPerSecond(arrivalTransferSpeed),
    departureDeltaV: si.metersPerSecond(departureDeltaV),
    arrivalDeltaV: si.metersPerSecond(arrivalDeltaV),
    departureDeltaVMagnitude: si.metersPerSecond(departureDeltaVMagnitude),
    arrivalDeltaVMagnitude: si.metersPerSecond(arrivalDeltaVMagnitude),
    totalDeltaVMagnitude: si.metersPerSecond(totalDeltaVMagnitude),
    transferTime: si.seconds(transferTimeSeconds),
    direction,
    assumptions,
  }));
}
