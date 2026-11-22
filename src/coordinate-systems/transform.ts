import type { ReferenceFrameId } from "../foundation/index.js";
import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type { Meters, RadiansPerSecond } from "../foundation/index.js";
import type { UnitQuaternion, Vector3 } from "../mathematics/index.js";

/**
 * A transform mapping coordinates expressed in the source frame into
 * coordinates expressed in the destination frame:
 *
 *   p_to = R(q_to_from) * p_from + translation_to_from
 *
 * The quaternion is an active, right-handed, scalar-last Hamilton rotation.
 * Translation is the source origin expressed in destination-frame metres.
 * When present, angularVelocity is the angular velocity of the source frame
 * relative to the destination frame, expressed in destination-frame rad/s.
 *
 * This contract does not contain the linear velocity of the source origin;
 * therefore it is sufficient for positions and directions, not a complete
 * moving-frame velocity transformation.
 */
export interface RigidTransform {
  readonly from: ReferenceFrameId;
  readonly to: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly translation: Vector3<Meters>;
  readonly rotation: UnitQuaternion;
  readonly angularVelocity?: Vector3<RadiansPerSecond>;
}

export interface CoordinateTransformQuery {
  readonly from: ReferenceFrameId;
  readonly to: ReferenceFrameId;
  readonly at: TimeInstant;
}

/**
 * Port for deterministic or data-backed coordinate transformations. It is
 * intentionally independent of rendering and of any specific ephemeris.
 */
export interface CoordinateTransformProvider {
  resolve(query: CoordinateTransformQuery): Promise<Result<RigidTransform, DomainError>>;
}
