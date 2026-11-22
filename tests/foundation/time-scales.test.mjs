import assert from "node:assert/strict";
import test from "node:test";

import {
  convertTimeInstant,
  createEpoch,
  createTimeInstant,
  si,
  TIME_SCALE_MODEL,
  UTC_LEAP_SECOND_TABLE,
} from "../../dist/foundation/index.js";

function value(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
  return result.value;
}

function instant(epochText, standard, elapsed = 0) {
  return value(createTimeInstant(value(createEpoch(epochText, standard)), elapsed));
}

test("IERS leap-second table metadata is versioned and bounded", () => {
  assert.equal(UTC_LEAP_SECOND_TABLE.version, "IERS Bulletin C 72 (2026-07-06)");
  assert.equal(UTC_LEAP_SECOND_TABLE.transitions.at(-1)[1], 37);
  assert.equal(TIME_SCALE_MODEL.leapSecondCoverageEndUtc, "2027-01-01T00:00:00Z");
});

test("UTC, TAI, and TT conversions use the published 2017 offset", () => {
  const utc = instant("2026-01-01T00:00:00Z", "UTC");
  const tai = value(convertTimeInstant(utc, "TAI"));
  assert.equal(tai.instant.epoch.iso8601, "2026-01-01T00:00:37");
  assert.equal(tai.instant.epoch.standard, "TAI");
  assert.equal(tai.uncertaintySeconds, 0);

  const tt = value(convertTimeInstant(utc, "TT"));
  assert.equal(tt.instant.epoch.iso8601, "2026-01-01T00:01:09.184");
  const recovered = value(convertTimeInstant(tt.instant, "UTC"));
  assert.equal(recovered.instant.epoch.iso8601, "2026-01-01T00:00:00Z");
});

test("positive leap second is represented and reversibly converted", () => {
  const before = instant("2016-12-31T23:59:59Z", "UTC");
  const leap = instant("2016-12-31T23:59:60Z", "UTC");
  const midnight = instant("2017-01-01T00:00:00Z", "UTC");

  assert.equal(value(convertTimeInstant(before, "TAI")).instant.epoch.iso8601, "2017-01-01T00:00:35");
  assert.equal(value(convertTimeInstant(leap, "TAI")).instant.epoch.iso8601, "2017-01-01T00:00:36");
  assert.equal(value(convertTimeInstant(midnight, "TAI")).instant.epoch.iso8601, "2017-01-01T00:00:37");

  const oneSecondAfter = value(convertTimeInstant(leap, "TAI"));
  const backToUtc = value(convertTimeInstant(oneSecondAfter.instant, "UTC"));
  assert.equal(backToUtc.instant.epoch.iso8601, "2016-12-31T23:59:60Z");
});

test("elapsed SI seconds cross a leap second without collapsing UTC time", () => {
  const before = instant("2016-12-31T23:59:59Z", "UTC");
  const afterOne = value(convertTimeInstant({ ...before, elapsed: si.seconds(1) }, "UTC"));
  const afterTwo = value(convertTimeInstant({ ...before, elapsed: si.seconds(2) }, "UTC"));
  assert.equal(afterOne.instant.epoch.iso8601, "2016-12-31T23:59:60Z");
  assert.equal(afterTwo.instant.epoch.iso8601, "2017-01-01T00:00:00Z");
});

test("time conversion refuses dates outside versioned UTC and TDB coverage", () => {
  const postCoverage = instant("2027-01-02T00:00:00Z", "UTC");
  assert.equal(convertTimeInstant(postCoverage, "TAI").ok, false);

  const preLeapEra = instant("1971-12-31T23:59:59Z", "UTC");
  assert.equal(convertTimeInstant(preLeapEra, "TAI").ok, false);

  const outsideTdb = instant("2101-01-01T00:00:00", "TT");
  assert.equal(convertTimeInstant(outsideTdb, "TDB").ok, false);
  assert.equal(createEpoch("2016-12-30T23:59:60Z", "UTC").ok, false);
  assert.equal(createEpoch("2016-12-31T23:58:60Z", "UTC").ok, false);
});

test("TDB geocentric approximation is explicitly bounded and round-trips", () => {
  const tt = instant("2026-06-01T00:00:00", "TT");
  const tdb = value(convertTimeInstant(tt, "TDB"));
  assert.equal(tdb.modelVersion, TIME_SCALE_MODEL.version);
  assert.equal(tdb.uncertaintySeconds, 50e-6);
  const roundTrip = value(convertTimeInstant(tdb.instant, "TT"));
  const recovered = value(convertTimeInstant(roundTrip.instant, "TAI"));
  const originalTai = value(convertTimeInstant(tt, "TAI"));
  const originalNominal = Date.parse(originalTai.instant.epoch.iso8601 + "Z") / 1000;
  const recoveredNominal = Date.parse(recovered.instant.epoch.iso8601 + "Z") / 1000;
  assert.ok(Math.abs(recoveredNominal - originalNominal) <= 0.000001);
});
