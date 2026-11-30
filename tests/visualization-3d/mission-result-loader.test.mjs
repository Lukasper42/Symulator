import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import test from "node:test";

import { createEpoch, createTimeInstant, identifier } from "../../dist/foundation/index.js";
import { createInMemoryTelemetryRecorder } from "../../dist/telemetry/index.js";
import { canonicalJson } from "../../scripts/persistence-json.mjs";
import {
  decodeMissionResultBytes,
  restoreMissionResultDocument,
} from "../../web/mission-result-loader.js";
import { missionDocument } from "../fixtures/mission-document.mjs";

async function createEnvelope() {
  const mission = missionDocument();
  const epoch = createEpoch(
    mission.body.simulation.epoch.iso8601,
    mission.body.simulation.epoch.standard,
  );
  assert.equal(epoch.ok, true);
  const startAt = createTimeInstant(epoch.value, mission.body.simulation.startElapsedSeconds);
  const endAt = createTimeInstant(epoch.value, mission.body.simulation.endElapsedSeconds);
  assert.equal(startAt.ok, true);
  assert.equal(endAt.ok, true);

  const simulationId = identifier(mission.body.simulation.simulationId);
  const scenarioId = identifier(mission.body.simulation.scenarioId);
  const recorder = createInMemoryTelemetryRecorder(simulationId, scenarioId);
  for (const [sequence, at] of [[0, startAt.value], [1, endAt.value]]) {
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
              position: { x: at.elapsed, y: 2, z: 3 },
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

  const payload = {
    missionDocument: mission,
    integration: {
      status: "completed",
      finalAt: endAt.value,
      statistics: {
        acceptedSteps: 1,
        rejectedSteps: 0,
        derivativeEvaluations: 7,
        eventEvaluations: 0,
        eventRootIterations: 0,
        lastAcceptedStepSeconds: 10,
        suggestedNextStepSeconds: 10,
        maximumObservedErrorNorm: 0,
      },
      detectedEventId: null,
    },
    telemetryArchive: recorder.archive(),
  };
  const payloadJson = canonicalJson(payload);
  const digest = createHash("sha256").update(payloadJson, "utf8").digest("hex");
  return {
    format: "symulator-mission-result",
    schemaVersion: "1",
    integrity: { algorithm: "sha256", digest },
    payload,
  };
}

test("browser loader verifies SHA-256, restores the mission and projects every telemetry frame", async () => {
  const document = await createEnvelope();
  const restored = await restoreMissionResultDocument(document, webcrypto);

  assert.equal(restored.ok, true, restored.ok ? undefined : restored.error.message);
  assert.equal(restored.value.mission.configuration.id, "mission-application-01");
  assert.equal(restored.value.mission.integration.statistics.acceptedSteps, 1);
  assert.equal(restored.value.visualizationFrames.length, 2);
  assert.deepEqual(restored.value.visualizationFrames.map((frame) => frame.at.elapsed), [0, 10]);
  assert.equal(restored.value.visualizationFrames[1].entities[0].id, "viewer-vehicle");
  assert.equal(restored.value.visualizationFrames[1].entities[0].referenceFrame, "earth-inertial");
  assert.equal(restored.value.visualizationFrames[1].entities[0].position.x, 10);
  assert.equal(restored.value.integrity.digest, document.integrity.digest);
  assert.equal(Object.isFrozen(restored.value), true);
});

test("browser loader canonicalizes object key order exactly like the local file adapter", async () => {
  const document = await createEnvelope();
  const payload = document.payload;
  document.payload = {
    telemetryArchive: payload.telemetryArchive,
    integration: payload.integration,
    missionDocument: payload.missionDocument,
  };

  const restored = await restoreMissionResultDocument(document, webcrypto);
  assert.equal(restored.ok, true, restored.ok ? undefined : restored.error.message);
});

test("browser loader rejects modified payloads before domain restoration", async () => {
  const document = await createEnvelope();
  document.payload.integration.statistics.acceptedSteps = 2;

  const restored = await restoreMissionResultDocument(document, webcrypto);
  assert.equal(restored.ok, false);
  assert.equal(restored.error.code, "persistence.failed");
  assert.match(restored.error.message, /SHA-256 integrity check failed/);
});

test("browser loader rejects unsupported versions and malformed integrity metadata", async () => {
  const unsupported = await createEnvelope();
  unsupported.schemaVersion = "2";
  const unsupportedResult = await restoreMissionResultDocument(unsupported, webcrypto);
  assert.equal(unsupportedResult.ok, false);
  assert.match(unsupportedResult.error.message, /no automatic migration/);

  const malformed = await createEnvelope();
  malformed.integrity.digest = "not-a-digest";
  const malformedResult = await restoreMissionResultDocument(malformed, webcrypto);
  assert.equal(malformedResult.ok, false);
  assert.match(malformedResult.error.message, /integrity metadata is malformed/);
});

test("browser loader revalidates the domain payload even when its digest is internally consistent", async () => {
  const document = await createEnvelope();
  const archive = document.payload.telemetryArchive;
  const frames = archive.frames.map((frame, index) => index === 1
    ? { ...frame, snapshot: { ...frame.snapshot, sequence: 4 } }
    : frame);
  document.payload = {
    ...document.payload,
    telemetryArchive: { ...archive, frames },
  };
  document.integrity.digest = createHash("sha256")
    .update(canonicalJson(document.payload), "utf8")
    .digest("hex");

  const restored = await restoreMissionResultDocument(document, webcrypto);
  assert.equal(restored.ok, false);
  assert.equal(restored.error.code, "validation.failed");
});

test("browser loader fails closed when Web Crypto is unavailable", async () => {
  const document = await createEnvelope();
  const restored = await restoreMissionResultDocument(document, {});
  assert.equal(restored.ok, false);
  assert.equal(restored.error.code, "persistence.failed");
  assert.match(restored.error.message, /Web Crypto SHA-256 is unavailable/);
});

test("browser file decoding rejects invalid UTF-8 and malformed JSON", async () => {
  const validDocument = await createEnvelope();
  const validBytes = new TextEncoder().encode(JSON.stringify(validDocument)).buffer;
  const decoded = decodeMissionResultBytes(validBytes);
  assert.equal(decoded.ok, true);

  const invalidUtf8 = new Uint8Array([0xc3, 0x28]).buffer;
  const invalidUtf8Result = decodeMissionResultBytes(invalidUtf8);
  assert.equal(invalidUtf8Result.ok, false);
  assert.match(invalidUtf8Result.error.message, /not valid UTF-8 JSON/);

  const malformedJson = new TextEncoder().encode("{").buffer;
  const malformedJsonResult = decodeMissionResultBytes(malformedJson);
  assert.equal(malformedJsonResult.ok, false);
  assert.match(malformedJsonResult.error.message, /not valid UTF-8 JSON/);
});
