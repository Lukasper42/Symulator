export {
  addVectors,
  crossProduct,
  dotProduct,
  normalizeVector,
  scaleVector,
  subtractVectors,
  vector3,
  vectorMagnitude,
} from "./vector.js";
export {
  determinantMatrix3,
  identityMatrix3,
  invertMatrix3,
  matrix3,
  multiplyMatrices3,
  multiplyMatrix3Vector,
  transposeMatrix3,
} from "./matrix.js";
export {
  conjugateQuaternion,
  identityQuaternion,
  multiplyQuaternions,
  normalizeQuaternion,
  quaternionFromAxisAngle,
  quaternionFromEulerZYX,
  quaternionToMatrix3,
  rotateVectorByQuaternion,
} from "./quaternion.js";
export type {
  CartesianStateVector,
  EulerAngles,
  InertiaTensor,
  Matrix3,
  Quaternion,
  UnitQuaternion,
  UnitVector3,
  Vector3,
} from "./types.js";
