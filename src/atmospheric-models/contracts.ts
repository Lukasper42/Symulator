import type { ReferenceFrameId, ModelId } from "../foundation/index.js";
import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type {
  Kelvin,
  KilogramsPerCubicMeter,
  Meters,
  MetersPerSecond,
  Pascals,
} from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";

/**
 * Atmosphere requests remain frame-explicit so a model never silently assumes
 * a geodetic, Earth-fixed, or local tangent convention.
 */
export interface AtmosphereQuery {
  readonly at: TimeInstant;
  readonly position: Vector3<Meters>;
  readonly referenceFrame: ReferenceFrameId;
}

export interface AtmosphericState {
  readonly referenceFrame: ReferenceFrameId;
  readonly density: KilogramsPerCubicMeter;
  readonly pressure: Pascals;
  readonly temperature: Kelvin;
  readonly windVelocity: Vector3<MetersPerSecond>;
  readonly speedOfSound?: MetersPerSecond;
}

/** Contract for a future analytical, tabular, or externally sourced atmosphere. */
export interface AtmosphereModel {
  readonly id: ModelId;
  sample(query: AtmosphereQuery): Promise<Result<AtmosphericState, DomainError>>;
}
