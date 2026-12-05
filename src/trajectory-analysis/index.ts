import { err, isValidEpoch, ok, si } from "../foundation/index.js";
import type { DomainError, Result, TimeInstant, Meters, MetersPerSecond, CelestialBodyId, ReferenceFrameId } from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";

export interface TrajectorySample {
  readonly at: TimeInstant;
  /** Position from the named primary-body centre, expressed in the inertial frame. */
  readonly positionInertial: Vector3<Meters>;
  readonly velocityInertial: Vector3<MetersPerSecond>;
}
export interface TrajectoryReference {
  readonly primaryBody: CelestialBodyId;
  readonly inertialFrame: ReferenceFrameId;
  /** Spherical reference radius used only for altitude reporting. */
  readonly referenceRadius: Meters;
}
export interface TrajectoryAnalysis {
  readonly primaryBody: CelestialBodyId;
  readonly inertialFrame: ReferenceFrameId;
  readonly sampleCount: number;
  readonly startAt: TimeInstant;
  readonly endAt: TimeInstant;
  readonly durationSeconds: number;
  readonly pathLength: Meters;
  readonly initialAltitude: Meters;
  readonly finalAltitude: Meters;
  readonly minimumAltitude: Meters;
  readonly maximumAltitude: Meters;
  readonly apogeeAt: TimeInstant;
  readonly initialSpeed: MetersPerSecond;
  readonly finalSpeed: MetersPerSecond;
  readonly maximumSpeed: MetersPerSecond;
  readonly maximumSpeedAt: TimeInstant;
}
export interface TrajectoryErrorSample {
  readonly at: TimeInstant;
  readonly positionError: Meters;
  readonly velocityError: MetersPerSecond;
}
export interface TrajectoryComparison {
  readonly primaryBody: CelestialBodyId;
  readonly inertialFrame: ReferenceFrameId;
  readonly comparedSampleCount: number;
  readonly commonStartAt: TimeInstant;
  readonly commonEndAt: TimeInstant;
  readonly rmsPositionError: Meters;
  readonly maximumPositionError: Meters;
  readonly maximumPositionErrorAt: TimeInstant;
  readonly rmsVelocityError: MetersPerSecond;
  readonly maximumVelocityError: MetersPerSecond;
  readonly maximumVelocityErrorAt: TimeInstant;
  readonly samples: readonly TrajectoryErrorSample[];
}

function invalid(message: string): DomainError {
  return Object.freeze({ name: "DomainError", code: "validation.failed", message });
}
function sameEpoch(a: TimeInstant, b: TimeInstant): boolean {
  return a.epoch.iso8601 === b.epoch.iso8601 && a.epoch.standard === b.epoch.standard;
}
function validVector(v: Vector3<number>): boolean {
  return v !== null && typeof v === "object" && [v.x, v.y, v.z].every(Number.isFinite);
}
function norm(v: Vector3<number>): number { return Math.hypot(v.x, v.y, v.z); }
function distance(a: Vector3<number>, b: Vector3<number>): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
function validate(samples: readonly TrajectorySample[], reference: TrajectoryReference): DomainError | undefined {
  if (!Array.isArray(samples) || samples.length < 2) return invalid("A trajectory requires at least two samples.");
  if (typeof reference.primaryBody !== "string" || !reference.primaryBody.trim() ||
      typeof reference.inertialFrame !== "string" || !reference.inertialFrame.trim() ||
      !Number.isFinite(reference.referenceRadius) || Number(reference.referenceRadius) <= 0) {
    return invalid("Trajectory reference requires a primary body, inertial frame, and positive radius.");
  }
  let previous: TimeInstant | undefined;
  for (const s of samples) {
    if (s === null || typeof s !== "object" || !validVector(s.positionInertial) ||
        !validVector(s.velocityInertial) || !Number.isFinite(s.at?.elapsed) ||
        s.at.elapsed < 0 || !isValidEpoch(s.at.epoch)) return invalid("Trajectory samples must contain finite SI vectors and valid instants.");
    if (previous !== undefined && (!sameEpoch(previous, s.at) || s.at.elapsed <= previous.elapsed)) {
      return invalid("Trajectory samples must use one epoch and be strictly increasing in elapsed SI time.");
    }
    previous = s.at;
  }
  const magnitudes = samples.reduce((sum, s) => sum + norm(s.positionInertial) + norm(s.velocityInertial), 0);
  if (!Number.isFinite(magnitudes)) return invalid("Trajectory vector magnitudes exceed the finite numeric range.");
  return undefined;
}
function copyInstant(at: TimeInstant): TimeInstant {
  return Object.freeze({ epoch: Object.freeze({ ...at.epoch }), elapsed: si.seconds(at.elapsed) });
}

export function analyzeTrajectory(
  samples: readonly TrajectorySample[], reference: TrajectoryReference,
): Result<TrajectoryAnalysis, DomainError> {
  const issue = validate(samples, reference);
  if (issue) return err(issue);
  const first = samples[0]!;
  const last = samples.at(-1)!;
  let length = 0;
  let minAltitude = Number.POSITIVE_INFINITY;
  let maxAltitude = Number.NEGATIVE_INFINITY;
  let apogee = first.at;
  let maxSpeed = 0;
  let maxSpeedAt = first.at;
  let previous = first;
  for (const s of samples) {
    const altitude = norm(s.positionInertial) - Number(reference.referenceRadius);
    const speed = norm(s.velocityInertial);
    if (!Number.isFinite(altitude) || !Number.isFinite(speed)) return err(invalid("Trajectory analysis generated a non-finite derived value."));
    minAltitude = Math.min(minAltitude, altitude);
    if (altitude > maxAltitude) { maxAltitude = altitude; apogee = s.at; }
    if (speed > maxSpeed) { maxSpeed = speed; maxSpeedAt = s.at; }
    if (s !== first) length += distance(previous.positionInertial, s.positionInertial);
    previous = s;
  }
  if (!Number.isFinite(length)) return err(invalid("Trajectory path length overflowed the finite numeric range."));
  return ok(Object.freeze({
    primaryBody: reference.primaryBody, inertialFrame: reference.inertialFrame,
    sampleCount: samples.length, startAt: copyInstant(first.at), endAt: copyInstant(last.at),
    durationSeconds: last.at.elapsed - first.at.elapsed, pathLength: si.meters(length),
    initialAltitude: si.meters(norm(first.positionInertial) - Number(reference.referenceRadius)),
    finalAltitude: si.meters(norm(last.positionInertial) - Number(reference.referenceRadius)),
    minimumAltitude: si.meters(minAltitude), maximumAltitude: si.meters(maxAltitude),
    apogeeAt: copyInstant(apogee), initialSpeed: si.metersPerSecond(norm(first.velocityInertial)),
    finalSpeed: si.metersPerSecond(norm(last.velocityInertial)),
    maximumSpeed: si.metersPerSecond(maxSpeed), maximumSpeedAt: copyInstant(maxSpeedAt),
  }));
}
function interpolate(a: Vector3<number>, b: Vector3<number>, f: number): Vector3<number> {
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
}
function sampleAt(samples: readonly TrajectorySample[], t: number): TrajectorySample {
  let low = 0;
  let high = samples.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const s = samples[mid]!;
    if (s.at.elapsed === t) return s;
    if (s.at.elapsed < t) low = mid + 1; else high = mid - 1;
  }
  const a = samples[high]!;
  const b = samples[low]!;
  const f = (t - a.at.elapsed) / (b.at.elapsed - a.at.elapsed);
  const position = interpolate(a.positionInertial, b.positionInertial, f);
  const velocity = interpolate(a.velocityInertial, b.velocityInertial, f);
  return {
    at: { epoch: a.at.epoch, elapsed: si.seconds(t) },
    positionInertial: {
      x: si.meters(position.x), y: si.meters(position.y), z: si.meters(position.z),
    },
    velocityInertial: {
      x: si.metersPerSecond(velocity.x),
      y: si.metersPerSecond(velocity.y),
      z: si.metersPerSecond(velocity.z),
    },
  };
}

/** Linear diagnostic interpolation; not a dense-output ODE interpolator. */
export function compareTrajectories(
  referenceSamples: readonly TrajectorySample[], candidateSamples: readonly TrajectorySample[],
  reference: TrajectoryReference,
): Result<TrajectoryComparison, DomainError> {
  const firstIssue = validate(referenceSamples, reference);
  if (firstIssue) return err(firstIssue);
  const secondIssue = validate(candidateSamples, reference);
  if (secondIssue) return err(secondIssue);
  if (!sameEpoch(referenceSamples[0]!.at, candidateSamples[0]!.at)) return err(invalid("Trajectory comparison requires identical epoch labels and time standards."));
  const start = Math.max(referenceSamples[0]!.at.elapsed, candidateSamples[0]!.at.elapsed);
  const end = Math.min(referenceSamples.at(-1)!.at.elapsed, candidateSamples.at(-1)!.at.elapsed);
  if (!(end > start)) return err(invalid("Trajectories must have a non-zero common time interval."));
  const times = new Set<number>([start, end]);
  for (const s of referenceSamples) if (s.at.elapsed >= start && s.at.elapsed <= end) times.add(s.at.elapsed);
  for (const s of candidateSamples) if (s.at.elapsed >= start && s.at.elapsed <= end) times.add(s.at.elapsed);
  const ordered = [...times].sort((a, b) => a - b);
  const errors: TrajectoryErrorSample[] = [];
  let positionRmsNorm = 0;
  let velocityRmsNorm = 0;
  let maxPosition = -1;
  let maxVelocity = -1;
  let maxPositionAt = referenceSamples[0]!.at;
  let maxVelocityAt = referenceSamples[0]!.at;
  for (const t of ordered) {
    const a = sampleAt(referenceSamples, t);
    const b = sampleAt(candidateSamples, t);
    const pe = distance(a.positionInertial, b.positionInertial);
    const ve = distance(a.velocityInertial, b.velocityInertial);
    if (!Number.isFinite(pe) || !Number.isFinite(ve)) return err(invalid("Trajectory comparison generated a non-finite error."));
    positionRmsNorm = Math.hypot(positionRmsNorm, pe);
    velocityRmsNorm = Math.hypot(velocityRmsNorm, ve);
    if (pe > maxPosition) { maxPosition = pe; maxPositionAt = a.at; }
    if (ve > maxVelocity) { maxVelocity = ve; maxVelocityAt = a.at; }
    errors.push(Object.freeze({ at: copyInstant(a.at), positionError: si.meters(pe), velocityError: si.metersPerSecond(ve) }));
  }
  return ok(Object.freeze({
    primaryBody: reference.primaryBody, inertialFrame: reference.inertialFrame,
    comparedSampleCount: errors.length,
    commonStartAt: copyInstant({ ...referenceSamples[0]!.at, elapsed: si.seconds(start) }),
    commonEndAt: copyInstant({ ...referenceSamples[0]!.at, elapsed: si.seconds(end) }),
    rmsPositionError: si.meters(positionRmsNorm / Math.sqrt(errors.length)),
    maximumPositionError: si.meters(maxPosition), maximumPositionErrorAt: copyInstant(maxPositionAt),
    rmsVelocityError: si.metersPerSecond(velocityRmsNorm / Math.sqrt(errors.length)),
    maximumVelocityError: si.metersPerSecond(maxVelocity), maximumVelocityErrorAt: copyInstant(maxVelocityAt),
    samples: Object.freeze(errors),
  }));
}
