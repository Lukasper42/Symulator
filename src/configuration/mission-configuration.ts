import { sampleUSStandardAtmosphere1976, US_STANDARD_ATMOSPHERE_1976 } from "../atmospheric-models/index.js";
import {
  compareTimeInstants,
  createEpoch,
  createTimeInstant,
  err,
  identifier,
  ok,
  si,
} from "../foundation/index.js";
import type {
  CelestialBodyId,
  ConfigurationId,
  DomainError,
  Epoch,
  Kilograms,
  Meters,
  MetersPerSecond,
  ModelId,
  NewtonMeters,
  RadiansPerSecond,
  ReferenceFrameId,
  Result,
  ScenarioId,
  SimulationId,
  SimulationRunId,
  TimeStandard,
  TimeInstant,
} from "../foundation/index.js";
import type { ConfigurationValidation } from "./contracts.js";
import { normalizeQuaternion } from "../mathematics/index.js";
import type {
  InertiaTensor,
  Matrix3,
  Quaternion,
  UnitQuaternion,
  Vector3,
} from "../mathematics/index.js";
import type { DormandPrince54Settings } from "../numerical-integration/index.js";
import type { PointMassGravityConfiguration } from "../orbital-mechanics/index.js";
import { evaluateRocketEngine } from "../physics-models/index.js";
import type { RocketEngineDefinition } from "../physics-models/index.js";
import type { AttitudeRegulationControllerTarget } from "../guidance-control/index.js";

export const MISSION_CONFIGURATION_SCHEMA_VERSION = "1" as const;
export const MISSION_CONFIGURATION_KIND = "mission" as const;
export const MISSION_UNCERTAINTY_MODEL = "not-propagated" as const;
export const MISSION_STATE_DIMENSION = 14;

const EARTH_BODY_ID = "earth";
const RIGHT_HANDED = "right-handed";
const EARTH_CENTER = "earth-center";
const EARTH_SPIN_Z_AXIS = "earth-spin-axis";
const ATMOSPHERE_MAX_GEOMETRIC_ALTITUDE = Number(
  US_STANDARD_ATMOSPHERE_1976.maximumGeometricAltitude,
);
const INERTIA_SYMMETRY_RELATIVE_TOLERANCE = 1e-12;
const QUATERNION_WARNING_TOLERANCE = 1e-12;

export interface MissionVector3Input {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MissionQuaternionInput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface MissionConfigurationDocumentInput {
  readonly id: string;
  readonly kind: string;
  readonly schemaVersion: string;
  readonly body: {
    readonly name: string;
    readonly simulation: {
      readonly simulationId: string;
      readonly runId: string;
      readonly scenarioId: string;
      readonly epoch: {
        readonly iso8601: string;
        readonly standard: string;
      };
      readonly startElapsedSeconds: number;
      readonly endElapsedSeconds: number;
    };
    readonly frame: {
      readonly id: string;
      readonly origin: string;
      readonly handedness: string;
      readonly zAxis: string;
      readonly xAxisReference: string;
      readonly sourceUri: string;
    };
    readonly environment: {
      readonly primaryBody: string;
      readonly referenceRadiusMeters: number;
      readonly atmosphereModelId: string;
      readonly atmosphereModelVersion: string;
      readonly atmosphereAngularVelocityInertialRadiansPerSecond: MissionVector3Input;
      readonly windVelocityInertialMetersPerSecond: MissionVector3Input;
    };
    readonly vehicle: {
      readonly id: string;
      readonly version: string;
      readonly sourceUri: string;
      readonly initialStateSourceUri: string;
      readonly dryMassKilograms: number;
      readonly payloadMassKilograms: number;
      readonly initialPropellantMassKilograms: number;
      readonly initialPositionInertialMeters: MissionVector3Input;
      readonly initialVelocityInertialMetersPerSecond: MissionVector3Input;
      readonly initialAttitudeBodyToInertial: MissionQuaternionInput;
      readonly initialAngularVelocityBodyRadiansPerSecond: MissionVector3Input;
      /** Row-major [m11, m12, m13, m21, m22, m23, m31, m32, m33], kg·m². */
      readonly inertiaTensorBodyKilogramSquareMeters: readonly number[];
      readonly engineMountPositionBodyMeters: MissionVector3Input;
      readonly thrustDirectionBody: MissionVector3Input;
      readonly throttle: number;
      readonly referenceAreaSquareMeters: number;
      readonly dragCoefficient: number;
      readonly liftCoefficient: number;
      readonly liftNormalDirectionBody: MissionVector3Input;
      readonly aerodynamicCenterOfPressureBodyMeters: MissionVector3Input;
      readonly controlMomentBodyNewtonMeters: MissionVector3Input;
    };
    readonly propulsion: {
      readonly id: string;
      readonly version: string;
      readonly sourceUri: string;
      readonly massFlowRateKilogramsPerSecond: number;
      readonly exhaustVelocityMetersPerSecond: number;
      readonly nozzleExitAreaSquareMeters: number;
      readonly nozzleExitPressurePascals: number;
    };
    readonly gravity: {
      readonly id: string;
      readonly version: string;
      readonly primaryBody: string;
      readonly sourceUri: string;
      readonly gravitationalParameterCubicMetersPerSecondSquared: number;
      readonly minimumRadiusMeters: number;
    };
    readonly integrator: {
      /** [m, m, m, m/s, m/s, m/s, 1, 1, 1, 1, rad/s, rad/s, rad/s, kg]. */
      readonly absoluteTolerances: readonly number[];
      readonly relativeTolerance: number;
      readonly initialStepSeconds: number;
      readonly minimumStepSeconds: number;
      readonly maximumStepSeconds: number;
      readonly maximumAcceptedSteps: number;
      readonly maximumRejectedSteps: number;
      readonly safetyFactor: number;
      readonly minimumFactor: number;
      readonly maximumFactor: number;
      readonly eventTimeToleranceSeconds: number;
      readonly maximumEventIterations: number;
    };
    /** Explicit null disables the fixed-attitude regulator; an object enables it. */
    readonly attitudeRegulationController: {
      readonly desiredAttitudeBodyToInertial: MissionQuaternionInput;
      readonly proportionalGainPerSecondSquared: MissionVector3Input;
      readonly derivativeGainPerSecond: MissionVector3Input;
      readonly maximumMomentBodyNewtonMeters: MissionVector3Input;
    } | null;
    readonly uncertaintyModel: string;
  };
}

export interface MissionVehicleConfiguration {
  readonly id: import("../foundation/index.js").VehicleId;
  readonly version: string;
  readonly sourceUri: string;
  readonly initialStateSourceUri: string;
  readonly dryMass: Kilograms;
  readonly payloadMass: Kilograms;
  readonly initialPropellantMass: Kilograms;
  readonly initialPositionInertial: Vector3<Meters>;
  readonly initialVelocityInertial: Vector3<MetersPerSecond>;
  readonly initialAttitudeBodyToInertial: UnitQuaternion;
  readonly initialAngularVelocityBody: Vector3<RadiansPerSecond>;
  readonly inertiaTensorBody: InertiaTensor;
  readonly engineMountPositionBody: Vector3<Meters>;
  readonly thrustDirectionBody: Vector3<number>;
  readonly throttle: number;
  readonly referenceAreaSquareMeters: number;
  readonly dragCoefficient: number;
  readonly liftCoefficient: number;
  readonly liftNormalDirectionBody: Vector3<number>;
  readonly aerodynamicCenterOfPressureBody: Vector3<Meters>;
  readonly controlMomentBody: Vector3<NewtonMeters>;
}

export interface MissionConfiguration {
  readonly id: ConfigurationId;
  readonly kind: typeof MISSION_CONFIGURATION_KIND;
  readonly schemaVersion: typeof MISSION_CONFIGURATION_SCHEMA_VERSION;
  readonly name: string;
  readonly simulation: {
    readonly simulationId: SimulationId;
    readonly runId: SimulationRunId;
    readonly scenarioId: ScenarioId;
    readonly epoch: Epoch;
    readonly startAt: TimeInstant;
    readonly endAt: TimeInstant;
  };
  readonly frame: {
    readonly id: ReferenceFrameId;
    readonly origin: typeof EARTH_CENTER;
    readonly handedness: typeof RIGHT_HANDED;
    readonly zAxis: typeof EARTH_SPIN_Z_AXIS;
    readonly xAxisReference: string;
    readonly sourceUri: string;
  };
  readonly primaryBody: CelestialBodyId;
  readonly environment: {
    readonly referenceRadius: Meters;
    readonly atmosphereModelId: typeof US_STANDARD_ATMOSPHERE_1976.id;
    readonly atmosphereModelVersion: typeof US_STANDARD_ATMOSPHERE_1976.version;
    readonly atmosphereSourceUri: string;
    readonly atmosphereAngularVelocityInertial: Vector3<RadiansPerSecond>;
    readonly windVelocityInertial: Vector3<MetersPerSecond>;
  };
  readonly vehicle: MissionVehicleConfiguration;
  readonly propulsion: {
    readonly definition: RocketEngineDefinition;
    readonly sourceUri: string;
  };
  readonly gravity: {
    readonly definition: PointMassGravityConfiguration;
    readonly sourceUri: string;
  };
  readonly integrator: DormandPrince54Settings;
  readonly attitudeRegulationController?: AttitudeRegulationControllerTarget;
  readonly uncertaintyModel: typeof MISSION_UNCERTAINTY_MODEL;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(record: UnknownRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function numberField(record: UnknownRecord, key: string): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function recordField(record: UnknownRecord, key: string): UnknownRecord | undefined {
  const value = record[key];
  return isRecord(value) ? value : undefined;
}

function vectorField(record: UnknownRecord, key: string): Vector3<number> | undefined {
  const value = recordField(record, key);
  if (value === undefined) return undefined;
  const x = numberField(value, "x");
  const y = numberField(value, "y");
  const z = numberField(value, "z");
  if (x === undefined || y === undefined || z === undefined) return undefined;
  return Object.freeze({ x, y, z });
}

function quaternionField(record: UnknownRecord, key: string): Quaternion | undefined {
  const value = recordField(record, key);
  if (value === undefined) return undefined;
  const x = numberField(value, "x");
  const y = numberField(value, "y");
  const z = numberField(value, "z");
  const w = numberField(value, "w");
  if (x === undefined || y === undefined || z === undefined || w === undefined) {
    return undefined;
  }
  return Object.freeze({ x, y, z, w });
}

function numberArrayField(
  record: UnknownRecord,
  key: string,
  expectedLength: number,
): readonly number[] | undefined {
  const value = record[key];
  if (!Array.isArray(value) || value.length !== expectedLength) return undefined;
  const result: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (!(index in value)) return undefined;
    const item: unknown = value[index];
    if (typeof item !== "number" || !Number.isFinite(item)) return undefined;
    result.push(item);
  }
  return Object.freeze(result);
}

function safeHttpsUri(value: string): boolean {
  const match = /^https:\/\/([A-Za-z0-9.-]+)(?::[0-9]+)?(?:\/[^\s#]*)?(?:\?[^\s#]*)?$/.exec(value);
  if (match === null) return false;
  const host = match[1];
  return host !== undefined && host.length > 0 &&
    !host.startsWith(".") && !host.endsWith(".") &&
    !host.includes("..");
}

function invalid(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message: "Mission configuration: " + message,
  });
}

function failure<T>(message: string): Result<T, DomainError> {
  return err(invalid(message));
}

function isTimeStandard(value: string): value is TimeStandard {
  return value === "UTC" || value === "TAI" || value === "TT" || value === "TDB";
}

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function nonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function isPositiveDefiniteInertia(matrix: Matrix3<number>): boolean {
  const values = [
    matrix.m11, matrix.m12, matrix.m13,
    matrix.m21, matrix.m22, matrix.m23,
    matrix.m31, matrix.m32, matrix.m33,
  ];
  if (!values.every(Number.isFinite)) return false;
  const scale = Math.max(...values.map(Math.abs));
  if (scale === 0) return false;
  const symmetryTolerance = scale * INERTIA_SYMMETRY_RELATIVE_TOLERANCE;
  if (
    Math.abs(matrix.m12 - matrix.m21) > symmetryTolerance ||
    Math.abs(matrix.m13 - matrix.m31) > symmetryTolerance ||
    Math.abs(matrix.m23 - matrix.m32) > symmetryTolerance
  ) return false;
  const a = matrix.m11 / scale;
  const b = (matrix.m12 / scale + matrix.m21 / scale) / 2;
  const c = (matrix.m13 / scale + matrix.m31 / scale) / 2;
  const d = matrix.m22 / scale;
  const e = (matrix.m23 / scale + matrix.m32 / scale) / 2;
  const f = matrix.m33 / scale;
  const leadingMinor2 = a * d - b * b;
  const determinant =
    a * (d * f - e * e) -
    b * (b * f - c * e) +
    c * (b * e - c * d);
  if (!(a > 0 && leadingMinor2 > 0 &&
      Number.isFinite(determinant) && determinant > 0)) return false;

  // A physically realizable inertia tensor also has a positive-semidefinite
  // second-moment matrix J = 1/2 tr(I) * Identity - I. This enforces the
  // principal-moment triangle inequalities without diagonalizing the tensor.
  const halfTrace = (matrix.m11 + matrix.m22 + matrix.m33) / 2;
  const j11 = halfTrace - matrix.m11;
  const j22 = halfTrace - matrix.m22;
  const j33 = halfTrace - matrix.m33;
  const j12 = -(matrix.m12 + matrix.m21) / 2;
  const j13 = -(matrix.m13 + matrix.m31) / 2;
  const j23 = -(matrix.m23 + matrix.m32) / 2;
  const secondMomentScale = Math.max(
    Math.abs(j11), Math.abs(j22), Math.abs(j33),
    Math.abs(j12), Math.abs(j13), Math.abs(j23),
  );
  if (secondMomentScale === 0) return false;
  const tolerance = secondMomentScale * INERTIA_SYMMETRY_RELATIVE_TOLERANCE;
  const minorTolerance = tolerance * secondMomentScale;
  const determinantTolerance = minorTolerance * secondMomentScale;
  const minor12 = j11 * j22 - j12 * j12;
  const minor13 = j11 * j33 - j13 * j13;
  const minor23 = j22 * j33 - j23 * j23;
  const secondMomentDeterminant =
    j11 * (j22 * j33 - j23 * j23) -
    j12 * (j12 * j33 - j13 * j23) +
    j13 * (j12 * j23 - j13 * j22);
  return j11 >= -tolerance && j22 >= -tolerance && j33 >= -tolerance &&
    minor12 >= -minorTolerance && minor13 >= -minorTolerance &&
    minor23 >= -minorTolerance &&
    Number.isFinite(secondMomentDeterminant) &&
    secondMomentDeterminant >= -determinantTolerance;
}

function matrixFromValues(values: readonly number[]): Matrix3<number> | undefined {
  if (values.length !== 9) return undefined;
  const m11 = values[0];
  const m12 = values[1];
  const m13 = values[2];
  const m21 = values[3];
  const m22 = values[4];
  const m23 = values[5];
  const m31 = values[6];
  const m32 = values[7];
  const m33 = values[8];
  if (
    m11 === undefined || m12 === undefined || m13 === undefined ||
    m21 === undefined || m22 === undefined || m23 === undefined ||
    m31 === undefined || m32 === undefined || m33 === undefined
  ) return undefined;
  return Object.freeze({ m11, m12, m13, m21, m22, m23, m31, m32, m33 });
}

function normalizeInputQuaternion(
  value: Quaternion,
  path: string,
  warnings: string[],
): Result<UnitQuaternion, DomainError> {
  const norm = Math.hypot(value.x, value.y, value.z, value.w);
  const normalized = normalizeQuaternion(value);
  if (!normalized.ok) {
    return err(invalid(path + " must be a finite non-zero quaternion."));
  }
  if (Math.abs(norm - 1) > QUATERNION_WARNING_TOLERANCE) {
    warnings.push(path + " was normalized to unit length; preserve the original document separately for audit.");
  }
  return normalized;
}

function isPositiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

/**
 * Validate and convert a JSON-compatible, SI-only Earth single-burn mission
 * document into immutable branded domain values. No unit conversion, model
 * default, random identifier, current-time read, or uncertainty propagation
 * is performed here.
 */
export function validateMissionConfiguration(
  raw: unknown,
): Result<ConfigurationValidation<MissionConfiguration>, DomainError> {
  if (!isRecord(raw)) return failure("document must be an object.");
  const idText = stringField(raw, "id");
  const kind = stringField(raw, "kind");
  const schemaVersion = stringField(raw, "schemaVersion");
  const body = recordField(raw, "body");
  if (idText === undefined || kind !== MISSION_CONFIGURATION_KIND ||
      schemaVersion !== MISSION_CONFIGURATION_SCHEMA_VERSION || body === undefined) {
    return failure("requires a non-empty id, kind 'mission', schemaVersion '1', and an object body.");
  }

  const name = stringField(body, "name");
  const simulation = recordField(body, "simulation");
  const frame = recordField(body, "frame");
  const environment = recordField(body, "environment");
  const vehicle = recordField(body, "vehicle");
  const propulsion = recordField(body, "propulsion");
  const gravity = recordField(body, "gravity");
  const integrator = recordField(body, "integrator");
  if (
    name === undefined || simulation === undefined || frame === undefined ||
    environment === undefined || vehicle === undefined || propulsion === undefined ||
    gravity === undefined || integrator === undefined
  ) {
    return failure("name, simulation, frame, environment, vehicle, propulsion, gravity, and integrator are all required.");
  }

  const simulationIdText = stringField(simulation, "simulationId");
  const runIdText = stringField(simulation, "runId");
  const scenarioIdText = stringField(simulation, "scenarioId");
  const epochRecord = recordField(simulation, "epoch");
  const startElapsed = numberField(simulation, "startElapsedSeconds");
  const endElapsed = numberField(simulation, "endElapsedSeconds");
  if (
    simulationIdText === undefined || runIdText === undefined ||
    scenarioIdText === undefined || epochRecord === undefined ||
    startElapsed === undefined || endElapsed === undefined ||
    startElapsed < 0 || endElapsed <= startElapsed
  ) {
    return failure("simulation requires caller-supplied IDs and a positive, finite elapsed-time interval.");
  }
  const epochText = stringField(epochRecord, "iso8601");
  const standardText = stringField(epochRecord, "standard");
  if (epochText === undefined || standardText === undefined || !isTimeStandard(standardText)) {
    return failure("simulation.epoch must declare a valid ISO-8601 epoch and UTC, TAI, TT, or TDB time standard.");
  }
  const epochResult = createEpoch(epochText, standardText);
  if (!epochResult.ok) return err(epochResult.error);
  const startAtResult = createTimeInstant(epochResult.value, startElapsed);
  if (!startAtResult.ok) return err(startAtResult.error);
  const endAtResult = createTimeInstant(epochResult.value, endElapsed);
  if (!endAtResult.ok) return err(endAtResult.error);
  const intervalOrder = compareTimeInstants(startAtResult.value, endAtResult.value);
  if (!intervalOrder.ok || intervalOrder.value !== -1) {
    return failure("simulation end instant must be later than its start instant in the same epoch and time standard.");
  }

  const frameIdText = stringField(frame, "id");
  const frameOrigin = stringField(frame, "origin");
  const frameHandedness = stringField(frame, "handedness");
  const frameZAxis = stringField(frame, "zAxis");
  const xAxisReference = stringField(frame, "xAxisReference");
  const frameSourceUri = stringField(frame, "sourceUri");
  if (
    frameIdText === undefined || frameOrigin !== EARTH_CENTER ||
    frameHandedness !== RIGHT_HANDED || frameZAxis !== EARTH_SPIN_Z_AXIS ||
    xAxisReference === undefined || frameSourceUri === undefined ||
    !safeHttpsUri(frameSourceUri)
  ) {
    return failure("frame must declare an Earth-centred, right-handed inertial frame, its spin-aligned +Z axis, an X-axis reference, and an HTTPS source URI.");
  }

  const primaryBodyText = stringField(environment, "primaryBody");
  const referenceRadius = numberField(environment, "referenceRadiusMeters");
  const atmosphereModelId = stringField(environment, "atmosphereModelId");
  const atmosphereModelVersion = stringField(environment, "atmosphereModelVersion");
  const atmosphereAngularVelocity = vectorField(
    environment,
    "atmosphereAngularVelocityInertialRadiansPerSecond",
  );
  const windVelocity = vectorField(environment, "windVelocityInertialMetersPerSecond");
  if (
    primaryBodyText !== EARTH_BODY_ID ||
    referenceRadius === undefined ||
    !positive(referenceRadius) ||
    referenceRadius !== Number(US_STANDARD_ATMOSPHERE_1976.earthReferenceRadius) ||
    atmosphereModelId !== US_STANDARD_ATMOSPHERE_1976.id ||
    atmosphereModelVersion !== US_STANDARD_ATMOSPHERE_1976.version ||
    atmosphereAngularVelocity === undefined || windVelocity === undefined ||
    atmosphereAngularVelocity.x !== 0 ||
    atmosphereAngularVelocity.y !== 0 ||
    atmosphereAngularVelocity.z <= 0
  ) {
    return failure("environment must use the Earth COESA-1976 model and its exact reference radius, with an explicit positive +Z spin vector and finite inertial wind vector.");
  }

  const vehicleIdText = stringField(vehicle, "id");
  const vehicleVersion = stringField(vehicle, "version");
  const vehicleSourceUri = stringField(vehicle, "sourceUri");
  const initialStateSourceUri = stringField(vehicle, "initialStateSourceUri");
  const dryMass = numberField(vehicle, "dryMassKilograms");
  const payloadMass = numberField(vehicle, "payloadMassKilograms");
  const initialPropellantMass = numberField(vehicle, "initialPropellantMassKilograms");
  const initialPosition = vectorField(vehicle, "initialPositionInertialMeters");
  const initialVelocity = vectorField(vehicle, "initialVelocityInertialMetersPerSecond");
  const initialAttitude = quaternionField(vehicle, "initialAttitudeBodyToInertial");
  const initialAngularVelocity = vectorField(vehicle, "initialAngularVelocityBodyRadiansPerSecond");
  const inertiaValues = numberArrayField(vehicle, "inertiaTensorBodyKilogramSquareMeters", 9);
  const engineMountPosition = vectorField(vehicle, "engineMountPositionBodyMeters");
  const thrustDirection = vectorField(vehicle, "thrustDirectionBody");
  const throttle = numberField(vehicle, "throttle");
  const referenceArea = numberField(vehicle, "referenceAreaSquareMeters");
  const dragCoefficient = numberField(vehicle, "dragCoefficient");
  const liftCoefficient = numberField(vehicle, "liftCoefficient");
  const liftNormalDirection = vectorField(vehicle, "liftNormalDirectionBody");
  const aerodynamicCenterOfPressure = vectorField(vehicle, "aerodynamicCenterOfPressureBodyMeters");
  const controlMoment = vectorField(vehicle, "controlMomentBodyNewtonMeters");
  if (
    vehicleIdText === undefined || vehicleVersion === undefined ||
    vehicleSourceUri === undefined || !safeHttpsUri(vehicleSourceUri) ||
    initialStateSourceUri === undefined || !safeHttpsUri(initialStateSourceUri) ||
    dryMass === undefined || !positive(dryMass) ||
    payloadMass === undefined || !nonNegative(payloadMass) ||
    initialPropellantMass === undefined || !positive(initialPropellantMass) ||
    !Number.isFinite(dryMass + payloadMass + initialPropellantMass) ||
    initialPosition === undefined || initialVelocity === undefined ||
    initialAttitude === undefined || initialAngularVelocity === undefined ||
    inertiaValues === undefined || engineMountPosition === undefined ||
    thrustDirection === undefined || Math.hypot(thrustDirection.x, thrustDirection.y, thrustDirection.z) === 0 ||
    throttle === undefined || throttle < 0 || throttle > 1 ||
    referenceArea === undefined || !positive(referenceArea) ||
    dragCoefficient === undefined || !nonNegative(dragCoefficient) ||
    liftCoefficient === undefined ||
    liftNormalDirection === undefined ||
    Math.hypot(liftNormalDirection.x, liftNormalDirection.y, liftNormalDirection.z) === 0 ||
    aerodynamicCenterOfPressure === undefined || controlMoment === undefined
  ) {
    return failure("vehicle requires versioned sources, finite SI state and geometry, positive dry/propellant mass and area, non-negative payload/drag, throttle in [0, 1], and non-zero thrust/lift directions.");
  }

  const inertiaMatrix = matrixFromValues(inertiaValues);
  if (inertiaMatrix === undefined || !isPositiveDefiniteInertia(inertiaMatrix)) {
    return failure("vehicle inertia tensor must be a finite, symmetric positive-definite row-major 3×3 matrix in kg·m².");
  }
  const positionRadius = Math.hypot(initialPosition.x, initialPosition.y, initialPosition.z);
  if (!Number.isFinite(positionRadius) || positionRadius < referenceRadius) {
    return failure("vehicle initial position must be on or above the declared Earth reference-radius surface.");
  }
  const initialGeometricAltitude = positionRadius - referenceRadius;
  if (initialGeometricAltitude > ATMOSPHERE_MAX_GEOMETRIC_ALTITUDE) {
    return failure("vehicle initial altitude is outside the COESA-1976 geometric-altitude validity interval.");
  }

  const propulsionIdText = stringField(propulsion, "id");
  const propulsionVersion = stringField(propulsion, "version");
  const propulsionSourceUri = stringField(propulsion, "sourceUri");
  const massFlowRate = numberField(propulsion, "massFlowRateKilogramsPerSecond");
  const exhaustVelocity = numberField(propulsion, "exhaustVelocityMetersPerSecond");
  const nozzleExitArea = numberField(propulsion, "nozzleExitAreaSquareMeters");
  const nozzleExitPressure = numberField(propulsion, "nozzleExitPressurePascals");
  if (
    propulsionIdText === undefined || propulsionVersion === undefined ||
    propulsionSourceUri === undefined || !safeHttpsUri(propulsionSourceUri) ||
    massFlowRate === undefined || !positive(massFlowRate) ||
    exhaustVelocity === undefined || !positive(exhaustVelocity) ||
    nozzleExitArea === undefined || !positive(nozzleExitArea) ||
    nozzleExitPressure === undefined || !nonNegative(nozzleExitPressure)
  ) {
    return failure("propulsion requires a versioned HTTPS source, positive SI mass flow/exhaust velocity/nozzle area, and non-negative exit pressure.");
  }

  const engineDefinition: RocketEngineDefinition = Object.freeze({
    id: identifier<"model-id">(propulsionIdText),
    version: propulsionVersion,
    massFlowRate: si.kilogramsPerSecond(massFlowRate),
    exhaustVelocity: si.metersPerSecond(exhaustVelocity),
    nozzleExitArea: si.squareMeters(nozzleExitArea),
    nozzleExitPressure: si.pascals(nozzleExitPressure),
  });
  const initialAtmosphere = sampleUSStandardAtmosphere1976(
    si.meters(initialGeometricAltitude),
  );
  if (!initialAtmosphere.ok) return err(initialAtmosphere.error);
  const initialOperatingPoint = evaluateRocketEngine(
    engineDefinition,
    initialAtmosphere.value.pressure,
    throttle,
  );
  if (!initialOperatingPoint.ok) return err(initialOperatingPoint.error);

  const gravityIdText = stringField(gravity, "id");
  const gravityVersion = stringField(gravity, "version");
  const gravityPrimaryBody = stringField(gravity, "primaryBody");
  const gravitySourceUri = stringField(gravity, "sourceUri");
  const gravitationalParameter = numberField(gravity, "gravitationalParameterCubicMetersPerSecondSquared");
  const minimumRadius = numberField(gravity, "minimumRadiusMeters");
  if (
    gravityIdText === undefined || gravityVersion === undefined ||
    gravityPrimaryBody !== primaryBodyText ||
    gravitySourceUri === undefined || !safeHttpsUri(gravitySourceUri) ||
    gravitationalParameter === undefined || !positive(gravitationalParameter) ||
    minimumRadius === undefined || !positive(minimumRadius) ||
    minimumRadius > referenceRadius
  ) {
    return failure("gravity requires a versioned Earth point-mass source, positive SI μ and minimum radius, with the guard no greater than the surface reference radius.");
  }

  const absoluteTolerances = numberArrayField(
    integrator,
    "absoluteTolerances",
    MISSION_STATE_DIMENSION,
  );
  const relativeTolerance = numberField(integrator, "relativeTolerance");
  const initialStep = numberField(integrator, "initialStepSeconds");
  const minimumStep = numberField(integrator, "minimumStepSeconds");
  const maximumStep = numberField(integrator, "maximumStepSeconds");
  const maximumAcceptedSteps = numberField(integrator, "maximumAcceptedSteps");
  const maximumRejectedSteps = numberField(integrator, "maximumRejectedSteps");
  const safetyFactor = numberField(integrator, "safetyFactor");
  const minimumFactor = numberField(integrator, "minimumFactor");
  const maximumFactor = numberField(integrator, "maximumFactor");
  const eventTimeTolerance = numberField(integrator, "eventTimeToleranceSeconds");
  const maximumEventIterations = numberField(integrator, "maximumEventIterations");
  if (
    absoluteTolerances === undefined || !absoluteTolerances.every(positive) ||
    relativeTolerance === undefined || !nonNegative(relativeTolerance) ||
    initialStep === undefined || !positive(initialStep) ||
    minimumStep === undefined || !positive(minimumStep) ||
    maximumStep === undefined || !positive(maximumStep) ||
    minimumStep > initialStep || initialStep > maximumStep ||
    maximumAcceptedSteps === undefined || !isPositiveSafeInteger(maximumAcceptedSteps) ||
    maximumRejectedSteps === undefined || !isPositiveSafeInteger(maximumRejectedSteps) ||
    safetyFactor === undefined || !positive(safetyFactor) || safetyFactor > 1 ||
    minimumFactor === undefined || !positive(minimumFactor) || minimumFactor >= 1 ||
    maximumFactor === undefined || maximumFactor < 1 || maximumFactor < minimumFactor ||
    eventTimeTolerance === undefined || !positive(eventTimeTolerance) ||
    maximumEventIterations === undefined || !isPositiveSafeInteger(maximumEventIterations)
  ) {
    return failure("integrator requires fourteen positive component tolerances in the documented state order, explicit finite controller values, ordered positive step bounds, and positive safe-integer work limits.");
  }

  const controllerRaw = body.attitudeRegulationController;
  if (controllerRaw !== null && !isRecord(controllerRaw)) {
    return failure("attitudeRegulationController must be an object or explicit null.");
  }

  const warnings: string[] = [];
  const normalizedInitialAttitude = normalizeInputQuaternion(
    initialAttitude,
    "vehicle.initialAttitudeBodyToInertial",
    warnings,
  );
  if (!normalizedInitialAttitude.ok) return err(normalizedInitialAttitude.error);

  let controller: AttitudeRegulationControllerTarget | undefined;
  if (isRecord(controllerRaw)) {
    const desiredAttitude = quaternionField(controllerRaw, "desiredAttitudeBodyToInertial");
    const proportionalGain = vectorField(controllerRaw, "proportionalGainPerSecondSquared");
    const derivativeGain = vectorField(controllerRaw, "derivativeGainPerSecond");
    const maximumMoment = vectorField(controllerRaw, "maximumMomentBodyNewtonMeters");
    if (
      desiredAttitude === undefined || proportionalGain === undefined ||
      derivativeGain === undefined || maximumMoment === undefined ||
      proportionalGain.x < 0 || proportionalGain.y < 0 || proportionalGain.z < 0 ||
      derivativeGain.x < 0 || derivativeGain.y < 0 || derivativeGain.z < 0 ||
      maximumMoment.x <= 0 || maximumMoment.y <= 0 || maximumMoment.z <= 0
    ) {
      return failure("attitudeRegulationController requires a valid target quaternion, non-negative per-axis gains, and positive per-axis N·m limits.");
    }
    const normalizedDesiredAttitude = normalizeInputQuaternion(
      desiredAttitude,
      "attitudeRegulationController.desiredAttitudeBodyToInertial",
      warnings,
    );
    if (!normalizedDesiredAttitude.ok) return err(normalizedDesiredAttitude.error);
    controller = Object.freeze({
      desiredAttitudeBodyToInertial: normalizedDesiredAttitude.value,
      settings: Object.freeze({
        proportionalGainPerSecondSquared: Object.freeze(proportionalGain),
        derivativeGainPerSecond: Object.freeze(derivativeGain),
        maximumMomentBody: Object.freeze({
          x: si.newtonMeters(maximumMoment.x),
          y: si.newtonMeters(maximumMoment.y),
          z: si.newtonMeters(maximumMoment.z),
        }),
      }),
    });
  }

  if (body.uncertaintyModel !== MISSION_UNCERTAINTY_MODEL) {
    return failure("uncertaintyModel must explicitly state 'not-propagated' for this model baseline.");
  }

  const inertiaTensorBody: InertiaTensor = Object.freeze({
    m11: si.kilogramSquareMeters(inertiaMatrix.m11),
    m12: si.kilogramSquareMeters(inertiaMatrix.m12),
    m13: si.kilogramSquareMeters(inertiaMatrix.m13),
    m21: si.kilogramSquareMeters(inertiaMatrix.m21),
    m22: si.kilogramSquareMeters(inertiaMatrix.m22),
    m23: si.kilogramSquareMeters(inertiaMatrix.m23),
    m31: si.kilogramSquareMeters(inertiaMatrix.m31),
    m32: si.kilogramSquareMeters(inertiaMatrix.m32),
    m33: si.kilogramSquareMeters(inertiaMatrix.m33),
  });
  const primaryBody = identifier<"celestial-body-id">(EARTH_BODY_ID);
  const configuration: MissionConfiguration = Object.freeze({
    id: identifier<"configuration-id">(idText),
    kind: MISSION_CONFIGURATION_KIND,
    schemaVersion: MISSION_CONFIGURATION_SCHEMA_VERSION,
    name,
    simulation: Object.freeze({
      simulationId: identifier<"simulation-id">(simulationIdText),
      runId: identifier<"simulation-run-id">(runIdText),
      scenarioId: identifier<"scenario-id">(scenarioIdText),
      epoch: epochResult.value,
      startAt: startAtResult.value,
      endAt: endAtResult.value,
    }),
    frame: Object.freeze({
      id: identifier<"reference-frame-id">(frameIdText),
      origin: EARTH_CENTER,
      handedness: RIGHT_HANDED,
      zAxis: EARTH_SPIN_Z_AXIS,
      xAxisReference,
      sourceUri: frameSourceUri,
    }),
    primaryBody,
    environment: Object.freeze({
      referenceRadius: si.meters(referenceRadius),
      atmosphereModelId: US_STANDARD_ATMOSPHERE_1976.id,
      atmosphereModelVersion: US_STANDARD_ATMOSPHERE_1976.version,
      atmosphereSourceUri: US_STANDARD_ATMOSPHERE_1976.source,
      atmosphereAngularVelocityInertial: Object.freeze({
        x: si.radiansPerSecond(atmosphereAngularVelocity.x),
        y: si.radiansPerSecond(atmosphereAngularVelocity.y),
        z: si.radiansPerSecond(atmosphereAngularVelocity.z),
      }),
      windVelocityInertial: Object.freeze({
        x: si.metersPerSecond(windVelocity.x),
        y: si.metersPerSecond(windVelocity.y),
        z: si.metersPerSecond(windVelocity.z),
      }),
    }),
    vehicle: Object.freeze({
      id: identifier<"vehicle-id">(vehicleIdText),
      version: vehicleVersion,
      sourceUri: vehicleSourceUri,
      initialStateSourceUri,
      dryMass: si.kilograms(dryMass),
      payloadMass: si.kilograms(payloadMass),
      initialPropellantMass: si.kilograms(initialPropellantMass),
      initialPositionInertial: Object.freeze({
        x: si.meters(initialPosition.x),
        y: si.meters(initialPosition.y),
        z: si.meters(initialPosition.z),
      }),
      initialVelocityInertial: Object.freeze({
        x: si.metersPerSecond(initialVelocity.x),
        y: si.metersPerSecond(initialVelocity.y),
        z: si.metersPerSecond(initialVelocity.z),
      }),
      initialAttitudeBodyToInertial: normalizedInitialAttitude.value,
      initialAngularVelocityBody: Object.freeze({
        x: si.radiansPerSecond(initialAngularVelocity.x),
        y: si.radiansPerSecond(initialAngularVelocity.y),
        z: si.radiansPerSecond(initialAngularVelocity.z),
      }),
      inertiaTensorBody,
      engineMountPositionBody: Object.freeze({
        x: si.meters(engineMountPosition.x),
        y: si.meters(engineMountPosition.y),
        z: si.meters(engineMountPosition.z),
      }),
      thrustDirectionBody: Object.freeze(thrustDirection),
      throttle,
      referenceAreaSquareMeters: referenceArea,
      dragCoefficient,
      liftCoefficient,
      liftNormalDirectionBody: Object.freeze(liftNormalDirection),
      aerodynamicCenterOfPressureBody: Object.freeze({
        x: si.meters(aerodynamicCenterOfPressure.x),
        y: si.meters(aerodynamicCenterOfPressure.y),
        z: si.meters(aerodynamicCenterOfPressure.z),
      }),
      controlMomentBody: Object.freeze({
        x: si.newtonMeters(controlMoment.x),
        y: si.newtonMeters(controlMoment.y),
        z: si.newtonMeters(controlMoment.z),
      }),
    }),
    propulsion: Object.freeze({
      definition: engineDefinition,
      sourceUri: propulsionSourceUri,
    }),
    gravity: Object.freeze({
      definition: Object.freeze({
        id: identifier<"model-id">(gravityIdText),
        version: gravityVersion,
        primaryBody,
        gravitationalParameter: si.cubicMetersPerSecondSquared(gravitationalParameter),
        minimumRadius: si.meters(minimumRadius),
      }),
      sourceUri: gravitySourceUri,
    }),
    integrator: Object.freeze({
      absoluteTolerances,
      relativeTolerance,
      initialStep: si.seconds(initialStep),
      minimumStep: si.seconds(minimumStep),
      maximumStep: si.seconds(maximumStep),
      maximumAcceptedSteps,
      maximumRejectedSteps,
      safetyFactor,
      minimumFactor,
      maximumFactor,
      eventTimeTolerance: si.seconds(eventTimeTolerance),
      maximumEventIterations,
    }),
    ...(controller === undefined ? {} : { attitudeRegulationController: controller }),
    uncertaintyModel: MISSION_UNCERTAINTY_MODEL,
  });

  return ok(Object.freeze({
    configuration,
    warnings: Object.freeze(warnings),
  }));
}
