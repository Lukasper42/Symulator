import { err, ok, si } from "../foundation/index.js";
import type {
  DomainError,
  Kilograms,
  MetersPerSecond,
  Result,
} from "../foundation/index.js";
import { rotateVectorByQuaternion } from "../mathematics/index.js";
import type { UnitQuaternion, Vector3 } from "../mathematics/index.js";

export interface StageSeparationImpulseRequest {
  /** Mass of the powered upper vehicle remaining after separation, kg. */
  readonly remainingVehicleMass: Kilograms;
  /** Mass of the jettisoned lower stage, kg. */
  readonly separatedStageMass: Kilograms;
  /** Desired relative velocity v_upper − v_jettisoned, expressed in body axes. */
  readonly relativeSeparationVelocityBody: Vector3<MetersPerSecond>;
  /** Active body-to-inertial attitude at the separation event. */
  readonly attitudeBodyToInertial: UnitQuaternion;
}

export interface StageSeparationImpulseResult {
  readonly remainingVehicleDeltaVelocityInertial: Vector3<MetersPerSecond>;
  readonly separatedStageDeltaVelocityInertial: Vector3<MetersPerSecond>;
  readonly relativeSeparationVelocityInertial: Vector3<MetersPerSecond>;
  readonly remainingVehicleMass: Kilograms;
  readonly separatedStageMass: Kilograms;
  /** Weighted momentum residual per unit total mass; should be numerical zero. */
  readonly centreOfMassVelocityResidual: Vector3<MetersPerSecond>;
}

/**
 * Convert a specified relative stage-separation velocity into equal-and-
 * opposite centre-of-mass-preserving velocity increments for the retained
 * vehicle and discarded stage. This is an ideal impulsive two-body split;
 * it does not model pyrotechnic hardware, flexible dynamics, contact or debris.
 */
export function computeStageSeparationImpulse(
  request: StageSeparationImpulseRequest,
): Result<StageSeparationImpulseResult, DomainError> {
  const retainedMass = Number(request.remainingVehicleMass);
  const discardedMass = Number(request.separatedStageMass);
  const relative = request.relativeSeparationVelocityBody;
  if (
    !Number.isFinite(retainedMass) || retainedMass <= 0 ||
    !Number.isFinite(discardedMass) || discardedMass <= 0 ||
    ![relative.x, relative.y, relative.z].every(Number.isFinite)
  ) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Stage separation requires positive finite retained/discarded masses and a finite relative separation velocity in SI units.",
    }));
  }
  const attitude = request.attitudeBodyToInertial;
  const rotatedRetained = rotateVectorByQuaternion(
    attitude,
    Object.freeze({
      x: si.metersPerSecond(relative.x * discardedMass / (retainedMass + discardedMass)),
      y: si.metersPerSecond(relative.y * discardedMass / (retainedMass + discardedMass)),
      z: si.metersPerSecond(relative.z * discardedMass / (retainedMass + discardedMass)),
    }),
  );
  if (!rotatedRetained.ok) return rotatedRetained;
  const rotatedDiscarded = rotateVectorByQuaternion(
    attitude,
    Object.freeze({
      x: si.metersPerSecond(-relative.x * retainedMass / (retainedMass + discardedMass)),
      y: si.metersPerSecond(-relative.y * retainedMass / (retainedMass + discardedMass)),
      z: si.metersPerSecond(-relative.z * retainedMass / (retainedMass + discardedMass)),
    }),
  );
  if (!rotatedDiscarded.ok) return rotatedDiscarded;

  const retained = rotatedRetained.value;
  const discarded = rotatedDiscarded.value;
  const relativeInertial = Object.freeze({
    x: si.metersPerSecond(retained.x - discarded.x),
    y: si.metersPerSecond(retained.y - discarded.y),
    z: si.metersPerSecond(retained.z - discarded.z),
  });
  const residual = Object.freeze({
    x: si.metersPerSecond(
      (retainedMass * retained.x + discardedMass * discarded.x) /
      (retainedMass + discardedMass),
    ),
    y: si.metersPerSecond(
      (retainedMass * retained.y + discardedMass * discarded.y) /
      (retainedMass + discardedMass),
    ),
    z: si.metersPerSecond(
      (retainedMass * retained.z + discardedMass * discarded.z) /
      (retainedMass + discardedMass),
    ),
  });
  if (![...Object.values(relativeInertial), ...Object.values(residual)].every(Number.isFinite)) {
    return err(Object.freeze({
      name: "DomainError",
      code: "validation.failed",
      message: "Stage separation impulse produced a non-finite inertial velocity.",
    }));
  }
  return ok(Object.freeze({
    remainingVehicleDeltaVelocityInertial: retained,
    separatedStageDeltaVelocityInertial: discarded,
    relativeSeparationVelocityInertial: relativeInertial,
    remainingVehicleMass: si.kilograms(retainedMass),
    separatedStageMass: si.kilograms(discardedMass),
    centreOfMassVelocityResidual: residual,
  }));
}
