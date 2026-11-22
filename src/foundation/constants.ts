import type {
  CubicMetersPerKilogramSecondSquared,
  CubicMetersPerSecondSquared,
  Meters,
  MetersPerSecondSquared,
  RadiansPerSecond,
} from "./units.js";
import { si } from "./units.js";

/**
 * Values used as globally agreed physical reference constants. Model-specific
 * parameters belong to their model configuration, not in this container.
 */
export interface PhysicalConstants {
  readonly standardGravity: MetersPerSecondSquared;
  readonly universalGravitationalConstant: CubicMetersPerKilogramSecondSquared;
  readonly earth: {
    readonly equatorialRadius: Meters;
    readonly meanRadius: Meters;
    readonly standardGravitationalParameter: CubicMetersPerSecondSquared;
    readonly rotationRate: RadiansPerSecond;
  };
}

/**
 * Baseline constants in SI units. Update only with a documented source and
 * version decision; a scenario must record any model-specific override.
 */
export const PHYSICAL_CONSTANTS: PhysicalConstants = {
  standardGravity: si.metersPerSecondSquared(9.80665),
  universalGravitationalConstant: si.cubicMetersPerKilogramSecondSquared(6.6743e-11),
  earth: {
    equatorialRadius: si.meters(6_378_137),
    meanRadius: si.meters(6_371_008.8),
    standardGravitationalParameter: si.cubicMetersPerSecondSquared(3.986004418e14),
    rotationRate: si.radiansPerSecond(7.292115e-5),
  },
};
