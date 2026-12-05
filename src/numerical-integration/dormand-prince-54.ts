import {
  addSeconds,
  compareTimeInstants,
  isValidEpoch,
  err,
  ok,
  si,
} from "../foundation/index.js";
import type {
  DomainError,
  Result,
  Seconds,
  TimeInstant,
} from "../foundation/index.js";

export const DORMAND_PRINCE_54_METHOD = "dormand-prince-5(4)" as const;
const METHOD_VERSION = "dormand-prince-54-v1";

export interface Float64DerivativeSystem {
  /** Stable caller-supplied identity for checkpoint compatibility and provenance. */
  readonly id: string;
  /** Change this value whenever the equation or its governing data/parameters change. */
  readonly version: string;
  /**
   * Return dy/dt in state-component-units per SI second.
   * Implementations must be pure and deterministic: no I/O, wall-clock reads,
   * ambient randomness, hidden mutable state, or mutation of the supplied state.
   */
  evaluate(
    at: TimeInstant,
    state: readonly number[],
  ): Result<readonly number[], DomainError> | Promise<Result<readonly number[], DomainError>>;
}

export interface IntegrationEvent {
  readonly id: string;
  /** +1: negative-to-positive; -1: positive-to-negative; 0: either direction. */
  readonly direction: -1 | 0 | 1;
  /** A terminal event tells the caller not to continue the physical scenario. */
  readonly terminal: boolean;
  /** Continuous scalar event function; a zero is an event surface. */
  evaluate(at: TimeInstant, state: readonly number[]): number;
}

export interface DormandPrince54Settings {
  /** One positive absolute tolerance for each state component, in that component's units. */
  readonly absoluteTolerances: readonly number[];
  readonly relativeTolerance: number;
  readonly initialStep: Seconds;
  readonly minimumStep: Seconds;
  readonly maximumStep: Seconds;
  readonly maximumAcceptedSteps: number;
  readonly maximumRejectedSteps: number;
  /** Error-controller safety factor. Default 0.9. */
  readonly safetyFactor?: number;
  /** Lower clamp for the accepted/rejected step-size multiplier. Default 0.2. */
  readonly minimumFactor?: number;
  /** Upper clamp for the accepted step-size multiplier. Default 5. */
  readonly maximumFactor?: number;
  /** Absolute root-bracket width in elapsed SI seconds. Default 1e-9 s. */
  readonly eventTimeTolerance?: Seconds;
  /** Maximum bisection iterations for each event root. Default 64. */
  readonly maximumEventIterations?: number;
}

export interface DormandPrince54Problem {
  readonly initialState: readonly number[];
  readonly startAt: TimeInstant;
  readonly endAt: TimeInstant;
  readonly system: Float64DerivativeSystem;
  readonly events?: readonly IntegrationEvent[];
  /** Retain the initial state and each accepted step endpoint for downstream sampling. */
  readonly recordAcceptedStates?: boolean;
}

export interface DormandPrince54AcceptedState {
  /** Exact simulation instant associated with this propagated state. */
  readonly at: TimeInstant;
  /** Fifth-order propagated state; event termination records the root-located state. */
  readonly state: readonly number[];
}

export interface DormandPrince54Checkpoint {
  readonly method: typeof DORMAND_PRINCE_54_METHOD;
  readonly methodVersion: typeof METHOD_VERSION;
  readonly settingsFingerprint: string;
  readonly systemId: string;
  readonly systemVersion: string;
  readonly at: TimeInstant;
  readonly state: readonly number[];
  readonly nextStepSeconds: number;
  readonly acceptedSteps: number;
  readonly rejectedSteps: number;
  readonly derivativeEvaluations: number;
  readonly eventEvaluations: number;
  readonly eventRootIterations: number;
}

export interface DetectedIntegrationEvent {
  readonly id: string;
  readonly at: TimeInstant;
  readonly state: readonly number[];
  readonly value: number;
  readonly direction: -1 | 1;
  readonly terminal: boolean;
  readonly rootIterations: number;
}

export interface DormandPrince54Statistics {
  readonly acceptedSteps: number;
  readonly rejectedSteps: number;
  readonly derivativeEvaluations: number;
  readonly eventEvaluations: number;
  readonly eventRootIterations: number;
  readonly lastAcceptedStepSeconds: number;
  readonly suggestedNextStepSeconds: number;
  readonly maximumObservedErrorNorm: number;
}

export interface DormandPrince54Result {
  readonly status: "completed" | "event";
  readonly finalState: readonly number[];
  readonly finalAt: TimeInstant;
  readonly detectedEvent?: DetectedIntegrationEvent;
  readonly checkpoint: DormandPrince54Checkpoint;
  readonly statistics: DormandPrince54Statistics;
  /**
   * Present only when recordAcceptedStates was requested. Contains the
   * invocation's starting checkpoint followed by accepted endpoints. Rejected
   * trials are omitted; on event termination the final item is the located root.
   * History is not stored in restart checkpoints.
   */
  readonly acceptedStates?: readonly DormandPrince54AcceptedState[];
}

interface MutableCounters {
  acceptedSteps: number;
  rejectedSteps: number;
  derivativeEvaluations: number;
  eventEvaluations: number;
  eventRootIterations: number;
  lastAcceptedStepSeconds: number;
  maximumObservedErrorNorm: number;
}

interface StepOutcome {
  readonly state: Float64Array;
  readonly startDerivative: Float64Array;
  readonly endDerivative: Float64Array;
  readonly errorNorm: number;
}

interface RootOutcome {
  readonly event: IntegrationEvent;
  readonly at: TimeInstant;
  readonly state: Float64Array;
  readonly value: number;
  readonly direction: -1 | 1;
  readonly iterations: number;
  readonly offsetSeconds: number;
}

function integrationError(message: string, cause?: unknown): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "integration.failed",
    message,
    ...(cause === undefined ? {} : { cause }),
  });
}

function isFiniteArray(values: readonly number[]): boolean {
  return values.length > 0 && values.every(Number.isFinite);
}

function immutableState(values: ArrayLike<number>): readonly number[] {
  return Object.freeze(Array.from(values));
}

function copyInstant(at: TimeInstant): TimeInstant {
  return Object.freeze({
    epoch: Object.freeze({ iso8601: at.epoch.iso8601, standard: at.epoch.standard }),
    elapsed: si.seconds(at.elapsed),
  });
}

function validCounters(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function normalizeSettings(settings: DormandPrince54Settings): Result<Required<DormandPrince54Settings>, DomainError> {
  const safetyFactor = settings.safetyFactor ?? 0.9;
  const minimumFactor = settings.minimumFactor ?? 0.2;
  const maximumFactor = settings.maximumFactor ?? 5;
  const eventTimeTolerance = settings.eventTimeTolerance ?? si.seconds(1e-9);
  const maximumEventIterations = settings.maximumEventIterations ?? 64;

  if (
    !Array.isArray(settings.absoluteTolerances) ||
    settings.absoluteTolerances.length === 0 ||
    !settings.absoluteTolerances.every((value) => Number.isFinite(value) && value > 0) ||
    !Number.isFinite(settings.relativeTolerance) ||
    settings.relativeTolerance < 0 ||
    !Number.isFinite(settings.initialStep) ||
    settings.initialStep <= 0 ||
    !Number.isFinite(settings.minimumStep) ||
    settings.minimumStep <= 0 ||
    !Number.isFinite(settings.maximumStep) ||
    settings.maximumStep < settings.minimumStep ||
    settings.initialStep < settings.minimumStep ||
    settings.initialStep > settings.maximumStep ||
    !validCounters(settings.maximumAcceptedSteps) ||
    settings.maximumAcceptedSteps < 1 ||
    !validCounters(settings.maximumRejectedSteps) ||
    settings.maximumRejectedSteps < 1 ||
    !Number.isFinite(safetyFactor) ||
    safetyFactor <= 0 ||
    safetyFactor > 1 ||
    !Number.isFinite(minimumFactor) ||
    minimumFactor <= 0 ||
    minimumFactor >= 1 ||
    !Number.isFinite(maximumFactor) ||
    maximumFactor < 1 ||
    maximumFactor < minimumFactor ||
    !Number.isFinite(eventTimeTolerance) ||
    eventTimeTolerance <= 0 ||
    !validCounters(maximumEventIterations) ||
    maximumEventIterations < 1
  ) {
    return err(integrationError("Dormand–Prince settings contain invalid tolerances, step bounds, controller factors, or iteration limits."));
  }

  return ok(Object.freeze({
    absoluteTolerances: Object.freeze([...settings.absoluteTolerances]),
    relativeTolerance: settings.relativeTolerance,
    initialStep: settings.initialStep,
    minimumStep: settings.minimumStep,
    maximumStep: settings.maximumStep,
    maximumAcceptedSteps: settings.maximumAcceptedSteps,
    maximumRejectedSteps: settings.maximumRejectedSteps,
    safetyFactor,
    minimumFactor,
    maximumFactor,
    eventTimeTolerance,
    maximumEventIterations,
  }));
}

function fingerprint(settings: Required<DormandPrince54Settings>): string {
  return [
    METHOD_VERSION,
    settings.absoluteTolerances.join(","),
    settings.relativeTolerance,
    settings.initialStep,
    settings.minimumStep,
    settings.maximumStep,
    settings.maximumAcceptedSteps,
    settings.maximumRejectedSteps,
    settings.safetyFactor,
    settings.minimumFactor,
    settings.maximumFactor,
    settings.eventTimeTolerance,
    settings.maximumEventIterations,
  ].join("|");
}

function validateEvents(events: readonly IntegrationEvent[] | undefined): Result<readonly IntegrationEvent[], DomainError> {
  const copy = [...(events ?? [])].sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  );
  const ids = new Set<string>();
  for (const event of copy) {
    if (
      typeof event.id !== "string" ||
      event.id.trim().length === 0 ||
      ids.has(event.id) ||
      (event.direction !== -1 && event.direction !== 0 && event.direction !== 1) ||
      typeof event.terminal !== "boolean" ||
      typeof event.evaluate !== "function"
    ) {
      return err(integrationError("Integration events require unique non-empty IDs, a valid crossing direction, a terminal flag, and an evaluator."));
    }
    ids.add(event.id);
  }
  return ok(Object.freeze(copy));
}

function addAt(at: TimeInstant, offsetSeconds: number): Result<TimeInstant, DomainError> {
  if (!Number.isFinite(offsetSeconds) || offsetSeconds < 0) {
    return err(integrationError("Integration time offset must be finite and non-negative."));
  }
  const advanced = addSeconds(at, si.seconds(offsetSeconds));
  if (!advanced.ok) return err(integrationError("Could not construct a valid integration stage time.", advanced.error));
  return ok(advanced.value);
}

async function evaluateDerivative(
  system: Float64DerivativeSystem,
  at: TimeInstant,
  state: Float64Array,
  dimension: number,
  counters: MutableCounters,
): Promise<Result<Float64Array, DomainError>> {
  counters.derivativeEvaluations += 1;
  let evaluated: Result<readonly number[], DomainError>;
  try {
    evaluated = await system.evaluate(at, immutableState(state));
  } catch (cause) {
    return err(integrationError("Differential-equation evaluation threw an exception.", cause));
  }
  if (!evaluated.ok) {
    return err(integrationError("Differential-equation evaluation returned an error.", evaluated.error));
  }
  if (
    !Array.isArray(evaluated.value) ||
    evaluated.value.length !== dimension ||
    !evaluated.value.every(Number.isFinite)
  ) {
    return err(integrationError("Derivative must be a finite vector with exactly the same dimension as the state."));
  }
  return ok(Float64Array.from(evaluated.value));
}

function linearCombination(
  state: Float64Array,
  h: number,
  terms: readonly (readonly [number, Float64Array])[],
): Result<Float64Array, DomainError> {
  const result = new Float64Array(state.length);
  for (let i = 0; i < state.length; i += 1) {
    let sum = 0;
    for (const [coefficient, derivative] of terms) {
      sum += coefficient * derivative[i]!;
    }
    result[i] = state[i]! + h * sum;
    if (!Number.isFinite(result[i])) {
      return err(integrationError("Runge–Kutta stage produced a non-finite state component."));
    }
  }
  return ok(result);
}

/**
 * One Dormand–Prince 5(4) step.
 * Coefficients are the original embedded pair; the error norm is RMS of
 * component-wise errors scaled by atol[i] + rtol*max(|y_n|, |y_(n+1)|).
 */
async function dormandPrinceStep(
  system: Float64DerivativeSystem,
  at: TimeInstant,
  state: Float64Array,
  h: number,
  tolerances: readonly number[],
  relativeTolerance: number,
  counters: MutableCounters,
  knownStartDerivative?: Float64Array,
): Promise<Result<StepOutcome, DomainError>> {
  const k1Result = knownStartDerivative === undefined
    ? await evaluateDerivative(system, at, state, state.length, counters)
    : ok(knownStartDerivative);
  if (!k1Result.ok) return k1Result;
  const k1 = k1Result.value;

  const stage2 = linearCombination(state, h, [[1 / 5, k1]]);
  if (!stage2.ok) return stage2;
  const t2 = addAt(at, h * (1 / 5));
  if (!t2.ok) return t2;
  const k2 = await evaluateDerivative(system, t2.value, stage2.value, state.length, counters);
  if (!k2.ok) return k2;

  const stage3 = linearCombination(state, h, [[3 / 40, k1], [9 / 40, k2.value]]);
  if (!stage3.ok) return stage3;
  const t3 = addAt(at, h * (3 / 10));
  if (!t3.ok) return t3;
  const k3 = await evaluateDerivative(system, t3.value, stage3.value, state.length, counters);
  if (!k3.ok) return k3;

  const stage4 = linearCombination(state, h, [
    [44 / 45, k1], [-56 / 15, k2.value], [32 / 9, k3.value],
  ]);
  if (!stage4.ok) return stage4;
  const t4 = addAt(at, h * (4 / 5));
  if (!t4.ok) return t4;
  const k4 = await evaluateDerivative(system, t4.value, stage4.value, state.length, counters);
  if (!k4.ok) return k4;

  const stage5 = linearCombination(state, h, [
    [19372 / 6561, k1], [-25360 / 2187, k2.value], [64448 / 6561, k3.value],
    [-212 / 729, k4.value],
  ]);
  if (!stage5.ok) return stage5;
  const t5 = addAt(at, h * (8 / 9));
  if (!t5.ok) return t5;
  const k5 = await evaluateDerivative(system, t5.value, stage5.value, state.length, counters);
  if (!k5.ok) return k5;

  const stage6 = linearCombination(state, h, [
    [9017 / 3168, k1], [-355 / 33, k2.value], [46732 / 5247, k3.value],
    [49 / 176, k4.value], [-5103 / 18656, k5.value],
  ]);
  if (!stage6.ok) return stage6;
  const t6 = addAt(at, h);
  if (!t6.ok) return t6;
  const k6 = await evaluateDerivative(system, t6.value, stage6.value, state.length, counters);
  if (!k6.ok) return k6;

  const fifthOrder = linearCombination(state, h, [
    [35 / 384, k1], [500 / 1113, k3.value], [125 / 192, k4.value],
    [-2187 / 6784, k5.value], [11 / 84, k6.value],
  ]);
  if (!fifthOrder.ok) return fifthOrder;

  const k7 = await evaluateDerivative(system, t6.value, fifthOrder.value, state.length, counters);
  if (!k7.ok) return k7;

  const fourthOrder = linearCombination(state, h, [
    [5179 / 57600, k1], [7571 / 16695, k3.value], [393 / 640, k4.value],
    [-92097 / 339200, k5.value], [187 / 2100, k6.value], [1 / 40, k7.value],
  ]);
  if (!fourthOrder.ok) return fourthOrder;

  let sumSquares = 0;
  for (let i = 0; i < state.length; i += 1) {
    const scale = tolerances[i]! + relativeTolerance *
      Math.max(Math.abs(state[i]!), Math.abs(fifthOrder.value[i]!));
    const normalizedError = (fifthOrder.value[i]! - fourthOrder.value[i]!) / scale;
    sumSquares += normalizedError * normalizedError;
  }
  const errorNorm = Math.sqrt(sumSquares / state.length);
  if (!Number.isFinite(errorNorm)) {
    return err(integrationError("Embedded Runge–Kutta error estimate is non-finite."));
  }
  return ok({
    state: fifthOrder.value,
    startDerivative: k1,
    endDerivative: k7.value,
    errorNorm,
  });
}

function stepFactor(errorNorm: number, settings: Required<DormandPrince54Settings>): number {
  if (errorNorm === 0) return settings.maximumFactor;
  return Math.min(
    settings.maximumFactor,
    Math.max(
      settings.minimumFactor,
      settings.safetyFactor * Math.pow(errorNorm, -0.2),
    ),
  );
}

function eventValue(
  event: IntegrationEvent,
  at: TimeInstant,
  state: Float64Array,
  counters: MutableCounters,
): Result<number, DomainError> {
  counters.eventEvaluations += 1;
  try {
    const value = event.evaluate(at, immutableState(state));
    if (!Number.isFinite(value)) {
      return err(integrationError("Event '" + event.id + "' returned a non-finite value."));
    }
    return ok(value);
  } catch (cause) {
    return err(integrationError("Event '" + event.id + "' evaluator threw an exception.", cause));
  }
}

function isCrossing(direction: -1 | 0 | 1, start: number, end: number): boolean {
  if (direction === 1) return start < 0 && end >= 0;
  if (direction === -1) return start > 0 && end <= 0;
  return (start < 0 && end >= 0) || (start > 0 && end <= 0);
}

async function locateEventRoot(
  system: Float64DerivativeSystem,
  event: IntegrationEvent,
  startAt: TimeInstant,
  startState: Float64Array,
  startDerivative: Float64Array,
  stepSeconds: number,
  startValue: number,
  endValue: number,
  tolerances: readonly number[],
  relativeTolerance: number,
  settings: Required<DormandPrince54Settings>,
  counters: MutableCounters,
): Promise<Result<RootOutcome, DomainError>> {
  let low = 0;
  let high = stepSeconds;
  let lowValue = startValue;
  let rootState: Float64Array<ArrayBufferLike> = new Float64Array(startState);
  let rootValue = startValue;
  let rootOffset = 0;
  let iterations = 0;
  let iterationsPerformed = 0;

  for (; iterations < settings.maximumEventIterations; iterations += 1) {
    if (high - low <= settings.eventTimeTolerance) break;
    const midpoint = low + (high - low) / 2;
    const midpointStep = await dormandPrinceStep(
      system,
      startAt,
      startState,
      midpoint,
      tolerances,
      relativeTolerance,
      counters,
      startDerivative,
    );
    if (!midpointStep.ok) return midpointStep;
    counters.maximumObservedErrorNorm = Math.max(counters.maximumObservedErrorNorm, midpointStep.value.errorNorm);
    if (midpointStep.value.errorNorm > 1) {
      return err(integrationError("Event-root substep exceeded the configured local error tolerance; reduce the maximum integration step."));
    }
    iterationsPerformed = iterations + 1;
    const midpointAt = addAt(startAt, midpoint);
    if (!midpointAt.ok) return midpointAt;
    const midpointValue = eventValue(event, midpointAt.value, midpointStep.value.state, counters);
    if (!midpointValue.ok) return midpointValue;

    rootState = midpointStep.value.state;
    rootValue = midpointValue.value;
    rootOffset = midpoint;
    if (rootValue === 0) {
      low = midpoint;
      high = midpoint;
      break;
    }
    if ((lowValue < 0 && rootValue < 0) || (lowValue > 0 && rootValue > 0)) {
      low = midpoint;
      lowValue = rootValue;
    } else {
      high = midpoint;
    }
  }

  if (high - low > settings.eventTimeTolerance) {
    return err(integrationError("Event root for '" + event.id + "' did not converge within the configured iteration limit."));
  }
  if (high !== low) {
    rootOffset = low + (high - low) / 2;
    const rootStep = await dormandPrinceStep(
      system,
      startAt,
      startState,
      rootOffset,
      tolerances,
      relativeTolerance,
      counters,
      startDerivative,
    );
    if (!rootStep.ok) return rootStep;
    counters.maximumObservedErrorNorm = Math.max(counters.maximumObservedErrorNorm, rootStep.value.errorNorm);
    if (rootStep.value.errorNorm > 1) {
      return err(integrationError("Final event-root substep exceeded the configured local error tolerance; reduce the maximum integration step."));
    }
    rootState = rootStep.value.state;
    const rootAt = addAt(startAt, rootOffset);
    if (!rootAt.ok) return rootAt;
    const value = eventValue(event, rootAt.value, rootState, counters);
    if (!value.ok) return value;
    rootValue = value.value;
  }
  const at = addAt(startAt, rootOffset);
  if (!at.ok) return at;
  counters.eventRootIterations += iterationsPerformed;
  const signDirection: -1 | 1 = startValue < 0 ? 1 : -1;
  return ok({
    event,
    at: at.value,
    state: rootState,
    value: rootValue,
    direction: signDirection,
    iterations: iterationsPerformed,
    offsetSeconds: rootOffset,
  });
}

export function createDormandPrince54Checkpoint(
  input: {
    readonly at: TimeInstant;
    readonly state: readonly number[];
    readonly systemId: string;
    readonly systemVersion: string;
    readonly nextStepSeconds?: number;
    readonly acceptedSteps?: number;
    readonly rejectedSteps?: number;
    readonly derivativeEvaluations?: number;
    readonly eventEvaluations?: number;
    readonly eventRootIterations?: number;
  },
  requestedSettings: DormandPrince54Settings,
): Result<DormandPrince54Checkpoint, DomainError> {
  const settings = normalizeSettings(requestedSettings);
  if (!settings.ok) return settings;
  if (
    input === null ||
    typeof input !== "object" ||
    !Array.isArray(input.state) ||
    input.at === null ||
    typeof input.at !== "object" ||
    !isValidEpoch(input.at.epoch) ||
    typeof input.systemId !== "string" || input.systemId.trim().length === 0 ||
    typeof input.systemVersion !== "string" || input.systemVersion.trim().length === 0
  ) {
    return err(integrationError("Checkpoint requires an explicit valid epoch and a numeric state vector."));
  }
  const dimension = input.state.length;
  const nextStep = input.nextStepSeconds ?? settings.value.initialStep;
  const counters = [
    input.acceptedSteps ?? 0,
    input.rejectedSteps ?? 0,
    input.derivativeEvaluations ?? 0,
    input.eventEvaluations ?? 0,
    input.eventRootIterations ?? 0,
  ];
  if (
    !isFiniteArray(input.state) ||
    dimension !== settings.value.absoluteTolerances.length ||
    !Number.isFinite(input.at.elapsed) ||
    input.at.elapsed < 0 ||
    !Number.isFinite(nextStep) ||
    nextStep < settings.value.minimumStep ||
    nextStep > settings.value.maximumStep ||
    !counters.every(validCounters)
  ) {
    return err(integrationError("Checkpoint requires a valid time, finite state of the configured dimension, bounded next step, and non-negative integer counters."));
  }
  return ok(Object.freeze({
    method: DORMAND_PRINCE_54_METHOD,
    methodVersion: METHOD_VERSION,
    settingsFingerprint: fingerprint(settings.value),
    systemId: input.systemId,
    systemVersion: input.systemVersion,
    at: copyInstant(input.at),
    state: immutableState(input.state),
    nextStepSeconds: nextStep,
    acceptedSteps: counters[0]!,
    rejectedSteps: counters[1]!,
    derivativeEvaluations: counters[2]!,
    eventEvaluations: counters[3]!,
    eventRootIterations: counters[4]!,
  }));
}

export async function integrateDormandPrince54(
  problem: DormandPrince54Problem,
  requestedSettings: DormandPrince54Settings,
): Promise<Result<DormandPrince54Result, DomainError>> {
  const settings = normalizeSettings(requestedSettings);
  if (!settings.ok) return settings;
  const checkpoint = createDormandPrince54Checkpoint({
    at: problem.startAt,
    state: problem.initialState,
    systemId: problem.system.id,
    systemVersion: problem.system.version,
    nextStepSeconds: settings.value.initialStep,
  }, requestedSettings);
  if (!checkpoint.ok) return checkpoint;
  return resumeDormandPrince54({
    checkpoint: checkpoint.value,
    endAt: problem.endAt,
    system: problem.system,
    ...(problem.events === undefined ? {} : { events: problem.events }),
    ...(problem.recordAcceptedStates === undefined ? {} : { recordAcceptedStates: problem.recordAcceptedStates }),
  }, requestedSettings);
}

export async function resumeDormandPrince54(
  input: {
    readonly checkpoint: DormandPrince54Checkpoint;
    readonly endAt: TimeInstant;
    readonly system: Float64DerivativeSystem;
    readonly events?: readonly IntegrationEvent[];
    readonly recordAcceptedStates?: boolean;
  },
  requestedSettings: DormandPrince54Settings,
): Promise<Result<DormandPrince54Result, DomainError>> {
  const settingsResult = normalizeSettings(requestedSettings);
  if (!settingsResult.ok) return settingsResult;
  const settings = settingsResult.value;
  const checkpoint = input.checkpoint;

  if (
    checkpoint.method !== DORMAND_PRINCE_54_METHOD ||
    checkpoint.methodVersion !== METHOD_VERSION ||
    checkpoint.settingsFingerprint !== fingerprint(settings) ||
    checkpoint.systemId !== input.system?.id ||
    checkpoint.systemVersion !== input.system?.version ||
    typeof input.system?.evaluate !== "function" ||
    !isValidEpoch(checkpoint.at.epoch) ||
    !Number.isFinite(checkpoint.at.elapsed) ||
    checkpoint.at.elapsed < 0 ||
    checkpoint.state.length !== settings.absoluteTolerances.length ||
    !isFiniteArray(checkpoint.state) ||
    ![
      checkpoint.acceptedSteps,
      checkpoint.rejectedSteps,
      checkpoint.derivativeEvaluations,
      checkpoint.eventEvaluations,
      checkpoint.eventRootIterations,
    ].every(validCounters) ||
    !Number.isFinite(checkpoint.nextStepSeconds) ||
    checkpoint.nextStepSeconds < settings.minimumStep ||
    checkpoint.nextStepSeconds > settings.maximumStep ||
    (input.recordAcceptedStates !== undefined && typeof input.recordAcceptedStates !== "boolean")
  ) {
    return err(integrationError("Checkpoint method, version, state dimension, or settings do not match this integration request."));
  }
  const intervalOrder = compareTimeInstants(checkpoint.at, input.endAt);
  if (!intervalOrder.ok || intervalOrder.value > 0) {
    return err(integrationError("Integration end instant must share the checkpoint epoch and not precede the checkpoint."));
  }
  const events = validateEvents(input.events);
  if (!events.ok) return events;
  if (typeof input.system?.evaluate !== "function") {
    return err(integrationError("A differential-equation evaluator is required."));
  }

  const stateDimension = checkpoint.state.length;
  let state: Float64Array<ArrayBufferLike> = Float64Array.from(checkpoint.state);
  let firstDerivative: Float64Array | undefined;
  let at = copyInstant(checkpoint.at);
  let nextStep = checkpoint.nextStepSeconds;
  const counters: MutableCounters = {
    acceptedSteps: checkpoint.acceptedSteps,
    rejectedSteps: checkpoint.rejectedSteps,
    derivativeEvaluations: checkpoint.derivativeEvaluations,
    eventEvaluations: checkpoint.eventEvaluations,
    eventRootIterations: checkpoint.eventRootIterations,
    lastAcceptedStepSeconds: 0,
    maximumObservedErrorNorm: 0,
  };
  const acceptedStates: DormandPrince54AcceptedState[] | undefined =
    input.recordAcceptedStates === true
      ? [Object.freeze({ at: copyInstant(at), state: immutableState(state) })]
      : undefined;
  const startValues = new Map<string, number>();
  for (const event of events.value) {
    const evaluated = eventValue(event, at, state, counters);
    if (!evaluated.ok) return evaluated;
    startValues.set(event.id, evaluated.value);
  }

  const totalDuration = input.endAt.elapsed - at.elapsed;
  if (totalDuration === 0) {
    const resultCheckpoint = createDormandPrince54Checkpoint({
      at,
      state: immutableState(state),
      systemId: input.system.id,
      systemVersion: input.system.version,
      nextStepSeconds: nextStep,
      acceptedSteps: counters.acceptedSteps,
      rejectedSteps: counters.rejectedSteps,
      derivativeEvaluations: counters.derivativeEvaluations,
      eventEvaluations: counters.eventEvaluations,
      eventRootIterations: counters.eventRootIterations,
    }, requestedSettings);
    if (!resultCheckpoint.ok) return resultCheckpoint;
    return ok(makeResult("completed", state, at, undefined, resultCheckpoint.value, counters, nextStep, acceptedStates));
  }

  while (at.elapsed < input.endAt.elapsed) {
    if (counters.acceptedSteps >= settings.maximumAcceptedSteps) {
      return err(integrationError("Maximum accepted integration step count was exceeded."));
    }
    const remaining = input.endAt.elapsed - at.elapsed;
    const h = Math.min(nextStep, settings.maximumStep, remaining);
    if (!(h > 0) || !Number.isFinite(h)) {
      return err(integrationError("Integration step underflowed or became non-finite."));
    }
    if (h < settings.minimumStep && remaining > settings.minimumStep) {
      return err(integrationError("Required step fell below the configured minimum step size."));
    }

    const trial = await dormandPrinceStep(
      input.system,
      at,
      state,
      h,
      settings.absoluteTolerances,
      settings.relativeTolerance,
      counters,
      firstDerivative,
    );
    if (!trial.ok) return trial;
    counters.maximumObservedErrorNorm = Math.max(counters.maximumObservedErrorNorm, trial.value.errorNorm);

    if (trial.value.errorNorm > 1) {
      counters.rejectedSteps += 1;
      if (counters.rejectedSteps > settings.maximumRejectedSteps) {
        return err(integrationError("Maximum rejected integration step count was exceeded."));
      }
      firstDerivative = trial.value.startDerivative;
      const reduced = h * stepFactor(trial.value.errorNorm, settings);
      if (reduced < settings.minimumStep || reduced === h) {
        return err(integrationError("Error tolerance cannot be met without violating the minimum step size."));
      }
      nextStep = Math.max(settings.minimumStep, reduced);
      continue;
    }

    counters.acceptedSteps += 1;
    counters.lastAcceptedStepSeconds = h;
    const computedStepEndAt = h === remaining
      ? ok(copyInstant(input.endAt))
      : addAt(at, h);
    if (!computedStepEndAt.ok) return computedStepEndAt;
    const stepEndAt = computedStepEndAt.value;
    if (stepEndAt.elapsed <= at.elapsed) {
      return err(integrationError("Accepted step did not advance the Float64 simulation clock."));
    }

    const eventRoots: RootOutcome[] = [];
    for (const event of events.value) {
      const startValue = startValues.get(event.id)!;
      const endValueResult = eventValue(event, stepEndAt, trial.value.state, counters);
      if (!endValueResult.ok) {
        return endValueResult;
      }
      const endValue = endValueResult.value;
      if (isCrossing(event.direction, startValue, endValue)) {
        const root = await locateEventRoot(
          input.system,
          event,
          at,
          state,
          trial.value.startDerivative,
          h,
          startValue,
          endValue,
          settings.absoluteTolerances,
          settings.relativeTolerance,
          settings,
          counters,
        );
        if (!root.ok) {
          return root;
        }
        eventRoots.push(root.value);
      }
      startValues.set(event.id, endValue);
    }

    if (eventRoots.length > 0) {
      eventRoots.sort((left, right) =>
        left.offsetSeconds - right.offsetSeconds ||
        (left.event.id < right.event.id ? -1 : left.event.id > right.event.id ? 1 : 0),
      );
      const first = eventRoots[0]!;
      const proposedNext = Math.min(
        settings.maximumStep,
        Math.max(settings.minimumStep, Math.min(nextStep, h)),
      );
      const eventCheckpoint = createDormandPrince54Checkpoint({
        at: first.at,
        state: immutableState(first.state),
        systemId: input.system.id,
        systemVersion: input.system.version,
        nextStepSeconds: proposedNext,
        acceptedSteps: counters.acceptedSteps,
        rejectedSteps: counters.rejectedSteps,
        derivativeEvaluations: counters.derivativeEvaluations,
        eventEvaluations: counters.eventEvaluations,
        eventRootIterations: counters.eventRootIterations,
      }, requestedSettings);
      if (!eventCheckpoint.ok) return eventCheckpoint;
      const detected: DetectedIntegrationEvent = Object.freeze({
        id: first.event.id,
        at: copyInstant(first.at),
        state: immutableState(first.state),
        value: first.value,
        direction: first.direction,
        terminal: first.event.terminal,
        rootIterations: first.iterations,
      });
      acceptedStates?.push(Object.freeze({
        at: copyInstant(first.at),
        state: immutableState(first.state),
      }));
      return ok(makeResult("event", first.state, first.at, detected, eventCheckpoint.value, counters, proposedNext, acceptedStates));
    }

    state = trial.value.state;
    at = stepEndAt;
    firstDerivative = trial.value.endDerivative;
    acceptedStates?.push(Object.freeze({
      at: copyInstant(at),
      state: immutableState(state),
    }));
    nextStep = Math.min(settings.maximumStep, Math.max(settings.minimumStep, h * stepFactor(trial.value.errorNorm, settings)));
  }

  const finalCheckpoint = createDormandPrince54Checkpoint({
    at,
    state: immutableState(state),
    systemId: input.system.id,
    systemVersion: input.system.version,
    nextStepSeconds: nextStep,
    acceptedSteps: counters.acceptedSteps,
    rejectedSteps: counters.rejectedSteps,
    derivativeEvaluations: counters.derivativeEvaluations,
    eventEvaluations: counters.eventEvaluations,
    eventRootIterations: counters.eventRootIterations,
  }, requestedSettings);
  if (!finalCheckpoint.ok) return finalCheckpoint;
  return ok(makeResult("completed", state, at, undefined, finalCheckpoint.value, counters, nextStep, acceptedStates));
}

function makeResult(
  status: "completed" | "event",
  state: Float64Array,
  at: TimeInstant,
  detectedEvent: DetectedIntegrationEvent | undefined,
  checkpoint: DormandPrince54Checkpoint,
  counters: MutableCounters,
  nextStep: number,
  acceptedStates: readonly DormandPrince54AcceptedState[] | undefined,
): DormandPrince54Result {
  return Object.freeze({
    status,
    finalState: immutableState(state),
    finalAt: copyInstant(at),
    ...(detectedEvent === undefined ? {} : { detectedEvent }),
    checkpoint,
    ...(acceptedStates === undefined ? {} : { acceptedStates: Object.freeze(acceptedStates.slice()) }),
    statistics: Object.freeze({
      acceptedSteps: counters.acceptedSteps,
      rejectedSteps: counters.rejectedSteps,
      derivativeEvaluations: counters.derivativeEvaluations,
      eventEvaluations: counters.eventEvaluations,
      eventRootIterations: counters.eventRootIterations,
      lastAcceptedStepSeconds: counters.lastAcceptedStepSeconds,
      suggestedNextStepSeconds: nextStep,
      maximumObservedErrorNorm: counters.maximumObservedErrorNorm,
    }),
  });
}
