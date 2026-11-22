import {
  addVectors,
  conjugateQuaternion,
  crossProduct,
  multiplyQuaternions,
  normalizeQuaternion,
  rotateVectorByQuaternion,
  scaleVector,
  vector3,
} from "../mathematics/index.js";
import {
  compareTimeInstants,
  isValidEpoch,
  ok,
  err,
  si,
} from "../foundation/index.js";
import type {
  DomainError,
  Meters,
  MetersPerSecond,
  RadiansPerSecond,
  ReferenceFrameId,
  Result,
  TimeInstant,
} from "../foundation/index.js";
import type { UnitQuaternion, Vector3 } from "../mathematics/index.js";
import type { RigidTransform } from "./transform.js";

function transformError(
  code: "coordinate.frame-mismatch" | "coordinate.epoch-mismatch" | "coordinate.transform-invalid",
  message: string,
): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function sameInstant(left: TimeInstant, right: TimeInstant): boolean {
  const comparison = compareTimeInstants(left, right);
  return comparison.ok && comparison.value === 0;
}

function finiteVector(vector: Vector3<number>): boolean {
  return [vector.x, vector.y, vector.z].every(Number.isFinite);
}

function velocityVector(x: number, y: number, z: number): Result<Vector3<MetersPerSecond>, DomainError> {
  return vector3(si.metersPerSecond(x), si.metersPerSecond(y), si.metersPerSecond(z));
}

/**
 * Validate, normalize, clone, and freeze a rigid/kinematic transform.
 * p_to = R(q_to_from) * p_from + translation_to_from.
 */
export function createRigidTransform(
  from: ReferenceFrameId,
  to: ReferenceFrameId,
  at: TimeInstant,
  translation: Vector3<Meters>,
  rotation: UnitQuaternion,
  angularVelocity?: Vector3<RadiansPerSecond>,
  originVelocity?: Vector3<MetersPerSecond>,
): Result<RigidTransform, DomainError> {
  if (
    typeof from !== "string" || from.trim().length === 0 ||
    typeof to !== "string" || to.trim().length === 0
  ) {
    return err(transformError("coordinate.transform-invalid", "Rigid transform requires non-empty source and destination frame IDs."));
  }
  if (
    !isValidEpoch(at.epoch) ||
    !Number.isFinite(at.elapsed) ||
    at.elapsed < 0 ||
    !finiteVector(translation) ||
    (angularVelocity !== undefined && !finiteVector(angularVelocity)) ||
    (originVelocity !== undefined && !finiteVector(originVelocity)) ||
    (originVelocity !== undefined && angularVelocity === undefined)
  ) {
    return err(transformError(
      "coordinate.transform-invalid",
      "Transform time, translation, and optional rates must be finite; source-origin velocity requires an explicit angular velocity (zero when stationary).",
    ));
  }

  const normalized = normalizeQuaternion(rotation);
  if (!normalized.ok) {
    return err(transformError("coordinate.transform-invalid", "Rigid transform rotation must be a finite non-zero quaternion."));
  }

  return ok(Object.freeze({
    from,
    to,
    at: Object.freeze({ epoch: Object.freeze({ ...at.epoch }), elapsed: at.elapsed }),
    translation: Object.freeze({ ...translation }),
    rotation: normalized.value,
    ...(angularVelocity === undefined ? {} : { angularVelocity: Object.freeze({ ...angularVelocity }) }),
    ...(originVelocity === undefined ? {} : { originVelocity: Object.freeze({ ...originVelocity }) }),
  }));
}

/** Apply p_to = R_to_from p_from + translation_to_from. */
export function transformPosition(
  transform: RigidTransform,
  positionInSource: Vector3<Meters>,
): Result<Vector3<Meters>, DomainError> {
  const rotated = rotateVectorByQuaternion(transform.rotation, positionInSource);
  if (!rotated.ok) return rotated;
  return addVectors(rotated.value, transform.translation);
}

/** Rotate a free direction/vector without applying the transform translation. */
export function transformDirection<Component extends number>(
  transform: RigidTransform,
  directionInSource: Vector3<Component>,
): Result<Vector3<Component>, DomainError> {
  return rotateVectorByQuaternion(transform.rotation, directionInSource);
}

/**
 * Transform coordinate velocity, not inertial velocity:
 * v_to = R v_from + v_origin + omega_source/to x (R r_from).
 * The source-origin linear and angular velocities must both be explicitly known.
 */
export function transformVelocity(
  transform: RigidTransform,
  positionInSource: Vector3<Meters>,
  velocityInSource: Vector3<MetersPerSecond>,
): Result<Vector3<MetersPerSecond>, DomainError> {
  if (transform.originVelocity === undefined || transform.angularVelocity === undefined) {
    return err(transformError(
      "coordinate.transform-invalid",
      "A complete coordinate-velocity transform requires explicit source-origin and angular velocities; use zero vectors for known stationary rates.",
    ));
  }
  if (!finiteVector(positionInSource) || !finiteVector(velocityInSource)) {
    return err(transformError("coordinate.transform-invalid", "Position and velocity components must be finite."));
  }
  const rotatedPosition = rotateVectorByQuaternion(transform.rotation, positionInSource);
  if (!rotatedPosition.ok) return rotatedPosition;
  const rotatedVelocity = rotateVectorByQuaternion(transform.rotation, velocityInSource);
  if (!rotatedVelocity.ok) return rotatedVelocity;
  const rotationalVelocity = crossProduct(transform.angularVelocity, rotatedPosition.value);
  if (!rotationalVelocity.ok) return rotationalVelocity;
  const rotationalAsVelocity = velocityVector(
    rotationalVelocity.value.x,
    rotationalVelocity.value.y,
    rotationalVelocity.value.z,
  );
  if (!rotationalAsVelocity.ok) return rotationalAsVelocity;
  const withOrigin = addVectors(rotatedVelocity.value, transform.originVelocity);
  if (!withOrigin.ok) return withOrigin;
  return addVectors(withOrigin.value, rotationalAsVelocity.value);
}

/** Invert a rigid/kinematic transform without changing its evaluation instant. */
export function invertRigidTransform(transform: RigidTransform): Result<RigidTransform, DomainError> {
  const inverseRotation = conjugateQuaternion(transform.rotation);
  const translated = rotateVectorByQuaternion(inverseRotation, transform.translation);
  if (!translated.ok) return translated;
  const inverseTranslation = scaleVector(translated.value, -1);
  if (!inverseTranslation.ok) return inverseTranslation;

  let inverseAngularVelocity: Vector3<RadiansPerSecond> | undefined;
  if (transform.angularVelocity !== undefined) {
    const rotatedRate = rotateVectorByQuaternion(inverseRotation, transform.angularVelocity);
    if (!rotatedRate.ok) return rotatedRate;
    const negatedRate = scaleVector(rotatedRate.value, -1);
    if (!negatedRate.ok) return negatedRate;
    inverseAngularVelocity = negatedRate.value;
  }

  let inverseOriginVelocity: Vector3<MetersPerSecond> | undefined;
  if (transform.originVelocity !== undefined) {
    if (inverseAngularVelocity === undefined) {
      return err(transformError("coordinate.transform-invalid", "Cannot invert origin velocity without the angular velocity."));
    }
    const rotatedOriginRate = rotateVectorByQuaternion(inverseRotation, transform.originVelocity);
    if (!rotatedOriginRate.ok) return rotatedOriginRate;
    const negatedOriginRate = scaleVector(rotatedOriginRate.value, -1);
    if (!negatedOriginRate.ok) return negatedOriginRate;
    const transportTerm = crossProduct(inverseAngularVelocity, inverseTranslation.value);
    if (!transportTerm.ok) return transportTerm;
    const transportAsVelocity = velocityVector(
      transportTerm.value.x,
      transportTerm.value.y,
      transportTerm.value.z,
    );
    if (!transportAsVelocity.ok) return transportAsVelocity;
    const combined = addVectors(negatedOriginRate.value, transportAsVelocity.value);
    if (!combined.ok) return combined;
    inverseOriginVelocity = combined.value;
  }

  return createRigidTransform(
    transform.to,
    transform.from,
    transform.at,
    inverseTranslation.value,
    inverseRotation,
    inverseAngularVelocity,
    inverseOriginVelocity,
  );
}

/**
 * Compose source->middle followed by middle->destination. Both transforms
 * must be evaluated at the same instant. Optional rates are never silently
 * fabricated or dropped.
 */
export function composeRigidTransforms(
  sourceToMiddle: RigidTransform,
  middleToDestination: RigidTransform,
): Result<RigidTransform, DomainError> {
  if (sourceToMiddle.to !== middleToDestination.from) {
    return err(transformError(
      "coordinate.frame-mismatch",
      "Rigid transforms can be composed only when the first destination equals the second source frame.",
    ));
  }
  if (!sameInstant(sourceToMiddle.at, middleToDestination.at)) {
    return err(transformError(
      "coordinate.epoch-mismatch",
      "Rigid transforms can be composed only at the same exact epoch and elapsed instant.",
    ));
  }
  if (
    (sourceToMiddle.angularVelocity === undefined) !== (middleToDestination.angularVelocity === undefined) ||
    (sourceToMiddle.originVelocity === undefined) !== (middleToDestination.originVelocity === undefined)
  ) {
    return err(transformError(
      "coordinate.transform-invalid",
      "Both composed transforms must either provide a given kinematic rate or omit it.",
    ));
  }
  if (sourceToMiddle.originVelocity !== undefined && middleToDestination.angularVelocity === undefined) {
    return err(transformError(
      "coordinate.transform-invalid",
      "Composing moving origins requires the second transform's angular velocity for the rotating-offset transport term.",
    ));
  }

  const rotation = multiplyQuaternions(middleToDestination.rotation, sourceToMiddle.rotation);
  if (!rotation.ok) return rotation;

  const rotatedTranslation = rotateVectorByQuaternion(middleToDestination.rotation, sourceToMiddle.translation);
  if (!rotatedTranslation.ok) return rotatedTranslation;
  const translation = addVectors(rotatedTranslation.value, middleToDestination.translation);
  if (!translation.ok) return translation;

  let angularVelocity: Vector3<RadiansPerSecond> | undefined;
  if (sourceToMiddle.angularVelocity !== undefined && middleToDestination.angularVelocity !== undefined) {
    const rotatedRate = rotateVectorByQuaternion(middleToDestination.rotation, sourceToMiddle.angularVelocity);
    if (!rotatedRate.ok) return rotatedRate;
    const combinedRate = addVectors(rotatedRate.value, middleToDestination.angularVelocity);
    if (!combinedRate.ok) return combinedRate;
    angularVelocity = combinedRate.value;
  }

  let originVelocity: Vector3<MetersPerSecond> | undefined;
  if (sourceToMiddle.originVelocity !== undefined && middleToDestination.originVelocity !== undefined) {
    const rotatedOriginRate = rotateVectorByQuaternion(middleToDestination.rotation, sourceToMiddle.originVelocity);
    if (!rotatedOriginRate.ok) return rotatedOriginRate;
    const transport = crossProduct(middleToDestination.angularVelocity!, rotatedTranslation.value);
    if (!transport.ok) return transport;
    const transportAsVelocity = velocityVector(transport.value.x, transport.value.y, transport.value.z);
    if (!transportAsVelocity.ok) return transportAsVelocity;
    const firstSum = addVectors(rotatedOriginRate.value, middleToDestination.originVelocity);
    if (!firstSum.ok) return firstSum;
    const finalSum = addVectors(firstSum.value, transportAsVelocity.value);
    if (!finalSum.ok) return finalSum;
    originVelocity = finalSum.value;
  }

  return createRigidTransform(
    sourceToMiddle.from,
    middleToDestination.to,
    sourceToMiddle.at,
    translation.value,
    rotation.value,
    angularVelocity,
    originVelocity,
  );
}
