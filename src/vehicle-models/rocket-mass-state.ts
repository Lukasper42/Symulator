import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  Kilograms,
  Result,
  VehicleId,
} from "../foundation/index.js";

export interface RocketStageDefinition {
  readonly id: string;
  /** Includes tanks, engines and all retained hardware for this stage. */
  readonly dryMass: Kilograms;
  readonly propellantMass: Kilograms;
}

export interface RocketVehicleConfiguration {
  readonly id: VehicleId;
  readonly version: string;
  /** Ordered first-stage (bottom) to upper-stage stack. */
  readonly stages: readonly RocketStageDefinition[];
  readonly payloadMass: Kilograms;
}

export interface RocketVehicleMassState {
  readonly vehicleId: VehicleId;
  readonly configurationVersion: string;
  /** Index of the currently attached and active stage; stages before it are jettisoned. */
  readonly activeStageIndex: number;
  readonly remainingPropellantMasses: readonly Kilograms[];
  readonly discardedDryMass: Kilograms;
}

export interface PropellantConsumptionResult {
  readonly state: RocketVehicleMassState;
  readonly consumedMass: Kilograms;
  readonly remainingActiveStagePropellant: Kilograms;
  readonly activeStageDepleted: boolean;
}

export interface StageSeparationResult {
  readonly state: RocketVehicleMassState;
  readonly separatedStageId: string;
  readonly jettisonedDryMass: Kilograms;
  readonly totalMassAfterSeparation: Kilograms;
}

function vehicleError(
  code: "validation.failed" | "model.incompatible" | "vehicle.stage-not-separable",
  message: string,
): DomainError {
  return Object.freeze({ name: "DomainError", code, message });
}

function validateConfiguration(configuration: RocketVehicleConfiguration): DomainError | undefined {
  if (
    typeof configuration.id !== "string" || configuration.id.length === 0 ||
    typeof configuration.version !== "string" || configuration.version.length === 0 ||
    !Array.isArray(configuration.stages) || configuration.stages.length === 0 ||
    !Number.isFinite(Number(configuration.payloadMass)) || Number(configuration.payloadMass) < 0
  ) {
    return vehicleError("validation.failed", "Rocket configuration requires a stable ID/version, at least one stage, and a finite non-negative payload mass.");
  }
  const stageIds = new Set<string>();
  for (const stage of configuration.stages) {
    if (
      typeof stage.id !== "string" || stage.id.length === 0 || stageIds.has(stage.id) ||
      !Number.isFinite(Number(stage.dryMass)) || Number(stage.dryMass) <= 0 ||
      !Number.isFinite(Number(stage.propellantMass)) || Number(stage.propellantMass) < 0
    ) {
      return vehicleError("validation.failed", "Every stage needs a unique ID, positive finite dry mass, and non-negative finite propellant mass.");
    }
    stageIds.add(stage.id);
  }
  return undefined;
}

function validateMassState(
  configuration: RocketVehicleConfiguration,
  state: RocketVehicleMassState,
): DomainError | undefined {
  const configError = validateConfiguration(configuration);
  if (configError !== undefined) return configError;
  if (
    state.vehicleId !== configuration.id ||
    state.configurationVersion !== configuration.version ||
    !Number.isInteger(state.activeStageIndex) ||
    state.activeStageIndex < 0 ||
    state.activeStageIndex > configuration.stages.length ||
    !Array.isArray(state.remainingPropellantMasses) ||
    state.remainingPropellantMasses.length !== configuration.stages.length ||
    !Number.isFinite(Number(state.discardedDryMass)) ||
    Number(state.discardedDryMass) < 0
  ) {
    return vehicleError("model.incompatible", "Mass state does not match the vehicle configuration ID, version, stage count, or active-stage bounds.");
  }
  for (let i = 0; i < state.remainingPropellantMasses.length; i += 1) {
    const remaining = Number(state.remainingPropellantMasses[i]);
    const original = Number(configuration.stages[i]?.propellantMass);
    if (!Number.isFinite(remaining) || remaining < 0 || remaining > original) {
      return vehicleError("validation.failed", "Remaining propellant must be finite and within each stage's configured initial propellant mass.");
    }
  }
  return undefined;
}

/** Create the immutable initial mass state for a versioned serial-stage vehicle. */
export function createRocketVehicleMassState(
  configuration: RocketVehicleConfiguration,
): Result<RocketVehicleMassState, DomainError> {
  const error = validateConfiguration(configuration);
  if (error !== undefined) return err(error);
  return ok(Object.freeze({
    vehicleId: configuration.id,
    configurationVersion: configuration.version,
    activeStageIndex: 0,
    remainingPropellantMasses: Object.freeze(
      configuration.stages.map((stage) => si.kilograms(Number(stage.propellantMass))),
    ),
    discardedDryMass: si.kilograms(0),
  }));
}

/** Return payload + attached dry mass + unspent propellant; jettisoned hardware is excluded. */
export function getRocketVehicleTotalMass(
  configuration: RocketVehicleConfiguration,
  state: RocketVehicleMassState,
): Result<Kilograms, DomainError> {
  const error = validateMassState(configuration, state);
  if (error !== undefined) return err(error);
  let total = Number(configuration.payloadMass);
  for (let i = state.activeStageIndex; i < configuration.stages.length; i += 1) {
    total += Number(configuration.stages[i]?.dryMass ?? 0);
    total += Number(state.remainingPropellantMasses[i] ?? 0);
  }
  if (!Number.isFinite(total) || total <= 0) {
    return err(vehicleError("validation.failed", "Computed vehicle mass must remain finite and positive."));
  }
  return ok(si.kilograms(total));
}

/**
 * Consume propellant only from the active stage. Excess requested consumption
 * is capped at the available amount and reported through activeStageDepleted;
 * the caller must stop/handle the depletion event before continuing a burn.
 */
export function consumeActiveStagePropellant(
  configuration: RocketVehicleConfiguration,
  state: RocketVehicleMassState,
  requestedMass: Kilograms,
): Result<PropellantConsumptionResult, DomainError> {
  const error = validateMassState(configuration, state);
  if (error !== undefined) return err(error);
  const requested = Number(requestedMass);
  if (!Number.isFinite(requested) || requested < 0) {
    return err(vehicleError("validation.failed", "Requested propellant consumption must be a finite non-negative mass in kilograms."));
  }

  if (state.activeStageIndex >= configuration.stages.length) {
    return ok(Object.freeze({
      state,
      consumedMass: si.kilograms(0),
      remainingActiveStagePropellant: si.kilograms(0),
      activeStageDepleted: true,
    }));
  }

  const available = Number(state.remainingPropellantMasses[state.activeStageIndex] ?? 0);
  const consumed = Math.min(requested, available);
  const remaining = available - consumed;
  const propellant = [...state.remainingPropellantMasses];
  propellant[state.activeStageIndex] = si.kilograms(remaining);
  const nextState = Object.freeze({
    ...state,
    remainingPropellantMasses: Object.freeze(propellant),
  });
  return ok(Object.freeze({
    state: nextState,
    consumedMass: si.kilograms(consumed),
    remainingActiveStagePropellant: si.kilograms(remaining),
    activeStageDepleted: remaining === 0,
  }));
}

/** Jettison the active stage only after its propellant has been fully consumed. */
export function separateSpentRocketStage(
  configuration: RocketVehicleConfiguration,
  state: RocketVehicleMassState,
): Result<StageSeparationResult, DomainError> {
  const error = validateMassState(configuration, state);
  if (error !== undefined) return err(error);
  const stage = configuration.stages[state.activeStageIndex];
  if (stage === undefined || Number(state.remainingPropellantMasses[state.activeStageIndex]) !== 0) {
    return err(vehicleError("vehicle.stage-not-separable", "Only the active stage with exactly zero remaining propellant can be separated."));
  }
  const nextState: RocketVehicleMassState = Object.freeze({
    ...state,
    activeStageIndex: state.activeStageIndex + 1,
    discardedDryMass: si.kilograms(
      Number(state.discardedDryMass) + Number(stage.dryMass),
    ),
  });
  const totalMass = getRocketVehicleTotalMass(configuration, nextState);
  if (!totalMass.ok) return totalMass;
  return ok(Object.freeze({
    state: nextState,
    separatedStageId: stage.id,
    jettisonedDryMass: si.kilograms(Number(stage.dryMass)),
    totalMassAfterSeparation: totalMass.value,
  }));
}
