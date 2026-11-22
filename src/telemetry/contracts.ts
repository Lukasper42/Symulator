import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { TelemetryChannelId } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";
import type { SimulationSnapshot } from "../simulation-core/index.js";

export type TelemetryValue =
  | { readonly kind: "scalar"; readonly value: number; readonly siUnit: string }
  | { readonly kind: "vector3"; readonly value: Vector3; readonly siUnit: string }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "boolean"; readonly value: boolean };

/**
 * A measured or derived sample. SI unit labels are mandatory for numeric
 * samples so telemetry remains interpretable outside the core process.
 */
export interface TelemetrySample {
  readonly channelId: TelemetryChannelId;
  readonly at: TimeInstant;
  readonly value: TelemetryValue;
}

export interface TelemetryFrame {
  readonly snapshot: SimulationSnapshot;
  readonly samples: readonly TelemetrySample[];
}

export interface TelemetrySeries {
  readonly channelId: TelemetryChannelId;
  readonly samples: readonly TelemetrySample[];
}

/** Output port for file, stream, database, or live analysis adapters. */
export interface TelemetrySink {
  publish(frame: TelemetryFrame): Promise<Result<void, DomainError>>;
}
