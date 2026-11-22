import type { StringBrand } from "./brands.js";

export type SimulationId = StringBrand<"simulation-id">;
export type SimulationRunId = StringBrand<"simulation-run-id">;
export type ScenarioId = StringBrand<"scenario-id">;
export type VehicleId = StringBrand<"vehicle-id">;
export type ModelId = StringBrand<"model-id">;
export type ReferenceFrameId = StringBrand<"reference-frame-id">;
export type TelemetryChannelId = StringBrand<"telemetry-channel-id">;
export type ConfigurationId = StringBrand<"configuration-id">;
export type DocumentId = StringBrand<"document-id">;
export type CelestialBodyId = StringBrand<"celestial-body-id">;

/** Creates a nominal identifier after rejecting an empty identifier. */
export function identifier<Tag extends string>(value: string): StringBrand<Tag> {
  if (value.trim().length === 0) {
    throw new RangeError("Identifiers must not be empty.");
  }

  return value as StringBrand<Tag>;
}
