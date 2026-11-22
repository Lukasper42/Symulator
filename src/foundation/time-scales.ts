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
}

interface SplitSeconds {
  readonly day: number;
  readonly second: number;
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

function normalize(day: number, second: number): SplitSeconds {
  const wholeDays = Math.floor(second / SECONDS_PER_DAY);
  return Object.freeze({
    day: day + wholeDays,
    second: second - wholeDays * SECONDS_PER_DAY,
  });
}

function addSplit(left: SplitSeconds, seconds: number): SplitSeconds {
  return normalize(left.day, left.second + seconds);
}

function compareSplit(left: SplitSeconds, right: SplitSeconds): -1 | 0 | 1 {
  if (left.day !== right.day) return left.day < right.day ? -1 : 1;
  return left.second < right.second ? -1 : left.second > right.second ? 1 : 0;
}

function parseEpoch(epoch: Epoch): ParsedCalendar | undefined {
  if (!isValidEpoch(epoch)) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,18}))?(Z)?$/.exec(epoch.iso8601);
  if (match === null) return undefined;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6]),
    fraction: match[7] === undefined ? 0 : Number("0." + match[7]),
    date: match[1] + "-" + match[2] + "-" + match[3],
  };
}

function calendarToSplit(calendar: ParsedCalendar): SplitSeconds {
  return normalize(
    daysFromCivil(calendar.year, calendar.month, calendar.day),
    calendar.hour * 3_600 + calendar.minute * 60 + calendar.second + calendar.fraction,
  );
}

function supportedTdbDate(value: SplitSeconds): boolean {
  const { year } = civilFromDays(value.day);
  return year >= 1980 && year <= 2100;
}

function tdbMinusTtSeconds(tt: SplitSeconds): number {
  const daysSinceJ2000 = tt.day + 2_440_587.5 - 2_451_545 + tt.second / SECONDS_PER_DAY;
  const meanAnomaly = 6.24 + 0.017_202 * daysSinceJ2000;
  return 0.001_657 * Math.sin(meanAnomaly);
}

/** Return a TAI representation without combining day count and sub-day seconds. */
function epochToTai(epoch: Epoch): Result<SplitSeconds, DomainError> {
  const calendar = parseEpoch(epoch);
  if (calendar === undefined) {
    return err(error("time.invalid-epoch", "Cannot convert an invalid epoch label."));
  }
  const nominal = calendarToSplit(calendar);

  if (epoch.standard === "UTC") {
    const offset = taiMinusUtcForDate(calendar.date);
    if (offset === undefined) {
      return err(error("time.invalid-instant", "UTC conversion is outside the versioned IERS leap-second table coverage."));
    }
    if (calendar.date === "2027-01-01" && (calendar.hour !== 0 || calendar.minute !== 0 || calendar.second !== 0 || calendar.fraction !== 0)) {
      return err(error("time.invalid-instant", "The leap-second table is confirmed only through 2027-01-01T00:00:00Z; refresh Bulletin C before later UTC conversions."));
    }
    return ok(addSplit(
      { day: daysFromCivil(calendar.year, calendar.month, calendar.day), second: 0 },
      calendar.hour * 3_600 + calendar.minute * 60 + calendar.second + calendar.fraction + offset,
    ));
  }

  if (epoch.standard === "TAI") return ok(nominal);
  if (epoch.standard === "TT") return ok(addSplit(nominal, -TT_MINUS_TAI_SECONDS));

  if (!supportedTdbDate(nominal)) {
    return err(error("time.invalid-instant", "The built-in TDB approximation is supported only from 1980-01-01 through 2100-12-31."));
  }
  let tt = nominal;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    tt = addSplit(nominal, -tdbMinusTtSeconds(tt));
  }
  return ok(addSplit(tt, -TT_MINUS_TAI_SECONDS));
}

function formatLinearEpoch(value: SplitSeconds, standard: "TAI" | "TT" | "TDB"): Result<Epoch, DomainError> {
  if (!Number.isFinite(value.day) || !Number.isFinite(value.second) ||
      value.second < 0 || value.second >= SECONDS_PER_DAY) {
    return err(error("time.invalid-instant", "Split time must have a finite day and seconds within one day."));
  }
  let whole = Math.floor(value.second);
  let nanos = Math.round((value.second - whole) * 1e9);
  let day = value.day;
  if (nanos >= 1e9) {
    whole += 1;
    nanos = 0;
  }
  if (whole >= SECONDS_PER_DAY) {
    day += 1;
    whole -= SECONDS_PER_DAY;
  }
  const { year, month, day: date } = civilFromDays(day);
  if (year < 1 || year > 9999) {
    return err(error("time.invalid-instant", "Converted calendar year is outside the supported four-digit ISO range."));
  }
  const hour = Math.floor(whole / 3_600);
  const minute = Math.floor((whole - hour * 3_600) / 60);
  const second = whole - hour * 3_600 - minute * 60;
  const fraction = nanos === 0 ? "" : "." + String(nanos).padStart(9, "0").replace(/0+$/, "");
  return createEpoch(
    pad(year, 4) + "-" + pad(month) + "-" + pad(date) + "T" +
      pad(hour) + ":" + pad(minute) + ":" + pad(second) + fraction,
    standard,
  );
}

function taiToUtc(tai: SplitSeconds): Result<Epoch, DomainError> {
  if (!Number.isFinite(tai.day) || !Number.isFinite(tai.second)) {
    return err(error("time.invalid-instant", "TAI instant must be finite."));
  }
  for (let day = tai.day - 1; day <= tai.day; day += 1) {
    const date = civilFromDays(day);
    const dateKey = pad(date.year, 4) + "-" + pad(date.month) + "-" + pad(date.day);
    const offset = taiMinusUtcForDate(dateKey);
    if (offset === undefined) continue;
    const next = civilFromDays(day + 1);
    const nextKey = pad(next.year, 4) + "-" + pad(next.month) + "-" + pad(next.day);
    const nextOffset = taiMinusUtcForDate(nextKey);
    if (nextOffset === undefined) continue;
    const start = normalize(day, offset);
    const end = normalize(day + 1, nextOffset);
    if (compareSplit(tai, start) >= 0 && compareSplit(tai, end) < 0) {
      const elapsed = (tai.day - day) * SECONDS_PER_DAY + tai.second - offset;
      if (elapsed >= SECONDS_PER_DAY) {
        const fraction = elapsed - SECONDS_PER_DAY;
        const nanos = Math.round(fraction * 1e9);
        const fractionalText = nanos === 0 ? "" : "." + String(nanos).padStart(9, "0").replace(/0+$/, "");
        return createEpoch(dateKey + "T23:59:60" + fractionalText + "Z", "UTC");
      }
      const utcDateTime = formatLinearEpoch(
        normalize(day, elapsed),
        "TAI",
      );
      if (!utcDateTime.ok) return utcDateTime;
      return createEpoch(utcDateTime.value.iso8601 + "Z", "UTC");
    }
  }
  return err(error("time.invalid-instant", "TAI instant is outside the published UTC leap-second table coverage."));
}

function absoluteTai(instant: TimeInstant): Result<SplitSeconds, DomainError> {
  if (!isValidEpoch(instant.epoch) || !Number.isFinite(instant.elapsed) || instant.elapsed < 0) {
    return err(error("time.invalid-instant", "Time conversion requires a valid epoch and finite non-negative elapsed SI seconds."));
  }
  const epochTai = epochToTai(instant.epoch);
  if (!epochTai.ok) return epochTai;
  const elapsed = addSplit(epochTai.value, instant.elapsed);
  if (!Number.isFinite(elapsed.day) || !Number.isFinite(elapsed.second)) {
    return err(error("time.invalid-instant", "Elapsed-time addition overflowed."));
  }
  return ok(elapsed);
}

/**
 * Convert an instant preserving its physical instant. UTC is bounded by the
 * published IERS leap-second table; TDB uses the documented geocentric
 * 50-microsecond simplified model rather than a high-precision ephemeris.
 */
export function convertTimeInstant(
  instant: TimeInstant,
  targetStandard: TimeStandard,
): Result<TimeScaleConversion, DomainError> {
  if (!["UTC", "TAI", "TT", "TDB"].includes(targetStandard)) {
    return err(error("time.invalid-instant", "Target time standard is unsupported."));
  }
  const tai = absoluteTai(instant);
  if (!tai.ok) return tai;

  let targetEpoch: Result<Epoch, DomainError>;
  if (targetStandard === "UTC") {
    targetEpoch = taiToUtc(tai.value);
  } else if (targetStandard === "TAI") {
    targetEpoch = formatLinearEpoch(tai.value, "TAI");
  } else if (targetStandard === "TT") {
    targetEpoch = formatLinearEpoch(addSplit(tai.value, TT_MINUS_TAI_SECONDS), "TT");
  } else {
    const tt = addSplit(tai.value, TT_MINUS_TAI_SECONDS);
    if (!supportedTdbDate(tt)) {
      return err(error("time.invalid-instant", "The built-in TDB approximation is supported only from 1980-01-01 through 2100-12-31."));
    }
    targetEpoch = formatLinearEpoch(addSplit(tt, tdbMinusTtSeconds(tt)), "TDB");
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
