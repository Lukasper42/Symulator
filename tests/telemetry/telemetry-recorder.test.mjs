import assert from "node:assert/strict";
import test from "node:test";
import { createEpoch, createTimeInstant, identifier } from "../../dist/foundation/index.js";
import { createInMemoryTelemetryRecorder, replayTelemetryArchive, restoreTelemetryArchive, selectTelemetrySeries } from "../../dist/telemetry/index.js";

const epoch = createEpoch("2026-01-01T00:00:00Z", "UTC").value;
const at = (elapsed) => createTimeInstant(epoch, elapsed).value;
const simulationId = identifier("sim-1");
const scenarioId = identifier("scenario-1");
const channel = identifier("altitude");
function frame(sequence, elapsed, value = 10 + elapsed) {
  const instant = at(elapsed);
  return { snapshot: { simulationId, scenarioId, sequence, state: { at: instant, vehicles: [], extensions: { step: sequence } } },
    samples: [{ channelId: channel, at: instant, value: { kind: "scalar", value, siUnit: "m" } }] };
}

test("records detached immutable frames and restores a versioned archive", async () => {
  const recorder = createInMemoryTelemetryRecorder(simulationId, scenarioId);
  const input = frame(0, 0);
  assert.equal((await recorder.publish(input)).ok, true);
  input.samples[0].value.value = 999;
  assert.equal((await recorder.publish(frame(1, 1))).ok, true);
  const archive = recorder.archive();
  assert.equal(archive.schemaVersion, "telemetry-archive-v1");
  assert.equal(archive.frames.length, 2);
  assert.equal(archive.frames[0].samples[0].value.value, 10);
  assert.equal(Object.isFrozen(archive.frames[0].samples[0].value), true);
  const restored = await restoreTelemetryArchive(archive);
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.value.archive(), archive);
});

test("rejects sequence gaps, sample-time mismatches and duplicate channels without partial writes", async () => {
  const recorder = createInMemoryTelemetryRecorder(simulationId, scenarioId);
  assert.equal((await recorder.publish(frame(0, 0))).ok, true);
  assert.equal((await recorder.publish(frame(2, 2))).ok, false);
  assert.equal(recorder.archive().frames.length, 1);
  const mismatch = frame(1, 1);
  mismatch.samples[0].at = at(0.5);
  assert.equal((await recorder.publish(mismatch)).ok, false);
  const duplicate = frame(1, 1);
  duplicate.samples.push({ ...duplicate.samples[0] });
  assert.equal((await recorder.publish(duplicate)).ok, false);
  assert.equal(recorder.archive().frames.length, 1);
});

test("queries a channel and sequentially replays all frames into another sink", async () => {
  const source = createInMemoryTelemetryRecorder(simulationId, scenarioId);
  await source.publish(frame(0, 0));
  await source.publish(frame(1, 1));
  const series = selectTelemetrySeries(source.archive(), channel, 0.5, 1);
  assert.equal(series.ok, true);
  assert.equal(series.value.samples.length, 1);
  assert.equal(series.value.samples[0].value.value, 11);
  const target = createInMemoryTelemetryRecorder(simulationId, scenarioId);
  const replay = await replayTelemetryArchive(source.archive(), target);
  assert.equal(replay.ok, true);
  assert.deepEqual(replay.value, { replayedFrameCount: 2, firstSequence: 0, lastSequence: 1 });
  assert.deepEqual(target.archive(), source.archive());
});

test("rejects a malformed archive", async () => {
  const result = await restoreTelemetryArchive({
    schemaVersion: "telemetry-archive-v1", simulationId, scenarioId, frames: [frame(1, 0)],
  });
  assert.equal(result.ok, false);
});
