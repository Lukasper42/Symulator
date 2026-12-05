import assert from "node:assert/strict";
import test from "node:test";
import { PHYSICAL_CONSTANTS, si } from "../../dist/foundation/index.js";
import { createPointMassGravityModel } from "../../dist/orbital-mechanics/index.js";

const epoch = Object.freeze({ iso8601: "2026-01-01T00:00:00Z", standard: "UTC" });
const at = Object.freeze({ epoch, elapsed: si.seconds(0) });
const body = "earth";
const frame = "earth-centered-inertial";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}
function model(overrides = {}) {
  return value(createPointMassGravityModel({
    id: "earth-point-mass",
    version: "1.0.0",
    primaryBody: body,
    gravitationalParameter: PHYSICAL_CONSTANTS.earth.standardGravitationalParameter,
    minimumRadius: PHYSICAL_CONSTANTS.earth.equatorialRadius,
    ...overrides,
  }));
}
function query(position, primaryBody = body) {
  return { at, primaryBody, referenceFrame: frame, position };
}
function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

test("Earth point-mass gravity matches mu/r² at the equatorial reference radius", () => {
  const gravity = model();
  const radius = Number(PHYSICAL_CONSTANTS.earth.equatorialRadius);
  const result = value(gravity.evaluate(query({ x: radius, y: 0, z: 0 })));
  close(result.acceleration.x, -Number(PHYSICAL_CONSTANTS.earth.standardGravitationalParameter) / (radius * radius), 1e-12);
  close(result.acceleration.y, 0, 0);
  close(result.acceleration.z, 0, 0);
  assert.equal(result.referenceFrame, frame);
});

test("point-mass acceleration points toward the body and obeys inverse-square scaling", () => {
  const gravity = model({ minimumRadius: si.meters(1) });
  const near = value(gravity.evaluate(query({ x: 7_000_000, y: 0, z: 0 }))).acceleration.x;
  const far = value(gravity.evaluate(query({ x: 14_000_000, y: 0, z: 0 }))).acceleration.x;
  assert.ok(near < 0);
  close(far / near, 0.25, 1e-14);
});

test("point-mass model rejects a different primary body and positions inside its guard radius", () => {
  const gravity = model();
  const mismatch = gravity.evaluate(query({ x: 7_000_000, y: 0, z: 0 }, "moon"));
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.error.code, "model.incompatible");
  const inside = gravity.evaluate(query({ x: 1, y: 0, z: 0 }));
  assert.equal(inside.ok, false);
  assert.equal(inside.error.code, "gravity.singular-position");
});

test("invalid gravitational parameters are rejected during model creation", () => {
  const result = createPointMassGravityModel({
    id: "bad",
    version: "1",
    primaryBody: body,
    gravitationalParameter: si.cubicMetersPerSecondSquared(-1),
    minimumRadius: si.meters(1),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});
