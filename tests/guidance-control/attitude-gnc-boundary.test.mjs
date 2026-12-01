import assert from "node:assert/strict";
import test from "node:test";
import {
  createEpoch,
  createTimeInstant,
  identifier,
  si,
} from "../../dist/foundation/index.js";
import {
  identityQuaternion,
  quaternionFromAxisAngle,
} from "../../dist/mathematics/index.js";
import {
  evaluateAttitudeControl,
} from "../../dist/guidance-control/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

const epoch = value(createEpoch("2026-01-01T00:00:00Z", "UTC"));
const otherEpoch = value(createEpoch("2026-01-02T00:00:00Z", "UTC"));
function instant(seconds, selectedEpoch = epoch) {
  return value(createTimeInstant(selectedEpoch, seconds));
}

const vehicleId = identifier("attitude-test-vehicle");
const bodyFrame = identifier("attitude-test-body");
const inertialFrame = identifier("attitude-test-inertial");
const guidanceModelId = identifier("test-guidance");
const estimatorModelId = identifier("test-estimator");
const controllerId = identifier("test-attitude-controller");

function tensor(x, y, z) {
  return Object.freeze({
    m11: si.kilogramSquareMeters(x), m12: 0, m13: 0,
    m21: 0, m22: si.kilogramSquareMeters(y), m23: 0,
    m31: 0, m32: 0, m33: si.kilogramSquareMeters(z),
  });
}

function input(overrides = {}) {
  const base = {
    guidance: {
      vehicleId,
      bodyFrame,
      inertialFrame,
      guidanceModelId,
      guidanceModelVersion: "1.0.0",
      validFrom: instant(1),
      validUntil: instant(10),
      desiredAttitudeBodyToInertial: identityQuaternion(),
    },
    navigation: {
      vehicleId,
      bodyFrame,
      inertialFrame,
      estimatorModelId,
      estimatorModelVersion: "2.1.0",
      at: instant(5),
      quality: { status: "valid" },
      estimatedAttitudeBodyToInertial: identityQuaternion(),
      estimatedAngularVelocityBody: {
        x: si.radiansPerSecond(0),
        y: si.radiansPerSecond(0),
        z: si.radiansPerSecond(0),
      },
    },
    inertiaTensorBody: tensor(2, 3, 4),
    settings: {
      proportionalGainPerSecondSquared: { x: 2, y: 2, z: 2 },
      derivativeGainPerSecond: { x: 1, y: 1, z: 1 },
      maximumMomentBody: {
        x: si.newtonMeters(100),
        y: si.newtonMeters(100),
        z: si.newtonMeters(100),
      },
    },
    controllerId,
    controllerVersion: "attitude-pd-v1",
  };
  return {
    ...base,
    ...overrides,
    guidance: { ...base.guidance, ...(overrides.guidance ?? {}) },
    navigation: { ...base.navigation, ...(overrides.navigation ?? {}) },
  };
}

test("separates guidance, navigation and control with a timestamped body-moment command", () => {
  const result = value(evaluateAttitudeControl(input()));
  assert.equal(result.vehicleId, vehicleId);
  assert.equal(result.bodyFrame, bodyFrame);
  assert.equal(result.inertialFrame, inertialFrame);
  assert.equal(result.at.elapsed, 5);
  assert.equal(result.guidanceModelId, guidanceModelId);
  assert.equal(result.estimatorModelId, estimatorModelId);
  assert.deepEqual(result.commandedMomentBody, {
    x: 0, y: 0, z: 0,
  });
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.at), true);
});

test("uses the supplied guidance target and keeps the control moment in body axes", () => {
  const target = value(quaternionFromAxisAngle(
    { x: 0, y: 0, z: 1 },
    si.radians(0.1),
  ));
  const result = value(evaluateAttitudeControl(input({
    guidance: { desiredAttitudeBodyToInertial: target },
  })));
  assert.ok(result.commandedMomentBody.z > 0);
  assert.ok(result.attitudeErrorRotationVectorBody.z > 0);
});

test("rejects guidance and navigation for different vehicles", () => {
  const result = evaluateAttitudeControl(input({
    navigation: { vehicleId: identifier("other-vehicle") },
  }));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});

test("rejects mismatched body or inertial frames", () => {
  const bodyMismatch = evaluateAttitudeControl(input({
    navigation: { bodyFrame: identifier("other-body-frame") },
  }));
  const inertialMismatch = evaluateAttitudeControl(input({
    guidance: { inertialFrame: identifier("other-inertial-frame") },
  }));
  assert.equal(bodyMismatch.ok, false);
  assert.equal(bodyMismatch.error.code, "coordinate.frame-mismatch");
  assert.equal(inertialMismatch.ok, false);
  assert.equal(inertialMismatch.error.code, "coordinate.frame-mismatch");
});

test("rejects mismatched epochs rather than comparing unlike time scales", () => {
  const result = evaluateAttitudeControl(input({
    navigation: { at: instant(5, otherEpoch) },
  }));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "time.invalid-instant");
});

test("requires an ordered guidance validity interval and an in-range navigation sample", () => {
  const reversed = evaluateAttitudeControl(input({
    guidance: {
      validFrom: instant(8),
      validUntil: instant(7),
    },
  }));
  const before = evaluateAttitudeControl(input({
    navigation: { at: instant(0) },
  }));
  const after = evaluateAttitudeControl(input({
    navigation: { at: instant(11) },
  }));
  assert.equal(reversed.ok, false);
  assert.equal(before.ok, false);
  assert.equal(after.ok, false);
});

test("accepts navigation samples on both inclusive guidance interval boundaries", () => {
  assert.equal(evaluateAttitudeControl(input({
    navigation: { at: instant(1) },
  })).ok, true);
  assert.equal(evaluateAttitudeControl(input({
    navigation: { at: instant(10) },
  })).ok, true);
});

test("degraded and invalid navigation quality inhibit attitude control", () => {
  const degraded = evaluateAttitudeControl(input({
    navigation: { quality: { status: "degraded", reason: "sensor disagreement" } },
  }));
  const invalid = evaluateAttitudeControl(input({
    navigation: { quality: { status: "invalid", reason: "estimator divergence" } },
  }));
  assert.equal(degraded.ok, false);
  assert.equal(invalid.ok, false);
  assert.match(degraded.error.message, /degraded/);
  assert.match(invalid.error.message, /invalid/);
});

test("rejects malformed quality, non-finite rates and invalid attitude quaternions", () => {
  const malformedQuality = evaluateAttitudeControl(input({
    navigation: { quality: { status: "degraded", reason: " " } },
  }));
  const nonFiniteRate = evaluateAttitudeControl(input({
    navigation: {
      estimatedAngularVelocityBody: { x: Number.NaN, y: 0, z: 0 },
    },
  }));
  const zeroQuaternion = evaluateAttitudeControl(input({
    navigation: {
      estimatedAttitudeBodyToInertial: { x: 0, y: 0, z: 0, w: 0 },
    },
  }));
  assert.equal(malformedQuality.ok, false);
  assert.equal(nonFiniteRate.ok, false);
  assert.equal(zeroQuaternion.ok, false);
});

test("rejects missing provenance and repeats deterministically without mutating inputs", () => {
  const request = input();
  const before = structuredClone(request);
  const first = value(evaluateAttitudeControl(request));
  const second = value(evaluateAttitudeControl(request));
  assert.deepEqual(first, second);
  assert.deepEqual(request, before);
  assert.equal(evaluateAttitudeControl(input({
    controllerVersion: " ",
  })).ok, false);
  assert.equal(evaluateAttitudeControl(input({
    guidance: { guidanceModelId: "" },
  })).ok, false);
  assert.equal(evaluateAttitudeControl(input({
    navigation: { estimatorModelVersion: "" },
  })).ok, false);
});


test("returns a validation Result and retains the original cause when request accessors throw", () => {
  const topLevelCause = new Error("guidance accessor failed");
  const topLevelRequest = new Proxy(input(), {
    get(target, property, receiver) {
      if (property === "guidance") throw topLevelCause;
      return Reflect.get(target, property, receiver);
    },
  });
  const topLevelResult = evaluateAttitudeControl(topLevelRequest);
  assert.equal(topLevelResult.ok, false);
  assert.equal(topLevelResult.error.code, "validation.failed");
  assert.equal(topLevelResult.error.cause, topLevelCause);

  const nestedCause = new Error("navigation quality accessor failed");
  const nestedRequest = input();
  Object.defineProperty(nestedRequest.navigation, "quality", {
    configurable: true,
    get() {
      throw nestedCause;
    },
  });
  const nestedResult = evaluateAttitudeControl(nestedRequest);
  assert.equal(nestedResult.ok, false);
  assert.equal(nestedResult.error.code, "validation.failed");
  assert.equal(nestedResult.error.cause, nestedCause);
});
