import { err, ok, si } from "../foundation/index.js";
import type { DomainError, DomainErrorCode, Result, TimeInstant } from "../foundation/index.js";
import type { DeterministicSimulationRuntime, SimulationRun, SimulationSnapshot } from "../simulation-core/index.js";
import type {
  MissionExecutionCheckpoint,
  MissionExecutionOutcome,
  MissionExecutionPlan,
  MissionExecutionProgress,
  MissionPhase,
  ReplayManifest,
} from "./contracts.js";
import {
  createReplayEvidence,
  createReplayManifest,
  replayManifestFingerprint,
} from "./replay-manifest.js";

function failure(message: string, code: DomainErrorCode = "validation.failed"): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSupportedTimeStandard(value: unknown): boolean {
  return value === "UTC" || value === "TAI" || value === "TT" || value === "TDB";
}

function validatePlan(plan: MissionExecutionPlan): DomainError | undefined {
  const candidate: unknown = plan;
  if (!isRecord(candidate)) {
    return failure("Mission plan must be a non-null object.");
  }

  const missionId = candidate["missionId"];
  const missionVersion = candidate["missionVersion"];
  const createRun = candidate["createRun"];
  const phases = candidate["phases"];
  const solverSettings = candidate["solverSettings"];
  const dataSources = candidate["dataSources"];
  if (
    !isNonEmptyString(missionId) ||
    !isNonEmptyString(missionVersion) ||
    !isRecord(createRun) ||
    !Array.isArray(phases) ||
    phases.length === 0 ||
    !isRecord(solverSettings) ||
    !Array.isArray(dataSources)
  ) {
    return failure("Mission plan requires identities, a run request, non-empty phases, solver settings and data-source metadata.");
  }

  const simulationId = createRun["simulationId"];
  const runId = createRun["runId"];
  const scenario = createRun["scenario"];
  const endAt = createRun["endAt"];
  if (
    !isNonEmptyString(simulationId) ||
    !isNonEmptyString(runId) ||
    !isRecord(scenario) ||
    !isRecord(endAt) ||
    !isNonEmptyString(scenario["id"]) ||
    !isNonEmptyString(scenario["name"])
  ) {
    return failure("Mission run requires non-empty simulation/run/scenario identities and a valid scenario and end instant.");
  }

  const scenarioEpoch = scenario["epoch"];
  const endEpoch = endAt["epoch"];
  const targetElapsed = endAt["elapsed"];
  if (!isRecord(scenarioEpoch) || !isRecord(endEpoch)) {
    return failure("Mission scenario and end instant must contain explicit epoch objects.", "simulation.invalid-time");
  }

  const scenarioEpochLabel = scenarioEpoch["iso8601"];
  const scenarioTimeStandard = scenarioEpoch["standard"];
  const endEpochLabel = endEpoch["iso8601"];
  const endTimeStandard = endEpoch["standard"];
  if (
    !isNonEmptyString(scenarioEpochLabel) ||
    !isSupportedTimeStandard(scenarioTimeStandard) ||
    !isNonEmptyString(endEpochLabel) ||
    !isSupportedTimeStandard(endTimeStandard) ||
    typeof targetElapsed !== "number" ||
    !Number.isFinite(targetElapsed) ||
    targetElapsed <= 0
  ) {
    return failure("Mission plan requires valid epoch labels, supported time standards and a positive finite end instant.", "simulation.invalid-time");
  }
  if (scenarioEpochLabel !== endEpochLabel || scenarioTimeStandard !== endTimeStandard) {
    return failure("Mission scenario and end instant must use the same epoch and time standard.", "simulation.invalid-time");
  }

  const supportedKinds: readonly string[] = [
    "prelaunch",
    "powered-flight",
    "coast",
    "stage-separation",
    "payload",
    "recovery",
    "custom",
  ];
  const phaseIds = new Set<string>();
  const eventIds = new Set<string>();
  const normalizedDurations: number[] = [];
  let total = 0;
  let precedingDuration = 0;
  for (let index = 0; index < phases.length; index += 1) {
    const phase = phases[index];
    if (!isRecord(phase)) {
      return failure("Mission phase entries must be non-null objects.");
    }

    const phaseId = phase["id"];
    const phaseName = phase["name"];
    const phaseKind = phase["kind"];
    const duration = phase["duration"];
    const eventsAtEnd = phase["eventsAtEnd"];
    if (
      !isNonEmptyString(phaseId) ||
      !isNonEmptyString(phaseName) ||
      typeof phaseKind !== "string" ||
      !supportedKinds.includes(phaseKind) ||
      typeof duration !== "number" ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      phaseIds.has(phaseId) ||
      (eventsAtEnd !== undefined && !Array.isArray(eventsAtEnd))
    ) {
      return failure("Mission phases require unique IDs, names, supported kinds and positive finite SI durations.");
    }
    phaseIds.add(phaseId);
    normalizedDurations.push(duration);
    total += duration;
    if (index < phases.length - 1) precedingDuration += duration;
    if (!Number.isFinite(total) || !Number.isFinite(precedingDuration)) {
      return failure("Mission phase duration sum exceeds the finite Float64 range.");
    }

    if (Array.isArray(eventsAtEnd)) {
      for (const event of eventsAtEnd) {
        if (!isRecord(event)) {
          return failure("Mission boundary event entries must be non-null objects.");
        }
        const eventId = event["id"];
        const eventType = event["type"];
        if (
          !isNonEmptyString(eventId) ||
          !isNonEmptyString(eventType) ||
          eventIds.has(eventId)
        ) {
          return failure("Mission boundary events require unique non-empty IDs and event types.");
        }
        eventIds.add(eventId);
      }
    }
  }

  const normalizedFinalDuration = targetElapsed - precedingDuration;
  if (!Number.isFinite(normalizedFinalDuration) || normalizedFinalDuration <= 0) {
    return failure(
      "The final mission phase must retain a positive finite duration after endpoint normalization.",
      "simulation.invalid-time",
    );
  }

  normalizedDurations[normalizedDurations.length - 1] = normalizedFinalDuration;
  let normalizedElapsed = 0;
  for (const duration of normalizedDurations) {
    const nextElapsed = normalizedElapsed + duration;
    if (!Number.isFinite(nextElapsed) || nextElapsed <= normalizedElapsed) {
      return failure(
        "Every normalized mission phase must advance the representable Float64 elapsed time.",
        "simulation.invalid-time",
      );
    }
    normalizedElapsed = nextElapsed;
  }
  if (normalizedElapsed !== targetElapsed) {
    return failure(
      "Normalized mission phase boundaries must terminate at the exact requested elapsed run instant.",
      "simulation.invalid-time",
    );
  }

  const tolerance = 16 * Number.EPSILON * Math.max(1, Math.abs(total), Math.abs(targetElapsed), phases.length);
  if (Math.abs(total - targetElapsed) > tolerance) {
    return failure("Mission phase durations must cover the complete requested elapsed run interval.", "simulation.invalid-time");
  }

  const dataIds = new Set<string>();
  for (const source of dataSources) {
    if (!isRecord(source)) {
      return failure("Mission data-source entries must be non-null objects.");
    }
    const sourceId = source["id"];
    const sourceVersion = source["version"];
    const sourceUri = source["uri"];
    const checksum = source["checksum"];
    if (
      !isNonEmptyString(sourceId) ||
      !isNonEmptyString(sourceVersion) ||
      !isNonEmptyString(sourceUri) ||
      (checksum !== undefined && !isNonEmptyString(checksum)) ||
      dataIds.has(sourceId)
    ) {
      return failure("Mission data sources require unique IDs, non-empty versions and source URIs, and a non-empty checksum when supplied.");
    }
    dataIds.add(sourceId);
  }
  return undefined;
}

function normalizedPhases(plan: MissionExecutionPlan): readonly MissionPhase[] {
  const output = plan.phases.map((phase) => ({ ...phase }));
  let preceding = 0;
  for (let index = 0; index < output.length - 1; index += 1) {
    preceding += Number(output[index]!.duration);
  }
  const last = output.length - 1;
  output[last] = {
    ...output[last]!,
    duration: si.seconds(Number(plan.createRun.endAt.elapsed) - preceding),
  };
  return Object.freeze(output.map((phase) => Object.freeze({
    ...phase,
    ...(phase.eventsAtEnd === undefined ? {} : { eventsAtEnd: Object.freeze([...phase.eventsAtEnd]) }),
  })));
}


function isTimeInstant(value: unknown): value is TimeInstant {
  if (!isRecord(value)) return false;
  const epoch = value["epoch"];
  if (!isRecord(epoch)) return false;
  return (
    isNonEmptyString(epoch["iso8601"]) &&
    isSupportedTimeStandard(epoch["standard"]) &&
    typeof value["elapsed"] === "number" &&
    Number.isFinite(value["elapsed"]) &&
    value["elapsed"] >= 0
  );
}

function isSimulationSnapshot(value: unknown): value is SimulationSnapshot {
  if (!isRecord(value)) return false;
  const state = value["state"];
  if (!isRecord(state)) return false;
  const at = state["at"];
  const vehicles = state["vehicles"];
  const extensions = state["extensions"];
  if (!isTimeInstant(at) || !isRecord(extensions) || !Array.isArray(vehicles)) return false;
  return (
    isNonEmptyString(value["simulationId"]) &&
    isNonEmptyString(value["scenarioId"]) &&
    Number.isSafeInteger(value["sequence"]) &&
    Number(value["sequence"]) >= 0 &&
    vehicles.every(isRecord) &&
    Object.isFrozen(value) &&
    Object.isFrozen(state) &&
    Object.isFrozen(at) &&
    Object.isFrozen(vehicles) &&
    Object.isFrozen(extensions)
  );
}

function isSimulationRun(value: unknown): value is SimulationRun {
  if (!isRecord(value)) return false;
  const metadata = value["metadata"];
  if (!isRecord(metadata)) return false;
  const status = value["status"];
  const modelExecutionOrder = metadata["modelExecutionOrder"];
  const modelVersions = metadata["modelVersions"];
  const pendingEventIds = metadata["pendingEventIds"];
  const processedEventIds = metadata["processedEventIds"];
  return (
    isNonEmptyString(value["id"]) &&
    isNonEmptyString(value["scenarioId"]) &&
    (status === "created" || status === "running" || status === "completed" ||
      status === "failed" || status === "cancelled") &&
    isSimulationSnapshot(value["snapshot"]) &&
    metadata["deterministic"] === true &&
    isNonEmptyString(metadata["kernelVersion"]) &&
    isTimeInstant(metadata["requestedEndAt"]) &&
    Number.isSafeInteger(metadata["advanceCount"]) &&
    Number(metadata["advanceCount"]) >= 0 &&
    Array.isArray(modelExecutionOrder) &&
    modelExecutionOrder.every(isNonEmptyString) &&
    Array.isArray(modelVersions) &&
    modelVersions.every((entry: unknown) =>
      isRecord(entry) && isNonEmptyString(entry["id"]) && isNonEmptyString(entry["version"])) &&
    Array.isArray(pendingEventIds) &&
    pendingEventIds.every(isNonEmptyString) &&
    Array.isArray(processedEventIds) &&
    processedEventIds.every(isNonEmptyString) &&
    Object.isFrozen(value) &&
    Object.isFrozen(value["snapshot"]) &&
    Object.isFrozen(metadata)
  );
}

function isMissionExecutionCheckpoint(value: unknown): value is MissionExecutionCheckpoint {
  if (!isRecord(value)) return false;
  const snapshots = value["snapshots"];
  if (!Array.isArray(snapshots)) return false;
  return (
    value["schemaVersion"] === "symulator-mission-checkpoint-v1" &&
    isNonEmptyString(value["missionId"]) &&
    isNonEmptyString(value["missionVersion"]) &&
    isNonEmptyString(value["manifestFingerprint"]) &&
    Number.isSafeInteger(value["nextPhaseIndex"]) &&
    Number(value["nextPhaseIndex"]) >= 0 &&
    isSimulationRun(value["run"]) &&
    snapshots.every(isSimulationSnapshot) &&
    Object.isFrozen(value) &&
    Object.isFrozen(snapshots)
  );
}

function sameEpoch(left: TimeInstant["epoch"], right: TimeInstant["epoch"]): boolean {
  return left.iso8601 === right.iso8601 && left.standard === right.standard;
}

function sameStringSequence(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function expectedProcessedEventIds(
  phases: readonly MissionPhase[],
  completedPhaseCount: number,
): readonly string[] {
  const output: string[] = [];
  for (let index = 0; index < completedPhaseCount; index += 1) {
    const phase = phases[index];
    if (phase === undefined) break;
    const events = [...(phase.eventsAtEnd ?? [])].sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
    for (const event of events) output.push(event.id);
  }
  return output;
}

interface ValidatedCheckpoint {
  readonly phases: readonly MissionPhase[];
  readonly manifest: ReplayManifest;
  readonly manifestFingerprint: string;
}

/**
 * Validate both the immutable checkpoint prefix and the exact in-memory
 * runtime state before any event is scheduled or phase is advanced.
 */
async function validateCheckpoint(
  runtime: DeterministicSimulationRuntime,
  plan: MissionExecutionPlan,
  rawCheckpoint: unknown,
): Promise<Result<ValidatedCheckpoint, DomainError>> {
  const invalidPlan = validatePlan(plan);
  if (invalidPlan !== undefined) return err(invalidPlan);
  if (!isMissionExecutionCheckpoint(rawCheckpoint)) {
    return err(failure("Mission checkpoint must be an immutable checkpoint returned by beginMissionPlan or resumeMissionPlan.", "simulation.invalid-state"));
  }

  const checkpoint = rawCheckpoint;
  const phases = normalizedPhases(plan);
  const phaseIndex = checkpoint.nextPhaseIndex;
  if (
    checkpoint.missionId !== plan.missionId ||
    checkpoint.missionVersion !== plan.missionVersion ||
    phaseIndex >= phases.length ||
    checkpoint.snapshots.length !== phaseIndex + 1
  ) {
    return err(failure("Mission checkpoint identity or phase prefix does not match the supplied mission plan.", "simulation.invalid-state"));
  }

  const run = checkpoint.run;
  const expectedStatus = phaseIndex === 0 ? "created" : "running";
  if (
    run.id !== plan.createRun.runId ||
    run.scenarioId !== plan.createRun.scenario.id ||
    run.status !== expectedStatus ||
    run.metadata.advanceCount !== phaseIndex ||
    run.metadata.pendingEventIds.length !== 0 ||
    !sameStringSequence(
      run.metadata.processedEventIds,
      expectedProcessedEventIds(phases, phaseIndex),
    )
  ) {
    return err(failure("Mission checkpoint run lifecycle or event history is inconsistent with its committed phase prefix.", "simulation.invalid-state"));
  }

  let expectedElapsed = 0;
  for (let index = 0; index < checkpoint.snapshots.length; index += 1) {
    const snapshot = checkpoint.snapshots[index];
    if (
      snapshot === undefined ||
      snapshot.simulationId !== plan.createRun.simulationId ||
      snapshot.scenarioId !== plan.createRun.scenario.id ||
      snapshot.sequence !== index ||
      !sameEpoch(snapshot.state.at.epoch, plan.createRun.scenario.epoch) ||
      snapshot.state.at.elapsed !== expectedElapsed
    ) {
      return err(failure("Mission checkpoint snapshots must form the exact committed phase-boundary prefix.", "simulation.invalid-state"));
    }
    if (index < phaseIndex) {
      const phase = phases[index];
      if (phase === undefined) {
        return err(failure("Mission checkpoint references a missing completed phase.", "simulation.invalid-state"));
      }
      expectedElapsed += Number(phase.duration);
    }
  }

  const lastSnapshot = checkpoint.snapshots[checkpoint.snapshots.length - 1];
  if (lastSnapshot === undefined || run.snapshot !== lastSnapshot) {
    return err(failure("Mission checkpoint must retain the exact current runtime snapshot object.", "simulation.invalid-state"));
  }

  const manifest = createReplayManifest(plan, run.metadata, phases);
  if (!manifest.ok) return manifest;
  const manifestHash = replayManifestFingerprint(manifest.value);
  if (!manifestHash.ok) return manifestHash;
  if (manifestHash.value !== checkpoint.manifestFingerprint) {
    return err(failure("Mission checkpoint replay manifest does not match the supplied plan and runtime model versions.", "simulation.invalid-state"));
  }

  const currentRun = await runtime.getRun(run.id);
  if (!currentRun.ok) return currentRun;
  if (currentRun.value !== run) {
    return err(failure("Mission checkpoint is stale or belongs to a different in-memory runtime instance.", "simulation.invalid-state"));
  }

  return ok(Object.freeze({
    phases,
    manifest: manifest.value,
    manifestFingerprint: manifestHash.value,
  }));
}

function createCheckpoint(
  plan: MissionExecutionPlan,
  run: SimulationRun,
  manifestFingerprint: string,
  nextPhaseIndex: number,
  snapshots: readonly SimulationSnapshot[],
): MissionExecutionCheckpoint {
  return Object.freeze({
    schemaVersion: "symulator-mission-checkpoint-v1",
    missionId: plan.missionId,
    missionVersion: plan.missionVersion,
    manifestFingerprint,
    nextPhaseIndex,
    snapshots: Object.freeze([...snapshots]),
    run,
  });
}

function createOutcome(
  plan: MissionExecutionPlan,
  run: SimulationRun,
  snapshots: readonly SimulationSnapshot[],
  manifest: ReplayManifest,
  manifestFingerprint: string,
  status: "completed" | "failed",
  failureResult?: DomainError,
  failedPhaseIndex?: number,
  failedEventId?: string,
): Result<MissionExecutionOutcome, DomainError> {
  const evidence = createReplayEvidence(manifest, snapshots, status);
  if (!evidence.ok) return evidence;
  return ok(Object.freeze({
    missionId: plan.missionId,
    missionVersion: plan.missionVersion,
    status,
    run,
    snapshots: Object.freeze([...snapshots]),
    replayManifest: manifest,
    replayManifestFingerprint: manifestFingerprint,
    replayEvidence: evidence.value,
    ...(failedPhaseIndex === undefined ? {} : { failedPhaseIndex }),
    ...(failedEventId === undefined ? {} : { failedEventId }),
    ...(failureResult === undefined ? {} : { failure: failureResult }),
  }));
}

async function terminalRunAfterFailure(
  runtime: DeterministicSimulationRuntime,
  runId: SimulationRun["id"],
): Promise<Result<SimulationRun, DomainError>> {
  const current = await runtime.getRun(runId);
  if (!current.ok) return current;
  if (current.value.status === "failed" || current.value.status === "cancelled") {
    return current;
  }
  if (current.value.status === "created" || current.value.status === "running") {
    return runtime.cancelRun(runId);
  }
  return err(failure("A failed mission phase unexpectedly left the runtime run completed.", "simulation.invalid-state"));
}

/**
 * Create the run and an initial phase-boundary checkpoint. The returned
 * checkpoint can be held while the caller pauses mission execution.
 */
export async function beginMissionPlan(
  runtime: DeterministicSimulationRuntime,
  plan: MissionExecutionPlan,
): Promise<Result<MissionExecutionCheckpoint, DomainError>> {
  const invalid = validatePlan(plan);
  if (invalid !== undefined) return err(invalid);

  const created = await runtime.createRun(plan.createRun);
  if (!created.ok) return created;
  const phases = normalizedPhases(plan);
  const manifest = createReplayManifest(plan, created.value.metadata, phases);
  if (!manifest.ok) {
    const cancelled = await runtime.cancelRun(created.value.id);
    return cancelled.ok ? manifest : err(cancelled.error);
  }
  const manifestHash = replayManifestFingerprint(manifest.value);
  if (!manifestHash.ok) {
    const cancelled = await runtime.cancelRun(created.value.id);
    return cancelled.ok ? manifestHash : err(cancelled.error);
  }

  const checkpoint = createCheckpoint(
    plan,
    created.value,
    manifestHash.value,
    0,
    [created.value.snapshot],
  );
  const verified = await validateCheckpoint(runtime, plan, checkpoint);
  if (!verified.ok) {
    const cancelled = await runtime.cancelRun(created.value.id);
    return cancelled.ok ? verified : err(cancelled.error);
  }
  return ok(checkpoint);
}

/**
 * Execute exactly one phase from a checkpoint. A successful non-final phase
 * returns a new checkpoint; the caller pauses by retaining it and resumes by
 * calling this function again. The same in-memory runtime must remain the sole
 * owner of the run between calls.
 */
export async function resumeMissionPlan(
  runtime: DeterministicSimulationRuntime,
  plan: MissionExecutionPlan,
  rawCheckpoint: MissionExecutionCheckpoint,
): Promise<Result<MissionExecutionProgress, DomainError>> {
  const validated = await validateCheckpoint(runtime, plan, rawCheckpoint);
  if (!validated.ok) return validated;

  const checkpoint = rawCheckpoint;
  const phaseIndex = checkpoint.nextPhaseIndex;
  const phase = validated.value.phases[phaseIndex];
  if (phase === undefined) {
    return err(failure("Mission checkpoint has no remaining phase to execute.", "simulation.invalid-state"));
  }

  const currentElapsed = checkpoint.run.snapshot.state.at.elapsed;
  const boundaryElapsed = currentElapsed + Number(phase.duration);
  if (!Number.isFinite(boundaryElapsed) || boundaryElapsed <= currentElapsed) {
    return err(failure("Mission phase boundary does not advance representable Float64 elapsed time.", "simulation.invalid-time"));
  }
  const boundary: TimeInstant = Object.freeze({
    epoch: Object.freeze({ ...plan.createRun.scenario.epoch }),
    elapsed: si.seconds(boundaryElapsed),
  });

  for (const eventPlan of phase.eventsAtEnd ?? []) {
    const event = {
      id: eventPlan.id,
      type: eventPlan.type,
      at: boundary,
      ...(eventPlan.payload === undefined ? {} : { payload: eventPlan.payload }),
    };
    const scheduled = await runtime.scheduleEvent({ runId: checkpoint.run.id, event });
    if (!scheduled.ok) {
      const terminal = await terminalRunAfterFailure(runtime, checkpoint.run.id);
      if (!terminal.ok) return terminal;
      const outcome = createOutcome(
        plan,
        terminal.value,
        checkpoint.snapshots,
        validated.value.manifest,
        validated.value.manifestFingerprint,
        "failed",
        scheduled.error,
        phaseIndex,
        eventPlan.id,
      );
      return outcome.ok
        ? ok(Object.freeze({ status: "failed", outcome: outcome.value }))
        : outcome;
    }
  }

  const advanced = await runtime.advance({
    runId: checkpoint.run.id,
    duration: phase.duration,
  });
  if (!advanced.ok) {
    const terminal = await terminalRunAfterFailure(runtime, checkpoint.run.id);
    if (!terminal.ok) return terminal;
    const outcome = createOutcome(
      plan,
      terminal.value,
      checkpoint.snapshots,
      validated.value.manifest,
      validated.value.manifestFingerprint,
      "failed",
      advanced.error,
      phaseIndex,
    );
    return outcome.ok
      ? ok(Object.freeze({ status: "failed", outcome: outcome.value }))
      : outcome;
  }

  const nextPhaseIndex = phaseIndex + 1;
  const nextSnapshots = Object.freeze([...checkpoint.snapshots, advanced.value.snapshot]);
  if (nextPhaseIndex === validated.value.phases.length) {
    if (advanced.value.status !== "completed") {
      return err(failure("The final mission phase did not complete the requested runtime interval.", "simulation.invalid-state"));
    }
    const outcome = createOutcome(
      plan,
      advanced.value,
      nextSnapshots,
      validated.value.manifest,
      validated.value.manifestFingerprint,
      "completed",
    );
    return outcome.ok
      ? ok(Object.freeze({ status: "completed", outcome: outcome.value }))
      : outcome;
  }

  if (advanced.value.status !== "running") {
    return err(failure("A non-final mission phase must leave the runtime run active.", "simulation.invalid-state"));
  }
  const nextCheckpoint = createCheckpoint(
    plan,
    advanced.value,
    validated.value.manifestFingerprint,
    nextPhaseIndex,
    nextSnapshots,
  );
  const nextValidation = await validateCheckpoint(runtime, plan, nextCheckpoint);
  if (!nextValidation.ok) return nextValidation;
  return ok(Object.freeze({ status: "paused", checkpoint: nextCheckpoint }));
}

/**
 * Convenience one-shot executor. It uses the same begin/resume state machine
 * as hosts that pause explicitly at phase boundaries.
 */
export async function executeMissionPlan(
  runtime: DeterministicSimulationRuntime,
  plan: MissionExecutionPlan,
): Promise<Result<MissionExecutionOutcome, DomainError>> {
  const started = await beginMissionPlan(runtime, plan);
  if (!started.ok) return started;

  let progress = await resumeMissionPlan(runtime, plan, started.value);
  while (true) {
    if (!progress.ok) return progress;
    if (progress.value.status !== "paused") {
      return ok(progress.value.outcome);
    }
    progress = await resumeMissionPlan(runtime, plan, progress.value.checkpoint);
  }
}
