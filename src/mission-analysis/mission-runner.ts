import { err, ok, si } from "../foundation/index.js";
import type { DomainError, DomainErrorCode, Result, Seconds, SimulationRunId, TimeInstant } from "../foundation/index.js";
import type { DeterministicSimulationRuntime, SimulationRun } from "../simulation-core/index.js";
import type { MissionExecutionOutcome, MissionExecutionPlan, MissionPhase } from "./contracts.js";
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

async function currentRunAfterFailure(
  runtime: DeterministicSimulationRuntime,
  runId: SimulationRunId,
  previous: SimulationRun,
): Promise<SimulationRun> {
  const fetched = await runtime.getRun(runId);
  return fetched.ok ? fetched.value : previous;
}

/**
 * Run a mission as explicit phases. A phase's planned events are scheduled at
 * its end instant and dispatched by registered deterministic model handlers.
 */
export async function executeMissionPlan(
  runtime: DeterministicSimulationRuntime,
  plan: MissionExecutionPlan,
): Promise<Result<MissionExecutionOutcome, DomainError>> {
  const invalid = validatePlan(plan);
  if (invalid !== undefined) return err(invalid);

  const created = await runtime.createRun(plan.createRun);
  if (!created.ok) return created;
  const phases = normalizedPhases(plan);
  const manifest = createReplayManifest(plan, created.value.metadata, phases);
  if (!manifest.ok) {
    await runtime.cancelRun(created.value.id);
    return manifest;
  }
  const manifestHash = replayManifestFingerprint(manifest.value);
  if (!manifestHash.ok) {
    await runtime.cancelRun(created.value.id);
    return manifestHash;
  }

  const snapshots = [created.value.snapshot];
  let run = created.value;
  let elapsed = 0;
  let failureResult: DomainError | undefined;
  let failedPhaseIndex: number | undefined;
  let failedEventId: string | undefined;

  for (let phaseIndex = 0; phaseIndex < phases.length; phaseIndex += 1) {
    const phase = phases[phaseIndex]!;
    elapsed += Number(phase.duration);
    const boundary: TimeInstant = Object.freeze({
      epoch: Object.freeze({ ...plan.createRun.scenario.epoch }),
      elapsed: si.seconds(elapsed),
    });

    for (const eventPlan of phase.eventsAtEnd ?? []) {
      const event = {
        id: eventPlan.id,
        type: eventPlan.type,
        at: boundary,
        ...(eventPlan.payload === undefined ? {} : { payload: eventPlan.payload }),
      };
      const scheduled = await runtime.scheduleEvent({ runId: run.id, event });
      if (!scheduled.ok) {
        failureResult = scheduled.error;
        failedPhaseIndex = phaseIndex;
        failedEventId = eventPlan.id;
        await runtime.cancelRun(run.id);
        run = await currentRunAfterFailure(runtime, run.id, run);
        break;
      }
      run = scheduled.value;
    }
    if (failureResult !== undefined) break;

    const advanced = await runtime.advance({
      runId: run.id,
      duration: phase.duration as Seconds,
    });
    if (!advanced.ok) {
      failureResult = advanced.error;
      failedPhaseIndex = phaseIndex;
      run = await currentRunAfterFailure(runtime, run.id, run);
      break;
    }
    run = advanced.value;
    snapshots.push(run.snapshot);
  }

  const status = failureResult === undefined && run.status === "completed" ? "completed" : "failed";
  const evidence = createReplayEvidence(manifest.value, snapshots, status);
  if (!evidence.ok) return evidence;

  return ok(Object.freeze({
    missionId: plan.missionId,
    missionVersion: plan.missionVersion,
    status,
    run,
    snapshots: Object.freeze(snapshots.slice()),
    replayManifest: manifest.value,
    replayManifestFingerprint: manifestHash.value,
    replayEvidence: evidence.value,
    ...(failedPhaseIndex === undefined ? {} : { failedPhaseIndex }),
    ...(failedEventId === undefined ? {} : { failedEventId }),
    ...(failureResult === undefined ? {} : { failure: failureResult }),
  }));
}
