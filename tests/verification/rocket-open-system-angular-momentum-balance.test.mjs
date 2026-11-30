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
  evaluateAggregateMassPropertyRates,
  evaluateRocketOpenSystemAngularMomentumBalance,
  POINT_STREAM_EXHAUST_ANGULAR_MOMENTUM_FLUX_MODEL_VERSION,
  ROCKET_OPEN_SYSTEM_ANGULAR_MOMENTUM_BALANCE_MODEL_VERSION,
} from "../../dist/vehicle-models/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 1e-12) {
  const allowed = tolerance * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= allowed,
    "Expected " + actual + " to be within " + allowed + " of " + expected);
}

const epoch = value(createEpoch("2026-01-01T00:00:00Z", "UTC"));
const at = value(createTimeInstant(epoch, 10));
const later = value(createTimeInstant(epoch, 11));
const bodyFrame = identifier("rocket-balance-body");
const internalModelId = identifier("internal-angular-momentum-test");
const externalModelId = identifier("external-moment-test");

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
    m11: values[0], m12: values[1], m13: values[2],
    m21: values[3], m22: values[4], m23: values[5],
    m31: values[6], m32: values[7], m33: values[8],
  });
}

const zeroRate = inertiaRate([0, 0, 0, 0, 0, 0, 0, 0, 0]);

function aggregate(inertiaValues = [2, 0, 0, 0, 3, 0, 0, 0, 4], rate = zeroRate) {
  return value(evaluateAggregateMassPropertyRates([Object.freeze({
    id: "vehicle",
    mass: si.kilograms(10),
    centerOfMassBody: vector([0, 0, 0], si.meters),
    inertiaTensorAboutCenterBody: inertia(inertiaValues),
    massRate: si.kilogramsPerSecond(0),
    centerOfMassRateBody: vector([0, 0, 0], si.metersPerSecond),
    inertiaTensorRateAboutCenterBody: rate,
  })], bodyFrame, at));
}

function internalSample(
  angularMomentum = [0, 0, 0],
  angularMomentumRate = [0, 0, 0],
  instant = at,
  frame = bodyFrame,
) {
  return Object.freeze({
    modelId: internalModelId,
    modelVersion: "internal-angular-momentum-test-v1",
    bodyFrame: frame,
    at: instant,
    angularMomentumBody: vector(angularMomentum, si.kilogramSquareMetersPerSecond),
    angularMomentumRateBody: vector(angularMomentumRate, si.newtonMeters),
  });
}

function externalSample(moment = [0, 0, 0], instant = at, frame = bodyFrame) {
  return Object.freeze({
    modelId: externalModelId,
    modelVersion: "external-moment-test-v1",
    bodyFrame: frame,
    at: instant,
    momentExcludingExhaustFluxBody: vector(moment, si.newtonMeters),
  });
}

function exhaustRequest(
  massProperties,
  omega = [0, 0, 0],
  massFlowRate = 0,
  nozzlePosition = [0, 0, 1],
  exhaustVelocity = [1, 0, 0],
) {
  return Object.freeze({
    aggregateMassPropertyRates: massProperties,
    bodyFrame,
    at,
    bodyAngularVelocityBody: vector(omega, si.radiansPerSecond),
    nozzleExitPositionBodyReference: vector(nozzlePosition, si.meters),
    nozzleExitPositionRateBodyReference: vector([0, 0, 0], si.metersPerSecond),
    exhaustVelocityRelativeToNozzleBody: vector(exhaustVelocity, si.metersPerSecond),
    outgoingMassFlowRate: si.kilogramsPerSecond(massFlowRate),
  });
}

function evaluate(
  massProperties,
  omega,
  externalMoment,
  internal = internalSample(),
  massFlowRate = 0,
  nozzlePosition = [0, 0, 1],
  exhaustVelocity = [1, 0, 0],
  tolerance = 1e-12,
) {
  return evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust: exhaustRequest(
      massProperties,
      omega,
      massFlowRate,
      nozzlePosition,
      exhaustVelocity,
    ),
    internalAngularMomentum: internal,
    externalMoment,
    relativeDeterminantTolerance: tolerance,
  });
}

test("spherical inertia maps a known applied moment to angular acceleration", () => {
  const result = value(evaluate(
    aggregate([2, 0, 0, 0, 2, 0, 0, 0, 2]),
    [1, 2, 3],
    externalSample([2, 4, 6]),
  ));

  close(result.angularAccelerationBody.x, 1);
  close(result.angularAccelerationBody.y, 2);
  close(result.angularAccelerationBody.z, 3);
  close(result.gyroscopicMomentBody.x, 0);
  close(result.gyroscopicMomentBody.y, 0);
  close(result.gyroscopicMomentBody.z, 0);
  assert.equal(result.modelVersion, ROCKET_OPEN_SYSTEM_ANGULAR_MOMENTUM_BALANCE_MODEL_VERSION);
  assert.equal(result.exhaustFluxModelVersion, POINT_STREAM_EXHAUST_ANGULAR_MOMENTUM_FLUX_MODEL_VERSION);
});

test("torque-free asymmetric rigid-body rotation conserves inertial angular momentum", () => {
  const result = value(evaluate(
    aggregate(),
    [1, 2, 3],
    externalSample([0, 0, 0]),
  ));

  close(result.angularMomentumBody.x, 2);
  close(result.angularMomentumBody.y, 6);
  close(result.angularMomentumBody.z, 12);
  close(result.gyroscopicMomentBody.x, 6);
  close(result.gyroscopicMomentBody.y, -6);
  close(result.gyroscopicMomentBody.z, 2);
  close(result.angularAccelerationBody.x, -3);
  close(result.angularAccelerationBody.y, 2);
  close(result.angularAccelerationBody.z, -0.5);

  // Independent conservation check: I * alpha + omega x (I * omega) = 0.
  close(2 * result.angularAccelerationBody.x + result.gyroscopicMomentBody.x, 0);
  close(3 * result.angularAccelerationBody.y + result.gyroscopicMomentBody.y, 0);
  close(4 * result.angularAccelerationBody.z + result.gyroscopicMomentBody.z, 0);
});

test("variable inertia, internal flow momentum and moving-centre exhaust flux all enter the balance", () => {
  const rate = inertiaRate([0.1, 0, 0, 0, -0.2, 0, 0, 0, 0.3]);
  const result = value(evaluate(
    aggregate(undefined, rate),
    [1, 2, -1],
    externalSample([2.85, 4.9, 1.05]),
    internalSample([0.5, -0.25, 1], [0.2, 0.3, -0.4]),
    2,
    [0, 0, 1],
    [1, 0, 0],
  ));

  close(result.angularMomentumBody.x, 2.5);
  close(result.angularMomentumBody.y, 5.75);
  close(result.angularMomentumBody.z, -3);
  close(result.inertiaRateMomentBody.x, 0.1);
  close(result.inertiaRateMomentBody.y, -0.4);
  close(result.inertiaRateMomentBody.z, -0.3);
  close(result.gyroscopicMomentBody.x, -0.25);
  close(result.gyroscopicMomentBody.y, 0.5);
  close(result.gyroscopicMomentBody.z, 0.75);
  close(result.outgoingAngularMomentumFluxBody.x, 2);
  close(result.outgoingAngularMomentumFluxBody.y, 6);
  close(result.outgoingAngularMomentumFluxBody.z, 0);
  close(result.effectiveMomentBody.x, 0.8);
  close(result.effectiveMomentBody.y, -1.5);
  close(result.effectiveMomentBody.z, 1);
  close(result.angularAccelerationBody.x, 0.4);
  close(result.angularAccelerationBody.y, -0.5);
  close(result.angularAccelerationBody.z, 0.25);
});

test("all time-tagged sources must match the exhaust frame and exact instant", () => {
  const massProperties = aggregate();
  assert.equal(evaluate(
    massProperties,
    [0, 0, 0],
    externalSample([0, 0, 0], later),
  ).ok, false);
  assert.equal(evaluate(
    massProperties,
    [0, 0, 0],
    externalSample([0, 0, 0], at, identifier("other-body-frame")),
  ).ok, false);
  assert.equal(evaluate(
    massProperties,
    [0, 0, 0],
    externalSample([0, 0, 0]),
    internalSample([0, 0, 0], [0, 0, 0], later),
  ).ok, false);
  assert.equal(evaluate(
    massProperties,
    [0, 0, 0],
    externalSample([0, 0, 0]),
    internalSample([0, 0, 0], [0, 0, 0], at, identifier("other-body-frame")),
  ).ok, false);
});

test("rejects asymmetric, indefinite, singular and ill-conditioned inertia contracts", () => {
  const valid = aggregate();
  const exhaust = exhaustRequest(valid);
  const internal = internalSample();
  const external = externalSample();

  const asymmetric = Object.freeze({
    ...valid,
    inertiaTensor: Object.freeze({
      ...valid.inertiaTensor,
      m12: si.kilogramSquareMeters(0.5),
      m21: si.kilogramSquareMeters(0),
    }),
  });
  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust: exhaustRequest(asymmetric),
    internalAngularMomentum: internal,
    externalMoment: external,
    relativeDeterminantTolerance: 1e-12,
  }).ok, false);

  const indefinite = Object.freeze({
    ...valid,
    inertiaTensor: inertia([2, 0, 0, 0, 3, 0, 0, 0, -4]),
  });
  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust: exhaustRequest(indefinite),
    internalAngularMomentum: internal,
    externalMoment: external,
    relativeDeterminantTolerance: 1e-12,
  }).ok, false);

  const singular = Object.freeze({
    ...valid,
    inertiaTensor: inertia([2, 0, 0, 0, 3, 0, 0, 0, 0]),
  });
  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust: exhaustRequest(singular),
    internalAngularMomentum: internal,
    externalMoment: external,
    relativeDeterminantTolerance: 1e-12,
  }).ok, false);

  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust,
    internalAngularMomentum: internal,
    externalMoment: external,
    relativeDeterminantTolerance: 0,
  }).ok, false);
});

test("rejects non-finite terms, missing sources and absent determinant policy", () => {
  const massProperties = aggregate();
  const exhaust = exhaustRequest(massProperties);
  const internal = internalSample();
  const external = externalSample();

  const invalidExternal = Object.freeze({
    ...external,
    momentExcludingExhaustFluxBody: Object.freeze({ x: Number.POSITIVE_INFINITY, y: 0, z: 0 }),
  });
  const invalidInternal = Object.freeze({
    ...internal,
    angularMomentumBody: Object.freeze({ x: Number.NaN, y: 0, z: 0 }),
  });
  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust,
    internalAngularMomentum: internal,
    externalMoment: invalidExternal,
    relativeDeterminantTolerance: 1e-12,
  }).ok, false);
  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust,
    internalAngularMomentum: invalidInternal,
    externalMoment: external,
    relativeDeterminantTolerance: 1e-12,
  }).ok, false);
  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust,
    internalAngularMomentum: internal,
    externalMoment: external,
    relativeDeterminantTolerance: 1,
  }).ok, false);
  assert.equal(evaluateRocketOpenSystemAngularMomentumBalance({
    exhaust,
    internalAngularMomentum: internal,
    externalMoment: external,
  }).ok, false);
});

test("repeated evaluation is deterministic and returns immutable source-tagged results", () => {
  const massProperties = aggregate();
  const input = {
    exhaust: exhaustRequest(massProperties, [1, 2, 3]),
    internalAngularMomentum: internalSample([0.1, 0.2, 0.3]),
    externalMoment: externalSample([1, 2, 3]),
    relativeDeterminantTolerance: 1e-12,
  };
  const first = value(evaluateRocketOpenSystemAngularMomentumBalance(input));
  const second = value(evaluateRocketOpenSystemAngularMomentumBalance(input));
  assert.deepEqual(second, first);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.angularMomentumBody), true);
  assert.equal(Object.isFrozen(first.angularAccelerationBody), true);
  assert.equal(first.internalAngularMomentumModelId, internalModelId);
  assert.equal(first.externalMomentModelId, externalModelId);
  assert.equal(first.bodyFrame, bodyFrame);
  assert.deepEqual(first.at, at);
  assert.equal(AGGREGATE_MASS_PROPERTY_RATE_MODEL_VERSION, "aggregate-mass-property-rates-v1");
});
