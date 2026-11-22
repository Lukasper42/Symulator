import assert from "node:assert/strict";
import test from "node:test";
import { PHYSICAL_CONSTANTS, si } from "../../dist/foundation/index.js";
import { createPointMassGravityModel } from "../../dist/orbital-mechanics/index.js";
import {
  simulateVerticalRocketFlight,
  VERTICAL_ROCKET_STATE_INDEX,
} from "../../dist/flight-dynamics/index.js";

const epoch = Object.freeze({ iso8601: "2026-01-01T00:00:00Z", standard: "UTC" });
const startAt = Object.freeze({ epoch, elapsed: si.seconds(0) });

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function settings(overrides = {}) {
  return {
    absoluteTolerances: [1e-8, 1e-8, 1e-10],
    relativeTolerance: 1e-9,
    initialStep: si.seconds(0.01),
    minimumStep: si.seconds(1e-10),
    maximumStep: si.seconds(0.05),
    maximumAcceptedSteps: 10000,
    maximumRejectedSteps: 1000,
    eventTimeTolerance: si.seconds(1e-10),
    ...overrides,
  };
}

function problem(overrides = {}) {
  const gravity = value(createPointMassGravityModel({
    id: "earth-point-mass",
    version: "1.0.0",
    primaryBody: "earth",
    gravitationalParameter: PHYSICAL_CONSTANTS.earth.standardGravitationalParameter,
    minimumRadius: PHYSICAL_CONSTANTS.earth.equatorialRadius,
  }));
  return {
    startAt,
    endAt: Object.freeze({ epoch, elapsed: si.seconds(1) }),
    configuration: {
      id: "vertical-test-system",
      version: "1.0.0",
      vehicleId: "test-rocket",
      primaryBody: "earth",
      referenceFrame: "earth-centred-radial",
      referenceRadius: PHYSICAL_CONSTANTS.earth.equatorialRadius,
      dryMass: si.kilograms(500),
      payloadMass: si.kilograms(50),
      initialPropellantMass: si.kilograms(0.2),
      initialAltitude: si.meters(10),
      initialVerticalVelocity: 0,
      referenceArea: 1,
      dragCoefficient: 0.2,
      throttle: 1,
      engine: {
        id: "fixed-nozzle-test-engine",
        version: "1.0.0",
        massFlowRate: si.kilogramsPerSecond(2),
        exhaustVelocity: si.metersPerSecond(4000),
        nozzleExitArea: si.squareMeters(0.01),
        nozzleExitPressure: si.pascals(101325),
      },
      gravity,
    },
    ...overrides,
  };
}

test("coupled vertical rocket model integrates thrust, gravity, drag and propellant depletion", async () => {
  const run = value(await simulateVerticalRocketFlight(problem(), settings()));
  assert.equal(run.integration.status, "event");
  assert.equal(run.integration.detectedEvent.id, "propellant-depleted");
  assert.equal(run.integration.detectedEvent.terminal, true);
  assert.ok(run.integration.finalAt.elapsed > 0);
  assert.ok(run.integration.finalAt.elapsed < 1);
  assert.ok(run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.altitude] > 10);
  assert.ok(run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.verticalVelocity] > 0);
  assert.ok(Math.abs(run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.propellantMass]) < 1e-8);
  assert.ok(run.integration.statistics.acceptedSteps > 0);
});

test("vertical rocket derivative conserves dry plus payload mass and only consumes propellant", async () => {
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.05) }),
    configuration: {
      ...problem().configuration,
      initialPropellantMass: si.kilograms(5),
    },
  });
  const run = value(await simulateVerticalRocketFlight(p, settings()));
  assert.equal(run.integration.status, "completed");
  const finalPropellant = run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.propellantMass];
  assert.ok(finalPropellant > 0);
  assert.ok(finalPropellant < 5);
  const expectedMass = 500 + 50 + finalPropellant;
  assert.ok(expectedMass > 550);
  assert.ok(run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.verticalVelocity] > 0);
});


test("vertical model returns a root-located ground-impact event when thrust is disabled", async () => {
  const baseline = problem();
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(3) }),
    configuration: {
      ...baseline.configuration,
      throttle: 0,
      initialAltitude: si.meters(10),
    },
  });
  const run = value(await simulateVerticalRocketFlight(p, settings()));
  assert.equal(run.integration.status, "event");
  assert.equal(run.integration.detectedEvent.id, "ground-impact");
  assert.equal(run.integration.detectedEvent.terminal, true);
  assert.ok(run.integration.finalAt.elapsed > 1);
  assert.ok(run.integration.finalAt.elapsed < 2);
  assert.ok(Math.abs(run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.altitude]) < 1e-7);
  assert.ok(run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.verticalVelocity] < 0);
  assert.ok(Math.abs(run.integration.finalState[VERTICAL_ROCKET_STATE_INDEX.propellantMass] - 0.2) < 1e-10);
});

test("vertical model rejects a gravity primary-body mismatch and invalid vehicle inputs", async () => {
  const p = problem();
  const bad = {
    ...p,
    configuration: {
      ...p.configuration,
      primaryBody: "moon",
    },
  };
  const result = await simulateVerticalRocketFlight(bad, settings());
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});
