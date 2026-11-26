import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { US_STANDARD_ATMOSPHERE_1976 } from "../../dist/atmospheric-models/index.js";
import { executeMissionConfiguration } from "../../dist/application/index.js";
import { restoreTelemetryArchive } from "../../dist/telemetry/index.js";
import { projectTelemetryArchive } from "../../dist/visualization-3d/index.js";

const referenceRadius = Number(US_STANDARD_ATMOSPHERE_1976.earthReferenceRadius);

function missionDocument(overrides = {}) {
  // Synthetic values exercise application wiring only; they are not Earth, vehicle, engine or trajectory reference data.
  const body = {
    name: "Synthetic headless application test",
    simulation: {
      simulationId: "simulation-application-01",
      runId: "run-application-01",
      scenarioId: "scenario-application-01",
      epoch: { iso8601: "2026-01-01T00:00:00Z", standard: "UTC" },
      startElapsedSeconds: 0,
      endElapsedSeconds: 10,
      ...overrides.simulation,
    },
    frame: {
      id: "earth-inertial-reference",
      origin: "earth-center",
      handedness: "right-handed",
      zAxis: "earth-spin-axis",
      xAxisReference: "Synthetic test axis at the declared epoch",
      sourceUri: "https://example.invalid/frame-definition",
    },
    environment: {
      primaryBody: "earth",
      referenceRadiusMeters: referenceRadius,
      atmosphereModelId: US_STANDARD_ATMOSPHERE_1976.id,
      atmosphereModelVersion: US_STANDARD_ATMOSPHERE_1976.version,
      atmosphereAngularVelocityInertialRadiansPerSecond: { x: 0, y: 0, z: 1e-4 },
      windVelocityInertialMetersPerSecond: { x: 0, y: 0, z: 0 },
    },
    vehicle: {
      id: "vehicle-application-01",
      version: "synthetic-vehicle-v1",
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
      dragCoefficient: 0,
      liftCoefficient: 0,
      liftNormalDirectionBody: { x: 0, y: 1, z: 0 },
      aerodynamicCenterOfPressureBodyMeters: { x: 0, y: 0, z: 0 },
      controlMomentBodyNewtonMeters: { x: 0, y: 0, z: 0 },
      ...overrides.vehicle,
    },
    propulsion: {
      id: "engine-application-01",
      version: "synthetic-engine-v1",
      sourceUri: "https://example.invalid/engine",
      massFlowRateKilogramsPerSecond: 1,
      exhaustVelocityMetersPerSecond: 3000,
      nozzleExitAreaSquareMeters: 0.01,
      nozzleExitPressurePascals: Number(US_STANDARD_ATMOSPHERE_1976.seaLevelPressure),
    },
    gravity: {
      id: "earth-gravity-application",
      version: "synthetic-gravity-v1",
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
      ...overrides.integrator,
    },
    attitudeRegulationController: null,
    uncertaintyModel: "not-propagated",
  };
  return {
    id: "mission-application-01",
    kind: "mission",
    schemaVersion: "1",
    body,
  };
}

test("executes a validated mission and records every actual accepted six-DOF state", async () => {
  const result = await executeMissionConfiguration(missionDocument());

  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  const execution = result.value;
  assert.equal(execution.flight.integration.status, "completed");
  assert.equal(execution.flight.integration.finalAt.elapsed, 10);
  assert.equal(execution.telemetrySampling, "initial-and-accepted-step-endpoints");
  const acceptedStates = execution.flight.integration.acceptedStates;
  assert.ok(acceptedStates);
  assert.ok(acceptedStates.length > 2);
  assert.equal(acceptedStates.length, execution.flight.integration.statistics.acceptedSteps + 1);
  assert.equal(execution.telemetryArchive.frames.length, acceptedStates.length);

  const frames = execution.telemetryArchive.frames;
  const initial = frames[0];
  const final = frames.at(-1);
  assert.ok(initial);
  assert.ok(final);
  assert.equal(initial.snapshot.sequence, 0);
  assert.equal(final.snapshot.sequence, frames.length - 1);
  assert.equal(initial.snapshot.state.at.elapsed, 0);
  assert.equal(final.snapshot.state.at.elapsed, 10);
  assert.equal(initial.snapshot.state.vehicles[0].vehicleId, "vehicle-application-01");
  assert.equal(final.snapshot.state.vehicles[0].vehicleId, "vehicle-application-01");
  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    const propagated = acceptedStates[index];
    assert.equal(frame.snapshot.state.at.elapsed, propagated.at.elapsed);
    assert.deepEqual(
      frame.samples.find((sample) => sample.channelId === "vehicle.position.inertial")?.value.value,
      { x: propagated.state[0], y: propagated.state[1], z: propagated.state[2] },
    );
  }
  assert.ok(Number(final.snapshot.state.vehicles[0].translationalState.position.x) >
    Number(initial.snapshot.state.vehicles[0].translationalState.position.x));
  assert.equal(
    final.samples.find((sample) => sample.channelId === "vehicle.total-mass")?.value.value,
    execution.flight.finalMass,
  );
  assert.equal(
    final.samples.find((sample) => sample.channelId === "vehicle.geometric-altitude")?.value.value,
    execution.flight.finalAltitude,
  );

  const restored = await restoreTelemetryArchive(execution.telemetryArchive);
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.value.archive(), execution.telemetryArchive);

  const visualization = await projectTelemetryArchive(execution.telemetryArchive);
  assert.equal(visualization.ok, true, visualization.ok ? undefined : visualization.error.message);
  assert.equal(visualization.value.length, frames.length);
  for (let index = 0; index < frames.length; index += 1) {
    const sourceFrame = frames[index];
    const visualFrame = visualization.value[index];
    const sourceVehicle = sourceFrame.snapshot.state.vehicles[0];
    const entity = visualFrame.entities[0];
    assert.equal(visualFrame.at.elapsed, sourceFrame.snapshot.state.at.elapsed);
    assert.equal(entity.referenceFrame, sourceVehicle.referenceFrame);
    assert.deepEqual(entity.position, sourceVehicle.translationalState.position);
    for (const component of ["x", "y", "z", "w"]) {
      assert.ok(Math.abs(entity.orientation[component] - sourceVehicle.attitude[component]) < 1e-14);
    }
  }
});

test("reports terminal propellant depletion at the located event time", async () => {
  const document = missionDocument({
    vehicle: { initialPropellantMassKilograms: 0.05 },
    integrator: {
      absoluteTolerances: [
        1e-7, 1e-7, 1e-7,
        1e-8, 1e-8, 1e-8,
        1e-11, 1e-11, 1e-11, 1e-11,
        1e-10, 1e-10, 1e-10,
        1e-10,
      ],
      relativeTolerance: 1e-9,
      initialStepSeconds: 0.01,
      minimumStepSeconds: 1e-10,
      maximumStepSeconds: 0.05,
      eventTimeToleranceSeconds: 1e-10,
    },
  });
  const result = await executeMissionConfiguration(document);

  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  assert.equal(result.value.flight.integration.status, "event");
  assert.equal(result.value.flight.integration.detectedEvent?.id, "propellant-depleted");
  assert.ok(result.value.flight.integration.finalAt.elapsed < 10);
  const finalFrame = result.value.telemetryArchive.frames.at(-1);
  assert.equal(finalFrame?.snapshot.state.at.elapsed,
    result.value.flight.integration.finalAt.elapsed);
  assert.deepEqual(
    result.value.flight.integration.acceptedStates?.at(-1)?.state,
    result.value.flight.integration.finalState,
  );
  assert.equal(
    finalFrame?.samples.find(
      (sample) => sample.channelId === "vehicle.propellant-mass",
    )?.value.value,
    0,
  );
});

test("identical inputs produce identical final state, integration statistics and telemetry", async () => {
  const document = missionDocument();
  const first = await executeMissionConfiguration(document);
  const second = await executeMissionConfiguration(document);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(first.value.flight.integration.finalState, second.value.flight.integration.finalState);
  assert.deepEqual(first.value.flight.integration.statistics, second.value.flight.integration.statistics);
  assert.deepEqual(first.value.telemetryArchive, second.value.telemetryArchive);
});

test("rejects invalid mission input before invoking the physical model", async () => {
  const document = missionDocument();
  document.schemaVersion = "2";
  const result = await executeMissionConfiguration(document);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});

test("headless CLI writes a new result file and refuses to overwrite it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "symulator-mission-"));
  const inputPath = join(directory, "mission.json");
  const outputPath = join(directory, "result.json");
  try {
    await writeFile(inputPath, JSON.stringify(missionDocument()), "utf8");
    const first = spawnSync(
      process.execPath,
      ["scripts/run-mission.mjs", inputPath, outputPath],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    assert.equal(first.status, 0, first.stderr);
    const saved = JSON.parse(await readFile(outputPath, "utf8"));
    assert.ok(saved.telemetryArchive.frames.length > 2);
    assert.equal(saved.telemetrySampling, "initial-and-accepted-step-endpoints");

    const second = spawnSync(
      process.execPath,
      ["scripts/run-mission.mjs", inputPath, outputPath],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    assert.equal(second.status, 1);
    assert.match(second.stderr, /never overwritten/);
    const unchanged = JSON.parse(await readFile(outputPath, "utf8"));
    assert.deepEqual(unchanged, saved);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
