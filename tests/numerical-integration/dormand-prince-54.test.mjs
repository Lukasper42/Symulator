import assert from "node:assert/strict";
import test from "node:test";

import {
  createEpoch,
  createTimeInstant,
  ok,
  si,
} from "../../dist/foundation/index.js";
import {
  DORMAND_PRINCE_54_METHOD,
  createDormandPrince54Checkpoint,
  integrateDormandPrince54,
  resumeDormandPrince54,
} from "../../dist/numerical-integration/index.js";

const epoch = Object.freeze({ iso8601: "2026-01-01T00:00:00Z", standard: "UTC" });

function instant(elapsed) {
  return Object.freeze({ epoch, elapsed: si.seconds(elapsed) });
}

function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected);
}

function settings(overrides = {}) {
  return {
    absoluteTolerances: [1e-11],
    relativeTolerance: 1e-10,
    initialStep: si.seconds(0.1),
    minimumStep: si.seconds(1e-10),
    maximumStep: si.seconds(0.25),
    maximumAcceptedSteps: 10000,
    maximumRejectedSteps: 1000,
    eventTimeTolerance: si.seconds(1e-10),
    ...overrides,
  };
}

function scalarSystem(fn, id = "scalar-ode", version = "1.0.0") {
  return Object.freeze({
    id,
    version,
    evaluate(at, state) {
      const derivative = fn(Number(at.elapsed), state[0]);
      return ok([derivative]);
    },
  });
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

test("Dormand–Prince 5(4) integrates exponential growth to an independent analytic reference", async () => {
  const result = value(await integrateDormandPrince54({
    initialState: [1],
    startAt: instant(0),
    endAt: instant(1),
    system: scalarSystem((_time, y) => y),
  }, settings()));

  assert.equal(result.status, "completed");
  close(result.finalAt.elapsed, 1, 0);
  close(result.finalState[0], Math.E, 2e-10);
  assert.ok(result.statistics.acceptedSteps > 0);
  assert.ok(result.statistics.derivativeEvaluations >= result.statistics.acceptedSteps * 6);
  assert.ok(result.statistics.derivativeEvaluations <= result.statistics.acceptedSteps * 7);
  assert.equal(result.checkpoint.method, DORMAND_PRINCE_54_METHOD);
  assert.equal(Object.isFrozen(result.finalState), true);
  assert.equal(Object.isFrozen(result.checkpoint), true);
});

test("accepted-state history is opt-in and contains only the initial and accepted step endpoints", async () => {
  const problem = {
    initialState: [0],
    startAt: instant(0),
    endAt: instant(1),
    system: scalarSystem(() => 1),
  };
  const withoutHistory = value(await integrateDormandPrince54(problem, settings({
    initialStep: si.seconds(0.1),
    maximumStep: si.seconds(0.25),
  })));
  assert.equal(withoutHistory.acceptedStates, undefined);

  const recorded = value(await integrateDormandPrince54({
    ...problem,
    recordAcceptedStates: true,
  }, settings({
    initialStep: si.seconds(0.1),
    maximumStep: si.seconds(0.25),
  })));
  assert.equal(recorded.acceptedStates.length, recorded.statistics.acceptedSteps + 1);
  assert.equal(recorded.acceptedStates[0].at.elapsed, 0);
  assert.equal(recorded.acceptedStates.at(-1).at.elapsed, 1);
  assert.equal(recorded.acceptedStates.at(-1).state[0], recorded.finalState[0]);
  for (let index = 0; index < recorded.acceptedStates.length; index += 1) {
    const sample = recorded.acceptedStates[index];
    assert.equal(Object.isFrozen(sample), true);
    assert.equal(Object.isFrozen(sample.at), true);
    assert.equal(Object.isFrozen(sample.state), true);
    close(sample.state[0], sample.at.elapsed, 1e-12);
    if (index > 0) {
      assert.ok(sample.at.elapsed > recorded.acceptedStates[index - 1].at.elapsed);
    }
  }
});

test("tightening component tolerances improves convergence for a harmonic oscillator", async () => {
  const system = {
    id: "harmonic-oscillator",
    version: "1.0.0",
    evaluate(_at, state) {
      return ok([state[1], -state[0]]);
    },
  };
  const integrate = (tol) => integrateDormandPrince54({
    initialState: [1, 0],
    startAt: instant(0),
    endAt: instant(2 * Math.PI),
    system,
  }, settings({
    absoluteTolerances: [tol, tol],
    relativeTolerance: tol,
    initialStep: si.seconds(0.5),
    maximumStep: si.seconds(0.5),
  }));

  const loose = value(await integrate(1e-5));
  const tight = value(await integrate(1e-11));
  const looseError = Math.hypot(loose.finalState[0] - 1, loose.finalState[1]);
  const tightError = Math.hypot(tight.finalState[0] - 1, tight.finalState[1]);
  assert.ok(tightError < looseError);
  assert.ok(tightError < 1e-9);
  assert.ok(tight.statistics.acceptedSteps >= loose.statistics.acceptedSteps);
});

test("adaptive controller rejects oversized steps and records the accepted/rejected work", async () => {
  const result = value(await integrateDormandPrince54({
    initialState: [1],
    startAt: instant(0),
    endAt: instant(0.2),
    system: scalarSystem((_time, y) => 100 * y),
    recordAcceptedStates: true,
  }, settings({
    absoluteTolerances: [1e-12],
    relativeTolerance: 1e-12,
    initialStep: si.seconds(0.2),
    minimumStep: si.seconds(1e-9),
    maximumStep: si.seconds(0.2),
  })));

  assert.ok(result.statistics.rejectedSteps > 0);
  assert.ok(result.statistics.maximumObservedErrorNorm > 1);
  assert.equal(result.acceptedStates.length, result.statistics.acceptedSteps + 1);
  close(result.finalState[0], Math.exp(20), 5e-3);
});

test("event detection brackets the earliest root and returns a resumable checkpoint", async () => {
  const event = {
    id: "halfway",
    direction: 1,
    terminal: false,
    evaluate(_at, state) {
      return state[0] - 0.5;
    },
  };
  const system = scalarSystem(() => 1);
  const stopped = value(await integrateDormandPrince54({
    initialState: [0],
    startAt: instant(0),
    endAt: instant(1),
    system,
    events: [event],
    recordAcceptedStates: true,
  }, settings({
    initialStep: si.seconds(1),
    maximumStep: si.seconds(1),
    eventTimeTolerance: si.seconds(1e-11),
  })));

  assert.equal(stopped.status, "event");
  assert.equal(stopped.detectedEvent.id, "halfway");
  assert.equal(stopped.detectedEvent.terminal, false);
  assert.equal(stopped.detectedEvent.direction, 1);
  close(stopped.finalAt.elapsed, 0.5, 2e-10);
  close(stopped.finalState[0], 0.5, 2e-10);
  assert.ok(stopped.detectedEvent.rootIterations > 0);
  assert.equal(stopped.acceptedStates.length, stopped.statistics.acceptedSteps + 1);
  assert.equal(stopped.acceptedStates.at(-1).at.elapsed, stopped.finalAt.elapsed);
  assert.deepEqual(stopped.acceptedStates.at(-1).state, stopped.finalState);
  assert.ok(stopped.acceptedStates.every((sample, index, samples) =>
    index === 0 || sample.at.elapsed > samples[index - 1].at.elapsed));

  const resumed = value(await resumeDormandPrince54({
    checkpoint: stopped.checkpoint,
    endAt: instant(1),
    system,
    events: [event],
  }, settings({
    initialStep: si.seconds(1),
    maximumStep: si.seconds(1),
    eventTimeTolerance: si.seconds(1e-11),
  })));
  assert.equal(resumed.status, "completed");
  close(resumed.finalAt.elapsed, 1, 0);
  close(resumed.finalState[0], 1, 2e-10);
});

test("multiple events in one accepted step return the earliest event deterministically", async () => {
  const events = [
    { id: "later", direction: 1, terminal: false, evaluate: (_at, state) => state[0] - 0.75 },
    { id: "earlier", direction: 1, terminal: true, evaluate: (_at, state) => state[0] - 0.25 },
  ];
  const result = value(await integrateDormandPrince54({
    initialState: [0],
    startAt: instant(0),
    endAt: instant(1),
    system: scalarSystem(() => 1),
    events,
  }, settings({
    initialStep: si.seconds(1),
    maximumStep: si.seconds(1),
  })));

  assert.equal(result.status, "event");
  assert.equal(result.detectedEvent.id, "earlier");
  assert.equal(result.detectedEvent.terminal, true);
  close(result.finalAt.elapsed, 0.25, 2e-9);
});

test("event crossing direction filters the opposite sign crossing", async () => {
  const descending = {
    id: "descending",
    direction: -1,
    terminal: true,
    evaluate(_at, state) {
      return state[0] - 0.5;
    },
  };
  const result = value(await integrateDormandPrince54({
    initialState: [1],
    startAt: instant(0),
    endAt: instant(1),
    system: scalarSystem(() => -1),
    events: [descending],
  }, settings({
    initialStep: si.seconds(1),
    maximumStep: si.seconds(1),
  })));
  assert.equal(result.status, "event");
  assert.equal(result.detectedEvent.direction, -1);
  close(result.finalAt.elapsed, 0.5, 2e-9);
});

test("checkpoint resume is deterministic and rejects changed numerical settings", async () => {
  const problem = {
    initialState: [1],
    startAt: instant(0),
    endAt: instant(1),
    system: scalarSystem((_time, y) => y),
  };
  const runA = value(await integrateDormandPrince54(problem, settings()));
  const runB = value(await integrateDormandPrince54(problem, settings()));
  assert.deepEqual(runA.finalState, runB.finalState);
  assert.deepEqual(runA.statistics, runB.statistics);
  assert.deepEqual(runA.checkpoint, runB.checkpoint);

  const partial = value(await integrateDormandPrince54({
    ...problem,
    endAt: instant(0.4),
    recordAcceptedStates: true,
  }, settings()));
  const serialized = JSON.parse(JSON.stringify(partial.checkpoint));
  const restarted = value(await resumeDormandPrince54({
    checkpoint: serialized,
    endAt: instant(1),
    system: problem.system,
    recordAcceptedStates: true,
  }, settings()));
  close(restarted.finalState[0], runA.finalState[0], 1e-9);
  assert.equal(restarted.acceptedStates[0].at.elapsed, partial.checkpoint.at.elapsed);
  assert.equal(restarted.acceptedStates.at(-1).at.elapsed, 1);
  assert.equal(
    restarted.acceptedStates.length,
    restarted.statistics.acceptedSteps - partial.statistics.acceptedSteps + 1,
  );

  const incompatible = await resumeDormandPrince54({
    checkpoint: partial.checkpoint,
    endAt: instant(1),
    system: problem.system,
  }, settings({ relativeTolerance: 1e-8 }));
  assert.equal(incompatible.ok, false);
  assert.equal(incompatible.error.code, "integration.failed");
});

test("a caller may reset state at an event and explicitly create a restart checkpoint", async () => {
  const event = {
    id: "impact",
    direction: 1,
    terminal: false,
    evaluate(_at, state) {
      return state[0] - 0.5;
    },
  };
  const stopped = value(await integrateDormandPrince54({
    initialState: [0],
    startAt: instant(0),
    endAt: instant(1),
    system: scalarSystem(() => 1),
    events: [event],
  }, settings({
    initialStep: si.seconds(1),
    maximumStep: si.seconds(1),
  })));

  const reset = value(createDormandPrince54Checkpoint({
    at: stopped.finalAt,
    state: [0],
    systemId: "scalar-ode",
    systemVersion: "1.0.0",
    nextStepSeconds: stopped.checkpoint.nextStepSeconds,
    acceptedSteps: stopped.checkpoint.acceptedSteps,
    rejectedSteps: stopped.checkpoint.rejectedSteps,
    derivativeEvaluations: stopped.checkpoint.derivativeEvaluations,
  }, settings({
    initialStep: si.seconds(1),
    maximumStep: si.seconds(1),
  })));
  const continued = value(await resumeDormandPrince54({
    checkpoint: reset,
    endAt: instant(1),
    system: scalarSystem(() => 1),
  }, settings({
    initialStep: si.seconds(1),
    maximumStep: si.seconds(1),
  })));
  close(continued.finalState[0], 0.5, 2e-9);
});

test("invalid settings, malformed derivatives, and backwards intervals fail closed", async () => {
  const invalidSettings = await integrateDormandPrince54({
    initialState: [1],
    startAt: instant(0),
    endAt: instant(1),
    system: scalarSystem((_time, y) => y),
  }, settings({ absoluteTolerances: [0] }));
  assert.equal(invalidSettings.ok, false);

  const invalidDerivative = await integrateDormandPrince54({
    initialState: [1],
    startAt: instant(0),
    endAt: instant(1),
    system: { id: "malformed-derivative", version: "1", evaluate: () => ok([1, 2]) },
  }, settings());
  assert.equal(invalidDerivative.ok, false);
  assert.equal(invalidDerivative.error.code, "integration.failed");

  const backwards = await integrateDormandPrince54({
    initialState: [1],
    startAt: instant(1),
    endAt: instant(0),
    system: scalarSystem((_time, y) => y),
  }, settings());
  assert.equal(backwards.ok, false);
});


test("checkpoint refuses a differential-equation version change", async () => {
  const originalSystem = scalarSystem((_time, y) => y, "vehicle-translational-model", "1.2.0");
  const partial = value(await integrateDormandPrince54({
    initialState: [1],
    startAt: instant(0),
    endAt: instant(0.2),
    system: originalSystem,
  }, settings()));
  const changedSystem = scalarSystem((_time, y) => y * 1.01, "vehicle-translational-model", "1.2.1");
  const result = await resumeDormandPrince54({
    checkpoint: partial.checkpoint,
    endAt: instant(1),
    system: changedSystem,
  }, settings());
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "integration.failed");
});

test("zero-duration restart returns the checkpoint without evaluating the derivative", async () => {
  const zeroTimeSystem = {
    id: "zero-time",
    version: "1",
    evaluate: () => { throw new Error("should not execute"); },
  };
  const checkpoint = value(createDormandPrince54Checkpoint({
    at: instant(0.5),
    state: [4],
    systemId: zeroTimeSystem.id,
    systemVersion: zeroTimeSystem.version,
  }, settings()));
  const result = value(await resumeDormandPrince54({
    checkpoint,
    endAt: instant(0.5),
    system: zeroTimeSystem,
    recordAcceptedStates: true,
  }, settings()));
  assert.equal(result.status, "completed");
  close(result.finalState[0], 4, 0);
  assert.equal(result.statistics.derivativeEvaluations, 0);
  assert.equal(result.acceptedStates.length, 1);
  assert.equal(result.acceptedStates[0].at.elapsed, 0.5);
  assert.deepEqual(result.acceptedStates[0].state, [4]);
});
