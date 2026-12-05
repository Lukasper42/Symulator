import { err, isValidEpoch, ok } from "../foundation/index.js";
import type { CubicMetersPerSecondSquared, DomainError } from "../foundation/index.js";
import type { OrbitalState } from "./contracts.js";

export type ConicSection = "elliptic" | "parabolic" | "hyperbolic";

/** Instantaneous osculating two-body elements; singular classical angles are null, never assumed to be zero. */
export interface OsculatingOrbitalElements {
  readonly primaryBody: OrbitalState["primaryBody"];
  readonly referenceFrame: OrbitalState["referenceFrame"];
  readonly at: OrbitalState["at"];
  readonly conicSection: ConicSection;
  readonly gravitationalParameterMetersCubedPerSecondSquared: number;
  readonly specificOrbitalEnergyJoulesPerKilogram: number;
  readonly specificAngularMomentumMetersSquaredPerSecond: number;
  readonly eccentricity: number;
  readonly semiLatusRectumMeters: number;
  /** Negative for hyperbolic trajectories; null in the parabolic limit. */
  readonly semiMajorAxisMeters: number | null;
  readonly periapsisRadiusMeters: number;
  /** Null for parabolic and hyperbolic trajectories. */
  readonly apoapsisRadiusMeters: number | null;
  readonly inclinationRadians: number;
  readonly rightAscensionAscendingNodeRadians: number | null;
  readonly argumentOfPeriapsisRadians: number | null;
  readonly trueAnomalyRadians: number | null;
  readonly argumentOfLatitudeRadians: number | null;
  readonly trueLongitudeRadians: number | null;
  readonly longitudeOfPeriapsisRadians: number | null;
}

function orbitalError(message: string): DomainError {
  return Object.freeze({ name: "DomainError", code: "validation.failed", message });
}
function cross(a: readonly number[], b: readonly number[]): readonly [number, number, number] {
  return [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
}
function dot(a: readonly number[], b: readonly number[]): number {
  return (a[0]! * b[0]! + a[1]! * b[1]!) + a[2]! * b[2]!;
}
function norm(a: readonly number[]): number {
  return Math.hypot(a[0]!, a[1]!, a[2]!);
}
function wrapPositive(angle: number): number {
  const fullTurn = 2 * Math.PI;
  return ((angle % fullTurn) + fullTurn) % fullTurn;
}
function orientedAngle(from: readonly number[], to: readonly number[], normalUnit: readonly number[]): number {
  return wrapPositive(Math.atan2(dot(cross(from, to), normalUnit), dot(from, to)));
}

/**
 * Compute osculating classical elements for an instantaneous Cartesian state.
 * The caller must supply position/velocity relative to the selected primary in
 * a suitable inertial frame. This is not an orbit propagator.
 */
export function computeOsculatingOrbitalElements(
  state: OrbitalState,
  gravitationalParameter: CubicMetersPerSecondSquared,
  singularityTolerance = 1e-10,
): { readonly ok: true; readonly value: OsculatingOrbitalElements } |
   { readonly ok: false; readonly error: DomainError } {
  if (state === null || typeof state !== "object" || state.state === null || typeof state.state !== "object") {
    return err(orbitalError("Orbital elements require a complete Cartesian orbital state."));
  }
  const mu = Number(gravitationalParameter);
  const r = [state.state.position.x, state.state.position.y, state.state.position.z] as const;
  const v = [state.state.velocity.x, state.state.velocity.y, state.state.velocity.z] as const;
  const radius = norm(r);
  const speed = norm(v);
  if (
    !Number.isFinite(mu) || mu <= 0 ||
    !Number.isFinite(singularityTolerance) || singularityTolerance <= 0 || singularityTolerance >= 1 ||
    ![...r, ...v, radius, speed, Number(state.at.elapsed)].every(Number.isFinite) ||
    radius <= 0 || state.at.elapsed < 0 || !isValidEpoch(state.at.epoch) ||
    typeof state.primaryBody !== "string" || state.primaryBody.length === 0 ||
    typeof state.referenceFrame !== "string" || state.referenceFrame.length === 0
  ) {
    return err(orbitalError("Osculating elements require finite SI position/velocity, a valid instant, a positive gravitational parameter, and explicit body/frame IDs."));
  }

  const angularMomentum = cross(r, v);
  const hMagnitude = norm(angularMomentum);
  if (!Number.isFinite(hMagnitude) || hMagnitude <= singularityTolerance * Math.max(1, radius * speed)) {
    return err(orbitalError("Radial or near-radial states do not define a stable orbital plane."));
  }
  const hUnit = angularMomentum.map((component) => component / hMagnitude);
  const node = [-angularMomentum[1]!, angularMomentum[0]!, 0] as const;
  const nodeMagnitude = norm(node);
  const equatorial = nodeMagnitude <= singularityTolerance * hMagnitude;

  const velocityCrossMomentum = cross(v, angularMomentum);
  const eccentricityVector = velocityCrossMomentum.map((component, index) => component / mu - r[index]! / radius);
  const eccentricity = norm(eccentricityVector);
  if (!Number.isFinite(eccentricity)) return err(orbitalError("Eccentricity calculation produced a non-finite result."));

  const circular = eccentricity <= singularityTolerance;
  const specificEnergy = speed * speed / 2 - mu / radius;
  const energyTolerance = singularityTolerance * Math.max(mu / radius, speed * speed / 2, Number.MIN_VALUE);
  const conicSection: ConicSection =
    specificEnergy < -energyTolerance ? "elliptic" :
    specificEnergy > energyTolerance ? "hyperbolic" : "parabolic";
  const semiLatusRectum = hMagnitude * hMagnitude / mu;
  const semiMajorAxis = conicSection === "parabolic" ? null : -mu / (2 * specificEnergy);
  const periapsis = semiLatusRectum / (1 + eccentricity);
  const apoapsis = conicSection === "elliptic" && semiMajorAxis !== null
    ? semiMajorAxis * (1 + eccentricity)
    : null;
  const inclination = Math.acos(Math.max(-1, Math.min(1, hUnit[2]!)));
  const rightAscension = equatorial ? null : wrapPositive(Math.atan2(node[1], node[0]));

  let argumentOfPeriapsis: number | null = null;
  let trueAnomaly: number | null = null;
  let argumentOfLatitude: number | null = null;
  let trueLongitude: number | null = null;
  let longitudeOfPeriapsis: number | null = null;

  if (!circular) {
    if (!equatorial) {
      const nodeUnit = node.map((component) => component / nodeMagnitude);
      argumentOfPeriapsis = orientedAngle(
        nodeUnit,
        eccentricityVector.map((component) => component / eccentricity),
        hUnit,
      );
    } else {
      longitudeOfPeriapsis = wrapPositive(Math.atan2(
        eccentricityVector[1]! * Math.sign(hUnit[2]!), eccentricityVector[0]!,
      ));
    }
    trueAnomaly = orientedAngle(
      eccentricityVector.map((component) => component / eccentricity),
      r.map((component) => component / radius),
      hUnit,
    );
  } else if (!equatorial) {
    const nodeUnit = node.map((component) => component / nodeMagnitude);
    argumentOfLatitude = orientedAngle(nodeUnit, r.map((component) => component / radius), hUnit);
  } else {
    trueLongitude = wrapPositive(Math.atan2(r[1]! * Math.sign(hUnit[2]!), r[0]!));
  }

  const finiteValues = [
    specificEnergy, hMagnitude, eccentricity, semiLatusRectum, periapsis, inclination,
    ...(semiMajorAxis === null ? [] : [semiMajorAxis]),
    ...(apoapsis === null ? [] : [apoapsis]),
    ...(rightAscension === null ? [] : [rightAscension]),
    ...(argumentOfPeriapsis === null ? [] : [argumentOfPeriapsis]),
    ...(trueAnomaly === null ? [] : [trueAnomaly]),
    ...(argumentOfLatitude === null ? [] : [argumentOfLatitude]),
    ...(trueLongitude === null ? [] : [trueLongitude]),
    ...(longitudeOfPeriapsis === null ? [] : [longitudeOfPeriapsis]),
  ];
  if (!finiteValues.every(Number.isFinite) || periapsis <= 0 || semiLatusRectum <= 0) {
    return err(orbitalError("Osculating orbital elements exceeded the finite Float64 range."));
  }

  return ok(Object.freeze({
    primaryBody: state.primaryBody,
    referenceFrame: state.referenceFrame,
    at: state.at,
    conicSection,
    gravitationalParameterMetersCubedPerSecondSquared: mu,
    specificOrbitalEnergyJoulesPerKilogram: specificEnergy,
    specificAngularMomentumMetersSquaredPerSecond: hMagnitude,
    eccentricity,
    semiLatusRectumMeters: semiLatusRectum,
    semiMajorAxisMeters: semiMajorAxis,
    periapsisRadiusMeters: periapsis,
    apoapsisRadiusMeters: apoapsis,
    inclinationRadians: inclination,
    rightAscensionAscendingNodeRadians: rightAscension,
    argumentOfPeriapsisRadians: argumentOfPeriapsis,
    trueAnomalyRadians: trueAnomaly,
    argumentOfLatitudeRadians: argumentOfLatitude,
    trueLongitudeRadians: trueLongitude,
    longitudeOfPeriapsisRadians: longitudeOfPeriapsis,
  }));
}
