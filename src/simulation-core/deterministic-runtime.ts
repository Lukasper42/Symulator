import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  DomainErrorCode,
  Result,
  SimulationRunId,
  TimeInstant,
} from "../foundation/index.js";
import type {
  AdvanceSimulationRequest,
  CreateSimulationRunRequest,
  DeterministicSimulationRuntime as DeterministicSimulationRuntimePort,
  SimulationEvent,
  SimulationEventContext,
  SimulationModel,
  SimulationModelContext,
  SimulationModelVersion,
  SimulationRun,
  SimulationRunMetadata,
  SimulationScenario,
  SimulationSnapshot,
  SimulationState,
} from "./contracts.js";

const KERNEL_VERSION = "1.0.0";

interface StoredRun {
  readonly run: SimulationRun;
  readonly pendingEvents: readonly SimulationEvent[];
}

function domainError(
  code: DomainErrorCode,
  message: string,
  context?: Readonly<Record<string, unknown>>,
): DomainError {
  return Object.freeze({
    name: "DomainError",
    code,
    message,
    ...(context === undefined ? {} : { context: Object.freeze({ ...context }) }),
  });
}

function sameEpoch(left: TimeInstant["epoch"], right: TimeInstant["epoch"]): boolean {
  return left.iso8601 === right.iso8601 && left.standard === right.standard;
}

function sameInstant(left: TimeInstant, right: TimeInstant): boolean {
  return sameEpoch(left.epoch, right.epoch) && left.elapsed === right.elapsed;
}

function validInstant(value: TimeInstant): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.epoch?.iso8601 === "string" &&
    value.epoch.iso8601.trim().length > 0 &&
    ["UTC", "TAI", "TT", "TDB"].includes(value.epoch.standard) &&
    Number.isFinite(value.elapsed) &&
    value.elapsed >= 0
  );
}

/**
 * Clone and freeze plain data graphs. This prevents callers and model code from
 * mutating a published state through retained references. Cycles, accessors,
 * class instances, non-finite numbers, and executable values are rejected.
 */
function cloneAndFreeze<T>(value: T, ancestors = new WeakSet<object>()): T {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "undefined"
  ) {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Simulation data must contain only finite numbers.");
    }
    return value;
  }

  if (typeof value !== "object") {
    throw new TypeError("Simulation data must be plain, serializable data.");
  }

  if (ancestors.has(value)) {
    throw new TypeError("Simulation data must not contain circular references.");
  }

  ancestors.add(value);
  let copy: object;

  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) {
        throw new TypeError("Simulation arrays must not contain sparse entries.");
      }
      items.push(cloneAndFreeze(value[index], ancestors));
    }
    copy = items;
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Simulation objects must use plain object prototypes.");
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError("Simulation objects must not contain symbol properties.");
    }

    const output = Object.create(prototype) as Record<string, unknown>;
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor)) {
        throw new TypeError("Simulation objects must not contain getters or setters.");
      }
      Object.defineProperty(output, key, {
        configurable: false,
        enumerable: true,
        value: cloneAndFreeze(descriptor.value, ancestors),
        writable: false,
      });
    }
    copy = output;
  }

  ancestors.delete(value);
  return Object.freeze(copy) as T;
}

function compareEvents(left: SimulationEvent, right: SimulationEvent): number {
  if (left.at.elapsed !== right.at.elapsed) {
    return left.at.elapsed < right.at.elapsed ? -1 : 1;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function sortModels(models: readonly SimulationModel[]): {
  readonly ok: true;
  readonly models: readonly SimulationModel[];
} | {
  readonly ok: false;
  readonly error: DomainError;
} {
  const byId = new Map<string, SimulationModel>();

  for (const model of models) {
    const id = model.id;
    if (typeof id !== "string" || id.trim().length === 0 || byId.has(id)) {
      return {
        ok: false,
        error: domainError("simulation.model-invalid", "Model identifiers must be non-empty and unique.", {
          modelId: id,
        }),
      };
    }
    if (typeof model.version !== "string" || model.version.trim().length === 0) {
      return {
        ok: false,
        error: domainError("simulation.model-invalid", "Every model must declare a non-empty version.", {
          modelId: id,
        }),
      };
    }
    if (typeof model.advance !== "function") {
      return {
        ok: false,
        error: domainError("simulation.model-invalid", "Every model must provide a synchronous advance function.", {
          modelId: id,
        }),
      };
    }

    const dependencies = model.dependsOn ?? [];
    if (new Set(dependencies).size !== dependencies.length || dependencies.includes(model.id)) {
      return {
        ok: false,
        error: domainError("simulation.model-invalid", "Model dependencies must be unique and must not include the model itself.", {
          modelId: id,
        }),
      };
    }

    const eventTypes = model.eventTypes ?? [];
    if (new Set(eventTypes).size !== eventTypes.length) {
      return {
        ok: false,
        error: domainError("simulation.model-invalid", "Event subscriptions must be unique.", {
          modelId: id,
        }),
      };
    }
    if ((model.handleEvent === undefined) !== (eventTypes.length === 0)) {
      return {
        ok: false,
        error: domainError("simulation.model-invalid", "Models with event subscriptions must implement handleEvent, and event handlers must declare subscriptions.", {
          modelId: id,
        }),
      };
    }

    byId.set(id, Object.freeze({
      id: model.id,
      role: model.role,
      version: model.version,
      dependsOn: Object.freeze([...dependencies]),
      eventTypes: Object.freeze([...eventTypes]),
      advance: model.advance,
      ...(model.handleEvent === undefined ? {} : { handleEvent: model.handleEvent }),
    }));
  }

  const dependents = new Map<string, string[]>();
  const remainingDependencies = new Map<string, number>();

  for (const [id, model] of byId) {
    const dependencies = model.dependsOn ?? [];
    for (const dependency of dependencies) {
      if (!byId.has(dependency)) {
        return {
          ok: false,
          error: domainError("simulation.model-invalid", "A model depends on an unregistered model.", {
            modelId: id,
            dependencyId: dependency,
          }),
        };
      }
      const entries = dependents.get(dependency) ?? [];
      entries.push(id);
      dependents.set(dependency, entries);
    }
    remainingDependencies.set(id, dependencies.length);
  }

  const ready = [...byId.keys()]
    .filter((id) => remainingDependencies.get(id) === 0)
    .sort();
  const ordered: SimulationModel[] = [];

  while (ready.length > 0) {
    const id = ready.shift();
    if (id === undefined) {
      continue;
    }
    const model = byId.get(id);
    if (model === undefined) {
      continue;
    }
    ordered.push(model);

    for (const dependent of (dependents.get(id) ?? []).sort()) {
      const nextCount = (remainingDependencies.get(dependent) ?? 0) - 1;
      remainingDependencies.set(dependent, nextCount);
      if (nextCount === 0) {
        ready.push(dependent);
        ready.sort();
      }
    }
  }

  if (ordered.length !== byId.size) {
    return {
      ok: false,
      error: domainError("simulation.dependency-cycle", "Model dependencies contain a cycle."),
    };
  }

  return { ok: true, models: Object.freeze(ordered) };
}

function withStateTime(state: SimulationState, at: TimeInstant): SimulationState {
  return cloneAndFreeze({
    at,
    vehicles: state.vehicles.map((vehicle) => ({ ...vehicle, at })),
    extensions: state.extensions,
  });
}

function validateModelState(
  candidate: SimulationState,
  expectedAt: TimeInstant,
  expectedVehicleIds: readonly string[],
): SimulationState | DomainError {
  if (!sameInstant(candidate.at, expectedAt)) {
    return domainError("simulation.invalid-state", "A model must preserve the kernel-owned state timestamp.", {
      expectedElapsed: expectedAt.elapsed,
      actualElapsed: candidate.at?.elapsed,
    });
  }
  if (!Array.isArray(candidate.vehicles) || candidate.vehicles.length !== expectedVehicleIds.length) {
    return domainError("simulation.invalid-state", "A model must preserve the scenario vehicle set.");
  }
  for (let index = 0; index < expectedVehicleIds.length; index += 1) {
    if (candidate.vehicles[index]?.vehicleId !== expectedVehicleIds[index]) {
      return domainError("simulation.invalid-state", "A model must preserve vehicle identity and ordering.", {
        vehicleIndex: index,
      });
    }
    if (!sameInstant(candidate.vehicles[index]!.at, expectedAt)) {
      return domainError("simulation.invalid-state", "Models must leave vehicle timestamps to the simulation kernel.", {
        vehicleId: expectedVehicleIds[index],
      });
    }
  }

  try {
    return cloneAndFreeze(candidate);
  } catch {
    return domainError("simulation.invalid-state", "A model returned mutable or non-finite state data.");
  }
}

function makeMetadata(
  requestedEndAt: TimeInstant,
  models: readonly SimulationModel[],
  advanceCount: number,
  pendingEvents: readonly SimulationEvent[],
  processedEventIds: readonly string[],
): SimulationRunMetadata {
  const versions: readonly SimulationModelVersion[] = models.map((model) => ({
    id: model.id,
    version: model.version,
  }));

  return cloneAndFreeze({
    deterministic: true,
    kernelVersion: KERNEL_VERSION,
    requestedEndAt,
    modelExecutionOrder: models.map((model) => model.id),
    modelVersions: versions,
    advanceCount,
    pendingEventIds: pendingEvents.map((event) => event.id),
    processedEventIds,
  });
}

function makeRun(
  previous: SimulationRun,
  status: SimulationRun["status"],
  state: SimulationState,
  models: readonly SimulationModel[],
  requestedEndAt: TimeInstant,
  advanceCount: number,
  pendingEvents: readonly SimulationEvent[],
  processedEventIds: readonly string[],
): SimulationRun {
  const snapshot: SimulationSnapshot = {
    simulationId: previous.snapshot.simulationId,
    scenarioId: previous.scenarioId,
    sequence: previous.snapshot.sequence + (advanceCount > previous.metadata.advanceCount ? 1 : 0),
    state,
  };

  return cloneAndFreeze({
    id: previous.id,
    scenarioId: previous.scenarioId,
    status,
    snapshot,
    metadata: makeMetadata(
      requestedEndAt,
      models,
      advanceCount,
      pendingEvents,
      processedEventIds,
    ),
  });
}

/**
 * Deterministic discrete-time orchestration kernel. It deliberately performs
 * no physical integration: registered models own state transformations and
 * the kernel owns ordering, elapsed time, events, snapshots, and run lifecycle.
 */
export class DeterministicSimulationRuntime implements DeterministicSimulationRuntimePort {
  private readonly models: readonly SimulationModel[];
  private readonly runs = new Map<SimulationRunId, StoredRun>();

  private constructor(models: readonly SimulationModel[]) {
    this.models = models;
  }

  /** Validate and register the complete immutable model set. */
  public static create(
    models: readonly SimulationModel[],
  ): Result<DeterministicSimulationRuntime, DomainError> {
    const sorted = sortModels(models);
    if (!sorted.ok) {
      return err(sorted.error);
    }
    return ok(new DeterministicSimulationRuntime(sorted.models));
  }

  public async createRun(
    request: CreateSimulationRunRequest,
  ): Promise<Result<SimulationRun, DomainError>> {
    if (this.runs.has(request.runId)) {
      return err(domainError("simulation.run-already-exists", "A run with this identifier already exists.", {
        runId: request.runId,
      }));
    }

    const scenario = request.scenario;
    if (
      typeof request.runId !== "string" ||
      request.runId.trim().length === 0 ||
      typeof request.simulationId !== "string" ||
      request.simulationId.trim().length === 0 ||
      typeof scenario.id !== "string" ||
      scenario.id.trim().length === 0 ||
      typeof scenario.name !== "string" ||
      scenario.name.trim().length === 0
    ) {
      return err(domainError("simulation.invalid-state", "Run, simulation, scenario, and scenario name are required."));
    }

    if (!validInstant({ epoch: scenario.epoch, elapsed: si.seconds(0) }) || !validInstant(request.endAt)) {
      return err(domainError("simulation.invalid-time", "Scenario epoch and end time must be valid explicit instants."));
    }
    if (!sameEpoch(request.endAt.epoch, scenario.epoch)) {
      return err(domainError("simulation.invalid-time", "Run end time must use the scenario epoch and time standard."));
    }

    const definitions = scenario.vehicleDefinitions;
    const initialStates = scenario.initialVehicleStates;
    if (definitions.length !== initialStates.length) {
      return err(domainError("simulation.invalid-state", "Every vehicle definition must have exactly one initial state."));
    }

    const definitionIds = definitions.map((definition) => definition.id);
    if (new Set(definitionIds).size !== definitionIds.length) {
      return err(domainError("simulation.invalid-state", "Vehicle identifiers must be unique."));
    }

    for (let index = 0; index < initialStates.length; index += 1) {
      const vehicle = initialStates[index];
      if (
        vehicle === undefined ||
        vehicle.vehicleId !== definitionIds[index] ||
        !sameEpoch(vehicle.at.epoch, scenario.epoch) ||
        vehicle.at.elapsed !== 0
      ) {
        return err(domainError("simulation.invalid-state", "Initial vehicle states must match scenario definitions and start at epoch zero.", {
          vehicleIndex: index,
        }));
      }
    }

    let frozenScenario: SimulationScenario;
    let initialState: SimulationState;
    let frozenEndAt: TimeInstant;
    try {
      frozenScenario = cloneAndFreeze(scenario);
      frozenEndAt = cloneAndFreeze(request.endAt);
      initialState = cloneAndFreeze({
        at: { epoch: frozenScenario.epoch, elapsed: si.seconds(0) },
        vehicles: frozenScenario.initialVehicleStates,
        extensions: {},
      });
    } catch {
      return err(domainError("simulation.invalid-state", "Scenario contains unsupported or non-finite data."));
    }

    const initialRun: SimulationRun = cloneAndFreeze({
      id: request.runId,
      scenarioId: frozenScenario.id,
      status: frozenEndAt.elapsed === 0 ? "completed" : "created",
      snapshot: {
        simulationId: request.simulationId,
        scenarioId: frozenScenario.id,
        sequence: 0,
        state: initialState,
      },
      metadata: makeMetadata(frozenEndAt, this.models, 0, [], []),
    });

    this.runs.set(request.runId, {
      run: initialRun,
      pendingEvents: Object.freeze([]),
    });
    this.scenarios.set(request.runId, frozenScenario);

    return ok(initialRun);
  }

  public async getRun(
    runId: SimulationRunId,
  ): Promise<Result<SimulationRun, DomainError>> {
    const stored = this.runs.get(runId);
    if (stored === undefined) {
      return err(domainError("simulation.run-not-found", "The requested simulation run does not exist.", {
        runId,
      }));
    }
    return ok(stored.run);
  }

  public async scheduleEvent(
    request: { readonly runId: SimulationRunId; readonly event: SimulationEvent },
  ): Promise<Result<SimulationRun, DomainError>> {
    const stored = this.runs.get(request.runId);
    if (stored === undefined) {
      return err(domainError("simulation.run-not-found", "The requested simulation run does not exist.", {
        runId: request.runId,
      }));
    }
    if (stored.run.status === "completed" || stored.run.status === "cancelled" || stored.run.status === "failed") {
      return err(domainError("simulation.run-not-advanceable", "Events cannot be scheduled for a completed, failed, or cancelled run.", {
        runId: request.runId,
        status: stored.run.status,
      }));
    }

    const event = request.event;
    if (
      typeof event.id !== "string" ||
      event.id.trim().length === 0 ||
      typeof event.type !== "string" ||
      event.type.trim().length === 0 ||
      !validInstant(event.at) ||
      !sameEpoch(event.at.epoch, stored.run.snapshot.state.at.epoch) ||
      event.at.elapsed < stored.run.snapshot.state.at.elapsed ||
      event.at.elapsed > stored.run.metadata.requestedEndAt.elapsed
    ) {
      return err(domainError("simulation.event-invalid", "Event ID, type, epoch, and scheduled time must be valid for this run."));
    }

    const alreadyProcessed = stored.run.metadata.processedEventIds.includes(event.id);
    const alreadyPending = stored.pendingEvents.some((pending) => pending.id === event.id);
    if (alreadyProcessed || alreadyPending) {
      return err(domainError("simulation.event-invalid", "Event identifiers must be unique within a run.", {
        eventId: event.id,
      }));
    }

    const hasHandler = this.models.some((model) => (model.eventTypes ?? []).includes(event.type));
    if (!hasHandler) {
      return err(domainError("simulation.event-unhandled", "No registered model subscribes to this event type.", {
        eventType: event.type,
      }));
    }

    let frozenEvent: SimulationEvent;
    try {
      frozenEvent = cloneAndFreeze(event);
    } catch {
      return err(domainError("simulation.event-invalid", "Event payload must be plain finite JSON-compatible data."));
    }

    const pendingEvents = Object.freeze([...stored.pendingEvents, frozenEvent].sort(compareEvents));
    const run = makeRun(
      stored.run,
      stored.run.status,
      stored.run.snapshot.state,
      this.models,
      stored.run.metadata.requestedEndAt,
      stored.run.metadata.advanceCount,
      pendingEvents,
      stored.run.metadata.processedEventIds,
    );
    const updated = Object.freeze({ run, pendingEvents });
    this.runs.set(request.runId, updated);
    return ok(run);
  }

  public async advance(
    request: AdvanceSimulationRequest,
  ): Promise<Result<SimulationRun, DomainError>> {
    const stored = this.runs.get(request.runId);
    if (stored === undefined) {
      return err(domainError("simulation.run-not-found", "The requested simulation run does not exist.", {
        runId: request.runId,
      }));
    }

    const currentRun = stored.run;
    if (currentRun.status === "completed" || currentRun.status === "cancelled" || currentRun.status === "failed") {
      return err(domainError("simulation.run-not-advanceable", "The simulation run is not in an advanceable state.", {
        runId: request.runId,
        status: currentRun.status,
      }));
    }

    const duration = request.duration as number;
    if (!Number.isFinite(duration) || duration <= 0) {
      return err(domainError("simulation.invalid-time", "Advance duration must be a positive finite number of SI seconds."));
    }

    const start = currentRun.snapshot.state.at;
    const targetElapsed = start.elapsed + duration;
    if (!Number.isFinite(targetElapsed) || targetElapsed > currentRun.metadata.requestedEndAt.elapsed) {
      return err(domainError("simulation.invalid-time", "Advance would exceed the run end time; the kernel never clamps requested durations.", {
        currentElapsed: start.elapsed,
        duration,
        endElapsed: currentRun.metadata.requestedEndAt.elapsed,
      }));
    }

    let currentState = currentRun.snapshot.state;
    let currentElapsed: number = start.elapsed;
    let pendingEvents = [...stored.pendingEvents];
    const processedEventIds = [...currentRun.metadata.processedEventIds];
    const vehicleIds = currentState.vehicles.map((vehicle) => vehicle.vehicleId as string);

    // At most one boundary per pending event plus the final requested boundary.
    let boundaryCount = 0;
    while (true) {
      const dueEvents = pendingEvents.filter((event) => event.at.elapsed === currentElapsed);
      if (dueEvents.length > 0) {
        for (const event of dueEvents) {
          for (const model of this.models) {
            if (!(model.eventTypes ?? []).includes(event.type)) {
              continue;
            }

            const handler = model.handleEvent;
            if (handler === undefined) {
              return this.failRun(stored, domainError("simulation.model-invalid", "An event subscriber has no handler.", {
                modelId: model.id,
                eventType: event.type,
              }));
            }

            const eventContext: SimulationEventContext = Object.freeze({
              scenario: this.scenarioFor(currentRun),
              state: currentState,
              event,
            });
            let result;
            try {
              result = handler(eventContext);
            } catch {
              return this.failRun(stored, domainError("simulation.model-failed", "A model threw while handling a simulation event.", {
                modelId: model.id,
                eventId: event.id,
              }));
            }
            if (!result.ok) {
              return this.failRun(stored, result.error);
            }

            const validated = validateModelState(result.value, currentState.at, vehicleIds);
            if ("name" in validated) {
              return this.failRun(stored, validated);
            }
            currentState = validated;
          }
          processedEventIds.push(event.id);
        }

        const dueIds = new Set(dueEvents.map((event) => event.id));
        pendingEvents = pendingEvents.filter((event) => !dueIds.has(event.id));
        continue;
      }

      if (currentElapsed === targetElapsed) {
        break;
      }

      const nextEvent = pendingEvents.find(
        (event) => event.at.elapsed > currentElapsed && event.at.elapsed <= targetElapsed,
      );
      const nextElapsed = nextEvent?.at.elapsed ?? targetElapsed;
      if (!(nextElapsed > currentElapsed)) {
        return err(domainError("simulation.invalid-time", "Event scheduling produced a non-advancing time boundary."));
      }

      const nextTime = cloneAndFreeze({
        epoch: start.epoch,
        elapsed: si.seconds(nextElapsed),
      });
      const durationToBoundary = si.seconds(nextElapsed - currentElapsed);

      for (const model of this.models) {
        const configuration = this.scenarioFor(currentRun).modelConfiguration[model.id];
        const context: SimulationModelContext = Object.freeze({
          scenario: this.scenarioFor(currentRun),
          state: currentState,
          from: currentState.at,
          to: nextTime,
          duration: durationToBoundary,
          ...(configuration === undefined ? {} : { configuration }),
        });

        let result;
        try {
          result = model.advance(context);
        } catch {
          return this.failRun(stored, domainError("simulation.model-failed", "A model threw during deterministic state advancement.", {
            modelId: model.id,
          }));
        }
        if (!result.ok) {
          return this.failRun(stored, result.error);
        }

        const validated = validateModelState(result.value, currentState.at, vehicleIds);
        if ("name" in validated) {
          return this.failRun(stored, validated);
        }
        currentState = validated;
      }

      currentState = withStateTime(currentState, nextTime);
      currentElapsed = nextElapsed;
      boundaryCount += 1;
      if (boundaryCount > stored.pendingEvents.length + 1) {
        return err(domainError("simulation.invalid-state", "Simulation event processing exceeded its deterministic boundary limit."));
      }
    }

    const newAdvanceCount = currentRun.metadata.advanceCount + 1;
    const status = targetElapsed === currentRun.metadata.requestedEndAt.elapsed ? "completed" : "running";
    const run = makeRun(
      currentRun,
      status,
      currentState,
      this.models,
      currentRun.metadata.requestedEndAt,
      newAdvanceCount,
      pendingEvents,
      processedEventIds,
    );
    this.runs.set(request.runId, Object.freeze({ run, pendingEvents: Object.freeze(pendingEvents) }));
    return ok(run);
  }

  public async cancelRun(
    runId: SimulationRunId,
  ): Promise<Result<SimulationRun, DomainError>> {
    const stored = this.runs.get(runId);
    if (stored === undefined) {
      return err(domainError("simulation.run-not-found", "The requested simulation run does not exist.", {
        runId,
      }));
    }
    if (stored.run.status !== "created" && stored.run.status !== "running") {
      return err(domainError("simulation.run-not-advanceable", "Only a created or running run can be cancelled.", {
        runId,
        status: stored.run.status,
      }));
    }

    const run = cloneAndFreeze({ ...stored.run, status: "cancelled" as const });
    this.runs.set(runId, Object.freeze({ run, pendingEvents: stored.pendingEvents }));
    return ok(run);
  }

  private failRun(stored: StoredRun, failure: DomainError): Result<SimulationRun, DomainError> {
    // Terminal failure preserves the last committed state and the original event queue.
    const run = cloneAndFreeze({ ...stored.run, status: "failed" as const });
    this.runs.set(run.id, Object.freeze({ run, pendingEvents: stored.pendingEvents }));
    return err(failure);
  }

  private scenarioFor(run: SimulationRun): SimulationScenario {
    // Scenario inputs are retained by run ID when the run is created.
    const scenario = this.scenarios.get(run.id);
    if (scenario === undefined) {
      throw new Error("Internal invariant violated: scenario missing for stored run.");
    }
    return scenario;
  }

  private readonly scenarios = new Map<SimulationRunId, SimulationScenario>();
}

export function createDeterministicSimulationRuntime(
  models: readonly SimulationModel[],
): ReturnType<typeof DeterministicSimulationRuntime.create> {
  return DeterministicSimulationRuntime.create(models);
}
