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

function validatePlan(plan: MissionExecutionPlan): DomainError | undefined {
  if (
    typeof plan.missionId !== "string" || !plan.missionId.trim() ||
    typeof plan.missionVersion !== "string" || !plan.missionVersion.trim() ||
    !plan.createRun || !plan.createRun.scenario ||
    plan.createRun.scenario.epoch.iso8601 !== plan.createRun.endAt.epoch.iso8601 ||
    plan.createRun.scenario.epoch.standard !== plan.createRun.endAt.epoch.standard ||
    !Number.isFinite(plan.createRun.endAt.elapsed) || plan.createRun.endAt.elapsed <= 0 ||
    !Array.isArray(plan.phases) || plan.phases.length === 0 ||
    !Array.isArray(plan.dataSources) ||
    typeof plan.solverSettings !== "object" || plan.solverSettings === null || Array.isArray(plan.solverSettings)
  ) return failure("Mission plan requires identities, matching epochs, a positive end instant, phases, solver settings and data-source metadata.");

  const phaseIds = new Set<string>();
  const eventIds = new Set<string>();
  let total = 0;
  for (const phase of plan.phases) {
    if (
      typeof phase.id !== "string" || !phase.id.trim() ||
      typeof phase.name !== "string" || !phase.name.trim() ||
      !["prelaunch", "powered-flight", "coast", "stage-separation", "payload", "recovery", "custom"].includes(phase.kind) ||
      !Number.isFinite(phase.duration) || phase.duration <= 0 ||
      phaseIds.has(phase.id) ||
      (phase.eventsAtEnd !== undefined && !Array.isArray(phase.eventsAtEnd))
    ) return failure("Mission phases require unique IDs, names, supported kinds and positive finite SI durations.");
    phaseIds.add(phase.id);
    total += Number(phase.duration);
    if (!Number.isFinite(total)) return failure("Mission phase duration sum exceeds the finite Float64 range.");
    for (const event of phase.eventsAtEnd ?? []) {
      if (
        typeof event.id !== "string" || !event.id.trim() ||
        typeof event.type !== "string" || !event.type.trim() ||
        eventIds.has(event.id)
      ) return failure("Mission boundary events require unique non-empty IDs and event types.");
      eventIds.add(event.id);
    }
  }
  const target = Number(plan.createRun.endAt.elapsed);
  let precedingDuration = 0;
  for (let index = 0; index < plan.phases.length - 1; index += 1) {
    precedingDuration += Number(plan.phases[index]!.duration);
  }
  const normalizedFinalDuration = target - precedingDuration;
  if (!Number.isFinite(normalizedFinalDuration) || normalizedFinalDuration <= 0) {
    return failure(
      "The final mission phase must retain a positive finite duration after endpoint normalization.",
      "simulation.invalid-time",
    );
  }

  const tolerance = 16 * Number.EPSILON * Math.max(1, Math.abs(total), Math.abs(target), plan.phases.length);
  if (Math.abs(total - target) > tolerance) {
    return failure("Mission phase durations must cover the complete requested elapsed run interval.", "simulation.invalid-time");
  }

  const dataIds = new Set<string>();
  for (const source of plan.dataSources) {
    if (
      typeof source.id !== "string" || !source.id.trim() ||
      typeof source.version !== "string" || !source.version.trim() ||
      typeof source.uri !== "string" || !source.uri.trim() ||
      dataIds.has(source.id)
    ) return failure("Mission data sources require unique IDs, non-empty versions and source URIs.");
    dataIds.add(source.id);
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
