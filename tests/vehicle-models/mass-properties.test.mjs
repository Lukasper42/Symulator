import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import { computeAggregateMassProperties } from "../../dist/vehicle-models/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}
function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}
function component(id, mass, x, y, z, inertia = [0, 0, 0, 0, 0, 0, 0, 0, 0]) {
  return Object.freeze({
    id,
    mass: si.kilograms(mass),
    centerOfMassBody: Object.freeze({
      x: si.meters(x), y: si.meters(y), z: si.meters(z),
    }),
    inertiaTensorAboutCenterBody: Object.freeze({
      m11: si.kilogramSquareMeters(inertia[0]),
      m12: si.kilogramSquareMeters(inertia[1]),
      m13: si.kilogramSquareMeters(inertia[2]),
      m21: si.kilogramSquareMeters(inertia[3]),
      m22: si.kilogramSquareMeters(inertia[4]),
      m23: si.kilogramSquareMeters(inertia[5]),
      m31: si.kilogramSquareMeters(inertia[6]),
      m32: si.kilogramSquareMeters(inertia[7]),
      m33: si.kilogramSquareMeters(inertia[8]),
    }),
  });
}

test("aggregates centre of mass and inertia with the parallel-axis theorem", () => {
  const components = [
    component("structure-a", 2, 0, 0, 0, [1, 0, 0, 0, 2, 0, 0, 0, 3]),
    component("structure-b", 1, 3, 4, 0, [4, 0, 0, 0, 5, 0, 0, 0, 6]),
  ];
  const result = value(computeAggregateMassProperties(components));
  close(result.mass, 3);
  close(result.centerOfMass.x, 1);
  close(result.centerOfMass.y, 4 / 3);
  close(result.centerOfMass.z, 0);

  // Independently evaluated component-centre offsets:
  // Ixx = 5 + 32/3, Iyy = 7 + 6, Izz = 9 + 50/3, Ixy = -8.
  close(result.inertiaTensor.m11, 47 / 3);
  close(result.inertiaTensor.m22, 13);
  close(result.inertiaTensor.m33, 77 / 3);
  close(result.inertiaTensor.m12, -8);
  close(result.inertiaTensor.m21, -8);
  close(result.inertiaTensor.m13, 0);
  close(result.inertiaTensor.m23, 0);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.centerOfMass), true);
  assert.equal(Object.isFrozen(result.inertiaTensor), true);
});

test("aggregation is invariant to input ordering and common body-frame translation", () => {
  const a = component("a", 2, 0, 0, 0, [1, 0, 0, 0, 2, 0, 0, 0, 3]);
  const b = component("b", 1, 3, 4, 0, [4, 0, 0, 0, 5, 0, 0, 0, 6]);
  const original = value(computeAggregateMassProperties([a, b]));
  const reversed = value(computeAggregateMassProperties([b, a]));
  const shifted = value(computeAggregateMassProperties([
    component("a", 2, 100, -50, 7, [1, 0, 0, 0, 2, 0, 0, 0, 3]),
    component("b", 1, 103, -46, 7, [4, 0, 0, 0, 5, 0, 0, 0, 6]),
  ]));

  for (const key of ["m11", "m12", "m13", "m21", "m22", "m23", "m31", "m32", "m33"]) {
    close(reversed.inertiaTensor[key], original.inertiaTensor[key]);
    close(shifted.inertiaTensor[key], original.inertiaTensor[key], 2e-12);
  }
  close(shifted.centerOfMass.x - original.centerOfMass.x, 100);
  close(shifted.centerOfMass.y - original.centerOfMass.y, -50);
  close(shifted.centerOfMass.z - original.centerOfMass.z, 7);
});

test("rejects empty input, duplicate identities, invalid masses and non-physical tensors", () => {
  assert.equal(computeAggregateMassProperties([]).ok, false);
  assert.equal(computeAggregateMassProperties([
    component("duplicate", 1, 0, 0, 0),
    component("duplicate", 1, 1, 0, 0),
  ]).ok, false);
  assert.equal(computeAggregateMassProperties([
    component("negative", -1, 0, 0, 0),
  ]).ok, false);
  assert.equal(computeAggregateMassProperties([
    component("asymmetric", 1, 0, 0, 0, [1, 1, 0, 0, 1, 0, 0, 0, 1]),
  ]).ok, false);
  assert.equal(computeAggregateMassProperties([
    component("indefinite", 1, 0, 0, 0, [1, 0, 0, 0, 1, 0, 0, 0, -1]),
  ]).ok, false);
});

test("rejects non-finite aggregate arithmetic instead of returning partial properties", () => {
  const result = computeAggregateMassProperties([
    component("overflow", 1e308, 1e308, 0, 0),
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});

test("accepts a zero intrinsic tensor for point-mass components", () => {
  const result = value(computeAggregateMassProperties([
    component("left", 1, -2, 0, 0),
    component("right", 1, 2, 0, 0),
  ]));
  close(result.centerOfMass.x, 0);
  close(result.inertiaTensor.m11, 0);
  close(result.inertiaTensor.m22, 8);
  close(result.inertiaTensor.m33, 8);
});
