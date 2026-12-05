import assert from "node:assert/strict";
import test from "node:test";

import { identifier, si } from "../../dist/foundation/index.js";
import { executeMissionPlan, compareReplayEvidence } from "../../dist/mission-analysis/index.js";
import { createDeterministicSimulationRuntime } from "../../dist/simulation-core/index.js";

const epoch = Object.freeze({ iso8601: "2026-01-01T00:00:00Z", standard: "UTC" });
const at = (elapsed) => Object.freeze({ epoch, elapsed: si.seconds(elapsed) });

function makeRuntime() {
  const result = createDeterministicSimulationRuntime([{
    id: identifier("replay-model"),
    role: "custom",
    version: "1.0.0",
    advance: ({ state, duration }) => ({
      ok: true,
      value: {
        ...state,
        extensions: { value: Number(state.extensions.value ?? 0) + Number(duration) },
      },
    }),
  }]);
  assert.equal(result.ok, true);
  return result.value;
}

function makePlan(solverSettings = { method: "DP54", relativeTolerance: 1e-8, maximumStep: 0.1 }, dataVersion = "2026-01") {
  return {
    missionId: "replay-case",
    missionVersion: "3.0.0",
    createRun: {
      simulationId: identifier("replay-simulation"),
      runId: identifier("replay-run"),
      scenario: {
        id: identifier("replay-scenario"),
        name: "Replay scenario",
        epoch,
        vehicleDefinitions: [],
        initialVehicleStates: [],
        modelConfiguration: { engine: { version: "engine-4", throttle: 0.75 } },
      },
      endAt: at(1),
    },
    phases: [
      { id: "burn", name: "Burn", kind: "powered-flight", duration: si.seconds(0.5) },
      { id: "coast", name: "Coast", kind: "coast", duration: si.seconds(0.5) },
    ],
    solverSettings,
    dataSources: [
      { id: "eop", version: dataVersion, uri: "urn:dataset:eop-c04" },
      { id: "atmosphere", version: "COESA-1976", uri: "urn:dataset:coesa-1976" },
    ],
  };
}

test("canonical replay fingerprint ignores object property order but retains array order", async () => {
  const firstPlan = makePlan({ method: "DP54", relativeTolerance: 1e-8, maximumStep: 0.1 });
  const reorderedPlan = makePlan({ maximumStep: 0.1, method: "DP54", relativeTolerance: 1e-8 });
  const first = await executeMissionPlan(makeRuntime(), firstPlan);
  const reordered = await executeMissionPlan(makeRuntime(), reorderedPlan);
  assert.equal(first.ok, true);
  assert.equal(reordered.ok, true);
  assert.equal(first.value.replayManifestFingerprint, reordered.value.replayManifestFingerprint);
  assert.equal(compareReplayEvidence(first.value.replayEvidence, reordered.value.replayEvidence).matched, true);
});

test("replay evidence detects changed external dataset provenance", async () => {
  const original = await executeMissionPlan(makeRuntime(), makePlan());
  const changed = await executeMissionPlan(makeRuntime(), makePlan(undefined, "2026-02"));
  assert.equal(original.ok, true);
  assert.equal(changed.ok, true);
  const comparison = compareReplayEvidence(original.value.replayEvidence, changed.value.replayEvidence);
  assert.equal(comparison.inputMatches, false);
  assert.equal(comparison.outputMatches, false);
  assert.equal(comparison.matched, false);
});

test("tampered snapshot fingerprints are rejected by replay comparison", async () => {
  const run = await executeMissionPlan(makeRuntime(), makePlan());
  assert.equal(run.ok, true);
  const altered = {
    ...run.value.replayEvidence,
    snapshotFingerprints: ["fnv1a64-v1:0000000000000000", ...run.value.replayEvidence.snapshotFingerprints.slice(1)],
  };
  assert.equal(compareReplayEvidence(run.value.replayEvidence, altered).matched, false);
});
