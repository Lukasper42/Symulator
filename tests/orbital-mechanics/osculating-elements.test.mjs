import assert from "node:assert/strict";
import test from "node:test";

import { createEpoch, createTimeInstant, identifier, si } from "../../dist/foundation/index.js";
import { computeOsculatingOrbitalElements } from "../../dist/orbital-mechanics/index.js";

const mu = 3.986004418e14;
const epoch = createEpoch("2026-01-01T00:00:00Z", "UTC").value;
const at = createTimeInstant(epoch, 0).value;

function orbitalState(position, velocity) {
  return {
    at,
    primaryBody: identifier("earth"),
    referenceFrame: identifier("GCRF-reference-inertial"),
    state: {
      position: { x: si.meters(position[0]), y: si.meters(position[1]), z: si.meters(position[2]) },
      velocity: { x: si.metersPerSecond(velocity[0]), y: si.metersPerSecond(velocity[1]), z: si.metersPerSecond(velocity[2]) },
    },
  };
}

function rotatePerifocal(vector, raan, inclination, argumentOfPeriapsis) {
  const cw = Math.cos(argumentOfPeriapsis);
  const sw = Math.sin(argumentOfPeriapsis);
  const x1 = cw * vector[0] - sw * vector[1];
  const y1 = sw * vector[0] + cw * vector[1];
  const z1 = vector[2];
  const ci = Math.cos(inclination);
  const si = Math.sin(inclination);
  const x2 = x1;
  const y2 = ci * y1 - si * z1;
  const z2 = si * y1 + ci * z1;
  const co = Math.cos(raan);
  const so = Math.sin(raan);
  return [co * x2 - so * y2, so * x2 + co * y2, z2];
}

test("recovers classical elements from an independently constructed eccentric inclined orbit", () => {
  const p = 10_000_000;
  const e = 0.25;
  const inclination = 0.7;
  const raan = 1.0;
  const argumentOfPeriapsis = 0.4;
  const trueAnomaly = 0.8;
  const radius = p / (1 + e * Math.cos(trueAnomaly));
  const rPf = [radius * Math.cos(trueAnomaly), radius * Math.sin(trueAnomaly), 0];
  const velocityScale = Math.sqrt(mu / p);
  const vPf = [-velocityScale * Math.sin(trueAnomaly), velocityScale * (e + Math.cos(trueAnomaly)), 0];
  const r = rotatePerifocal(rPf, raan, inclination, argumentOfPeriapsis);
  const v = rotatePerifocal(vPf, raan, inclination, argumentOfPeriapsis);

  const result = computeOsculatingOrbitalElements(orbitalState(r, v), si.cubicMetersPerSecondSquared(mu));
  assert.equal(result.ok, true);
  assert.equal(result.value.conicSection, "elliptic");
  assert.ok(Math.abs(result.value.eccentricity - e) < 1e-12);
  assert.ok(Math.abs(result.value.semiLatusRectumMeters - p) < 1e-8);
  assert.ok(Math.abs(result.value.inclinationRadians - inclination) < 1e-12);
  assert.ok(Math.abs(result.value.rightAscensionAscendingNodeRadians - raan) < 1e-12);
  assert.ok(Math.abs(result.value.argumentOfPeriapsisRadians - argumentOfPeriapsis) < 1e-12);
  assert.ok(Math.abs(result.value.trueAnomalyRadians - trueAnomaly) < 1e-12);
});

test("represents undefined angles for a circular equatorial orbit as null", () => {
  const radius = 7_000_000;
  const circularSpeed = Math.sqrt(mu / radius);
  const result = computeOsculatingOrbitalElements(
    orbitalState([radius, 0, 0], [0, circularSpeed, 0]),
    si.cubicMetersPerSecondSquared(mu),
  );
  assert.equal(result.ok, true);
  assert.equal(result.value.conicSection, "elliptic");
  assert.ok(result.value.eccentricity < 1e-12);
  assert.equal(result.value.rightAscensionAscendingNodeRadians, null);
  assert.equal(result.value.argumentOfPeriapsisRadians, null);
  assert.equal(result.value.trueAnomalyRadians, null);
  assert.equal(result.value.trueLongitudeRadians, 0);
});

test("classifies hyperbolic escape and parabolic limit states", () => {
  const radius = 7_000_000;
  const hyperbolic = computeOsculatingOrbitalElements(
    orbitalState([radius, 0, 0], [0, Math.sqrt(2 * mu / radius) * 1.2, 0]),
    si.cubicMetersPerSecondSquared(mu),
  );
  assert.equal(hyperbolic.ok, true);
  assert.equal(hyperbolic.value.conicSection, "hyperbolic");
  assert.ok(hyperbolic.value.semiMajorAxisMeters < 0);
  assert.equal(hyperbolic.value.apoapsisRadiusMeters, null);

  const parabolic = computeOsculatingOrbitalElements(
    orbitalState([radius, 0, 0], [0, Math.sqrt(2 * mu / radius), 0]),
    si.cubicMetersPerSecondSquared(mu),
  );
  assert.equal(parabolic.ok, true);
  assert.equal(parabolic.value.conicSection, "parabolic");
  assert.equal(parabolic.value.semiMajorAxisMeters, null);
});

test("rejects radial states, invalid gravitational parameters and invalid instants", () => {
  const radial = computeOsculatingOrbitalElements(
    orbitalState([7_000_000, 0, 0], [1_000, 0, 0]),
    si.cubicMetersPerSecondSquared(mu),
  );
  assert.equal(radial.ok, false);

  const invalidMu = computeOsculatingOrbitalElements(
    orbitalState([7_000_000, 0, 0], [0, 7_500, 0]),
    si.cubicMetersPerSecondSquared(0),
  );
  assert.equal(invalidMu.ok, false);

  const invalidTime = {
    ...orbitalState([7_000_000, 0, 0], [0, 7_500, 0]),
    at: { epoch: { iso8601: "not-a-date", standard: "UTC" }, elapsed: 0 },
  };
  assert.equal(computeOsculatingOrbitalElements(invalidTime, si.cubicMetersPerSecondSquared(mu)).ok, false);
});
