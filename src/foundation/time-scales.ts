import { err, ok } from "./result.js";
import type { DomainError } from "./errors.js";
import type { Result } from "./result.js";
import {
  createEpoch,
  createTimeInstant,
  isPositiveLeapSecondDate,
  isValidEpoch,
  taiMinusUtcForDate,
} from "./time.js";
import type { Epoch, TimeInstant, TimeStandard } from "./time.js";

const SECONDS_PER_DAY = 86_400;
const UNIX_MJD = 40_587;
const TT_MINUS_TAI_SECONDS = 32.184;
const TDB_APPROXIMATION_UNCERTAINTY_SECONDS = 50e-6;

/**
 * Reproducibility metadata for built-in time-scale conversions.
 * The TDB approximation is geocentric, intended only for <=50 microsecond
 * applications over 1980-2100; high-precision work must inject SOFA/ERFA or
 * an ephemeris-derived implementation instead.
 */
export const TIME_SCALE_MODEL = Object.freeze({
  version: "symulator-time-scales-1",
  leapSecondTableVersion: "IERS Bulletin C 72 (2026-07-06)",
  leapSecondSource: "https://datacenter.iers.org/data/latestVersion/bulletinC.txt",
  leapSecondCoverageEndUtc: "2027-01-01T00:00:00Z",
  tdbModel: "SOFA simplified geocentric TDB-TT series: 0.001657 sin(g)",
  tdbModelSource: "SOFA Time Scale and Calendar Tools, section 4.3.4",
  tdbValidFrom: "1980-01-01",
  tdbValidThrough: "2100-12-31",
  tdbUncertaintySeconds: TDB_APPROXIMATION_UNCERTAINTY_SECONDS,
});

export interface TimeScaleConversion {
  readonly instant: TimeInstant;
  readonly sourceStandard: TimeStandard;
  readonly targetStandard: TimeStandard;
  readonly modelVersion: string;
  readonly uncertaintySeconds: number;
}

interface ParsedCalendar {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly fraction: number;
  readonly date: string;
  readonly standard: TimeStandard;
}

function error(code: DomainError["code"], message: string): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function daysFromCivil(year: number, month: number, day: number): number {
  const adjustedYear = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const adjustedMonth = month + (month > 2 ? -3 : 9);
  const dayOfYear = Math.floor((153 * adjustedMonth + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

function civilFromDays(daysSinceUnixEpoch: number): { year: number; month: number; day: number } {
  const z = daysSinceUnixEpoch + 719_468;
  const era = Math.floor(z / 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1_460) + Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) / 365,
  );
  let year = yearOfEra + era * 400;
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100));
  const monthPrime = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthPrime + 2) / 5) + 1;
  const month = monthPrime + (monthPrime < 10 ? 3 : -9);
  year += month <= 2 ? 1 : 0;
  return { year, month, day };
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function parseEpoch(epoch: Epoch): ParsedCalendar | undefined {
  if (!isValidEpoch(epoch)) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,18}))?(Z)?$/.exec(epoch.iso8601);
  if (match === null) return undefined;
  const fraction = match[7] === undefined ? 0 : Number("0." + match[7]);
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6]),
    fraction,
    date: match[1] + "-" + match[2] + "-" + match[3],
    standard: epoch.standard,
  };
}

function nominalSeconds(calendar: ParsedCalendar): number {
  return daysFromCivil(calendar.year, calendar.month, calendar.day) * SECONDS_PER_DAY +
    calendar.hour * 3_600 + calendar.minute * 60 + calendar.second + calendar.fraction;
}

function tdbMinusTtSeconds(ttUnixSeconds: number): number {
  const julianDateTt = 2_440_587.5 + ttUnixSeconds / SECONDS_PER_DAY;
  const meanAnomaly = 6.24 + 0.017_202 * (julianDateTt - 2_451_545);
  return 0.001_657 * Math.sin(meanAnomaly);
}

function supportedTdbDate(seconds: number): boolean {
  const day = Math.floor(seconds / SECONDS_PER_DAY);
  const { year, month, day: date } = civilFromDays(day);
  return (year > 1980 || (year === 1980 && month >= 1)) &&
    (year < 2101 || (year === 2100 && month <= 12 && date <= 31));
}

function epochToTaiSeconds(epoch: Epoch): Result<number, DomainError> {
  const calendar = parseEpoch(epoch);
  if (calendar === undefined) {
    return err(error("time.invalid-epoch", "Cannot convert an invalid epoch label."));
  }
  const nominal = nominalSeconds(calendar);

  if (epoch.standard === "UTC") {
    const offset = taiMinusUtcForDate(calendar.date);
    if (offset === undefined) {
      return err(error("time.invalid-instant", "UTC conversion is outside the versioned IERS leap-second table coverage."));
    }
    if (calendar.date === "2027-01-01" && nominal % SECONDS_PER_DAY !== 0) {
      return err(error("time.invalid-instant", "The leap-second table is confirmed only through 2027-01-01T00:00:00Z; refresh Bulletin C before later UTC conversions."));
    }
    return ok(nominal + offset);
  }

  if (epoch.standard === "TAI") return ok(nominal);
  if (epoch.standard === "TT") return ok(nominal - TT_MINUS_TAI_SECONDS);

  if (!supportedTdbDate(nominal)) {
    return err(error("time.invalid-instant", "The built-in TDB approximation is supported only from 1980-01-01 through 2100-12-31."));
  }
  let tt = nominal;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    tt = nominal - tdbMinusTtSeconds(tt);
  }
  return ok(tt - TT_MINUS_TAI_SECONDS);
}

function formatLinearEpoch(seconds: number, standard: "TAI" | "TT" | "TDB"): Result<Epoch, DomainError> {
  if (!Number.isFinite(seconds)) {
    return err(error("time.invalid-instant", "Time-scale conversion produced a non-finite timestamp."));
  }
  let whole = Math.floor(seconds);
  let nanos = Math.round((seconds - whole) * 1e9);
  if (nanos >= 1e9) {
    whole += 1;
    nanos = 0;
  }
  const days = Math.floor(whole / SECONDS_PER_DAY);
  const withinDay = whole - days * SECONDS_PER_DAY;
  const { year, month, day } = civilFromDays(days);
  if (year < 1 || year > 9999) {
    return err(error("time.invalid-instant", "Converted calendar year is outside the supported four-digit ISO range."));
  }
  const hour = Math.floor(withinDay / 3_600);
  const minute = Math.floor((withinDay - hour * 3_600) / 60);
  const second = withinDay - hour * 3_600 - minute * 60;
  const fraction = nanos === 0 ? "" : "." + String(nanos).padStart(9, "0").replace(/0+$/, "");
  return createEpoch(
    pad(year, 4) + "-" + pad(month) + "-" + pad(day) + "T" +
      pad(hour) + ":" + pad(minute) + ":" + pad(second) + fraction,
    standard,
  );
}

function taiSecondsToUtcEpoch(taiSeconds: number): Result<Epoch, DomainError> {
  if (!Number.isFinite(taiSeconds)) {
    return err(error("time.invalid-instant", "TAI instant must be finite."));
  }
  let day = Math.floor((taiSeconds - 37) / SECONDS_PER_DAY);
  for (let adjustment = 0; adjustment < 8; adjustment += 1) {
    const date = civilFromDays(day);
    const dateKey = pad(date.year, 4) + "-" + pad(date.month) + "-" + pad(date.day);
    const offset = taiMinusUtcForDate(dateKey);
    if (offset === undefined) break;
    const start = day * SECONDS_PER_DAY + offset;
    const next = civilFromDays(day + 1);
    const nextKey = pad(next.year, 4) + "-" + pad(next.month) + "-" + pad(next.day);
    const nextOffset = taiMinusUtcForDate(nextKey);
    if (nextOffset === undefined) break;
    const end = (day + 1) * SECONDS_PER_DAY + nextOffset;
    if (taiSeconds >= start && taiSeconds < end) {
      const withinDay = taiSeconds - start;
      if (withinDay >= SECONDS_PER_DAY) {
        const leapFraction = withinDay - SECONDS_PER_DAY;
        const leapNanos = Math.round(leapFraction * 1e9);
        const fraction = leapNanos === 0 ? "" : "." + String(leapNanos).padStart(9, "0").replace(/0+$/, "");
        return createEpoch(dateKey + "T23:59:60" + fraction + "Z", "UTC");
      }
      const linear = formatLinearEpoch(day * SECONDS_PER_DAY + withinDay, "TAI");
      if (!linear.ok) return linear;
      return createEpoch(linear.value.iso8601 + "Z", "UTC");
    }
    day += taiSeconds < start ? -1 : 1;
  }
  return err(error("time.invalid-instant", "TAI instant is outside the published UTC leap-second table coverage."));
}

function absoluteTaiSeconds(instant: TimeInstant): Result<number, DomainError> {
  if (
    !isValidEpoch(instant.epoch) ||
    !Number.isFinite(instant.elapsed) ||
    instant.elapsed < 0
  ) {
    return err(error("time.invalid-instant", "Time conversion requires a valid epoch and finite non-negative elapsed SI seconds."));
  }
  const epochTai = epochToTaiSeconds(instant.epoch);
  if (!epochTai.ok) return epochTai;
  const absolute = epochTai.value + instant.elapsed;
  if (!Number.isFinite(absolute)) {
    return err(error("time.invalid-instant", "Elapsed-time addition overflowed."));
  }
  return ok(absolute);
}

/**
 * Convert an instant by preserving its physical instant and returning a new
 * target-scale epoch with zero elapsed duration. UTC is bounded by the IERS
 * leap-second table. TDB uses an explicitly low-precision geocentric model.
 */
export function convertTimeInstant(
  instant: TimeInstant,
  targetStandard: TimeStandard,
): Result<TimeScaleConversion, DomainError> {
  if (!["UTC", "TAI", "TT", "TDB"].includes(targetStandard)) {
    return err(error("time.invalid-instant", "Target time standard is unsupported."));
  }
  const tai = absoluteTaiSeconds(instant);
  if (!tai.ok) return tai;

  let targetEpoch: Result<Epoch, DomainError>;
  if (targetStandard === "UTC") {
    targetEpoch = taiSecondsToUtcEpoch(tai.value);
  } else if (targetStandard === "TAI") {
    targetEpoch = formatLinearEpoch(tai.value, "TAI");
  } else if (targetStandard === "TT") {
    targetEpoch = formatLinearEpoch(tai.value + TT_MINUS_TAI_SECONDS, "TT");
  } else {
    const tt = tai.value + TT_MINUS_TAI_SECONDS;
    if (!supportedTdbDate(tt)) {
      return err(error("time.invalid-instant", "The built-in TDB approximation is supported only from 1980-01-01 through 2100-12-31."));
    }
    targetEpoch = formatLinearEpoch(tt + tdbMinusTtSeconds(tt), "TDB");
  }
  if (!targetEpoch.ok) return targetEpoch;
  const convertedInstant = createTimeInstant(targetEpoch.value, 0);
  if (!convertedInstant.ok) return convertedInstant;

  const usesTdb = instant.epoch.standard === "TDB" || targetStandard === "TDB";
  return ok(Object.freeze({
    instant: convertedInstant.value,
    sourceStandard: instant.epoch.standard,
    targetStandard,
    modelVersion: TIME_SCALE_MODEL.version,
    uncertaintySeconds: usesTdb ? TDB_APPROXIMATION_UNCERTAINTY_SECONDS : 0,
  }));
}

/** Convert any supported instant to IERS quasi-MJD on the UTC day grid. */
export function toModifiedJulianDateUtc(instant: TimeInstant): Result<number, DomainError> {
  const converted = convertTimeInstant(instant, "UTC");
  if (!converted.ok) return converted;
  const calendar = parseEpoch(converted.value.instant.epoch);
  if (calendar === undefined) {
    return err(error("time.invalid-instant", "Could not decode converted UTC epoch."));
  }
  const day = daysFromCivil(calendar.year, calendar.month, calendar.day);
  const secondsOfDay = calendar.hour * 3_600 + calendar.minute * 60 +
    calendar.second + calendar.fraction;
  const dayLength = isPositiveLeapSecondDate(calendar.date) ? 86_401 : SECONDS_PER_DAY;
  return ok(UNIX_MJD + day + secondsOfDay / dayLength);
}
