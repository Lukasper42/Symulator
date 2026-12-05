import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import {
  US_STANDARD_ATMOSPHERE_1976,
  sampleUSStandardAtmosphere1976,
} from "../../dist/atmospheric-models/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}
function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}
function geometricAltitudeForGeopotential(z) {
  const radius = Number(US_STANDARD_ATMOSPHERE_1976.earthReferenceRadius);
  return (z * radius) / (radius - z);
}

test("COESA 1976 standard atmosphere reproduces sea-level reference conditions", () => {
  const sample = value(sampleUSStandardAtmosphere1976(si.meters(0)));
  assert.equal(sample.modelVersion, "COESA-1976");
  close(sample.temperature, 288.15, 1e-12);
  close(sample.pressure, 101325, 1e-9);
  close(sample.density, 1.225, 2e-6);
  close(sample.speedOfSound, 340.294, 0.01);
  assert.deepEqual(sample.windVelocity, { x: 0, y: 0, z: 0 });
});

test("layer boundary values follow the seven-layer COESA geopotential table", () => {
  const boundaries = [
    [11_000, 216.65, 22_632.06],
    [20_000, 216.65, 5_474.89],
    [32_000, 228.65, 868.02],
    [47_000, 270.65, 110.91],
    [51_000, 270.65, 66.94],
    [71_000, 214.65, 3.96],
  ];
  for (const [z, temperature, pressure] of boundaries) {
    const sample = value(sampleUSStandardAtmosphere1976(
      si.meters(geometricAltitudeForGeopotential(z)),
    ));
    close(sample.geopotentialAltitude, z, 1e-8);
    close(sample.temperature, temperature, 2e-8);
    // COESA table pressures are published to 0.01 Pa; integration from
    // rounded layer base values can differ by a few millipascal.
    close(sample.pressure, pressure, 0.01);
    assert.ok(sample.density > 0);
    assert.ok(sample.speedOfSound > 0);
  }
});

test("top of the exact geometric equivalent of 84.852 km is supported; outside bounds fail", () => {
  const maximumGeometricAltitude = Number(US_STANDARD_ATMOSPHERE_1976.maximumGeometricAltitude);
  const top = value(sampleUSStandardAtmosphere1976(si.meters(maximumGeometricAltitude)));
  close(top.geopotentialAltitude, 84_852, 1e-8);
  assert.ok(top.density > 0);
  const above = sampleUSStandardAtmosphere1976(si.meters(maximumGeometricAltitude + 0.01));
  assert.equal(above.ok, false);
  assert.equal(above.error.code, "atmosphere.altitude-out-of-range");
  const below = sampleUSStandardAtmosphere1976(si.meters(-1));
  assert.equal(below.ok, false);
  assert.equal(below.error.code, "atmosphere.altitude-out-of-range");
});

test("non-finite altitude is rejected as invalid input", () => {
  const result = sampleUSStandardAtmosphere1976(Number.NaN);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});
