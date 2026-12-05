import type { DomainError, JsonObject, JsonValue, Result, Seconds } from "../foundation/index.js";
import type {
  CreateSimulationRunRequest,
  DeterministicSimulationRuntime,
  SimulationEvent,
  SimulationModelVersion,
  SimulationRun,
  SimulationSnapshot,
} from "../simulation-core/index.js";

export type MissionPhaseKind =
  | "prelaunch"
  | "powered-flight"
  | "coast"
  | "stage-separation"
  | "payload"
  | "recovery"
  | "custom";

export interface MissionPhaseEvent {
  readonly id: string;
  readonly type: string;
  readonly payload?: JsonValue;
}

/** One named mission phase. Registered model event handlers run at its end boundary. */
export interface MissionPhase {
  readonly id: string;
  readonly name: string;
  readonly kind: MissionPhaseKind;
  readonly duration: Seconds;
  readonly eventsAtEnd?: readonly MissionPhaseEvent[];
}

export interface MissionDataSourceReference {
  readonly id: string;
  readonly version: string;
  readonly uri: string;
  readonly checksum?: string;
}

/** Complete, versioned mission input needed to diagnose and reproduce a run. */
export interface MissionExecutionPlan {
  readonly missionId: string;
  readonly missionVersion: string;
  readonly createRun: CreateSimulationRunRequest;
  readonly phases: readonly MissionPhase[];
  readonly solverSettings: JsonObject;
  readonly dataSources: readonly MissionDataSourceReference[];
}

export interface ReplayManifest {
  readonly schemaVersion: "symulator-replay-v1";
  readonly missionId: string;
  readonly missionVersion: string;
  readonly simulationId: string;
  readonly runId: string;
  readonly scenario: CreateSimulationRunRequest["scenario"];
  readonly endAt: CreateSimulationRunRequest["endAt"];
  readonly phases: readonly MissionPhase[];
  readonly solverSettings: JsonObject;
  readonly dataSources: readonly MissionDataSourceReference[];
  readonly kernelVersion: string;
  readonly modelExecutionOrder: readonly string[];
  readonly modelVersions: readonly { readonly id: string; readonly version: string }[];
}

export interface ReplayEvidence {
  readonly schemaVersion: "symulator-replay-evidence-v1";
  readonly missionStatus: "completed" | "failed";
  readonly manifestFingerprint: string;
  readonly snapshotCount: number;
  readonly firstSequence: number;
  readonly lastSequence: number;
  readonly finalElapsedSeconds: number;
  readonly snapshotFingerprints: readonly string[];
  readonly outputFingerprint: string;
}

export interface ReplayComparison {
  readonly inputMatches: boolean;
  readonly outputMatches: boolean;
  readonly matched: boolean;
}

export interface MissionExecutionOutcome {
  readonly missionId: string;
  readonly missionVersion: string;
  readonly status: "completed" | "failed";
  /** Current run; on failure its snapshot remains the last committed kernel state. */
  readonly run: SimulationRun;
  /** Initial snapshot followed by each successfully committed phase boundary. */
  readonly snapshots: readonly SimulationSnapshot[];
  readonly replayManifest: ReplayManifest;
  readonly replayManifestFingerprint: string;
  readonly replayEvidence: ReplayEvidence;
  readonly failedPhaseIndex?: number;
  readonly failedEventId?: string;
  readonly failure?: DomainError;
}


/**
 * In-process checkpoint at a committed mission phase boundary.
 *
 * The run object is the exact immutable object returned by the owning
 * DeterministicSimulationRuntime. Keep the same runtime and checkpoint object
 * in memory; this is not a process-restart or serialized restore format.
 */
export interface MissionExecutionCheckpoint {
  readonly schemaVersion: "symulator-mission-checkpoint-v1";
  readonly missionId: string;
  readonly missionVersion: string;
  readonly manifestFingerprint: string;
  /** Index of the next phase to execute. */
  readonly nextPhaseIndex: number;
  /** Initial snapshot followed by every committed phase-boundary snapshot. */
  readonly snapshots: readonly SimulationSnapshot[];
  readonly run: SimulationRun;
}

export type MissionExecutionProgress =
  | { readonly status: "paused"; readonly checkpoint: MissionExecutionCheckpoint }
  | { readonly status: "completed"; readonly outcome: MissionExecutionOutcome }
  | { readonly status: "failed"; readonly outcome: MissionExecutionOutcome };

export interface MissionExecutor {
  execute(
    runtime: DeterministicSimulationRuntime,
    plan: MissionExecutionPlan,
  ): Promise<Result<MissionExecutionOutcome, DomainError>>;
}

export type MissionEvent = SimulationEvent;
