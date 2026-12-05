import type { DomainError, Result } from "../foundation/index.js";
import type {
  AdvanceSimulationRequest,
  CreateSimulationRunRequest,
  SimulationRun,
  SimulationRuntime,
} from "../simulation-core/index.js";
import type { TelemetryFrame, TelemetrySink } from "../telemetry/index.js";
import type { VisualizationFrame, VisualizationPort } from "../visualization-3d/index.js";

/** Outcome of delivering one committed simulation run to an optional output port. */
export type OutputDeliveryStatus =
  | { readonly status: "not-configured" }
  | { readonly status: "published" }
  | { readonly status: "failed"; readonly error: DomainError };

/**
 * A successful core operation and its independent output-delivery outcomes.
 * Output failures do not roll back a run already committed by the simulation runtime.
 */
export interface ApplicationRunOutcome {
  readonly run: SimulationRun;
  readonly outputs: {
    readonly telemetry: OutputDeliveryStatus;
    readonly visualization: OutputDeliveryStatus;
  };
}

/**
 * Projects a committed run into application telemetry. Implementations must be
 * deterministic for the same run and must not mutate the supplied run.
 */
export type TelemetryFrameFactory = (
  run: SimulationRun,
) => Result<TelemetryFrame, DomainError>;

/**
 * Projects the same committed run and telemetry into renderer-neutral scene
 * data. Position, orientation, scale, frame and simulation instant must come
 * from actual domain data; adapters must not invent missing physical values.
 */
export type VisualizationFrameFactory = (
  run: SimulationRun,
  telemetry: TelemetryFrame,
) => Result<VisualizationFrame, DomainError>;

/** Dependencies supplied by a CLI, desktop, web, or headless host. */
export interface ApplicationDependencies {
  readonly simulationRuntime: SimulationRuntime;
  readonly telemetrySink?: TelemetrySink;
  readonly telemetryFrameFactory?: TelemetryFrameFactory;
  readonly visualizationPort?: VisualizationPort;
  readonly visualizationFrameFactory?: VisualizationFrameFactory;
}

/**
 * Application orchestration around the simulation runtime. Rendering and
 * transport remain replaceable outer ports and are never imported by the core.
 */
export interface SimulationApplication {
  createRun(
    request: CreateSimulationRunRequest,
  ): Promise<Result<ApplicationRunOutcome, DomainError>>;
  advanceRun(
    request: AdvanceSimulationRequest,
  ): Promise<Result<ApplicationRunOutcome, DomainError>>;
}
