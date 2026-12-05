import type {
  Meters,
  MetersPerSecond,
  RadiansPerSecond,
  ReferenceFrameId,
  DomainError,
  Result,
  TimeInstant,
} from "../foundation/index.js";
import type { UnitQuaternion, Vector3 } from "../mathematics/index.js";

/**
 * A transform mapping coordinates expressed in the source frame into
 * coordinates expressed in the destination frame:
 *
 *   p_to = R(q_to_from) * p_from + translation_to_from
 *
 * The quaternion is an active, right-handed, scalar-last Hamilton rotation.
 * Translation is the source origin expressed in destination-frame metres.
 * angularVelocity is the source frame's angular velocity relative to the
 * destination frame, expressed in destination-frame rad/s.
 * originVelocity is the source origin's velocity relative to the destination,
 * expressed in destination-frame m/s. If provided, angularVelocity must also
 * be provided (zero is explicit, absence means unknown).
 */
export interface RigidTransform {
  readonly from: ReferenceFrameId;
  readonly to: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly translation: Vector3<Meters>;
  readonly rotation: UnitQuaternion;
  readonly angularVelocity?: Vector3<RadiansPerSecond>;
  readonly originVelocity?: Vector3<MetersPerSecond>;
}

export interface CoordinateTransformQuery {
  readonly from: ReferenceFrameId;
  readonly to: ReferenceFrameId;
  readonly at: TimeInstant;
}

/** Port for deterministic or data-backed coordinate transformations. */
export interface CoordinateTransformProvider {
  resolve(query: CoordinateTransformQuery): Promise<Result<RigidTransform, DomainError>>;
}
