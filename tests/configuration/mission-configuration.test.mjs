import assert from "node:assert/strict";
import test from "node:test";

import { US_STANDARD_ATMOSPHERE_1976 } from "../../dist/atmospheric-models/index.js";
import { validateMissionConfiguration } from "../../dist/configuration/index.js";

const referenceRadius = Number(US_STANDARD_ATMOSPHERE_1976.earthReferenceRadius);

function validDocument() {
  // Synthetic vehicle, engine, spin and gravity values exercise the schema only; this is not a physical reference trajectory.
  return {
    id: "mission-config-01",
    kind: "mission",
    schemaVersion: "1",
    body: {
      name: "Earth reference ascent",
      simulation: {
        simulationId: "simulation-01",
        runId: "run-01",
        scenarioId: "scenario-01",
        epoch: {
          iso8601: "2026-01-01T00:00:00Z",
          standard: "UTC",
        },
        startElapsedSeconds: 0,
        endElapsedSeconds: 10,
      },
      frame: {
        id: "earth-inertial-reference",
        origin: "earth-center",
        handedness: "right-handed",
        zAxis: "earth-spin-axis",
        xAxisReference: "Caller-defined inertial X-axis at the declared epoch",
        sourceUri: "https://example.invalid/frame-definition",
      },
      environment: {
        primaryBody: "earth",
        referenceRadiusMeters: referenceRadius,
        atmosphereModelId: US_STANDARD_ATMOSPHERE_1976.id,
        atmosphereModelVersion: US_STANDARD_ATMOSPHERE_1976.version,
        atmosphereAngularVelocityInertialRadiansPerSecond: {
          x: 0,
          y: 0,
          z: 1e-4,
        },
        windVelocityInertialMetersPerSecond: { x: 0, y: 0, z: 0 },
      },
      vehicle: {
        id: "vehicle-01",
        version: "vehicle-data-v1",
        sourceUri: "https://example.invalid/vehicle",
        initialStateSourceUri: "https://example.invalid/initial-state",
        dryMassKilograms: 1000,
        payloadMassKilograms: 100,
        initialPropellantMassKilograms: 100,
        initialPositionInertialMeters: { x: referenceRadius, y: 0, z: 0 },
        initialVelocityInertialMetersPerSecond: { x: 0, y: 0, z: 0 },
        initialAttitudeBodyToInertial: { x: 0, y: 0, z: 0, w: 1 },
        initialAngularVelocityBodyRadiansPerSecond: { x: 0, y: 0, z: 0 },
        inertiaTensorBodyKilogramSquareMeters: [
          1000, 0, 0,
          0, 1200, 0,
          0, 0, 1400,
        ],
        engineMountPositionBodyMeters: { x: 0, y: 0, z: 0 },
        thrustDirectionBody: { x: 1, y: 0, z: 0 },
        throttle: 1,
        referenceAreaSquareMeters: 10,
        dragCoefficient: 0.5,
        liftCoefficient: 0,
        liftNormalDirectionBody: { x: 0, y: 1, z: 0 },
        aerodynamicCenterOfPressureBodyMeters: { x: 0, y: 0, z: 0 },
        controlMomentBodyNewtonMeters: { x: 0, y: 0, z: 0 },
      },
      propulsion: {
        id: "engine-01",
        version: "engine-data-v1",
        sourceUri: "https://example.invalid/engine",
        massFlowRateKilogramsPerSecond: 1,
        exhaustVelocityMetersPerSecond: 3000,
        nozzleExitAreaSquareMeters: 0.01,
        nozzleExitPressurePascals: Number(US_STANDARD_ATMOSPHERE_1976.seaLevelPressure),
      },
      gravity: {
        id: "earth-gravity",
        version: "earth-mu-v1",
        primaryBody: "earth",
        sourceUri: "https://example.invalid/gravity",
        gravitationalParameterCubicMetersPerSecondSquared: 1,
        minimumRadiusMeters: 1,
      },
      integrator: {
        absoluteTolerances: Array.from({ length: 14 }, () => 1e-6),
        relativeTolerance: 1e-8,
        initialStepSeconds: 0.01,
        minimumStepSeconds: 1e-6,
        maximumStepSeconds: 0.1,
        maximumAcceptedSteps: 10000,
        maximumRejectedSteps: 1000,
        safetyFactor: 0.9,
        minimumFactor: 0.2,
        maximumFactor: 5,
        eventTimeToleranceSeconds: 1e-9,
        maximumEventIterations: 64,
      },
      attitudeRegulationController: null,
      uncertaintyModel: "not-propagated",
    },
  };
}

function withBodyPatch(patch) {
  const document = validDocument();
  return {
    ...document,
    body: {
      ...document.body,
      ...patch,
    },
  };
}

function withNestedPatch(section, patch) {
  const document = validDocument();
  return {
    ...document,
    body: {
      ...document.body,
      [section]: {
        ...document.body[section],
        ...patch,
      },
    },
  };
}

test("validates a complete Earth single-burn document into immutable SI domain values", () => {
  const result = validateMissionConfiguration(validDocument());

  assert.equal(result.ok, true);
  assert.deepEqual(result.value.warnings, []);
  const configuration = result.value.configuration;
  assert.equal(configuration.id, "mission-config-01");
  assert.equal(configuration.primaryBody, "earth");
  assert.equal(configuration.simulation.epoch.standard, "UTC");
  assert.equal(configuration.simulation.startAt.elapsed, 0);
  assert.equal(configuration.simulation.endAt.elapsed, 10);
  assert.equal(configuration.environment.referenceRadius, referenceRadius);
  assert.equal(
    configuration.environment.atmosphereSourceUri,
    US_STANDARD_ATMOSPHERE_1976.source,
  );
  assert.equal(configuration.integrator.absoluteTolerances.length, 14);
  assert.equal(configuration.vehicle.dryMass, 1000);
  assert.equal(configuration.gravity.definition.primaryBody, "earth");
  assert.equal(Object.isFrozen(configuration), true);
  assert.equal(Object.isFrozen(configuration.vehicle), true);
  assert.equal(Object.isFrozen(configuration.integrator.absoluteTolerances), true);
});

test("rejects unsupported schema versions instead of guessing a migration", () => {
  const document = validDocument();
  document.schemaVersion = "2";

  const result = validateMissionConfiguration(document);

  assert.equal(result.ok, false);
  assert.match(result.error.message, /schemaVersion '1'/);
});

test("rejects invalid epochs and non-positive mission intervals", () => {
  const invalidEpoch = withNestedPatch("simulation", {
    epoch: { iso8601: "2026-02-30T00:00:00Z", standard: "UTC" },
  });
  const zeroDuration = withNestedPatch("simulation", {
    endElapsedSeconds: 0,
  });

  assert.equal(validateMissionConfiguration(invalidEpoch).ok, false);
  assert.equal(validateMissionConfiguration(zeroDuration).ok, false);
});

test("rejects an atmosphere/body mismatch and a different reference radius", () => {
  const wrongBody = withNestedPatch("environment", { primaryBody: "mars" });
  const wrongRadius = withNestedPatch("environment", {
    referenceRadiusMeters: referenceRadius + 1,
  });
  const wrongModel = withNestedPatch("environment", {
    atmosphereModelVersion: "unverified-model",
  });

  assert.equal(validateMissionConfiguration(wrongBody).ok, false);
  assert.equal(validateMissionConfiguration(wrongRadius).ok, false);
  assert.equal(validateMissionConfiguration(wrongModel).ok, false);
});

test("requires the atmosphere spin vector to align with the declared positive inertial Z axis", () => {
  const wrongSpin = withNestedPatch("environment", {
    atmosphereAngularVelocityInertialRadiansPerSecond: { x: 1e-5, y: 0, z: 7e-5 },
  });
  const missingWind = withNestedPatch("environment", {
    windVelocityInertialMetersPerSecond: undefined,
  });

  assert.equal(validateMissionConfiguration(wrongSpin).ok, false);
  assert.equal(validateMissionConfiguration(missingWind).ok, false);
});

test("rejects a gravity model for a different primary body or a guard above the surface", () => {
  const wrongBody = withNestedPatch("gravity", { primaryBody: "mars" });
  const wrongGuard = withNestedPatch("gravity", {
    minimumRadiusMeters: referenceRadius + 1,
  });

  assert.equal(validateMissionConfiguration(wrongBody).ok, false);
  assert.equal(validateMissionConfiguration(wrongGuard).ok, false);
});

test("rejects non-symmetric or non-positive-definite inertia tensors", () => {
  const asymmetric = withNestedPatch("vehicle", {
    inertiaTensorBodyKilogramSquareMeters: [
      1000, 10, 0,
      0, 1200, 0,
      0, 0, 1400,
    ],
  });
  const indefinite = withNestedPatch("vehicle", {
    inertiaTensorBodyKilogramSquareMeters: [
      1000, 0, 0,
      0, -1200, 0,
      0, 0, 1400,
    ],
  });

  assert.equal(validateMissionConfiguration(asymmetric).ok, false);
  assert.equal(validateMissionConfiguration(indefinite).ok, false);
});

test("rejects invalid initial position and an initial altitude outside the atmosphere envelope", () => {
  const belowSurface = withNestedPatch("vehicle", {
    initialPositionInertialMeters: { x: referenceRadius - 1, y: 0, z: 0 },
  });
  const aboveAtmosphere = withNestedPatch("vehicle", {
    initialPositionInertialMeters: {
      x: referenceRadius + Number(US_STANDARD_ATMOSPHERE_1976.maximumGeometricAltitude) + 1,
      y: 0,
      z: 0,
    },
  });

  assert.equal(validateMissionConfiguration(belowSurface).ok, false);
  assert.equal(validateMissionConfiguration(aboveAtmosphere).ok, false);
});

test("rejects unsafe or non-HTTPS provenance URLs", () => {
  const httpSource = withNestedPatch("propulsion", {
    sourceUri: "http://example.invalid/engine",
  });
  const credentialSource = withNestedPatch("gravity", {
    sourceUri: "https://user:secret@example.invalid/gravity",
  });

  assert.equal(validateMissionConfiguration(httpSource).ok, false);
  assert.equal(validateMissionConfiguration(credentialSource).ok, false);
});

test("requires all fourteen component tolerances and ordered explicit step bounds", () => {
  const wrongDimension = withNestedPatch("integrator", {
    absoluteTolerances: Array.from({ length: 13 }, () => 1e-6),
  });
  const wrongSteps = withNestedPatch("integrator", {
    initialStepSeconds: 0.2,
  });

  assert.equal(validateMissionConfiguration(wrongDimension).ok, false);
  assert.equal(validateMissionConfiguration(wrongSteps).ok, false);
});

test("requires explicit controller disablement and rejects negative gains", () => {
  const missingControllerChoice = withBodyPatch({
    attitudeRegulationController: undefined,
  });
  const negativeGain = withBodyPatch({
    attitudeRegulationController: {
      desiredAttitudeBodyToInertial: { x: 0, y: 0, z: 0, w: 1 },
      proportionalGainPerSecondSquared: { x: -1, y: 0, z: 0 },
      derivativeGainPerSecond: { x: 1, y: 1, z: 1 },
      maximumMomentBodyNewtonMeters: { x: 1, y: 1, z: 1 },
    },
  });

  assert.equal(validateMissionConfiguration(missingControllerChoice).ok, false);
  assert.equal(validateMissionConfiguration(negativeGain).ok, false);
});

test("normalizes non-unit quaternions with an explicit warning and accepts a bounded controller", () => {
  const document = withBodyPatch({
    attitudeRegulationController: {
      desiredAttitudeBodyToInertial: { x: 0, y: 0, z: 0, w: 2 },
      proportionalGainPerSecondSquared: { x: 1, y: 1, z: 1 },
      derivativeGainPerSecond: { x: 0.5, y: 0.5, z: 0.5 },
      maximumMomentBodyNewtonMeters: { x: 100, y: 100, z: 100 },
    },
  });
  document.body.vehicle.initialAttitudeBodyToInertial = {
    x: 0,
    y: 0,
    z: 0,
    w: 2,
  };

  const result = validateMissionConfiguration(document);

  assert.equal(result.ok, true);
  assert.equal(result.value.warnings.length, 2);
  assert.equal(result.value.configuration.vehicle.initialAttitudeBodyToInertial.w, 1);
  assert.equal(
    result.value.configuration.attitudeRegulationController.desiredAttitudeBodyToInertial.w,
    1,
  );
});

test("requires the uncertainty limitation to remain explicit", () => {
  const document = withBodyPatch({ uncertaintyModel: "propagated" });

  assert.equal(validateMissionConfiguration(document).ok, false);
});


test("rejects a finite-input mass combination that overflows the supported Float64 state", () => {
  const document = withNestedPatch("vehicle", {
    dryMassKilograms: 1e308,
    payloadMassKilograms: 1e308,
    initialPropellantMassKilograms: 1,
  });

  assert.equal(validateMissionConfiguration(document).ok, false);
});


test("rejects a positive-definite tensor that violates principal-moment triangle inequalities", () => {
  const impossible = withNestedPatch("vehicle", {
    inertiaTensorBodyKilogramSquareMeters: [
      1000, 0, 0,
      0, 1000, 0,
      0, 0, 2500,
    ],
  });

  assert.equal(validateMissionConfiguration(impossible).ok, false);
});


test("rejects an engine configuration outside its initial ambient-pressure operating envelope", () => {
  const negativeInitialThrust = withNestedPatch("propulsion", {
    nozzleExitAreaSquareMeters: 1,
    nozzleExitPressurePascals: 0,
  });

  assert.equal(validateMissionConfiguration(negativeInitialThrust).ok, false);
});
