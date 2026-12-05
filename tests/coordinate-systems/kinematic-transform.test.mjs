import assert from "node:assert/strict";
import test from "node:test";

import { createEpoch, createTimeInstant, identifier, si } from "../../dist/foundation/index.js";
import {
  composeRigidTransforms,
  createRigidTransform,
  invertRigidTransform,
  transformVelocity,
} from "../../dist/coordinate-systems/index.js";
import {
  identityQuaternion,
  quaternionFromAxisAngle,
  vector3,
} from "../../dist/mathematics/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

function closeVector(actual, expected, tolerance = 1e-12) {
  close(actual.x, expected.x, tolerance);
  close(actual.y, expected.y, tolerance);
  close(actual.z, expected.z, tolerance);
}

const instant = value(createTimeInstant(value(createEpoch("2026-01-01T00:00:00Z", "UTC")), 0));

test("coordinate velocity includes rotated source velocity and linear origin velocity", () => {
  const transform = value(createRigidTransform(
    identifier("kinematic-a"),
    identifier("kinematic-b"),
    instant,
    { x: si.meters(10), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
    { x: si.radiansPerSecond(0), y: si.radiansPerSecond(0), z: si.radiansPerSecond(0) },
    { x: si.metersPerSecond(2), y: si.metersPerSecond(0), z: si.metersPerSecond(0) },
  ));
  const velocity = value(transformVelocity(
    transform,
    { x: si.meters(1), y: si.meters(0), z: si.meters(0) },
    { x: si.metersPerSecond(3), y: si.metersPerSecond(0), z: si.metersPerSecond(0) },
  ));
  closeVector(velocity, { x: 5, y: 0, z: 0 });
});

test("coordinate velocity includes angular transport velocity omega cross radius", () => {
  const transform = value(createRigidTransform(
    identifier("rotating-a"),
    identifier("rotating-b"),
    instant,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
    { x: si.radiansPerSecond(0), y: si.radiansPerSecond(0), z: si.radiansPerSecond(2) },
    { x: si.metersPerSecond(0), y: si.metersPerSecond(0), z: si.metersPerSecond(0) },
  ));
  const velocity = value(transformVelocity(
    transform,
    { x: si.meters(3), y: si.meters(0), z: si.meters(0) },
    { x: si.metersPerSecond(0), y: si.metersPerSecond(0), z: si.metersPerSecond(0) },
  ));
  closeVector(velocity, { x: 0, y: 6, z: 0 });
});

test("kinematic transforms invert and compose to a stationary identity", () => {
  const q = value(quaternionFromAxisAngle(value(vector3(0, 0, 1)), si.radians(Math.PI / 3)));
  const transform = value(createRigidTransform(
    identifier("kinematic-source"),
    identifier("kinematic-target"),
    instant,
    { x: si.meters(4), y: si.meters(-2), z: si.meters(1) },
    q,
    { x: si.radiansPerSecond(0.1), y: si.radiansPerSecond(-0.2), z: si.radiansPerSecond(0.3) },
    { x: si.metersPerSecond(1.5), y: si.metersPerSecond(-0.5), z: si.metersPerSecond(2) },
  ));
  const inverse = value(invertRigidTransform(transform));
  const identity = value(composeRigidTransforms(transform, inverse));
  closeVector(identity.translation, { x: 0, y: 0, z: 0 }, 1e-11);
  closeVector(identity.angularVelocity, { x: 0, y: 0, z: 0 }, 1e-12);
  closeVector(identity.originVelocity, { x: 0, y: 0, z: 0 }, 1e-11);
});

test("velocity conversion refuses transforms with unknown rates instead of assuming zero", () => {
  const transform = value(createRigidTransform(
    identifier("unknown-rate-a"),
    identifier("unknown-rate-b"),
    instant,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
  ));
  assert.equal(transformVelocity(
    transform,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    { x: si.metersPerSecond(1), y: si.metersPerSecond(0), z: si.metersPerSecond(0) },
  ).ok, false);
  assert.equal(createRigidTransform(
    identifier("invalid-rate-a"),
    identifier("invalid-rate-b"),
    instant,
    { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
    identityQuaternion(),
    undefined,
    { x: si.metersPerSecond(1), y: si.metersPerSecond(0), z: si.metersPerSecond(0) },
  ).ok, false);
});
