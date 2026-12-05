import {
  err,
  ok,
  si,
} from "../foundation/index.js";
import type {
  CelestialBodyId,
  DomainError,
  Kilograms,
  Meters,
  ModelId,
  ReferenceFrameId,
  Result,
  TimeInstant,
  VehicleId,
} from "../foundation/index.js";
import {
  sampleUSStandardAtmosphere1976,
} from "../atmospheric-models/index.js";
import {
  evaluateAerodynamicDrag,
  evaluateRocketEngine,
} from "../physics-models/index.js";
import type {
  RocketEngineDefinition,
} from "../physics-models/index.js";
import type {
  DormandPrince54Result,
  DormandPrince54Settings,
  Float64DerivativeSystem,
} from "../numerical-integration/index.js";
import {
  integrateDormandPrince54,
} from "../numerical-integration/index.js";
import type {
  PointMassGravityModel,
} from "../orbital-mechanics/index.js";

export const VERTICAL_ROCKET_STATE_INDEX = Object.freeze({
  altitude: 0,
  verticalVelocity: 1,
  propellantMass: 2,
} as const);

export interface VerticalRocketFlightConfiguration {
  readonly id: ModelId;
  /** Bump whenever any vehicle parameter or physical configuration changes. */
  readonly version: string;
  readonly vehicleId: VehicleId;
  readonly primaryBody: CelestialBodyId;
  readonly referenceFrame: ReferenceFrameId;
  /** Radial distance from body centre to the zero-altitude datum, metres. */
  readonly referenceRadius: Meters;
  readonly dryMass: Kilograms;
  readonly payloadMass: Kilograms;
  readonly initialPropellantMass: Kilograms;
  readonly initialAltitude: Meters;
  readonly initialVerticalVelocity: number;
  readonly referenceArea: number;
  readonly dragCoefficient: number;
  readonly throttle: number;
  readonly engine: RocketEngineDefinition;
  readonly gravity: PointMassGravityModel;
}

export interface VerticalRocketFlightProblem {
  readonly configuration: VerticalRocketFlightConfiguration;
  readonly startAt: TimeInstant;
  readonly endAt: TimeInstant;
}

export interface VerticalRocketFlightRun {
  readonly vehicleId: VehicleId;
  readonly configurationVersion: string;
  readonly initialMass: Kilograms;
  readonly integration: DormandPrince54Result;
}

/**
 * A deliberately limited one-dimensional radial ascent model. State is
 * [geometric altitude, radial velocity, remaining propellant mass].
 *
 * Thrust is always radial/outward; the reference frame is treated as a
 * non-rotating radial frame; the atmosphere has zero wind. The model is
 * therefore a verification bridge between component physics and the ODE
 * solver, not a 3D or six-degree-of-freedom flight dynamics implementation.
 */
export async function simulateVerticalRocketFlight(
  problem: VerticalRocketFlightProblem,
  settings: DormandPrince54Settings,
): Promise<Result<VerticalRocketFlightRun, DomainError>> {
  const configuration = problem.configuration;
  const referenceRadius = Number(configuration.referenceRadius);
  const dryMass = Number(configuration.dryMass);
  const payloadMass = Number(configuration.payloadMass);
  const initialPropellantMass = Number(configuration.initialPropellantMass);
  const initialAltitude = Number(configuration.initialAltitude);
  const initialVerticalVelocity = configuration.initialVerticalVelocity;
  const referenceArea = configuration.referenceArea;
  const dragCoefficient = configuration.dragCoefficient;
  const throttleSetting = configuration.throttle;
  const values = [
    referenceRadius,
    dryMass,
    payloadMass,
    initialPropellantMass,
    initialAltitude,
    initialVerticalVelocity,
    referenceArea,
    dragCoefficient,
    throttleSetting,
  ];
  if (
    typeof configuration.id !== "string" || configuration.id.length === 0 ||
    typeof configuration.version !== "string" || configuration.version.length === 0 ||
    typeof configuration.vehicleId !== "string" || configuration.vehicleId.length === 0 ||
    typeof configuration.primaryBody !== "string" || configuration.primaryBody.length === 0 ||
    typeof configuration.referenceFrame !== "string" || configuration.referenceFrame.length === 0 ||
    !values.every(Number.isFinite) ||
    referenceRadius <= 0 || dryMass <= 0 || payloadMass < 0 ||
    initialPropellantMass <= 0 || initialAltitude < 0 ||
    initialVerticalVelocity < 0 || referenceArea <= 0 ||
    dragCoefficient < 0 || throttleSetting < 0 || throttleSetting > 1 ||
    configuration.gravity.primaryBody !== configuration.primaryBody ||
    typeof configuration.engine.id !== "string" ||
    typeof configuration.engine.version !== "string"
  ) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Vertical flight requires stable versioned IDs, matching gravity primary body, positive radius/dry mass/propellant/area, non-negative altitude/velocity/payload/Cd, and throttle within [0, 1].",
    }));
  }

  const initialMass =
    Number(configuration.dryMass) +
    Number(configuration.payloadMass) +
    Number(configuration.initialPropellantMass);
  if (!Number.isFinite(initialMass) || initialMass <= 0) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Initial vehicle mass must remain finite and positive.",
    }));
  }

  const system: Float64DerivativeSystem = Object.freeze({
    id: String(configuration.id) + ":vertical-flight",
    version: [
      configuration.version,
      "gravity:" + configuration.gravity.id + "@" + configuration.gravity.version,
      "engine:" + configuration.engine.id + "@" + configuration.engine.version,
    ].join("|"),
    evaluate(at: TimeInstant, state: readonly number[]) {
      const altitude = state[VERTICAL_ROCKET_STATE_INDEX.altitude];
      const verticalVelocity = state[VERTICAL_ROCKET_STATE_INDEX.verticalVelocity];
      const rawPropellantMass = state[VERTICAL_ROCKET_STATE_INDEX.propellantMass];
      if (
        state.length !== 3 ||
        ![altitude, verticalVelocity, rawPropellantMass].every(Number.isFinite) ||
        altitude === undefined || verticalVelocity === undefined || rawPropellantMass === undefined
      ) {
        return err(Object.freeze({
          name: "DomainError",
          code: "simulation.invalid-state",
          message: "Vertical rocket state must be [finite altitude, finite radial velocity, finite propellant mass].",
        }));
      }

      // Ground-impact root bracketing may evaluate a tiny amount below datum.
      // Use sea-level atmosphere and radius only for that numerical extension;
      // the returned solution stops at the ground event and is never continued.
      const environmentAltitude = Math.max(0, altitude);
      const atmosphere = sampleUSStandardAtmosphere1976(si.meters(environmentAltitude));
      if (!atmosphere.ok) return atmosphere;

      const propellantMass = Math.max(0, rawPropellantMass);
      const totalMass =
        Number(configuration.dryMass) +
        Number(configuration.payloadMass) +
        propellantMass;
      if (!Number.isFinite(totalMass) || totalMass <= 0) {
        return err(Object.freeze({
          name: "DomainError",
          code: "simulation.invalid-state",
          message: "Vehicle total mass must remain finite and positive during vertical flight.",
        }));
      }

      const radialDistance =
        Number(configuration.referenceRadius) + environmentAltitude;
      const gravity = configuration.gravity.evaluate({
        at,
        primaryBody: configuration.primaryBody,
        referenceFrame: configuration.referenceFrame,
        position: Object.freeze({
          x: si.meters(radialDistance),
          y: si.meters(0),
          z: si.meters(0),
        }),
      });
      if (!gravity.ok) return gravity;

      const throttle = propellantMass > 0 ? configuration.throttle : 0;
      const engine = evaluateRocketEngine(
        configuration.engine,
        atmosphere.value.pressure,
        throttle,
      );
      if (!engine.ok) return engine;

      const drag = evaluateAerodynamicDrag({
        modelId: "vertical-flight-drag" as ModelId,
        referenceFrame: configuration.referenceFrame,
        relativeAirVelocity: Object.freeze({
          x: si.metersPerSecond(verticalVelocity),
          y: si.metersPerSecond(0),
          z: si.metersPerSecond(0),
        }),
        density: atmosphere.value.density,
        dragCoefficient: si.dimensionless(configuration.dragCoefficient),
        referenceArea: si.squareMeters(configuration.referenceArea),
      });
      if (!drag.ok) return drag;

      const acceleration =
        Number(gravity.value.acceleration.x) +
        (Number(engine.value.thrust) + Number(drag.value.force.x)) / totalMass;
      const propellantRate = propellantMass > 0
        ? -Number(engine.value.propellantMassFlowRate)
        : 0;
      if (![acceleration, propellantRate].every(Number.isFinite)) {
        return err(Object.freeze({
          name: "DomainError",
          code: "simulation.invalid-state",
          message: "Vertical flight derivative contains a non-finite acceleration or mass rate.",
        }));
      }
      return ok(Object.freeze([
        verticalVelocity,
        acceleration,
        propellantRate,
      ]));
    },
  });

  const events = Object.freeze([
    Object.freeze({
      id: "ground-impact",
      direction: -1 as const,
      terminal: true,
      evaluate: (_at: TimeInstant, state: readonly number[]) =>
        state[VERTICAL_ROCKET_STATE_INDEX.altitude] ?? Number.NaN,
    }),
    Object.freeze({
      id: "propellant-depleted",
      direction: -1 as const,
      terminal: true,
      evaluate: (_at: TimeInstant, state: readonly number[]) =>
        state[VERTICAL_ROCKET_STATE_INDEX.propellantMass] ?? Number.NaN,
    }),
  ]);

  const integration = await integrateDormandPrince54({
    initialState: Object.freeze([
      Number(configuration.initialAltitude),
      configuration.initialVerticalVelocity,
      Number(configuration.initialPropellantMass),
    ]),
    startAt: problem.startAt,
    endAt: problem.endAt,
    system,
    events,
  }, settings);
  if (!integration.ok) return integration;

  return ok(Object.freeze({
    vehicleId: configuration.vehicleId,
    configurationVersion: configuration.version,
    initialMass: si.kilograms(initialMass),
    integration: integration.value,
  }));
}
