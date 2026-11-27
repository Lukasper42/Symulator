import { err, isValidEpoch, ok } from "../foundation/index.js";
import type { DomainError, Result, ScenarioId, SimulationId, TelemetryChannelId, TimeInstant } from "../foundation/index.js";
import type { TelemetryFrame, TelemetrySample, TelemetrySeries, TelemetrySink, TelemetryValue } from "./contracts.js";

export interface TelemetryArchive {
  readonly schemaVersion: "telemetry-archive-v1";
  readonly simulationId: SimulationId;
  readonly scenarioId: ScenarioId;
  readonly frames: readonly TelemetryFrame[];
}
export interface TelemetryRecorder extends TelemetrySink {
  archive(): TelemetryArchive;
}
export interface TelemetryReplaySummary {
  readonly replayedFrameCount: number;
  readonly firstSequence: number | null;
  readonly lastSequence: number | null;
}
const ARCHIVE_VERSION = "telemetry-archive-v1" as const;

function failure(message: string, code: DomainError["code"] = "validation.failed"): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTelemetryArchive(value: unknown): value is TelemetryArchive {
  if (!isRecord(value) || value.schemaVersion !== ARCHIVE_VERSION ||
      typeof value.simulationId !== "string" || value.simulationId.trim().length === 0 ||
      typeof value.scenarioId !== "string" || value.scenarioId.trim().length === 0 ||
      !Array.isArray(value.frames)) return false;
  return value.frames.every((frame) =>
    isRecord(frame) && isRecord(frame.snapshot) && Array.isArray(frame.samples)
  );
}

function sameInstant(a: TimeInstant, b: TimeInstant): boolean {
  return a.epoch.iso8601 === b.epoch.iso8601 && a.epoch.standard === b.epoch.standard && a.elapsed === b.elapsed;
}
function validInstant(value: TimeInstant): boolean {
  return typeof value === "object" && value !== null && isValidEpoch(value.epoch) &&
    Number.isFinite(value.elapsed) && value.elapsed >= 0;
}
function cloneFreeze<T>(value: T, ancestors = new WeakSet<object>()): T {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Telemetry data must contain only finite numbers.");
    return value;
  }
  if (typeof value !== "object") throw new TypeError("Telemetry data must be plain serializable data.");
  if (ancestors.has(value)) throw new TypeError("Telemetry data must not contain cycles.");
  ancestors.add(value);
  let copy: object;
  if (Array.isArray(value)) {
    const output: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) {
      if (!(i in value)) throw new TypeError("Telemetry arrays must not contain sparse entries.");
      output.push(cloneFreeze(value[i], ancestors));
    }
    copy = output;
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Telemetry objects must use plain object prototypes.");
    if (Object.getOwnPropertySymbols(value).length !== 0) throw new TypeError("Telemetry objects must not contain symbol properties.");
    const output = Object.create(prototype) as Record<string, unknown>;
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor)) throw new TypeError("Telemetry objects must not contain getters or setters.");
      Object.defineProperty(output, key, {
        configurable: false, enumerable: true,
        value: cloneFreeze(descriptor.value, ancestors), writable: false,
      });
    }
    copy = output;
  }
  ancestors.delete(value);
  return Object.freeze(copy) as T;
}
function validValue(value: TelemetryValue): boolean {
  if (typeof value !== "object" || value === null) return false;
  switch (value.kind) {
    case "scalar": return Number.isFinite(value.value) && typeof value.siUnit === "string" && value.siUnit.trim().length > 0;
    case "vector3": return value.value !== null && typeof value.value === "object" &&
      [value.value.x, value.value.y, value.value.z].every(Number.isFinite) &&
      typeof value.siUnit === "string" && value.siUnit.trim().length > 0;
    case "text": return typeof value.value === "string";
    case "boolean": return typeof value.value === "boolean";
    default: return false;
  }
}
function validateFrame(
  frame: TelemetryFrame, simulationId: SimulationId, scenarioId: ScenarioId,
  expectedSequence: number, previousElapsed: number | undefined,
): DomainError | undefined {
  if (typeof frame !== "object" || frame === null || typeof frame.snapshot !== "object" ||
      frame.snapshot === null || !Array.isArray(frame.samples)) return failure("Telemetry frame must contain a snapshot and a sample array.");
  const snapshot = frame.snapshot;
  if (snapshot.simulationId !== simulationId || snapshot.scenarioId !== scenarioId) return failure("Telemetry frame belongs to a different simulation or scenario.");
  if (!Number.isSafeInteger(snapshot.sequence) || snapshot.sequence !== expectedSequence) return failure("Telemetry snapshot sequences must be contiguous and start at zero.");
  const state = snapshot.state;
  if (typeof state !== "object" || state === null || !validInstant(state.at) ||
      !Array.isArray(state.vehicles) || typeof state.extensions !== "object" ||
      state.extensions === null || Array.isArray(state.extensions)) {
    return failure("Telemetry snapshot state is malformed or has an invalid simulation instant.");
  }
  if (previousElapsed !== undefined && state.at.elapsed < previousElapsed) return failure("Telemetry snapshot time must not move backwards.");
  const seen = new Set<string>();
  for (const sample of frame.samples) {
    if (typeof sample !== "object" || sample === null || typeof sample.channelId !== "string" ||
        sample.channelId.trim().length === 0 || seen.has(sample.channelId)) {
      return failure("Each telemetry frame must contain unique, non-empty channel identifiers.");
    }
    seen.add(sample.channelId);
    if (!validInstant(sample.at) || !sameInstant(sample.at, state.at)) return failure("Every telemetry sample must use the exact snapshot epoch and instant.");
    if (!validValue(sample.value)) return failure("Telemetry values must be finite and correctly labelled with SI units.");
  }
  return undefined;
}

export function createInMemoryTelemetryRecorder(simulationId: SimulationId, scenarioId: ScenarioId): TelemetryRecorder {
  if (typeof simulationId !== "string" || simulationId.trim().length === 0 ||
      typeof scenarioId !== "string" || scenarioId.trim().length === 0) throw new RangeError("Telemetry recorder identities must be non-empty.");
  const frames: TelemetryFrame[] = [];
  const recorder: TelemetryRecorder = {
    async publish(frame: TelemetryFrame) {
      try {
        const invalid = validateFrame(frame, simulationId, scenarioId, frames.length, frames.at(-1)?.snapshot.state.at.elapsed);
        if (invalid !== undefined) return err(invalid);
        const detached = cloneFreeze({
          snapshot: frame.snapshot,
          samples: [...frame.samples].sort((a, b) =>
            String(a.channelId) < String(b.channelId) ? -1 : String(a.channelId) > String(b.channelId) ? 1 : 0),
        });
        frames.push(detached);
        return ok(undefined);
      } catch (cause) {
        return err(failure(cause instanceof Error ? cause.message : "Telemetry frame could not be safely copied."));
      }
    },
    archive() {
      return cloneFreeze({ schemaVersion: ARCHIVE_VERSION, simulationId, scenarioId, frames });
    },
  };
  return Object.freeze(recorder);
}

export async function restoreTelemetryArchive(archive: unknown): Promise<Result<TelemetryRecorder, DomainError>> {
  if (!isTelemetryArchive(archive)) {
    return err(failure("Telemetry archive header, frame structure, or schema version is invalid."));
  }
  const recorder = createInMemoryTelemetryRecorder(archive.simulationId, archive.scenarioId);
  for (const frame of archive.frames) {
    const saved = await recorder.publish(frame);
    if (!saved.ok) return saved;
  }
  return ok(recorder);
}

/** Sequential replay stops at the first sink failure; it never skips a failed frame. */
export async function replayTelemetryArchive(
  archive: TelemetryArchive, sink: TelemetrySink,
): Promise<Result<TelemetryReplaySummary, DomainError>> {
  const restored = await restoreTelemetryArchive(archive);
  if (!restored.ok) return restored;
  const validated = restored.value.archive();
  for (const frame of validated.frames) {
    try {
      const published = await sink.publish(frame);
      if (!published.ok) return published;
    } catch (cause) {
      return err(failure(cause instanceof Error ? cause.message : "Telemetry replay sink threw an unknown error.", "data.unavailable"));
    }
  }
  return ok(Object.freeze({
    replayedFrameCount: validated.frames.length,
    firstSequence: validated.frames[0]?.snapshot.sequence ?? null,
    lastSequence: validated.frames.at(-1)?.snapshot.sequence ?? null,
  }));
}

export function selectTelemetrySeries(
  archive: TelemetryArchive, channelId: TelemetryChannelId, startElapsed?: number, endElapsed?: number,
): Result<TelemetrySeries, DomainError> {
  if ((startElapsed !== undefined && !Number.isFinite(startElapsed)) ||
      (endElapsed !== undefined && !Number.isFinite(endElapsed)) ||
      (startElapsed !== undefined && endElapsed !== undefined && startElapsed > endElapsed)) {
    return err(failure("Telemetry series time bounds must be finite and ordered."));
  }
  const samples: TelemetrySample[] = [];
  for (const frame of archive.frames) for (const sample of frame.samples) {
    if (sample.channelId === channelId &&
        (startElapsed === undefined || sample.at.elapsed >= startElapsed) &&
        (endElapsed === undefined || sample.at.elapsed <= endElapsed)) samples.push(sample);
  }
  return ok(Object.freeze({ channelId, samples: Object.freeze(samples.slice()) }));
}
