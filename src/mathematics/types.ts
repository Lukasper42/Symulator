import type {
  Dimensionless,
  KilogramSquareMeters,
  Meters,
  MetersPerSecond,
  Radians,
} from "../foundation/index.js";

/** Immutable Cartesian vector. Component units are expressed by its type parameter. */
export interface Vector3<Component extends number = number> {
  readonly x: Component;
  readonly y: Component;
  readonly z: Component;
}

/** Immutable 3 × 3 matrix in row-major notation. */
export interface Matrix3<Component extends number = number> {
  readonly m11: Component;
  readonly m12: Component;
  readonly m13: Component;
  readonly m21: Component;
  readonly m22: Component;
  readonly m23: Component;
  readonly m31: Component;
  readonly m32: Component;
  readonly m33: Component;
}

/**
 * Hamilton quaternion with scalar-last (x, y, z, w) ordering. Quaternion
 * rotations use a right-handed active convention: q rotates vector components
 * from the source basis into the destination basis. Products compose right
 * operand first, then left operand.
 */
export interface Quaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

declare const unitQuaternionBrand: unique symbol;

/** A quaternion produced by a validating normalization/constructor function. */
export type UnitQuaternion = Quaternion & {
  readonly [unitQuaternionBrand]: "normalized-unit-quaternion";
};

/** Roll, pitch, and yaw values in radians; sequence is declared by the caller. */
export interface EulerAngles {
  readonly roll: Radians;
  readonly pitch: Radians;
  readonly yaw: Radians;
}

/** Cartesian translational state, whose reference frame is declared by its owner. */
export interface CartesianStateVector {
  readonly position: Vector3<Meters>;
  readonly velocity: Vector3<MetersPerSecond>;
}

/** Principal-axis inertia tensor expressed in kg·m². */
export type InertiaTensor = Matrix3<KilogramSquareMeters>;

/** Dimensionless vector used for normalized directions and axes. */
export type UnitVector3 = Vector3<Dimensionless>;
