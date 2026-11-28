import assert from "node:assert/strict";
import test from "node:test";
import {
  createEpoch,
  createTimeInstant,
  identifier,
  si,
} from "../../dist/foundation/index.js";
import {
  computeAggregateMassProperties,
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
const bodyFrame = identifier("vehicle-body-test");

const zeroVector = Object.freeze({ x: 0, y: 0, z: 0 });
const zeroTensorRate = Object.freeze({
  m11: 0, m12: 0, m13: 0,
  m21: 0, m22: 0, m23: 0,
  m31: 0, m32: 0, m33: 0,
});

function tensor(values) {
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

function component(
  id,
  mass,
  position,
  intrinsicInertia,
  massRate = 0,
  positionRate = zeroVector,
  intrinsicInertiaRate = zeroTensorRate,
) {
  return Object.freeze({
    id,
    mass: si.kilograms(mass),
    centerOfMassBody: Object.freeze({
      x: si.meters(position[0]),
      y: si.meters(position[1]),
      z: si.meters(position[2]),
    }),
    inertiaTensorAboutCenterBody: tensor(intrinsicInertia),
    massRate: si.kilogramsPerSecond(massRate),
    centerOfMassRateBody: Object.freeze({
      x: si.metersPerSecond(positionRate[0]),
      y: si.metersPerSecond(positionRate[1]),
      z: si.metersPerSecond(positionRate[2]),
    }),
    inertiaTensorRateAboutCenterBody: intrinsicInertiaRate,
  });
}

function advancedComponent(source, duration) {
  const mass = Number(source.mass) + Number(source.massRate) * duration;
  const position = [
    Number(source.centerOfMassBody.x) + Number(source.centerOfMassRateBody.x) * duration,
    Number(source.centerOfMassBody.y) + Number(source.centerOfMassRateBody.y) * duration,
    Number(source.centerOfMassBody.z) + Number(source.centerOfMassRateBody.z) * duration,
  ];
  const current = source.inertiaTensorAboutCenterBody;
  const rate = source.inertiaTensorRateAboutCenterBody;
  const inertia = [
    current.m11 + rate.m11 * duration,
    current.m12 + rate.m12 * duration,
    current.m13 + rate.m13 * duration,
    current.m21 + rate.m21 * duration,
    current.m22 + rate.m22 * duration,
    current.m23 + rate.m23 * duration,
    current.m31 + rate.m31 * duration,
    current.m32 + rate.m32 * duration,
    current.m33 + rate.m33 * duration,
  ];
  return component(
    source.id, mass, position, inertia, source.massRate,
    [
      source.centerOfMassRateBody.x,
      source.centerOfMassRateBody.y,
      source.centerOfMassRateBody.z,
    ],
    rate,
  );
}

test("aggregates changing mass, moving component centres and intrinsic inertia rates analytically", () => {
  const components = [
    component("dry-structure", 2, [0, 0, 0],
      [0.2, 0, 0, 0, 0.3, 0, 0, 0, 0.4]),
    component("liquid-propellant", 1, [2, 0, 0],
      [0.1, 0, 0, 0, 0.2, 0, 0, 0, 0.2],
      -0.5, [-0.25, 0, 0],
      {
        m11: 0, m12: 0, m13: 0,
        m21: 0, m22: -0.1, m23: 0,
        m31: 0, m32: 0, m33: -0.1,
      }),
  ];

  const result = value(evaluateAggregateMassPropertyRates(components, bodyFrame, at));
  close(result.mass, 3);
  close(result.massRate, -0.5);
  close(result.centerOfMass.x, 2 / 3);
  close(result.centerOfMassRateBody.x, -11 / 36);
  close(result.centerOfMassRateBody.y, 0);
  close(result.centerOfMassRateBody.z, 0);
  close(result.inertiaTensor.m11, 0.3);
  close(result.inertiaTensor.m22, 19 / 6);
  close(result.inertiaTensor.m33, 49 / 15);
  close(result.inertiaTensorRateBody.m11, 0);
  close(result.inertiaTensorRateBody.m22, -149 / 90);
  close(result.inertiaTensorRateBody.m33, -149 / 90);
  close(result.inertiaTensorRateBody.m12, 0);
  close(result.inertiaTensorRateBody.m13, 0);
  close(result.inertiaTensorRateBody.m23, 0);
  assert.equal(result.modelVersion, "aggregate-mass-property-rates-v1");
  assert.equal(result.bodyFrame, bodyFrame);
  assert.deepEqual(result.at, at);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.centerOfMassRateBody), true);
  assert.equal(Object.isFrozen(result.inertiaTensorRateBody), true);
});

test("zero component rates produce exact zero aggregate derivatives", () => {
  const components = [
    component("a", 3, [1, 2, 3], [0.2, 0, 0, 0, 0.3, 0, 0, 0, 0.4]),
    component("b", 1, [-2, 1, 0], [0.1, 0, 0, 0, 0.1, 0, 0, 0, 0.1]),
  ];
  const result = value(evaluateAggregateMassPropertyRates(components, bodyFrame, at));
  assert.equal(result.massRate, 0);
  assert.deepEqual(result.centerOfMassRateBody, { x: 0, y: 0, z: 0 });
  assert.deepEqual(result.inertiaTensorRateBody, zeroTensorRate);
});

test("aggregate derivatives are invariant to input order and common body-frame translation", () => {
  const components = [
    component("a", 2, [0, 1, -2], [0.2, 0, 0, 0, 0.3, 0, 0, 0, 0.4],
      0.1, [0.02, -0.03, 0.01]),
    component("b", 1, [3, -1, 2], [0.1, 0, 0, 0, 0.2, 0, 0, 0, 0.2],
      -0.2, [-0.04, 0.01, 0.03],
      {
        m11: -0.01, m12: 0.002, m13: -0.001,
        m21: 0.002, m22: -0.02, m23: 0.003,
        m31: -0.001, m32: 0.003, m33: -0.015,
      }),
  ];
  const original = value(evaluateAggregateMassPropertyRates(components, bodyFrame, at));
  const reversed = value(evaluateAggregateMassPropertyRates([...components].reverse(), bodyFrame, at));
  assert.deepEqual(reversed, original);

  const shifted = components.map((source) => component(
    source.id,
    Number(source.mass),
    [
      Number(source.centerOfMassBody.x) + 100,
      Number(source.centerOfMassBody.y) - 50,
      Number(source.centerOfMassBody.z) + 7,
    ],
    [
      source.inertiaTensorAboutCenterBody.m11,
      source.inertiaTensorAboutCenterBody.m12,
      source.inertiaTensorAboutCenterBody.m13,
      source.inertiaTensorAboutCenterBody.m21,
      source.inertiaTensorAboutCenterBody.m22,
      source.inertiaTensorAboutCenterBody.m23,
      source.inertiaTensorAboutCenterBody.m31,
      source.inertiaTensorAboutCenterBody.m32,
      source.inertiaTensorAboutCenterBody.m33,
    ],
    Number(source.massRate),
    [
      source.centerOfMassRateBody.x,
      source.centerOfMassRateBody.y,
      source.centerOfMassRateBody.z,
    ],
    source.inertiaTensorRateAboutCenterBody,
  ));
  const translated = value(evaluateAggregateMassPropertyRates(shifted, bodyFrame, at));
  close(translated.centerOfMass.x - original.centerOfMass.x, 100);
  close(translated.centerOfMass.y - original.centerOfMass.y, -50);
  close(translated.centerOfMass.z - original.centerOfMass.z, 7);
  for (const axis of ["x", "y", "z"]) {
    close(translated.centerOfMassRateBody[axis], original.centerOfMassRateBody[axis]);
  }
  for (const key of ["m11", "m12", "m13", "m21", "m22", "m23", "m31", "m32", "m33"]) {
    close(translated.inertiaTensor[key], original.inertiaTensor[key]);
    close(translated.inertiaTensorRateBody[key], original.inertiaTensorRateBody[key]);
  }
});

test("aggregate rates agree with a finite-difference recomputation and preserve the first-moment derivative", () => {
  const components = [
    component("dry", 4, [1, -2, 0.5],
      [0.2, 0, 0, 0, 0.3, 0, 0, 0, 0.4]),
    component("propellant", 2, [-1, 1, 3],
      [0.4, 0, 0, 0, 0.5, 0, 0, 0, 0.6],
      -0.2, [0.1, -0.2, 0.05],
      {
        m11: -0.01, m12: 0.002, m13: -0.001,
        m21: 0.002, m22: -0.02, m23: 0.003,
        m31: -0.001, m32: 0.003, m33: -0.015,
      }),
  ];
  const rates = value(evaluateAggregateMassPropertyRates(components, bodyFrame, at));
  const initial = value(computeAggregateMassProperties(components));
  const step = 1e-6;
  const advanced = value(computeAggregateMassProperties(
    components.map((source) => advancedComponent(source, step)),
  ));

  close((advanced.mass - initial.mass) / step, rates.massRate, 2e-6);
  for (const axis of ["x", "y", "z"]) {
    close(
      (advanced.centerOfMass[axis] - initial.centerOfMass[axis]) / step,
      rates.centerOfMassRateBody[axis],
      2e-6,
    );
  }
  for (const key of ["m11", "m12", "m13", "m21", "m22", "m23", "m31", "m32", "m33"]) {
    close(
      (advanced.inertiaTensor[key] - initial.inertiaTensor[key]) / step,
      rates.inertiaTensorRateBody[key],
      2e-6,
    );
  }

  const firstMomentRate = { x: 0, y: 0, z: 0 };
  for (const source of components) {
    const dx = source.centerOfMassBody.x - rates.centerOfMass.x;
    const dy = source.centerOfMassBody.y - rates.centerOfMass.y;
    const dz = source.centerOfMassBody.z - rates.centerOfMass.z;
    firstMomentRate.x += source.massRate * dx +
      source.mass * (source.centerOfMassRateBody.x - rates.centerOfMassRateBody.x);
    firstMomentRate.y += source.massRate * dy +
      source.mass * (source.centerOfMassRateBody.y - rates.centerOfMassRateBody.y);
    firstMomentRate.z += source.massRate * dz +
      source.mass * (source.centerOfMassRateBody.z - rates.centerOfMassRateBody.z);
  }
  close(firstMomentRate.x, 0, 2e-12);
  close(firstMomentRate.y, 0, 2e-12);
  close(firstMomentRate.z, 0, 2e-12);
});

test("accepts signed mass loading and validates frame, instant and every component rate", () => {
  const base = component("component", 1, [0, 0, 0],
    [0.2, 0, 0, 0, 0.2, 0, 0, 0, 0.2], 0.5);
  const loaded = value(evaluateAggregateMassPropertyRates([base], bodyFrame, at));
  assert.equal(loaded.massRate, 0.5);

  assert.equal(evaluateAggregateMassPropertyRates([], bodyFrame, at).ok, false);
  assert.equal(evaluateAggregateMassPropertyRates([base], "", at).ok, false);
  assert.equal(evaluateAggregateMassPropertyRates([base], bodyFrame, {
    epoch, elapsed: -1,
  }).ok, false);
  assert.equal(evaluateAggregateMassPropertyRates([
    { ...base, massRate: Number.NaN },
  ], bodyFrame, at).ok, false);
  assert.equal(evaluateAggregateMassPropertyRates([
    { ...base, centerOfMassRateBody: { x: Number.POSITIVE_INFINITY, y: 0, z: 0 } },
  ], bodyFrame, at).ok, false);
  assert.equal(evaluateAggregateMassPropertyRates([
    { ...base, inertiaTensorRateAboutCenterBody: {
      ...zeroTensorRate, m12: 1, m21: 0,
    } },
  ], bodyFrame, at).ok, false);
  assert.equal(evaluateAggregateMassPropertyRates([
    component("invalid-static-inertia", 1, [0, 0, 0],
      [1, 0, 0, 0, 1, 0, 0, 0, -1]),
  ], bodyFrame, at).ok, false);
});
