import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import {
  identityQuaternion,
  quaternionFromAxisAngle,
} from "../../dist/mathematics/index.js";
import {
  evaluateAttitudeRegulationController,
} from "../../dist/guidance-control/index.js";

function tensor(x, y, z) {
  return Object.freeze({
    m11: si.kilogramSquareMeters(x), m12: 0, m13: 0,
    m21: 0, m22: si.kilogramSquareMeters(y), m23: 0,
    m31: 0, m32: 0, m33: si.kilogramSquareMeters(z),
  });
}

function input(overrides = {}) {
  return {
    currentAttitudeBodyToInertial: identityQuaternion(),
    currentAngularVelocityBody: {
      x: si.radiansPerSecond(0),
      y: si.radiansPerSecond(0),
      z: si.radiansPerSecond(0),
    },
    inertiaTensorBody: tensor(2, 3, 4),
    target: {
      desiredAttitudeBodyToInertial: identityQuaternion(),
      settings: {
        proportionalGainPerSecondSquared: { x: 2, y: 2, z: 2 },
        derivativeGainPerSecond: { x: 1, y: 1, z: 1 },
        maximumMomentBody: {
          x: si.newtonMeters(100),
          y: si.newtonMeters(100),
          z: si.newtonMeters(100),
        },
      },
    },
    ...overrides,
  };
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

test("quaternion PD controller maps a 90-degree attitude target into body torque", () => {
  const desired = value(quaternionFromAxisAngle(
    { x: 0, y: 0, z: 1 },
    si.radians(Math.PI / 2),
  ));
  const result = value(evaluateAttitudeRegulationController(input({
    target: {
      desiredAttitudeBodyToInertial: desired,
      settings: {
        proportionalGainPerSecondSquared: { x: 2, y: 2, z: 2 },
        derivativeGainPerSecond: { x: 0, y: 0, z: 0 },
        maximumMomentBody: {
          x: si.newtonMeters(100),
          y: si.newtonMeters(100),
          z: si.newtonMeters(100),
        },
      },
    },
  })));
  close(result.attitudeErrorRotationVectorBody.z, Math.PI / 2);
  close(result.unconstrainedMomentBody.z, 4 * Math.PI);
  close(result.commandedMomentBody.z, 4 * Math.PI);
  assert.deepEqual(result.saturatedAxes, { x: false, y: false, z: false });
});

test("quaternion sign ambiguity does not change the shortest-arc command", () => {
  const desired = value(quaternionFromAxisAngle(
    { x: 0, y: 1, z: 0 },
    si.radians(0.4),
  ));
  const positive = value(evaluateAttitudeRegulationController(input({
    target: { ...input().target, desiredAttitudeBodyToInertial: desired },
  })));
  const negative = value(evaluateAttitudeRegulationController(input({
    target: {
      ...input().target,
      desiredAttitudeBodyToInertial: {
        x: -desired.x, y: -desired.y, z: -desired.z, w: -desired.w,
      },
    },
  })));
  close(positive.commandedMomentBody.y, negative.commandedMomentBody.y);
  close(positive.attitudeErrorRotationVectorBody.y, negative.attitudeErrorRotationVectorBody.y);
});

test("computed-torque term cancels the rigid-body gyroscopic moment for zero attitude error", () => {
  const result = value(evaluateAttitudeRegulationController(input({
    currentAngularVelocityBody: {
      x: si.radiansPerSecond(1),
      y: si.radiansPerSecond(2),
      z: si.radiansPerSecond(3),
    },
    target: {
      ...input().target,
      settings: {
        proportionalGainPerSecondSquared: { x: 0, y: 0, z: 0 },
        derivativeGainPerSecond: { x: 0, y: 0, z: 0 },
        maximumMomentBody: {
          x: si.newtonMeters(100),
          y: si.newtonMeters(100),
          z: si.newtonMeters(100),
        },
      },
    },
  })));
  close(result.commandedMomentBody.x, 6);
  close(result.commandedMomentBody.y, -6);
  close(result.commandedMomentBody.z, 2);
});

test("derivative feedback damps body rate and moment limits saturate each axis independently", () => {
  const result = value(evaluateAttitudeRegulationController(input({
    currentAngularVelocityBody: {
      x: si.radiansPerSecond(0),
      y: si.radiansPerSecond(0),
      z: si.radiansPerSecond(0.5),
    },
    target: {
      desiredAttitudeBodyToInertial: value(quaternionFromAxisAngle(
        { x: 1, y: 0, z: 0 },
        si.radians(Math.PI / 2),
      )),
      settings: {
        proportionalGainPerSecondSquared: { x: 10, y: 0, z: 0 },
        derivativeGainPerSecond: { x: 0, y: 0, z: 2 },
        maximumMomentBody: {
          x: si.newtonMeters(2),
          y: si.newtonMeters(2),
          z: si.newtonMeters(2),
        },
      },
    },
  })));
  close(result.unconstrainedMomentBody.x, 10 * Math.PI);
  close(result.commandedMomentBody.x, 2);
  close(result.commandedMomentBody.z, -2);
  assert.deepEqual(result.saturatedAxes, { x: true, y: false, z: true });
});

test("controller rejects negative gains and singular or asymmetric inertia", () => {
  const negativeGain = evaluateAttitudeRegulationController(input({
    target: {
      ...input().target,
      settings: {
        ...input().target.settings,
        proportionalGainPerSecondSquared: { x: -1, y: 0, z: 0 },
      },
    },
  }));
  assert.equal(negativeGain.ok, false);

  const singularInertia = evaluateAttitudeRegulationController(input({
    inertiaTensorBody: tensor(0, 1, 1),
  }));
  assert.equal(singularInertia.ok, false);

  const asymmetricInertia = evaluateAttitudeRegulationController(input({
    inertiaTensorBody: {
      ...tensor(1, 1, 1),
      m12: si.kilogramSquareMeters(0.2),
    },
  }));
  assert.equal(asymmetricInertia.ok, false);
});


test("contains Proxy access exceptions at the public controller boundary", () => {
  const cause = new Error("controller request proxy failed");
  const request = new Proxy(input(), {
    get(target, property, receiver) {
      if (property === "target") throw cause;
      return Reflect.get(target, property, receiver);
    },
  });
  const result = evaluateAttitudeRegulationController(request);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
  assert.equal(result.error.cause, cause);
});

test("preserves nested controller setting getter failures", () => {
  const cause = new Error("controller settings getter failed");
  const request = input();
  Object.defineProperty(request.target.settings, "maximumMomentBody", {
    configurable: true,
    get() { throw cause; },
  });
  const result = evaluateAttitudeRegulationController(request);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
  assert.equal(result.error.cause, cause);
});
