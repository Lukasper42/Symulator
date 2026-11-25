import { err, identifier, ok, si } from "../foundation/index.js";
import type { DomainError, JsonObject, Result, TimeInstant } from "../foundation/index.js";
import { validateMissionConfiguration } from "../configuration/index.js";
import type { MissionConfiguration } from "../configuration/index.js";
import {
  SIX_DOF_ROCKET_STATE_INDEX,
  simulateSixDofRocketFlight,
} from "../flight-dynamics/index.js";
import type { SixDofRocketFlightConfiguration, SixDofRocketFlightRun } from "../flight-dynamics/index.js";
import { DORMAND_PRINCE_54_METHOD } from "../numerical-integration/index.js";
import type { DormandPrince54AcceptedState } from "../numerical-integration/index.js";
import { normalizeQuaternion } from "../mathematics/index.js";
import { createPointMassGravityModel } from "../orbital-mechanics/index.js";
import { createInMemoryTelemetryRecorder } from "../telemetry/index.js";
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

/**
 * Execute a validated Earth single-burn mission outside the synchronous
 * deterministic-kernel model contract. The ODE solver is asynchronous and
 * remains in the flight-dynamics boundary.
 */
export async function executeMissionConfiguration(
  raw: unknown,
): Promise<Result<MissionExecutionResult, DomainError>> {
  try {
    const validation = validateMissionConfiguration(raw);
    if (!validation.ok) return validation;

    const configuration = validation.value.configuration;
    const gravity = createPointMassGravityModel(configuration.gravity.definition);
    if (!gravity.ok) return gravity;

    const vehicle = configuration.vehicle;
    const flightConfiguration: SixDofRocketFlightConfiguration = Object.freeze({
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
    });

    const flight = await simulateSixDofRocketFlight({
      configuration: flightConfiguration,
      startAt: configuration.simulation.startAt,
      endAt: configuration.simulation.endAt,
      recordAcceptedStates: true,
    }, configuration.integrator);
    if (!flight.ok) return flight;

    const acceptedStates = flight.value.integration.acceptedStates;
    if (acceptedStates === undefined || acceptedStates.length === 0 ||
        acceptedStates.length !== flight.value.integration.statistics.acceptedSteps + 1) {
      return err(Object.freeze({
        name: "DomainError",
        code: "simulation.invalid-state",
        message: "Six-DOF integration did not return a complete accepted-state history for telemetry.",
      }));
    }
    const firstState = acceptedStates[0]!;
    const lastState = acceptedStates[acceptedStates.length - 1]!;
    if (!sameInstant(firstState.at, configuration.simulation.startAt) ||
        !sameInstant(lastState.at, flight.value.integration.finalAt) ||
        lastState.state.length !== flight.value.integration.finalState.length ||
        !lastState.state.every((value, index) => value === flight.value.integration.finalState[index])) {
      return err(Object.freeze({
        name: "DomainError",
        code: "simulation.invalid-state",
        message: "Accepted-state history does not match the requested start and committed integration result.",
      }));
    }
    for (let index = 0; index < acceptedStates.length; index += 1) {
      const current = acceptedStates[index]!;
      if (current.at.epoch.iso8601 !== configuration.simulation.startAt.epoch.iso8601 ||
          current.at.epoch.standard !== configuration.simulation.startAt.epoch.standard) {
        return err(Object.freeze({
          name: "DomainError",
          code: "simulation.invalid-state",
          message: "Accepted-state telemetry changed the mission epoch or time standard.",
        }));
      }
      if (index > 0 && current.at.elapsed <= acceptedStates[index - 1]!.at.elapsed) {
        return err(Object.freeze({
          name: "DomainError",
          code: "simulation.invalid-state",
          message: "Accepted-state telemetry instants must be strictly increasing.",
        }));
      }
    }

    const recorder = createInMemoryTelemetryRecorder(
      configuration.simulation.simulationId,
      configuration.simulation.scenarioId,
    );
    for (let sequence = 0; sequence < acceptedStates.length; sequence += 1) {
      const frame = createAcceptedStateTelemetryFrame(
        configuration,
        acceptedStates[sequence]!,
        sequence,
        sequence === acceptedStates.length - 1,
        flight.value,
      );
      if (!frame.ok) return frame;
      const saved = await recorder.publish(frame.value);
      if (!saved.ok) return saved;
    }

    return ok(Object.freeze({
      configuration,
      warnings: validation.value.warnings,
      flight: flight.value,
      telemetryArchive: recorder.archive(),
      telemetrySampling: "initial-and-accepted-step-endpoints" as const,
    }));
  } catch (cause) {
    return err(Object.freeze({
      name: "DomainError",
      code: "data.unavailable",
      message: "Mission execution failed unexpectedly at the application boundary.",
      cause,
    }));
  }
}
