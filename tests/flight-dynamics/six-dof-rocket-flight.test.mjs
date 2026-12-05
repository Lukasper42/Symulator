import assert from "node:assert/strict";
import test from "node:test";
import { PHYSICAL_CONSTANTS, si } from "../../dist/foundation/index.js";
import { identityQuaternion, quaternionFromAxisAngle } from "../../dist/mathematics/index.js";
import { createPointMassGravityModel } from "../../dist/orbital-mechanics/index.js";
import {
  SIX_DOF_ROCKET_STATE_INDEX as I,
  simulateSixDofRocketFlight,
} from "../../dist/flight-dynamics/index.js";

const epoch = Object.freeze({ iso8601: "2026-01-01T00:00:00Z", standard: "UTC" });
const startAt = Object.freeze({ epoch, elapsed: si.seconds(0) });
const radius = Number(PHYSICAL_CONSTANTS.earth.equatorialRadius);
const omegaEarth = Number(PHYSICAL_CONSTANTS.earth.rotationRate);
const gravityResult = createPointMassGravityModel({
  id: "earth-point-mass-6dof",
  version: "1.0.0",
  primaryBody: "earth",
  gravitationalParameter: PHYSICAL_CONSTANTS.earth.standardGravitationalParameter,
  minimumRadius: PHYSICAL_CONSTANTS.earth.equatorialRadius,
});
assert.equal(gravityResult.ok, true);
const gravity = gravityResult.value;

function settings(overrides = {}) {
  return {
    absoluteTolerances: [
      1e-7, 1e-7, 1e-7,
      1e-8, 1e-8, 1e-8,
      1e-11, 1e-11, 1e-11, 1e-11,
      1e-10, 1e-10, 1e-10,
      1e-10,
    ],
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
function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}
function problem(overrides = {}) {
  const initialRadius = radius + 1000;
  return {
    startAt,
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.5) }),
    configuration: {
      id: "six-dof-reference-vehicle",
      version: "1.0.0",
      vehicleId: "six-dof-test-rocket",
      primaryBody: "earth",
      inertialFrame: "earth-centred-inertial",
      referenceRadius: si.meters(radius),
      dryMass: si.kilograms(500),
      payloadMass: si.kilograms(50),
      initialPropellantMass: si.kilograms(2),
      initialPositionInertial: {
        x: si.meters(initialRadius), y: si.meters(0), z: si.meters(0),
      },
      initialVelocityInertial: {
        x: si.metersPerSecond(0),
        y: si.metersPerSecond(omegaEarth * initialRadius),
        z: si.metersPerSecond(0),
      },
      initialAttitudeBodyToInertial: identityQuaternion(),
      initialAngularVelocityBody: {
        x: si.radiansPerSecond(0), y: si.radiansPerSecond(0), z: si.radiansPerSecond(0),
      },
      inertiaTensorBody: {
        m11: si.kilogramSquareMeters(100), m12: 0, m13: 0,
        m21: 0, m22: si.kilogramSquareMeters(100), m23: 0,
        m31: 0, m32: 0, m33: si.kilogramSquareMeters(100),
      },
      atmosphereAngularVelocityInertial: {
        x: si.radiansPerSecond(0), y: si.radiansPerSecond(0), z: PHYSICAL_CONSTANTS.earth.rotationRate,
      },
      windVelocityInertial: {
        x: si.metersPerSecond(0), y: si.metersPerSecond(0), z: si.metersPerSecond(0),
      },
      engine: {
        id: "fixed-nozzle-engine",
        version: "1.0.0",
        massFlowRate: si.kilogramsPerSecond(1),
        exhaustVelocity: si.metersPerSecond(3000),
        nozzleExitArea: si.squareMeters(0.01),
        nozzleExitPressure: si.pascals(90000),
      },
      thrustDirectionBody: { x: 1, y: 0, z: 0 },
      engineMountPositionBody: {
        x: si.meters(0), y: si.meters(0), z: si.meters(0),
      },
      throttle: 0,
      referenceArea: 1,
      dragCoefficient: 0.2,
      liftCoefficient: 0,
      liftNormalDirectionBody: { x: 0, y: 1, z: 0 },
      aerodynamicCenterOfPressureBody: {
        x: si.meters(0), y: si.meters(0), z: si.meters(0),
      },
      controlMomentBody: {
        x: si.newtonMeters(0), y: si.newtonMeters(0), z: si.newtonMeters(0),
      },
      gravity,
    },
    ...overrides,
  };
}
function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

test("six-DOF state propagates free rigid-body rotation with normalized attitude", async () => {
  const base = problem();
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.5) }),
    configuration: {
      ...base.configuration,
      initialAngularVelocityBody: {
        x: si.radiansPerSecond(0.2), y: si.radiansPerSecond(0), z: si.radiansPerSecond(0),
      },
    },
  });
  const run = value(await simulateSixDofRocketFlight(p, settings()));
  assert.equal(run.integration.status, "completed");
  close(run.finalAngularVelocityBody.x, 0.2, 2e-9);
  close(run.finalAngularVelocityBody.y, 0, 2e-9);
  close(run.finalAngularVelocityBody.z, 0, 2e-9);
  close(run.finalAttitudeBodyToInertial.x, Math.sin(0.05), 2e-9);
  close(run.finalAttitudeBodyToInertial.w, Math.cos(0.05), 2e-9);
  const norm = Math.hypot(
    run.finalAttitudeBodyToInertial.x,
    run.finalAttitudeBodyToInertial.y,
    run.finalAttitudeBodyToInertial.z,
    run.finalAttitudeBodyToInertial.w,
  );
  close(norm, 1, 1e-14);
});

test("six-DOF thrust rotates from body axes into the inertial frame", async () => {
  const yaw90 = value(quaternionFromAxisAngle(
    { x: 0, y: 0, z: 1 }, si.radians(Math.PI / 2),
  ));
  const base = problem();
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.1) }),
    configuration: {
      ...base.configuration,
      initialAttitudeBodyToInertial: yaw90,
      initialPropellantMass: si.kilograms(1),
      throttle: 0.5,
    },
  });
  const run = value(await simulateSixDofRocketFlight(p, settings()));
  assert.equal(run.integration.status, "completed");
  assert.ok(run.finalVelocityInertial.y > p.configuration.initialVelocityInertial.y + 0.1);
  close(run.finalAttitudeBodyToInertial.z, yaw90.z, 2e-8);
});

test("off-axis engine thrust produces the correct rigid-body moment sign", async () => {
  const base = problem();
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.1) }),
    configuration: {
      ...base.configuration,
      initialPropellantMass: si.kilograms(1),
      throttle: 0.5,
      engineMountPositionBody: {
        x: si.meters(0), y: si.meters(1), z: si.meters(0),
      },
    },
  });
  const run = value(await simulateSixDofRocketFlight(p, settings()));
  assert.equal(run.integration.status, "completed");
  assert.ok(run.finalAngularVelocityBody.z < 0);
  assert.ok(run.finalAttitudeBodyToInertial.z < 0);
});

test("six-DOF integration stops at root-located propellant depletion", async () => {
  const base = problem();
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.5) }),
    configuration: {
      ...base.configuration,
      initialPropellantMass: si.kilograms(0.05),
      throttle: 1,
    },
  });
  const run = value(await simulateSixDofRocketFlight(p, settings()));
  assert.equal(run.integration.status, "event");
  assert.equal(run.integration.detectedEvent.id, "propellant-depleted");
  assert.ok(run.integration.finalAt.elapsed > 0);
  assert.ok(run.integration.finalAt.elapsed < 0.1);
  close(run.finalMass, 550, 1e-7);
});

test("six-DOF integration locates ground impact and keeps gravity finite during root bracketing", async () => {
  const base = problem();
  const initialRadius = radius + 1;
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(1) }),
    configuration: {
      ...base.configuration,
      initialPositionInertial: {
        x: si.meters(initialRadius), y: si.meters(0), z: si.meters(0),
      },
      initialVelocityInertial: {
        x: si.metersPerSecond(0),
        y: si.metersPerSecond(omegaEarth * initialRadius),
        z: si.metersPerSecond(0),
      },
    },
  });
  const run = value(await simulateSixDofRocketFlight(p, settings()));
  assert.equal(run.integration.status, "event");
  assert.equal(run.integration.detectedEvent.id, "ground-impact");
  assert.ok(run.integration.finalAt.elapsed > 0.3);
  assert.ok(run.integration.finalAt.elapsed < 0.7);
  close(run.finalAltitude, 0, 1e-7);
});


test("six-DOF point-mass trajectory matches the independent circular-orbit solution", async () => {
  const orbitRadius = radius + 80_000;
  const mu = Number(PHYSICAL_CONSTANTS.earth.standardGravitationalParameter);
  const circularSpeed = Math.sqrt(mu / orbitRadius);
  const duration = 20;
  const meanMotion = Math.sqrt(mu / (orbitRadius ** 3));
  const p0 = problem();
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(duration) }),
    configuration: {
      ...p0.configuration,
      initialPositionInertial: {
        x: si.meters(orbitRadius), y: si.meters(0), z: si.meters(0),
      },
      initialVelocityInertial: {
        x: si.metersPerSecond(0), y: si.metersPerSecond(circularSpeed), z: si.metersPerSecond(0),
      },
      throttle: 0,
      dragCoefficient: 0,
      liftCoefficient: 0,
    },
  });
  const run = value(await simulateSixDofRocketFlight(p, settings({
    initialStep: si.seconds(0.1),
    maximumStep: si.seconds(0.5),
  })));
  assert.equal(run.integration.status, "completed");
  const angle = meanMotion * duration;
  close(run.finalPositionInertial.x, orbitRadius * Math.cos(angle), 0.05);
  close(run.finalPositionInertial.y, orbitRadius * Math.sin(angle), 0.05);
  close(run.finalPositionInertial.z, 0, 1e-6);
  close(run.finalVelocityInertial.x, -circularSpeed * Math.sin(angle), 2e-4);
  close(run.finalVelocityInertial.y, circularSpeed * Math.cos(angle), 2e-4);
  close(run.finalAltitude, 80_000, 0.05);
});

test("six-DOF propagation applies the optional quaternion PD attitude regulator", async () => {
  const desiredAttitude = value(quaternionFromAxisAngle(
    { x: 0, y: 0, z: 1 },
    si.radians(0.1),
  ));
  const base = problem();
  const p = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.5) }),
    configuration: {
      ...base.configuration,
      attitudeRegulationController: {
        desiredAttitudeBodyToInertial: desiredAttitude,
        settings: {
          proportionalGainPerSecondSquared: { x: 4, y: 4, z: 4 },
          derivativeGainPerSecond: { x: 4, y: 4, z: 4 },
          maximumMomentBody: {
            x: si.newtonMeters(200),
            y: si.newtonMeters(200),
            z: si.newtonMeters(200),
          },
        },
      },
    },
  });
  const run = value(await simulateSixDofRocketFlight(p, settings()));
  assert.equal(run.integration.status, "completed");
  assert.ok(run.finalAttitudeBodyToInertial.z > 0);
  assert.ok(run.finalAttitudeBodyToInertial.z < desiredAttitude.z);
  assert.ok(run.finalAngularVelocityBody.z > 0);
});

test("six-DOF model rejects a non-positive-definite inertia tensor", async () => {
  const base = problem();
  const p = problem({
    configuration: {
      ...base.configuration,
      inertiaTensorBody: {
        m11: si.kilogramSquareMeters(0), m12: 0, m13: 0,
        m21: 0, m22: si.kilogramSquareMeters(100), m23: 0,
        m31: 0, m32: 0, m33: si.kilogramSquareMeters(100),
      },
    },
  });
  const result = await simulateSixDofRocketFlight(p, settings());
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});


test("six-DOF restart resumes from the accepted checkpoint and rejects changed physical parameters", async () => {
  const base = problem({
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.2) }),
    recordAcceptedStates: true,
  });
  const partial = value(await simulateSixDofRocketFlight(base, settings()));
  assert.equal(partial.integration.status, "completed");
  assert.equal(partial.integration.checkpoint.at.elapsed, 0.2);

  const resumedProblem = problem({
    startAt: partial.integration.checkpoint.at,
    endAt: Object.freeze({ epoch, elapsed: si.seconds(0.5) }),
    recordAcceptedStates: true,
    checkpoint: partial.integration.checkpoint,
  });
  const resumed = value(await simulateSixDofRocketFlight(resumedProblem, settings()));
  assert.equal(resumed.integration.status, "completed");
  assert.ok(resumed.integration.acceptedStates.length > 1);
  assert.deepEqual(
    resumed.integration.acceptedStates[0].state,
    partial.integration.checkpoint.state,
  );
  assert.equal(
    resumed.integration.acceptedStates[0].at.elapsed,
    partial.integration.checkpoint.at.elapsed,
  );

  const changedConfiguration = {
    ...resumedProblem,
    configuration: {
      ...resumedProblem.configuration,
      throttle: 0.5,
    },
  };
  const rejected = await simulateSixDofRocketFlight(changedConfiguration, settings());
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.code, "integration.failed");
});
