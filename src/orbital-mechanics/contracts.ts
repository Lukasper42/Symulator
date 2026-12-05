import type {
  CelestialBodyId,
  ModelId,
  ReferenceFrameId,
} from "../foundation/index.js";
import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type { Meters, MetersPerSecondSquared } from "../foundation/index.js";
import type { CartesianStateVector, Vector3 } from "../mathematics/index.js";

/** State used by orbital-mechanics providers, with no propagation behavior. */
export interface OrbitalState {
  readonly at: TimeInstant;
  readonly primaryBody: CelestialBodyId;
  readonly referenceFrame: ReferenceFrameId;
  readonly state: CartesianStateVector;
}

export interface GravityQuery {
  readonly at: TimeInstant;
  readonly primaryBody: CelestialBodyId;
  readonly referenceFrame: ReferenceFrameId;
  /** Position relative to the primary body's centre, expressed in referenceFrame. */
  readonly position: Vector3<Meters>;
}

export interface GravitationalAcceleration {
  readonly referenceFrame: ReferenceFrameId;
  readonly acceleration: Vector3<MetersPerSecondSquared>;
}

/** Contract for point-mass, harmonic, or ephemeris-backed gravity providers. */
export interface GravityModel {
  readonly id: ModelId;
  readonly version: string;
  evaluate(
    query: GravityQuery,
  ): Result<GravitationalAcceleration, DomainError> |
    Promise<Result<GravitationalAcceleration, DomainError>>;
}
