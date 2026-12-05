import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import test from "node:test";

import { writeMissionResultFile } from "../../scripts/mission-result-store.mjs";
import {
  decodeMissionResultBytes,
  restoreMissionResultDocument,
} from "../../web/mission-result-loader.js";
import { createMissionResultPayload } from "../fixtures/mission-result.mjs";

function toArrayBuffer(bytes) {
  return Uint8Array.from(bytes).buffer;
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
    const saved = await writeMissionResultFile(path, await createMissionResultPayload());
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
    assert.equal(restored.value.mission.telemetryArchive.frames[1].samples[0].channelId, "altitude");
    assert.equal(restored.value.mission.telemetryArchive.frames[1].samples[0].value.value, 1244);
  });
});

test("browser restoration rejects a modified writer-produced file before projecting telemetry", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "mission-result.json");
    await writeMissionResultFile(path, await createMissionResultPayload());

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
