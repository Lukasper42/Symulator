import { err, ok, si } from "../foundation/index.js";
import type {
  Dimensionless,
  DomainError,
  Kilograms,
  KilogramsPerCubicMeter,
  Meters,
  Result,
} from "../foundation/index.js";
import type { InertiaTensor, Vector3 } from "../mathematics/index.js";
import type { RigidMassComponent } from "./mass-properties.js";

/** Version of the static cylindrical liquid-column mass approximation. */
export const CYLINDRICAL_PROPELLANT_TANK_MODEL_VERSION =
  "cylindrical-liquid-column-v1" as const;

/**
 * Internal geometry of a right circular tank in one vehicle body frame.
 * axisDirectionBody points from the bottom face toward the top face; any finite,
 * non-zero dimensionless direction is accepted and normalized by the evaluator.
 * bottomCenterBody is the centre of the tank's internal bottom face.
 */
export interface CylindricalPropellantTankDefinition {
  readonly propellantComponentId: string;
  readonly bottomCenterBody: Vector3<Meters>;
  readonly axisDirectionBody: Vector3<Dimensionless>;
  readonly internalRadius: Meters;
  readonly internalLength: Meters;
  readonly propellantDensity: KilogramsPerCubicMeter;
}

/** Evaluated fill state; an empty tank has no zero-mass component. */
export interface CylindricalPropellantMassSample {
  readonly modelVersion: typeof CYLINDRICAL_PROPELLANT_TANK_MODEL_VERSION;
  readonly fillFraction: Dimensionless;
  readonly propellantMass: Kilograms;
  readonly component: RigidMassComponent | null;
}

function invalid(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message,
  });
}

function finiteVector(vector: Vector3<number>): boolean {
  return vector !== null && typeof vector === "object" &&
    [vector.x, vector.y, vector.z].every(Number.isFinite);
}

function emptySample(fillFraction: Dimensionless): CylindricalPropellantMassSample {
  return Object.freeze({
    modelVersion: CYLINDRICAL_PROPELLANT_TANK_MODEL_VERSION,
    fillFraction,
    propellantMass: si.kilograms(0),
    component: null,
  });
}

/**
 * Convert a supplied fill fraction into a rigid propellant mass component.
 *
 * Model v1 treats the propellant as a uniform-density cylindrical column of
 * height h = fillFraction * internalLength, measured from the tank bottom.
 * Its free surface is planar and normal to the tank axis. The returned centre
 * and inertia are expressed in vehicle body axes; inertia is about the liquid
 * column's own centre of mass.
 *
 * For radius r, height h and mass m:
 *   I_parallel = 1/2 m r²
 *   I_perpendicular = 1/12 m (3r² + h²)
 * The tensor is oriented in the body frame using the normalized tank axis.
 *
 * This is a static geometric approximation only. It does not model slosh,
 * acceleration-dependent free-surface orientation, residual films, ullage,
 * pressurization, baffles, tank deformation, flow, or exhaust momentum flux.
 * The caller supplies fillFraction; this function does not integrate it.
 * An empty tank returns component=null and must be omitted from aggregation.
 */
export function computeCylindricalPropellantMassComponent(
  definition: CylindricalPropellantTankDefinition,
  fillFraction: Dimensionless,
): Result<CylindricalPropellantMassSample, DomainError> {
  if (
    definition === null || typeof definition !== "object" ||
    typeof definition.propellantComponentId !== "string" ||
    definition.propellantComponentId.trim().length === 0 ||
    !finiteVector(definition.bottomCenterBody) ||
    !finiteVector(definition.axisDirectionBody) ||
    !Number.isFinite(definition.internalRadius) ||
    !Number.isFinite(definition.internalLength) ||
    !Number.isFinite(definition.propellantDensity) ||
    !Number.isFinite(fillFraction) ||
    definition.internalRadius <= 0 ||
    definition.internalLength <= 0 ||
    definition.propellantDensity <= 0 ||
    fillFraction < 0 ||
    fillFraction > 1
  ) {
    return err(invalid(
      "A cylindrical propellant tank requires a stable component ID, finite body-frame geometry, positive radius/length/density, and a fill fraction from zero through one.",
    ));
  }

  const axisNorm = Math.hypot(
    definition.axisDirectionBody.x,
    definition.axisDirectionBody.y,
    definition.axisDirectionBody.z,
  );
  if (!Number.isFinite(axisNorm) || axisNorm === 0) {
    return err(invalid("Tank axis direction must be finite and non-zero."));
  }

  const axisX = definition.axisDirectionBody.x / axisNorm;
  const axisY = definition.axisDirectionBody.y / axisNorm;
  const axisZ = definition.axisDirectionBody.z / axisNorm;
  const radius = definition.internalRadius;
  const radiusSquared = radius * radius;
  const crossSectionArea = Math.PI * radiusSquared;

  if (
    ![axisX, axisY, axisZ, radiusSquared, crossSectionArea].every(Number.isFinite) ||
    radiusSquared <= 0 ||
    crossSectionArea <= 0
  ) {
    return err(invalid("Tank axis normalization or cross-sectional area is outside the finite Float64 range."));
  }

  if (fillFraction === 0) return ok(emptySample(fillFraction));

  const height = definition.internalLength * fillFraction;
  const volume = crossSectionArea * height;
  const mass = definition.propellantDensity * volume;
  const heightSquared = height * height;
  const transverseTerm = 3 * radiusSquared + heightSquared;

  if (
    ![height, volume, mass, heightSquared, transverseTerm].every(Number.isFinite) ||
    height <= 0 ||
    volume <= 0 ||
    mass <= 0 ||
    transverseTerm <= 0
  ) {
    return err(invalid("Tank fill geometry or propellant mass exceeds the representable positive Float64 range."));
  }

  const axialInertia = mass * (radiusSquared / 2);
  const transverseInertia = mass * (transverseTerm / 12);
  const anisotropy = axialInertia - transverseInertia;
  const halfHeight = height / 2;
  const centerX = definition.bottomCenterBody.x + axisX * halfHeight;
  const centerY = definition.bottomCenterBody.y + axisY * halfHeight;
  const centerZ = definition.bottomCenterBody.z + axisZ * halfHeight;

  const m11 = transverseInertia + anisotropy * axisX * axisX;
  const m12 = anisotropy * axisX * axisY;
  const m13 = anisotropy * axisX * axisZ;
  const m22 = transverseInertia + anisotropy * axisY * axisY;
  const m23 = anisotropy * axisY * axisZ;
  const m33 = transverseInertia + anisotropy * axisZ * axisZ;

  if (
    axialInertia <= 0 ||
    transverseInertia <= 0 ||
    ![
      axialInertia, transverseInertia, anisotropy,
      centerX, centerY, centerZ,
      m11, m12, m13, m22, m23, m33,
    ].every(Number.isFinite)
  ) {
    return err(invalid("Tank mass-property calculation exceeded the finite Float64 range or lost a positive principal inertia."));
  }

  const inertiaTensorAboutCenterBody: InertiaTensor = Object.freeze({
    m11: si.kilogramSquareMeters(m11),
    m12: si.kilogramSquareMeters(m12),
    m13: si.kilogramSquareMeters(m13),
    m21: si.kilogramSquareMeters(m12),
    m22: si.kilogramSquareMeters(m22),
    m23: si.kilogramSquareMeters(m23),
    m31: si.kilogramSquareMeters(m13),
    m32: si.kilogramSquareMeters(m23),
    m33: si.kilogramSquareMeters(m33),
  });
  const component: RigidMassComponent = Object.freeze({
    id: definition.propellantComponentId,
    mass: si.kilograms(mass),
    centerOfMassBody: Object.freeze({
      x: si.meters(centerX),
      y: si.meters(centerY),
      z: si.meters(centerZ),
    }),
    inertiaTensorAboutCenterBody,
  });

  return ok(Object.freeze({
    modelVersion: CYLINDRICAL_PROPELLANT_TANK_MODEL_VERSION,
    fillFraction,
    propellantMass: si.kilograms(mass),
    component,
  }));
}
