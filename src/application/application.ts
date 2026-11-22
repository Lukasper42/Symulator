import { DOMAIN_ERROR_CODES, err, ok } from "../foundation/index.js";
import type { DomainError, Result } from "../foundation/index.js";
import type {
  AdvanceSimulationRequest,
  CreateSimulationRunRequest,
  SimulationRun,
} from "../simulation-core/index.js";
import type {
  ApplicationDependencies,
  ApplicationRunOutcome,
  OutputDeliveryStatus,
  SimulationApplication,
} from "./contracts.js";

const NOT_CONFIGURED: OutputDeliveryStatus = Object.freeze({
  status: "not-configured",
});
const PUBLISHED: OutputDeliveryStatus = Object.freeze({ status: "published" });

function domainFailure(
  code: DomainError["code"],
  message: string,
): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function isDomainError(candidate: unknown): candidate is DomainError {
  if (typeof candidate !== "object" || candidate === null) return false;
  if (!("name" in candidate) || !("code" in candidate) || !("message" in candidate)) {
    return false;
  }
  return candidate.name === "DomainError" &&
    typeof candidate.code === "string" &&
    DOMAIN_ERROR_CODES.some((code) => code === candidate.code) &&
    typeof candidate.message === "string";
}

function isResult<Value>(candidate: unknown): candidate is Result<Value, DomainError> {
  if (typeof candidate !== "object" || candidate === null || !("ok" in candidate)) {
    return false;
  }
  if (typeof candidate.ok !== "boolean") return false;
  if (candidate.ok) return "value" in candidate;
  return "error" in candidate && isDomainError(candidate.error);
}

function failed(error: DomainError): OutputDeliveryStatus {
  return Object.freeze({ status: "failed", error });
}

function invalidAdapterResult(adapter: string): DomainError {
  return domainFailure(
    "validation.failed",
    `${adapter} returned a value that does not satisfy the Result contract.`,
  );
}

function unexpectedAdapterFailure(adapter: string): DomainError {
  return domainFailure(
    "data.unavailable",
    `${adapter} threw unexpectedly while processing a committed simulation run.`,
  );
}

function project<Output>(
  adapter: string,
  operation: () => Result<Output, DomainError>,
): Result<Output, DomainError> {
  try {
    const result: unknown = operation();
    return isResult<Output>(result)
      ? result
      : err(invalidAdapterResult(adapter));
  } catch {
    return err(unexpectedAdapterFailure(adapter));
  }
}

async function publish(
  adapter: string,
  operation: () => Promise<Result<void, DomainError>>,
): Promise<OutputDeliveryStatus> {
  try {
    const result: unknown = await operation();
    if (!isResult<void>(result)) return failed(invalidAdapterResult(adapter));
    return result.ok ? PUBLISHED : failed(result.error);
  } catch {
    return failed(unexpectedAdapterFailure(adapter));
  }
}

async function deliverOutputs(
  run: SimulationRun,
  dependencies: ApplicationDependencies,
): Promise<ApplicationRunOutcome["outputs"]> {
  const telemetrySink = dependencies.telemetrySink;
  const visualizationPort = dependencies.visualizationPort;
  const telemetryConfigured = telemetrySink !== undefined;
  const visualizationConfigured = visualizationPort !== undefined;

  if (!telemetryConfigured && !visualizationConfigured) {
    return Object.freeze({
      telemetry: NOT_CONFIGURED,
      visualization: NOT_CONFIGURED,
    });
  }

  const telemetryFactory = dependencies.telemetryFrameFactory;
  if (telemetryFactory === undefined) {
    const error = domainFailure(
      "configuration.invalid",
      "An output port is configured without a telemetry frame factory.",
    );
    return Object.freeze({
      telemetry: telemetryConfigured ? failed(error) : NOT_CONFIGURED,
      visualization: visualizationConfigured ? failed(error) : NOT_CONFIGURED,
    });
  }

  const telemetryProjection = project(
    "Telemetry frame factory",
    () => telemetryFactory(run),
  );

  let telemetryStatus: OutputDeliveryStatus = NOT_CONFIGURED;
  if (telemetryConfigured) {
    telemetryStatus = telemetryProjection.ok
      ? await publish("Telemetry sink", () => telemetrySink.publish(telemetryProjection.value))
      : failed(telemetryProjection.error);
  }

  let visualizationStatus: OutputDeliveryStatus = NOT_CONFIGURED;
  if (visualizationConfigured) {
    if (!telemetryProjection.ok) {
      visualizationStatus = failed(telemetryProjection.error);
    } else {
      const visualizationFactory = dependencies.visualizationFrameFactory;
      if (visualizationFactory === undefined) {
        visualizationStatus = failed(domainFailure(
          "configuration.invalid",
          "A visualization port is configured without a visualization frame factory.",
        ));
      } else {
        const visualizationProjection = project(
          "Visualization frame factory",
          () => visualizationFactory(run, telemetryProjection.value),
        );
        visualizationStatus = visualizationProjection.ok
          ? await publish(
              "Visualization port",
              () => visualizationPort.publish(visualizationProjection.value),
            )
          : failed(visualizationProjection.error);
      }
    }
  }

  return Object.freeze({
    telemetry: telemetryStatus,
    visualization: visualizationStatus,
  });
}

async function executeRunOperation(
  operation: () => Promise<Result<SimulationRun, DomainError>>,
  dependencies: ApplicationDependencies,
): Promise<Result<ApplicationRunOutcome, DomainError>> {
  let runtimeResult: unknown;
  try {
    runtimeResult = await operation();
  } catch {
    return err(unexpectedAdapterFailure("Simulation runtime"));
  }

  if (!isResult<SimulationRun>(runtimeResult)) {
    return err(invalidAdapterResult("Simulation runtime"));
  }
  if (!runtimeResult.ok) return runtimeResult;

  const outputs = await deliverOutputs(runtimeResult.value, dependencies);
  return ok(Object.freeze({ run: runtimeResult.value, outputs }));
}

/**
 * Create a host-independent application composition root.
 *
 * The runtime commits the simulation state before output delivery starts.
 * Telemetry/rendering failures are therefore reported independently in the
 * outcome and never misrepresented as a rolled-back simulation operation.
 */
export function createSimulationApplication(
  dependencies: ApplicationDependencies,
): Result<SimulationApplication, DomainError> {
  if (typeof dependencies !== "object" || dependencies === null) {
    return err(domainFailure("configuration.invalid", "Application dependencies are required."));
  }

  const runtime = dependencies.simulationRuntime;
  if (typeof runtime !== "object" || runtime === null ||
      typeof runtime.createRun !== "function" || typeof runtime.advance !== "function") {
    return err(domainFailure(
      "configuration.invalid",
      "Application composition requires a simulation runtime with createRun and advance operations.",
    ));
  }

  const telemetrySink = dependencies.telemetrySink;
  if (telemetrySink !== undefined &&
      (typeof telemetrySink !== "object" || telemetrySink === null ||
       typeof telemetrySink.publish !== "function")) {
    return err(domainFailure("configuration.invalid", "Telemetry sink must implement publish."));
  }

  const visualizationPort = dependencies.visualizationPort;
  if (visualizationPort !== undefined &&
      (typeof visualizationPort !== "object" || visualizationPort === null ||
       typeof visualizationPort.publish !== "function")) {
    return err(domainFailure("configuration.invalid", "Visualization port must implement publish."));
  }

  const telemetryFrameFactory = dependencies.telemetryFrameFactory;
  if ((telemetrySink !== undefined || visualizationPort !== undefined) &&
      typeof telemetryFrameFactory !== "function") {
    return err(domainFailure(
      "configuration.invalid",
      "Telemetry and visualization output ports require a telemetry frame factory.",
    ));
  }

  const visualizationFrameFactory = dependencies.visualizationFrameFactory;
  if (visualizationPort !== undefined && typeof visualizationFrameFactory !== "function") {
    return err(domainFailure(
      "configuration.invalid",
      "A visualization output port requires a visualization frame factory.",
    ));
  }

  // Capture and freeze the selected ports so later mutation of the caller's
  // dependency object cannot silently redirect an already-created application.
  const stableRuntime = Object.freeze({
    createRun: runtime.createRun.bind(runtime),
    advance: runtime.advance.bind(runtime),
  });
  const stableTelemetrySink = telemetrySink === undefined
    ? undefined
    : Object.freeze({ publish: telemetrySink.publish.bind(telemetrySink) });
  const stableVisualizationPort = visualizationPort === undefined
    ? undefined
    : Object.freeze({ publish: visualizationPort.publish.bind(visualizationPort) });

  const stableDependencies: ApplicationDependencies = Object.freeze({
    simulationRuntime: stableRuntime,
    ...(stableTelemetrySink === undefined ? {} : { telemetrySink: stableTelemetrySink }),
    ...(telemetryFrameFactory === undefined ? {} : { telemetryFrameFactory }),
    ...(stableVisualizationPort === undefined ? {} : { visualizationPort: stableVisualizationPort }),
    ...(visualizationFrameFactory === undefined ? {} : { visualizationFrameFactory }),
  });

  const application: SimulationApplication = Object.freeze({
    createRun: (request: CreateSimulationRunRequest) => executeRunOperation(
      () => stableRuntime.createRun(request),
      stableDependencies,
    ),
    advanceRun: (request: AdvanceSimulationRequest) => executeRunOperation(
      () => stableRuntime.advance(request),
      stableDependencies,
    ),
  });

  return ok(application);
}
