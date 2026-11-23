import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  Kilograms,
  Meters,
  Result,
} from "../foundation/index.js";
import type { InertiaTensor, Vector3 } from "../mathematics/index.js";
import type { MassProperties } from "./contracts.js";

/**
 * A rigid component whose position and inertia are expressed in one vehicle
 * body frame. Its position is the component centre of mass relative to the
 * vehicle reference origin; its tensor is about its own centre of mass.
 */
export interface RigidMassComponent {
  readonly id: string;
  readonly mass: Kilograms;
  readonly centerOfMassBody: Vector3<Meters>;
  readonly inertiaTensorAboutCenterBody: InertiaTensor;
}

function invalid(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message,
  });
}

function finiteVector(vector: Vector3<number>): boolean {
  return (
    vector !== null &&
    typeof vector === "object" &&
    [vector.x, vector.y, vector.z].every(Number.isFinite)
  );
}

function tensorEntries(tensor: InertiaTensor): readonly number[] {
  return [
    tensor.m11, tensor.m12, tensor.m13,
    tensor.m21, tensor.m22, tensor.m23,
    tensor.m31, tensor.m32, tensor.m33,
  ];
}

/**
 * An inertia tensor of a non-negative mass distribution is symmetric positive
 * semidefinite. The normalized principal-minor checks avoid scale-dependent
 * absolute thresholds. A 1e-12 dimensionless tolerance accommodates Float64
 * round-off at the PSD boundary; it is not a physical uncertainty estimate.
 */
function isPositiveSemidefinite3(
  aInput: number,
  bInput: number,
  cInput: number,
  dInput: number,
  eInput: number,
  fInput: number,
): boolean {
  const scale = Math.max(
    Math.abs(aInput), Math.abs(bInput), Math.abs(cInput),
    Math.abs(dInput), Math.abs(eInput), Math.abs(fInput),
  );
  if (scale === 0) return true;
  const a = aInput / scale;
  const b = bInput / scale;
  const c = cInput / scale;
  const d = dInput / scale;
  const e = eInput / scale;
  const f = fInput / scale;
  const tolerance = 1e-12;
  const principal2 = [a * d - b * b, a * f - c * c, d * f - e * e];
  const determinant =
    a * (d * f - e * e) -
    b * (b * f - c * e) +
    c * (b * e - c * d);
  return (
    a >= -tolerance && d >= -tolerance && f >= -tolerance &&
    principal2.every((value) => Number.isFinite(value) && value >= -tolerance) &&
    Number.isFinite(determinant) && determinant >= -tolerance
  );
}

/**
 * A realizable inertia tensor is symmetric positive semidefinite and its
 * associated second-moment matrix J = trace(I)/2 * identity - I is also
 * positive semidefinite. The latter enforces the principal-moment triangle
 * inequalities, which PSD(I) alone does not guarantee.
 */
function isPhysicallyRealizableInertiaTensor(tensor: InertiaTensor): boolean {
  if (tensor === null || typeof tensor !== "object") return false;
  const values = tensorEntries(tensor);
  if (!values.every(Number.isFinite)) return false;
  const scale = Math.max(...values.map(Math.abs));
  const symmetryTolerance = scale * 1e-12;
  if (
    Math.abs(tensor.m12 - tensor.m21) > symmetryTolerance ||
    Math.abs(tensor.m13 - tensor.m31) > symmetryTolerance ||
    Math.abs(tensor.m23 - tensor.m32) > symmetryTolerance
  ) return false;

  const i12 = average(tensor.m12, tensor.m21);
  const i13 = average(tensor.m13, tensor.m31);
  const i23 = average(tensor.m23, tensor.m32);
  const i11 = tensor.m11;
  const i22 = tensor.m22;
  const i33 = tensor.m33;
  if (!isPositiveSemidefinite3(i11, i12, i13, i22, i23, i33)) return false;

  const halfTrace = (i11 / 2 + i22 / 2) + i33 / 2;
  return isPositiveSemidefinite3(
    halfTrace - i11,
    -i12,
    -i13,
    halfTrace - i22,
    -i23,
    halfTrace - i33,
  );
}
