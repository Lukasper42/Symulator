import { err, ok } from "../foundation/index.js";
import type { DomainError, Result } from "../foundation/index.js";
import type { Dimensionless } from "../foundation/index.js";
import type { Vector3 } from "./types.js";

function invalidInput(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "mathematics.invalid-input",
    message,
  });
}

function isFiniteVector(vector: Vector3<number>): boolean {
  return (
    Number.isFinite(vector.x) &&
    Number.isFinite(vector.y) &&
    Number.isFinite(vector.z)
  );
}

function makeVector<Component extends number>(
  x: number,
  y: number,
  z: number,
): Result<Vector3<Component>, DomainError> {
  if (![x, y, z].every(Number.isFinite)) {
    return err(invalidInput("Vector components and computed results must be finite Float64 values."));
  }
  return ok(Object.freeze({ x, y, z }) as Vector3<Component>);
}

/** Construct an immutable vector after validating all Float64 components. */
export function vector3<Component extends number = number>(
  x: Component,
  y: Component,
  z: Component,
): Result<Vector3<Component>, DomainError> {
  return makeVector<Component>(x, y, z);
}

/** Component-wise addition. Both operands must use the same component unit. */
export function addVectors<Component extends number>(
  left: Vector3<Component>,
  right: Vector3<Component>,
): Result<Vector3<Component>, DomainError> {
  if (!isFiniteVector(left) || !isFiniteVector(right)) {
    return err(invalidInput("Vector addition requires finite components."));
  }
  return makeVector<Component>(
    left.x + right.x,
    left.y + right.y,
    left.z + right.z,
  );
}

/** Component-wise subtraction. Both operands must use the same component unit. */
export function subtractVectors<Component extends number>(
  left: Vector3<Component>,
  right: Vector3<Component>,
): Result<Vector3<Component>, DomainError> {
  if (!isFiniteVector(left) || !isFiniteVector(right)) {
    return err(invalidInput("Vector subtraction requires finite components."));
  }
  return makeVector<Component>(
    left.x - right.x,
    left.y - right.y,
    left.z - right.z,
  );
}

/** Multiply a vector by a finite dimensionless scalar. */
export function scaleVector<Component extends number>(
  vector: Vector3<Component>,
  factor: number,
): Result<Vector3<Component>, DomainError> {
  if (!isFiniteVector(vector) || !Number.isFinite(factor)) {
    return err(invalidInput("Vector scaling requires finite components and a finite scalar."));
  }
  return makeVector<Component>(
    vector.x * factor,
    vector.y * factor,
    vector.z * factor,
  );
}

/**
 * Euclidean inner product. The returned scalar has the product of the operand
 * dimensions; the generic unit algebra is intentionally not inferred here.
 */
export function dotProduct<Left extends number, Right extends number>(
  left: Vector3<Left>,
  right: Vector3<Right>,
): Result<number, DomainError> {
  if (!isFiniteVector(left) || !isFiniteVector(right)) {
    return err(invalidInput("Dot product requires finite vector components."));
  }

  // The sum is accumulated in a fixed order for reproducible Float64 results.
  const value = (left.x * right.x + left.y * right.y) + left.z * right.z;
  if (!Number.isFinite(value)) {
    return err(invalidInput("Dot product overflowed the finite Float64 range."));
  }
  return ok(value);
}

/**
 * Right-handed cross product. Result components have the product of the input
 * dimensions; callers must assign an appropriate domain unit at the boundary.
 */
export function crossProduct<Left extends number, Right extends number>(
  left: Vector3<Left>,
  right: Vector3<Right>,
): Result<Vector3<number>, DomainError> {
  if (!isFiniteVector(left) || !isFiniteVector(right)) {
    return err(invalidInput("Cross product requires finite vector components."));
  }
  return makeVector<number>(
    left.y * right.z - left.z * right.y,
    left.z * right.x - left.x * right.z,
    left.x * right.y - left.y * right.x,
  );
}

/** Stable Euclidean magnitude, using Math.hypot to reduce overflow/underflow risk. */
export function vectorMagnitude<Component extends number>(
  vector: Vector3<Component>,
): Result<Component, DomainError> {
  if (!isFiniteVector(vector)) {
    return err(invalidInput("Vector magnitude requires finite components."));
  }
  const magnitude = Math.hypot(vector.x, vector.y, vector.z);
  if (!Number.isFinite(magnitude)) {
    return err(invalidInput("Vector magnitude is outside the finite Float64 range."));
  }
  return ok(magnitude as Component);
}

/**
 * Return a dimensionless unit vector. minimumMagnitude is an explicit,
 * caller-selected domain threshold; zero is rejected even when the threshold
 * is zero.
 */
export function normalizeVector<Component extends number>(
  vector: Vector3<Component>,
  minimumMagnitude = 0,
): Result<Vector3<Dimensionless>, DomainError> {
  if (
    !isFiniteVector(vector) ||
    !Number.isFinite(minimumMagnitude) ||
    minimumMagnitude < 0
  ) {
    return err(invalidInput("Vector normalization requires finite components and a non-negative finite minimum magnitude."));
  }

  const magnitude = Math.hypot(vector.x, vector.y, vector.z);
  if (magnitude === 0 || magnitude <= minimumMagnitude) {
    return err(Object.freeze({
      name: "DomainError",
      code: "mathematics.zero-norm",
      message: "A zero or below-threshold vector cannot be normalized.",
    }));
  }

  return makeVector<Dimensionless>(
    vector.x / magnitude,
    vector.y / magnitude,
    vector.z / magnitude,
  );
}
