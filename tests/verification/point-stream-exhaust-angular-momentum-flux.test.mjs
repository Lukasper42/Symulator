import assert from "node:assert/strict";
import test from "node:test";
import {
  createEpoch,
  createTimeInstant,
  identifier,
  si,
} from "../../dist/foundation/index.js";
import {
  AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
  evaluatePointStreamExhaustAngularMomentumFlux,
} from "../../dist/vehicle-models/index.js";

const epoch = createEpoch("2026-01-01T00:00:00Z", "UTC");
assert.equal(epoch.ok, true);
const instant = createTimeInstant(epoch.value, 12.5);
assert.equal(instant.ok, true);
const at = instant.value;

function vector(values, unit) {
  return Object.freeze({
    x: unit(values[0]),
    y: unit(values[1]),
    z: unit(values[2]),
  });
}

function close(actual, expected) {
  const tolerance = 1e-12 * Math.max(1, Math.abs(expected));
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `Expected ${actual} to be within ${tolerance} of ${expected}`,
  );
}

const identityInertia = Object.freeze({
  m11: si.kilogramSquareMeters(1), m12: 0, m13: 0,
  m21: 0, m22: si.kilogramSquareMeters(1), m23: 0,
  m31: 0, m32: 0, m33: si.kilogramSquareMeters(1),
});
const zeroInertiaRate = Object.freeze({
  m11: 0, m12: 0, m13: 0,
  m21: 0, m22: 0, m23: 0,
  m31: 0, m32: 0, m33: 0,
});

function aggregateRates(frame, center, centerRate) {
  return Object.freeze({
    modelVersion: AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
    bodyFrame: frame,
    at,
    mass: si.kilograms(10),
    massRate: si.kilogramsPerSecond(-0.25),
    centerOfMass: vector(center, si.meters),
    inertiaTensor: identityInertia,
    centerOfMassRateBody: vector(centerRate, si.metersPerSecond),
    inertiaTensorRateBody: zeroInertiaRate,
  });
}

function rotateZ90([x, y, z]) {
  return [-y, x, z];
}

function makeRequest(frame, rotate = (values) => values) {
  return Object.freeze({
    aggregateMassPropertyRates: aggregateRates(
      frame,
      rotate([1, 2, -1]),
      rotate([0, 0, 0]),
    ),
    bodyFrame: frame,
    at,
    bodyAngularVelocityBody: vector(
      rotate([1, 2, -1]),
      si.radiansPerSecond,
    ),
    nozzleExitPositionBodyReference: vector(
      rotate([3, 1, 2]),
      si.meters,
    ),
    nozzleExitPositionRateBodyReference: vector(
      rotate([0.5, -0.5, 1]),
      si.metersPerSecond,
    ),
    exhaustVelocityRelativeToNozzleBody: vector(
      rotate([4, 2, -6]),
      si.metersPerSecond,
    ),
    outgoingMassFlowRate: si.kilogramsPerSecond(0.25),
  });
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

test("non-axis-aligned point-stream flux matches an independent scalar oracle", () => {
  const frame = identifier("vehicle-body-vv-reference");
  const result = value(
    evaluatePointStreamExhaustAngularMomentumFlux(makeRequest(frame)),
  );

  // r = (2, -1, 3) m; omega x r = (5, -5, -5) m/s.
  // v = omega x r + rDot + u = (9.5, -3.5, -10) m/s.
  // r x v = (20.5, 48.5, 2.5) m^2/s.
  // mdot * (r x v) = (5.125, 12.125, 0.625) N m.
  close(result.nozzleExitPositionFromVehicleCenterOfMassBody.x, 2);
  close(result.nozzleExitPositionFromVehicleCenterOfMassBody.y, -1);
  close(result.nozzleExitPositionFromVehicleCenterOfMassBody.z, 3);
  close(result.exhaustVelocityRelativeToVehicleCenterOfMassBody.x, 9.5);
  close(result.exhaustVelocityRelativeToVehicleCenterOfMassBody.y, -3.5);
  close(result.exhaustVelocityRelativeToVehicleCenterOfMassBody.z, -10);
  close(result.outgoingAngularMomentumFluxBody.x, 5.125);
  close(result.outgoingAngularMomentumFluxBody.y, 12.125);
  close(result.outgoingAngularMomentumFluxBody.z, 0.625);
});

test("point-stream angular-momentum flux is covariant under a proper body-axis rotation", () => {
  const originalFrame = identifier("vehicle-body-vv-original");
  const rotatedFrame = identifier("vehicle-body-vv-rotated");
  const original = value(
    evaluatePointStreamExhaustAngularMomentumFlux(
      makeRequest(originalFrame),
    ),
  );
  const rotated = value(
    evaluatePointStreamExhaustAngularMomentumFlux(
      makeRequest(rotatedFrame, rotateZ90),
    ),
  );
  const expected = rotateZ90([
    original.outgoingAngularMomentumFluxBody.x,
    original.outgoingAngularMomentumFluxBody.y,
    original.outgoingAngularMomentumFluxBody.z,
  ]);

  // For a proper rotation Q, (Q r) x (Q v) = Q (r x v).
  close(rotated.outgoingAngularMomentumFluxBody.x, expected[0]);
  close(rotated.outgoingAngularMomentumFluxBody.y, expected[1]);
  close(rotated.outgoingAngularMomentumFluxBody.z, expected[2]);
  close(rotated.outgoingAngularMomentumFluxBody.x, -12.125);
  close(rotated.outgoingAngularMomentumFluxBody.y, 5.125);
  close(rotated.outgoingAngularMomentumFluxBody.z, 0.625);
});
