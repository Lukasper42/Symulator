import assert from "node:assert/strict";
import test from "node:test";

import {
  createEpoch,
  createTimeInstant,
  si,
} from "../../dist/foundation/index.js";
import {
  celestialIntermediateToTerrestrialMatrix,
  createIersEopDataset,
  ecefDisplacementToEnu,
  ecefToGeodetic,
  enuDisplacementToEcef,
  geodeticToEcef,
  interpolateIersEop,
  parseIersC04DailyText,
  resolveIersEopAt,
  WGS84_ELLIPSOID,
} from "../../dist/coordinate-systems/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

function record(mjdUtc, xPole, yPole, dut1, dX, dY, sigma = 0.001) {
  return {
    mjdUtc,
    xPoleArcseconds: xPole,
    yPoleArcseconds: yPole,
    ut1MinusUtcSeconds: dut1,
    dXArcseconds: dX,
    dYArcseconds: dY,
    sigmaXPoleArcseconds: sigma,
    sigmaYPoleArcseconds: sigma * 2,
    sigmaUt1MinusUtcSeconds: sigma / 10,
    sigmaDXArcseconds: sigma * 3,
    sigmaDYArcseconds: sigma * 4,
    quality: "observed",
  };
}

test("WGS 84 geodetic conversion matches equatorial and polar reference values", () => {
  assert.equal(WGS84_ELLIPSOID.semiMajorAxisMeters, 6378137);
  const equator = value(geodeticToEcef({
    latitudeRadians: 0,
    longitudeRadians: 0,
    heightMeters: si.meters(0),
  }));
  close(equator.x, 6378137, 1e-9);
  close(equator.y, 0, 1e-9);
  close(equator.z, 0, 1e-9);

  const pole = value(geodeticToEcef({
    latitudeRadians: Math.PI / 2,
    longitudeRadians: 0,
    heightMeters: si.meters(0),
  }));
  close(pole.x, 0, 1e-8);
  close(pole.z, 6356752.314245179, 1e-6);

  const recovered = value(ecefToGeodetic(equator));
  close(recovered.latitudeRadians, 0);
  close(recovered.longitudeRadians, 0);
  close(recovered.heightMeters, 0);
});

test("WGS 84 ECEF inverse is stable for a non-trivial geodetic point", () => {
  const source = {
    latitudeRadians: 46.4983 * Math.PI / 180,
    longitudeRadians: 11.3548 * Math.PI / 180,
    heightMeters: si.meters(1245.6),
  };
  const ecef = value(geodeticToEcef(source));
  const inverse = value(ecefToGeodetic(ecef));
  close(inverse.latitudeRadians, source.latitudeRadians, 1e-12);
  close(inverse.longitudeRadians, source.longitudeRadians, 1e-12);
  close(inverse.heightMeters, source.heightMeters, 1e-6);
});

test("local ENU axes at the equator are east, north, and up in the documented order", () => {
  const origin = {
    latitudeRadians: 0,
    longitudeRadians: 0,
    heightMeters: si.meters(0),
  };
  const ecefDisplacement = { x: si.meters(10), y: si.meters(20), z: si.meters(30) };
  const enu = value(ecefDisplacementToEnu(ecefDisplacement, origin));
  close(enu.x, 20);
  close(enu.y, 30);
  close(enu.z, 10);
  const recovered = value(enuDisplacementToEcef(enu, origin));
  close(recovered.x, 10);
  close(recovered.y, 20);
  close(recovered.z, 30);
});

test("geodetic conversion rejects undefined centre and out-of-range coordinates", () => {
  assert.equal(ecefToGeodetic({ x: si.meters(0), y: si.meters(0), z: si.meters(0) }).ok, false);
  assert.equal(geodeticToEcef({
    latitudeRadians: Math.PI,
    longitudeRadians: 0,
    heightMeters: si.meters(0),
  }).ok, false);
});

test("IERS EOP dataset validates provenance, interpolation, uncertainty, and validity", () => {
  const dataset = value(createIersEopDataset({
    sourceUrl: "https://datacenter.iers.org/data/254/eopc04_20u24.1962-now.txt",
    series: "EOP 20u24 C04 IAU2000A dX dY 0hUTC",
    dataVersion: "fixture-2026-11-21",
    publishedAt: "2026-11-21",
    records: [
      record(60000, 0.1, 0.2, 0.3, 0.004, 0.005, 0.001),
      record(60001, 0.3, 0.4, 0.5, 0.008, 0.009, 0.002),
    ],
  }));
  assert.equal(dataset.convention, "IERS-2010 / IAU 2000A");
  assert.equal(dataset.validity.startMjdUtc, 60000);
  const midpoint = value(interpolateIersEop(dataset, 60000.5));
  close(midpoint.xPoleArcseconds, 0.2);
  close(midpoint.yPoleArcseconds, 0.3);
  close(midpoint.ut1MinusUtcSeconds, 0.4);
  close(midpoint.dXArcseconds, 0.006);
  assert.equal(midpoint.sigmaXPoleArcseconds, 0.002);
  assert.equal(midpoint.interpolation, "linear");
  assert.equal(interpolateIersEop(dataset, 59999).ok, false);
});

test("IERS C04 parser reads the documented daily dX/dY column layout", () => {
  const line1 = "2023 2 25 0 60000 0.1 0.2 0.3 0.004 0.005 0 0 0.0001 0.00001 0.00002 0.00003 0.00004 0.00005 0 0 0";
  const line2 = "2023 2 26 0 60001 0.2 0.3 0.4 0.005 0.006 0 0 0.0001 0.00002 0.00003 0.00004 0.00005 0.00006 0 0 0";
  const dataset = value(parseIersC04DailyText(line1 + "\n" + line2, {
    dataVersion: "C04-20u24-test",
    publishedAt: "2026-11-21",
  }));
  assert.equal(dataset.records.length, 2);
  assert.equal(dataset.records[0].mjdUtc, 60000);
  assert.equal(dataset.records[0].sigmaDXArcseconds, 0.00004);
  assert.equal(parseIersC04DailyText(line1.replace(" 0 60000 ", " 12 60000 ") + "\n" + line2, {
    dataVersion: "bad-hour",
    publishedAt: "2026-11-21",
  }).ok, false);
});


test("IERS C04 parser accepts the official fixed-width ASCII record format", () => {
  const fixed = [
    ["2023", 4], ["2", 4], ["25", 4], ["0", 4],
    ["60000.00", 10], ["0.100000", 12], ["0.200000", 12],
    ["0.3000000", 12], ["0.004000", 12], ["0.005000", 12],
    ["0.000100", 12], ["0.000200", 12], ["0.0003000", 12],
    ["0.000010", 12], ["0.000020", 12], ["0.0000300", 12],
    ["0.000040", 12], ["0.000050", 12], ["0.000060", 12],
    ["0.000070", 12], ["0.000080", 12],
  ].map(([value, width]) => String(value).padStart(Number(width), " ")).join("");
  assert.equal(fixed.length, 218);
  const fixedNextDay = fixed.slice(0, 8) + String("26").padStart(4, " ") +
    fixed.slice(12, 16) + String("60001.00").padStart(10, " ") + fixed.slice(26);
  const dataset = value(parseIersC04DailyText(fixed + "\n" + fixedNextDay, {
    dataVersion: "eopc04.1962-now / 2026-11-21",
    publishedAt: "2026-11-21",
  }));
  assert.equal(dataset.records[0].mjdUtc, 60000);
  assert.equal(dataset.records[0].xPoleArcseconds, 0.1);
  assert.equal(dataset.records[0].ut1MinusUtcSeconds, 0.3);
  assert.equal(dataset.records[0].sigmaDXArcseconds, 0.00004);
});

test("IERS EOP can be resolved for an explicit UTC instant with provenance retained", () => {
  const epoch = value(createEpoch("2023-02-25T12:00:00Z", "UTC"));
  const instant = value(createTimeInstant(epoch, 0));
  const dataset = value(createIersEopDataset({
    sourceUrl: "https://datacenter.iers.org/data/254/eopc04_20u24.1962-now.txt",
    series: "EOP 20u24 C04 IAU2000A dX dY 0hUTC",
    dataVersion: "test-60000-to-60001",
    publishedAt: "2026-11-21",
    records: [record(60000, 0, 0, 0, 0, 0), record(60001, 0, 0, 0, 0, 0)],
  }));
  const resolved = value(resolveIersEopAt(dataset, instant));
  close(resolved.mjdUtc, 60000.5, 1e-9);
  assert.equal(resolved.datasetVersion, "test-60000-to-60001");
});


test("CIRS to ITRS Earth rotation agrees with an independent SOFA ERA00 reference", () => {
  const sample = {
    ...record(54388, 0, 0, 0, 0, 0),
    datasetVersion: "sofa-era00-reference",
    datasetSeries: "SOFA iauEra00 reference case",
    interpolation: "exact",
    sigmaPolicy: "maximum-of-bracketing-records",
    timeScaleConversionUncertaintySeconds: 0,
  };
  const matrix = value(celestialIntermediateToTerrestrialMatrix(sample));
  const referenceEra = 0.40228372400281165;
  const sPrime = -47e-6 * Math.PI / (180 * 3_600) *
    (54388 - 51_544.5) / 36_525;
  const expectedCirsToItrsAngle = referenceEra + sPrime;
  close(matrix.m11, Math.cos(expectedCirsToItrsAngle), 1e-12);
  close(matrix.m12, Math.sin(expectedCirsToItrsAngle), 1e-12);
  close(matrix.m21, -Math.sin(expectedCirsToItrsAngle), 1e-12);
  close(matrix.m22, Math.cos(expectedCirsToItrsAngle), 1e-12);
  close(matrix.m33, 1, 1e-14);
});

test("CIRS to ITRS matrix uses the IERS Earth rotation angle and polar-motion chain", () => {
  const sample = {
    ...record(51544.5, 0, 0, 0, 0, 0),
    datasetVersion: "reference-fixture",
    datasetSeries: "IERS 2010 CIO test",
    interpolation: "exact",
    sigmaPolicy: "maximum-of-bracketing-records",
    timeScaleConversionUncertaintySeconds: 0,
  };
  const matrix = value(celestialIntermediateToTerrestrialMatrix(sample));
  const eraTurns = 0.7790572732640;
  const angle = 2 * Math.PI * eraTurns;
  close(matrix.m11, Math.cos(angle), 1e-14);
  close(matrix.m12, Math.sin(angle), 1e-14);
  close(matrix.m21, -Math.sin(angle), 1e-14);
  close(matrix.m22, Math.cos(angle), 1e-14);
  close(matrix.m33, 1, 1e-14);
});
