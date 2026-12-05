import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import { quaternionFromAxisAngle } from "../../dist/mathematics/index.js";
import { computeStageSeparationImpulse } from "../../dist/flight-dynamics/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}
function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

test("stage separation distributes relative delta-v by mass and conserves centre-of-mass momentum", () => {
  const yaw90 = value(quaternionFromAxisAngle(
    { x: 0, y: 0, z: 1 }, si.radians(Math.PI / 2),
  ));
  const result = value(computeStageSeparationImpulse({
    remainingVehicleMass: si.kilograms(300),
    separatedStageMass: si.kilograms(700),
    relativeSeparationVelocityBody: {
      x: si.metersPerSecond(2), y: si.metersPerSecond(0), z: si.metersPerSecond(0),
    },
    attitudeBodyToInertial: yaw90,
  }));
  close(result.remainingVehicleDeltaVelocityInertial.x, 0, 1e-14);
  close(result.remainingVehicleDeltaVelocityInertial.y, 1.4, 1e-14);
  close(result.separatedStageDeltaVelocityInertial.x, 0, 1e-14);
  close(result.separatedStageDeltaVelocityInertial.y, -0.6, 1e-14);
  close(result.relativeSeparationVelocityInertial.y, 2, 1e-14);
  close(result.centreOfMassVelocityResidual.x, 0, 1e-14);
  close(result.centreOfMassVelocityResidual.y, 0, 1e-14);
  close(result.centreOfMassVelocityResidual.z, 0, 1e-14);
});

test("stage separation rejects non-positive masses and never invents a default velocity", () => {
  const orientation = value(quaternionFromAxisAngle(
    { x: 1, y: 0, z: 0 }, si.radians(0),
  ));
  const result = computeStageSeparationImpulse({
    remainingVehicleMass: si.kilograms(0),
    separatedStageMass: si.kilograms(10),
    relativeSeparationVelocityBody: {
      x: si.metersPerSecond(1), y: si.metersPerSecond(0), z: si.metersPerSecond(0),
    },
    attitudeBodyToInertial: orientation,
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});
