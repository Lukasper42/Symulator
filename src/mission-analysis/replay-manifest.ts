import { err, ok } from "../foundation/index.js";
import type { DomainError, DomainErrorCode, Result } from "../foundation/index.js";
import type { SimulationRunMetadata, SimulationSnapshot } from "../simulation-core/index.js";
import type {
  MissionExecutionPlan,
  MissionPhase,
  ReplayComparison,
  ReplayEvidence,
  ReplayManifest,
} from "./contracts.js";

function validationError(message: string, code: DomainErrorCode = "validation.failed"): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function freezePlain<T>(value: T, ancestors = new WeakSet<object>()): T {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Replay data must contain finite numbers.");
    return value;
  }
  if (typeof value !== "object") throw new TypeError("Replay data must be JSON-compatible.");
  if (ancestors.has(value)) throw new TypeError("Replay data must not contain cycles.");
  ancestors.add(value);
  let copy: object;
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) throw new TypeError("Replay arrays must not be sparse.");
      items.push(freezePlain(value[index], ancestors));
    }
    copy = items;
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Replay objects must be plain objects.");
    if (Object.getOwnPropertySymbols(value).length > 0) throw new TypeError("Replay objects must not contain symbol properties.");
    const output = Object.create(prototype) as Record<string, unknown>;
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor)) throw new TypeError("Replay objects must not contain accessors.");
      Object.defineProperty(output, key, {
        configurable: false, enumerable: true,
        value: freezePlain(descriptor.value, ancestors), writable: false,
      });
    }
    copy = output;
  }
  ancestors.delete(value);
  return Object.freeze(copy) as T;
}

function canonicalJson(value: unknown, ancestors = new WeakSet<object>()): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical replay data requires finite numbers.");
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (typeof value !== "object") throw new TypeError("Canonical replay data must be JSON-compatible.");
  if (ancestors.has(value)) throw new TypeError("Canonical replay data must not contain cycles.");
  ancestors.add(value);
  let output: string;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) throw new TypeError("Canonical replay arrays must not be sparse.");
      parts.push(canonicalJson(value[index], ancestors));
    }
    output = "[" + parts.join(",") + "]";
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Canonical replay objects must be plain objects.");
    const fields: string[] = [];
    for (const key of Object.keys(value).sort()) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor)) throw new TypeError("Canonical replay objects must not contain accessors.");
      fields.push(JSON.stringify(key) + ":" + canonicalJson(descriptor.value, ancestors));
    }
    output = "{" + fields.join(",") + "}";
  }
  ancestors.delete(value);
  return output;
}

/**
 * Stable non-cryptographic FNV-1a 64-bit fingerprint for reproducibility
 * diagnostics. It is not an authentication tag or collision-resistant hash.
 */
export function fingerprintCanonicalText(text: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * prime);
  }
  return "fnv1a64-v1:" + hash.toString(16).padStart(16, "0");
}

export function createReplayManifest(
  plan: MissionExecutionPlan,
  metadata: SimulationRunMetadata,
  phases: readonly MissionPhase[],
): Result<ReplayManifest, DomainError> {
  if (
    metadata.deterministic !== true ||
    typeof metadata.kernelVersion !== "string" || metadata.kernelVersion.trim().length === 0 ||
    String(plan.createRun.simulationId).trim().length === 0 ||
    String(plan.createRun.runId).trim().length === 0 ||
    metadata.requestedEndAt.epoch.iso8601 !== plan.createRun.endAt.epoch.iso8601 ||
    metadata.requestedEndAt.epoch.standard !== plan.createRun.endAt.epoch.standard ||
    metadata.requestedEndAt.elapsed !== plan.createRun.endAt.elapsed
  ) {
    return err(validationError("Replay manifest requires matching run identity/end time and deterministic kernel metadata."));
  }
  const modelIds = new Set<string>();
  for (const model of metadata.modelVersions) {
    if (!model.id || !model.version || modelIds.has(String(model.id))) {
      return err(validationError("Replay model identifiers must be unique and every model must declare a version."));
    }
    modelIds.add(String(model.id));
  }
  const sourceIds = new Set<string>();
  for (const source of plan.dataSources) {
    if (!source.id.trim() || !source.version.trim() || !source.uri.trim() || sourceIds.has(source.id)) {
      return err(validationError("Replay data sources require unique IDs, versions and URIs."));
    }
    sourceIds.add(source.id);
  }

  try {
    const manifest: ReplayManifest = {
      schemaVersion: "symulator-replay-v1",
      missionId: plan.missionId,
      missionVersion: plan.missionVersion,
      simulationId: String(plan.createRun.simulationId),
      runId: String(plan.createRun.runId),
      scenario: plan.createRun.scenario,
      endAt: plan.createRun.endAt,
      phases,
      solverSettings: plan.solverSettings,
      dataSources: plan.dataSources,
      kernelVersion: metadata.kernelVersion,
      modelExecutionOrder: metadata.modelExecutionOrder.map(String),
      modelVersions: metadata.modelVersions.map(({ id, version }) => ({ id: String(id), version })),
    };
    canonicalJson(manifest);
    return ok(freezePlain(manifest));
  } catch (cause) {
    return err(validationError(cause instanceof Error ? cause.message : "Replay manifest contains unsupported data."));
  }
}

export function replayManifestFingerprint(manifest: ReplayManifest): Result<string, DomainError> {
  try {
    return ok(fingerprintCanonicalText(canonicalJson(manifest)));
  } catch (cause) {
    return err(validationError(cause instanceof Error ? cause.message : "Replay manifest cannot be fingerprinted."));
  }
}

export function createReplayEvidence(
  manifest: ReplayManifest,
  snapshots: readonly SimulationSnapshot[],
  missionStatus: "completed" | "failed",
): Result<ReplayEvidence, DomainError> {
  if (snapshots.length === 0 || snapshots.length > manifest.phases.length + 1 ||
      (missionStatus === "completed" && snapshots.length !== manifest.phases.length + 1) ||
      (missionStatus === "failed" && snapshots.length === manifest.phases.length + 1)) {
    return err(validationError("Replay evidence requires an initial snapshot and a phase-consistent snapshot prefix."));
  }
  const first = snapshots[0]!;
  let expectedElapsed = 0;
  for (let index = 0; index < snapshots.length; index += 1) {
    const snapshot = snapshots[index]!;
    if (
      String(snapshot.simulationId) !== manifest.simulationId ||
      String(snapshot.scenarioId) !== String(manifest.scenario.id) ||
      snapshot.simulationId !== first.simulationId ||
      snapshot.scenarioId !== first.scenarioId ||
      snapshot.sequence !== index ||
      snapshot.state.at.epoch.iso8601 !== manifest.scenario.epoch.iso8601 ||
      snapshot.state.at.epoch.standard !== manifest.scenario.epoch.standard ||
      !Number.isFinite(snapshot.state.at.elapsed) ||
      snapshot.state.at.elapsed !== expectedElapsed ||
      snapshot.state.at.elapsed > manifest.endAt.elapsed
    ) {
      return err(validationError("Replay snapshots must match the manifest identity, expected phase boundaries, epoch and contiguous sequence."));
    }
    if (index < snapshots.length - 1) expectedElapsed += Number(manifest.phases[index]!.duration);
  }

  const manifestHash = replayManifestFingerprint(manifest);
  if (!manifestHash.ok) return manifestHash;
  try {
    const snapshotFingerprints = snapshots.map((snapshot) => fingerprintCanonicalText(canonicalJson(snapshot)));
    const outputFingerprint = fingerprintCanonicalText(canonicalJson({
      manifestFingerprint: manifestHash.value,
      missionStatus,
      snapshotFingerprints,
    }));
    return ok(freezePlain({
      schemaVersion: "symulator-replay-evidence-v1",
      missionStatus,
      manifestFingerprint: manifestHash.value,
      snapshotCount: snapshots.length,
      firstSequence: first.sequence,
      lastSequence: snapshots[snapshots.length - 1]!.sequence,
      finalElapsedSeconds: Number(snapshots[snapshots.length - 1]!.state.at.elapsed),
      snapshotFingerprints,
      outputFingerprint,
    }));
  } catch (cause) {
    return err(validationError(cause instanceof Error ? cause.message : "Replay snapshot sequence cannot be fingerprinted."));
  }
}

export function compareReplayEvidence(expected: ReplayEvidence, actual: ReplayEvidence): ReplayComparison {
  const inputMatches = expected.manifestFingerprint === actual.manifestFingerprint;
  const outputMatches =
    expected.missionStatus === actual.missionStatus &&
    expected.snapshotCount === actual.snapshotCount &&
    expected.firstSequence === actual.firstSequence &&
    expected.lastSequence === actual.lastSequence &&
    expected.finalElapsedSeconds === actual.finalElapsedSeconds &&
    expected.outputFingerprint === actual.outputFingerprint &&
    expected.snapshotFingerprints.length === actual.snapshotFingerprints.length &&
    expected.snapshotFingerprints.every((value, index) => value === actual.snapshotFingerprints[index]);
  return Object.freeze({ inputMatches, outputMatches, matched: inputMatches && outputMatches });
}
