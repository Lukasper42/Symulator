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
    Number(tensor.m11), Number(tensor.m12), Number(tensor.m13),
    Number(tensor.m21), Number(tensor.m22), Number(tensor.m23),
    Number(tensor.m31), Number(tensor.m32), Number(tensor.m33),
  ];
}

/**
 * An inertia tensor of a non-negative mass distribution is symmetric positive
 * semidefinite. The normalized principal-minor checks avoid scale-dependent
 * absolute thresholds. A 1e-12 dimensionless tolerance accommodates Float64
 * round-off at the PSD boundary; it is not a physical uncertainty estimate.
 */
function isPhysicallyRealizableInertiaTensor(tensor: InertiaTensor): boolean {
  if (tensor === null || typeof tensor !== "object") return false;
  const values = tensorEntries(tensor);
  if (!values.every(Number.isFinite)) return false;
  const scale = Math.max(...values.map(Math.abs));
  if (scale === 0) return true;

  const symmetryTolerance = scale * 1e-12;
  if (
    Math.abs(Number(tensor.m12) - Number(tensor.m21)) > symmetryTolerance ||
    Math.abs(Number(tensor.m13) - Number(tensor.m31)) > symmetryTolerance ||
    Math.abs(Number(tensor.m23) - Number(tensor.m32)) > symmetryTolerance
  ) return false;

  const a = Number(tensor.m11) / scale;
  const b = (Number(tensor.m12) + Number(tensor.m21)) / (2 * scale);
  const c = (Number(tensor.m13) + Number(tensor.m31)) / (2 * scale);
  const d = Number(tensor.m22) / scale;
  const e = (Number(tensor.m23) + Number(tensor.m32)) / (2 * scale);
  const f = Number(tensor.m33) / scale;
  const tolerance = 1e-12;

  const principal2 = [
    a * d - b * b,
    a * f - c * c,
    d * f - e * e,
  ];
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

/** Kahan summation in a fixed component-ID order for reproducible aggregation. */
function compensatedSum(values: readonly number[]): number | undefined {
  let sum = 0;
  let correction = 0;
  for (const value of values) {
    if (!Number.isFinite(value)) return undefined;
    const adjusted = value - correction;
    const next = sum + adjusted;
    if (!Number.isFinite(adjusted) || !Number.isFinite(next)) return undefined;
    correction = (next - sum) - adjusted;
    if (!Number.isFinite(correction)) return undefined;
    sum = next;
  }
  return Number.isFinite(sum) ? sum : undefined;
}

function average(left: number, right: number): number {
  return left / 2 + right / 2;
}

/**
 * Aggregate rigid components using the centre-of-mass definition and the
 * parallel-axis theorem. The returned centre is relative to the vehicle body
 * reference origin; the returned inertia tensor is about the aggregate centre
 * of mass, expressed in the same body axes.
 *
 * This is a mass-property calculation only. It does not model propellant flow,
 * slosh, flexible structures, moving reference origins, exhaust momentum flux,
 * or the variable-mass equations required to couple changing properties into
 * six-degree-of-freedom propagation.
 */
export function computeAggregateMassProperties(
  components: readonly RigidMassComponent[],
): Result<MassProperties, DomainError> {
  if (!Array.isArray(components) || components.length === 0) {
    return err(invalid("At least one rigid mass component is required."));
  }

  const ids = new Set<string>();
  for (const component of components) {
    if (
      component === null || typeof component !== "object" ||
      typeof component.id !== "string" || component.id.trim().length === 0 ||
      ids.has(component.id) ||
      !Number.isFinite(Number(component.mass)) || Number(component.mass) <= 0 ||
      !finiteVector(component.centerOfMassBody) ||
      !isSymmetricPositiveSemidefinite(component.inertiaTensorAboutCenterBody)
    ) {
      return err(invalid(
        "Every mass component requires a unique ID, positive finite mass, finite body-frame centre, and symmetric positive-semidefinite centre-of-mass inertia tensor.",
      ));
    }
    ids.add(component.id);
  }

  // Sorting by stable identity makes aggregation independent of caller array order.
  const ordered = [...components].sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  );
  const totalMass = compensatedSum(ordered.map((component) => Number(component.mass)));
  if (totalMass === undefined || totalMass <= 0) {
    return err(invalid("Aggregated mass must remain finite and positive."));
  }

  const weightedX = compensatedSum(ordered.map(
    (component) => Number(component.mass) * component.centerOfMassBody.x,
  ));
  const weightedY = compensatedSum(ordered.map(
    (component) => Number(component.mass) * component.centerOfMassBody.y,
  ));
  const weightedZ = compensatedSum(ordered.map(
    (component) => Number(component.mass) * component.centerOfMassBody.z,
  ));
  if (weightedX === undefined || weightedY === undefined || weightedZ === undefined) {
    return err(invalid("Mass-weighted component positions exceed the finite Float64 range."));
  }

  const centerX = weightedX / totalMass;
  const centerY = weightedY / totalMass;
  const centerZ = weightedZ / totalMass;
  if (![centerX, centerY, centerZ].every(Number.isFinite)) {
    return err(invalid("Aggregated centre of mass is not finite."));
  }

  const contributions = ordered.map((component) => {
    const mass = Number(component.mass);
    const dx = component.centerOfMassBody.x - centerX;
    const dy = component.centerOfMassBody.y - centerY;
    const dz = component.centerOfMassBody.z - centerZ;
    const intrinsic = component.inertiaTensorAboutCenterBody;
    const i12 = average(Number(intrinsic.m12), Number(intrinsic.m21));
    const i13 = average(Number(intrinsic.m13), Number(intrinsic.m31));
    const i23 = average(Number(intrinsic.m23), Number(intrinsic.m32));
    return [
      Number(intrinsic.m11) + mass * (dy * dy + dz * dz),
      i12 - mass * dx * dy,
      i13 - mass * dx * dz,
      Number(intrinsic.m22) + mass * (dx * dx + dz * dz),
      i23 - mass * dy * dz,
      Number(intrinsic.m33) + mass * (dx * dx + dy * dy),
    ];
  });

  const sums = Array.from({ length: 6 }, (_, index) =>
    compensatedSum(contributions.map((entry) => entry[index] ?? Number.NaN)),
  );
  const i11 = sums[0];
  const i12 = sums[1];
  const i13 = sums[2];
  const i22 = sums[3];
  const i23 = sums[4];
  const i33 = sums[5];
  if (
    i11 === undefined || i12 === undefined || i13 === undefined ||
    i22 === undefined || i23 === undefined || i33 === undefined
  ) {
    return err(invalid("Aggregated inertia tensor exceeds the finite Float64 range."));
  }

  const inertiaTensor: InertiaTensor = Object.freeze({
    m11: si.kilogramSquareMeters(i11),
    m12: si.kilogramSquareMeters(i12),
    m13: si.kilogramSquareMeters(i13),
    m21: si.kilogramSquareMeters(i12),
    m22: si.kilogramSquareMeters(i22),
    m23: si.kilogramSquareMeters(i23),
    m31: si.kilogramSquareMeters(i13),
    m32: si.kilogramSquareMeters(i23),
    m33: si.kilogramSquareMeters(i33),
  });

  return ok(Object.freeze({
    mass: si.kilograms(totalMass),
    centerOfMass: Object.freeze({
      x: si.meters(centerX),
      y: si.meters(centerY),
      z: si.meters(centerZ),
    }),
    inertiaTensor,
  }));
}
