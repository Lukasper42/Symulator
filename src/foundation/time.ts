import type { Seconds } from "./units.js";

/** The declared clock scale of a simulation epoch. */
export type TimeStandard = "UTC" | "TAI" | "TT" | "TDB";

/**
 * An explicit, machine-readable epoch. Core code must not infer a time scale
 * from a locale-dependent JavaScript Date.
 */
export interface Epoch {
  readonly iso8601: string;
  readonly standard: TimeStandard;
}

/** An elapsed SI duration from an explicitly declared epoch. */
export interface TimeInstant {
  readonly epoch: Epoch;
  readonly elapsed: Seconds;
}
