import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import {
  evaluateAerodynamicDrag,
  evaluateRocketEngine,
} from "../../dist/physics-models/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}
function engine(overrides = {}) {
  return {
    id: "test-engine",
    version: "1.0.0",
    massFlowRate: si.kilogramsPerSecond(10),
    exhaustVelocity: si.metersPerSecond(2_500),
    nozzleExitArea: si.squareMeters(0.5),
    nozzleExitPressure: si.pascals(100_000),
    ...overrides,
  };
}
function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

test("rocket engine applies the ideal nozzle pressure correction and scales the chosen throttle", () => {
  const result = value(evaluateRocketEngine(
    engine(), si.pascals(101_325), 0.5,
  ));
  close(result.thrust, 12_168.75, 1e-9);
  close(result.propellantMassFlowRate, 5, 1e-12);
  close(result.effectiveSpecificImpulse,
    12_168.75 / (5 * 9.80665), 1e-12);
});

test("rocket engine vacuum operation includes the exit-pressure term", () => {
  const result = value(evaluateRocketEngine(engine(), si.pascals(0), 1));
  close(result.thrust, 75_000, 1e-9);
  close(result.propellantMassFlowRate, 10, 1e-12);
});

test("rocket engine rejects over-expanded negative-thrust points and invalid throttle", () => {
  const invalidPressure = evaluateRocketEngine(engine({
    nozzleExitPressure: si.pascals(1_000),
  }), si.pascals(101_325), 1);
  assert.equal(invalidPressure.ok, false);
  assert.equal(invalidPressure.error.code, "propulsion.invalid-operating-point");
  const invalidThrottle = evaluateRocketEngine(engine(), si.pascals(0), 1.1);
  assert.equal(invalidThrottle.ok, false);
  assert.equal(invalidThrottle.error.code, "validation.failed");
});

test("aerodynamic drag has the correct q-bar scaling and opposes relative airflow", () => {
  const result = value(evaluateAerodynamicDrag({
    modelId: "constant-cd-drag",
    referenceFrame: "earth-centered-inertial",
    relativeAirVelocity: { x: 100, y: 0, z: 0 },
    density: si.kilogramsPerCubicMeter(1.225),
    dragCoefficient: si.dimensionless(0.5),
    referenceArea: si.squareMeters(10),
    speedOfSound: si.metersPerSecond(340),
  }));
  close(result.dynamicPressure, 6_125, 1e-9);
  close(result.force.x, -30_625, 1e-9);
  close(result.force.y, 0, 0);
  close(result.machNumber, 100 / 340, 1e-14);
});

test("zero relative speed produces exactly zero drag", () => {
  const result = value(evaluateAerodynamicDrag({
    modelId: "zero-speed",
    referenceFrame: "body-frame",
    relativeAirVelocity: { x: 0, y: 0, z: 0 },
    density: si.kilogramsPerCubicMeter(1.225),
    dragCoefficient: si.dimensionless(0.4),
    referenceArea: si.squareMeters(2),
  }));
  assert.deepEqual(result.force, { x: 0, y: 0, z: 0 });
  assert.equal(result.dynamicPressure, 0);
  assert.equal("machNumber" in result, false);
});

test("aerodynamic model rejects negative density and zero reference area", () => {
  const base = {
    modelId: "bad-drag",
    referenceFrame: "frame",
    relativeAirVelocity: { x: 10, y: 0, z: 0 },
    density: si.kilogramsPerCubicMeter(-1),
    dragCoefficient: si.dimensionless(0.4),
    referenceArea: si.squareMeters(1),
  };
  const negativeDensity = evaluateAerodynamicDrag(base);
  assert.equal(negativeDensity.ok, false);
  assert.equal(negativeDensity.error.code, "validation.failed");
  const zeroArea = evaluateAerodynamicDrag({
    ...base,
    density: si.kilogramsPerCubicMeter(1),
    referenceArea: si.squareMeters(0),
  });
  assert.equal(zeroArea.ok, false);
});
