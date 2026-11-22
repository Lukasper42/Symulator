import assert from "node:assert/strict";
import test from "node:test";
import { createEpoch, createTimeInstant, identifier, si } from "../../dist/foundation/index.js";
import { analyzeTrajectory, compareTrajectories } from "../../dist/trajectory-analysis/index.js";

const epoch = createEpoch("2026-01-01T00:00:00Z", "UTC").value;
const at = (elapsed) => createTimeInstant(epoch, elapsed).value;
const reference = { primaryBody: identifier("earth"), inertialFrame: identifier("earth-inertial"), referenceRadius: si.meters(100) };
const sample = (elapsed, altitude, vx = 3) => ({
  at: at(elapsed), positionInertial: { x: 100 + altitude, y: 0, z: 0 }, velocityInertial: { x: vx, y: 4, z: 0 },
});

test("computes altitude, speed extrema, duration and sampled path length", () => {
  const result = analyzeTrajectory([sample(0, 0), sample(1, 10), sample(2, 5)], reference);
  assert.equal(result.ok, true);
  assert.equal(result.value.durationSeconds, 2);
  assert.equal(result.value.pathLength, 15);
  assert.equal(result.value.initialAltitude, 0);
  assert.equal(result.value.finalAltitude, 5);
  assert.equal(result.value.maximumAltitude, 10);
  assert.equal(result.value.minimumAltitude, 0);
  assert.equal(result.value.apogeeAt.elapsed, 1);
  assert.equal(result.value.maximumSpeed, 5);
});

test("compares different sample grids using linear interpolation over the common interval", () => {
  const baseline = [sample(0, 0), sample(1, 10), sample(2, 20)];
  const offset = [sample(0.5, 7), sample(1.5, 17)];
  const result = compareTrajectories(baseline, offset, reference);
  assert.equal(result.ok, true);
  assert.equal(result.value.comparedSampleCount, 3);
  assert.equal(result.value.commonStartAt.elapsed, 0.5);
  assert.equal(result.value.commonEndAt.elapsed, 1.5);
  assert.equal(result.value.maximumPositionError, 2);
  assert.equal(result.value.rmsPositionError, 2);
  assert.equal(result.value.maximumVelocityError, 0);
});

test("rejects unordered, cross-epoch and non-overlapping trajectories", () => {
  assert.equal(analyzeTrajectory([sample(1, 1), sample(0, 0)], reference).ok, false);
  const otherAt = createTimeInstant(createEpoch("2026-01-02T00:00:00Z", "UTC").value, 1).value;
  const crossEpoch = [sample(0, 0), { ...sample(1, 1), at: otherAt }];
  assert.equal(analyzeTrajectory(crossEpoch, reference).ok, false);
  const noOverlap = compareTrajectories([sample(0, 0), sample(1, 1)], [sample(2, 2), sample(3, 3)], reference);
  assert.equal(noOverlap.ok, false);
});
