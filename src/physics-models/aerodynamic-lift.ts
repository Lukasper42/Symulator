import { err, ok, si } from "../foundation/index.js";
import type {
  Dimensionless,
  DomainError,
  KilogramsPerCubicMeter,
  MetersPerSecond,
  ModelId,
  Newtons,
  Pascals,
  ReferenceFrameId,
  Result,
  SquareMeters,
} from "../foundation/index.js";
import { normalizeVector } from "../mathematics/index.js";
import type { Vector3 } from "../mathematics/index.js";

export interface AerodynamicLiftRequest {
  readonly modelId: ModelId;
  readonly referenceFrame: ReferenceFrameId;
  /** Vehicle velocity relative to air, expressed in the declared frame. */
  readonly relativeAirVelocity: Vector3<MetersPerSecond>;
  /** Lift-plane normal, expressed in the same frame; projected perpendicular to airflow. */
  readonly liftNormal: Vector3<Dimensionless>;
  readonly density: KilogramsPerCubicMeter;
  /** Signed coefficient for the supplied reference configuration. */
  readonly liftCoefficient: number;
  readonly referenceArea: SquareMeters;
}

export interface AerodynamicLiftResult {
  readonly modelId: ModelId;
  readonly referenceFrame: ReferenceFrameId;
  readonly force: Vector3<Newtons>;
  readonly dynamicPressure: Pascals;
  readonly relativeSpeed: MetersPerSecond;
}

/**
 * Evaluate a bounded coefficient lift model L = q CL A. The requested lift
 * normal is projected into the plane perpendicular to relative airflow, so
 * lift is orthogonal to the velocity. A degenerate/parallel normal yields
 * zero lift; no arbitrary direction is substituted.
 */
export function evaluateAerodynamicLift(
  request: AerodynamicLiftRequest,
): Result<AerodynamicLiftResult, DomainError> {
  const velocity = request.relativeAirVelocity;
  const normal = request.liftNormal;
  const density = Number(request.density);
  const coefficient = request.liftCoefficient;
  const area = Number(request.referenceArea);
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (
    typeof request.modelId !== "string" || request.modelId.length === 0 ||
    typeof request.referenceFrame !== "string" || request.referenceFrame.length === 0 ||
    ![velocity.x, velocity.y, velocity.z, normal.x, normal.y, normal.z,
      density, coefficient, area, speed].every(Number.isFinite) ||
    density < 0 || area <= 0
  ) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Aerodynamic lift requires finite vectors and coefficients, non-negative density, and positive reference area.",
    }));
  }

  const dynamicPressure = 0.5 * density * speed * speed;
  let force = Object.freeze({
    x: si.newtons(0),
    y: si.newtons(0),
    z: si.newtons(0),
  });
  if (speed > 0 && coefficient !== 0) {
    const unitFlow = {
      x: velocity.x / speed,
      y: velocity.y / speed,
      z: velocity.z / speed,
    };
    const projection = normal.x * unitFlow.x + normal.y * unitFlow.y + normal.z * unitFlow.z;
    const perpendicular = {
      x: normal.x - projection * unitFlow.x,
      y: normal.y - projection * unitFlow.y,
      z: normal.z - projection * unitFlow.z,
    };
    const direction = normalizeVector(perpendicular);
    if (direction.ok) {
      const magnitude = dynamicPressure * coefficient * area;
      force = Object.freeze({
        x: si.newtons(direction.value.x * magnitude),
        y: si.newtons(direction.value.y * magnitude),
        z: si.newtons(direction.value.z * magnitude),
      });
    }
  }
  if (
    !Number.isFinite(dynamicPressure) ||
    ![force.x, force.y, force.z].every(Number.isFinite)
  ) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Aerodynamic lift overflowed the finite Float64 range.",
    }));
  }
  return ok(Object.freeze({
    modelId: request.modelId,
    referenceFrame: request.referenceFrame,
    force,
    dynamicPressure: si.pascals(dynamicPressure),
    relativeSpeed: si.metersPerSecond(speed),
  }));
}
