import assert from "node:assert/strict";
import test from "node:test";
import {
  createEpoch,
  createTimeInstant,
  identifier,
  si,
} from "../../dist/foundation/index.js";
import {
  evaluatePointStreamExhaustAngularMomentumFlux,
} from "../../dist/vehicle-models/index.js";
import {
  evaluateAggregateMassPropertyRates,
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
const at = value(createTimeInstant(epoch, 12.5));
const otherAt = value(createTimeInstant(epoch, 13));
const bodyFrame = identifier("vehicle-body-test");
const otherBodyFrame = identifier("other-body-test");
const zeroTensorRate = Object.freeze({
  m11: 0, m12: 0, m13: 0,
  m21: 0, m22: 0, m23: 0,
  m31: 0, m32: 0, m33: 0,
});

function vector(values, unit) {
  return Object.freeze({
    x: unit(values[0]),
    y: unit(values[1]),
    z: unit(values[2]),
  });
}

function aggregateMassPropertyRates(
  center = [0, 0, 0],
  centerRate = [0, 0, 0],
) {
  return value(evaluateAggregateMassPropertyRates([Object.freeze({
    id: "vehicle-component",
    mass: si.kilograms(10),
    centerOfMassBody: vector(center, si.meters),
    inertiaTensorAboutCenterBody: Object.freeze({
      m11: si.kilogramSquareMeters(1), m12: 0, m13: 0,
      m21: 0, m22: si.kilogramSquareMeters(1), m23: 0,
      m31: 0, m32: 0, m33: si.kilogramSquareMeters(1),
    }),
    massRate: si.kilogramsPerSecond(0),
    centerOfMassRateBody: vector(centerRate, si.metersPerSecond),
    inertiaTensorRateAboutCenterBody: zeroTensorRate,
  })], bodyFrame, at));
}

function request(overrides = {}) {
  return Object.freeze({
    aggregateMassPropertyRates: aggregateMassPropertyRates(),
    bodyFrame,
    at,
    bodyAngularVelocityBody: vector([0, 0, 0], si.radiansPerSecond),
    nozzleExitPositionBodyReference: vector([0, 2, 0], si.meters),
    nozzleExitPositionRateBodyReference: vector([0, 0, 0], si.metersPerSecond),
    exhaustVelocityRelativeToNozzleBody: vector([0, 0, -10], si.metersPerSecond),
    outgoingMassFlowRate: si.kilogramsPerSecond(0.4),
    ...overrides,
  });
}

test("single axial outlet returns the analytic outward angular-momentum flux", () => {
  const result = value(evaluatePointStreamExhaustAngularMomentumFlux(request()));
  close(result.nozzleExitPositionFromVehicleCenterOfMassBody.x, 0);
  close(result.nozzleExitPositionFromVehicleCenterOfMassBody.y, 2);
  close(result.exhaustVelocityRelativeToVehicleCenterOfMassBody.z, -10);
  close(result.outgoingAngularMomentumFluxBody.x, -8);
  close(result.outgoingAngularMomentumFluxBody.y, 0);
  close(result.outgoingAngularMomentumFluxBody.z, 0);
  assert.equal(result.outgoingMassFlowRate, 0.4);
  assert.equal(result.modelVersion, "point-stream-exhaust-angular-momentum-flux-v1");
  assert.equal(result.bodyFrame, bodyFrame);
  assert.deepEqual(result.at, at);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.outgoingAngularMomentumFluxBody), true);
});

test("flux includes body rotation and motion of the aggregate centre of mass", () => {
  const massProperties = aggregateMassPropertyRates([0, 0, 0], [0.5, 0, 0]);
  const result = value(evaluatePointStreamExhaustAngularMomentumFlux(request({
    aggregateMassPropertyRates: massProperties,
    bodyAngularVelocityBody: vector([0, 0, 3], si.radiansPerSecond),
  })));

  // omega x r = (-6, 0, 0); rDot = (-0.5, 0, 0);
  // v_rel,O = (-6.5, 0, -10), r x v = (-20, 0, 13).
  close(result.exhaustVelocityRelativeToVehicleCenterOfMassBody.x, -6.5);
  close(result.exhaustVelocityRelativeToVehicleCenterOfMassBody.y, 0);
  close(result.exhaustVelocityRelativeToVehicleCenterOfMassBody.z, -10);
  close(result.outgoingAngularMomentumFluxBody.x, -8);
  close(result.outgoingAngularMomentumFluxBody.y, 0);
  close(result.outgoingAngularMomentumFluxBody.z, 5.2);
});

test("zero flow and a centreline radial stream produce zero angular-momentum flux", () => {
  const zeroFlow = value(evaluatePointStreamExhaustAngularMomentumFlux(request({
    outgoingMassFlowRate: si.kilogramsPerSecond(0),
  })));
  for (const axis of ["x", "y", "z"]) {
    close(zeroFlow.outgoingAngularMomentumFluxBody[axis], 0);
  }

  const radial = value(evaluatePointStreamExhaustAngularMomentumFlux(request({
    nozzleExitPositionBodyReference: vector([0, 0, 1], si.meters),
  })));
  for (const axis of ["x", "y", "z"]) {
    close(radial.outgoingAngularMomentumFluxBody[axis], 0);
  }
});

test("common translation of the body-frame datum leaves the flux unchanged", () => {
  const original = value(evaluatePointStreamExhaustAngularMomentumFlux(request({
    aggregateMassPropertyRates: aggregateMassPropertyRates([1, 2, 3], [0.2, -0.1, 0.3]),
    nozzleExitPositionBodyReference: vector([4, 5, 6], si.meters),
    nozzleExitPositionRateBodyReference: vector([0.1, 0.2, 0.3], si.metersPerSecond),
    bodyAngularVelocityBody: vector([0.5, -0.25, 1.2], si.radiansPerSecond),
    exhaustVelocityRelativeToNozzleBody: vector([0.5, 1.5, -2], si.metersPerSecond),
  })));
  const translated = value(evaluatePointStreamExhaustAngularMomentumFlux(request({
    aggregateMassPropertyRates: aggregateMassPropertyRates([101, -28, 7], [0.2, -0.1, 0.3]),
    nozzleExitPositionBodyReference: vector([104, -25, 10], si.meters),
    nozzleExitPositionRateBodyReference: vector([0.1, 0.2, 0.3], si.metersPerSecond),
    bodyAngularVelocityBody: vector([0.5, -0.25, 1.2], si.radiansPerSecond),
    exhaustVelocityRelativeToNozzleBody: vector([0.5, 1.5, -2], si.metersPerSecond),
  })));
  for (const axis of ["x", "y", "z"]) {
    close(
      translated.outgoingAngularMomentumFluxBody[axis],
      original.outgoingAngularMomentumFluxBody[axis],
    );
  }
});

test("rejects frame/time mismatches, negative flow and non-finite boundary data", () => {
  const base = request();
  assert.equal(evaluatePointStreamExhaustAngularMomentumFlux({
    ...base, bodyFrame: otherBodyFrame,
  }).ok, false);
  assert.equal(evaluatePointStreamExhaustAngularMomentumFlux({
    ...base, at: otherAt,
  }).ok, false);
  assert.equal(evaluatePointStreamExhaustAngularMomentumFlux({
    ...base, outgoingMassFlowRate: -0.1,
  }).ok, false);
  assert.equal(evaluatePointStreamExhaustAngularMomentumFlux({
    ...base, bodyAngularVelocityBody: { x: Number.NaN, y: 0, z: 0 },
  }).ok, false);
  assert.equal(evaluatePointStreamExhaustAngularMomentumFlux({
    ...base, aggregateMassPropertyRates: null,
  }).ok, false);
});

test("rejects cross-product and mass-flow multiplication overflow", () => {
  const crossProductOverflow = evaluatePointStreamExhaustAngularMomentumFlux(request({
    bodyAngularVelocityBody: vector([1e308, 0, 0], si.radiansPerSecond),
    nozzleExitPositionBodyReference: vector([0, 1e308, 0], si.meters),
  }));
  assert.equal(crossProductOverflow.ok, false);
  if (!crossProductOverflow.ok) {
    assert.equal(crossProductOverflow.error.code, "mathematics.invalid-input");
  }

  const fluxOverflow = evaluatePointStreamExhaustAngularMomentumFlux(request({
    nozzleExitPositionBodyReference: vector([0, 0.5, 0], si.meters),
    exhaustVelocityRelativeToNozzleBody: vector([0, 0, -1e308], si.metersPerSecond),
    outgoingMassFlowRate: si.kilogramsPerSecond(4),
  }));
  assert.equal(fluxOverflow.ok, false);
  if (!fluxOverflow.ok) assert.equal(fluxOverflow.error.code, "validation.failed");
});
