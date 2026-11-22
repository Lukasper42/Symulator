import { err, ok } from "./result.js";
import type { DomainError } from "./errors.js";
import type { Result } from "./result.js";
import { si } from "./units.js";
import type { Seconds } from "./units.js";

/** The declared clock scale of a simulation epoch. */
export type TimeStandard = "UTC" | "TAI" | "TT" | "TDB";

/**
 * An explicit epoch label. UTC uses a trailing Z. TAI, TT, and TDB labels omit
 * a zone suffix because the declared time standard supplies the scale. No
 * conversion between time standards is performed by this module.
 */
export interface Epoch {
  readonly iso8601: string;
  readonly standard: TimeStandard;
}

/** An elapsed SI duration from an explicitly declared epoch. */
export interface TimeInstant {
  readonly epoch: Epoch;
  readonly elapsed: Seconds;
}

function timeError(code: "time.invalid-epoch" | "time.invalid-instant", message: string): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** Strictly validate a calendar timestamp without interpreting it as UTC/local machine time. */
export function isValidEpoch(epoch: Epoch): boolean {
  if (typeof epoch !== "object" || epoch === null) {
    return false;
  }
  if (!["UTC", "TAI", "TT", "TDB"].includes(epoch.standard)) {
    return false;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,18}))?(Z)?$/.exec(epoch.iso8601);
  if (match === null) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const hasZuluSuffix = match[8] === "Z";

  if (year < 1 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  if (epoch.standard === "UTC" && !hasZuluSuffix) {
    return false;
  }
  if (epoch.standard !== "UTC" && hasZuluSuffix) {
    return false;
  }

  const daysInMonth = [
    31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30,
    31, 31, 30, 31, 30, 31,
  ];
  return day >= 1 && day <= (daysInMonth[month - 1] ?? 0);
}

/** Construct an epoch after calendar and time-standard validation. */
export function createEpoch(
  iso8601: string,
  standard: TimeStandard,
): Result<Epoch, DomainError> {
  const epoch = Object.freeze({ iso8601, standard });
  if (!isValidEpoch(epoch)) {
    return err(timeError(
      "time.invalid-epoch",
      "Epoch must be a valid YYYY-MM-DDTHH:mm:ss timestamp: UTC requires Z; TAI, TT, and TDB omit a zone suffix. Leap seconds and scale conversion are not implemented.",
    ));
  }
  return ok(epoch);
}

/** Construct an elapsed-time instant from a valid epoch and finite non-negative SI seconds. */
export function createTimeInstant(
  epoch: Epoch,
  elapsedSeconds: number,
): Result<TimeInstant, DomainError> {
  if (!isValidEpoch(epoch)) {
    return err(timeError("time.invalid-epoch", "Cannot construct an instant from an invalid epoch."));
  }
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    return err(timeError("time.invalid-instant", "Elapsed time must be finite and non-negative SI seconds."));
  }
  return ok(Object.freeze({
    epoch: Object.freeze({ iso8601: epoch.iso8601, standard: epoch.standard }),
    elapsed: si.seconds(elapsedSeconds),
  }));
}

/** Structural identity only; this does not convert between time standards. */
export function sameEpoch(left: Epoch, right: Epoch): boolean {
  return (
    isValidEpoch(left) &&
    isValidEpoch(right) &&
    left.standard === right.standard &&
    left.iso8601 === right.iso8601
  );
}

/** Add a finite signed SI duration without changing the instant's epoch. */
export function addSeconds(
  instant: TimeInstant,
  duration: Seconds,
): Result<TimeInstant, DomainError> {
  if (!isValidEpoch(instant.epoch) || !Number.isFinite(instant.elapsed) || instant.elapsed < 0) {
    return err(timeError("time.invalid-instant", "Cannot advance an invalid time instant."));
  }
  if (!Number.isFinite(duration)) {
    return err(timeError("time.invalid-instant", "Time increment must be finite SI seconds."));
  }

  const elapsed = instant.elapsed + duration;
  if (!Number.isFinite(elapsed) || elapsed < 0) {
    return err(timeError("time.invalid-instant", "Time arithmetic must remain finite and cannot precede elapsed time zero."));
  }
  return ok(Object.freeze({
    epoch: Object.freeze({
      iso8601: instant.epoch.iso8601,
      standard: instant.epoch.standard,
    }),
    elapsed: si.seconds(elapsed),
  }));
}

/** Compare two instants only when their epoch labels and time standards match. */
export function compareTimeInstants(
  left: TimeInstant,
  right: TimeInstant,
): Result<-1 | 0 | 1, DomainError> {
  if (
    !isValidEpoch(left.epoch) ||
    !isValidEpoch(right.epoch) ||
    !Number.isFinite(left.elapsed) ||
    !Number.isFinite(right.elapsed) ||
    left.elapsed < 0 ||
    right.elapsed < 0
  ) {
    return err(timeError("time.invalid-instant", "Time comparison requires valid non-negative instants."));
  }
  if (!sameEpoch(left.epoch, right.epoch)) {
    return err(timeError("time.invalid-instant", "Time instants from different epochs or time standards cannot be compared without a conversion model."));
  }
  return ok(left.elapsed < right.elapsed ? -1 : left.elapsed > right.elapsed ? 1 : 0);
}

/** Return end minus start in SI seconds, requiring identical epoch labels. */
export function differenceSeconds(
  start: TimeInstant,
  end: TimeInstant,
): Result<Seconds, DomainError> {
  const comparison = compareTimeInstants(start, end);
  if (!comparison.ok) {
    return comparison;
  }
  return ok(si.seconds(end.elapsed - start.elapsed));
}
