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
  readonly position: Vector3<Meters>;
}

export interface GravitationalAcceleration {
  readonly referenceFrame: ReferenceFrameId;
  readonly acceleration: Vector3<MetersPerSecondSquared>;
}

/** Contract for future point-mass, harmonic, or ephemeris-backed gravity models. */
export interface GravityModel {
  readonly id: ModelId;
  evaluate(query: GravityQuery): Promise<Result<GravitationalAcceleration, DomainError>>;
}
