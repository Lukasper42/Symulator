import { compareTimeInstants, err, identifier, ok, si } from "../foundation/index.js";
import type { DomainError, JsonObject, Result, TimeInstant } from "../foundation/index.js";
import { validateMissionConfiguration } from "../configuration/index.js";
import type { MissionConfiguration } from "../configuration/index.js";
import {
  SIX_DOF_ROCKET_STATE_INDEX,
  simulateSixDofRocketFlight,
} from "../flight-dynamics/index.js";
import type { SixDofRocketFlightConfiguration, SixDofRocketFlightRun } from "../flight-dynamics/index.js";
import { DORMAND_PRINCE_54_METHOD } from "../numerical-integration/index.js";
import type {
  DormandPrince54AcceptedState,
  DormandPrince54Checkpoint,
} from "../numerical-integration/index.js";
import { normalizeQuaternion } from "../mathematics/index.js";
import { createPointMassGravityModel } from "../orbital-mechanics/index.js";
import { createInMemoryTelemetryRecorder, restoreTelemetryArchive } from "../telemetry/index.js";
import type { TelemetryArchive, TelemetryFrame, TelemetrySample, TelemetryValue } from "../telemetry/index.js";
import type { SimulationSnapshot } from "../simulation-core/index.js";
import type { VehicleState } from "../vehicle-models/index.js";

export interface MissionExecutionResult {
  readonly configuration: MissionConfiguration;
  readonly warnings: readonly string[];
  readonly flight: SixDofRocketFlightRun;
  readonly telemetryArchive: TelemetryArchive;
  /** One actual telemetry frame for the initial state and every accepted ODE endpoint. */
  readonly telemetrySampling: "initial-and-accepted-step-endpoints";
}

export interface MissionExecutionPausedProgress {
  readonly status: "paused";
  /** Exact simulation instant at which this execution slice committed. */
  readonly at: TimeInstant;
  readonly flight: SixDofRocketFlightRun;
  readonly telemetryArchive: TelemetryArchive;
}

export type MissionExecutionProgress =
  | MissionExecutionPausedProgress
  | { readonly status: "completed"; readonly result: MissionExecutionResult };

/**
 * In-process, single-owner session for the asynchronous six-DOF mission use case.
 * Each advanceUntil call commits one simulation-time slice; pausing means not
 * requesting another slice. It does not interrupt an in-flight solver call.
 */
export interface MissionExecutionSession {
  readonly endAt: TimeInstant;
  advanceUntil(until: TimeInstant): Promise<Result<MissionExecutionProgress, DomainError>>;
}

interface VehicleStateInput {
  readonly at: TimeInstant;
  readonly position: VehicleState["translationalState"]["position"];
  readonly velocity: VehicleState["translationalState"]["velocity"];
  readonly attitude: NonNullable<VehicleState["attitude"]>;
  readonly angularVelocity: NonNullable<VehicleState["angularVelocity"]>;
  readonly mass: VehicleState["massProperties"]["mass"];
}

function createVehicleState(
  configuration: MissionConfiguration,
  input: VehicleStateInput,
): VehicleState {
  // The six-DOF model propagates the vehicle centre of mass and holds its
  // configured body-frame inertia tensor constant throughout this burn.
  return Object.freeze({
    vehicleId: configuration.vehicle.id,
    at: input.at,
    referenceFrame: configuration.frame.id,
    translationalState: Object.freeze({
      position: input.position,
      velocity: input.velocity,
    }),
    massProperties: Object.freeze({
      mass: input.mass,
      centerOfMass: Object.freeze({
        x: si.meters(0),
        y: si.meters(0),
        z: si.meters(0),
      }),
      inertiaTensor: configuration.vehicle.inertiaTensorBody,
    }),
    attitude: input.attitude,
    angularVelocity: input.angularVelocity,
  });
}

function createSnapshot(
  configuration: MissionConfiguration,
  vehicle: VehicleState,
  sequence: number,
  stateKind: "initial" | "intermediate" | "final",
  flight?: SixDofRocketFlightRun,
): SimulationSnapshot {
  const missionMetadata: JsonObject = Object.freeze({
    configurationId: configuration.id,
    runId: configuration.simulation.runId,
    stateKind,
    referenceFrameId: configuration.frame.id,
    frameSourceUri: configuration.frame.sourceUri,
    vehicleSourceUri: configuration.vehicle.sourceUri,
    initialStateSourceUri: configuration.vehicle.initialStateSourceUri,
    vehicleVersion: configuration.vehicle.version,
    propulsionId: configuration.propulsion.definition.id,
    propulsionVersion: configuration.propulsion.definition.version,
    propulsionSourceUri: configuration.propulsion.sourceUri,
    gravityId: configuration.gravity.definition.id,
    gravityVersion: configuration.gravity.definition.version,
    gravitySourceUri: configuration.gravity.sourceUri,
    atmosphereModelId: configuration.environment.atmosphereModelId,
    atmosphereModelVersion: configuration.environment.atmosphereModelVersion,
    atmosphereSourceUri: configuration.environment.atmosphereSourceUri,
    uncertaintyModel: configuration.uncertaintyModel,
    integrationMethod: DORMAND_PRINCE_54_METHOD,
    ...(flight === undefined ? {} : {
      integrationStatus: flight.integration.status,
      detectedEventId: flight.integration.detectedEvent?.id ?? null,
    }),
  });
  const extensions: JsonObject = Object.freeze({ mission: missionMetadata });
  return Object.freeze({
    simulationId: configuration.simulation.simulationId,
    scenarioId: configuration.simulation.scenarioId,
    sequence,
    state: Object.freeze({
      at: vehicle.at,
      vehicles: Object.freeze([vehicle]),
      extensions,
    }),
  });
}

function createSample(
  channel: string,
  at: TimeInstant,
  value: TelemetryValue,
): TelemetrySample {
  return Object.freeze({
    channelId: identifier<"telemetry-channel-id">(channel),
    at,
    value: Object.freeze(value),
  });
}

function createTelemetryFrame(
  configuration: MissionConfiguration,
  vehicle: VehicleState,
  sequence: number,
  stateKind: "initial" | "intermediate" | "final",
  propellantMass: number,
  altitude: number,
  flight?: SixDofRocketFlightRun,
): Result<TelemetryFrame, DomainError> {
  const attitude = vehicle.attitude;
  const angularVelocity = vehicle.angularVelocity;
  if (attitude === undefined || angularVelocity === undefined) {
    return err(Object.freeze({
      name: "DomainError",
      code: "simulation.invalid-state",
      message: "Mission telemetry requires the actual vehicle attitude and body angular velocity.",
    }));
  }
  if (!Number.isFinite(propellantMass) || propellantMass < 0 || !Number.isFinite(altitude)) {
    return err(Object.freeze({
      name: "DomainError",
      code: "simulation.invalid-state",
      message: "Mission telemetry requires finite non-negative propellant mass and finite altitude.",
    }));
  }

  const at = vehicle.at;
  const samples = Object.freeze([
    createSample("vehicle.position.inertial", at, {
      kind: "vector3",
      value: vehicle.translationalState.position,
      siUnit: "m",
    }),
    createSample("vehicle.velocity.inertial", at, {
      kind: "vector3",
      value: vehicle.translationalState.velocity,
      siUnit: "m/s",
    }),
    createSample("vehicle.attitude.body-to-inertial.x", at, {
      kind: "scalar", value: attitude.x, siUnit: "1",
    }),
    createSample("vehicle.attitude.body-to-inertial.y", at, {
      kind: "scalar", value: attitude.y, siUnit: "1",
    }),
    createSample("vehicle.attitude.body-to-inertial.z", at, {
      kind: "scalar", value: attitude.z, siUnit: "1",
    }),
    createSample("vehicle.attitude.body-to-inertial.w", at, {
      kind: "scalar", value: attitude.w, siUnit: "1",
    }),
    createSample("vehicle.angular-velocity.body", at, {
      kind: "vector3", value: angularVelocity, siUnit: "rad/s",
    }),
    createSample("vehicle.propellant-mass", at, {
      kind: "scalar", value: propellantMass, siUnit: "kg",
    }),
    createSample("vehicle.total-mass", at, {
      kind: "scalar", value: Number(vehicle.massProperties.mass), siUnit: "kg",
    }),
    createSample("vehicle.geometric-altitude", at, {
      kind: "scalar", value: altitude, siUnit: "m",
    }),
  ]);

  return ok(Object.freeze({
    snapshot: createSnapshot(configuration, vehicle, sequence, stateKind, flight),
    samples,
  }));
}

function sameInstant(left: TimeInstant, right: TimeInstant): boolean {
  return left.epoch.iso8601 === right.epoch.iso8601 &&
    left.epoch.standard === right.epoch.standard &&
    left.elapsed === right.elapsed;
}

function createAcceptedStateTelemetryFrame(
  configuration: MissionConfiguration,
  acceptedState: DormandPrince54AcceptedState,
  sequence: number,
  isFinal: boolean,
  flight: SixDofRocketFlightRun,
): Result<TelemetryFrame, DomainError> {
  const index = SIX_DOF_ROCKET_STATE_INDEX;
  const state = acceptedState.state;
  if (state.length !== index.dimension || !state.every(Number.isFinite)) {
    return err(Object.freeze({
      name: "DomainError",
      code: "simulation.invalid-state",
      message: "Accepted six-DOF telemetry state must contain fourteen finite components.",
    }));
  }

  const rawPropellantMass = state[index.propellantMass]!;
  const propellantTolerance = configuration.integrator.absoluteTolerances[index.propellantMass]!;
  if (rawPropellantMass < -propellantTolerance ||
      rawPropellantMass > Number(configuration.vehicle.initialPropellantMass) + propellantTolerance) {
    return err(Object.freeze({
      name: "DomainError",
      code: "simulation.invalid-state",
      message: "Accepted telemetry propellant mass is outside the configured physical bounds.",
    }));
  }
  // A root-located depletion state may differ from zero by at most its declared
  // component absolute tolerance; only that numerical residual is projected to zero.
  const propellantMass = Math.max(0, rawPropellantMass);
  const totalMass = Number(configuration.vehicle.dryMass) +
    Number(configuration.vehicle.payloadMass) + propellantMass;
  const radius = Math.hypot(
    state[index.positionX]!,
    state[index.positionY]!,
    state[index.positionZ]!,
  );
  const altitude = radius - Number(configuration.environment.referenceRadius);
  if (!Number.isFinite(totalMass) || totalMass <= 0 ||
      !Number.isFinite(radius) || radius <= 0 || !Number.isFinite(altitude)) {
    return err(Object.freeze({
      name: "DomainError",
      code: "simulation.invalid-state",
      message: "Accepted telemetry state cannot be represented as finite vehicle mass and altitude.",
    }));
  }

  const attitude = normalizeQuaternion({
    x: state[index.attitudeX]!,
    y: state[index.attitudeY]!,
    z: state[index.attitudeZ]!,
    w: state[index.attitudeW]!,
  });
  if (!attitude.ok) return attitude;

  const vehicle = createVehicleState(configuration, {
    at: acceptedState.at,
    position: Object.freeze({
      x: si.meters(state[index.positionX]!),
      y: si.meters(state[index.positionY]!),
      z: si.meters(state[index.positionZ]!),
    }),
    velocity: Object.freeze({
      x: si.metersPerSecond(state[index.velocityX]!),
      y: si.metersPerSecond(state[index.velocityY]!),
      z: si.metersPerSecond(state[index.velocityZ]!),
    }),
    attitude: attitude.value,
    angularVelocity: Object.freeze({
      x: si.radiansPerSecond(state[index.angularVelocityX]!),
      y: si.radiansPerSecond(state[index.angularVelocityY]!),
      z: si.radiansPerSecond(state[index.angularVelocityZ]!),
    }),
    mass: si.kilograms(totalMass),
  });
  const stateKind = sequence === 0 ? "initial" : isFinal ? "final" : "intermediate";
  return createTelemetryFrame(
    configuration,
    vehicle,
    sequence,
    stateKind,
    propellantMass,
    altitude,
    isFinal ? flight : undefined,
  );
}


function createFlightConfiguration(
  configuration: MissionConfiguration,
): Result<SixDofRocketFlightConfiguration, DomainError> {
  const gravity = createPointMassGravityModel(configuration.gravity.definition);
  if (!gravity.ok) return gravity;

  const vehicle = configuration.vehicle;
  return ok(Object.freeze({
    id: identifier<"model-id">(configuration.id + ":six-dof"),
    version: vehicle.version,
    vehicleId: vehicle.id,
    primaryBody: configuration.primaryBody,
    inertialFrame: configuration.frame.id,
    referenceRadius: configuration.environment.referenceRadius,
    dryMass: vehicle.dryMass,
    payloadMass: vehicle.payloadMass,
    initialPropellantMass: vehicle.initialPropellantMass,
    initialPositionInertial: vehicle.initialPositionInertial,
    initialVelocityInertial: vehicle.initialVelocityInertial,
    initialAttitudeBodyToInertial: vehicle.initialAttitudeBodyToInertial,
    initialAngularVelocityBody: vehicle.initialAngularVelocityBody,
    inertiaTensorBody: vehicle.inertiaTensorBody,
    atmosphereAngularVelocityInertial: configuration.environment.atmosphereAngularVelocityInertial,
    windVelocityInertial: configuration.environment.windVelocityInertial,
    engine: configuration.propulsion.definition,
    thrustDirectionBody: vehicle.thrustDirectionBody,
    engineMountPositionBody: vehicle.engineMountPositionBody,
    throttle: vehicle.throttle,
    referenceArea: vehicle.referenceAreaSquareMeters,
    dragCoefficient: vehicle.dragCoefficient,
    liftCoefficient: vehicle.liftCoefficient,
    liftNormalDirectionBody: vehicle.liftNormalDirectionBody,
    aerodynamicCenterOfPressureBody: vehicle.aerodynamicCenterOfPressureBody,
    controlMomentBody: vehicle.controlMomentBody,
    ...(configuration.attitudeRegulationController === undefined
      ? {}
      : { attitudeRegulationController: configuration.attitudeRegulationController }),
    gravity: gravity.value,
  }));
}

function copyInstant(at: TimeInstant): TimeInstant {
  return Object.freeze({
    epoch: Object.freeze({
      iso8601: at.epoch.iso8601,
      standard: at.epoch.standard,
    }),
    elapsed: si.seconds(at.elapsed),
  });
}

function executionFailure(
  message: string,
  code: DomainError["code"] = "simulation.invalid-state",
  cause?: unknown,
): DomainError {
  return Object.freeze({
    name: "DomainError",
    code,
    message,
    ...(cause === undefined ? {} : { cause }),
  });
}

function sameState(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length &&
    left.every((value, index) => value === right[index]);
}

/**
 * Create an immutable-configuration, in-process mission session. Hosts request
 * bounded simulation-time slices with advanceUntil; the returned paused state
 * is committed and may be inspected while no further slice is requested.
 */
export async function createMissionExecutionSession(
  raw: unknown,
): Promise<Result<MissionExecutionSession, DomainError>> {
  try {
    const validation = validateMissionConfiguration(raw);
    if (!validation.ok) return validation;

    const configuration = validation.value.configuration;
    const flightConfiguration = createFlightConfiguration(configuration);
    if (!flightConfiguration.ok) return flightConfiguration;

    let checkpoint: DormandPrince54Checkpoint | undefined;
    let acceptedStates: readonly DormandPrince54AcceptedState[] = Object.freeze([]);
    let telemetryArchive: TelemetryArchive | undefined;
    let currentProgress: MissionExecutionProgress | undefined;
    let completedResult: MissionExecutionResult | undefined;
    let maximumObservedErrorNorm = 0;
    let advancing = false;

    const advanceUntil = async (
      until: TimeInstant,
    ): Promise<Result<MissionExecutionProgress, DomainError>> => {
      if (advancing) {
        return err(executionFailure(
          "A mission execution slice is already in progress; concurrent advancement is not supported.",
        ));
      }
      advancing = true;
      try {
        if (completedResult !== undefined) {
          if (
            currentProgress?.status === "completed" &&
            sameInstant(until, completedResult.flight.integration.finalAt)
          ) return ok(currentProgress);
          return err(executionFailure(
            "A completed mission execution session cannot be advanced again.",
          ));
        }

        const fromStart = compareTimeInstants(configuration.simulation.startAt, until);
        if (!fromStart.ok) return fromStart;
        const toEnd = compareTimeInstants(until, configuration.simulation.endAt);
        if (!toEnd.ok) return toEnd;
        if (fromStart.value > 0 || toEnd.value > 0) {
          return err(executionFailure(
            "Mission execution slice must lie within the configured simulation interval.",
            "simulation.invalid-time",
          ));
        }

        const requestedAt = copyInstant(until);
        if (checkpoint !== undefined) {
          const order = compareTimeInstants(checkpoint.at, requestedAt);
          if (!order.ok) return order;
          if (order.value > 0) {
            return err(executionFailure(
              "Mission execution cannot resume before its last committed checkpoint.",
              "simulation.invalid-time",
            ));
          }
          if (order.value === 0) {
            if (currentProgress !== undefined) return ok(currentProgress);
            return err(executionFailure(
              "Mission checkpoint exists without a committed progress result.",
            ));
          }
        }

        const flightResult = await simulateSixDofRocketFlight({
          configuration: flightConfiguration.value,
          startAt: checkpoint?.at ?? configuration.simulation.startAt,
          endAt: requestedAt,
          recordAcceptedStates: true,
          ...(checkpoint === undefined ? {} : { checkpoint }),
        }, configuration.integrator);
        if (!flightResult.ok) return flightResult;

        const integration = flightResult.value.integration;
        const sliceStates = integration.acceptedStates;
        const previousAcceptedSteps = checkpoint?.acceptedSteps ?? 0;
        const newAcceptedSteps = integration.statistics.acceptedSteps - previousAcceptedSteps;
        if (
          sliceStates === undefined ||
          sliceStates.length === 0 ||
          !Number.isSafeInteger(newAcceptedSteps) ||
          newAcceptedSteps < 0 ||
          sliceStates.length !== newAcceptedSteps + 1
        ) {
          return err(executionFailure(
            "Six-DOF restart history must contain exactly the checkpoint state and every newly accepted endpoint.",
          ));
        }

        const firstState = sliceStates[0];
        const lastState = sliceStates[sliceStates.length - 1];
        if (
          firstState === undefined ||
          lastState === undefined ||
          (checkpoint === undefined
            ? !sameInstant(firstState.at, configuration.simulation.startAt)
            : !sameInstant(firstState.at, checkpoint.at) ||
              !sameState(firstState.state, checkpoint.state)) ||
          !sameInstant(lastState.at, integration.finalAt) ||
          !sameState(lastState.state, integration.finalState)
        ) {
          return err(executionFailure(
            "Six-DOF restart history does not match the previous checkpoint and committed integration endpoint.",
          ));
        }

        for (let index = 0; index < sliceStates.length; index += 1) {
          const current = sliceStates[index];
          if (
            current === undefined ||
            current.state.length !== SIX_DOF_ROCKET_STATE_INDEX.dimension ||
            !current.state.every(Number.isFinite) ||
            current.at.epoch.iso8601 !== configuration.simulation.startAt.epoch.iso8601 ||
            current.at.epoch.standard !== configuration.simulation.startAt.epoch.standard
          ) {
            return err(executionFailure(
              "Six-DOF accepted states must retain the mission epoch and fourteen finite state components.",
            ));
          }
          if (
            index > 0 &&
            current.at.elapsed <= sliceStates[index - 1]!.at.elapsed
          ) {
            return err(executionFailure(
              "Six-DOF accepted-state instants must be strictly increasing within each execution slice.",
            ));
          }
        }

        const reachedMissionEnd = sameInstant(integration.finalAt, configuration.simulation.endAt);
        const completed = integration.status === "event" || reachedMissionEnd;
        if (!completed && !sameInstant(integration.finalAt, requestedAt)) {
          return err(executionFailure(
            "A non-terminal execution slice must stop at its exact requested simulation instant.",
          ));
        }

        const newStates = checkpoint === undefined ? sliceStates : sliceStates.slice(1);
        const combinedStates = Object.freeze([...acceptedStates, ...newStates]);
        const recorderResult = telemetryArchive === undefined
          ? ok(createInMemoryTelemetryRecorder(
            configuration.simulation.simulationId,
            configuration.simulation.scenarioId,
          ))
          : await restoreTelemetryArchive(telemetryArchive);
        if (!recorderResult.ok) return recorderResult;
        const recorder = recorderResult.value;
        let sequence = telemetryArchive?.frames.length ?? 0;
        const firstNewIndex = checkpoint === undefined ? 0 : 1;
        for (let index = firstNewIndex; index < sliceStates.length; index += 1) {
          const state = sliceStates[index];
          if (state === undefined) {
            return err(executionFailure("Accepted-state history contains a missing entry."));
          }
          const isFinalFrame = completed && index === sliceStates.length - 1;
          const frame = createAcceptedStateTelemetryFrame(
            configuration,
            state,
            sequence,
            isFinalFrame,
            flightResult.value,
          );
          if (!frame.ok) return frame;
          const published = await recorder.publish(frame.value);
          if (!published.ok) return published;
          sequence += 1;
        }

        const nextArchive = recorder.archive();
        if (nextArchive.frames.length !== combinedStates.length) {
          return err(executionFailure(
            "Mission telemetry frame count must equal the committed accepted-state history length.",
          ));
        }
        const nextMaximumObservedErrorNorm = Math.max(
          maximumObservedErrorNorm,
          integration.statistics.maximumObservedErrorNorm,
        );
        const mergedIntegration = Object.freeze({
          ...integration,
          acceptedStates: combinedStates,
          statistics: Object.freeze({
            ...integration.statistics,
            maximumObservedErrorNorm: nextMaximumObservedErrorNorm,
          }),
        });
        const mergedFlight: SixDofRocketFlightRun = Object.freeze({
          ...flightResult.value,
          integration: mergedIntegration,
        });

        const nextProgress: MissionExecutionProgress = completed
          ? Object.freeze({
            status: "completed" as const,
            result: Object.freeze({
              configuration,
              warnings: validation.value.warnings,
              flight: mergedFlight,
              telemetryArchive: nextArchive,
              telemetrySampling: "initial-and-accepted-step-endpoints" as const,
            }),
          })
          : Object.freeze({
            status: "paused" as const,
            at: integration.finalAt,
            flight: mergedFlight,
            telemetryArchive: nextArchive,
          });

        checkpoint = integration.checkpoint;
        acceptedStates = combinedStates;
        telemetryArchive = nextArchive;
        maximumObservedErrorNorm = nextMaximumObservedErrorNorm;
        currentProgress = nextProgress;
        if (nextProgress.status === "completed") completedResult = nextProgress.result;
        return ok(nextProgress);
      } catch (cause) {
        return err(executionFailure(
          "Mission execution slice failed unexpectedly at the application boundary.",
          "data.unavailable",
          cause,
        ));
      } finally {
        advancing = false;
      }
    };

    return ok(Object.freeze({
      endAt: configuration.simulation.endAt,
      advanceUntil,
    }));
  } catch (cause) {
    return err(executionFailure(
      "Mission execution session could not be created at the application boundary.",
      "data.unavailable",
      cause,
    ));
  }
}

/**
 * Execute a validated Earth single-burn mission to its configured end instant.
 * The one-shot API is a convenience wrapper over the same resumable session
 * used by hosts that advance through bounded simulation-time slices.
 */
export async function executeMissionConfiguration(
  raw: unknown,
): Promise<Result<MissionExecutionResult, DomainError>> {
  const session = await createMissionExecutionSession(raw);
  if (!session.ok) return session;
  const progress = await session.value.advanceUntil(session.value.endAt);
  if (!progress.ok) return progress;
  if (progress.value.status !== "completed") {
    return err(executionFailure(
      "Mission execution reached its requested end instant without a completed outcome.",
    ));
  }
  return ok(progress.value.result);
}
