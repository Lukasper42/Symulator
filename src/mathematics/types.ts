import type {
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

/** Hamilton quaternion using the (x, y, z, w) component ordering. */
export interface Quaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

/** A quaternion that an implementation promises is normalized. */
export type UnitQuaternion = Quaternion;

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
