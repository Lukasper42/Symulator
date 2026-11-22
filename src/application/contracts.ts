import type { ConfigurationSource } from "../configuration/index.js";
import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { ConfigurationRepository } from "../persistence/index.js";
import type {
  AdvanceSimulationRequest,
  CreateSimulationRunRequest,
  SimulationRun,
  SimulationRuntime,
} from "../simulation-core/index.js";
import type { TelemetrySink } from "../telemetry/index.js";
import type { VisualizationPort } from "../visualization-3d/index.js";

/**
 * Composition boundary for delivery applications. The simulation core never
 * imports these outer ports; a host chooses which adapters to supply.
 */
export interface ApplicationDependencies {
  readonly simulationRuntime: SimulationRuntime;
  readonly configurationSource?: ConfigurationSource;
  readonly configurationRepository?: ConfigurationRepository;
  readonly telemetrySink?: TelemetrySink;
  readonly visualizationPort?: VisualizationPort;
}

/**
 * Use-case contract for a future CLI, service, desktop, or web host. It owns
 * orchestration only and contains no UI or rendering implementation.
 */
export interface SimulationApplication {
  createRun(request: CreateSimulationRunRequest): Promise<Result<SimulationRun, DomainError>>;
  advanceRun(request: AdvanceSimulationRequest): Promise<Result<SimulationRun, DomainError>>;
}
