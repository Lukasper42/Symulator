import assert from "node:assert/strict";
import test from "node:test";

import { err, identifier, ok, si } from "../../dist/foundation/index.js";
import { createDeterministicSimulationRuntime } from "../../dist/simulation-core/index.js";

const epoch = Object.freeze({
  iso8601: "2026-01-01T00:00:00Z",
  standard: "UTC",
});

function time(elapsed) {
  return Object.freeze({ epoch, elapsed: si.seconds(elapsed) });
}

function scenario(configuration = { alpha: { rate: 2 } }) {
  return {
    id: identifier("scenario-001"),
    name: "Deterministic kernel contract case",
    epoch,
    vehicleDefinitions: [],
    initialVehicleStates: [],
    modelConfiguration: configuration,
  };
}

function recorderModels() {
  const alphaId = identifier("alpha");
  const betaId = identifier("beta");

  const alpha = {
    id: alphaId,
    role: "custom",
    version: "1.0.0",
    advance(context) {
      const trace = context.state.extensions.trace ?? [];
      const steps = context.state.extensions.stepDurations ?? [];
      const configuration = context.configuration ?? {};
      const rate = typeof configuration === "object" && configuration !== null
        ? Number(configuration.rate ?? 1)
        : 1;

      return ok({
        ...context.state,
        extensions: {
          ...context.state.extensions,
          trace: [...trace, "alpha"],
          stepDurations: [...steps, Number(context.duration)],
          accumulated: Number(context.state.extensions.accumulated ?? 0) + rate * Number(context.duration),
        },
      });
    },
  };

  const beta = {
    id: betaId,
    role: "custom",
    version: "2.1.0",
    dependsOn: [alphaId],
    eventTypes: ["checkpoint"],
    advance(context) {
      return ok({
        ...context.state,
        extensions: {
          ...context.state.extensions,
          trace: [...(context.state.extensions.trace ?? []), "beta"],
        },
      });
    },
    handleEvent(context) {
      return ok({
        ...context.state,
        extensions: {
          ...context.state.extensions,
          checkpoints: [...(context.state.extensions.checkpoints ?? []), context.event.id],
        },
      });
    },
  };

  return [beta, alpha];
}

function makeRuntime(models = recorderModels()) {
  const created = createDeterministicSimulationRuntime(models);
  assert.equal(created.ok, true);
  return created.value;
}

async function makeRun(runtime, runId = "run-001", end = 1) {
  const created = await runtime.createRun({
    simulationId: identifier("simulation-001"),
    runId: identifier(runId),
    scenario: scenario(),
    endAt: time(end),
  });
  assert.equal(created.ok, true);
  return created.value;
}

test("orders models topologically and advances the clock through deterministic event boundaries", async () => {
  const runtime = makeRuntime();
  const created = await makeRun(runtime);

  assert.equal(created.status, "created");
  assert.equal(created.snapshot.sequence, 0);
  assert.deepEqual(created.metadata.modelExecutionOrder.map(String), ["alpha", "beta"]);
  assert.deepEqual(created.metadata.modelVersions.map(({ version }) => version), ["1.0.0", "2.1.0"]);
  assert.equal(Object.isFrozen(created.snapshot.state), true);
  assert.equal(Object.isFrozen(created.snapshot.state.extensions), true);

  const scheduled = await runtime.scheduleEvent({
    runId: created.id,
    event: { id: "midpoint", type: "checkpoint", at: time(0.5), payload: { source: "test" } },
  });
  assert.equal(scheduled.ok, true);
  assert.deepEqual(scheduled.value.metadata.pendingEventIds, ["midpoint"]);

  const advanced = await runtime.advance({ runId: created.id, duration: si.seconds(1) });
  assert.equal(advanced.ok, true);
  assert.equal(advanced.value.status, "completed");
  assert.equal(advanced.value.snapshot.sequence, 1);
  assert.equal(advanced.value.snapshot.state.at.elapsed, 1);
  assert.deepEqual(advanced.value.snapshot.state.extensions.trace, ["alpha", "beta", "alpha", "beta"]);
  assert.deepEqual(advanced.value.snapshot.state.extensions.stepDurations, [0.5, 0.5]);
  assert.equal(advanced.value.snapshot.state.extensions.accumulated, 2);
  assert.deepEqual(advanced.value.snapshot.state.extensions.checkpoints, ["midpoint"]);
  assert.deepEqual(advanced.value.metadata.processedEventIds, ["midpoint"]);
  assert.deepEqual(advanced.value.metadata.pendingEventIds, []);
  assert.equal(advanced.value.metadata.advanceCount, 1);
});

test("same inputs and model versions produce identical state and metadata", async () => {
  const runtime = makeRuntime();
  const first = await makeRun(runtime, "run-a");
  const second = await makeRun(runtime, "run-b");

  const firstAdvanced = await runtime.advance({ runId: first.id, duration: si.seconds(0.25) });
  const secondAdvanced = await runtime.advance({ runId: second.id, duration: si.seconds(0.25) });

  assert.equal(firstAdvanced.ok, true);
  assert.equal(secondAdvanced.ok, true);
  assert.deepEqual(firstAdvanced.value.snapshot.state, secondAdvanced.value.snapshot.state);
  assert.deepEqual(firstAdvanced.value.metadata, secondAdvanced.value.metadata);
});

test("rejects dependency cycles and missing dependencies at model registration", () => {
  const a = identifier("a");
  const b = identifier("b");
  const cycle = createDeterministicSimulationRuntime([
    { id: a, role: "custom", version: "1", dependsOn: [b], advance: ({ state }) => ok(state) },
    { id: b, role: "custom", version: "1", dependsOn: [a], advance: ({ state }) => ok(state) },
  ]);
  assert.equal(cycle.ok, false);
  assert.equal(cycle.error.code, "simulation.dependency-cycle");

  const missing = createDeterministicSimulationRuntime([
    {
      id: a,
      role: "custom",
      version: "1",
      dependsOn: [b],
      advance: ({ state }) => ok(state),
    },
  ]);
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "simulation.model-invalid");
});

test("model failures are returned and an advance is transactional", async () => {
  const firstId = identifier("first");
  const failingId = identifier("failing");
  const runtime = makeRuntime([
    {
      id: failingId,
      role: "custom",
      version: "1",
      dependsOn: [firstId],
      advance: () => err({
        name: "DomainError",
        code: "simulation.model-failed",
        message: "deterministic test failure",
      }),
    },
    {
      id: firstId,
      role: "custom",
      version: "1",
      advance: ({ state }) => ok({
        ...state,
        extensions: { ...state.extensions, partialMutationMustNotCommit: true },
      }),
    },
  ]);
  const created = await makeRun(runtime);
  const failed = await runtime.advance({ runId: created.id, duration: si.seconds(0.5) });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, "simulation.model-failed");

  const stored = await runtime.getRun(created.id);
  assert.equal(stored.ok, true);
  assert.equal(stored.value.status, "failed");
  assert.deepEqual(stored.value.snapshot.state.extensions, {});
  assert.equal(stored.value.snapshot.state.at.elapsed, 0);
  assert.equal(stored.value.snapshot.sequence, 0);
  assert.equal(stored.value.metadata.advanceCount, 0);
  const retry = await runtime.advance({ runId: created.id, duration: si.seconds(0.5) });
  assert.equal(retry.ok, false);
  assert.equal(retry.error.code, "simulation.run-not-advanceable");
});

test("does not clamp invalid durations and supports explicit cancellation", async () => {
  const runtime = makeRuntime();
  const created = await makeRun(runtime);

  const zero = await runtime.advance({ runId: created.id, duration: si.seconds(0) });
  assert.equal(zero.ok, false);
  assert.equal(zero.error.code, "simulation.invalid-time");

  const overshoot = await runtime.advance({ runId: created.id, duration: si.seconds(2) });
  assert.equal(overshoot.ok, false);
  assert.equal(overshoot.error.code, "simulation.invalid-time");

  const cancelled = await runtime.cancelRun(created.id);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.value.status, "cancelled");

  const afterCancellation = await runtime.advance({
    runId: created.id,
    duration: si.seconds(0.25),
  });
  assert.equal(afterCancellation.ok, false);
  assert.equal(afterCancellation.error.code, "simulation.run-not-advanceable");
});

test("rejects unhandled, duplicate, and epoch-incompatible events", async () => {
  const runtime = makeRuntime();
  const created = await makeRun(runtime);

  const unhandled = await runtime.scheduleEvent({
    runId: created.id,
    event: { id: "unknown", type: "not-subscribed", at: time(0.5) },
  });
  assert.equal(unhandled.ok, false);
  assert.equal(unhandled.error.code, "simulation.event-unhandled");

  const event = { id: "checkpoint-1", type: "checkpoint", at: time(0.5) };
  const first = await runtime.scheduleEvent({ runId: created.id, event });
  assert.equal(first.ok, true);
  const duplicate = await runtime.scheduleEvent({ runId: created.id, event });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error.code, "simulation.event-invalid");

  const wrongEpoch = await runtime.scheduleEvent({
    runId: created.id,
    event: {
      id: "wrong-epoch",
      type: "checkpoint",
      at: { epoch: { iso8601: "2027-01-01T00:00:00Z", standard: "UTC" }, elapsed: si.seconds(0.5) },
    },
  });
  assert.equal(wrongEpoch.ok, false);
  assert.equal(wrongEpoch.error.code, "simulation.event-invalid");
});

test("returns stable not-found errors and immutable snapshots", async () => {
  const runtime = makeRuntime();
  const missing = await runtime.getRun(identifier("does-not-exist"));
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "simulation.run-not-found");

  const created = await makeRun(runtime);
  assert.equal(Object.isFrozen(created), true);
  assert.equal(Object.isFrozen(created.snapshot), true);
  assert.equal(Object.isFrozen(created.snapshot.state.vehicles), true);
  assert.equal(Object.isFrozen(created.snapshot.state.extensions), true);
});
