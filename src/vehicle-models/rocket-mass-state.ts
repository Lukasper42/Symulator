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
  /**
   * Index of the currently attached and active stage. Earlier stages are
   * jettisoned; later stages remain untouched until they become active.
   */
  readonly activeStageIndex: number;
  readonly remainingPropellantMasses: readonly Kilograms[];
  /** Must equal the configured dry mass of every stage before activeStageIndex. */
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
    configuration === null || typeof configuration !== "object" ||
    typeof configuration.id !== "string" || configuration.id.trim().length === 0 ||
    typeof configuration.version !== "string" || configuration.version.trim().length === 0 ||
    !Array.isArray(configuration.stages) || configuration.stages.length === 0 ||
    typeof configuration.payloadMass !== "number" ||
    !Number.isFinite(configuration.payloadMass) || configuration.payloadMass < 0
  ) {
    return vehicleError("validation.failed", "Rocket configuration requires a stable ID/version, at least one stage, and a finite non-negative payload mass.");
  }
  const stageIds = new Set<string>();
  let configuredTotalMass = configuration.payloadMass;
  for (const stage of configuration.stages) {
    if (
      stage === null || typeof stage !== "object" ||
      typeof stage.id !== "string" || stage.id.trim().length === 0 || stageIds.has(stage.id) ||
      typeof stage.dryMass !== "number" || !Number.isFinite(stage.dryMass) || stage.dryMass <= 0 ||
      typeof stage.propellantMass !== "number" || !Number.isFinite(stage.propellantMass) || stage.propellantMass < 0
    ) {
      return vehicleError("validation.failed", "Every stage needs a unique ID, positive finite dry mass, and non-negative finite propellant mass.");
    }
    stageIds.add(stage.id);
    configuredTotalMass += stage.dryMass + stage.propellantMass;
    if (!Number.isFinite(configuredTotalMass)) {
      return vehicleError("validation.failed", "Configured payload, dry-stage and propellant mass must have a finite total.");
    }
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
    state === null || typeof state !== "object" ||
    state.vehicleId !== configuration.id ||
    state.configurationVersion !== configuration.version ||
    !Number.isInteger(state.activeStageIndex) ||
    state.activeStageIndex < 0 ||
    state.activeStageIndex > configuration.stages.length ||
    !Array.isArray(state.remainingPropellantMasses) ||
    state.remainingPropellantMasses.length !== configuration.stages.length ||
    typeof state.discardedDryMass !== "number" ||
    !Number.isFinite(state.discardedDryMass) ||
    state.discardedDryMass < 0
  ) {
    return vehicleError("model.incompatible", "Mass state does not match the vehicle configuration identity, version, stage count, or active-stage bounds.");
  }

  let expectedDiscardedDryMass = 0;
  for (let i = 0; i < state.remainingPropellantMasses.length; i += 1) {
    const stage = configuration.stages[i];
    const remaining = state.remainingPropellantMasses[i];
    if (stage === undefined || typeof remaining !== "number" || !Number.isFinite(remaining)) {
      return vehicleError("model.incompatible", "Mass state must contain one finite numeric propellant inventory for every configured stage.");
    }
    if (remaining < 0 || remaining > stage.propellantMass) {
      return vehicleError("validation.failed", "Remaining propellant must be finite and within each stage's configured initial propellant mass.");
    }

    if (i < state.activeStageIndex) {
      if (remaining !== 0) {
        return vehicleError("model.incompatible", "A jettisoned stage cannot retain propellant in the serial-stage mass state.");
      }
      expectedDiscardedDryMass += stage.dryMass;
      if (!Number.isFinite(expectedDiscardedDryMass)) {
        return vehicleError("model.incompatible", "Discarded dry-stage mass must remain finite.");
      }
    } else if (i > state.activeStageIndex && remaining !== stage.propellantMass) {
      return vehicleError("model.incompatible", "A future stage cannot consume propellant before it becomes the active stage.");
    }
  }

  if (state.discardedDryMass !== expectedDiscardedDryMass) {
    return vehicleError("model.incompatible", "Discarded dry mass must equal the configured dry mass of all stages before the active stage.");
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
      configuration.stages.map((stage) => si.kilograms(stage.propellantMass)),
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
    const stage = configuration.stages[i];
    const remainingPropellant = state.remainingPropellantMasses[i];
    if (stage === undefined || remainingPropellant === undefined) {
      return err(vehicleError("model.incompatible", "Validated mass state is missing an attached stage or its propellant inventory."));
    }
    total += stage.dryMass + remainingPropellant;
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
  const requested = requestedMass;
  if (typeof requested !== "number" || !Number.isFinite(requested) || requested < 0) {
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

  const activeStagePropellant = state.remainingPropellantMasses[state.activeStageIndex];
  if (activeStagePropellant === undefined) {
    return err(vehicleError("model.incompatible", "The active stage has no propellant inventory entry."));
  }
  const available = activeStagePropellant;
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
  const remainingPropellant = state.remainingPropellantMasses[state.activeStageIndex];
  if (stage === undefined || remainingPropellant === undefined || remainingPropellant !== 0) {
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
