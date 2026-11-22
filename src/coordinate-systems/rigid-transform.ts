import {
  addVectors,
  conjugateQuaternion,
  multiplyQuaternions,
  normalizeQuaternion,
  rotateVectorByQuaternion,
  scaleVector,
} from "../mathematics/index.js";
import {
  compareTimeInstants,
  isValidEpoch,
  ok,
  err,
} from "../foundation/index.js";
import type {
  DomainError,
  Meters,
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

/**
 * Validate, normalize, clone, and freeze a rigid transform. Convention:
 * p_to = R(q_to_from) * p_from + translation_to_from. Translation is the
 * source origin expressed in destination-frame metres. q_to_from is an active
 * right-handed source-component to destination-component rotation.
 */
export function createRigidTransform(
  from: ReferenceFrameId,
  to: ReferenceFrameId,
  at: TimeInstant,
  translation: Vector3<Meters>,
  rotation: UnitQuaternion,
  angularVelocity?: Vector3<RadiansPerSecond>,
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
    (angularVelocity !== undefined && !finiteVector(angularVelocity))
  ) {
    return err(transformError("coordinate.transform-invalid", "Rigid transform time and translation/angular-rate components must be valid finite values."));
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
  }));
}

/** Apply p_to = R_to_from p_from + translation_to_from. */
export function transformPosition(
  transform: RigidTransform,
  positionInSource: Vector3<Meters>,
): Result<Vector3<Meters>, DomainError> {
  const rotated = rotateVectorByQuaternion(transform.rotation, positionInSource);
  if (!rotated.ok) {
    return rotated;
  }
  return addVectors(rotated.value, transform.translation);
}

/** Rotate a free direction/vector without applying the transform translation. */
export function transformDirection<Component extends number>(
  transform: RigidTransform,
  directionInSource: Vector3<Component>,
): Result<Vector3<Component>, DomainError> {
  return rotateVectorByQuaternion(transform.rotation, directionInSource);
}

/** Invert a rigid transform without changing its explicit evaluation instant. */
export function invertRigidTransform(
  transform: RigidTransform,
): Result<RigidTransform, DomainError> {
  const inverseRotation = conjugateQuaternion(transform.rotation);
  const translated = rotateVectorByQuaternion(inverseRotation, transform.translation);
  if (!translated.ok) {
    return translated;
  }
  const inverseTranslation = scaleVector(translated.value, -1);
  if (!inverseTranslation.ok) {
    return inverseTranslation;
  }

  let inverseAngularVelocity: Vector3<RadiansPerSecond> | undefined;
  if (transform.angularVelocity !== undefined) {
    const rotatedRate = rotateVectorByQuaternion(inverseRotation, transform.angularVelocity);
    if (!rotatedRate.ok) {
      return rotatedRate;
    }
    const negatedRate = scaleVector(rotatedRate.value, -1);
    if (!negatedRate.ok) {
      return negatedRate;
    }
    inverseAngularVelocity = negatedRate.value;
  }

  return createRigidTransform(
    transform.to,
    transform.from,
    transform.at,
    inverseTranslation.value,
    inverseRotation,
    inverseAngularVelocity,
  );
}

/**
 * Compose source->middle followed by middle->destination. Both transforms
 * must refer to the same exact instant. If angular rates are provided, both
 * must be present so the composed rate is not silently fabricated or dropped.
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
    (sourceToMiddle.angularVelocity === undefined) !==
    (middleToDestination.angularVelocity === undefined)
  ) {
    return err(transformError(
      "coordinate.transform-invalid",
      "Both composed transforms must either provide angular velocity or omit it.",
    ));
  }

  const rotation = multiplyQuaternions(
    middleToDestination.rotation,
    sourceToMiddle.rotation,
  );
  if (!rotation.ok) {
    return rotation;
  }

  const rotatedTranslation = rotateVectorByQuaternion(
    middleToDestination.rotation,
    sourceToMiddle.translation,
  );
  if (!rotatedTranslation.ok) {
    return rotatedTranslation;
  }

  const translation = addVectors(
    rotatedTranslation.value,
    middleToDestination.translation,
  );
  if (!translation.ok) {
    return translation;
  }

  let angularVelocity: Vector3<RadiansPerSecond> | undefined;
  if (
    sourceToMiddle.angularVelocity !== undefined &&
    middleToDestination.angularVelocity !== undefined
  ) {
    const rotatedRate = rotateVectorByQuaternion(
      middleToDestination.rotation,
      sourceToMiddle.angularVelocity,
    );
    if (!rotatedRate.ok) {
      return rotatedRate;
    }
    const combinedRate = addVectors(
      rotatedRate.value,
      middleToDestination.angularVelocity,
    );
    if (!combinedRate.ok) {
      return combinedRate;
    }
    angularVelocity = combinedRate.value;
  }

  return createRigidTransform(
    sourceToMiddle.from,
    middleToDestination.to,
    sourceToMiddle.at,
    translation.value,
    rotation.value,
    angularVelocity,
  );
}
