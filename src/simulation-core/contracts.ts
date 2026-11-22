import type {
  ModelId,
  ScenarioId,
  SimulationId,
  SimulationRunId,
} from "../foundation/index.js";
import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { Epoch, TimeInstant } from "../foundation/index.js";
import type { Seconds } from "../foundation/index.js";
import type { VehicleDefinition, VehicleState } from "../vehicle-models/index.js";

export type SimulationRunStatus =
  | "created"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * A scenario description owned by the simulation core. Models retain ownership
 * of their own typed configuration behind the modelConfiguration map.
 */
export interface SimulationScenario {
  readonly id: ScenarioId;
  readonly name: string;
  readonly epoch: Epoch;
  readonly vehicleDefinitions: readonly VehicleDefinition[];
  readonly initialVehicleStates: readonly VehicleState[];
  readonly modelConfiguration: Readonly<Record<string, unknown>>;
}

/** Immutable state captured at one explicit instant. */
export interface SimulationState {
  readonly at: TimeInstant;
  readonly vehicles: readonly VehicleState[];
  readonly extensions: Readonly<Record<string, unknown>>;
}

export interface SimulationSnapshot {
  readonly simulationId: SimulationId;
  readonly scenarioId: ScenarioId;
  readonly state: SimulationState;
}

export interface SimulationRun {
  readonly id: SimulationRunId;
  readonly scenarioId: ScenarioId;
  readonly status: SimulationRunStatus;
  readonly snapshot: SimulationSnapshot;
}

export interface CreateSimulationRunRequest {
  readonly simulationId: SimulationId;
  readonly scenario: SimulationScenario;
  readonly endAt: TimeInstant;
}

export interface AdvanceSimulationRequest {
  readonly runId: SimulationRunId;
  readonly duration: Seconds;
}

/**
 * Smallest composable simulation execution boundary. No renderer, UI, storage,
 * or transport dependency is permitted in implementations of this interface.
 */
export interface SimulationRuntime {
  createRun(request: CreateSimulationRunRequest): Promise<Result<SimulationRun, DomainError>>;
  advance(request: AdvanceSimulationRequest): Promise<Result<SimulationRun, DomainError>>;
}

/** Metadata for independently supplied simulation models. */
export interface SimulationModelDescriptor {
  readonly id: ModelId;
  readonly role: "environment" | "vehicle" | "force" | "integrator" | "custom";
  readonly version: string;
}
