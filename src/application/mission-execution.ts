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
  /** The current ODE API exposes the initial and final state, not every accepted step. */
  readonly telemetrySampling: "initial-and-final-only";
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
  stateKind: "initial" | "final",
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
  stateKind: "initial" | "final",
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
    }, configuration.integrator);
    if (!flight.ok) return flight;

    const initialRadius = Math.hypot(
      Number(vehicle.initialPositionInertial.x),
      Number(vehicle.initialPositionInertial.y),
      Number(vehicle.initialPositionInertial.z),
    );
    const initialAltitude = initialRadius - Number(configuration.environment.referenceRadius);
    const finalPropellantMass =
      Number(flight.value.finalMass) -
      Number(vehicle.dryMass) -
      Number(vehicle.payloadMass);
    if (!Number.isFinite(initialAltitude) || !Number.isFinite(finalPropellantMass) ||
        finalPropellantMass < 0) {
      return err(Object.freeze({
        name: "DomainError",
        code: "simulation.invalid-state",
        message: "Six-DOF result could not be represented as finite mission telemetry.",
      }));
    }

    const initialVehicle = createVehicleState(configuration, {
      at: configuration.simulation.startAt,
      position: vehicle.initialPositionInertial,
      velocity: vehicle.initialVelocityInertial,
      attitude: vehicle.initialAttitudeBodyToInertial,
      angularVelocity: vehicle.initialAngularVelocityBody,
      mass: flight.value.initialMass,
    });
    const finalVehicle = createVehicleState(configuration, {
      at: flight.value.integration.finalAt,
      position: flight.value.finalPositionInertial,
      velocity: flight.value.finalVelocityInertial,
      attitude: flight.value.finalAttitudeBodyToInertial,
      angularVelocity: flight.value.finalAngularVelocityBody,
      mass: flight.value.finalMass,
    });

    const initialFrame = createTelemetryFrame(
      configuration, initialVehicle, 0, "initial",
      Number(vehicle.initialPropellantMass), initialAltitude,
    );
    if (!initialFrame.ok) return initialFrame;
    const finalFrame = createTelemetryFrame(
      configuration, finalVehicle, 1, "final",
      finalPropellantMass, Number(flight.value.finalAltitude), flight.value,
    );
    if (!finalFrame.ok) return finalFrame;

    const recorder = createInMemoryTelemetryRecorder(
      configuration.simulation.simulationId,
      configuration.simulation.scenarioId,
    );
    const initialSaved = await recorder.publish(initialFrame.value);
    if (!initialSaved.ok) return initialSaved;
    const finalSaved = await recorder.publish(finalFrame.value);
    if (!finalSaved.ok) return finalSaved;

    return ok(Object.freeze({
      configuration,
      warnings: validation.value.warnings,
      flight: flight.value,
      telemetryArchive: recorder.archive(),
      telemetrySampling: "initial-and-final-only" as const,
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
