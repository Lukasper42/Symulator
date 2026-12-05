import { err, ok, si } from "../foundation/index.js";
import type { DomainError, Meters, Result } from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";
import { vector3 } from "../mathematics/index.js";

const DEGREE_LIMIT = Math.PI;
const CONVERGENCE_TOLERANCE = 1e-14;
const MAX_ITERATIONS = 12;

/** WGS 84 reference ellipsoid (EPSG:7030). Lengths are metres. */
export const WGS84_ELLIPSOID = Object.freeze({
  name: "WGS 84",
  authority: "EPSG:7030",
  realizationPolicy: "WGS 84 ensemble; epoch/realization transformations are not implied",
  semiMajorAxisMeters: 6_378_137,
  inverseFlattening: 298.257_223_563,
});

export interface GeodeticCoordinate {
  /** Geodetic latitude, radians, in [-pi/2, +pi/2]. */
  readonly latitudeRadians: number;
  /** Longitude east-positive, radians, in [-pi, +pi]. */
  readonly longitudeRadians: number;
  /** Ellipsoidal height above WGS 84, metres. */
  readonly heightMeters: Meters;
}

function invalid(message: string): DomainError {
  return Object.freeze({ name: "DomainError", code: "coordinate.transform-invalid", message });
}

function finiteVector(value: Vector3<number>): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
}

function ellipsoidConstants() {
  const a = WGS84_ELLIPSOID.semiMajorAxisMeters;
  const flattening = 1 / WGS84_ELLIPSOID.inverseFlattening;
  const b = a * (1 - flattening);
  const eccentricitySquared = flattening * (2 - flattening);
  return { a, b, eccentricitySquared };
}

function validateGeodetic(value: GeodeticCoordinate): boolean {
  return (
    Number.isFinite(value.latitudeRadians) &&
    Number.isFinite(value.longitudeRadians) &&
    Number.isFinite(value.heightMeters) &&
    value.latitudeRadians >= -Math.PI / 2 &&
    value.latitudeRadians <= Math.PI / 2 &&
    value.longitudeRadians >= -DEGREE_LIMIT &&
    value.longitudeRadians <= DEGREE_LIMIT
  );
}

/** Convert WGS 84 geodetic latitude/longitude/ellipsoidal height to ECEF metres. */
export function geodeticToEcef(
  coordinate: GeodeticCoordinate,
): Result<Vector3<Meters>, DomainError> {
  if (!validateGeodetic(coordinate)) {
    return err(invalid("WGS 84 geodetic input requires finite radians/metres and latitude/longitude within their declared ranges."));
  }
  const { a, eccentricitySquared } = ellipsoidConstants();
  const sinLatitude = Math.sin(coordinate.latitudeRadians);
  const cosLatitude = Math.cos(coordinate.latitudeRadians);
  const sinLongitude = Math.sin(coordinate.longitudeRadians);
  const cosLongitude = Math.cos(coordinate.longitudeRadians);
  const primeVerticalRadius = a / Math.sqrt(1 - eccentricitySquared * sinLatitude * sinLatitude);
  const x = (primeVerticalRadius + coordinate.heightMeters) * cosLatitude * cosLongitude;
  const y = (primeVerticalRadius + coordinate.heightMeters) * cosLatitude * sinLongitude;
  const z = (primeVerticalRadius * (1 - eccentricitySquared) + coordinate.heightMeters) * sinLatitude;
  if (![x, y, z].every(Number.isFinite)) {
    return err(invalid("WGS 84 forward conversion produced a non-finite ECEF coordinate."));
  }
  return vector3(si.meters(x), si.meters(y), si.meters(z));
}

/** Convert ECEF metres to WGS 84 geodetic latitude/longitude/ellipsoidal height. */
export function ecefToGeodetic(
  position: Vector3<Meters>,
): Result<GeodeticCoordinate, DomainError> {
  if (!finiteVector(position)) return err(invalid("ECEF coordinates must be finite metres."));
  const { a, b, eccentricitySquared } = ellipsoidConstants();
  const p = Math.hypot(position.x, position.y);
  const radius = Math.hypot(p, position.z);
  if (radius < 1e-9) {
    return err(invalid("Geodetic latitude and longitude are undefined at the Earth centre."));
  }

  const longitude = p < 1e-12 ? 0 : Math.atan2(position.y, position.x);
  if (p < 1e-12) {
    return ok(Object.freeze({
      latitudeRadians: position.z >= 0 ? Math.PI / 2 : -Math.PI / 2,
      longitudeRadians: 0,
      heightMeters: si.meters(Math.abs(position.z) - b),
    }));
  }

  const secondEccentricitySquared = (a * a - b * b) / (b * b);
  const theta = Math.atan2(position.z * a, p * b);
  const sinTheta = Math.sin(theta);
  const cosTheta = Math.cos(theta);
  let latitude = Math.atan2(
    position.z + secondEccentricitySquared * b * sinTheta * sinTheta * sinTheta,
    p - eccentricitySquared * a * cosTheta * cosTheta * cosTheta,
  );
  let height = 0;
  let converged = false;

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
    const sinLatitude = Math.sin(latitude);
    const primeVerticalRadius = a / Math.sqrt(1 - eccentricitySquared * sinLatitude * sinLatitude);
    const cosLatitude = Math.cos(latitude);
    height = Math.abs(cosLatitude) > 1e-12
      ? p / cosLatitude - primeVerticalRadius
      : position.z / sinLatitude - primeVerticalRadius * (1 - eccentricitySquared);
    const denominator = p * (1 - eccentricitySquared * primeVerticalRadius /
      (primeVerticalRadius + height));
    const nextLatitude = Math.atan2(position.z, denominator);
    if (!Number.isFinite(nextLatitude) || !Number.isFinite(height)) {
      return err(invalid("ECEF inverse iteration became non-finite."));
    }
    if (Math.abs(nextLatitude - latitude) <= CONVERGENCE_TOLERANCE) {
      latitude = nextLatitude;
      converged = true;
      break;
    }
    latitude = nextLatitude;
  }

  if (!converged) return err(invalid("ECEF inverse iteration did not converge within the declared iteration limit."));
  return ok(Object.freeze({
    latitudeRadians: latitude,
    longitudeRadians: longitude,
    heightMeters: si.meters(height),
  }));
}

function geodeticBasis(coordinate: GeodeticCoordinate) {
  const sinLatitude = Math.sin(coordinate.latitudeRadians);
  const cosLatitude = Math.cos(coordinate.latitudeRadians);
  const sinLongitude = Math.sin(coordinate.longitudeRadians);
  const cosLongitude = Math.cos(coordinate.longitudeRadians);
  return {
    east: { x: -sinLongitude, y: cosLongitude, z: 0 },
    north: {
      x: -sinLatitude * cosLongitude,
      y: -sinLatitude * sinLongitude,
      z: cosLatitude,
    },
    up: {
      x: cosLatitude * cosLongitude,
      y: cosLatitude * sinLongitude,
      z: sinLatitude,
    },
  };
}

/** Rotate an ECEF displacement from the geodetic origin into local east-north-up metres. */
export function ecefDisplacementToEnu(
  displacementEcef: Vector3<Meters>,
  origin: GeodeticCoordinate,
): Result<Vector3<Meters>, DomainError> {
  if (!finiteVector(displacementEcef) || !validateGeodetic(origin)) {
    return err(invalid("ENU conversion requires finite ECEF metres and a valid WGS 84 geodetic origin."));
  }
  const basis = geodeticBasis(origin);
  return vector3(
    si.meters(displacementEcef.x * basis.east.x + displacementEcef.y * basis.east.y + displacementEcef.z * basis.east.z),
    si.meters(displacementEcef.x * basis.north.x + displacementEcef.y * basis.north.y + displacementEcef.z * basis.north.z),
    si.meters(displacementEcef.x * basis.up.x + displacementEcef.y * basis.up.y + displacementEcef.z * basis.up.z),
  );
}

/** Rotate a local east-north-up displacement into ECEF components in metres. */
export function enuDisplacementToEcef(
  displacementEnu: Vector3<Meters>,
  origin: GeodeticCoordinate,
): Result<Vector3<Meters>, DomainError> {
  if (!finiteVector(displacementEnu) || !validateGeodetic(origin)) {
    return err(invalid("ECEF conversion requires finite ENU metres and a valid WGS 84 geodetic origin."));
  }
  const basis = geodeticBasis(origin);
  return vector3(
    si.meters(displacementEnu.x * basis.east.x + displacementEnu.y * basis.north.x + displacementEnu.z * basis.up.x),
    si.meters(displacementEnu.x * basis.east.y + displacementEnu.y * basis.north.y + displacementEnu.z * basis.up.y),
    si.meters(displacementEnu.x * basis.east.z + displacementEnu.y * basis.north.z + displacementEnu.z * basis.up.z),
  );
}
