import type { SimulationScenario, SimulationSnapshot } from "../simulation-core/index.js";

/**
 * Metadata for a future deterministic scenario fixture. No test runner or
 * reference trajectory is supplied by this foundation.
 */
export interface ScenarioFixture {
  readonly id: string;
  readonly description: string;
  readonly scenario: SimulationScenario;
  readonly expectedInvariants: readonly string[];
}

/**
 * Provenance for approved external comparison data. A future regression suite
 * should use this metadata rather than treating anonymous data as truth.
 */
export interface ReferenceDataset {
  readonly id: string;
  readonly source: string;
  readonly checksum: string;
  readonly snapshot: SimulationSnapshot;
}

/** Minimal shape for adapter conformance cases. */
export interface ContractCase<Request, Response> {
  readonly name: string;
  readonly request: Request;
  readonly expected: Response;
}
