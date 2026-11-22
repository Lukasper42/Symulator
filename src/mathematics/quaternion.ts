import { err, ok } from "../foundation/index.js";
import type {
  Dimensionless,
  DomainError,
  EulerAngles,
  Radians,
  Result,
} from "../foundation/index.js";
import { normalizeVector } from "./vector.js";
import type { Matrix3, Quaternion, UnitQuaternion, Vector3 } from "./types.js";

function invalidQuaternion(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "mathematics.invalid-input",
    message,
  });
}

function unitQuaternion(
  x: number,
  y: number,
  z: number,
  w: number,
): Result<UnitQuaternion, DomainError> {
  if (![x, y, z, w].every(Number.isFinite)) {
    return err(invalidQuaternion("Quaternion components and computed results must be finite Float64 values."));
  }
  return normalizeQuaternion({ x, y, z, w });
}

/** Identity rotation in scalar-last Hamilton convention. */
export function identityQuaternion(): UnitQuaternion {
  return Object.freeze({
    x: 0,
    y: 0,
    z: 0,
    w: 1,
  }) as UnitQuaternion;
}

/**
 * Normalize a quaternion with a stable four-component Euclidean norm.
 * minimumNorm is caller-selected and is useful when input uncertainty is known.
 */
export function normalizeQuaternion(
  quaternion: Quaternion,
  minimumNorm = 0,
): Result<UnitQuaternion, DomainError> {
  if (
    ![quaternion.x, quaternion.y, quaternion.z, quaternion.w].every(Number.isFinite) ||
    !Number.isFinite(minimumNorm) ||
    minimumNorm < 0
  ) {
    return err(invalidQuaternion("Quaternion normalization requires finite components and a non-negative finite minimum norm."));
  }

  const norm = Math.hypot(
    quaternion.x,
    quaternion.y,
    quaternion.z,
    quaternion.w,
  );
  if (norm === 0 || norm <= minimumNorm) {
    return err(Object.freeze({
      name: "DomainError",
      code: "mathematics.degenerate-quaternion",
      message: "A zero or below-threshold quaternion cannot represent an orientation.",
    }));
  }

  const x = quaternion.x / norm;
  const y = quaternion.y / norm;
  const z = quaternion.z / norm;
  const w = quaternion.w / norm;
  if (![x, y, z, w].every(Number.isFinite)) {
    return err(invalidQuaternion("Normalized quaternion is not finite."));
  }

  return ok(Object.freeze({ x, y, z, w }) as UnitQuaternion);
}

/** Conjugate/inverse of a normalized unit quaternion. */
export function conjugateQuaternion(quaternion: UnitQuaternion): UnitQuaternion {
  return Object.freeze({
    x: -quaternion.x,
    y: -quaternion.y,
    z: -quaternion.z,
    w: quaternion.w,
  }) as UnitQuaternion;
}

/**
 * Hamilton product left ⊗ right. The composed active rotation applies right
 * first and then left. The result is renormalized to control accumulated drift.
 */
export function multiplyQuaternions(
  left: UnitQuaternion,
  right: UnitQuaternion,
): Result<UnitQuaternion, DomainError> {
  return unitQuaternion(
    left.w * right.x + left.x * right.w + left.y * right.z - left.z * right.y,
    left.w * right.y - left.x * right.z + left.y * right.w + left.z * right.x,
    left.w * right.z + left.x * right.y - left.y * right.x + left.z * right.w,
    left.w * right.w - left.x * right.x - left.y * right.y - left.z * right.z,
  );
}

/**
 * Rotate vector components using q v q*. This is an active, right-handed
 * rotation and does not include a translation.
 */
export function rotateVectorByQuaternion<Component extends number>(
  quaternion: UnitQuaternion,
  vector: Vector3<Component>,
): Result<Vector3<Component>, DomainError> {
  if (![vector.x, vector.y, vector.z].every(Number.isFinite)) {
    return err(invalidQuaternion("Quaternion vector rotation requires finite vector components."));
  }
  const normalized = normalizeQuaternion(quaternion);
  if (!normalized.ok) {
    return normalized;
  }

  const q = normalized.value;
  const uvx = q.y * vector.z - q.z * vector.y;
  const uvy = q.z * vector.x - q.x * vector.z;
  const uvz = q.x * vector.y - q.y * vector.x;

  const uuvx = q.y * uvz - q.z * uvy;
  const uuvy = q.z * uvx - q.x * uvz;
  const uuvz = q.x * uvy - q.y * uvx;

  const x = vector.x + 2 * (q.w * uvx + uuvx);
  const y = vector.y + 2 * (q.w * uvy + uuvy);
  const z = vector.z + 2 * (q.w * uvz + uuvz);
  if (![x, y, z].every(Number.isFinite)) {
    return err(invalidQuaternion("Quaternion vector rotation overflowed the finite Float64 range."));
  }
  return ok(Object.freeze({ x: x as Component, y: y as Component, z: z as Component }));
}

/** Axis-angle constructor; angle is in radians and the axis is normalized. */
export function quaternionFromAxisAngle(
  axis: Vector3<number>,
  angle: Radians,
  minimumAxisMagnitude = 0,
): Result<UnitQuaternion, DomainError> {
  if (!Number.isFinite(angle)) {
    return err(invalidQuaternion("Axis-angle rotation requires a finite angle in radians."));
  }
  const normalizedAxis = normalizeVector(axis, minimumAxisMagnitude);
  if (!normalizedAxis.ok) {
    return normalizedAxis;
  }

  const halfAngle = angle / 2;
  const sine = Math.sin(halfAngle);
  const cosine = Math.cos(halfAngle);
  return unitQuaternion(
    normalizedAxis.value.x * sine,
    normalizedAxis.value.y * sine,
    normalizedAxis.value.z * sine,
    cosine,
  );
}

/**
 * Construct an active right-handed rotation using the intrinsic Z-Y-X
 * yaw-pitch-roll sequence (roll about X, then pitch about Y, then yaw about Z).
 */
export function quaternionFromEulerZYX(
  angles: EulerAngles,
): Result<UnitQuaternion, DomainError> {
  if (![angles.roll, angles.pitch, angles.yaw].every(Number.isFinite)) {
    return err(invalidQuaternion("Euler angles must be finite radians."));
  }

  const halfRoll = angles.roll / 2;
  const halfPitch = angles.pitch / 2;
  const halfYaw = angles.yaw / 2;
  const cr = Math.cos(halfRoll);
  const sr = Math.sin(halfRoll);
  const cp = Math.cos(halfPitch);
  const sp = Math.sin(halfPitch);
  const cy = Math.cos(halfYaw);
  const sy = Math.sin(halfYaw);

  return unitQuaternion(
    sr * cp * cy - cr * sp * sy,
    cr * sp * cy + sr * cp * sy,
    cr * cp * sy - sr * sp * cy,
    cr * cp * cy + sr * sp * sy,
  );
}

/** Rotation matrix corresponding to q v q* in a right-handed basis. */
export function quaternionToMatrix3(
  quaternion: UnitQuaternion,
): Result<Matrix3<Dimensionless>, DomainError> {
  const normalized = normalizeQuaternion(quaternion);
  if (!normalized.ok) {
    return normalized;
  }
  const { x, y, z, w } = normalized.value;
  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  const xy = x * y;
  const xz = x * z;
  const yz = y * z;
  const wx = w * x;
  const wy = w * y;
  const wz = w * z;

  const values = [
    1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy),
    2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx),
    2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy),
  ];
  if (!values.every(Number.isFinite)) {
    return err(invalidQuaternion("Quaternion rotation matrix is not finite."));
  }

  return ok(Object.freeze({
    m11: values[0] as Dimensionless,
    m12: values[1] as Dimensionless,
    m13: values[2] as Dimensionless,
    m21: values[3] as Dimensionless,
    m22: values[4] as Dimensionless,
    m23: values[5] as Dimensionless,
    m31: values[6] as Dimensionless,
    m32: values[7] as Dimensionless,
    m33: values[8] as Dimensionless,
  }));
}
