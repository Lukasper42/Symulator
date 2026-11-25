import assert from "node:assert/strict";
import test from "node:test";
import { createEpoch, createTimeInstant, si } from "../../dist/foundation/index.js";
import {
  advanceCylindricalPropellantTankState,
  createCylindricalPropellantTankState,
} from "../../dist/vehicle-models/index.js";

const epochResult = createEpoch("2026-01-01T00:00:00Z", "UTC");
assert.equal(epochResult.ok, true);
const epoch = epochResult.value;

function instant(elapsed) {
  const result = createTimeInstant(epoch, elapsed);
  assert.equal(result.ok, true);
  return result.value;
}

function tank(overrides = {}) {
  return {
    propellantComponentId: "tank-state-test-propellant",
    bottomCenterBody: {
      x: si.meters(0),
      y: si.meters(0),
      z: si.meters(0),
    },
    axisDirectionBody: {
      x: si.dimensionless(0),
      y: si.dimensionless(0),
      z: si.dimensionless(1),
    },
    internalRadius: si.meters(1),
    internalLength: si.meters(4),
    propellantDensity: si.kilogramsPerCubicMeter(1000),
    ...overrides,
  };
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance = 1e-12) {
  const allowed = tolerance * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= allowed,
    "Expected " + actual + " to be within " + allowed + " of " + expected);
}

test("creates an immutable tank state at an explicit epoch and instant", () => {
  const state = value(createCylindricalPropellantTankState(
    tank(),
    instant(12.5),
    si.dimensionless(0.5),
  ));
  close(state.at.elapsed, 12.5);
  close(state.fillFraction, 0.5);
  close(state.propellantMass, 2000 * Math.PI);
  assert.equal(Object.isFrozen(state), true);
  assert.equal(Object.isFrozen(state.at), true);
  assert.equal(Object.isFrozen(state.at.epoch), true);
  assert.equal(Object.isFrozen(state.tankDefinition), true);
  assert.equal(Object.isFrozen(state.tankDefinition.bottomCenterBody), true);
});

test("constant mass flow decreases tank mass and fill by the analytic mass balance", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank(),
    instant(0),
    si.dimensionless(0.5),
  ));
  const advanced = value(advanceCylindricalPropellantTankState(
    initial,
    instant(1.5),
    si.kilogramsPerSecond(1000),
  ));
  const initialMass = 2000 * Math.PI;
  const expectedRemaining = initialMass - 1500;
  close(advanced.consumedMass, 1500, 2e-14);
  close(advanced.state.propellantMass, expectedRemaining, 2e-14);
  close(advanced.state.fillFraction, expectedRemaining / (4000 * Math.PI), 2e-14);
  close(advanced.state.at.elapsed, 1.5);
  assert.equal(advanced.depletionAt, null);
  close(advanced.unconsumedDuration, 0);
});

test("depletion inside an interval stops at the exact constant-flow event time", () => {
  const smallTank = tank({
    internalLength: si.meters(1),
    propellantDensity: si.kilogramsPerCubicMeter(1),
  });
  const initial = value(createCylindricalPropellantTankState(
    smallTank,
    instant(0),
    si.dimensionless(0.5),
  ));
  const advanced = value(advanceCylindricalPropellantTankState(
    initial,
    instant(2),
    si.kilogramsPerSecond(1),
  ));
  const depletionTime = Math.PI / 2;
  close(advanced.consumedMass, Math.PI / 2);
  close(advanced.state.propellantMass, 0);
  close(advanced.state.fillFraction, 0);
  close(advanced.state.at.elapsed, depletionTime);
  assert.ok(advanced.depletionAt);
  close(advanced.depletionAt.elapsed, depletionTime);
  close(advanced.unconsumedDuration, 2 - depletionTime);
});

test("depletion exactly at the requested end instant has no unconsumed interval", () => {
  const smallTank = tank({
    internalLength: si.meters(1),
    propellantDensity: si.kilogramsPerCubicMeter(1),
  });
  const initial = value(createCylindricalPropellantTankState(
    smallTank,
    instant(0),
    si.dimensionless(0.5),
  ));
  const endAt = instant(Math.PI / 2);
  const advanced = value(advanceCylindricalPropellantTankState(
    initial,
    endAt,
    si.kilogramsPerSecond(1),
  ));
  assert.ok(advanced.depletionAt);
  close(advanced.depletionAt.elapsed, endAt.elapsed);
  close(advanced.state.at.elapsed, endAt.elapsed);
  close(advanced.unconsumedDuration, 0);
});

test("zero mass flow advances time without changing tank mass properties", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank(),
    instant(2),
    si.dimensionless(0.25),
  ));
  const advanced = value(advanceCylindricalPropellantTankState(
    initial,
    instant(5),
    si.kilogramsPerSecond(0),
  ));
  close(advanced.consumedMass, 0);
  close(advanced.state.propellantMass, initial.propellantMass);
  close(advanced.state.fillFraction, initial.fillFraction);
  close(advanced.state.at.elapsed, 5);
  assert.equal(advanced.depletionAt, null);
});

test("an already empty tank reports an immediate depletion boundary and does not consume later time", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank(),
    instant(3),
    si.dimensionless(0),
  ));
  const advanced = value(advanceCylindricalPropellantTankState(
    initial,
    instant(8),
    si.kilogramsPerSecond(2),
  ));
  close(advanced.consumedMass, 0);
  close(advanced.state.at.elapsed, 3);
  assert.ok(advanced.depletionAt);
  close(advanced.depletionAt.elapsed, 3);
  close(advanced.unconsumedDuration, 5);
});

test("rejects a time interval with a different epoch or a reversed endpoint", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank(),
    instant(1),
    si.dimensionless(0.5),
  ));
  const otherEpoch = value(createEpoch("2026-01-02T00:00:00Z", "UTC"));
  const foreignEnd = value(createTimeInstant(otherEpoch, 2));
  const foreignResult = advanceCylindricalPropellantTankState(
    initial,
    foreignEnd,
    si.kilogramsPerSecond(1),
  );
  assert.equal(foreignResult.ok, false);
  assert.equal(foreignResult.error.code, "time.invalid-instant");

  const reversed = advanceCylindricalPropellantTankState(
    initial,
    instant(0),
    si.kilogramsPerSecond(1),
  );
  assert.equal(reversed.ok, false);
  assert.equal(reversed.error.code, "validation.failed");
});

test("rejects negative and non-finite mass-flow rates", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank(),
    instant(0),
    si.dimensionless(0.5),
  ));
  assert.equal(advanceCylindricalPropellantTankState(
    initial,
    instant(1),
    -1,
  ).ok, false);
  assert.equal(advanceCylindricalPropellantTankState(
    initial,
    instant(1),
    Number.NaN,
  ).ok, false);
  assert.equal(advanceCylindricalPropellantTankState(
    initial,
    instant(1),
    Number.POSITIVE_INFINITY,
  ).ok, false);
});

test("rejects a forged state whose mass disagrees with its tank geometry and fill fraction", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank(),
    instant(0),
    si.dimensionless(0.5),
  ));
  const forged = {
    ...initial,
    propellantMass: si.kilograms(Number(initial.propellantMass) + 1),
  };
  const result = advanceCylindricalPropellantTankState(
    forged,
    instant(1),
    si.kilogramsPerSecond(1),
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "model.incompatible");
});

test("rejects mass-flow intervals below Float64 mass resolution instead of silently losing propellant", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank(),
    instant(0),
    si.dimensionless(0.5),
  ));
  const result = advanceCylindricalPropellantTankState(
    initial,
    instant(1),
    Number.MIN_VALUE,
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});

test("repeated advances with identical inputs produce identical state and depletion evidence", () => {
  const initial = value(createCylindricalPropellantTankState(
    tank({
      internalLength: si.meters(1),
      propellantDensity: si.kilogramsPerCubicMeter(1),
    }),
    instant(0),
    si.dimensionless(0.5),
  ));
  const first = value(advanceCylindricalPropellantTankState(
    initial,
    instant(2),
    si.kilogramsPerSecond(1),
  ));
  const second = value(advanceCylindricalPropellantTankState(
    initial,
    instant(2),
    si.kilogramsPerSecond(1),
  ));
  assert.deepEqual(first, second);
});
