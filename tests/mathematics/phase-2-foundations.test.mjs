import assert from "node:assert/strict";
import test from "node:test";

import {
  addSeconds,
  compareTimeInstants,
  createEpoch,
  createTimeInstant,
  differenceSeconds,
  identifier,
  si,
} from "../../dist/foundation/index.js";
import {
  addVectors,
  conjugateQuaternion,
  crossProduct,
  determinantMatrix3,
  dotProduct,
  identityMatrix3,
  identityQuaternion,
  invertMatrix3,
  matrix3,
  multiplyMatrices3,
  multiplyMatrix3Vector,
  multiplyQuaternions,
  normalizeQuaternion,
  normalizeVector,
  quaternionFromAxisAngle,
  quaternionFromEulerZYX,
  quaternionToMatrix3,
  rotateVectorByQuaternion,
  scaleVector,
  subtractVectors,
  transposeMatrix3,
  vector3,
  vectorMagnitude,
} from "../../dist/mathematics/index.js";
import {
  composeRigidTransforms,
  createRigidTransform,
  invertRigidTransform,
  transformDirection,
  transformPosition,
} from "../../dist/coordinate-systems/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} to be within ${tolerance} of ${expected}`);
}

function closeVector(actual, expected, tolerance = 1e-12) {
  close(actual.x, expected.x, tolerance);
  close(actual.y, expected.y, tolerance);
  close(actual.z, expected.z, tolerance);
}

function closeMatrix(actual, expected, tolerance = 1e-12) {
  for (const key of [
    "m11", "m12", "m13",
    "m21", "m22", "m23",
    "m31", "m32", "m33",
  ]) {
    close(actual[key], expected[key], tolerance);
  }
}

const utcEpoch = value(createEpoch("2026-01-01T00:00:00Z", "UTC"));
const t0 = value(createTimeInstant(utcEpoch, 0));

test("vector arithmetic preserves components and uses stable magnitude", () => {
  const a = value(vector3(1, 2, 3));
  const b = value(vector3(4, 5, 6));

  closeVector(value(addVectors(a, b)), { x: 5, y: 7, z: 9 });
  closeVector(value(subtractVectors(b, a)), { x: 3, y: 3, z: 3 });
  closeVector(value(scaleVector(a, 2)), { x: 2, y: 4, z: 6 });
  close(value(dotProduct(a, b)), 32);
  closeVector(value(crossProduct(a, b)), { x: -3, y: 6, z: -3 });
  close(value(vectorMagnitude(value(vector3(3, 4, 0)))), 5);
  closeVector(value(normalizeVector(value(vector3(3, 0, 4)))), { x: 0.6, y: 0, z: 0.8 });
  close(value(vectorMagnitude(value(vector3(1e300, 1e300, 0)))), Math.hypot(1e300, 1e300), 1e285);
});

test("vector operations reject non-finite, overflowing, and degenerate inputs", () => {
  const nonFinite = vector3(Number.POSITIVE_INFINITY, 0, 0);
  assert.equal(nonFinite.ok, false);
  assert.equal(nonFinite.error.code, "mathematics.invalid-input");

  const overflow = scaleVector(value(vector3(1e308, 0, 0)), 2);
  assert.equal(overflow.ok, false);
  assert.equal(overflow.error.code, "mathematics.invalid-input");

  const zero = normalizeVector(value(vector3(0, 0, 0)));
  assert.equal(zero.ok, false);
  assert.equal(zero.error.code, "mathematics.zero-norm");

  const belowThreshold = normalizeVector(value(vector3(0.01, 0, 0)), 0.1);
  assert.equal(belowThreshold.ok, false);
});

test("matrix transpose, multiplication, determinant, and inverse match an independent reference case", () => {
  const matrix = value(matrix3(
    1, 2, 3,
    0, 1, 4,
    5, 6, 0,
  ));
  const determinant = value(determinantMatrix3(matrix));
  close(determinant, 1);

  const inverse = value(invertMatrix3(matrix, 1e-12));
  closeMatrix(inverse, {
    m11: -24, m12: 18, m13: 5,
    m21: 20, m22: -15, m23: -4,
    m31: -5, m32: 4, m33: 1,
  });

  const product = value(multiplyMatrices3(matrix, inverse));
  closeMatrix(product, identityMatrix3(), 1e-11);

  const transposed = value(transposeMatrix3(matrix));
  closeMatrix(transposed, {
    m11: 1, m12: 0, m13: 5,
    m21: 2, m22: 1, m23: 6,
    m31: 3, m32: 4, m33: 0,
  });

  const mapped = value(multiplyMatrix3Vector(matrix, { x: 1, y: 2, z: 3 }));
  closeVector(mapped, { x: 14, y: 14, z: 17 });
});

test("matrix inversion rejects singular and near-singular relative determinants using caller tolerance", () => {
  const singular = value(matrix3(
    1, 2, 3,
    2, 4, 6,
    0, 0, 0,
  ));
  const result = invertMatrix3(singular, 1e-12);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "mathematics.singular-matrix");

  const identity = identityMatrix3();
  const invalidTolerance = invertMatrix3(identity, 0);
  assert.equal(invalidTolerance.ok, false);
  assert.equal(invalidTolerance.error.code, "mathematics.invalid-input");

  const largeScale = value(matrix3(
    1e150, 0, 0,
    0, 1e150, 0,
    0, 0, 1e150,
  ));
  const largeInverse = value(invertMatrix3(largeScale, 1e-12));
  close(largeInverse.m11, 1e-150, 1e-162);
  close(largeInverse.m22, 1e-150, 1e-162);
  close(largeInverse.m33, 1e-150, 1e-162);
});

test("unit quaternion axis-angle rotation agrees with right-handed 90-degree reference", () => {
  const q = value(quaternionFromAxisAngle(
    value(vector3(0, 0, 1)),
    si.radians(Math.PI / 2),
  ));
  const rotated = value(rotateVectorByQuaternion(q, value(vector3(1, 0, 0))));
  closeVector(rotated, { x: 0, y: 1, z: 0 });

  const rotationMatrix = value(quaternionToMatrix3(q));
  closeMatrix(rotationMatrix, {
    m11: 0, m12: -1, m13: 0,
    m21: 1, m22: 0, m23: 0,
    m31: 0, m32: 0, m33: 1,
  });

  const recovered = value(rotateVectorByQuaternion(conjugateQuaternion(q), rotated));
  closeVector(recovered, { x: 1, y: 0, z: 0 });
});

test("quaternion composition follows Hamilton right-operand-first convention", () => {
  const qz = value(quaternionFromAxisAngle(
    value(vector3(0, 0, 1)),
    si.radians(Math.PI / 2),
  ));
  const qx = value(quaternionFromAxisAngle(
    value(vector3(1, 0, 0)),
    si.radians(Math.PI / 2),
  ));
  const combined = value(multiplyQuaternions(qz, qx));
  const initial = value(vector3(0, 1, 0));
  const sequential = value(rotateVectorByQuaternion(qz, value(rotateVectorByQuaternion(qx, initial))));
  const composed = value(rotateVectorByQuaternion(combined, initial));
  closeVector(composed, sequential);

  const euler = value(quaternionFromEulerZYX({
    roll: si.radians(0),
    pitch: si.radians(0),
    yaw: si.radians(Math.PI / 2),
  }));
  closeVector(
    value(rotateVectorByQuaternion(euler, value(vector3(1, 0, 0)))),
    { x: 0, y: 1, z: 0 },
  );

  close(value(normalizeQuaternion({ x: 0, y: 0, z: 0, w: 2 })).w, 1);
  assert.equal(normalizeQuaternion({ x: 0, y: 0, z: 0, w: 0 }).error.code, "mathematics.degenerate-quaternion");
  assert.equal(identityQuaternion().w, 1);
});

test("rigid transforms map positions, compose, and invert without losing frame identity", () => {
  const source = identifier("frame-source");
  const middle = identifier("frame-middle");
  const destination = identifier("frame-destination");
  const q = value(quaternionFromAxisAngle(
    value(vector3(0, 0, 1)),
    si.radians(Math.PI / 2),
  ));

  const sourceToMiddle = value(createRigidTransform(
    source,
    middle,
    t0,
    { x: si.meters(10), y: si.meters(0), z: si.meters(0) },
    q,
  ));
  const middleToDestination = value(createRigidTransform(
    middle,
    destination,
    t0,
    { x: si.meters(0), y: si.meters(5), z: si.meters(0) },
    identityQuaternion(),
  ));

  closeVector(value(transformPosition(sourceToMiddle, {
    x: si.meters(1), y: si.meters(0), z: si.meters(0),
  })), { x: 10, y: 1, z: 0 });

  const combined = value(composeRigidTransforms(sourceToMiddle, middleToDestination));
  assert.equal(combined.from, source);
  assert.equal(combined.to, destination);
  closeVector(combined.translation, { x: 10, y: 5, z: 0 });
  closeVector(value(transformPosition(combined, {
    x: si.meters(1), y: si.meters(0), z: si.meters(0),
  })), { x: 10, y: 6, z: 0 });

  const inverse = value(invertRigidTransform(sourceToMiddle));
  assert.equal(inverse.from, middle);
  assert.equal(inverse.to, source);
  closeVector(value(transformPosition(inverse, value(transformPosition(sourceToMiddle, {
    x: si.meters(2), y: si.meters(-3), z: si.meters(4),
  })))), { x: 2, y: -3, z: 4 });

  closeVector(value(transformDirection(sourceToMiddle, {
    x: 1, y: 0, z: 0,
  })), { x: 0, y: 1, z: 0 });
});

test("rigid transform composition rejects frame and epoch mismatches", () => {
  const frameA = identifier("frame-a");
  const frameB = identifier("frame-b");
  const frameC = identifier("frame-c");
  const transformAB = value(createRigidTransform(
    frameA, frameB, t0,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
  ));
  const transformCA = value(createRigidTransform(
    frameC, frameA, t0,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
  ));
  const frameMismatch = composeRigidTransforms(transformAB, transformCA);
  assert.equal(frameMismatch.ok, false);
  assert.equal(frameMismatch.error.code, "coordinate.frame-mismatch");

  const otherEpoch = value(createEpoch("2026-01-02T00:00:00Z", "UTC"));
  const tOther = value(createTimeInstant(otherEpoch, 0));
  const transformBC = value(createRigidTransform(
    frameB, frameC, tOther,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
  ));
  const epochMismatch = composeRigidTransforms(transformAB, transformBC);
  assert.equal(epochMismatch.ok, false);
  assert.equal(epochMismatch.error.code, "coordinate.epoch-mismatch");
});

test("time epochs validate calendars and refuse implicit time-scale conversion", () => {
  const leapDay = createEpoch("2024-02-29T12:30:00Z", "UTC");
  assert.equal(leapDay.ok, true);
  assert.equal(createEpoch("2023-02-29T12:30:00Z", "UTC").ok, false);
  assert.equal(createEpoch("2026-01-01T00:00:00", "UTC").ok, false);
  assert.equal(createEpoch("2026-01-01T00:00:00Z", "TAI").ok, false);
  assert.equal(createEpoch("2026-01-01T00:00:00", "TT").ok, true);

  const later = value(addSeconds(t0, si.seconds(12.5)));
  assert.equal(value(compareTimeInstants(t0, later)), -1);
  close(value(differenceSeconds(t0, later)), 12.5);
  close(value(addSeconds(later, si.seconds(-2.5))).elapsed, 10);

  const differentScale = value(createEpoch("2026-01-01T00:00:00", "TAI"));
  const taiInstant = value(createTimeInstant(differentScale, 0));
  const incomparable = compareTimeInstants(t0, taiInstant);
  assert.equal(incomparable.ok, false);
  assert.equal(incomparable.error.code, "time.invalid-instant");

  assert.equal(addSeconds(t0, si.seconds(-1)).ok, false);
  assert.equal(addSeconds({ epoch: utcEpoch, elapsed: si.seconds(-1) }, si.seconds(2)).ok, false);
  assert.equal(createTimeInstant(utcEpoch, Number.NaN).ok, false);
});

test("rigid transform composition combines declared angular rates in the destination frame", () => {
  const frameA = identifier("angular-frame-a");
  const frameB = identifier("angular-frame-b");
  const frameC = identifier("angular-frame-c");
  const transformAB = value(createRigidTransform(
    frameA, frameB, t0,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
    { x: si.radiansPerSecond(0), y: si.radiansPerSecond(0), z: si.radiansPerSecond(1) },
  ));
  const transformBC = value(createRigidTransform(
    frameB, frameC, t0,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
    { x: si.radiansPerSecond(0), y: si.radiansPerSecond(0), z: si.radiansPerSecond(2) },
  ));

  const composed = value(composeRigidTransforms(transformAB, transformBC));
  close(composed.angularVelocity.z, 3);
  const inverse = value(invertRigidTransform(transformAB));
  close(inverse.angularVelocity.z, -1);
});

test("time instants defensively copy and freeze their epoch labels", () => {
  const mutableEpoch = {
    iso8601: "2026-03-01T00:00:00Z",
    standard: "UTC",
  };
  const instant = value(createTimeInstant(mutableEpoch, 3));
  mutableEpoch.iso8601 = "2030-01-01T00:00:00Z";

  assert.equal(instant.epoch.iso8601, "2026-03-01T00:00:00Z");
  assert.equal(Object.isFrozen(instant.epoch), true);
  const advanced = value(addSeconds(instant, si.seconds(2)));
  assert.equal(Object.isFrozen(advanced.epoch), true);
  assert.equal(advanced.elapsed, 5);
});
