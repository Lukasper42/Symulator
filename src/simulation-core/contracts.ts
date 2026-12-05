import type {
  JsonObject,
  JsonValue,
  ModelId,
  ScenarioId,
  SimulationId,
  SimulationRunId,
} from "../foundation/index.js";
import type { DomainError, Epoch, Result, Seconds, TimeInstant } from "../foundation/index.js";
import type { VehicleDefinition, VehicleState } from "../vehicle-models/index.js";

export type SimulationRunStatus =
  | "created"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * A scenario is an immutable, versionable input to a run. Model configuration
 * is JSON-compatible so it can be frozen and reproduced without adapter state.
 */
export interface SimulationScenario {
  readonly id: ScenarioId;
  readonly name: string;
  readonly epoch: Epoch;
  readonly vehicleDefinitions: readonly VehicleDefinition[];
  readonly initialVehicleStates: readonly VehicleState[];
  readonly modelConfiguration: Readonly<Record<string, JsonValue>>;
}

/** Immutable state captured at one explicit instant. */
export interface SimulationState {
  readonly at: TimeInstant;
  readonly vehicles: readonly VehicleState[];
  readonly extensions: JsonObject;
}

export interface SimulationSnapshot {
  readonly simulationId: SimulationId;
  readonly scenarioId: ScenarioId;
  /** Monotonically increasing count of successfully published advance calls. */
  readonly sequence: number;
  readonly state: SimulationState;
}

export interface SimulationModelVersion {
  readonly id: ModelId;
  readonly version: string;
}

/**
 * Reproducibility information contains only deterministic input/configuration
 * facts. Wall-clock timestamps and generated random identifiers are excluded.
 */
export interface SimulationRunMetadata {
  readonly deterministic: true;
  readonly kernelVersion: string;
  readonly requestedEndAt: TimeInstant;
  readonly modelExecutionOrder: readonly ModelId[];
  readonly modelVersions: readonly SimulationModelVersion[];
  readonly advanceCount: number;
  readonly pendingEventIds: readonly string[];
  readonly processedEventIds: readonly string[];
}

export interface SimulationRun {
  readonly id: SimulationRunId;
  readonly scenarioId: ScenarioId;
  readonly status: SimulationRunStatus;
  readonly snapshot: SimulationSnapshot;
  readonly metadata: SimulationRunMetadata;
}

export interface CreateSimulationRunRequest {
  readonly simulationId: SimulationId;
  /** Caller-supplied ID keeps run creation deterministic and replayable. */
  readonly runId: SimulationRunId;
  readonly scenario: SimulationScenario;
  readonly endAt: TimeInstant;
}

export interface AdvanceSimulationRequest {
  readonly runId: SimulationRunId;
  /** Positive elapsed SI duration. The runtime never silently clamps it. */
  readonly duration: Seconds;
}

export interface ScheduleSimulationEventRequest {
  readonly runId: SimulationRunId;
  readonly event: SimulationEvent;
}

export interface SimulationEvent {
  readonly id: string;
  readonly type: string;
  readonly at: TimeInstant;
  readonly payload?: JsonValue;
}

/**
 * Model dependencies are explicit. The runtime computes a deterministic
 * topological order and rejects missing dependencies and dependency cycles.
 */
export interface SimulationModelDescriptor {
  readonly id: ModelId;
  readonly role: "environment" | "vehicle" | "force" | "integrator" | "custom";
  readonly version: string;
  readonly dependsOn?: readonly ModelId[];
  readonly eventTypes?: readonly string[];
}

export interface SimulationModelContext {
  readonly scenario: SimulationScenario;
  readonly state: SimulationState;
  readonly from: TimeInstant;
  readonly to: TimeInstant;
  readonly duration: Seconds;
  /** Omitted when this model has no scenario configuration. */
  readonly configuration?: JsonValue;
}

export interface SimulationEventContext {
  readonly scenario: SimulationScenario;
  readonly state: SimulationState;
  readonly event: SimulationEvent;
}

/**
 * A synchronous, deterministic state transformer. Implementations must be
 * pure: no wall-clock reads, random inputs, I/O, hidden mutable state, or
 * mutation of the supplied frozen context. Return a new state retaining the
 * context.state timestamp; the kernel advances all state timestamps to context.to
 * only after every model has completed that interval.
 */
export interface SimulationModel extends SimulationModelDescriptor {
  advance(context: SimulationModelContext): Result<SimulationState, DomainError>;
  handleEvent?(context: SimulationEventContext): Result<SimulationState, DomainError>;
}

/**
 * Smallest composable simulation execution boundary. No renderer, UI, storage,
 * or transport dependency is permitted in implementations of this interface.
 */
export interface SimulationRuntime {
  createRun(request: CreateSimulationRunRequest): Promise<Result<SimulationRun, DomainError>>;
  advance(request: AdvanceSimulationRequest): Promise<Result<SimulationRun, DomainError>>;
}

/** Extended read/event/lifecycle port implemented by the deterministic kernel. */
export interface DeterministicSimulationRuntime extends SimulationRuntime {
  getRun(runId: SimulationRunId): Promise<Result<SimulationRun, DomainError>>;
  scheduleEvent(
    request: ScheduleSimulationEventRequest,
  ): Promise<Result<SimulationRun, DomainError>>;
  cancelRun(runId: SimulationRunId): Promise<Result<SimulationRun, DomainError>>;
}
