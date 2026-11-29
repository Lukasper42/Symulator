import assert from "node:assert/strict";
import test from "node:test";

import { err, identifier, ok, si } from "../../dist/foundation/index.js";
import {
  beginMissionPlan,
  executeMissionPlan,
  resumeMissionPlan,
  compareReplayEvidence,
} from "../../dist/mission-analysis/index.js";
import { createDeterministicSimulationRuntime } from "../../dist/simulation-core/index.js";

const epoch = Object.freeze({ iso8601: "2026-01-01T00:00:00Z", standard: "UTC" });
const at = (elapsed) => Object.freeze({ epoch, elapsed: si.seconds(elapsed) });
const scenario = () => Object.freeze({
  id: identifier("mission-scenario"),
  name: "Mission phase sequencing",
  epoch,
  vehicleDefinitions: [],
  initialVehicleStates: [],
  modelConfiguration: {},
});
const createRun = () => Object.freeze({
  simulationId: identifier("mission-simulation"),
  runId: identifier("mission-run"),
  scenario: scenario(),
  endAt: at(1),
});

function runtime(options = {}) {
  const modelId = identifier("mission-state-model");
  const result = createDeterministicSimulationRuntime([{
    id: modelId,
    role: "custom",
    version: "1.2.0",
    eventTypes: ["engine-cutoff", "stage-separation"],
    advance(context) {
      return ok({
        ...context.state,
        extensions: {
          ...context.state.extensions,
          integratedSeconds: Number(context.state.extensions.integratedSeconds ?? 0) + Number(context.duration),
        },
      });
    },
    handleEvent(context) {
      if (options.failEvent === context.event.type) {
        return err({
          name: "DomainError",
          code: "simulation.model-failed",
          message: "Injected deterministic event-handler failure",
        });
      }
      return ok({
        ...context.state,
        extensions: {
          ...context.state.extensions,
          [context.event.type]: context.event.at.elapsed,
        },
      });
    },
  }]);
  assert.equal(result.ok, true);
  return result.value;
}

function plan(overrides = {}) {
  return {
    missionId: "orbital-demo-001",
    missionVersion: "1.0.0",
    createRun: createRun(),
    phases: [
      {
        id: "powered",
        name: "Powered ascent",
        kind: "powered-flight",
        duration: si.seconds(0.4),
        eventsAtEnd: [{ id: "cutoff-01", type: "engine-cutoff", payload: { reason: "planned-burn-complete" } }],
      },
      { id: "coast", name: "Coast", kind: "coast", duration: si.seconds(0.6) },
    ],
    solverSettings: {
      method: "Dormand-Prince-5(4)",
      relativeTolerance: 1e-9,
      absoluteTolerances: [1e-4, 1e-7],
      maximumStepSeconds: 0.1,
    },
    dataSources: [
      { id: "atmosphere", version: "COESA-1976", uri: "urn:reference:coesa-1976" },
    ],
    ...overrides,
  };
}

test("executes mission phases and dispatches planned events at exact phase boundaries", async () => {
  const result = await executeMissionPlan(runtime(), plan());
  assert.equal(result.ok, true);
  assert.equal(result.value.status, "completed");
  assert.equal(result.value.run.status, "completed");
  assert.equal(result.value.snapshots.length, 3);
  assert.deepEqual(result.value.run.metadata.processedEventIds, ["cutoff-01"]);
  assert.equal(result.value.run.snapshot.state.extensions["engine-cutoff"], 0.4);
  assert.equal(result.value.run.snapshot.state.extensions.integratedSeconds, 1);
  assert.equal(result.value.replayEvidence.snapshotCount, 3);
  assert.equal(Object.isFrozen(result.value.replayManifest.phases), true);
});

test("same scenario, phase schedule, model versions and outputs create matching replay evidence", async () => {
  const first = await executeMissionPlan(runtime(), plan());
  const second = await executeMissionPlan(runtime(), plan());
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(compareReplayEvidence(first.value.replayEvidence, second.value.replayEvidence).matched, true);
  assert.equal(first.value.replayManifestFingerprint, second.value.replayManifestFingerprint);
});

test("rejects malformed mission plan structures without throwing or creating a run", async () => {
  const base = runtime();
  let createRunCalls = 0;
  const wrapped = {
    createRun: async (request) => {
      createRunCalls += 1;
      return base.createRun(request);
    },
    advance: (request) => base.advance(request),
    getRun: (runId) => base.getRun(runId),
    scheduleEvent: (request) => base.scheduleEvent(request),
    cancelRun: (runId) => base.cancelRun(runId),
  };
  const valid = plan();
  const malformedPlans = [
    { name: "null plan", value: null },
    { name: "null phase", value: plan({ phases: [null] }) },
    {
      name: "null boundary event",
      value: plan({
        phases: [
          { ...valid.phases[0], eventsAtEnd: [null] },
          valid.phases[1],
        ],
      }),
    },
    { name: "null data source", value: plan({ dataSources: [null] }) },
    {
      name: "missing end instant",
      value: plan({ createRun: { ...createRun(), endAt: null } }),
    },
    {
      name: "missing scenario epoch",
      value: plan({
        createRun: {
          ...createRun(),
          scenario: { ...scenario(), epoch: null },
        },
      }),
      expectedCode: "simulation.invalid-time",
    },
  ];

  for (const malformed of malformedPlans) {
    const result = await executeMissionPlan(wrapped, malformed.value);
    assert.equal(result.ok, false, malformed.name);
    assert.equal(result.error.code, malformed.expectedCode ?? "validation.failed", malformed.name);
  }
  assert.equal(createRunCalls, 0);
});

test("returns a failed outcome at the phase boundary while retaining the last committed snapshot", async () => {
  const failurePlan = plan({
    phases: [
      { id: "powered", name: "Powered ascent", kind: "powered-flight", duration: si.seconds(0.5) },
      {
        id: "separation",
        name: "Stage separation",
        kind: "stage-separation",
        duration: si.seconds(0.5),
        eventsAtEnd: [{ id: "sep-01", type: "stage-separation" }],
      },
    ],
  });
  const result = await executeMissionPlan(runtime({ failEvent: "stage-separation" }), failurePlan);
  assert.equal(result.ok, true);
  assert.equal(result.value.status, "failed");
  assert.equal(result.value.run.status, "failed");
  assert.equal(result.value.failedPhaseIndex, 1);
  assert.equal(result.value.failure.code, "simulation.model-failed");
  assert.equal(result.value.run.snapshot.sequence, 1);
  assert.equal(result.value.run.snapshot.state.at.elapsed, 0.5);
  assert.equal(result.value.snapshots.length, 2);
});

test("rejects an incomplete phase schedule before creating a runtime run", async () => {
  const base = runtime();
  let createCalled = false;
  const wrapped = {
    createRun: async (request) => {
      createCalled = true;
      return base.createRun(request);
    },
    advance: (request) => base.advance(request),
    getRun: (runId) => base.getRun(runId),
    scheduleEvent: (request) => base.scheduleEvent(request),
    cancelRun: (runId) => base.cancelRun(runId),
  };
  const invalid = plan({ phases: [
    { id: "only", name: "Too short", kind: "coast", duration: si.seconds(0.5) },
  ] });
  const result = await executeMissionPlan(wrapped, invalid);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "simulation.invalid-time");
  assert.equal(createCalled, false);
});

test("normalizes final interval for decimal schedules without overshooting mission end", async () => {
  const decimal = plan({
    createRun: Object.freeze({ ...createRun(), endAt: at(0.3) }),
    phases: [
      { id: "burn", name: "Burn", kind: "powered-flight", duration: si.seconds(0.1) },
      { id: "coast", name: "Coast", kind: "coast", duration: si.seconds(0.2) },
    ],
  });
  const result = await executeMissionPlan(runtime(), decimal);
  assert.equal(result.ok, true);
  assert.equal(result.value.status, "completed");
  assert.equal(result.value.run.snapshot.state.at.elapsed, 0.3);
  assert.equal(result.value.replayManifest.phases[1].duration, 0.3 - 0.1);
});

test("rejects a final phase whose positive duration is lost by Float64 endpoint normalization", async () => {
  const base = runtime();
  let createCalled = false;
  const wrapped = {
    createRun: async (request) => {
      createCalled = true;
      return base.createRun(request);
    },
    advance: (request) => base.advance(request),
    getRun: (runId) => base.getRun(runId),
    scheduleEvent: (request) => base.scheduleEvent(request),
    cancelRun: (runId) => base.cancelRun(runId),
  };
  const invalid = plan({
    createRun: Object.freeze({ ...createRun(), endAt: at(0.3) }),
    phases: [
      { id: "burn", name: "Burn", kind: "powered-flight", duration: si.seconds(0.1) },
      { id: "coast", name: "Coast", kind: "coast", duration: si.seconds(0.2) },
      { id: "recovery", name: "Recovery", kind: "recovery", duration: si.seconds(1e-17) },
    ],
  });

  const result = await executeMissionPlan(wrapped, invalid);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "simulation.invalid-time");
  assert.match(result.error.message, /final mission phase.*positive finite duration/i);
  assert.equal(createCalled, false);
});

test("rejects an intermediate positive phase that cannot advance Float64 elapsed time", async () => {
  const base = runtime();
  let createRunCalls = 0;
  const wrapped = {
    createRun: async (request) => {
      createRunCalls += 1;
      return base.createRun(request);
    },
    advance: (request) => base.advance(request),
    getRun: (runId) => base.getRun(runId),
    scheduleEvent: (request) => base.scheduleEvent(request),
    cancelRun: (runId) => base.cancelRun(runId),
  };
  const invalid = plan({
    createRun: Object.freeze({ ...createRun(), endAt: at(1e16 + 2) }),
    phases: [
      { id: "long", name: "Long coast", kind: "coast", duration: si.seconds(1e16) },
      { id: "collapsed", name: "Unrepresentable coast", kind: "coast", duration: si.seconds(1) },
      { id: "final", name: "Final coast", kind: "coast", duration: si.seconds(1) },
    ],
  });

  const result = await executeMissionPlan(wrapped, invalid);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "simulation.invalid-time");
  assert.match(result.error.message, /representable Float64 elapsed time/i);
  assert.equal(createRunCalls, 0);
});

test("accepts large mission intervals when every phase boundary remains representable", async () => {
  const targetElapsed = 1e16 + 2;
  const result = await executeMissionPlan(runtime(), plan({
    createRun: Object.freeze({ ...createRun(), endAt: at(targetElapsed) }),
    phases: [
      { id: "long", name: "Long coast", kind: "coast", duration: si.seconds(1e16) },
      { id: "final", name: "Final coast", kind: "coast", duration: si.seconds(2) },
    ],
  }));

  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  assert.equal(result.value.status, "completed");
  assert.equal(result.value.snapshots[1].state.at.elapsed, 1e16);
  assert.equal(result.value.run.snapshot.state.at.elapsed, targetElapsed);
});

test("pauses at committed phase boundaries and resumes with identical replay evidence", async () => {
  const simulationRuntime = runtime();
  const started = await beginMissionPlan(simulationRuntime, plan());
  assert.equal(started.ok, true);
  assert.equal(started.value.nextPhaseIndex, 0);
  assert.equal(started.value.run.status, "created");
  assert.equal(started.value.snapshots.length, 1);

  const firstPhase = await resumeMissionPlan(simulationRuntime, plan(), started.value);
  assert.equal(firstPhase.ok, true);
  assert.equal(firstPhase.value.status, "paused");
  assert.equal(firstPhase.value.checkpoint.nextPhaseIndex, 1);
  assert.equal(firstPhase.value.checkpoint.run.status, "running");
  assert.equal(firstPhase.value.checkpoint.run.snapshot.state.at.elapsed, 0.4);
  assert.deepEqual(firstPhase.value.checkpoint.run.metadata.processedEventIds, ["cutoff-01"]);
  assert.equal(firstPhase.value.checkpoint.snapshots.length, 2);

  const staleResume = await resumeMissionPlan(simulationRuntime, plan(), started.value);
  assert.equal(staleResume.ok, false);
  assert.equal(staleResume.error.code, "simulation.invalid-state");

  const completed = await resumeMissionPlan(
    simulationRuntime,
    plan(),
    firstPhase.value.checkpoint,
  );
  assert.equal(completed.ok, true);
  assert.equal(completed.value.status, "completed");
  assert.equal(completed.value.outcome.run.status, "completed");
  assert.equal(completed.value.outcome.snapshots.length, 3);

  const uninterrupted = await executeMissionPlan(runtime(), plan());
  assert.equal(uninterrupted.ok, true);
  assert.equal(
    compareReplayEvidence(completed.value.outcome.replayEvidence, uninterrupted.value.replayEvidence).matched,
    true,
  );
});

test("rejects a checkpoint from another runtime and a changed mission plan before advancing", async () => {
  const firstRuntime = runtime();
  const secondRuntime = runtime();
  const first = await beginMissionPlan(firstRuntime, plan());
  const second = await beginMissionPlan(secondRuntime, plan());
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);

  const changedPlan = await resumeMissionPlan(
    firstRuntime,
    plan({ missionVersion: "2.0.0" }),
    first.value,
  );
  assert.equal(changedPlan.ok, false);
  assert.equal(changedPlan.error.code, "simulation.invalid-state");

  const wrongRuntime = await resumeMissionPlan(secondRuntime, plan(), first.value);
  assert.equal(wrongRuntime.ok, false);
  assert.equal(wrongRuntime.error.code, "simulation.invalid-state");

  const untouched = await secondRuntime.getRun(second.value.run.id);
  assert.equal(untouched.ok, true);
  assert.equal(untouched.value.status, "created");
  assert.equal(untouched.value.metadata.advanceCount, 0);
});

test("a failed phase returns a terminal outcome with the last committed checkpoint prefix", async () => {
  const simulationRuntime = runtime({ failEvent: "engine-cutoff" });
  const started = await beginMissionPlan(simulationRuntime, plan());
  assert.equal(started.ok, true);

  const failed = await resumeMissionPlan(simulationRuntime, plan(), started.value);
  assert.equal(failed.ok, true);
  assert.equal(failed.value.status, "failed");
  assert.equal(failed.value.outcome.status, "failed");
  assert.equal(failed.value.outcome.run.status, "failed");
  assert.equal(failed.value.outcome.failedPhaseIndex, 0);
  assert.equal(failed.value.outcome.failure.code, "simulation.model-failed");
  assert.equal(failed.value.outcome.snapshots.length, 1);
  assert.equal(failed.value.outcome.run.snapshot.sequence, 0);

  const retry = await resumeMissionPlan(simulationRuntime, plan(), started.value);
  assert.equal(retry.ok, false);
  assert.equal(retry.error.code, "simulation.invalid-state");
});

test("rejects a checkpoint after out-of-band runtime advancement without scheduling mission events", async () => {
  const simulationRuntime = runtime();
  const started = await beginMissionPlan(simulationRuntime, plan());
  assert.equal(started.ok, true);

  const advanced = await simulationRuntime.advance({
    runId: started.value.run.id,
    duration: si.seconds(0.1),
  });
  assert.equal(advanced.ok, true);

  const resumed = await resumeMissionPlan(simulationRuntime, plan(), started.value);
  assert.equal(resumed.ok, false);
  assert.equal(resumed.error.code, "simulation.invalid-state");

  const current = await simulationRuntime.getRun(started.value.run.id);
  assert.equal(current.ok, true);
  assert.deepEqual(current.value.metadata.processedEventIds, []);
  assert.deepEqual(current.value.metadata.pendingEventIds, []);
  assert.equal(current.value.snapshot.state.at.elapsed, 0.1);
});

test("cancels a phase when event scheduling fails after a partial queue update", async () => {
  const simulationRuntime = runtime();
  const invalidHandlerPlan = plan({
    phases: [
      {
        id: "powered",
        name: "Powered ascent",
        kind: "powered-flight",
        duration: si.seconds(0.4),
        eventsAtEnd: [
          { id: "cutoff-01", type: "engine-cutoff" },
          { id: "unknown-02", type: "unregistered-event" },
        ],
      },
      { id: "coast", name: "Coast", kind: "coast", duration: si.seconds(0.6) },
    ],
  });
  const started = await beginMissionPlan(simulationRuntime, invalidHandlerPlan);
  assert.equal(started.ok, true);

  const failed = await resumeMissionPlan(simulationRuntime, invalidHandlerPlan, started.value);
  assert.equal(failed.ok, true);
  assert.equal(failed.value.status, "failed");
  assert.equal(failed.value.outcome.run.status, "cancelled");
  assert.equal(failed.value.outcome.failedPhaseIndex, 0);
  assert.equal(failed.value.outcome.failedEventId, "unknown-02");
  assert.equal(failed.value.outcome.run.snapshot.sequence, 0);
  assert.deepEqual(failed.value.outcome.run.metadata.pendingEventIds, ["cutoff-01"]);
  assert.equal(failed.value.outcome.snapshots.length, 1);
});
