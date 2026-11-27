import { compareTimeInstants, createEpoch, createTimeInstant, err, ok } from "../foundation/index.js";
import type { DomainError, Epoch, Result, TimeInstant, TimeStandard } from "../foundation/index.js";
import { validateMissionConfiguration } from "../configuration/index.js";
import type { MissionConfiguration } from "../configuration/index.js";
import type { DormandPrince54Statistics } from "../numerical-integration/index.js";
import { restoreTelemetryArchive } from "../telemetry/index.js";
import type { TelemetryArchive } from "../telemetry/index.js";

export const MISSION_RESULT_DOCUMENT_FORMAT = "symulator-mission-result" as const;
export const MISSION_RESULT_DOCUMENT_SCHEMA_VERSION = "1" as const;

export interface MissionResultIntegrationSummary {
  readonly status: "completed" | "event";
  readonly finalAt: TimeInstant;
  readonly statistics: DormandPrince54Statistics;
  readonly detectedEventId: string | null;
}

export interface MissionResultPayload {
  readonly missionDocument: unknown;
  readonly integration: MissionResultIntegrationSummary;
  readonly telemetryArchive: TelemetryArchive;
}

export interface RestoredMissionResult {
  readonly configuration: MissionConfiguration;
  readonly warnings: readonly string[];
  readonly integration: MissionResultIntegrationSummary;
  readonly telemetryArchive: TelemetryArchive;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimeStandard(value: unknown): value is TimeStandard {
  return value === "UTC" || value === "TAI" || value === "TT" || value === "TDB";
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function failure(message: string, cause?: unknown): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "persistence.failed",
    message,
    ...(cause === undefined ? {} : { cause }),
  });
}

function parseTimeInstant(value: unknown): TimeInstant | undefined {
  if (!isRecord(value) || !isRecord(value.epoch)) return undefined;
  const iso8601 = value.epoch.iso8601;
  const standard = value.epoch.standard;
  const elapsed = value.elapsed;
  if (typeof iso8601 !== "string" || typeof elapsed !== "number" ||
      !Number.isFinite(elapsed) || elapsed < 0 || !isTimeStandard(standard)) {
    return undefined;
  }
  const epoch: Epoch = Object.freeze({ iso8601, standard });
  const validatedEpoch = createEpoch(epoch.iso8601, epoch.standard);
  if (!validatedEpoch.ok) return undefined;
  const instant = createTimeInstant(validatedEpoch.value, elapsed);
  return instant.ok ? instant.value : undefined;
}

function parseStatistics(value: unknown): DormandPrince54Statistics | undefined {
  if (!isRecord(value)) return undefined;
  const acceptedSteps = value.acceptedSteps;
  const rejectedSteps = value.rejectedSteps;
  const derivativeEvaluations = value.derivativeEvaluations;
  const eventEvaluations = value.eventEvaluations;
  const eventRootIterations = value.eventRootIterations;
  const lastAcceptedStepSeconds = value.lastAcceptedStepSeconds;
  const suggestedNextStepSeconds = value.suggestedNextStepSeconds;
  const maximumObservedErrorNorm = value.maximumObservedErrorNorm;
  if (!isNonNegativeSafeInteger(acceptedSteps) ||
      !isNonNegativeSafeInteger(rejectedSteps) ||
      !isNonNegativeSafeInteger(derivativeEvaluations) ||
      !isNonNegativeSafeInteger(eventEvaluations) ||
      !isNonNegativeSafeInteger(eventRootIterations) ||
      !isNonNegativeFinite(lastAcceptedStepSeconds) ||
      !isNonNegativeFinite(suggestedNextStepSeconds) ||
      !isNonNegativeFinite(maximumObservedErrorNorm)) {
    return undefined;
  }
  return Object.freeze({
    acceptedSteps,
    rejectedSteps,
    derivativeEvaluations,
    eventEvaluations,
    eventRootIterations,
    lastAcceptedStepSeconds,
    suggestedNextStepSeconds,
    maximumObservedErrorNorm,
  });
}

function parseIntegrationSummary(value: unknown): MissionResultIntegrationSummary | undefined {
  if (!isRecord(value)) return undefined;
  const status = value.status;
  const finalAt = parseTimeInstant(value.finalAt);
  const statistics = parseStatistics(value.statistics);
  const detectedEventId = value.detectedEventId;
  if ((status !== "completed" && status !== "event") ||
      finalAt === undefined || statistics === undefined) {
    return undefined;
  }
  let normalizedEventId: string | null;
  if (status === "completed") {
    if (detectedEventId !== null) return undefined;
    normalizedEventId = null;
  } else {
    if (typeof detectedEventId !== "string" || detectedEventId.trim().length === 0) {
      return undefined;
    }
    normalizedEventId = detectedEventId;
  }
  return Object.freeze({
    status,
    finalAt,
    statistics,
    detectedEventId: normalizedEventId,
  });
}

function sameInstant(left: TimeInstant, right: TimeInstant): boolean {
  return left.epoch.iso8601 === right.epoch.iso8601 &&
    left.epoch.standard === right.epoch.standard &&
    left.elapsed === right.elapsed;
}

/**
 * Validate a decoded mission-result payload after the host adapter has
 * verified the enclosing file format and its SHA-256 digest.
 *
 * The mission document is revalidated using the current mission schema and
 * the telemetry archive is restored through the normal telemetry boundary.
 * No implicit schema migration or time-standard conversion is performed.
 */
export async function restoreMissionResultPayload(
  raw: unknown,
): Promise<Result<RestoredMissionResult, DomainError>> {
  try {
    if (!isRecord(raw)) {
      return err(failure("Mission-result payload must be a JSON object."));
    }
    const mission = validateMissionConfiguration(raw.missionDocument);
    if (!mission.ok) return mission;

    const integration = parseIntegrationSummary(raw.integration);
    if (integration === undefined) {
      return err(failure("Mission-result integration summary is malformed."));
    }
    const restoredArchive = await restoreTelemetryArchive(raw.telemetryArchive);
    if (!restoredArchive.ok) return restoredArchive;
    const telemetryArchive = restoredArchive.value.archive();
    const configuration = mission.value.configuration;

    if (telemetryArchive.simulationId !== configuration.simulation.simulationId ||
        telemetryArchive.scenarioId !== configuration.simulation.scenarioId) {
      return err(failure("Mission-result telemetry identities do not match the validated mission configuration."));
    }

    const firstFrame = telemetryArchive.frames[0];
    const lastFrame = telemetryArchive.frames[telemetryArchive.frames.length - 1];
    if (firstFrame === undefined || lastFrame === undefined ||
        telemetryArchive.frames.length !== integration.statistics.acceptedSteps + 1 ||
        !sameInstant(firstFrame.snapshot.state.at, configuration.simulation.startAt) ||
        !sameInstant(lastFrame.snapshot.state.at, integration.finalAt)) {
      return err(failure("Mission-result telemetry does not match the integration start, endpoint, or accepted-step count."));
    }

    const finalAfterStart = compareTimeInstants(configuration.simulation.startAt, integration.finalAt);
    const finalBeforeEnd = compareTimeInstants(integration.finalAt, configuration.simulation.endAt);
    if (!finalAfterStart.ok || finalAfterStart.value > 0 ||
        !finalBeforeEnd.ok || finalBeforeEnd.value > 0 ||
        (integration.status === "completed" && finalBeforeEnd.value !== 0)) {
      return err(failure("Mission-result final instant is outside the configured mission interval or has an incompatible epoch."));
    }

    return ok(Object.freeze({
      configuration,
      warnings: mission.value.warnings,
      integration,
      telemetryArchive,
    }));
  } catch (cause) {
    return err(failure("Mission-result payload could not be validated and restored.", cause));
  }
}
