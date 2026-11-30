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
  evaluateRocketOpenSystemAngularMomentumBalance,
} from "../../dist/vehicle-models/index.js";

const epoch = createEpoch("2026-01-01T00:00:00Z", "UTC");
assert.equal(epoch.ok, true);
const instant = createTimeInstant(epoch.value, 10);
assert.equal(instant.ok, true);
const at = instant.value;

const frameA = identifier("rocket-balance-vv-reference");
const frameB = identifier("rocket-balance-vv-rotated");

function vector(values, unit) {
  return Object.freeze({
    x: unit(values[0]),
    y: unit(values[1]),
    z: unit(values[2]),
  });
}

function inertia(values) {
  return Object.freeze({
    m11: si.kilogramSquareMeters(values[0]),
    m12: si.kilogramSquareMeters(values[1]),
    m13: si.kilogramSquareMeters(values[2]),
    m21: si.kilogramSquareMeters(values[3]),
    m22: si.kilogramSquareMeters(values[4]),
    m23: si.kilogramSquareMeters(values[5]),
    m31: si.kilogramSquareMeters(values[6]),
    m32: si.kilogramSquareMeters(values[7]),
    m33: si.kilogramSquareMeters(values[8]),
  });
}

function inertiaRate(values) {
  return Object.freeze({
    m11: values[0],
    m12: values[1],
    m13: values[2],
    m21: values[3],
    m22: values[4],
    m23: values[5],
    m31: values[6],
    m32: values[7],
    m33: values[8],
  });
}

function rotateZ90([x, y, z]) {
  return [-y, x, z];
}

function rotateTensorZ90(values) {
  const [a, b, c, d, e, f, g, h, i] = values;
  return [e, -d, -f, -b, a, c, -h, g, i];
}

function makeRequest(bodyFrame, rotated = false) {
  const transformVector = rotated ? rotateZ90 : (values) => values;
  const transformTensor = rotated ? rotateTensorZ90 : (values) => values;
  const aggregate = Object.freeze({
    modelVersion: AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION,
    bodyFrame,
    at,
    mass: si.kilograms(12),
    massRate: si.kilogramsPerSecond(-0.4),
    centerOfMass: vector(
      transformVector([0.5, -0.25, 0.75]),
      si.meters,
    ),
    inertiaTensor: inertia(transformTensor([
      4, 1, 0,
      1, 3, 0,
      0, 0, 2,
    ])),
    centerOfMassRateBody: vector(
      transformVector([0.1, 0.2, -0.1]),
      si.metersPerSecond,
    ),
    inertiaTensorRateBody: inertiaRate(transformTensor([
      0.5, 0.25, 0,
      0.25, -0.5, 0,
      0, 0, 0.2,
    ])),
  });

  return Object.freeze({
    exhaust: Object.freeze({
      aggregateMassPropertyRates: aggregate,
      bodyFrame,
      at,
      bodyAngularVelocityBody: vector(
        transformVector([1, -2, 0.5]),
        si.radiansPerSecond,
      ),
      nozzleExitPositionBodyReference: vector(
        transformVector([2, -1, 1.75]),
        si.meters,
      ),
      nozzleExitPositionRateBodyReference: vector(
        transformVector([0.3, 0.1, 0.2]),
        si.metersPerSecond,
      ),
      exhaustVelocityRelativeToNozzleBody: vector(
        transformVector([3, 1, -2]),
        si.metersPerSecond,
      ),
      outgoingMassFlowRate: si.kilogramsPerSecond(0.4),
    }),
    internalAngularMomentum: Object.freeze({
      modelId: identifier("synthetic-internal-angular-momentum"),
      modelVersion: "synthetic-fixed-reference-v1",
      bodyFrame,
      at,
      angularMomentumBody: vector(
        transformVector([0.5, -1, 2]),
        si.kilogramSquareMetersPerSecond,
      ),
      angularMomentumRateBody: vector(
        transformVector([0.1, -0.2, 0.3]),
        si.newtonMeters,
      ),
    }),
    externalMoment: Object.freeze({
      modelId: identifier("synthetic-non-flux-external-moment"),
      modelVersion: "synthetic-non-flux-moment-v1",
      bodyFrame,
      at,
      momentExcludingExhaustFluxBody: vector(
        transformVector([2, -1, 3]),
        si.newtonMeters,
      ),
    }),
    relativeDeterminantTolerance: 1e-12,
  });
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 3e-12) {
  const allowed = tolerance * Math.max(1, Math.abs(expected));
  assert.ok(
    Math.abs(actual - expected) <= allowed,
    "Expected " + actual + " to be within " + allowed + " of " + expected,
  );
}

function assertVector(actual, expected) {
  close(actual.x, expected[0]);
  close(actual.y, expected[1]);
  close(actual.z, expected[2]);
}

function components(value) {
  return [value.x, value.y, value.z];
}

test("single-outlet open-system balance matches an independent non-diagonal scalar oracle", () => {
  const result = value(
    evaluateRocketOpenSystemAngularMomentumBalance(makeRequest(frameA)),
  );

  // I*omega = (2, -5, 1); H = I*omega + H_internal = (2.5, -6, 3).
  // omega x H = (-3, -1.75, -1); dot(I)*omega = (0, 1.25, 0.1).
  // r = p_exit - R = (1.5, -0.75, 1) m.
  // rDot = pDot_exit - RDot = (0.2, -0.1, 0.3) m/s.
  // omega x r = (-1.625, -0.25, 2.25) m/s.
  // v = omega x r + rDot + u = (1.575, 0.65, 0.55) m/s.
  // r x v = (-1.0625, 0.75, 2.15625) m^2/s.
  // mdot*(r x v) = (-0.425, 0.3, 0.8625) N m.
  // M_nonflux - dot(I)*omega - dot(H_internal) - omega x H - Phi_out
  //   = (5.325, -0.6, 2.7375) N m.
  // Solving [[4,1],[1,3]]*[alpha_x,alpha_y]=(5.325,-0.6), det=11;
  // alpha_z = 2.7375/2.
  assertVector(result.angularMomentumBody, [2.5, -6, 3]);
  assertVector(result.gyroscopicMomentBody, [-3, -1.75, -1]);
  assertVector(result.inertiaRateMomentBody, [0, 1.25, 0.1]);
  assertVector(result.internalAngularMomentumRateBody, [0.1, -0.2, 0.3]);
  assertVector(result.outgoingAngularMomentumFluxBody, [-0.425, 0.3, 0.8625]);
  assertVector(result.effectiveMomentBody, [5.325, -0.6, 2.7375]);
  assertVector(result.angularAccelerationBody, [
    16.575 / 11,
    -7.725 / 11,
    1.36875,
  ]);
  assert.equal(result.bodyFrame, frameA);
  assert.deepEqual(result.at, at);
});

test("single-outlet balance is covariant under a proper body-axis rotation", () => {
  const original = value(
    evaluateRocketOpenSystemAngularMomentumBalance(makeRequest(frameA)),
  );
  const rotated = value(
    evaluateRocketOpenSystemAngularMomentumBalance(makeRequest(frameB, true)),
  );

  const vectorFields = [
    "angularMomentumBody",
    "gyroscopicMomentBody",
    "inertiaRateMomentBody",
    "internalAngularMomentumRateBody",
    "outgoingAngularMomentumFluxBody",
    "effectiveMomentBody",
    "angularAccelerationBody",
  ];
  for (const field of vectorFields) {
    assertVector(rotated[field], rotateZ90(components(original[field])));
  }
  assert.equal(rotated.bodyFrame, frameB);
  assert.deepEqual(rotated.at, at);
});
