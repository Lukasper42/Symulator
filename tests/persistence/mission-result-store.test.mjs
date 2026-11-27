import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createEpoch, createTimeInstant, identifier } from "../../dist/foundation/index.js";
import { createInMemoryTelemetryRecorder } from "../../dist/telemetry/index.js";
import {
  loadMissionResultFile,
  writeMissionResultFile,
} from "../../scripts/mission-result-store.mjs";
import { missionDocument } from "../fixtures/mission-document.mjs";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

async function resultPayload() {
  const mission = missionDocument();
  const epoch = value(createEpoch(
    mission.body.simulation.epoch.iso8601,
    mission.body.simulation.epoch.standard,
  ));
  const startAt = value(createTimeInstant(epoch, mission.body.simulation.startElapsedSeconds));
  const endAt = value(createTimeInstant(epoch, mission.body.simulation.endElapsedSeconds));
  const simulationId = identifier(mission.body.simulation.simulationId);
  const scenarioId = identifier(mission.body.simulation.scenarioId);
  const recorder = createInMemoryTelemetryRecorder(simulationId, scenarioId);

  for (const [sequence, at] of [[0, startAt], [1, endAt]]) {
    const published = await recorder.publish({
      snapshot: {
        simulationId,
        scenarioId,
        sequence,
        state: { at, vehicles: [], extensions: {} },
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
        lastAcceptedStepSeconds: 10,
        suggestedNextStepSeconds: 10,
        maximumObservedErrorNorm: 0,
      },
      detectedEventId: null,
    },
    telemetryArchive: recorder.archive(),
  };
}

async function withTemporaryDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), "symulator-result-store-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("mission-result file round-trips through checksum and domain restoration", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "result.json");
    const payload = await resultPayload();
    const saved = await writeMissionResultFile(path, payload);
    const restored = await loadMissionResultFile(path);

    assert.equal(saved.frameCount, 2);
    assert.equal(saved.digest.length, 64);
    assert.equal(restored.configuration.id, "mission-application-01");
    assert.equal(restored.integration.status, "completed");
    assert.deepEqual(restored.telemetryArchive, payload.telemetryArchive);
    assert.equal(restored.integrity.digest, saved.digest);
  });
});

test("canonical payload hashing is independent of JSON object key order", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "result.json");
    await writeMissionResultFile(path, await resultPayload());
    const document = JSON.parse(await readFile(path, "utf8"));
    const payload = document.payload;
    document.payload = {
      telemetryArchive: payload.telemetryArchive,
      integration: payload.integration,
      missionDocument: payload.missionDocument,
    };
    await writeFile(path, JSON.stringify(document), "utf8");

    const restored = await loadMissionResultFile(path);
    assert.equal(restored.telemetryArchive.frames.length, 2);
  });
});

test("modified payload bytes fail the SHA-256 integrity check", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "result.json");
    await writeMissionResultFile(path, await resultPayload());
    const document = JSON.parse(await readFile(path, "utf8"));
    document.payload.integration.statistics.acceptedSteps = 2;
    await writeFile(path, JSON.stringify(document), "utf8");

    await assert.rejects(loadMissionResultFile(path), /SHA-256 integrity check failed/);
  });
});

test("unknown schema versions fail closed without an implicit migration", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "result.json");
    await writeMissionResultFile(path, await resultPayload());
    const document = JSON.parse(await readFile(path, "utf8"));
    document.schemaVersion = "2";
    await writeFile(path, JSON.stringify(document), "utf8");

    await assert.rejects(loadMissionResultFile(path), /no automatic migration is registered/);
  });
});

test("invalid telemetry sequence is rejected before a result file is created", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "result.json");
    const payload = await resultPayload();
    const frames = payload.telemetryArchive.frames.map((frame, index) =>
      index === 1
        ? { ...frame, snapshot: { ...frame.snapshot, sequence: 4 } }
        : frame
    );
    const invalidPayload = {
      ...payload,
      telemetryArchive: { ...payload.telemetryArchive, frames },
    };

    await assert.rejects(
      writeMissionResultFile(path, invalidPayload),
      /schema and telemetry validation/,
    );
    await assert.rejects(stat(path), { code: "ENOENT" });
  });
});

test("concurrent writers publish one complete file and never replace it", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "result.json");
    const payload = await resultPayload();
    const outcomes = await Promise.allSettled([
      writeMissionResultFile(path, payload),
      writeMissionResultFile(path, payload),
    ]);
    assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
    assert.equal(outcomes.filter((outcome) => outcome.status === "rejected").length, 1);

    const restored = await loadMissionResultFile(path);
    assert.equal(restored.telemetryArchive.frames.length, 2);
    const metadata = await stat(path);
    assert.equal(metadata.mode & 0o077, 0);
    assert.deepEqual(await readdir(directory), ["result.json"]);
  });
});

test("existing result files are never overwritten", async () => {
  await withTemporaryDirectory(async (directory) => {
    const path = join(directory, "result.json");
    await writeMissionResultFile(path, await resultPayload());
    const original = await readFile(path, "utf8");

    await assert.rejects(
      writeMissionResultFile(path, await resultPayload()),
      /already exists/,
    );
    assert.equal(await readFile(path, "utf8"), original);
  });
});
