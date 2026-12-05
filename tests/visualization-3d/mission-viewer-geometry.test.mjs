import assert from "node:assert/strict";
import test from "node:test";

import { buildMissionSceneGeometry } from "../../web/mission-viewer-geometry.js";

function input(overrides = {}) {
  return {
    segments: [[
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      { x: 10, y: 10, z: 0 },
    ]],
    currentPosition: { x: 10, y: 10, z: 0 },
    bodyAxes: [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0, z: 1 },
    ],
    width: 400,
    height: 300,
    yaw: 0,
    pitch: Math.PI / 4,
    zoom: 1,
    ...overrides,
  };
}

test("orthographic scene projection preserves positive right-handed frame-axis directions", () => {
  const geometry = buildMissionSceneGeometry(input());

  assert.equal(geometry.axes.length, 3);
  assert.ok(geometry.axes[0].to.x > geometry.origin.x, "+X projects right");
  assert.ok(geometry.axes[1].to.y < geometry.origin.y, "+Y projects upward");
  assert.ok(geometry.axes[2].to.y > geometry.origin.y, "+Z projects downward at positive pitch");
  assert.equal(geometry.trajectorySegments[0].length, 3);
  assert.equal(geometry.current.x, geometry.trajectorySegments[0][2].x);
  assert.equal(geometry.current.y, geometry.trajectorySegments[0][2].y);
  assert.equal(geometry.bodyAxes.length, 3);
  assert.equal(geometry.bodyAxes[0].label, "xᵦ");
  assert.equal(geometry.bodyAxes[1].label, "yᵦ");
  assert.equal(geometry.bodyAxes[2].label, "zᵦ");
  assert.equal(geometry.viewRadiusMeters, 10);
});

test("zoom changes only the presentation scale and repeated projection is deterministic", () => {
  const original = buildMissionSceneGeometry(input());
  const repeated = buildMissionSceneGeometry(input());
  const zoomed = buildMissionSceneGeometry(input({ zoom: 2 }));

  assert.deepEqual(repeated, original);
  const originalDistance = original.axes[0].to.x - original.origin.x;
  const zoomedDistance = zoomed.axes[0].to.x - zoomed.origin.x;
  assert.ok(Math.abs(zoomedDistance - originalDistance * 2) <= 1e-12);
  assert.equal(original.trajectorySegments[0][2].x, repeated.trajectorySegments[0][2].x);
  assert.equal(Object.isFrozen(original), true);
  assert.equal(Object.isFrozen(original.axes), true);
  assert.equal(Object.isFrozen(original.trajectorySegments[0]), true);
});

test("separate trajectory segments remain separate rather than bridging missing samples", () => {
  const geometry = buildMissionSceneGeometry(input({
    segments: [
      [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }],
      [{ x: 4, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }],
    ],
    currentPosition: { x: 5, y: 0, z: 0 },
  }));

  assert.deepEqual(geometry.trajectorySegments.map((segment) => segment.length), [2, 2]);
});

test("a sample without a vehicle pose still produces frame axes but no current marker", () => {
  const geometry = buildMissionSceneGeometry(input({
    currentPosition: null,
    bodyAxes: null,
  }));

  assert.equal(geometry.current, null);
  assert.equal(geometry.bodyAxes.length, 0);
  assert.equal(geometry.axes.length, 3);
});

test("invalid coordinates, sparse samples, non-unit body axes and invalid camera settings fail explicitly", () => {
  assert.throws(() => buildMissionSceneGeometry(input({
    segments: [[{ x: Number.NaN, y: 0, z: 0 }]],
  })), /finite coordinates/);

  const sparse = [];
  sparse.length = 2;
  sparse[1] = { x: 0, y: 0, z: 0 };
  assert.throws(() => buildMissionSceneGeometry(input({ segments: [sparse] })), /sparse/);

  assert.throws(() => buildMissionSceneGeometry(input({
    bodyAxes: [{ x: 2, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }],
  })), /unit vectors/);

  assert.throws(() => buildMissionSceneGeometry(input({ width: 0 })), /supported bounds/);
  assert.throws(() => buildMissionSceneGeometry(input({ zoom: 21 })), /supported bounds/);
});
