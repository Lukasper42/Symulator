import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type { Seconds } from "../foundation/index.js";

/** The integration interval must use a common, explicitly declared epoch. */
export interface TimeInterval {
  readonly start: TimeInstant;
  readonly end: TimeInstant;
}

/**
 * Makes the state update algebra explicit, rather than letting an integrator
 * assume a particular state representation or physical unit system.
 */
export interface StateAlgebra<State, Derivative> {
  advance(state: State, derivative: Derivative, duration: Seconds): State;
}

export interface DifferentialEquation<State, Derivative> {
  evaluate(state: State, at: TimeInstant): Promise<Result<Derivative, DomainError>>;
}

export interface IntegrationProblem<State, Derivative> {
  readonly initialState: State;
  readonly interval: TimeInterval;
  readonly equation: DifferentialEquation<State, Derivative>;
  readonly stateAlgebra: StateAlgebra<State, Derivative>;
}

export interface IntegratorSettings {
  readonly absoluteTolerance: number;
  readonly relativeTolerance: number;
  readonly maximumStep: Seconds;
  readonly minimumStep?: Seconds;
  readonly maximumAcceptedSteps: number;
}

export interface IntegrationResult<State> {
  readonly finalState: State;
  readonly completedInterval: TimeInterval;
  readonly acceptedSteps: number;
}

/** Generic state-algebra port for alternate fixed-step, adaptive, symplectic, or implicit integrators. The concrete Float64 Dormand–Prince 5(4) baseline is exported separately from the module barrel. */
export interface NumericalIntegrator {
  integrate<State, Derivative>(
    problem: IntegrationProblem<State, Derivative>,
    settings: IntegratorSettings,
  ): Promise<Result<IntegrationResult<State>, DomainError>>;
}
