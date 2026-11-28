import { err, isValidEpoch, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  Kilograms,
  KilogramsPerSecond,
  Meters,
  MetersPerSecond,
  ReferenceFrameId,
  Result,
  TimeInstant,
} from "../foundation/index.js";
import type { InertiaTensor, Vector3 } from "../mathematics/index.js";
import type { InertiaTensorRate, MassProperties } from "./contracts.js";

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

function average(left: number, right: number): number {
  return left / 2 + right / 2;
}

/**
 * Check a symmetric 3x3 matrix for positive semidefiniteness by evaluating all
 * principal minors after scaling by the largest absolute component.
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
 * A physically realizable inertia tensor is symmetric positive semidefinite.
 * Its associated second-moment matrix J = trace(I)/2 * identity - I must also
 * be positive semidefinite; this enforces the principal-moment triangle
 * inequalities, which positive semidefiniteness of I alone does not guarantee.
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

  const i11 = tensor.m11;
  const i12 = average(tensor.m12, tensor.m21);
  const i13 = average(tensor.m13, tensor.m31);
  const i22 = tensor.m22;
  const i23 = average(tensor.m23, tensor.m32);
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
      !Number.isFinite(component.mass) || component.mass <= 0 ||
      !finiteVector(component.centerOfMassBody) ||
      !isPhysicallyRealizableInertiaTensor(component.inertiaTensorAboutCenterBody)
    ) {
      return err(invalid(
        "Every mass component requires a unique ID, positive finite mass, finite body-frame centre, and symmetric physically realizable centre-of-mass inertia tensor.",
      ));
    }
    ids.add(component.id);
  }

  // Sorting by stable identity makes aggregation independent of caller array order.
  const ordered = [...components].sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  );
  const totalMass = compensatedSum(ordered.map((component) => component.mass));
  if (totalMass === undefined || totalMass <= 0) {
    return err(invalid("Aggregated mass must remain finite and positive."));
  }

  const weightedX = compensatedSum(ordered.map(
    (component) => component.mass * component.centerOfMassBody.x,
  ));
  const weightedY = compensatedSum(ordered.map(
    (component) => component.mass * component.centerOfMassBody.y,
  ));
  const weightedZ = compensatedSum(ordered.map(
    (component) => component.mass * component.centerOfMassBody.z,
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
    const mass = component.mass;
    const dx = component.centerOfMassBody.x - centerX;
    const dy = component.centerOfMassBody.y - centerY;
    const dz = component.centerOfMassBody.z - centerZ;
    const intrinsic = component.inertiaTensorAboutCenterBody;
    const i12 = average(intrinsic.m12, intrinsic.m21);
    const i13 = average(intrinsic.m13, intrinsic.m31);
    const i23 = average(intrinsic.m23, intrinsic.m32);
    return [
      intrinsic.m11 + mass * (dy * dy + dz * dz),
      i12 - mass * dx * dy,
      i13 - mass * dx * dz,
      intrinsic.m22 + mass * (dx * dx + dz * dz),
      i23 - mass * dy * dz,
      intrinsic.m33 + mass * (dx * dx + dy * dy),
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


/** Version of the instantaneous aggregate mass-property derivative model. */
export const AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION =
  "aggregate-mass-property-rates-v1" as const;

/**
 * One component's instantaneous mass-property state and derivatives.
 *
 * Position, velocity and both inertia tensors use one fixed vehicle body frame.
 * The mass rate is signed (negative for outflow); the inertia derivative is
 * about this component's own centre of mass.
 */
export interface MassPropertyRateComponent extends RigidMassComponent {
  readonly massRate: KilogramsPerSecond;
  readonly centerOfMassRateBody: Vector3<MetersPerSecond>;
  readonly inertiaTensorRateAboutCenterBody: InertiaTensorRate;
}

/** Aggregate mass properties and their instantaneous derivatives in one body frame. */
export interface AggregateMassPropertyRates extends MassProperties {
  readonly modelVersion: typeof AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION;
  readonly bodyFrame: ReferenceFrameId;
  readonly at: TimeInstant;
  readonly massRate: KilogramsPerSecond;
  readonly centerOfMassRateBody: Vector3<MetersPerSecond>;
  readonly inertiaTensorRateBody: InertiaTensorRate;
}

function validInstant(instant: TimeInstant): boolean {
  return (
    instant !== null &&
    typeof instant === "object" &&
    instant.epoch !== null &&
    typeof instant.epoch === "object" &&
    isValidEpoch(instant.epoch) &&
    Number.isFinite(instant.elapsed) &&
    instant.elapsed >= 0
  );
}

function freezeInstant(instant: TimeInstant): TimeInstant {
  return Object.freeze({
    epoch: Object.freeze({
      iso8601: instant.epoch.iso8601,
      standard: instant.epoch.standard,
    }),
    elapsed: si.seconds(Number(instant.elapsed)),
  });
}

function isSymmetricFiniteTensorRate(tensor: InertiaTensorRate): boolean {
  if (tensor === null || typeof tensor !== "object") return false;
  const values = [
    tensor.m11, tensor.m12, tensor.m13,
    tensor.m21, tensor.m22, tensor.m23,
    tensor.m31, tensor.m32, tensor.m33,
  ];
  if (!values.every(Number.isFinite)) return false;
  const scale = Math.max(...values.map(Math.abs));
  const tolerance = scale * 1e-12;
  return (
    Math.abs(tensor.m12 - tensor.m21) <= tolerance &&
    Math.abs(tensor.m13 - tensor.m31) <= tolerance &&
    Math.abs(tensor.m23 - tensor.m32) <= tolerance
  );
}

function aggregateInertiaRateContribution(
  component: MassPropertyRateComponent,
  aggregateCenter: Vector3<Meters>,
  aggregateCenterRate: Vector3<MetersPerSecond>,
): readonly [number, number, number, number, number, number] {
  const dx = Number(component.centerOfMassBody.x) - Number(aggregateCenter.x);
  const dy = Number(component.centerOfMassBody.y) - Number(aggregateCenter.y);
  const dz = Number(component.centerOfMassBody.z) - Number(aggregateCenter.z);
  const ddx = Number(component.centerOfMassRateBody.x) - Number(aggregateCenterRate.x);
  const ddy = Number(component.centerOfMassRateBody.y) - Number(aggregateCenterRate.y);
  const ddz = Number(component.centerOfMassRateBody.z) - Number(aggregateCenterRate.z);
  const mass = Number(component.mass);
  const massRate = Number(component.massRate);
  const intrinsicRate = component.inertiaTensorRateAboutCenterBody;
  const j12 = average(intrinsicRate.m12, intrinsicRate.m21);
  const j13 = average(intrinsicRate.m13, intrinsicRate.m31);
  const j23 = average(intrinsicRate.m23, intrinsicRate.m32);

  // d/dt [m (|d|² 1 - d dᵀ)] =
  // mdot (|d|² 1 - d dᵀ) +
  // m [2(d·dDot) 1 - dDot dᵀ - d dDotᵀ].
  return [
    intrinsicRate.m11 + massRate * (dy * dy + dz * dz) +
      mass * 2 * (dy * ddy + dz * ddz),
    j12 - massRate * dx * dy - mass * (ddx * dy + dx * ddy),
    j13 - massRate * dx * dz - mass * (ddx * dz + dx * ddz),
    intrinsicRate.m22 + massRate * (dx * dx + dz * dz) +
      mass * 2 * (dx * ddx + dz * ddz),
    j23 - massRate * dy * dz - mass * (ddy * dz + dy * ddz),
    intrinsicRate.m33 + massRate * (dx * dx + dy * dy) +
      mass * 2 * (dx * ddx + dy * ddy),
  ];
}

function sumTensorRateEntry(
  contributions: readonly (readonly [number, number, number, number, number, number])[],
  index: 0 | 1 | 2 | 3 | 4 | 5,
): number | undefined {
  return compensatedSum(contributions.map((entry) => entry[index]));
}

/**
 * Evaluate aggregate mass-property derivatives for components sampled at one
 * explicit instant in one fixed, caller-identified vehicle body frame.
 *
 * Let M = sum(m_i), R = sum(m_i r_i)/M and d_i = r_i - R. The centre rate is
 * RDot = [sum(mDot_i r_i + m_i rDot_i) - MDot R]/M. With J_i the component
 * inertia about its own centre and P(d) = |d|² 1 - d dᵀ, the aggregate tensor
 * about the instantaneous aggregate centre is I = sum(J_i + m_i P(d_i)).
 * Its derivative includes both changing component mass and the changing
 * parallel-axis offsets: IDot = sum(JDot_i + mDot_i P(d_i) + m_i PDot(d_i)),
 * where PDot(d_i) = 2(d_i·dDot_i)1 - dDot_i d_iᵀ - d_i dDot_iᵀ and
 * dDot_i = rDot_i - RDot.
 *
 * Component inertia derivatives and all vectors are expressed in the same
 * fixed body axes. This function validates the instantaneous component
 * properties, orders summation by stable component ID and uses compensated
 * Float64 sums. It does not infer component provenance or sample times: the
 * caller must provide mutually consistent values evaluated at `at`.
 *
 * This is a mass-property derivative only. It is not an open-system Euler
 * equation and does not include exhaust angular-momentum flux, body-frame
 * rotation into inertial derivatives, a moving vehicle reference origin,
 * slosh, or six-degree-of-freedom coupling.
 */
export function evaluateAggregateMassPropertyRates(
  components: readonly MassPropertyRateComponent[],
  bodyFrame: ReferenceFrameId,
  at: TimeInstant,
): Result<AggregateMassPropertyRates, DomainError> {
  if (
    !Array.isArray(components) ||
    components.length === 0 ||
    typeof bodyFrame !== "string" ||
    bodyFrame.trim().length === 0 ||
    !validInstant(at)
  ) {
    return err(invalid(
      "Aggregate mass-property rates require components, a non-empty body-frame ID, and a valid explicit TimeInstant.",
    ));
  }

  for (const component of components) {
    if (
      component === null ||
      typeof component !== "object" ||
      !Number.isFinite(component.massRate) ||
      !finiteVector(component.centerOfMassRateBody) ||
      !isSymmetricFiniteTensorRate(component.inertiaTensorRateAboutCenterBody)
    ) {
      return err(invalid(
        "Every component requires a finite signed mass rate, finite body-frame centre velocity, and finite symmetric intrinsic inertia-tensor rate.",
      ));
    }
  }

  const aggregate = computeAggregateMassProperties(components);
  if (!aggregate.ok) return aggregate;

  const ordered = [...components].sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  );
  const totalMass = Number(aggregate.value.mass);
  const totalMassRate = compensatedSum(ordered.map(
    (component) => Number(component.massRate),
  ));
  if (totalMassRate === undefined) {
    return err(invalid("Aggregate mass rate exceeds the finite Float64 range."));
  }

  const massPositionRateX = compensatedSum(ordered.map(
    (component) => Number(component.massRate) * Number(component.centerOfMassBody.x),
  ));
  const massPositionRateY = compensatedSum(ordered.map(
    (component) => Number(component.massRate) * Number(component.centerOfMassBody.y),
  ));
  const massPositionRateZ = compensatedSum(ordered.map(
    (component) => Number(component.massRate) * Number(component.centerOfMassBody.z),
  ));
  const componentMotionRateX = compensatedSum(ordered.map(
    (component) => Number(component.mass) * Number(component.centerOfMassRateBody.x),
  ));
  const componentMotionRateY = compensatedSum(ordered.map(
    (component) => Number(component.mass) * Number(component.centerOfMassRateBody.y),
  ));
  const componentMotionRateZ = compensatedSum(ordered.map(
    (component) => Number(component.mass) * Number(component.centerOfMassRateBody.z),
  ));
  if (
    massPositionRateX === undefined || massPositionRateY === undefined ||
    massPositionRateZ === undefined || componentMotionRateX === undefined ||
    componentMotionRateY === undefined || componentMotionRateZ === undefined
  ) {
    return err(invalid("Mass-weighted component rates exceed the finite Float64 range."));
  }

  const centerRateNumeratorX = compensatedSum([
    massPositionRateX,
    componentMotionRateX,
    -totalMassRate * Number(aggregate.value.centerOfMass.x),
  ]);
  const centerRateNumeratorY = compensatedSum([
    massPositionRateY,
    componentMotionRateY,
    -totalMassRate * Number(aggregate.value.centerOfMass.y),
  ]);
  const centerRateNumeratorZ = compensatedSum([
    massPositionRateZ,
    componentMotionRateZ,
    -totalMassRate * Number(aggregate.value.centerOfMass.z),
  ]);
  if (
    centerRateNumeratorX === undefined ||
    centerRateNumeratorY === undefined ||
    centerRateNumeratorZ === undefined
  ) {
    return err(invalid("Aggregate centre-of-mass rate exceeds the finite Float64 range."));
  }

  const centerRateX = centerRateNumeratorX / totalMass;
  const centerRateY = centerRateNumeratorY / totalMass;
  const centerRateZ = centerRateNumeratorZ / totalMass;
  if (![centerRateX, centerRateY, centerRateZ].every(Number.isFinite)) {
    return err(invalid("Aggregate centre-of-mass rate is not representable."));
  }
  const aggregateCenterRate = Object.freeze({
    x: si.metersPerSecond(centerRateX),
    y: si.metersPerSecond(centerRateY),
    z: si.metersPerSecond(centerRateZ),
  });

  const contributions = ordered.map((component) =>
    aggregateInertiaRateContribution(
      component,
      aggregate.value.centerOfMass,
      aggregateCenterRate,
    ),
  );
  const i11 = sumTensorRateEntry(contributions, 0);
  const i12 = sumTensorRateEntry(contributions, 1);
  const i13 = sumTensorRateEntry(contributions, 2);
  const i22 = sumTensorRateEntry(contributions, 3);
  const i23 = sumTensorRateEntry(contributions, 4);
  const i33 = sumTensorRateEntry(contributions, 5);
  if (
    i11 === undefined || i12 === undefined || i13 === undefined ||
    i22 === undefined || i23 === undefined || i33 === undefined
  ) {
    return err(invalid("Aggregate inertia-tensor rate exceeds the finite Float64 range."));
  }

  const inertiaTensorRateBody: InertiaTensorRate = Object.freeze({
    m11: i11, m12: i12, m13: i13,
    m21: i12, m22: i22, m23: i23,
    m31: i13, m32: i23, m33: i33,
  });

  return ok(Object.freeze({
    modelVersion: AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
    bodyFrame,
    at: freezeInstant(at),
    mass: aggregate.value.mass,
    massRate: si.kilogramsPerSecond(totalMassRate),
    centerOfMass: aggregate.value.centerOfMass,
    centerOfMassRateBody: aggregateCenterRate,
    inertiaTensor: aggregate.value.inertiaTensor,
    inertiaTensorRateBody,
  }));
}
