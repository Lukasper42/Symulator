import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  Dimensionless,
  KilogramsPerCubicMeter,
  MetersPerSecond,
  ModelId,
  Newtons,
  Pascals,
  ReferenceFrameId,
  Result,
  SquareMeters,
} from "../foundation/index.js";
import type { Vector3 } from "../mathematics/index.js";

export interface AerodynamicDragRequest {
  readonly modelId: ModelId;
  readonly referenceFrame: ReferenceFrameId;
  /** Velocity of the vehicle relative to the air, expressed in the declared frame. */
  readonly relativeAirVelocity: Vector3<MetersPerSecond>;
  readonly density: KilogramsPerCubicMeter;
  readonly dragCoefficient: Dimensionless;
  readonly referenceArea: SquareMeters;
  readonly speedOfSound?: MetersPerSecond;
}

export interface AerodynamicDragResult {
  readonly modelId: ModelId;
  readonly referenceFrame: ReferenceFrameId;
  readonly force: Vector3<Newtons>;
  readonly dynamicPressure: Pascals;
  readonly relativeSpeed: MetersPerSecond;
  readonly machNumber?: number;
}

/** Evaluate D = 1/2 rho V² Cd A and return the force opposite relative airflow. */
export function evaluateAerodynamicDrag(
  request: AerodynamicDragRequest,
): Result<AerodynamicDragResult, DomainError> {
  const velocity = request.relativeAirVelocity;
  const density = Number(request.density);
  const coefficient = Number(request.dragCoefficient);
  const area = Number(request.referenceArea);
  const soundSpeed = request.speedOfSound === undefined
    ? undefined
    : Number(request.speedOfSound);
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);

  if (
    typeof request.modelId !== "string" || request.modelId.length === 0 ||
    typeof request.referenceFrame !== "string" || request.referenceFrame.length === 0 ||
    ![velocity.x, velocity.y, velocity.z, density, coefficient, area, speed].every(Number.isFinite) ||
    density < 0 || coefficient < 0 || area <= 0 ||
    (soundSpeed !== undefined && (!Number.isFinite(soundSpeed) || soundSpeed <= 0))
  ) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Aerodynamic drag requires finite vectors and SI inputs, non-negative density/Cd, positive reference area, and positive optional speed of sound.",
    }));
  }

  const dynamicPressure = 0.5 * density * speed * speed;
  const scale = speed === 0 ? 0 : -(dynamicPressure * coefficient * area) / speed;
  const force = Object.freeze({
    x: si.newtons(velocity.x * scale),
    y: si.newtons(velocity.y * scale),
    z: si.newtons(velocity.z * scale),
  });
  if (
    !Number.isFinite(dynamicPressure) ||
    ![force.x, force.y, force.z].every(Number.isFinite)
  ) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Aerodynamic drag overflowed the finite Float64 range.",
    }));
  }

  const machNumber = soundSpeed === undefined ? undefined : speed / soundSpeed;
  return ok(Object.freeze({
    modelId: request.modelId,
    referenceFrame: request.referenceFrame,
    force,
    dynamicPressure: si.pascals(dynamicPressure),
    relativeSpeed: si.metersPerSecond(speed),
    ...(machNumber === undefined ? {} : { machNumber }),
  }));
}
