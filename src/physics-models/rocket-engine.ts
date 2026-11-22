import { PHYSICAL_CONSTANTS, err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  KilogramsPerSecond,
  MetersPerSecond,
  ModelId,
  Newtons,
  Pascals,
  Result,
  Seconds,
  SquareMeters,
} from "../foundation/index.js";

export interface RocketEngineDefinition {
  readonly id: ModelId;
  readonly version: string;
  /** Full-throttle propellant exhaust mass flow rate, kg/s. */
  readonly massFlowRate: KilogramsPerSecond;
  /** Nozzle exhaust velocity before the pressure-area correction, m/s. */
  readonly exhaustVelocity: MetersPerSecond;
  readonly nozzleExitArea: SquareMeters;
  readonly nozzleExitPressure: Pascals;
}

export interface RocketEngineOperatingPoint {
  readonly engineId: ModelId;
  readonly engineVersion: string;
  readonly throttle: number;
  readonly thrust: Newtons;
  readonly propellantMassFlowRate: KilogramsPerSecond;
  readonly effectiveSpecificImpulse: Seconds;
  readonly ambientPressure: Pascals;
}

/**
 * Evaluate a fixed nozzle point with F = throttle * (mDot * Ve + Ae * (Pe - Pa)).
 * This is a one-dimensional idealized nozzle model: chamber/nozzle maps,
 * flow separation, startup/shutdown transients, thermal limits, and throttling
 * effects on exit pressure/velocity are deliberately not modeled.
 */
export function evaluateRocketEngine(
  engine: RocketEngineDefinition,
  ambientPressure: Pascals,
  throttle: number,
): Result<RocketEngineOperatingPoint, DomainError> {
  const massFlow = Number(engine.massFlowRate);
  const exhaustVelocity = Number(engine.exhaustVelocity);
  const exitArea = Number(engine.nozzleExitArea);
  const exitPressure = Number(engine.nozzleExitPressure);
  const ambient = Number(ambientPressure);
  if (
    typeof engine.id !== "string" || engine.id.length === 0 ||
    typeof engine.version !== "string" || engine.version.length === 0 ||
    !Number.isFinite(massFlow) || massFlow <= 0 ||
    !Number.isFinite(exhaustVelocity) || exhaustVelocity <= 0 ||
    !Number.isFinite(exitArea) || exitArea <= 0 ||
    !Number.isFinite(exitPressure) || exitPressure < 0 ||
    !Number.isFinite(ambient) || ambient < 0 ||
    !Number.isFinite(throttle) || throttle < 0 || throttle > 1
  ) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Rocket engine inputs must be finite SI values; mass flow, exhaust velocity and exit area must be positive, pressures non-negative, and throttle within [0, 1].",
    }));
  }

  const propellantMassFlowRate = massFlow * throttle;
  const thrustValue = throttle * (
    massFlow * exhaustVelocity + exitArea * (exitPressure - ambient)
  );
  if (!Number.isFinite(thrustValue) || thrustValue < 0) {
    return err(Object.freeze({
      name: "DomainError",
      code: "propulsion.invalid-operating-point",
      message: "The fixed-nozzle ideal model predicts negative or non-finite net thrust at this ambient pressure; the operating point is outside this model's supported envelope.",
    }));
  }
  const specificImpulse = propellantMassFlowRate === 0
    ? 0
    : thrustValue / (propellantMassFlowRate * Number(PHYSICAL_CONSTANTS.standardGravity));

  return ok(Object.freeze({
    engineId: engine.id,
    engineVersion: engine.version,
    throttle,
    thrust: si.newtons(thrustValue),
    propellantMassFlowRate: si.kilogramsPerSecond(propellantMassFlowRate),
    effectiveSpecificImpulse: si.seconds(specificImpulse),
    ambientPressure: si.pascals(ambient),
  }));
}
