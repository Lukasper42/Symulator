import {
  addSeconds,
  compareTimeInstants,
  differenceSeconds,
  err,
  isValidEpoch,
  ok,
  si,
} from "../foundation/index.js";
import type {
  Dimensionless,
  DomainError,
  Kilograms,
  KilogramsPerSecond,
  MetersPerSecond,
  Result,
  Seconds,
  TimeInstant,
} from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";
import {
  computeCylindricalPropellantMassComponent,
  CYLINDRICAL_PROPELLANT_TANK_MODEL_VERSION,
} from "./cylindrical-propellant-tank.js";
import type {
  CylindricalPropellantMassSample,
  CylindricalPropellantTankDefinition,
} from "./cylindrical-propellant-tank.js";

/** Version of the piecewise-constant propellant mass-flow state transition. */
export const CYLINDRICAL_PROPELLANT_TANK_STATE_MODEL_VERSION =
  "cylindrical-propellant-tank-state-v1" as const;

/** Version of the analytic mass-property derivative for a uniform liquid column. */
export const CYLINDRICAL_PROPELLANT_MASS_PROPERTY_RATE_MODEL_VERSION =
  "cylindrical-liquid-column-rate-v1" as const;

/**
 * Immutable tank fill state. The tank definition is captured so later advances
 * cannot silently use different geometry or density under the same component ID.
 */
export interface CylindricalPropellantTankState {
  readonly modelVersion: typeof CYLINDRICAL_PROPELLANT_TANK_STATE_MODEL_VERSION;
  readonly tankModelVersion: typeof CYLINDRICAL_PROPELLANT_TANK_MODEL_VERSION;
  readonly tankDefinition: CylindricalPropellantTankDefinition;
  readonly at: TimeInstant;
  readonly fillFraction: Dimensionless;
  readonly propellantMass: Kilograms;
}

/**
 * Result of one constant-mass-flow interval. If depletion occurs before the
 * requested end instant, state.at is the depletion instant and the remaining
 * interval is returned to the caller; flow is never applied beyond depletion.
 */
export interface CylindricalPropellantTankStateAdvanceResult {
  readonly state: CylindricalPropellantTankState;
  readonly consumedMass: Kilograms;
  readonly depletionAt: TimeInstant | null;
  readonly unconsumedDuration: Seconds;
}

/** Symmetric body-frame inertia-tensor derivative; every entry is kg·m²/s. */
export interface InertiaTensorRate {
  readonly m11: number;
  readonly m12: number;
  readonly m13: number;
  readonly m21: number;
  readonly m22: number;
  readonly m23: number;
  readonly m31: number;
  readonly m32: number;
  readonly m33: number;
}

/** Instantaneous component mass-property rates at one validated tank state. */
export interface CylindricalPropellantMassPropertyRates {
  readonly modelVersion: typeof CYLINDRICAL_PROPELLANT_MASS_PROPERTY_RATE_MODEL_VERSION;
  readonly tankStateModelVersion: typeof CYLINDRICAL_PROPELLANT_TANK_STATE_MODEL_VERSION;
  readonly at: TimeInstant;
  /** Negative for positive outward propellant flow; kg/s. */
  readonly massRate: KilogramsPerSecond;
  /** Time derivative of dimensionless fill fraction; 1/s. */
  readonly fillFractionRatePerSecond: number;
  /** Liquid-column height derivative along the tank axis; m/s. */
  readonly heightRate: MetersPerSecond;
  /** Derivative of the liquid-column centre, expressed in vehicle body axes; m/s. */
  readonly centerOfMassRateBody: Vector3<MetersPerSecond>;
  /** Derivative of the liquid-column centroidal inertia, expressed in body axes; kg·m²/s. */
  readonly inertiaTensorRateBody: InertiaTensorRate;
}

function invalid(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "validation.failed",
    message,
  });
}

function incompatible(message: string): DomainError {
  return Object.freeze({
    name: "DomainError",
    code: "model.incompatible",
    message,
  });
}

function validInstant(instant: TimeInstant): boolean {
  return (
    instant !== null &&
    typeof instant === "object" &&
    instant.epoch !== null &&
    typeof instant.epoch === "object" &&
    isValidEpoch(instant.epoch) &&
    Number.isFinite(instant.elapsed) &&
    instant.elapsed >= 0
  );
}

function freezeInstant(instant: TimeInstant): TimeInstant {
  return Object.freeze({
    epoch: Object.freeze({
      iso8601: instant.epoch.iso8601,
      standard: instant.epoch.standard,
    }),
    elapsed: si.seconds(Number(instant.elapsed)),
  });
}

function freezeTankDefinition(
  definition: CylindricalPropellantTankDefinition,
): CylindricalPropellantTankDefinition {
  return Object.freeze({
    propellantComponentId: definition.propellantComponentId,
    bottomCenterBody: Object.freeze({
      x: si.meters(Number(definition.bottomCenterBody.x)),
      y: si.meters(Number(definition.bottomCenterBody.y)),
      z: si.meters(Number(definition.bottomCenterBody.z)),
    }),
    axisDirectionBody: Object.freeze({
      x: si.dimensionless(Number(definition.axisDirectionBody.x)),
      y: si.dimensionless(Number(definition.axisDirectionBody.y)),
      z: si.dimensionless(Number(definition.axisDirectionBody.z)),
    }),
    internalRadius: si.meters(Number(definition.internalRadius)),
    internalLength: si.meters(Number(definition.internalLength)),
    propellantDensity: si.kilogramsPerCubicMeter(Number(definition.propellantDensity)),
  });
}

function stateFromSample(
  definition: CylindricalPropellantTankDefinition,
  at: TimeInstant,
  sample: CylindricalPropellantMassSample,
): CylindricalPropellantTankState {
  return Object.freeze({
    modelVersion: CYLINDRICAL_PROPELLANT_TANK_STATE_MODEL_VERSION,
    tankModelVersion: sample.modelVersion,
    tankDefinition: freezeTankDefinition(definition),
    at: freezeInstant(at),
    fillFraction: sample.fillFraction,
    propellantMass: sample.propellantMass,
  });
}

function validateState(
  state: CylindricalPropellantTankState,
): Result<{
  readonly definition: CylindricalPropellantTankDefinition;
  readonly sample: CylindricalPropellantMassSample;
}, DomainError> {
  if (
    state === null ||
    typeof state !== "object" ||
    state.modelVersion !== CYLINDRICAL_PROPELLANT_TANK_STATE_MODEL_VERSION ||
    state.tankModelVersion !== CYLINDRICAL_PROPELLANT_TANK_MODEL_VERSION ||
    !validInstant(state.at) ||
    !Number.isFinite(state.fillFraction) ||
    state.fillFraction < 0 ||
    state.fillFraction > 1 ||
    !Number.isFinite(state.propellantMass) ||
    state.propellantMass < 0
  ) {
    return err(incompatible(
      "Tank state has an unknown model version, invalid time, fill fraction, or propellant mass.",
    ));
  }

  const sample = computeCylindricalPropellantMassComponent(
    state.tankDefinition,
    state.fillFraction,
  );
  if (!sample.ok) {
    return err(incompatible(
      "Tank state geometry or fill sample is invalid: " + sample.error.message,
    ));
  }
  if (Number(sample.value.propellantMass) !== Number(state.propellantMass)) {
    return err(incompatible(
      "Tank state propellant mass does not match its versioned geometry and fill fraction.",
    ));
  }

  return ok(Object.freeze({
    definition: freezeTankDefinition(state.tankDefinition),
    sample: sample.value,
  }));
}

/**
 * Evaluate the instantaneous mass-property derivative of a validated tank
 * state for a positive-outward, locally constant mass-flow rate.
 *
 * For tank radius r, liquid height h, density rho and area A = pi*r^2:
 *   m = rho*A*h, hDot = -mdot/(rho*A), fDot = hDot/L
 *   rCOM = rBottom + (h/2)*axis
 *   Iparallel = m*r^2/2
 *   Iperpendicular = m*(3*r^2 + h^2)/12
 * Therefore IparallelDot = -mdot*r^2/2 and
 * IperpendicularDot = -mdot*(r^2 + h^2)/4. The fixed tank axis orients
 * the derivative tensor in the declared vehicle body axes.
 *
 * This derivative describes only the uniform cylindrical liquid-column
 * component. It does not provide the aggregate vehicle inertia derivative,
 * an exhaust angular-momentum flux, or open-system rigid-body equations.
 */
export function evaluateCylindricalPropellantMassPropertyRates(
  state: CylindricalPropellantTankState,
  massFlowRate: KilogramsPerSecond,
): Result<CylindricalPropellantMassPropertyRates, DomainError> {
  const validated = validateState(state);
  if (!validated.ok) return validated;

  const rate = Number(massFlowRate);
  if (!Number.isFinite(rate) || rate < 0) {
    return err(invalid(
      "Propellant mass-flow rate must be a finite non-negative outward SI rate in kilograms per second.",
    ));
  }

  const zeroRates = (): CylindricalPropellantMassPropertyRates => {
    const zero = si.metersPerSecond(0);
    const zeroTensor: InertiaTensorRate = Object.freeze({
      m11: 0, m12: 0, m13: 0,
      m21: 0, m22: 0, m23: 0,
      m31: 0, m32: 0, m33: 0,
    });
    return Object.freeze({
      modelVersion: CYLINDRICAL_PROPELLANT_MASS_PROPERTY_RATE_MODEL_VERSION,
      tankStateModelVersion: CYLINDRICAL_PROPELLANT_TANK_STATE_MODEL_VERSION,
      at: freezeInstant(state.at),
      massRate: si.kilogramsPerSecond(0),
      fillFractionRatePerSecond: 0,
      heightRate: zero,
      centerOfMassRateBody: Object.freeze({ x: zero, y: zero, z: zero }),
      inertiaTensorRateBody: zeroTensor,
    });
  };

  if (Number(validated.value.sample.propellantMass) === 0) {
    if (rate > 0) {
      return err(invalid("An empty tank cannot have positive outward propellant mass flow."));
    }
    return ok(zeroRates());
  }
  if (rate === 0) return ok(zeroRates());

  const definition = validated.value.definition;
  const radius = Number(definition.internalRadius);
  const length = Number(definition.internalLength);
  const density = Number(definition.propellantDensity);
  const radiusSquared = radius * radius;
  const area = Math.PI * radiusSquared;
  const massPerHeight = density * area;
  const height = length * Number(state.fillFraction);
  const axisNorm = Math.hypot(
    Number(definition.axisDirectionBody.x),
    Number(definition.axisDirectionBody.y),
    Number(definition.axisDirectionBody.z),
  );
  if (
    ![
      radiusSquared, area, massPerHeight, height, axisNorm,
    ].every(Number.isFinite) ||
    radiusSquared <= 0 || area <= 0 || massPerHeight <= 0 ||
    height <= 0 || axisNorm <= 0
  ) {
    return err(invalid("Tank geometry cannot represent a finite positive mass-property rate."));
  }

  const axisX = Number(definition.axisDirectionBody.x) / axisNorm;
  const axisY = Number(definition.axisDirectionBody.y) / axisNorm;
  const axisZ = Number(definition.axisDirectionBody.z) / axisNorm;
  const heightRate = -rate / massPerHeight;
  const fillFractionRate = heightRate / length;
  const axialInertiaRate = -0.5 * rate * radiusSquared;
  const transverseInertiaRate = -0.25 * rate * (radiusSquared + height * height);
  const anisotropyRate = axialInertiaRate - transverseInertiaRate;

  const centerRateX = 0.5 * heightRate * axisX;
  const centerRateY = 0.5 * heightRate * axisY;
  const centerRateZ = 0.5 * heightRate * axisZ;
  const inertiaRate: InertiaTensorRate = Object.freeze({
    m11: transverseInertiaRate + anisotropyRate * axisX * axisX,
    m12: anisotropyRate * axisX * axisY,
    m13: anisotropyRate * axisX * axisZ,
    m21: anisotropyRate * axisX * axisY,
    m22: transverseInertiaRate + anisotropyRate * axisY * axisY,
    m23: anisotropyRate * axisY * axisZ,
    m31: anisotropyRate * axisX * axisZ,
    m32: anisotropyRate * axisY * axisZ,
    m33: transverseInertiaRate + anisotropyRate * axisZ * axisZ,
  });
  const centerRate = Object.freeze({
    x: si.metersPerSecond(centerRateX),
    y: si.metersPerSecond(centerRateY),
    z: si.metersPerSecond(centerRateZ),
  });
  if (
    ![
      axisX, axisY, axisZ, heightRate, fillFractionRate,
      axialInertiaRate, transverseInertiaRate,
      centerRateX, centerRateY, centerRateZ,
      ...Object.values(inertiaRate),
    ].every(Number.isFinite) ||
    heightRate === 0 || fillFractionRate === 0 ||
    axialInertiaRate === 0 || transverseInertiaRate === 0 ||
    Math.hypot(centerRateX, centerRateY, centerRateZ) === 0
  ) {
    return err(invalid(
      "The requested tank mass-property derivative is outside representable Float64 resolution.",
    ));
  }

  return ok(Object.freeze({
    modelVersion: CYLINDRICAL_PROPELLANT_MASS_PROPERTY_RATE_MODEL_VERSION,
    tankStateModelVersion: CYLINDRICAL_PROPELLANT_TANK_STATE_MODEL_VERSION,
    at: freezeInstant(state.at),
    massRate: si.kilogramsPerSecond(-rate),
    fillFractionRatePerSecond: fillFractionRate,
    heightRate: si.metersPerSecond(heightRate),
    centerOfMassRateBody: centerRate,
    inertiaTensorRateBody: inertiaRate,
  }));
}

/**
 * Create a versioned tank state at an explicit simulation instant.
 *
 * The initial fill fraction is evaluated by the static cylindrical liquid
 * column model; no wall clock or implicit epoch is used.
 */
export function createCylindricalPropellantTankState(
  definition: CylindricalPropellantTankDefinition,
  at: TimeInstant,
  fillFraction: Dimensionless,
): Result<CylindricalPropellantTankState, DomainError> {
  if (!validInstant(at)) {
    return err(invalid("Tank state creation requires a valid explicit epoch and non-negative elapsed SI time."));
  }
  const sample = computeCylindricalPropellantMassComponent(definition, fillFraction);
  if (!sample.ok) return sample;
  return ok(stateFromSample(definition, at, sample.value));
}

/**
 * Advance a tank under a constant, externally evaluated propellant mass-flow
 * rate over [state.at, endAt]. The rate is kg/s and must be non-negative.
 *
 * This applies the exact constant-flow mass balance m(t) = m0 - mdot * dt
 * until depletion. If depletion occurs inside the interval, the returned
 * state is timestamped at t0 + m0/mdot and unconsumedDuration tells the caller
 * how much of the requested interval must not be propagated as a burn.
 *
 * The caller must split intervals whenever engine mass flow changes. This
 * state transition does not model slosh, fluid acceleration, mass flux torque,
 * moving-centre-of-mass rigid-body equations, or 6-DOF integration.
 */
export function advanceCylindricalPropellantTankState(
  state: CylindricalPropellantTankState,
  endAt: TimeInstant,
  massFlowRate: KilogramsPerSecond,
): Result<CylindricalPropellantTankStateAdvanceResult, DomainError> {
  const validated = validateState(state);
  if (!validated.ok) return validated;

  const rate = Number(massFlowRate);
  if (!Number.isFinite(rate) || rate < 0) {
    return err(invalid("Tank mass-flow rate must be a finite non-negative SI value in kilograms per second."));
  }
  if (!validInstant(endAt)) {
    return err(invalid("Tank advance requires a valid explicit end instant."));
  }

  const ordering = compareTimeInstants(state.at, endAt);
  if (!ordering.ok) return ordering;
  if (ordering.value === 1) {
    return err(invalid("Tank state cannot advance to an instant earlier than its current time."));
  }

  const durationResult = differenceSeconds(state.at, endAt);
  if (!durationResult.ok) return durationResult;
  const duration = Number(durationResult.value);
  const initialMass = Number(state.propellantMass);

  if (initialMass === 0) {
    return ok(Object.freeze({
      state: stateFromSample(validated.value.definition, state.at, validated.value.sample),
      consumedMass: si.kilograms(0),
      depletionAt: freezeInstant(state.at),
      unconsumedDuration: si.seconds(duration),
    }));
  }

  if (duration === 0 || rate === 0) {
    return ok(Object.freeze({
      state: stateFromSample(validated.value.definition, endAt, validated.value.sample),
      consumedMass: si.kilograms(0),
      depletionAt: null,
      unconsumedDuration: si.seconds(0),
    }));
  }

  const timeToDepletion = initialMass / rate;
  if (timeToDepletion === 0) {
    return err(invalid(
      "Tank depletion occurs below the representable SI time resolution; refusing to publish an unresolved event instant.",
    ));
  }

  if (timeToDepletion <= duration) {
    let depletionInstant: TimeInstant;
    if (timeToDepletion === duration) {
      depletionInstant = freezeInstant(endAt);
    } else {
      const computedInstant = addSeconds(state.at, si.seconds(timeToDepletion));
      if (!computedInstant.ok) return computedInstant;
      depletionInstant = freezeInstant(computedInstant.value);
    }
    if (Number(depletionInstant.elapsed) <= Number(state.at.elapsed)) {
      return err(invalid(
        "Tank depletion instant cannot be represented after the current simulation time.",
      ));
    }

    const emptySample = computeCylindricalPropellantMassComponent(
      validated.value.definition,
      si.dimensionless(0),
    );
    if (!emptySample.ok) return emptySample;

    return ok(Object.freeze({
      state: stateFromSample(
        validated.value.definition,
        depletionInstant,
        emptySample.value,
      ),
      consumedMass: si.kilograms(initialMass),
      depletionAt: depletionInstant,
      unconsumedDuration: si.seconds(Math.max(0, duration - timeToDepletion)),
    }));
  }

  const requestedConsumedMass = rate * duration;
  if (
    !Number.isFinite(requestedConsumedMass) ||
    requestedConsumedMass <= 0 ||
    requestedConsumedMass >= initialMass
  ) {
    return err(invalid(
      "The requested mass-flow interval is outside the representable positive mass resolution.",
    ));
  }

  const targetRemainingMass = initialMass - requestedConsumedMass;
  const fullTank = computeCylindricalPropellantMassComponent(
    validated.value.definition,
    si.dimensionless(1),
  );
  if (!fullTank.ok) return fullTank;

  const nextFillFraction =
    targetRemainingMass / Number(fullTank.value.propellantMass);
  if (
    !Number.isFinite(nextFillFraction) ||
    nextFillFraction <= 0 ||
    nextFillFraction >= Number(state.fillFraction)
  ) {
    return err(invalid(
      "The mass-flow interval cannot be represented as a strictly decreasing tank fill fraction.",
    ));
  }

  const nextSample = computeCylindricalPropellantMassComponent(
    validated.value.definition,
    si.dimensionless(nextFillFraction),
  );
  if (!nextSample.ok) return nextSample;

  const remainingMass = Number(nextSample.value.propellantMass);
  const consumedMass = initialMass - remainingMass;
  const massBalanceTolerance =
    8 * Number.EPSILON * Math.max(initialMass, requestedConsumedMass);
  if (
    !Number.isFinite(remainingMass) ||
    remainingMass <= 0 ||
    remainingMass >= initialMass ||
    !Number.isFinite(consumedMass) ||
    consumedMass <= 0 ||
    Math.abs(consumedMass - requestedConsumedMass) > massBalanceTolerance
  ) {
    return err(invalid(
      "Tank fill conversion does not preserve the requested constant-flow mass balance within Float64 rounding resolution.",
    ));
  }

  return ok(Object.freeze({
    state: stateFromSample(validated.value.definition, endAt, nextSample.value),
    consumedMass: si.kilograms(consumedMass),
    depletionAt: null,
    unconsumedDuration: si.seconds(0),
  }));
}
