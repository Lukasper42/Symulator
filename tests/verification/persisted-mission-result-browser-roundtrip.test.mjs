import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import test from "node:test";

import {
  createEpoch,
  createTimeInstant,
  identifier,
} from "../../dist/foundation/index.js";
import { createInMemoryTelemetryRecorder } from "../../dist/telemetry/index.js";
import { writeMissionResultFile } from "../../scripts/mission-result-store.mjs";
import {
  decodeMissionResultBytes,
  restoreMissionResultDocument,
} from "../../web/mission-result-loader.js";
import { missionDocument } from "../fixtures/mission-document.mjs";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function toArrayBuffer(bytes) {
  return Uint8Array.from(bytes).buffer;
}

async function createPayload() {
  const mission = missionDocument();
  const epoch = value(createEpoch(
    mission.body.simulation.epoch.iso8601,
    mission.body.simulation.epoch.standard,
  ));
  const startAt = value(createTimeInstant(
    epoch,
    mission.body.simulation.startElapsedSeconds,
  ));
  const endAt = value(createTimeInstant(
    epoch,
    mission.body.simulation.endElapsedSeconds,
  ));
  const simulationId = identifier(mission.body.simulation.simulationId);
  const scenarioId = identifier(mission.body.simulation.scenarioId);
  const recorder = createInMemoryTelemetryRecorder(simulationId, scenarioId);

  for (const [sequence, at] of [[0, startAt], [1, endAt]]) {
    const published = await recorder.publish({
      snapshot: {
        simulationId,
        scenarioId,
        sequence,
        state: {
          at,
          vehicles: [{
            vehicleId: identifier("viewer-vehicle"),
            at,
            referenceFrame: identifier("earth-inertial"),
            translationalState: {
              position: { x: 1000 + sequence * 10, y: 20, z: 30 },
              velocity: { x: 1, y: 0, z: 0 },
            },
            massProperties: {
              mass: 100,
              centerOfMass: { x: 0, y: 0, z: 0 },
              inertiaTensor: {
                m11: 1, m12: 0, m13: 0,
                m21: 0, m22: 1, m23: 0,
                m31: 0, m32: 0, m33: 1,
              },
            },
            attitude: { x: 0, y: 0, z: 0, w: 1 },
            angularVelocity: { x: 0, y: 0, z: 0 },
          }],
          extensions: {},
        },
      },
      samples: [],
    });
    assert.equal(published.ok, true, published.ok ? undefined : published.error.message);
  }

  return {
    missionDocument: mission,
    integration: {
      status: "completed",
      finalAt: endAt,
      statistics: {
        acceptedSteps: 1,
        rejectedSteps: 0,
        derivativeEvaluations: 7,
        eventEvaluations: 0,
        eventRootIterations: 0,
        lastAcceptedStepSeconds: endAt.elapsed - startAt.elapsed,
        suggestedNextStepSeconds: endAt.elapsed - startAt.elapsed,
        maximumObservedErrorNorm: 0,
      },
      detectedEventId: null,
    },
    telemetryArchive: recorder.archive(),
  };
}

async function withTemporaryDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), "symulator-vv-browser-roundtrip-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function decodeFile(path) {
  const bytes = await readFile(path);
  return decodeMissionResultBytes(toArrayBuffer(bytes));
}

test("writer-produced mission-result bytes restore through the browser loader and telemetry projection", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "mission-result.json");
    const saved = await writeMissionResultFile(path, await createPayload());
    const decoded = await decodeFile(path);

    assert.equal(decoded.ok, true, decoded.ok ? undefined : decoded.error.message);
    const restored = await restoreMissionResultDocument(decoded.value, webcrypto);

    assert.equal(restored.ok, true, restored.ok ? undefined : restored.error.message);
    assert.equal(restored.value.integrity.digest, saved.digest);
    assert.equal(restored.value.mission.configuration.id, "mission-application-01");
    assert.equal(restored.value.mission.integration.status, "completed");
    assert.equal(restored.value.mission.integration.finalAt.elapsed, 10);
    assert.deepEqual(
      restored.value.mission.telemetryArchive.frames.map((frame) => frame.snapshot.sequence),
      [0, 1],
    );

    assert.equal(restored.value.visualizationFrames.length, 2);
    assert.deepEqual(
      restored.value.visualizationFrames.map((frame) => frame.at.elapsed),
      [0, 10],
    );
    assert.equal(restored.value.visualizationFrames[0].entities[0].id, "viewer-vehicle");
    assert.equal(restored.value.visualizationFrames[1].entities[0].referenceFrame, "earth-inertial");
    assert.equal(restored.value.visualizationFrames[0].entities[0].position.x, 1000);
    assert.equal(restored.value.visualizationFrames[1].entities[0].position.x, 1010);
    assert.equal(restored.value.visualizationFrames[1].entities[0].orientation.w, 1);
  });
});

test("browser restoration rejects a modified writer-produced file before projecting telemetry", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "mission-result.json");
    await writeMissionResultFile(path, await createPayload());

    const document = JSON.parse(await readFile(path, "utf8"));
    document.payload.integration.statistics.acceptedSteps = 2;
    await writeFile(path, JSON.stringify(document), "utf8");

    const decoded = await decodeFile(path);
    assert.equal(decoded.ok, true, decoded.ok ? undefined : decoded.error.message);
    const restored = await restoreMissionResultDocument(decoded.value, webcrypto);

    assert.equal(restored.ok, false);
    assert.equal(restored.error.code, "persistence.failed");
    assert.match(restored.error.message, /SHA-256 integrity check failed/);
  });
});
