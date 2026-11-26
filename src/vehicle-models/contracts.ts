import type { ReferenceFrameId, VehicleId } from "../foundation/index.js";
import type { TimeInstant } from "../foundation/index.js";
import type {
  Kilograms,
  Meters,
  MetersPerSecond,
  RadiansPerSecond,
  SquareMeters,
} from "../foundation/index.js";
import type {
  CartesianStateVector,
  InertiaTensor,
  UnitQuaternion,
  Vector3,
} from "../mathematics/index.js";

/**
 * Geometry properties are descriptive inputs. They do not imply any
 * aerodynamic, thermal, or propulsion calculation.
 */
export interface VehicleGeometry {
  readonly referenceLength: Meters;
  readonly referenceArea: SquareMeters;
}

export interface MassProperties {
  readonly mass: Kilograms;
  readonly centerOfMass: Vector3<Meters>;
  readonly inertiaTensor: InertiaTensor;
}

export interface VehicleDefinition {
  readonly id: VehicleId;
  readonly name: string;
  readonly bodyFrame: ReferenceFrameId;
  readonly geometry?: VehicleGeometry;
}

/**
 * Vehicle state is a data contract only. Its kinematic vectors are expressed
 * in the explicitly named reference frame.
 */
export interface VehicleState {
  readonly vehicleId: VehicleId;
  readonly at: TimeInstant;
  readonly referenceFrame: ReferenceFrameId;
  readonly translationalState: CartesianStateVector;
  readonly massProperties: MassProperties;
  /** Active right-handed scalar-last Hamilton rotation from body axes into referenceFrame axes. */
  readonly attitude?: UnitQuaternion;
  readonly angularVelocity?: Vector3<RadiansPerSecond>;
  readonly relativeVelocity?: Vector3<MetersPerSecond>;
}

/** A future vehicle model may supply immutable definition data and state rules. */
export interface VehicleModel {
  readonly definition: VehicleDefinition;
}
