import { err, ok, si } from "../foundation/index.js";
import type {
  CelestialBodyId,
  CubicMetersPerSecondSquared,
  DomainError,
  Meters,
  MetersPerSecondSquared,
  ModelId,
  Result,
} from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";
import type { GravitationalAcceleration, GravityQuery } from "./contracts.js";

export interface PointMassGravityConfiguration {
  readonly id: ModelId;
  readonly version: string;
  readonly primaryBody: CelestialBodyId;
  readonly gravitationalParameter: CubicMetersPerSecondSquared;
  /** Reject evaluation at or below this explicitly selected radius, in metres. */
  readonly minimumRadius: Meters;
}

export interface PointMassGravityModel {
  readonly id: ModelId;
  readonly version: string;
  readonly primaryBody: CelestialBodyId;
  readonly gravitationalParameter: CubicMetersPerSecondSquared;
  readonly minimumRadius: Meters;
  evaluate(query: GravityQuery): Result<GravitationalAcceleration, DomainError>;
}

function gravityError(
  code: "validation.failed" | "model.incompatible" | "gravity.singular-position",
  message: string,
): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

/** Create a versioned Newtonian point-mass model with an explicit singularity/body-radius guard. */
export function createPointMassGravityModel(
  configuration: PointMassGravityConfiguration,
): Result<PointMassGravityModel, DomainError> {
  const mu = Number(configuration.gravitationalParameter);
  const minimumRadius = Number(configuration.minimumRadius);
  if (
    typeof configuration.id !== "string" || configuration.id.length === 0 ||
    typeof configuration.version !== "string" || configuration.version.length === 0 ||
    typeof configuration.primaryBody !== "string" || configuration.primaryBody.length === 0 ||
    !Number.isFinite(mu) || mu <= 0 ||
    !Number.isFinite(minimumRadius) || minimumRadius <= 0
  ) {
    return err(gravityError("validation.failed", "Point-mass gravity requires stable IDs, a positive finite gravitational parameter, and a positive minimum radius."));
  }

  const model: PointMassGravityModel = {
    id: configuration.id,
    version: configuration.version,
    primaryBody: configuration.primaryBody,
    gravitationalParameter: si.cubicMetersPerSecondSquared(mu),
    minimumRadius: si.meters(minimumRadius),
    evaluate(query) {
      if (query.primaryBody !== configuration.primaryBody) {
        return err(gravityError("model.incompatible", "Gravity query primary body does not match the point-mass model."));
      }
      const position = query.position;
      const radius = Math.hypot(position.x, position.y, position.z);
      if (![position.x, position.y, position.z, radius].every(Number.isFinite)) {
        return err(gravityError("validation.failed", "Gravity position must contain finite SI coordinates."));
      }
      if (radius < minimumRadius) {
        return err(gravityError("gravity.singular-position", "Point-mass gravity is restricted to radii at or above the configured minimum radius."));
      }

      const factor = -mu / radius / radius / radius;
      const acceleration = Object.freeze({
        x: si.metersPerSecondSquared(position.x * factor),
        y: si.metersPerSecondSquared(position.y * factor),
        z: si.metersPerSecondSquared(position.z * factor),
      }) as Vector3<MetersPerSecondSquared>;
      if (![acceleration.x, acceleration.y, acceleration.z].every(Number.isFinite)) {
        return err(gravityError("validation.failed", "Point-mass gravity produced a non-finite acceleration."));
      }
      return ok(Object.freeze({
        referenceFrame: query.referenceFrame,
        acceleration,
      }));
    },
  };
  return ok(Object.freeze(model));
}
