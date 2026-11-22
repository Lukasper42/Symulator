import type { ReferenceFrameId } from "../foundation/index.js";

export type ReferenceFrameKind =
  | "inertial"
  | "body-fixed"
  | "local-tangent"
  | "vehicle-body"
  | "custom";

/**
 * Semantic axis labels are mandatory because axis names alone are ambiguous
 * across aerospace conventions.
 */
export interface AxisConvention {
  readonly handedness: "right-handed" | "left-handed";
  readonly xAxis: string;
  readonly yAxis: string;
  readonly zAxis: string;
}

/**
 * A fully named coordinate frame. A parent relationship is descriptive only;
 * transformations are always requested through CoordinateTransformProvider.
 */
export interface ReferenceFrame {
  readonly id: ReferenceFrameId;
  readonly name: string;
  readonly kind: ReferenceFrameKind;
  readonly originDescription: string;
  readonly axes: AxisConvention;
  readonly parentId?: ReferenceFrameId;
}
