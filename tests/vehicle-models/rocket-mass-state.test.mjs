import assert from "node:assert/strict";
import test from "node:test";
import { si } from "../../dist/foundation/index.js";
import {
  consumeActiveStagePropellant,
  createRocketVehicleMassState,
  getRocketVehicleTotalMass,
  separateSpentRocketStage,
} from "../../dist/vehicle-models/index.js";

const configuration = Object.freeze({
  id: "two-stage-test-vehicle",
  version: "1.0.0",
  payloadMass: si.kilograms(10),
  stages: Object.freeze([
    Object.freeze({ id: "stage-1", dryMass: si.kilograms(100), propellantMass: si.kilograms(500) }),
    Object.freeze({ id: "stage-2", dryMass: si.kilograms(50), propellantMass: si.kilograms(100) }),
  ]),
});

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}
function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

test("initial vehicle mass includes all dry stages, propellant and payload", () => {
  const state = value(createRocketVehicleMassState(configuration));
  close(value(getRocketVehicleTotalMass(configuration, state)), 760);
  assert.equal(Object.isFrozen(state), true);
  assert.equal(Object.isFrozen(state.remainingPropellantMasses), true);
});

test("propellant is consumed from the active stage only and cannot become negative", () => {
  const state = value(createRocketVehicleMassState(configuration));
  const consumed = value(consumeActiveStagePropellant(
    configuration, state, si.kilograms(650),
  ));
  close(consumed.consumedMass, 500);
  close(consumed.remainingActiveStagePropellant, 0);
  assert.equal(consumed.activeStageDepleted, true);
  close(consumed.state.remainingPropellantMasses[1], 100);
  close(value(getRocketVehicleTotalMass(configuration, consumed.state)), 260);
});

test("a spent stage can be jettisoned explicitly and updates vehicle mass", () => {
  const initial = value(createRocketVehicleMassState(configuration));
  const burned = value(consumeActiveStagePropellant(
    configuration, initial, si.kilograms(500),
  )).state;
  const separated = value(separateSpentRocketStage(configuration, burned));
  assert.equal(separated.separatedStageId, "stage-1");
  close(separated.jettisonedDryMass, 100);
  close(separated.totalMassAfterSeparation, 160);
  assert.equal(separated.state.activeStageIndex, 1);
});

test("stage separation before propellant depletion is rejected", () => {
  const state = value(createRocketVehicleMassState(configuration));
  const result = separateSpentRocketStage(configuration, state);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "vehicle.stage-not-separable");
});

test("mass states cannot be reused with a different vehicle configuration version", () => {
  const state = value(createRocketVehicleMassState(configuration));
  const changed = { ...configuration, version: "2.0.0" };
  const result = getRocketVehicleTotalMass(changed, state);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "model.incompatible");
});


test("rejects propellant retained in a stage that has already been jettisoned", () => {
  const initial = value(createRocketVehicleMassState(configuration));
  const depleted = value(consumeActiveStagePropellant(
    configuration, initial, si.kilograms(500),
  )).state;
  const separated = value(separateSpentRocketStage(configuration, depleted)).state;
  const forged = {
    ...separated,
    remainingPropellantMasses: Object.freeze([
      si.kilograms(1),
      si.kilograms(100),
    ]),
  };
  const result = getRocketVehicleTotalMass(configuration, forged);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "model.incompatible");
});

test("rejects propellant consumption in a future stage before it becomes active", () => {
  const initial = value(createRocketVehicleMassState(configuration));
  const forged = {
    ...initial,
    remainingPropellantMasses: Object.freeze([
      si.kilograms(500),
      si.kilograms(99),
    ]),
  };
  const result = getRocketVehicleTotalMass(configuration, forged);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "model.incompatible");
});

test("discarded dry mass must match the exact configured stages already separated", () => {
  const initial = value(createRocketVehicleMassState(configuration));
  const depleted = value(consumeActiveStagePropellant(
    configuration, initial, si.kilograms(500),
  )).state;
  const separated = value(separateSpentRocketStage(configuration, depleted)).state;
  const forged = { ...separated, discardedDryMass: si.kilograms(99) };
  const result = getRocketVehicleTotalMass(configuration, forged);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "model.incompatible");
});

test("valid serial-stage transitions preserve inventory and discarded-mass invariants", () => {
  const initial = value(createRocketVehicleMassState(configuration));
  const firstBurn = value(consumeActiveStagePropellant(
    configuration, initial, si.kilograms(500),
  )).state;
  const firstSeparation = value(separateSpentRocketStage(configuration, firstBurn));
  close(firstSeparation.totalMassAfterSeparation, 160);

  const secondBurn = value(consumeActiveStagePropellant(
    configuration, firstSeparation.state, si.kilograms(20),
  )).state;
  close(value(getRocketVehicleTotalMass(configuration, secondBurn)), 140);

  const secondDepletion = value(consumeActiveStagePropellant(
    configuration, secondBurn, si.kilograms(80),
  )).state;
  const secondSeparation = value(separateSpentRocketStage(configuration, secondDepletion));
  assert.equal(secondSeparation.state.activeStageIndex, 2);
  close(secondSeparation.state.discardedDryMass, 150);
  close(secondSeparation.totalMassAfterSeparation, 10);
});

test("rejects malformed configuration and mass-state objects without throwing", () => {
  assert.equal(createRocketVehicleMassState(null).ok, false);
  assert.equal(createRocketVehicleMassState({
    ...configuration,
    stages: [null],
  }).ok, false);
  assert.equal(getRocketVehicleTotalMass(configuration, null).ok, false);
});
