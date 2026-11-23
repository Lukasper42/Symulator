import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import { evaluateTvcGimbalActuator } from "../../dist/guidance-control/index.js";

function input(overrides = {}) {
  return {
    actualAngles: { pitch: si.radians(0), yaw: si.radians(0) },
    commandedAngles: { pitch: si.radians(0.2), yaw: si.radians(-0.1) },
    parameters: {
      maximumDeflection: si.radians(0.4),
      maximumRate: si.radiansPerSecond(0.5),
      timeConstant: si.seconds(0.2),
    },
    ...overrides,
  };
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

test("evaluates the first-order rate for both independent gimbal axes", () => {
  const result = value(evaluateTvcGimbalActuator(input()));
  assert.equal(result.pitchRate, 0.5);
  assert.equal(result.yawRate, -0.5);
  assert.equal(Object.isFrozen(result), true);
});

test("limits demanded actuator rate without changing the requested position", () => {
  const result = value(evaluateTvcGimbalActuator(input({
    commandedAngles: { pitch: si.radians(0.05), yaw: si.radians(-0.02) },
    parameters: {
      maximumDeflection: si.radians(0.4),
      maximumRate: si.radiansPerSecond(0.1),
      timeConstant: si.seconds(0.05),
    },
  })));
  assert.equal(result.pitchRate, 0.1);
  assert.equal(result.yawRate, -0.1);
});

test("prevents outward motion at positive and negative mechanical stops", () => {
  const result = value(evaluateTvcGimbalActuator(input({
    actualAngles: { pitch: si.radians(0.4), yaw: si.radians(-0.4) },
    commandedAngles: { pitch: si.radians(0.4), yaw: si.radians(-0.4) },
  })));
  assert.equal(result.pitchRate, 0);
  assert.equal(result.yawRate, 0);
});

test("allows motion away from a mechanical stop", () => {
  const result = value(evaluateTvcGimbalActuator(input({
    actualAngles: { pitch: si.radians(0.4), yaw: si.radians(-0.4) },
    commandedAngles: { pitch: si.radians(0), yaw: si.radians(0) },
  })));
  assert.equal(result.pitchRate, -0.5);
  assert.equal(result.yawRate, 0.5);
});

test("rejects commands and states outside the declared mechanical travel", () => {
  assert.equal(evaluateTvcGimbalActuator(input({
    commandedAngles: { pitch: si.radians(0.41), yaw: si.radians(0) },
  })).ok, false);
  assert.equal(evaluateTvcGimbalActuator(input({
    actualAngles: { pitch: si.radians(0), yaw: si.radians(-0.41) },
  })).ok, false);
});

test("rejects missing, non-finite and non-positive actuator parameters", () => {
  assert.equal(evaluateTvcGimbalActuator(input({
    parameters: {
      maximumDeflection: si.radians(0.4),
      maximumRate: si.radiansPerSecond(0),
      timeConstant: si.seconds(0.2),
    },
  })).ok, false);
  assert.equal(evaluateTvcGimbalActuator(input({
    parameters: {
      maximumDeflection: si.radians(0.4),
      maximumRate: si.radiansPerSecond(0.5),
      timeConstant: si.seconds(Number.NaN),
    },
  })).ok, false);
  assert.equal(evaluateTvcGimbalActuator(input({
    actualAngles: { pitch: si.radians(Number.POSITIVE_INFINITY), yaw: si.radians(0) },
  })).ok, false);
});

test("repeats deterministically for identical state, command and parameters", () => {
  const first = value(evaluateTvcGimbalActuator(input()));
  const second = value(evaluateTvcGimbalActuator(input()));
  assert.deepEqual(first, second);
});
