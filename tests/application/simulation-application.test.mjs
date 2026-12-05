import assert from "node:assert/strict";
import test from "node:test";

import { createSimulationApplication } from "../../dist/application/index.js";
import { err, ok } from "../../dist/foundation/index.js";

const epoch = Object.freeze({ iso8601: "2026-01-01T00:00:00Z", standard: "UTC" });
const instant = Object.freeze({ epoch, elapsed: 0 });
const snapshot = Object.freeze({
  simulationId: "simulation-01",
  scenarioId: "scenario-01",
  sequence: 0,
  state: Object.freeze({
    at: instant,
    vehicles: Object.freeze([]),
    extensions: Object.freeze({}),
  }),
});
const run = Object.freeze({
  id: "run-01",
  scenarioId: "scenario-01",
  status: "created",
  snapshot,
  metadata: Object.freeze({
    deterministic: true,
    kernelVersion: "test-kernel-v1",
    requestedEndAt: instant,
    modelExecutionOrder: Object.freeze([]),
    modelVersions: Object.freeze([]),
    advanceCount: 0,
    pendingEventIds: Object.freeze([]),
    processedEventIds: Object.freeze([]),
  }),
});
const telemetryFrame = Object.freeze({ snapshot, samples: Object.freeze([]) });
const visualizationFrame = Object.freeze({
  at: instant,
  sourceTelemetry: telemetryFrame,
  entities: Object.freeze([]),
});
const request = Object.freeze({ simulationId: "simulation-01", runId: "run-01" });
const advanceRequest = Object.freeze({ runId: "run-01", duration: 1 });
const sinkError = Object.freeze({
  name: "DomainError",
  code: "data.unavailable",
  message: "Test sink unavailable",
});

function runtime(overrides = {}) {
  return {
    createRun: async () => ok(run),
    advance: async () => ok(run),
    ...overrides,
  };
}

test("creates a headless application without optional output adapters", async () => {
  const calls = [];
  const app = createSimulationApplication({ simulationRuntime: runtime({
    createRun: async (value) => {
      calls.push(["createRun", value]);
      return ok(run);
    },
    advance: async (value) => {
      calls.push(["advance", value]);
      return ok(run);
    },
  }) });

  assert.equal(app.ok, true);
  const created = await app.value.createRun(request);
  const advanced = await app.value.advanceRun(advanceRequest);

  assert.equal(created.ok, true);
  assert.equal(advanced.ok, true);
  assert.equal(created.value.run, run);
  assert.deepEqual(created.value.outputs, {
    telemetry: { status: "not-configured" },
    visualization: { status: "not-configured" },
  });
  assert.deepEqual(calls, [
    ["createRun", request],
    ["advance", advanceRequest],
  ]);
});

test("publishes projected telemetry before renderer-neutral visualization data", async () => {
  const events = [];
  const app = createSimulationApplication({
    simulationRuntime: runtime(),
    telemetryFrameFactory: (value) => {
      events.push(["telemetry-project", value]);
      return ok(telemetryFrame);
    },
    telemetrySink: {
      publish: async (frame) => {
        events.push(["telemetry-publish", frame]);
        return ok(undefined);
      },
    },
    visualizationFrameFactory: (value, frame) => {
      events.push(["visualization-project", value, frame]);
      return ok(visualizationFrame);
    },
    visualizationPort: {
      publish: async (frame) => {
        events.push(["visualization-publish", frame]);
        return ok(undefined);
      },
    },
  });

  assert.equal(app.ok, true);
  const result = await app.value.createRun(request);

  assert.equal(result.ok, true);
  assert.deepEqual(result.value.outputs, {
    telemetry: { status: "published" },
    visualization: { status: "published" },
  });
  assert.deepEqual(events.map(([name]) => name), [
    "telemetry-project",
    "telemetry-publish",
    "visualization-project",
    "visualization-publish",
  ]);
  assert.equal(events[2][2], telemetryFrame);
  assert.equal(events[3][1], visualizationFrame);
});

test("reports output failure without claiming that the committed simulation run rolled back", async () => {
  let visualizationPublished = false;
  const app = createSimulationApplication({
    simulationRuntime: runtime(),
    telemetryFrameFactory: () => ok(telemetryFrame),
    telemetrySink: { publish: async () => err(sinkError) },
    visualizationFrameFactory: () => ok(visualizationFrame),
    visualizationPort: {
      publish: async () => {
        visualizationPublished = true;
        return ok(undefined);
      },
    },
  });

  assert.equal(app.ok, true);
  const result = await app.value.advanceRun(advanceRequest);

  assert.equal(result.ok, true);
  assert.equal(result.value.run, run);
  assert.deepEqual(result.value.outputs.telemetry, {
    status: "failed",
    error: sinkError,
  });
  assert.deepEqual(result.value.outputs.visualization, { status: "published" });
  assert.equal(visualizationPublished, true);
});

test("rejects output adapters that have no deterministic projection functions", () => {
  const missingTelemetryProjection = createSimulationApplication({
    simulationRuntime: runtime(),
    telemetrySink: { publish: async () => ok(undefined) },
  });
  const missingVisualizationProjection = createSimulationApplication({
    simulationRuntime: runtime(),
    telemetryFrameFactory: () => ok(telemetryFrame),
    visualizationPort: { publish: async () => ok(undefined) },
  });

  assert.equal(missingTelemetryProjection.ok, false);
  assert.equal(missingTelemetryProjection.error.code, "configuration.invalid");
  assert.equal(missingVisualizationProjection.ok, false);
  assert.equal(missingVisualizationProjection.error.code, "configuration.invalid");
});

test("does not publish outputs when the simulation runtime returns a domain failure", async () => {
  let projectionCalls = 0;
  const app = createSimulationApplication({
    simulationRuntime: runtime({ advance: async () => err(sinkError) }),
    telemetryFrameFactory: () => {
      projectionCalls += 1;
      return ok(telemetryFrame);
    },
    telemetrySink: { publish: async () => ok(undefined) },
  });

  assert.equal(app.ok, true);
  const result = await app.value.advanceRun(advanceRequest);

  assert.equal(result.ok, false);
  assert.equal(result.error, sinkError);
  assert.equal(projectionCalls, 0);
});

test("contains thrown runtime and output adapter exceptions at the application boundary", async () => {
  const runtimeFailure = createSimulationApplication({
    simulationRuntime: runtime({
      createRun: async () => {
        throw new Error("unexpected runtime exception");
      },
    }),
  });
  const outputFailure = createSimulationApplication({
    simulationRuntime: runtime(),
    telemetryFrameFactory: () => ok(telemetryFrame),
    telemetrySink: {
      publish: async () => {
        throw new Error("unexpected sink exception");
      },
    },
  });

  assert.equal(runtimeFailure.ok, true);
  const failedRun = await runtimeFailure.value.createRun(request);
  assert.equal(failedRun.ok, false);
  assert.equal(failedRun.error.code, "data.unavailable");

  assert.equal(outputFailure.ok, true);
  const delivered = await outputFailure.value.createRun(request);
  assert.equal(delivered.ok, true);
  assert.equal(delivered.value.outputs.telemetry.status, "failed");
  if (delivered.value.outputs.telemetry.status === "failed") {
    assert.equal(delivered.value.outputs.telemetry.error.code, "data.unavailable");
  }
});

test("captures selected adapters so later dependency-object mutation cannot redirect delivery", async () => {
  const events = [];
  const dependencies = {
    simulationRuntime: runtime(),
    telemetryFrameFactory: () => ok(telemetryFrame),
    telemetrySink: {
      publish: async () => {
        events.push("original");
        return ok(undefined);
      },
    },
  };
  const app = createSimulationApplication(dependencies);
  assert.equal(app.ok, true);

  dependencies.telemetrySink.publish = async () => {
    events.push("replacement");
    return ok(undefined);
  };

  const result = await app.value.createRun(request);
  assert.equal(result.ok, true);
  assert.deepEqual(events, ["original"]);
});

test("rejects telemetry projected from a different committed snapshot before publishing", async () => {
  let published = false;
  const mismatchedFrame = Object.freeze({
    snapshot: Object.freeze({ ...snapshot, sequence: 99 }),
    samples: Object.freeze([]),
  });
  const app = createSimulationApplication({
    simulationRuntime: runtime(),
    telemetryFrameFactory: () => ok(mismatchedFrame),
    telemetrySink: { publish: async () => { published = true; return ok(undefined); } },
  });
  assert.equal(app.ok, true);
  const result = await app.value.createRun(request);
  assert.equal(result.ok, true);
  assert.equal(result.value.outputs.telemetry.status, "failed");
  assert.equal(published, false);
  if (result.value.outputs.telemetry.status === "failed") {
    assert.equal(result.value.outputs.telemetry.error.code, "validation.failed");
  }
});

test("rejects visualization frames with a mismatched instant or non-finite scene coordinates", async () => {
  let published = false;
  const invalidVisualization = Object.freeze({
    at: Object.freeze({ epoch, elapsed: 2 }),
    sourceTelemetry: telemetryFrame,
    entities: Object.freeze([{
      id: "vehicle-01",
      referenceFrame: "inertial",
      position: Object.freeze({ x: Number.NaN, y: 0, z: 0 }),
      orientation: Object.freeze({ x: 0, y: 0, z: 0, w: 1 }),
      metadata: Object.freeze({}),
    }]),
  });
  const app = createSimulationApplication({
    simulationRuntime: runtime(),
    telemetryFrameFactory: () => ok(telemetryFrame),
    visualizationFrameFactory: () => ok(invalidVisualization),
    visualizationPort: { publish: async () => { published = true; return ok(undefined); } },
  });
  assert.equal(app.ok, true);
  const result = await app.value.createRun(request);
  assert.equal(result.ok, true);
  assert.equal(result.value.outputs.visualization.status, "failed");
  assert.equal(published, false);
  if (result.value.outputs.visualization.status === "failed") {
    assert.equal(result.value.outputs.visualization.error.code, "validation.failed");
  }
});
