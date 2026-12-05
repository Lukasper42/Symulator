import assert from "node:assert/strict";
import test from "node:test";

import { createEpoch, createTimeInstant, identifier, si } from "../../dist/foundation/index.js";
import { normalizeQuaternion } from "../../dist/mathematics/index.js";
import { createInMemoryTelemetryRecorder } from "../../dist/telemetry/index.js";
import { projectTelemetryArchive } from "../../dist/visualization-3d/index.js";

const epoch = createEpoch("2026-01-01T00:00:00Z", "UTC").value;
const at = (elapsed) => createTimeInstant(epoch, elapsed).value;
const simulationId = identifier("visualization-simulation");
const scenarioId = identifier("visualization-scenario");
const channelId = identifier("visualization-test-channel");
const identity = normalizeQuaternion({ x: 0, y: 0, z: 0, w: 1 }).value;

function vehicle({
  id = "vehicle-1",
  instant = at(0),
  frame = "earth-inertial",
  position = { x: 10, y: 20, z: 30 },
  attitude = identity,
  includeAttitude = true,
} = {}) {
  const state = {
    vehicleId: identifier(id),
    at: instant,
    referenceFrame: identifier(frame),
    translationalState: {
      position: {
        x: si.meters(position.x),
        y: si.meters(position.y),
        z: si.meters(position.z),
      },
      velocity: {
        x: si.metersPerSecond(1),
        y: si.metersPerSecond(2),
        z: si.metersPerSecond(3),
      },
    },
    massProperties: {
      mass: si.kilograms(100),
      centerOfMass: { x: si.meters(0), y: si.meters(0), z: si.meters(0) },
      inertiaTensor: {
        m11: 1, m12: 0, m13: 0,
        m21: 0, m22: 1, m23: 0,
        m31: 0, m32: 0, m33: 1,
      },
    },
  };
  if (includeAttitude) state.attitude = attitude;
  return state;
}

function telemetryFrame(sequence, elapsed, vehicles = [vehicle({ instant: at(elapsed) })]) {
  const instant = at(elapsed);
  return {
    snapshot: {
      simulationId,
      scenarioId,
      sequence,
      state: {
        at: instant,
        vehicles,
        extensions: {},
      },
    },
    samples: [{
      channelId,
      at: instant,
      value: { kind: "scalar", value: elapsed, siUnit: "s" },
    }],
  };
}

async function archiveOf(frames) {
  const recorder = createInMemoryTelemetryRecorder(simulationId, scenarioId);
  for (const frame of frames) {
    const saved = await recorder.publish(frame);
    assert.equal(saved.ok, true, saved.ok ? undefined : saved.error.message);
  }
  return recorder.archive();
}

test("projects every telemetry frame into immutable poses without changing frame, axes or simulation time", async () => {
  const source = await archiveOf([
    telemetryFrame(0, 0),
    telemetryFrame(1, 2, [vehicle({
      instant: at(2),
      position: { x: 11, y: 22, z: 33 },
      attitude: normalizeQuaternion({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }).value,
    })]),
  ]);

  const result = await projectTelemetryArchive(source);
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  assert.equal(result.value.length, 2);

  const first = result.value[0];
  const second = result.value[1];
  assert.ok(first);
  assert.ok(second);
  assert.equal(first.at.elapsed, 0);
  assert.equal(second.at.elapsed, 2);
  assert.equal(second.sourceTelemetry.snapshot.sequence, 1);
  assert.equal(second.entities.length, 1);
  assert.equal(second.entities[0].id, "vehicle-1");
  assert.equal(second.entities[0].referenceFrame, "earth-inertial");
  assert.deepEqual(second.entities[0].position, { x: 11, y: 22, z: 33 });
  assert.ok(Math.abs(second.entities[0].orientation.z - Math.SQRT1_2) < 1e-15);
  assert.ok(Math.abs(second.entities[0].orientation.w - Math.SQRT1_2) < 1e-15);
  assert.equal(second.entities[0].metadata.positionUnit, "m");
  assert.equal(second.entities[0].metadata.snapshotSequence, "1");
  assert.match(second.entities[0].metadata.simulationTimeBasis, /no wall-clock time/);
  assert.equal(Object.isFrozen(result.value), true);
  assert.equal(Object.isFrozen(second), true);
  assert.equal(Object.isFrozen(second.entities), true);
  assert.equal(Object.isFrozen(second.entities[0].position), true);
});

test("projects multiple vehicles as separate entities with their own declared frames", async () => {
  const source = await archiveOf([telemetryFrame(0, 0, [
    vehicle({ id: "vehicle-a", frame: "frame-a" }),
    vehicle({ id: "vehicle-b", frame: "frame-b", position: { x: -1, y: -2, z: -3 } }),
  ])]);

  const result = await projectTelemetryArchive(source);
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  assert.deepEqual(result.value[0].entities.map((entity) => entity.id), ["vehicle-a", "vehicle-b"]);
  assert.deepEqual(result.value[0].entities.map((entity) => entity.referenceFrame), ["frame-a", "frame-b"]);
});

test("rejects a vehicle state whose instant differs from its telemetry snapshot", async () => {
  const source = await archiveOf([
    telemetryFrame(0, 0, [vehicle({ instant: at(1) })]),
  ]);

  const result = await projectTelemetryArchive(source);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "simulation.invalid-time");
});

test("rejects missing and non-unit attitudes rather than inventing an orientation", async () => {
  const missing = await archiveOf([
    telemetryFrame(0, 0, [vehicle({ includeAttitude: false })]),
  ]);
  const missingResult = await projectTelemetryArchive(missing);
  assert.equal(missingResult.ok, false);
  assert.equal(missingResult.error.code, "simulation.invalid-state");

  const nonUnit = await archiveOf([
    telemetryFrame(0, 0, [vehicle({ attitude: { x: 0, y: 0, z: 0, w: 2 } })]),
  ]);
  const nonUnitResult = await projectTelemetryArchive(nonUnit);
  assert.equal(nonUnitResult.ok, false);
  assert.equal(nonUnitResult.error.code, "mathematics.invalid-input");
});

test("rejects duplicate vehicle IDs and malformed archive sequences", async () => {
  const duplicate = await archiveOf([
    telemetryFrame(0, 0, [vehicle({ id: "same" }), vehicle({ id: "same" })]),
  ]);
  const duplicateResult = await projectTelemetryArchive(duplicate);
  assert.equal(duplicateResult.ok, false);
  assert.equal(duplicateResult.error.code, "simulation.invalid-state");

  const valid = await archiveOf([telemetryFrame(0, 0), telemetryFrame(1, 1)]);
  const malformed = {
    ...valid,
    frames: valid.frames.map((frame, index) => ({
      ...frame,
      snapshot: { ...frame.snapshot, sequence: index + 2 },
    })),
  };
  const malformedResult = await projectTelemetryArchive(malformed);
  assert.equal(malformedResult.ok, false);
  assert.equal(malformedResult.error.code, "validation.failed");
});

test("rejects non-finite snapshot position data at the archive boundary", async () => {
  const valid = await archiveOf([telemetryFrame(0, 0)]);
  const original = valid.frames[0];
  const invalidVehicle = vehicle();
  invalidVehicle.translationalState.position = { x: Number.NaN, y: 0, z: 0 };
  const malformed = {
    ...valid,
    frames: [{
      ...original,
      snapshot: {
        ...original.snapshot,
        state: {
          ...original.snapshot.state,
          vehicles: [invalidVehicle],
        },
      },
    }],
  };

  const result = await projectTelemetryArchive(malformed);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});

test("an empty valid archive projects to an empty immutable frame list", async () => {
  const source = await archiveOf([]);
  const result = await projectTelemetryArchive(source);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, []);
  assert.equal(Object.isFrozen(result.value), true);
});

test("repeated projection of the same archive is deterministic", async () => {
  const source = await archiveOf([telemetryFrame(0, 0), telemetryFrame(1, 1)]);
  const first = await projectTelemetryArchive(source);
  const second = await projectTelemetryArchive(source);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(second.value, first.value);
});
