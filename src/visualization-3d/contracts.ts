import type { ReferenceFrameId } from "../foundation/index.js";
import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type { Dimensionless, Meters } from "../foundation/index.js";
import type { UnitQuaternion, Vector3 } from "../mathematics/index.js";
import type { TelemetryFrame } from "../telemetry/index.js";

/**
 * A renderer-neutral pose. Translation is always expressed in the declared
 * reference frame, making this a presentation contract rather than a scene API.
 */
export interface VisualEntity {
  readonly id: string;
  readonly referenceFrame: ReferenceFrameId;
  readonly position: Vector3<Meters>;
  /** Active right-handed scalar-last Hamilton rotation from body axes into referenceFrame axes. */
  readonly orientation: UnitQuaternion;
  readonly scale?: Dimensionless;
  readonly metadata: Readonly<Record<string, string>>;
}

export interface VisualizationFrame {
  /** Exact simulation instant from the source snapshot; never a wall-clock timestamp. */
  readonly at: TimeInstant;
  readonly sourceTelemetry: TelemetryFrame;
  readonly entities: readonly VisualEntity[];
}

/**
 * Outbound rendering port. Browser, desktop, headless, and 3D-engine adapters
 * are implemented later without importing any rendering dependency into core.
 */
export interface VisualizationPort {
  publish(frame: VisualizationFrame): Promise<Result<void, DomainError>>;
}
