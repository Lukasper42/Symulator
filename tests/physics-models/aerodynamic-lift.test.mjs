import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import { evaluateAerodynamicLift } from "../../dist/physics-models/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}
function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

test("coefficient lift is perpendicular to airflow and matches q times CL times area", () => {
  const result = value(evaluateAerodynamicLift({
    modelId: "test-lift",
    referenceFrame: "inertial",
    relativeAirVelocity: {
      x: si.metersPerSecond(100), y: si.metersPerSecond(0), z: si.metersPerSecond(0),
    },
    liftNormal: { x: 0, y: 1, z: 0 },
    density: si.kilogramsPerCubicMeter(1.2),
    liftCoefficient: 0.5,
    referenceArea: si.squareMeters(10),
  }));
  close(result.dynamicPressure, 6000, 1e-10);
  close(result.force.x, 0, 0);
  close(result.force.y, 30000, 1e-9);
  close(result.force.z, 0, 0);
});

test("lift normal parallel to airflow gives zero lift instead of an arbitrary direction", () => {
  const result = value(evaluateAerodynamicLift({
    modelId: "degenerate-lift",
    referenceFrame: "inertial",
    relativeAirVelocity: {
      x: si.metersPerSecond(100), y: si.metersPerSecond(0), z: si.metersPerSecond(0),
    },
    liftNormal: { x: 1, y: 0, z: 0 },
    density: si.kilogramsPerCubicMeter(1.2),
    liftCoefficient: 0.5,
    referenceArea: si.squareMeters(10),
  }));
  assert.deepEqual(result.force, { x: 0, y: 0, z: 0 });
});

test("zero airspeed produces zero lift and invalid negative density is rejected", () => {
  const base = {
    modelId: "stationary-lift",
    referenceFrame: "inertial",
    relativeAirVelocity: {
      x: si.metersPerSecond(0), y: si.metersPerSecond(0), z: si.metersPerSecond(0),
    },
    liftNormal: { x: 0, y: 1, z: 0 },
    density: si.kilogramsPerCubicMeter(1.2),
    liftCoefficient: 0.5,
    referenceArea: si.squareMeters(10),
  };
  const stationary = value(evaluateAerodynamicLift(base));
  assert.deepEqual(stationary.force, { x: 0, y: 0, z: 0 });
  const invalid = evaluateAerodynamicLift({
    ...base,
    density: si.kilogramsPerCubicMeter(-1),
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, "validation.failed");
});
