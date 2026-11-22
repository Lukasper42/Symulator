import { err, ok } from "../foundation/index.js";
import type { DomainError, Result, TimeInstant } from "../foundation/index.js";
import { multiplyMatrices3 } from "../mathematics/index.js";
import type { Matrix3 } from "../mathematics/index.js";
import { toModifiedJulianDateUtc } from "../foundation/index.js";

const ARCSECONDS_TO_RADIANS = Math.PI / (180 * 3_600);
const JULIAN_DATE_MJD_OFFSET = 2_400_000.5;
const J2000_JULIAN_DATE = 2_451_545;
const DAYS_PER_JULIAN_CENTURY = 36_525;

export interface IersEopRecord {
  readonly mjdUtc: number;
  /** IERS x-pole coordinate, arcseconds. */
  readonly xPoleArcseconds: number;
  /** IERS y-pole coordinate, arcseconds. */
  readonly yPoleArcseconds: number;
  /** UT1 minus UTC, seconds. */
  readonly ut1MinusUtcSeconds: number;
  /** Celestial pole offsets dX and dY, arcseconds (IAU 2000A convention). */
  readonly dXArcseconds: number;
  readonly dYArcseconds: number;
  /** Published one-sigma uncertainties in the same units as their values. */
  readonly sigmaXPoleArcseconds: number;
  readonly sigmaYPoleArcseconds: number;
  readonly sigmaUt1MinusUtcSeconds: number;
  readonly sigmaDXArcseconds: number;
  readonly sigmaDYArcseconds: number;
  readonly quality: "observed" | "rapid" | "predicted";
}

export interface IersEopDataset {
  readonly source: "IERS";
  readonly sourceUrl: string;
  readonly series: string;
  readonly dataVersion: string;
  readonly publishedAt: string;
  readonly convention: "IERS-2010 / IAU 2000A";
  readonly sampleEpoch: "0h UTC";
  readonly records: readonly IersEopRecord[];
  readonly validity: Readonly<{ startMjdUtc: number; endMjdUtc: number }>;
}

export interface EarthOrientationSample extends IersEopRecord {
  readonly datasetVersion: string;
  readonly datasetSeries: string;
  readonly interpolation: "exact" | "linear";
  /** Upper-bound source sigma selected conservatively from bracketing samples. */
  readonly sigmaPolicy: "maximum-of-bracketing-records";
  /** Non-zero when the input time standard had to use the approximate TDB model. */
  readonly timeScaleConversionUncertaintySeconds: number;
}

function dataError(message: string): DomainError {
  return Object.freeze({ name: "DomainError", code: "data.unavailable", message });
}

function finiteRecord(record: IersEopRecord): boolean {
  return [
    record.mjdUtc,
    record.xPoleArcseconds,
    record.yPoleArcseconds,
    record.ut1MinusUtcSeconds,
    record.dXArcseconds,
    record.dYArcseconds,
    record.sigmaXPoleArcseconds,
    record.sigmaYPoleArcseconds,
    record.sigmaUt1MinusUtcSeconds,
    record.sigmaDXArcseconds,
    record.sigmaDYArcseconds,
  ].every(Number.isFinite) && [
    record.sigmaXPoleArcseconds,
    record.sigmaYPoleArcseconds,
    record.sigmaUt1MinusUtcSeconds,
    record.sigmaDXArcseconds,
    record.sigmaDYArcseconds,
  ].every((sigma) => sigma >= 0) &&
  ["observed", "rapid", "predicted"].includes(record.quality);
}

/** Validate and freeze a versioned IERS daily 0h-UTC EOP dataset. */
export function createIersEopDataset(input: Omit<IersEopDataset, "source" | "convention" | "sampleEpoch" | "validity"> & {
  readonly records: readonly IersEopRecord[];
}): Result<IersEopDataset, DomainError> {
  if (
    typeof input.sourceUrl !== "string" || !input.sourceUrl.startsWith("https://") ||
    typeof input.series !== "string" || input.series.trim().length === 0 ||
    typeof input.dataVersion !== "string" || input.dataVersion.trim().length === 0 ||
    typeof input.publishedAt !== "string" || input.publishedAt.trim().length === 0 ||
    !Array.isArray(input.records) || input.records.length < 2
  ) {
    return err(dataError("IERS EOP dataset requires HTTPS provenance, series/version metadata, and at least two records."));
  }
  const records: IersEopRecord[] = [];
  let previousMjd = Number.NEGATIVE_INFINITY;
  for (const candidate of input.records) {
    if (typeof candidate !== "object" || candidate === null || !finiteRecord(candidate) || candidate.mjdUtc <= previousMjd) {
      return err(dataError("IERS EOP records must be finite, ordered strictly by MJD, and carry non-negative finite uncertainties."));
    }
    if (candidate.quality !== "observed" && candidate.quality !== "rapid" && candidate.quality !== "predicted") {
      return err(dataError("IERS EOP record quality is unsupported."));
    }
    records.push(Object.freeze({ ...candidate }));
    previousMjd = candidate.mjdUtc;
  }
  return ok(Object.freeze({
    source: "IERS",
    sourceUrl: input.sourceUrl,
    series: input.series,
    dataVersion: input.dataVersion,
    publishedAt: input.publishedAt,
    convention: "IERS-2010 / IAU 2000A",
    sampleEpoch: "0h UTC",
    records: Object.freeze(records),
    validity: Object.freeze({
      startMjdUtc: records[0]!.mjdUtc,
      endMjdUtc: records[records.length - 1]!.mjdUtc,
    }),
  }));
}

/**
 * Parse the whitespace representation of IERS EOP 20u24 C04 0hUTC dX/dY.
 * Accepts the official fixed-width C04 ASCII layout (4(i4), f10.2,
 * 2(f12.6), f12.7, ...) and whitespace-separated exports. Expected fields:
 * YR MM DD HH MJD x y UT1-UTC dX dY xrt yrt LOD xEr yEr UT1Er dXEr dYEr.
 * The 20u24 C04 series uses arcseconds for x/y/dX/dY and seconds for UT1-UTC.
 */
export function parseIersC04DailyText(
  text: string,
  metadata: {
    readonly dataVersion: string;
    readonly publishedAt: string;
    readonly sourceUrl?: string;
  },
): Result<IersEopDataset, DomainError> {
  if (typeof text !== "string" || text.length === 0) {
    return err(dataError("IERS C04 input must be non-empty text."));
  }
  const records: IersEopRecord[] = [];
  for (const [lineIndex, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    if (!/^\d{4}\s+\d{1,2}\s+\d{1,2}\s+/.test(line)) continue;
    let columns: number[];
    if (line.length >= 218) {
      const widths = [
        4, 4, 4, 4, 10,
        12, 12, 12, 12, 12, 12, 12, 12,
        12, 12, 12, 12, 12, 12, 12, 12,
        12,
      ];
      let offset = 0;
      columns = widths.map((width) => {
        const raw = line.slice(offset, offset + width).trim();
        offset += width;
        return Number(raw);
      });
    } else {
      columns = line.split(/\s+/).map(Number);
    }
    if (columns.length < 18 || columns.some((value) => !Number.isFinite(value))) {
      return err(dataError("IERS C04 row " + (lineIndex + 1) + " does not match the official fixed-width or documented whitespace-separated numeric layout."));
    }
    const [year, month, day, hour] = columns;
    if (hour !== 0 || !Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
      return err(dataError("Only calendar-valid 0h UTC daily C04 rows are supported."));
    }
    const date = new Date(Date.UTC(year!, month! - 1, day!));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month! - 1 ||
      date.getUTCDate() !== day
    ) {
      return err(dataError("IERS C04 row " + (lineIndex + 1) + " has an invalid Gregorian date."));
    }
    records.push({
      mjdUtc: columns[4]!,
      xPoleArcseconds: columns[5]!,
      yPoleArcseconds: columns[6]!,
      ut1MinusUtcSeconds: columns[7]!,
      dXArcseconds: columns[8]!,
      dYArcseconds: columns[9]!,
      sigmaXPoleArcseconds: columns[13]!,
      sigmaYPoleArcseconds: columns[14]!,
      sigmaUt1MinusUtcSeconds: columns[15]!,
      sigmaDXArcseconds: columns[16]!,
      sigmaDYArcseconds: columns[17]!,
      quality: "observed",
    });
  }
  return createIersEopDataset({
    sourceUrl: metadata.sourceUrl ?? "https://datacenter.iers.org/data/254/eopc04_20u24.1962-now.txt",
    series: "EOP 20u24 C04 IAU2000A dX dY 0hUTC",
    dataVersion: metadata.dataVersion,
    publishedAt: metadata.publishedAt,
    records,
  });
}

/** Linearly interpolate within the supplied observed/rapid/predicted dataset only. */
export function interpolateIersEop(
  dataset: IersEopDataset,
  mjdUtc: number,
  timeScaleConversionUncertaintySeconds = 0,
): Result<EarthOrientationSample, DomainError> {
  if (!Number.isFinite(mjdUtc) || !Number.isFinite(timeScaleConversionUncertaintySeconds) ||
      timeScaleConversionUncertaintySeconds < 0) {
    return err(dataError("EOP lookup requires finite MJD and non-negative time-conversion uncertainty."));
  }
  if (mjdUtc < dataset.validity.startMjdUtc || mjdUtc > dataset.validity.endMjdUtc) {
    return err(dataError("Requested UTC MJD is outside the supplied IERS dataset validity interval."));
  }
  let upperIndex = dataset.records.findIndex((record) => record.mjdUtc >= mjdUtc);
  if (upperIndex < 0) upperIndex = dataset.records.length - 1;
  const upper = dataset.records[upperIndex]!;
  if (upper.mjdUtc === mjdUtc || upperIndex === 0) {
    return ok(Object.freeze({
      ...upper,
      datasetVersion: dataset.dataVersion,
      datasetSeries: dataset.series,
      interpolation: "exact",
      sigmaPolicy: "maximum-of-bracketing-records",
      timeScaleConversionUncertaintySeconds,
    }));
  }
  const lower = dataset.records[upperIndex - 1]!;
  const fraction = (mjdUtc - lower.mjdUtc) / (upper.mjdUtc - lower.mjdUtc);
  const interpolate = (a: number, b: number) => a + (b - a) * fraction;
  const sigma = (a: number, b: number) => Math.max(a, b);
  return ok(Object.freeze({
    mjdUtc,
    xPoleArcseconds: interpolate(lower.xPoleArcseconds, upper.xPoleArcseconds),
    yPoleArcseconds: interpolate(lower.yPoleArcseconds, upper.yPoleArcseconds),
    ut1MinusUtcSeconds: interpolate(lower.ut1MinusUtcSeconds, upper.ut1MinusUtcSeconds),
    dXArcseconds: interpolate(lower.dXArcseconds, upper.dXArcseconds),
    dYArcseconds: interpolate(lower.dYArcseconds, upper.dYArcseconds),
    sigmaXPoleArcseconds: sigma(lower.sigmaXPoleArcseconds, upper.sigmaXPoleArcseconds),
    sigmaYPoleArcseconds: sigma(lower.sigmaYPoleArcseconds, upper.sigmaYPoleArcseconds),
    sigmaUt1MinusUtcSeconds: sigma(lower.sigmaUt1MinusUtcSeconds, upper.sigmaUt1MinusUtcSeconds),
    sigmaDXArcseconds: sigma(lower.sigmaDXArcseconds, upper.sigmaDXArcseconds),
    sigmaDYArcseconds: sigma(lower.sigmaDYArcseconds, upper.sigmaDYArcseconds),
    quality: lower.quality === "predicted" || upper.quality === "predicted"
      ? "predicted"
      : lower.quality === "rapid" || upper.quality === "rapid" ? "rapid" : "observed",
    datasetVersion: dataset.dataVersion,
    datasetSeries: dataset.series,
    interpolation: "linear",
    sigmaPolicy: "maximum-of-bracketing-records",
    timeScaleConversionUncertaintySeconds,
  }));
}

/** Resolve a time instant against a supplied IERS dataset, converting its epoch to UTC explicitly. */
export function resolveIersEopAt(
  dataset: IersEopDataset,
  instant: TimeInstant,
): Result<EarthOrientationSample, DomainError> {
  const mjd = toModifiedJulianDateUtc(instant);
  if (!mjd.ok) return mjd;
  const tdbUncertainty = instant.epoch.standard === "TDB" ? 50e-6 : 0;
  return interpolateIersEop(dataset, mjd.value, tdbUncertainty);
}

function rotationX(angle: number): Matrix3<number> {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return Object.freeze({ m11: 1, m12: 0, m13: 0, m21: 0, m22: c, m23: s, m31: 0, m32: -s, m33: c });
}

function rotationY(angle: number): Matrix3<number> {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return Object.freeze({ m11: c, m12: 0, m13: -s, m21: 0, m22: 1, m23: 0, m31: s, m32: 0, m33: c });
}

function rotationZ(angle: number): Matrix3<number> {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return Object.freeze({ m11: c, m12: s, m13: 0, m21: -s, m22: c, m23: 0, m31: 0, m32: 0, m33: 1 });
}

/**
 * CIRS -> ITRS matrix using the IERS CIO-based chain W * R3(ERA).
 * This deliberately does not include the GCRS -> CIRS precession-nutation
 * matrix Q; callers must not label this as a complete GCRS -> ITRS transform.
 */
export function celestialIntermediateToTerrestrialMatrix(
  sample: EarthOrientationSample,
): Result<Matrix3<number>, DomainError> {
  if (!finiteRecord(sample)) return err(dataError("Earth-orientation sample contains invalid values."));
  const ut1JulianDate = sample.mjdUtc + JULIAN_DATE_MJD_OFFSET +
    sample.ut1MinusUtcSeconds / 86_400;
  const turns = 0.7790572732640 +
    1.00273781191135448 * (ut1JulianDate - J2000_JULIAN_DATE);
  const fractionalTurn = turns - Math.floor(turns);
  const earthRotationAngle = 2 * Math.PI * fractionalTurn;
  const centuriesSinceJ2000 = (ut1JulianDate - J2000_JULIAN_DATE) /
    DAYS_PER_JULIAN_CENTURY;
  const tIOlocator = -47e-6 * ARCSECONDS_TO_RADIANS * centuriesSinceJ2000;
  const xPole = sample.xPoleArcseconds * ARCSECONDS_TO_RADIANS;
  const yPole = sample.yPoleArcseconds * ARCSECONDS_TO_RADIANS;

  const r1 = rotationX(-yPole);
  const r2 = rotationY(-xPole);
  const r3 = rotationZ(tIOlocator);
  const polarPartA = multiplyMatrices3(r2, r1);
  if (!polarPartA.ok) return polarPartA;
  const polarPart = multiplyMatrices3(r3, polarPartA.value);
  if (!polarPart.ok) return polarPart;
  const spin = rotationZ(earthRotationAngle);
  return multiplyMatrices3(polarPart.value, spin);
}
