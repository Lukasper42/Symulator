/**
 * Stable error categories exchanged across module boundaries. Implementations
 * return these through Result instead of leaking adapter-specific exceptions.
 */
export const DOMAIN_ERROR_CODES = [
  "configuration.invalid",
  "coordinate.transform-unavailable",
  "data.unavailable",
  "integration.failed",
  "model.incompatible",
  "persistence.failed",
  "persistence.document-exists",
  "persistence.document-not-found",
  "persistence.revision-conflict",
  "persistence.locked",
  "simulation.invalid-state",
  "simulation.invalid-time",
  "simulation.run-not-found",
  "simulation.run-already-exists",
  "simulation.run-not-advanceable",
  "simulation.model-invalid",
  "simulation.model-failed",
  "simulation.dependency-cycle",
  "simulation.event-invalid",
  "simulation.event-unhandled",
  "mathematics.invalid-input",
  "mathematics.zero-norm",
  "mathematics.singular-matrix",
  "mathematics.degenerate-quaternion",
  "time.invalid-epoch",
  "time.invalid-instant",
  "coordinate.frame-mismatch",
  "coordinate.epoch-mismatch",
  "coordinate.transform-invalid",
  "atmosphere.altitude-out-of-range",
  "gravity.singular-position",
  "propulsion.invalid-operating-point",
  "vehicle.stage-not-separable",
  "validation.failed",
] as const;

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

export interface DomainError {
  readonly name: "DomainError";
  readonly code: DomainErrorCode;
  readonly message: string;
  readonly context?: Readonly<Record<string, unknown>>;
  readonly cause?: unknown;
}
