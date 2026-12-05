import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  Kelvin,
  KilogramsPerCubicMeter,
  Meters,
  MetersPerSecond,
  Pascals,
  Result,
} from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";

/**
 * COESA U.S. Standard Atmosphere 1976, seven geopotential layers, 0–84.852 km.
 * Geometric altitude is measured above the model's spherical mean-sea-level datum.
 * This is a dry, static reference atmosphere, not weather or a real-time forecast.
 */
export const US_STANDARD_ATMOSPHERE_1976 = Object.freeze({
  id: "us-standard-atmosphere-1976",
  version: "COESA-1976",
  source: "https://ntrs.nasa.gov/api/citations/20050207438/downloads/20050207438.pdf",
  sourceSection: "Appendix A, Table A1 and equations A.1–A.5",
  earthReferenceRadius: si.meters(6_356_660),
  maximumGeopotentialAltitude: si.meters(84_852),
  // Exact geometric altitude corresponding to 84.852 km geopotential altitude.
  // The source describes this as approximately 86 km geometric.
  maximumGeometricAltitude: si.meters(
    (84_852 * 6_356_660) / (6_356_660 - 84_852),
  ),
  seaLevelPressure: si.pascals(101_325),
  seaLevelTemperature: si.kelvin(288.15),
});

export interface USStandardAtmosphere1976Sample {
  readonly modelId: typeof US_STANDARD_ATMOSPHERE_1976.id;
  readonly modelVersion: typeof US_STANDARD_ATMOSPHERE_1976.version;
  readonly geometricAltitude: Meters;
  readonly geopotentialAltitude: Meters;
  readonly temperature: Kelvin;
  readonly pressure: Pascals;
  readonly density: KilogramsPerCubicMeter;
  readonly speedOfSound: MetersPerSecond;
  readonly windVelocity: Vector3<MetersPerSecond>;
}

interface AtmosphereLayer {
  readonly lowerGeopotentialAltitude: number;
  readonly upperGeopotentialAltitude: number;
  readonly lapseRate: number;
  readonly basePressure: number;
  readonly baseTemperature: number;
}

const STANDARD_GRAVITY = 9.80665;
const UNIVERSAL_GAS_CONSTANT = 8_314.32;
const AIR_MOLAR_MASS = 28.9644;
const SPECIFIC_GAS_CONSTANT = UNIVERSAL_GAS_CONSTANT / AIR_MOLAR_MASS;
const HEAT_CAPACITY_RATIO = 1.4;
const EARTH_RADIUS = Number(US_STANDARD_ATMOSPHERE_1976.earthReferenceRadius);
const MAXIMUM_GEOPOTENTIAL_ALTITUDE = Number(US_STANDARD_ATMOSPHERE_1976.maximumGeopotentialAltitude);
const MAXIMUM_GEOMETRIC_ALTITUDE =
  (MAXIMUM_GEOPOTENTIAL_ALTITUDE * EARTH_RADIUS) /
  (EARTH_RADIUS - MAXIMUM_GEOPOTENTIAL_ALTITUDE);

const LAYERS: readonly AtmosphereLayer[] = Object.freeze([
  { lowerGeopotentialAltitude: 0, upperGeopotentialAltitude: 11_000, lapseRate: -0.0065, basePressure: 101_325, baseTemperature: 288.15 },
  { lowerGeopotentialAltitude: 11_000, upperGeopotentialAltitude: 20_000, lapseRate: 0, basePressure: 22_632.06, baseTemperature: 216.65 },
  { lowerGeopotentialAltitude: 20_000, upperGeopotentialAltitude: 32_000, lapseRate: 0.001, basePressure: 5_474.89, baseTemperature: 216.65 },
  { lowerGeopotentialAltitude: 32_000, upperGeopotentialAltitude: 47_000, lapseRate: 0.0028, basePressure: 868.02, baseTemperature: 228.65 },
  { lowerGeopotentialAltitude: 47_000, upperGeopotentialAltitude: 51_000, lapseRate: 0, basePressure: 110.91, baseTemperature: 270.65 },
  { lowerGeopotentialAltitude: 51_000, upperGeopotentialAltitude: 71_000, lapseRate: -0.0028, basePressure: 66.94, baseTemperature: 270.65 },
  { lowerGeopotentialAltitude: 71_000, upperGeopotentialAltitude: 84_852, lapseRate: -0.002, basePressure: 3.96, baseTemperature: 214.65 },
]);

function atmosphereError(
  code: "validation.failed" | "atmosphere.altitude-out-of-range",
  message: string,
): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

/**
 * Sample the U.S. Standard Atmosphere 1976 using geometric altitude in metres.
 * The geopotential conversion uses the model's declared 6,356.66 km radius.
 * Heights outside the exact geometric equivalent of 84.852 km geopotential
 * altitude (approximately 86 km) are rejected, never extrapolated.
 */
export function sampleUSStandardAtmosphere1976(
  geometricAltitude: Meters,
): Result<USStandardAtmosphere1976Sample, DomainError> {
  const h = Number(geometricAltitude);
  if (!Number.isFinite(h)) {
    return err(atmosphereError("validation.failed", "Geometric altitude must be a finite SI value in metres."));
  }
  if (h < 0) {
    return err(atmosphereError("atmosphere.altitude-out-of-range", "The COESA 1976 reference profile is not defined below its sea-level datum."));
  }

  if (h > MAXIMUM_GEOMETRIC_ALTITUDE) {
    return err(atmosphereError("atmosphere.altitude-out-of-range", "The COESA 1976 implementation is bounded to 84.852 km geopotential altitude (approximately 86 km geometric)."));
  }
  // The exact inverse-boundary value can round one ULP above 84,852 m after
  // the forward conversion. The geometric bound above is authoritative, so
  // clamp only this floating-point boundary representation, never altitude.
  const geopotentialAltitude = Math.min(
    (h * EARTH_RADIUS) / (h + EARTH_RADIUS),
    MAXIMUM_GEOPOTENTIAL_ALTITUDE,
  );
  if (!Number.isFinite(geopotentialAltitude)) {
    return err(atmosphereError("validation.failed", "Geopotential altitude conversion must remain finite."));
  }

  let layer = LAYERS[LAYERS.length - 1];
  for (const candidate of LAYERS) {
    if (
      geopotentialAltitude >= candidate.lowerGeopotentialAltitude &&
      geopotentialAltitude < candidate.upperGeopotentialAltitude
    ) {
      layer = candidate;
      break;
    }
  }
  if (layer === undefined) {
    return err(atmosphereError("atmosphere.altitude-out-of-range", "No standard-atmosphere layer covers the requested altitude."));
  }

  const deltaAltitude = geopotentialAltitude - layer.lowerGeopotentialAltitude;
  const temperature = layer.baseTemperature + layer.lapseRate * deltaAltitude;
  const pressure = layer.lapseRate === 0
    ? layer.basePressure * Math.exp(
      (-STANDARD_GRAVITY * deltaAltitude) / (SPECIFIC_GAS_CONSTANT * layer.baseTemperature),
    )
    : layer.basePressure * Math.pow(
      temperature / layer.baseTemperature,
      -STANDARD_GRAVITY / (SPECIFIC_GAS_CONSTANT * layer.lapseRate),
    );
  const density = pressure / (SPECIFIC_GAS_CONSTANT * temperature);
  const speedOfSound = Math.sqrt(HEAT_CAPACITY_RATIO * SPECIFIC_GAS_CONSTANT * temperature);

  if (![temperature, pressure, density, speedOfSound].every(Number.isFinite) ||
      temperature <= 0 || pressure < 0 || density < 0 || speedOfSound <= 0) {
    return err(atmosphereError("validation.failed", "The standard-atmosphere evaluation produced a non-physical or non-finite state."));
  }

  return ok(Object.freeze({
    modelId: US_STANDARD_ATMOSPHERE_1976.id,
    modelVersion: US_STANDARD_ATMOSPHERE_1976.version,
    geometricAltitude: si.meters(h),
    geopotentialAltitude: si.meters(geopotentialAltitude),
    temperature: si.kelvin(temperature),
    pressure: si.pascals(pressure),
    density: si.kilogramsPerCubicMeter(density),
    speedOfSound: si.metersPerSecond(speedOfSound),
    windVelocity: Object.freeze({
      x: si.metersPerSecond(0),
      y: si.metersPerSecond(0),
      z: si.metersPerSecond(0),
    }),
  }));
}
