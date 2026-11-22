import type { ReferenceFrameId, ModelId } from "../foundation/index.js";
import type { DomainError } from "../foundation/index.js";
import type { Result } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type {
  Kilograms,
  Meters,
  MetersPerSecond,
  NewtonMeters,
  Newtons,
} from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";

export type PhysicsModelCategory =
  | "aerodynamics"
  | "propulsion"
  | "gravity"
  | "contact"
  | "custom";

export interface BodyKinematicState {
  readonly at: TimeInstant;
  readonly referenceFrame: ReferenceFrameId;
  readonly position: Vector3<Meters>;
  readonly velocity: Vector3<MetersPerSecond>;
  readonly mass: Kilograms;
}

export interface ForceEvaluationRequest {
  readonly subject: BodyKinematicState;
}

/** A force and optional moment expressed in an explicitly declared frame. */
export interface ForceContribution {
  readonly modelId: ModelId;
  readonly referenceFrame: ReferenceFrameId;
  readonly force: Vector3<Newtons>;
  readonly moment?: Vector3<NewtonMeters>;
}

/** Generic model boundary for independently implemented physical models. */
export interface PhysicsModel<Input, Output> {
  readonly id: ModelId;
  readonly category: PhysicsModelCategory;
  evaluate(input: Input): Promise<Result<Output, DomainError>>;
}

export type ForceModel = PhysicsModel<ForceEvaluationRequest, ForceContribution>;
