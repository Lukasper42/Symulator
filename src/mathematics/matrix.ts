import { err, ok } from "../foundation/index.js";
import type { Dimensionless, DomainError, Result } from "../foundation/index.js";
import type { Matrix3, Vector3 } from "./types.js";

function invalidInput(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "mathematics.invalid-input",
    message,
  });
}

function entries<Component extends number>(matrix: Matrix3<Component>): readonly number[] {
  return [
    matrix.m11, matrix.m12, matrix.m13,
    matrix.m21, matrix.m22, matrix.m23,
    matrix.m31, matrix.m32, matrix.m33,
  ];
}

function finiteMatrix(matrix: Matrix3<number>): boolean {
  return entries(matrix).every(Number.isFinite);
}

function makeMatrix<Component extends number>(
  values: readonly number[],
): Result<Matrix3<Component>, DomainError> {
  if (values.length !== 9 || !values.every(Number.isFinite)) {
    return err(invalidInput("Matrix components and computed results must be finite Float64 values."));
  }
  return ok(Object.freeze({
    m11: values[0] as Component,
    m12: values[1] as Component,
    m13: values[2] as Component,
    m21: values[3] as Component,
    m22: values[4] as Component,
    m23: values[5] as Component,
    m31: values[6] as Component,
    m32: values[7] as Component,
    m33: values[8] as Component,
  }));
}

/** Construct an immutable row-major 3 × 3 matrix. */
export function matrix3<Component extends number = number>(
  m11: Component, m12: Component, m13: Component,
  m21: Component, m22: Component, m23: Component,
  m31: Component, m32: Component, m33: Component,
): Result<Matrix3<Component>, DomainError> {
  return makeMatrix<Component>([m11, m12, m13, m21, m22, m23, m31, m32, m33]);
}

/** Dimensionless identity matrix. */
export function identityMatrix3(): Matrix3<Dimensionless> {
  return Object.freeze({
    m11: 1 as Dimensionless, m12: 0 as Dimensionless, m13: 0 as Dimensionless,
    m21: 0 as Dimensionless, m22: 1 as Dimensionless, m23: 0 as Dimensionless,
    m31: 0 as Dimensionless, m32: 0 as Dimensionless, m33: 1 as Dimensionless,
  });
}

/** Transpose a finite matrix without changing component dimensions. */
export function transposeMatrix3<Component extends number>(
  matrix: Matrix3<Component>,
): Result<Matrix3<Component>, DomainError> {
  if (!finiteMatrix(matrix)) {
    return err(invalidInput("Matrix transpose requires finite components."));
  }
  return makeMatrix<Component>([
    matrix.m11, matrix.m21, matrix.m31,
    matrix.m12, matrix.m22, matrix.m32,
    matrix.m13, matrix.m23, matrix.m33,
  ]);
}

/** Matrix-vector product; matrix is interpreted as a linear coordinate map. */
export function multiplyMatrix3Vector<Component extends number>(
  matrix: Matrix3<number>,
  vector: Vector3<Component>,
): Result<Vector3<Component>, DomainError> {
  if (
    !finiteMatrix(matrix) ||
    ![vector.x, vector.y, vector.z].every(Number.isFinite)
  ) {
    return err(invalidInput("Matrix-vector multiplication requires finite inputs."));
  }

  const x = (matrix.m11 * vector.x + matrix.m12 * vector.y) + matrix.m13 * vector.z;
  const y = (matrix.m21 * vector.x + matrix.m22 * vector.y) + matrix.m23 * vector.z;
  const z = (matrix.m31 * vector.x + matrix.m32 * vector.y) + matrix.m33 * vector.z;
  if (![x, y, z].every(Number.isFinite)) {
    return err(invalidInput("Matrix-vector product overflowed the finite Float64 range."));
  }
  return ok(Object.freeze({ x: x as Component, y: y as Component, z: z as Component }));
}

/**
 * Matrix product in row-major convention. The result's numeric components
 * represent products of input components; dimensional algebra remains explicit
 * at the domain boundary.
 */
export function multiplyMatrices3(
  left: Matrix3<number>,
  right: Matrix3<number>,
): Result<Matrix3<number>, DomainError> {
  if (!finiteMatrix(left) || !finiteMatrix(right)) {
    return err(invalidInput("Matrix multiplication requires finite inputs."));
  }

  const a = entries(left);
  const b = entries(right);
  const values = new Array<number>(9);
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      const offset = row * 3;
      values[offset + column] =
        (a[offset]! * b[column]! + a[offset + 1]! * b[column + 3]!) +
        a[offset + 2]! * b[column + 6]!;
    }
  }
  return makeMatrix<number>(values);
}

/** Determinant of a finite 3 × 3 matrix. */
export function determinantMatrix3(matrix: Matrix3<number>): Result<number, DomainError> {
  if (!finiteMatrix(matrix)) {
    return err(invalidInput("Matrix determinant requires finite components."));
  }

  const determinant =
    matrix.m11 * (matrix.m22 * matrix.m33 - matrix.m23 * matrix.m32) -
    matrix.m12 * (matrix.m21 * matrix.m33 - matrix.m23 * matrix.m31) +
    matrix.m13 * (matrix.m21 * matrix.m32 - matrix.m22 * matrix.m31);

  if (!Number.isFinite(determinant)) {
    return err(invalidInput("Matrix determinant overflowed the finite Float64 range."));
  }
  return ok(determinant);
}

/**
 * Invert a matrix after scaling it by its largest absolute entry. The
 * dimensionless relative determinant threshold is mandatory and is compared
 * against det(A / maxAbs(A)); it is not silently selected by the library.
 */
export function invertMatrix3(
  matrix: Matrix3<number>,
  relativeDeterminantTolerance: number,
): Result<Matrix3<number>, DomainError> {
  if (!finiteMatrix(matrix)) {
    return err(invalidInput("Matrix inversion requires finite components."));
  }
  if (
    !Number.isFinite(relativeDeterminantTolerance) ||
    relativeDeterminantTolerance <= 0 ||
    relativeDeterminantTolerance >= 1
  ) {
    return err(invalidInput("Relative determinant tolerance must be finite and strictly between zero and one."));
  }

  const scale = Math.max(...entries(matrix).map(Math.abs));
  if (scale === 0) {
    return err(Object.freeze({
      name: "DomainError",
      code: "mathematics.singular-matrix",
      message: "A zero matrix is singular and cannot be inverted.",
    }));
  }

  const a = matrix.m11 / scale;
  const b = matrix.m12 / scale;
  const c = matrix.m13 / scale;
  const d = matrix.m21 / scale;
  const e = matrix.m22 / scale;
  const f = matrix.m23 / scale;
  const g = matrix.m31 / scale;
  const h = matrix.m32 / scale;
  const i = matrix.m33 / scale;

  const determinant =
    a * (e * i - f * h) -
    b * (d * i - f * g) +
    c * (d * h - e * g);

  if (!Number.isFinite(determinant)) {
    return err(invalidInput("Scaled matrix determinant is not finite."));
  }
  if (Math.abs(determinant) <= relativeDeterminantTolerance) {
    return err(Object.freeze({
      name: "DomainError",
      code: "mathematics.singular-matrix",
      message: "Matrix is singular or below the caller-specified relative determinant threshold.",
    }));
  }

  const inverse = [
    ((e * i - f * h) / determinant) / scale,
    ((c * h - b * i) / determinant) / scale,
    ((b * f - c * e) / determinant) / scale,
    ((f * g - d * i) / determinant) / scale,
    ((a * i - c * g) / determinant) / scale,
    ((c * d - a * f) / determinant) / scale,
    ((d * h - e * g) / determinant) / scale,
    ((b * g - a * h) / determinant) / scale,
    ((a * e - b * d) / determinant) / scale,
  ];
  return makeMatrix<number>(inverse);
}
