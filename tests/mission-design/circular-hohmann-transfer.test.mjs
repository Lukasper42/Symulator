import assert from "node:assert/strict";
import test from "node:test";

import { PHYSICAL_CONSTANTS, identifier, si } from "../../dist/foundation/index.js";
import {
  CIRCULAR_HOHMANN_TRANSFER_MODEL_VERSION,
  computeCircularHohmannTransfer,
} from "../../dist/mission-design/index.js";

const earthMu = PHYSICAL_CONSTANTS.earth.standardGravitationalParameter;
const source = Object.freeze({
  id: "earth-gravitational-parameter",
  version: "test-reference-v1",
  uri: "urn:symulator:test:earth-gravitational-parameter",
});

function request(
  initialRadius = 7_000_000,
  targetRadius = 42_164_000,
  overrides = {},
) {
  return {
    primaryBody: identifier("earth"),
    inertialFrame: identifier("earth-centred-inertial-test-frame"),
    gravitationalParameter: earthMu,
    gravitationalParameterSource: source,
    initialCircularOrbitRadius: si.meters(initialRadius),
    targetCircularOrbitRadius: si.meters(targetRadius),
    ...overrides,
  };
}

function nextPositiveFloat64(value) {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value);
  view.setBigUint64(0, view.getBigUint64(0) + 1n);
  return view.getFloat64(0);
}

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function close(actual, expected, tolerance) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    "Expected " + actual + " to be within " + tolerance + " of " + expected,
  );
}

test("Earth LEO-to-GEO Hohmann transfer matches independent closed-form reference values", () => {
  const plan = value(computeCircularHohmannTransfer(request()));
  assert.equal(plan.modelVersion, CIRCULAR_HOHMANN_TRANSFER_MODEL_VERSION);
  assert.equal(plan.primaryBody, "earth");
  assert.equal(plan.inertialFrame, "earth-centred-inertial-test-frame");
  assert.equal(plan.direction, "outward");
  assert.equal(plan.assumptions.orbitGeometry, "coplanar-circular");
  assert.equal(plan.assumptions.maneuver, "two-instantaneous-tangential-impulses");
  assert.equal(plan.assumptions.uncertainty, "not-propagated");
  assert.deepEqual(plan.gravitationalParameterSource, source);

  close(plan.transferSemiMajorAxis, 24_582_000, 0);
  close(plan.initialCircularSpeed, 7_546.053290107542, 1e-9);
  close(plan.departureTransferSpeed, 9_882.849072493746, 1e-9);
  close(plan.targetCircularSpeed, 3_074.6662841276843, 1e-9);
  close(plan.arrivalTransferSpeed, 1_640.734833209758, 1e-9);
  close(plan.departureDeltaV, 2_336.7957823862034, 1e-8);
  close(plan.arrivalDeltaV, 1_433.9314509179262, 1e-8);
  close(plan.totalDeltaVMagnitude, 3_770.7272333041296, 1e-8);
  close(plan.transferTime, 19_178.15420570903, 1e-8);

  const mu = Number(earthMu);
  const r1 = Number(plan.initialCircularOrbitRadius);
  const r2 = Number(plan.targetCircularOrbitRadius);
  const a = Number(plan.transferSemiMajorAxis);
  const departureEnergy =
    Number(plan.departureTransferSpeed) ** 2 / 2 - mu / r1;
  const arrivalEnergy =
    Number(plan.arrivalTransferSpeed) ** 2 / 2 - mu / r2;
  const referenceEnergy = -mu / (2 * a);
  close(departureEnergy, referenceEnergy, Math.abs(referenceEnergy) * 1e-12);
  close(arrivalEnergy, referenceEnergy, Math.abs(referenceEnergy) * 1e-12);

  const departureAngularMomentum = r1 * Number(plan.departureTransferSpeed);
  const arrivalAngularMomentum = r2 * Number(plan.arrivalTransferSpeed);
  close(
    departureAngularMomentum,
    arrivalAngularMomentum,
    departureAngularMomentum * 1e-12,
  );
});

test("inward transfer has retrograde signed impulses and reverses the outward burn magnitudes", () => {
  const outward = value(computeCircularHohmannTransfer(request()));
  const inward = value(computeCircularHohmannTransfer(request(42_164_000, 7_000_000)));

  assert.equal(inward.direction, "inward");
  assert.ok(Number(inward.departureDeltaV) < 0);
  assert.ok(Number(inward.arrivalDeltaV) < 0);
  close(
    Math.abs(Number(inward.departureDeltaV)),
    Number(outward.arrivalDeltaV),
    1e-8,
  );
  close(
    Math.abs(Number(inward.arrivalDeltaV)),
    Number(outward.departureDeltaV),
    1e-8,
  );
  close(inward.totalDeltaVMagnitude, outward.totalDeltaVMagnitude, 1e-8);
  close(inward.transferTime, outward.transferTime, 1e-8);
});

test("uniform radius scaling obeys delta-v and transfer-time dimensional scaling", () => {
  const baseline = value(computeCircularHohmannTransfer(request()));
  const scaled = value(computeCircularHohmannTransfer(request(28_000_000, 168_656_000)));

  close(
    Number(scaled.totalDeltaVMagnitude) / Number(baseline.totalDeltaVMagnitude),
    0.5,
    1e-14,
  );
  close(
    Number(scaled.transferTime) / Number(baseline.transferTime),
    8,
    1e-12,
  );
});

test("near-equal circular radii retain representable impulses despite rounded transfer speeds", () => {
  const initialRadius = 7_000_000;
  const targetRadius = nextPositiveFloat64(nextPositiveFloat64(initialRadius));
  const outward = value(computeCircularHohmannTransfer(request(initialRadius, targetRadius)));
  const inward = value(computeCircularHohmannTransfer(request(targetRadius, initialRadius)));

  assert.ok(targetRadius > initialRadius);
  assert.ok(outward.transferSemiMajorAxis > initialRadius);
  assert.ok(outward.transferSemiMajorAxis < targetRadius);
  // The absolute transfer speed rounds to the same Float64 value as the
  // circular speed, but the analytically rationalized impulse remains nonzero.
  assert.equal(outward.departureTransferSpeed, outward.initialCircularSpeed);
  assert.ok(Number(outward.departureDeltaV) > 0);
  assert.ok(Number(outward.arrivalDeltaV) > 0);
  assert.ok(Number(outward.totalDeltaVMagnitude) > 0);

  const semiMajorAxis = initialRadius / 2 + targetRadius / 2;
  const relativeRadiusDifference =
    (targetRadius - initialRadius) / semiMajorAxis / 2;
  const expectedDeparture =
    Math.sqrt(Number(earthMu) / initialRadius) *
    relativeRadiusDifference /
    (Math.sqrt(targetRadius / semiMajorAxis) + 1);
  const expectedArrival =
    Math.sqrt(Number(earthMu) / targetRadius) *
    relativeRadiusDifference /
    (Math.sqrt(initialRadius / semiMajorAxis) + 1);
  close(Number(outward.departureDeltaV), expectedDeparture, Math.abs(expectedDeparture) * 1e-14);
  close(Number(outward.arrivalDeltaV), expectedArrival, Math.abs(expectedArrival) * 1e-14);

  assert.equal(inward.direction, "inward");
  assert.ok(Number(inward.departureDeltaV) < 0);
  assert.ok(Number(inward.arrivalDeltaV) < 0);
  close(Math.abs(Number(inward.departureDeltaV)), Number(outward.arrivalDeltaV), 1e-25);
  close(Math.abs(Number(inward.arrivalDeltaV)), Number(outward.departureDeltaV), 1e-25);
});

test("identical inputs are deterministic and the returned plan is immutable", () => {
  const first = value(computeCircularHohmannTransfer(request()));
  const second = value(computeCircularHohmannTransfer(request()));
  assert.deepEqual(first, second);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first.gravitationalParameterSource));
  assert.ok(Object.isFrozen(first.assumptions));
});

test("validated primary-body and inertial-frame identities are read exactly once", () => {
  const candidate = request();
  const expectedPrimaryBody = identifier("earth");
  const expectedInertialFrame = identifier("earth-centred-inertial-test-frame");
  let primaryBodyReads = 0;
  let inertialFrameReads = 0;

  Object.defineProperty(candidate, "primaryBody", {
    configurable: true,
    enumerable: true,
    get() {
      primaryBodyReads += 1;
      if (primaryBodyReads > 1) throw new Error("primaryBody was read more than once");
      return expectedPrimaryBody;
    },
  });
  Object.defineProperty(candidate, "inertialFrame", {
    configurable: true,
    enumerable: true,
    get() {
      inertialFrameReads += 1;
      if (inertialFrameReads > 1) throw new Error("inertialFrame was read more than once");
      return expectedInertialFrame;
    },
  });

  const plan = value(computeCircularHohmannTransfer(candidate));
  assert.equal(plan.primaryBody, expectedPrimaryBody);
  assert.equal(plan.inertialFrame, expectedInertialFrame);
  assert.equal(primaryBodyReads, 1);
  assert.equal(inertialFrameReads, 1);
});

test("invalid identities, provenance, radii, and gravitational parameters are rejected", () => {
  const cases = [
    request(7_000_000, 7_000_000),
    request(0, 42_164_000),
    request(7_000_000, -1),
    request(7_000_000, 42_164_000, { gravitationalParameter: si.cubicMetersPerSecondSquared(0) }),
    request(7_000_000, 42_164_000, { gravitationalParameter: si.cubicMetersPerSecondSquared(-1) }),
    request(7_000_000, 42_164_000, { primaryBody: "" }),
    request(7_000_000, 42_164_000, { inertialFrame: " " }),
    request(7_000_000, 42_164_000, { gravitationalParameterSource: { id: "mu", version: "", uri: "urn:test" } }),
    request(7_000_000, 42_164_000, { initialCircularOrbitRadius: Number.NaN }),
  ];

  for (const candidate of cases) {
    const result = computeCircularHohmannTransfer(candidate);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "validation.failed");
  }
});

test("derived Float64 overflow is reported instead of returning a non-finite plan", () => {
  const result = computeCircularHohmannTransfer({
    ...request(),
    gravitationalParameter: Number.MAX_VALUE,
    initialCircularOrbitRadius: 1e-310,
    targetCircularOrbitRadius: 2e-310,
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "validation.failed");
});

test("throwing request and provenance accessors return validation errors with the original cause", () => {
  const primaryBodyFailure = new Error("primary body accessor failure");
  const primaryCandidate = request();
  Object.defineProperty(primaryCandidate, "primaryBody", {
    configurable: true,
    enumerable: true,
    get() {
      throw primaryBodyFailure;
    },
  });

  const primaryResult = computeCircularHohmannTransfer(primaryCandidate);
  assert.equal(primaryResult.ok, false);
  assert.equal(primaryResult.error.code, "validation.failed");
  assert.equal(primaryResult.error.cause, primaryBodyFailure);

  const provenanceFailure = new Error("provenance version accessor failure");
  const provenance = {};
  Object.defineProperty(provenance, "version", {
    enumerable: true,
    get() {
      throw provenanceFailure;
    },
  });

  const provenanceResult = computeCircularHohmannTransfer(request(7_000_000, 42_164_000, {
    gravitationalParameterSource: provenance,
  }));
  assert.equal(provenanceResult.ok, false);
  assert.equal(provenanceResult.error.code, "validation.failed");
  assert.equal(provenanceResult.error.cause, provenanceFailure);

  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const proxyResult = computeCircularHohmannTransfer(revoked.proxy);
  assert.equal(proxyResult.ok, false);
  assert.equal(proxyResult.error.code, "validation.failed");
  assert.ok(proxyResult.error.cause instanceof TypeError);
});


test("large-radius transfer avoids intermediate speed-square underflow and time-ratio overflow", () => {
  const plan = value(computeCircularHohmannTransfer(request(1e100, 2e100, {
    gravitationalParameter: si.cubicMetersPerSecondSquared(1e-300),
  })));

  close(Number(plan.initialCircularSpeed), 1e-200, 1e-214);
  close(Number(plan.targetCircularSpeed), 7.071067811865475e-201, 1e-214);
  close(Number(plan.departureTransferSpeed), 1.1547005383792515e-200, 1e-214);
  close(Number(plan.arrivalTransferSpeed), 5.7735026918962574e-201, 1e-214);
  close(Number(plan.departureDeltaV), 1.5470053837925153e-201, 1e-215);
  close(Number(plan.arrivalDeltaV), 1.2975651199692176e-201, 1e-215);
  close(Number(plan.totalDeltaVMagnitude), 2.844570503761733e-201, 1e-215);
  close(Number(plan.transferTime), 5.771474235728389e300, 6e286);

  const unrepresentableTime = computeCircularHohmannTransfer(request(1e308, 1.5e308, {
    gravitationalParameter: si.cubicMetersPerSecondSquared(Number.MIN_VALUE),
  }));
  assert.equal(unrepresentableTime.ok, false);
  assert.equal(unrepresentableTime.error.code, "validation.failed");
});


test("sub-metre transfer avoids time-ratio overflow when the final period is finite", () => {
  const plan = value(computeCircularHohmannTransfer(request(0.05, 0.15, {
    gravitationalParameter: si.cubicMetersPerSecondSquared(Number.MIN_VALUE),
  })));

  close(Number(plan.transferSemiMajorAxis), 0.1, 1e-17);
  close(Number(plan.initialCircularSpeed), 9.940479322862118e-162, 1e-175);
  close(Number(plan.targetCircularSpeed), 5.739138412928352e-162, 1e-175);
  close(Number(plan.departureDeltaV), 2.2340717469873965e-162, 1e-175);
  close(Number(plan.arrivalDeltaV), 1.6809547229785143e-162, 1e-175);
  close(Number(plan.transferTime), 4.469485619209705e160, 5e146);
});
